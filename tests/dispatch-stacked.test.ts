import { describe, expect, test } from "bun:test";
import { dispatchWorktreeRequest } from "../src/shared/dispatch";
import type { PullRequestList } from "../src/shared/pull-requests";
import type { SavedBase } from "../src/shared/model";
import type { StackFrom } from "../src/shared/stacked-start";
import { newWorktreeArguments } from "../src/shared/worktree-commands";
import { REPOSITORY, issue, linked, listedIssue, pathOf, setUp, settle } from "./support/dispatch-scene";

/** Dispatch of an issue that starts from its blocker's branch (issue 1241), over the runner's parts. */

const FROM: StackFrom = { key: "12", url: "https://github.com/example/timber/issues/12", branch: "GH-12", base: "origin/GH-12" };
const STACKED = issue("51", { from: FROM });
const blocker = () => ({ ...linked("12"), sync: { kind: "tracking" as const, upstream: "origin/GH-12", ahead: 0, behind: 0, remote: "origin", upstreamRef: "refs/remotes/origin/GH-12" } });
const assigned = (ref: string): SavedBase => ({ kind: "assigned", ref });
const pulls = (path: string, branch: string, state: string, baseBranch = "main") =>
	({ ok: true, worktrees: [{ path, branch, outcome: "found", pullRequest: { state, baseBranch } }] }) as unknown as PullRequestList;

/** A scene where #51 waits for #12, which has a worktree with a published branch. */
function stacked(options: Parameters<typeof setUp>[0] = {}, blockers: readonly string[] = ["12"]) {
	const scene = setUp({ worktrees: [blocker()], ...options });
	scene.tracker.open = [listedIssue("51", blockers), listedIssue("12")];
	return scene;
}

describe("a start from the blocker's branch", () => {
	test("is not waited for: the worktree is made from it, and gh is told where its pull request goes", async () => {
		const scene = stacked();
		await scene.dispatch(STACKED);
		await settle();
		expect(scene.created).toEqual([dispatchWorktreeRequest(REPOSITORY, STACKED)!]);
		expect(newWorktreeArguments(scene.created[0]!, "r").slice(0, 3)).toEqual(["new", "--base", "origin/GH-12"]);
		expect(scene.mergeBases.get("GH-51")).toBe("GH-12");
		expect(scene.saved().workers).toMatchObject([{ key: "51", from: { ...FROM, mergeBase: "GH-12" } }]);
		expect(scene.opened.map(one => one.worktree)).toEqual([pathOf("51")]);
	});

	test("is kept over a restart, queued and as a worker", async () => {
		const scene = stacked({ limit: 0 });
		await scene.dispatch(STACKED);
		await settle();
		expect(scene.saved().queue).toMatchObject([{ key: "51", from: FROM }]);
		scene.restart();
		await settle();
		expect((await scene.state()).queue).toMatchObject([{ key: "51", from: FROM }]);
	});

	test("without the choice it waits, and an unblocked issue starts as before", async () => {
		const scene = stacked();
		scene.tracker.open = [listedIssue("51", ["12"]), listedIssue("52"), listedIssue("12")];
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		expect(scene.created).toEqual([{ repository: REPOSITORY, name: "github:52", base: null, assign: "assign" }]);
		expect(scene.mergeBaseAsks).toEqual([]);
	});

	test("a second blocker is still waited for", async () => {
		const scene = stacked({}, ["12", "13"]);
		await scene.dispatch(STACKED);
		await settle();
		expect(scene.created).toEqual([]);
		expect(scene.saved().queue).toMatchObject([{ key: "51", from: FROM }]);
	});

	test("once the blocker no longer blocks, it starts from the default base", async () => {
		const scene = stacked({}, []);
		await scene.dispatch(STACKED);
		await settle();
		expect(scene.created).toMatchObject([{ base: null }]);
		expect(scene.mergeBaseAsks).toEqual([]);
	});

	test("with the branch gone and the blocker open, Start now is over and it waits", async () => {
		const scene = stacked({ worktrees: [] });
		scene.switches.enabled = false;
		await scene.dispatch(STACKED);
		await scene.change({ kind: "start", issue: { tracker: "github", key: "51" } });
		scene.switches.enabled = true;
		scene.runner.resume(true);
		await settle();
		expect(scene.created).toEqual([]);
		expect(scene.saved().queue).toMatchObject([{ key: "51", wait: { on: "blockers" } }]);
		expect(scene.saved().queue[0]).not.toHaveProperty("from");
	});

	test("a tracker that cannot be read leaves it queued with its choice", async () => {
		const scene = stacked();
		scene.tracker.open = "offline";
		await scene.dispatch(STACKED);
		await settle();
		expect(scene.created).toEqual([]);
		expect(scene.saved().queue).toMatchObject([{ key: "51", from: FROM, unread: "offline" }]);
	});

	test("a config that cannot be written is said with its command, and the agent still starts", async () => {
		const scene = stacked();
		scene.config.fails = "error: could not lock config file.";
		await scene.dispatch(STACKED);
		await settle();
		expect((await scene.state()).failures).toMatchObject([{ kind: "merge-base", message: "error: could not lock config file. Run git config branch.GH-51.gh-merge-base GH-12 there." }]);
		expect(scene.opened).toHaveLength(1);
	});
});

