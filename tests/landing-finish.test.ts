// Finishing a merged landing on real repositories (issue 1552): what each branch says, what is left alone, and that
// only the pull requests shown are closed. The host is a fake: the pull request list and `gh` are never asked.
import { afterEach, describe, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createDone } from "../src/bun/done";
import { createRepositoryReader } from "../src/bun/repository-reader";
import { finishLossOf } from "../src/mainview/landing-finish";
import { cleanUpOptions } from "../src/mainview/store/clean-up-session";
import type { Landing } from "../src/shared/landing";
import { FINISH_CHANGED, FINISH_LEFT, FINISH_REFUSED, describeNotMerged, landedCloseArguments, landedCloseCommand, type LandedClose } from "../src/shared/landing-finish";
import type { PullRequestList, PullRequestState } from "../src/shared/pull-requests";
import { type World, approval, harness, hostPullRequest, makeWorld } from "./support/landing";
import { windows } from "./support/runtime";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, ready, realTimber } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

const worlds: World[] = [];
afterEach(() => worlds.splice(0).forEach(made => made.remove()));

const unchanged = (folder: string) => fingerprint(folder).split("\n").filter(line => !line.includes("/.git/objects/")).join("\n");

/** A landing of branches that each have a worktree, over a host that says what `host` holds. */
function setUp(names: string[], aside: string[] = []) {
	const made = makeWorld();
	worlds.push(made);
	const folders = new Map<string, string>();
	for (const name of [...names, ...aside]) {
		made.branch(name, aside.includes(name) ? { "shared.txt": `${name}\n` } : { [`${name}.txt`]: `${name}\n` });
		const folder = join(made.root, `tree-${name}`);
		git(made.repository, "worktree", "add", "--quiet", folder, name);
		folders.set(name, folder);
	}
	const head = (name: string) => git(made.repository, "rev-parse", name).trim();
	const host = {
		unreadable: null as string | null,
		landing: "open" as PullRequestState,
		/** Each branch's own open pull request: its number, and the head the host holds. */
		own: new Map(names.map((name, index) => [name, { number: index + 11, head: head(name) }])),
		/** What closing a number fails with. */
		fails: new Map<number, string>(),
		closed: [] as string[][],
	};
	let landing: Landing;
	const list = (): PullRequestList => host.unreadable !== null ? { ok: false, message: host.unreadable } : {
		ok: true,
		host: "github",
		worktrees: [
			{ path: landing.worktree!, branch: landing.branch, outcome: "found", pullRequest: hostPullRequest(7, host.landing) },
			...[...host.own].map(([branch, { number, head }]) => ({ path: folders.get(branch)!, branch, outcome: "found" as const, pullRequest: hostPullRequest(number, "open", head) })),
		],
	};
	const run = harness(made, {
		pullRequests: async () => list(),
		closePullRequest: async (_repository, args) => {
			host.closed.push(args);
			return host.fails.get(Number(args[2])) ?? null;
		},
	});
	const request = () => ({ repository: made.repository, id: landing.id });
	return {
		made, folders, head, host, run, request,
		async ready() {
			await run.start([...names, ...aside], "true");
			landing = await run.finished();
			expect(landing.phase).toBe("ready");
			return landing;
		},
		async opened() {
			if ((await run.landings.read(made.repository))?.phase !== "ready") await this.ready();
			expect((await run.landings.approve(approval(landing))).outcome).toBe("done");
			landing = (await run.landings.read(made.repository))!;
			return landing;
		},
		async planned() {
			const answer = await run.landings.planFinish(request());
			if (answer.outcome !== "planned") throw new Error(answer.message);
			return answer;
		},
		/** As the screen would ask: the command shown for each branch. */
		closing: (branches: string[]): LandedClose[] => branches.map(branch => {
			const { number } = host.own.get(branch)!;
			return { branch, number, command: landedCloseCommand(number, landing.pullRequest!) };
		}),
	};
}

