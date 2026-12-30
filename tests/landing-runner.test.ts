// The landing runner's rules (issue 1573) over steps that only pretend: no repository, no Git, and no Timber.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLandingStore } from "../src/bun/landing-store";
import { type Landing, type LandingApproveRequest, landingPullRequestCommand, landingWorktreeCommand } from "../src/shared/landing";
import { type LandingCore, type LandingFacts, type LandingSteps, type LandingStore, createLandingCore } from "../src/shared/landing-runner";
import type { Repository } from "../src/shared/model";

const REPOSITORY = "/work/pretend";
const MAIN = { ref: "refs/heads/main", commit: "main" };

/** What the pretend steps answer, and what was asked of them. */
interface Pretend {
	/** Every local branch by name, with its commit. */
	heads: Map<string, string>;
	builtOn: Record<string, string[]>;
	aside: LandingFacts["setAside"];
	/** A combination of these branches fails the check. */
	breaks: (names: string[]) => boolean;
	/** The branch the merge refuses on top of these, or one that changes nothing there. */
	combines: (branch: string, before: string[]) => "lands" | "refused" | "nothing";
	/** Where the new worktree is. */
	worktreeAt: string | null;
	main: string;
	checks: string[][];
	combined: string[];
	plans: { main: string; stoppable: boolean }[];
}

const pretend = (names: string[], given: Partial<Pretend> = {}): Pretend => ({
	heads: new Map(names.map(name => [name, `head-${name}`])),
	builtOn: {},
	aside: [],
	breaks: () => false,
	combines: () => "lands",
	worktreeAt: null,
	main: MAIN.commit,
	checks: [],
	combined: [],
	plans: [],
	...given,
});

const repository = { path: REPOSITORY, worktrees: [] } as unknown as Repository;

/** A commit says which branches it holds: `main+a+b`. */
const namesOn = (commit: string) => commit.split("+").slice(1);

function stepsOver(world: Pretend, instead: Partial<LandingSteps> = {}): LandingSteps {
	return {
		repository: async () => repository,
		heads: async () => world.heads,
		mainNow: async () => ({ ref: MAIN.ref, commit: world.main }),
		whereIsMain: async () => world.main,
		takenNames: async () => () => false,
		async plan(_repository, names, main, signal) {
			world.plans.push({ main: main.commit, stoppable: signal !== undefined });
			const aside = new Set(world.aside.map(entry => entry.branch));
			return {
				branches: names.map(name => ({ name, head: world.heads.get(name)! })),
				taking: names.filter(name => !aside.has(name)),
				conflicts: [],
				setAside: world.aside,
				builtOn: Object.fromEntries(names.map(name => [name, world.builtOn[name] ?? []])),
			};
		},
		async combine({ branch, tip }) {
			const before = namesOn(tip);
			world.combined.push(`${before.join()}>${branch}`);
			const does = world.combines(branch, before);
			if (does === "refused") return { kind: "refused", file: "a.txt", why: "no" };
			return does === "nothing" ? { kind: "nothing" } : { kind: "landed", landed: { branch, commit: `${tip}+${branch}`, merged: [] } };
		},
		content: async (_repository, commit) => commit,
		commitAt: async () => world.worktreeAt,
		trouble: async () => null,
		move: async () => null,
		async check(_landing, commit) {
			world.checks.push(namesOn(commit));
			return { passed: !world.breaks(namesOn(commit)), output: "failed" };
		},
		create: async () => ({ outcome: "succeeded", worktree: { path: "/work/landing" }, setupSkipped: false }) as Awaited<ReturnType<LandingSteps["create"]>>,
		pullRequest: async () => ({ outcome: "created", number: 7, url: "https://github.com/a/b/pull/7", base: "main", published: true, reviewers: [] }),
		setUp: async () => null,
		readMerge: async () => ({ outcome: "failed", message: "not read" }),
		pullRequests: async () => ({ ok: false, message: "not read" }),
		finishFacts: async () => ({ worktreeOf: () => null, trouble: () => null, sameHead: () => true }),
		closePullRequest: async () => "not closed",
		...instead,
	};
}