describe("what follows a start from the blocker's branch", () => {
	async function started() {
		const scene = stacked();
		await scene.dispatch(STACKED);
		await settle();
		const listed = (base: SavedBase, branch: string | null = "GH-51") => scene.runner.listed([{ path: REPOSITORY, failure: null, worktrees: [blocker(), { ...linked("51"), base, branch }] }] as never);
		return { scene, listed };
	}

	test("the blocker's merge is kept, also after its worktree is gone", async () => {
		const { scene } = await started();
		scene.runner.pullRequestsRead(REPOSITORY, pulls(pathOf("12"), "GH-12", "merged"));
		await settle();
		expect((await scene.state()).workers).toMatchObject([{ from: { state: "merged", into: "main" } }]);
		// The merge rebased nothing and changed no config by itself.
		expect(scene.mergeBases.get("GH-51")).toBe("GH-12");
		scene.restart();
		await settle();
		expect(scene.saved().workers).toMatchObject([{ from: { state: "merged", into: "main" } }]);
	});

	test("a blocker closed with no pull request to read is asked of its issue, and taken back once open", async () => {
		const { scene, listed } = await started();
		scene.worktrees.splice(0, scene.worktrees.length, { ...linked("51"), base: assigned("refs/remotes/origin/GH-12") });
		scene.tracker.closed.add("12");
		scene.runner.fetched(REPOSITORY);
		await settle();
		expect(scene.saved().workers).toMatchObject([{ from: { state: "closed" } }]);
		scene.tracker.closed.delete("12");
		scene.tracker.found = [listedIssue("12")];
		scene.runner.fetched(REPOSITORY);
		await settle();
		expect(scene.saved().workers[0]!.from).not.toHaveProperty("state");
		listed(assigned("refs/remotes/origin/GH-12"));
		await settle();
		expect(scene.mergeBaseAsks).toHaveLength(1);
	});

	test("gh's merge base follows a rebase, once the branch is checked out again", async () => {
		const { scene, listed } = await started();
		listed(assigned("refs/remotes/origin/main"), null);
		await settle();
		expect(scene.mergeBases.get("GH-51")).toBe("GH-12");
		listed(assigned("refs/remotes/origin/main"));
		await settle();
		expect(scene.mergeBases.get("GH-51")).toBe("main");
		expect(scene.saved().workers).toMatchObject([{ from: { mergeBase: "main" } }]);
	});

	test("a merge base someone else set is never replaced", async () => {
		const { scene, listed } = await started();
		scene.mergeBases.set("GH-51", "release");
		listed(assigned("refs/remotes/origin/main"));
		await settle();
		expect(scene.mergeBases.get("GH-51")).toBe("release");
		expect(scene.saved().workers[0]!.from).not.toHaveProperty("mergeBase");
	});

	test("a copy of the app that does not have the queue saves nothing", async () => {
		const { scene, listed } = await started();
		scene.switches.elsewhere = "Another running copy of the app has the queue.";
		scene.runner.pullRequestsRead(REPOSITORY, pulls(pathOf("12"), "GH-12", "merged"));
		listed(assigned("refs/remotes/origin/main"));
		await settle();
		expect(scene.saved().workers[0]!.from).toMatchObject({ mergeBase: "GH-12" });
		expect(scene.saved().workers[0]!.from).not.toHaveProperty("state");
		expect(scene.mergeBases.get("GH-51")).toBe("GH-12");
	});

	test("a write that fails is tried again at the next listing", async () => {
		const { scene, listed } = await started();
		scene.config.fails = "locked";
		listed(assigned("refs/remotes/origin/main"));
		await settle();
		expect(scene.saved().workers).toMatchObject([{ from: { mergeBase: "GH-12" } }]);
		scene.config.fails = null;
		listed(assigned("refs/remotes/origin/main"));
		await settle();
		expect(scene.mergeBases.get("GH-51")).toBe("main");
	});
});