describe.skipIf(realTimber === null || windows)("finishing a landing", () => {
	test("is refused until its pull request is merged, and changes nothing", async () => {
		const scene = setUp(["one"]);
		await scene.ready();
		let before = unchanged(scene.made.root);
		expect(await scene.run.landings.planFinish(scene.request())).toEqual({ outcome: "refused", message: FINISH_REFUSED.notOpened });
		expect(unchanged(scene.made.root)).toBe(before);
		await scene.opened();
		before = unchanged(scene.made.root);
		expect(await scene.run.landings.planFinish(scene.request())).toEqual({ outcome: "refused", message: describeNotMerged(7) });
		scene.host.unreadable = "Sign in first.";
		expect(await scene.run.landings.planFinish(scene.request())).toEqual({ outcome: "refused", message: "Sign in first." });
		expect(await scene.run.landings.closeLanded({ ...scene.request(), close: scene.closing(["one"]) })).toEqual({ outcome: "refused", message: "Sign in first." });
		expect(await scene.run.landings.planFinish({ ...scene.request(), id: "another" })).toEqual({ outcome: "refused", message: FINISH_REFUSED.gone });
		expect(scene.host.closed).toEqual([]);
		expect(unchanged(scene.made.root)).toBe(before);
	});

	test("says for each branch what is removed and closed, and the landing's own comes last", async () => {
		const scene = setUp(["one", "two"], ["aside", "other"]);
		const landing = await scene.opened();
		scene.host.landing = "merged";
		const before = unchanged(scene.made.root);
		const plan = await scene.planned();
		expect(unchanged(scene.made.root)).toBe(before);
		expect(plan.pullRequest).toEqual(landing.pullRequest!);
		const landed = (branch: string, number: number) =>
			({ branch, kind: "landed", head: scene.head(branch), worktree: scene.folders.get(branch), pullRequest: { number, url: `https://github.com/a/b/pull/${number}` }, note: null, left: null });
		expect(landing.setAside.map(entry => entry.branch)).toEqual(["other"]);
		expect(plan.branches).toMatchObject([
			landed("one", 11),
			landed("two", 12),
			{ branch: "aside", kind: "landed", worktree: scene.folders.get("aside"), pullRequest: null, left: null },
			{ branch: "other", kind: "set-aside", head: scene.head("other"), worktree: scene.folders.get("other"), pullRequest: null, left: expect.stringMatching(/^It was set aside: /) },
			{ branch: landing.branch, kind: "landing", head: landing.commit, worktree: landing.worktree, pullRequest: null, left: null },
		]);
	});

	test("leaves a branch with work the mass-merge did not have, and closes none of them", async () => {
		const scene = setUp(["moved", "untracked", "edited", "ahead"]);
		const landing = await scene.opened();
		scene.host.landing = "merged";
		const commands = scene.closing(["moved", "untracked", "edited", "ahead"]);
		writeFileSync(join(scene.folders.get("moved")!, "later.txt"), "later\n");
		git(scene.folders.get("moved")!, "add", "-A");
		git(scene.folders.get("moved")!, "commit", "--quiet", "-m", "Later");
		writeFileSync(join(scene.folders.get("untracked")!, "new.txt"), "new\n");
		writeFileSync(join(scene.folders.get("edited")!, "edited.txt"), "again\n");
		scene.host.own.get("ahead")!.head = "0".repeat(40);
		writeFileSync(join(landing.worktree!, "note.txt"), "note\n");
		const before = unchanged(scene.made.root);
		const plan = await scene.planned();
		expect(unchanged(scene.made.root)).toBe(before);
		expect(Object.fromEntries(plan.branches.map(entry => [entry.branch, entry.left]))).toEqual({
			moved: FINISH_LEFT.moved,
			untracked: FINISH_LEFT.uncommitted,
			edited: FINISH_LEFT.uncommitted,
			ahead: FINISH_LEFT.pullRequestMoved,
			[landing.branch]: FINISH_LEFT.uncommitted,
		});
		expect(plan.branches.every(entry => entry.pullRequest === null)).toBe(true);
		const answer = await scene.run.landings.closeLanded({ ...scene.request(), close: commands });
		expect(answer).toEqual({ outcome: "done", closed: [], failed: commands.map(({ branch }) => ({ branch, message: FINISH_CHANGED })) });
		expect(scene.host.closed).toEqual([]);
	});

	test("closes each in turn, goes on past one that fails, and says each command before it runs", async () => {
		const scene = setUp(["one", "two", "three"]);
		const landing = await scene.opened();
		scene.host.landing = "merged";
		scene.host.fails.set(12, "GraphQL: no permission");
		const close = scene.closing(["one", "two", "three"]);
		const answer = await scene.run.landings.closeLanded({ ...scene.request(), close });
		expect(answer).toEqual({ outcome: "done", closed: ["one", "three"], failed: [{ branch: "two", message: "GraphQL: no permission" }] });
		expect(scene.host.closed).toEqual([11, 12, 13].map(number => landedCloseArguments(number, landing.pullRequest!)));
		const steps = (await scene.run.landings.read(scene.made.repository))!.steps.slice(-6);
		expect(steps.map(({ text, command }) => [text, command])).toEqual([
			["Closing pull request #11 of one", close[0]!.command],
			["Closed pull request #11 of one", undefined],
			["Closing pull request #12 of two", close[1]!.command],
			["Could not close pull request #12 of two: GraphQL: no permission", undefined],
			["Closing pull request #13 of three", close[2]!.command],
			["Closed pull request #13 of three", undefined],
		]);
	});

	test("runs no command but the one shown", async () => {
		const scene = setUp(["one"]);
		await scene.opened();
		scene.host.landing = "merged";
		const close = scene.closing(["one"]).map(entry => ({ ...entry, command: `${entry.command} --delete-branch` }));
		expect(await scene.run.landings.closeLanded({ ...scene.request(), close }))
			.toEqual({ outcome: "done", closed: [], failed: [{ branch: "one", message: FINISH_CHANGED }] });
		expect(scene.host.closed).toEqual([]);
	});

	test("Timber's Done removes a landed worktree the plan names, and refuses one that changed after its preview", async () => {
		const world = setUp(["one", "two"]);
		await world.opened();
		world.host.landing = "merged";
		const { branches } = await world.planned();
		const heads = new Map(branches.flatMap(branch => (branch.worktree === null ? [] : [[branch.worktree, branch.head ?? ""] as const])));
		const loss = finishLossOf(heads);
		const scratch = join(world.made.root, "done-files");
		mkdirSync(scratch);
		const reader = createRepositoryReader(async () => ready(realTimber!), world.made.environment);
		const find = (path: string) => reader.reload(path);
		const done = createDone({ timber: async () => ready(realTimber!), findRepository: find, previewFinders: { known: find, fresh: find }, environment: world.made.environment, temporaryRoot: scratch });
		const preview = async (branch: string) => {
			const path = world.folders.get(branch)!;
			const answer = await done.preview({ repository: world.made.repository, path, options: cleanUpOptions("keep") });
			if (answer.outcome !== "previewed") throw new Error(answer.failure.diagnostic);
			return { path, ...answer };
		};

		// Never published, and no loss here: its commits are on main through the landing.
		const one = await preview("one");
		expect(loss(one.preview, { path: one.path })).toBeNull();
		expect(await done.apply({ repository: world.made.repository, path: one.path, preview: one.id })).toMatchObject({ outcome: "removed" });
		expect(existsSync(one.path)).toBe(false);
		expect(git(world.made.repository, "for-each-ref", "refs/heads/one")).toBe("");

		const two = await preview("two");
		writeFileSync(join(two.path, "later.txt"), "after the preview\n");
		expect(await done.apply({ repository: world.made.repository, path: two.path, preview: two.id })).toMatchObject({ outcome: "failed" });
		expect(existsSync(join(two.path, "later.txt"))).toBe(true);
		expect(git(world.made.repository, "rev-parse", "two").trim()).toBe(world.head("two"));
		// Previewed again, the rule of finishing leaves it alone.
		expect(loss((await preview("two")).preview, { path: two.path })).toEqual({ kind: "unknown", reason: FINISH_LEFT.uncommitted });
	});
});