function runnerOver(world: Pretend, instead: Partial<LandingSteps> = {}, store: LandingStore = createLandingStore()) {
	let ids = 0;
	return createLandingCore({ steps: stepsOver(world, instead), store, changed: () => {}, newId: () => `landing-${++ids}` });
}

async function read(runner: LandingCore): Promise<Landing> {
	await runner.settled(REPOSITORY);
	return (await runner.read(REPOSITORY))!;
}

async function start(runner: LandingCore, names: string[], check = "test") {
	const planned = await runner.plan({ repository: REPOSITORY, branches: names });
	if (planned.outcome !== "planned") throw new Error(planned.message);
	const { branches, main, branch, command } = planned.plan;
	const answer = await runner.start({ repository: REPOSITORY, branches, main, branch, command, check });
	if (answer.outcome !== "done") throw new Error(answer.message);
	return answer.landing!;
}

async function landed(world: Pretend, names = [...world.heads.keys()], check?: string) {
	const runner = runnerOver(world);
	await start(runner, names, check);
	return read(runner);
}

const said = (landing: Landing) => landing.steps.map(step => step.text);
const aside = (landing: Landing) => landing.setAside.map(({ branch, reason }) => `${branch} ${reason.kind === "needs" ? `needs ${reason.branch}` : reason.kind}`);
const onIt = (landing: Landing) => landing.landed.map(entry => entry.branch);
const change = (runner: LandingCore, landing: Landing, action: "stop" | "continue") => runner.change({ repository: REPOSITORY, id: landing.id, action });
const approval = (landing: Landing): LandingApproveRequest =>
	({ repository: REPOSITORY, id: landing.id, commit: landing.commit!, title: "Land", body: "Done.", command: landingPullRequestCommand(landing, "Land", "Done.") });

const folders: string[] = [];
afterEach(() => folders.splice(0).forEach(folder => rmSync(folder, { recursive: true, force: true })));

describe("the landing runner's rules", () => {
	test("sets aside the branch that breaks the check, and those built on it", async () => {
		const landing = await landed(pretend(["a", "b", "c"], { builtOn: { b: ["a"] }, breaks: names => names.includes("a") }));
		expect(landing.phase).toBe("ready");
		expect(aside(landing)).toEqual(["a breaks-alone", "b needs a"]);
		expect(onIt(landing)).toEqual(["c"]);
	});

	test("sets aside a branch built on one that cannot take part", async () => {
		const world = pretend(["a", "b", "c"], { builtOn: { b: ["a"], c: ["b", "a"] }, aside: [{ branch: "a", reason: { kind: "uncommitted", worktree: "/work/a" } }] });
		const planned = await runnerOver(world).plan({ repository: REPOSITORY, branches: ["c", "b", "a"] });
		if (planned.outcome !== "planned") throw new Error(planned.message);
		expect(planned.plan.order).toEqual([]);
		expect(planned.plan.setAside.map(entry => entry.branch)).toEqual(["a", "b", "c"]);
	});

	test("keeps nothing out for a branch with nothing to land, or at the commit of one that takes part", async () => {
		const world = pretend(["a", "a2", "b", "done", "after"], {
			builtOn: { b: ["a", "a2"], after: ["done"] },
			aside: [{ branch: "a", reason: { kind: "uncommitted", worktree: "/work/a" } }, { branch: "done", reason: { kind: "nothing-to-land" } }],
		});
		world.heads.set("a2", "head-a");
		for (const names of [["a", "a2", "b", "done", "after"], ["a2", "a", "b", "done", "after"]]) {
			const planned = await runnerOver(world).plan({ repository: REPOSITORY, branches: names });
			if (planned.outcome !== "planned") throw new Error(planned.message);
			expect(planned.plan.order).toEqual(["a2", "b", "after"]);
		}
		// What is built on the one that takes part lands after it, and needs it.
		const landing = await landed(pretend(["a", "a2", "b"], { builtOn: { b: ["a", "a2"] }, aside: [{ branch: "a2", reason: { kind: "nothing-to-land" } }], breaks: names => names.includes("a") }));
		expect(aside(landing)).toEqual(["a2 nothing-to-land", "a breaks-alone", "b needs a"]);
	});

	test("lands what is built on a branch that changes nothing while combining", async () => {
		const landing = await landed(pretend(["a", "b", "c"], { builtOn: { c: ["b"] }, combines: branch => (branch === "b" ? "nothing" : "lands") }));
		expect(aside(landing)).toEqual(["b nothing-to-land"]);
		expect(onIt(landing)).toEqual(["a", "c"]);
	});

	test("lands a branch that was left out only for the stack before", async () => {
		const landing = await landed(pretend(["a", "b"], {
			combines: (branch, before) => (branch === "b" && before.includes("a") ? "refused" : "lands"),
			breaks: names => names.includes("a"),
		}));
		expect(aside(landing)).toEqual(["a breaks-alone"]);
		expect(onIt(landing)).toEqual(["b"]);
		expect(said(landing)).toContain("b is merged after all");
	});

	test("does not check the same combination twice, and says when a second run passed", async () => {
		const world = pretend(["a", "b"], { breaks: names => names.includes("b") });
		await landed(world);
		const checked = world.checks.map(names => names.join());
		// Failures run twice, so each of those is there twice and every pass once.
		expect(checked).toEqual(["a,b", "a,b", "", "a", "b", "b"]);

		let failed = false;
		const flaky = pretend(["a"], { breaks: () => !failed && (failed = true) });
		const landing = await landed(flaky);
		expect(said(landing).filter(text => text.startsWith("It passed") || text.startsWith("The check"))).toEqual([
			"The check failed. Running it once more.",
			"It passed the second time: the failure was not the branches'.",
			"The check passed",
			expect.stringMatching(/^The check passed on /),
		]);
	});

	test("keeps the last 500 lines of what it did", async () => {
		const names = Array.from({ length: 600 }, (_, index) => `b${index}`);
		const landing = await landed(pretend(names, { aside: names.slice(1).map(branch => ({ branch, reason: { kind: "nothing-to-land" } })) }), names, "");
		expect(landing.steps).toHaveLength(500);
		expect(said(landing).at(-1)).toContain("is combined and not tested");
	});

	test("plans again on a main Timber fetched, also when stopped, and goes on", async () => {
		const world = pretend(["a"], { worktreeAt: "newer" });
		const runner: LandingCore = runnerOver(world, {
			async create() {
				const { id } = (await runner.read(REPOSITORY))!;
				await runner.change({ repository: REPOSITORY, id, action: "stop" });
				return { outcome: "succeeded", worktree: { path: "/work/landing" }, setupSkipped: false } as Awaited<ReturnType<LandingSteps["create"]>>;
			},
		});
		await start(runner, ["a"]);
		const stopped = await read(runner);
		expect(stopped).toMatchObject({ phase: "stopped", worktree: "/work/landing", main: { commit: "newer" } });
		expect(said(stopped)).toContain("Timber fetched a newer main, newer. Planning on it.");
		// The plan before the worktree may be stopped; the one on its main may not.
		expect(world.plans).toEqual([{ main: "main", stoppable: false }, { main: "main", stoppable: true }, { main: "newer", stoppable: false }]);
		world.main = "newer";
		expect((await change(runner, stopped, "continue")).outcome).toBe("done");
		expect(await read(runner)).toMatchObject({ phase: "ready", commit: "newer+a" });
	});

	test("refuses a start that is not of the plan shown, and a second landing", async () => {
		const world = pretend(["a"]);
		const runner = runnerOver(world);
		const request = { repository: REPOSITORY, branches: [{ name: "a", head: "head-a" }], main: MAIN, branch: "landing/x", check: "", command: landingWorktreeCommand(REPOSITORY, "landing/x", MAIN.ref) };
		const why = async (changed: Partial<typeof request>) => {
			const answer = await runner.start({ ...request, ...changed });
			return answer.outcome === "refused" ? answer.message : answer.outcome;
		};
		expect(await why({ branch: "-x" })).toBe("The request to start a mass-merge is not complete.");
		expect(await why({ main: { ...MAIN, commit: "older" } })).toBe("Main moved since the plan. Plan again.");
		expect(await why({ branches: [{ name: "a", head: "older" }] })).toBe("Moved since the plan: a. Plan again.");
		expect(await why({ command: "other" })).toBe("The command is not the one shown any more. Plan again.");
		expect(await why({})).toBe("done");
		expect(await why({})).toBe("This repository has a mass-merge already. Forget it first.");
	});

	test("opens one pull request, and only while nothing moved", async () => {
		const world = pretend(["a"]);
		let asked = 0;
		const runner = runnerOver(world, {
			async pullRequest() {
				asked += 1;
				return { outcome: "exists", number: 7, url: "https://github.com/a/b/pull/7" } as Awaited<ReturnType<LandingSteps["pullRequest"]>>;
			},
		});
		await start(runner, ["a"]);
		const ready = await read(runner);
		world.main = "moved";
		expect(await runner.approve(approval(ready))).toMatchObject({ outcome: "moved", moved: ["main"] });
		world.main = "main";
		const both = await Promise.all([runner.approve(approval(ready)), runner.approve(approval(ready))]);
		expect(both.map(answer => answer.outcome)).toEqual(["done", "refused"]);
		expect(asked).toBe(1);
	});

	test("says what it was doing when the app closed on it", async () => {
		const reached = Promise.withResolvers<void>();
		const store = createLandingStore();
		const runner = runnerOver(pretend(["a"]), {
			check: (_landing, _commit, signal) => new Promise((_resolve, reject) => {
				signal.addEventListener("abort", () => reject(new Error("killed")), { once: true });
				reached.resolve();
			}),
		}, store);
		await start(runner, ["a"]);
		await reached.promise;
		await runner.close();
		expect(store.load()[0]!.landing).toMatchObject({ phase: "stopped", message: "The app closed while it was running the check. Continue to go on." });

		// Killed rather than closed: the phase is all that says so.
		const [record] = store.load();
		record!.landing.phase = "combining";
		store.save([record!]);
		const again = runnerOver(pretend(["a"]), {}, store);
		expect(await again.read(REPOSITORY)).toMatchObject({ phase: "stopped", message: "The app closed while it was combining the branches. Continue to go on." });
	});

	const landedA = { branch: "a", commit: "main+a", merged: [] };
	const saved = {
		landing: {
			id: "saved", repository: REPOSITORY, branch: "landing/2026-01-01", worktree: "/work/landing", main: MAIN, check: "test", phase: "checking", message: "Checking the combination",
			order: ["a"], now: null, landed: [landedA], setAside: [], commit: null, output: null, pullRequest: null, steps: [],
		},
		memory: { branches: [{ name: "a", head: "head-a" }], deps: { a: [] }, forNow: [], commits: { "main a": landedA }, results: { "main+a": true }, setUp: true },
	};
	// As a version before the merge's texts and `now` were kept left it.
	const { now: _now, ...before } = saved.landing;
	const { commits: _commits, ...memory } = saved.memory;
	const older = { landing: { ...before, landed: [{ ...landedA, merged: [{ path: "a.txt", rules: ["both"] }] }] }, memory };

	test.each([["of this shape", saved, []], ["of an older build", older, [">a"]]] as const)("loads a saved landing %s and goes on from it", async (_name, record, combined) => {
		const folder = mkdtempSync(join(tmpdir(), "timber-landing-runner-"));
		folders.push(folder);
		const file = join(folder, "landings.json");
		writeFileSync(file, JSON.stringify([record]), { mode: 0o600 });
		const world = pretend(["a"]);
		const runner = runnerOver(world, {}, createLandingStore(file));
		const loaded = await read(runner);
		expect(loaded).toMatchObject({ phase: "stopped", now: null });
		expect((await change(runner, loaded, "continue")).outcome).toBe("done");
		expect(await read(runner)).toMatchObject({ phase: "ready", commit: "main+a" });
		// What was saved is not made or checked again.
		expect(world.combined).toEqual([...combined]);
		expect(world.checks).toEqual([]);
	});
});
