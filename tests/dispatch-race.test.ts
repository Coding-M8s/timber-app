import { describe, expect, test } from "bun:test";
import type { Repository, Worktree } from "../src/shared/model";
import type { Racer } from "../src/shared/racers";
import { offeredStart } from "../src/shared/stacked-start";
import type { OpenTerminalRequest } from "../src/shared/terminal";
import { REPOSITORY, attemptPath, issue, linked, listedIssue, setUp, settle } from "./support/dispatch-scene";

/** A race in Dispatch (issue 1244), over parts that record what they were asked. No Timber runs. */

const RACERS: Racer[] = [{ agent: "Claude Code", model: "opus" }, { agent: "Codex" }];
const race = (key: string, racers: Racer[] = RACERS) => issue(key, { agent: null, racers });

function scene(options: Parameters<typeof setUp>[0] = {}, keys: string[] = ["51"]) {
	const made = setUp(options);
	made.tracker.found = keys.map(key => listedIssue(key));
	return made;
}

const attempts = (arena: string) => [attemptPath(arena, "claude-1"), attemptPath(arena, "codex-1")];
const launched = (opened: readonly OpenTerminalRequest[]) => opened.map(({ worktree, arenaAttempt }) => ({ worktree, arenaAttempt }));

describe("a race", () => {
	test("makes one arena named by the issue's selector, opens each attempt, and assigns the issue", async () => {
		const one = scene();
		expect(await one.dispatch(race("51"))).toEqual({ outcome: "started" });
		await settle();
		expect(one.arenas.asked).toEqual([{
			repository: REPOSITORY, name: "github:51", base: null, task: expect.stringContaining("Issue 51\n\nhttps://github.com/example/timber/issues/51\n\nOther agents work on this same task"),
			groups: [{ kind: "tool", tool: "claude", model: "opus", effort: null, runs: 1 }, { kind: "tool", tool: "codex", model: null, effort: null, runs: 1 }],
		}]);
		expect(one.created).toEqual([]);
		expect(launched(one.opened)).toEqual([
			{ worktree: attemptPath("gh-51", "claude-1"), arenaAttempt: { arena: "gh-51", attempt: "claude-1" } },
			{ worktree: attemptPath("gh-51", "codex-1"), arenaAttempt: { arena: "gh-51", attempt: "codex-1" } },
		]);
		expect(one.updates).toEqual([["51", { tracker: "github", assignee: "me" }]]);
		const state = await one.state();
		expect(state.workers).toMatchObject([
			{ key: "51", agent: "Claude Code", model: "opus", place: true, attempt: { arena: "gh-51", label: "claude-1" } },
			{ key: "51", agent: "Codex", place: true, attempt: { arena: "gh-51", label: "codex-1" } },
		]);
		expect(state).toMatchObject({ queue: [], failures: [], taken: 2 });
	});

	test("waits for a place for each agent, and nothing queued after it takes them meanwhile", async () => {
		const one = scene({ limit: 2 }, ["50", "51", "52"]);
		await one.dispatch(issue("50"), race("51"), issue("52"));
		await settle();
		expect(one.created.map(request => request.name)).toEqual(["github:50"]);
		expect(one.arenas.asked).toEqual([]);
		one.pulls({ 50: "open" });
		await settle();
		expect(one.arenas.asked.map(request => request.name)).toEqual(["github:51"]);
		expect(one.created.map(request => request.name)).toEqual(["github:50"]);
	});

	test("wider than Workers at once is refused when dispatched, and passed by when the limit is lowered", async () => {
		const narrow = scene({ limit: 1 });
		expect(await narrow.dispatch(race("51"))).toEqual({ outcome: "refused", message: "A race of 2 agents needs 2 places, and Workers at once is 1. Raise it or pick fewer agents. Nothing was started." });
		const one = scene({ limit: 2 }, ["50", "51", "52"]);
		await one.dispatch(issue("50"), race("51"), issue("52"));
		await settle();
		await one.change({ kind: "limit", limit: 1 });
		one.pulls({ 50: "open" });
		await settle();
		expect(one.created.map(request => request.name)).toEqual(["github:50", "github:52"]);
		expect((await one.state()).queue).toMatchObject([{ key: "51", limit: { why: "A race of 2 agents needs 2 places, and Workers at once is 1.", resetsAt: null } }]);
	});

	test("is refused when an agent cannot race, with the reason", async () => {
		const one = scene();
		one.agents.push({ name: "Wrapped", command: "claude --dangerously-skip-permissions" });
		expect(await one.dispatch(race("51", [{ agent: "Codex" }, { agent: "Wrapped" }]))).toEqual({
			outcome: "refused", message: "Wrapped cannot race. Its command has its own arguments, path, or config folder, which an arena does not use. Nothing was started.",
		});
		expect(await one.dispatch(race("51", [{ agent: "Codex" }, { agent: "Gone" }]))).toMatchObject({ outcome: "refused", message: expect.stringContaining("no agent named Gone") });
		expect(one.arenas.asked).toEqual([]);
	});

	test("is refused on a Timber without arenas", async () => {
		const one = scene();
		one.arenas.list = "unsupported";
		expect(await one.dispatch(race("51"))).toEqual({ outcome: "refused", message: "The Timber found has no arenas for apps. Nothing was started." });
	});

	test("creates nothing over an arena that is there, as after a quit in the middle of one", async () => {
		const one = scene();
		one.arenas.made.push({ name: "gh-51", outcome: "failed", diagnostic: "half made" });
		await one.dispatch(race("51"));
		await settle();
		expect(one.arenas.asked).toEqual([]);
		expect((await one.state()).failures).toMatchObject([{ key: "51", kind: "not-created", message: "The arena gh-51 is there already. Open it from the sidebar to go on with it. Nothing was created." }]);
		expect((await one.state()).queue).toEqual([]);
	});

	test("creates nothing for an issue someone else has", async () => {
		const one = scene();
		one.tracker.found = [listedIssue("51", [], { assignee: "octo-ana" })];
		await one.dispatch(race("51"));
		await settle();
		expect(one.arenas.asked).toEqual([]);
		expect((await one.state()).failures).toMatchObject([{ kind: "not-created", assignees: ["octo-ana"] }]);
	});

	test("an attempt whose setup stopped gets no agent, and the others start", async () => {
		const one = scene();
		one.arenas.answer = result => ({ ...result, arena: { ...result.arena!, attempts: result.arena!.attempts.map((attempt, index) => index === 0 ? { ...attempt, stage: "setup-failed", failedStage: "setup" } : attempt) } });
		await one.dispatch(race("51"));
		await settle();
		expect(launched(one.opened).map(each => each.worktree)).toEqual([attemptPath("gh-51", "codex-1")]);
		const state = await one.state();
		expect(state.failures).toMatchObject([{ kind: "setup", worktree: attemptPath("gh-51", "claude-1") }]);
		expect(state.workers[0]).toMatchObject({ attempt: { label: "claude-1", stopped: true } });
		expect(state.workers[0]!.place).toBeUndefined();
	});

	test("a racer has stopped once a turn of its own ends, not at the prompt it opened with", async () => {
		const one = scene();
		await one.dispatch(race("51"));
		await settle();
		const [first] = attempts("gh-51");
		one.runner.turn(REPOSITORY, first!, "ready");
		await settle();
		expect((await one.state()).workers[0]!.attempt!.stopped).toBeUndefined();
		one.runner.turn(REPOSITORY, first!, "working");
		await settle();
		one.runner.turn(REPOSITORY, first!, "ready");
		await settle();
		expect((await one.state()).workers[0]!.attempt!.stopped).toBe(true);
	});

	test("a pick keeps the winner where Timber moved it, and drops the rest", async () => {
		const one = scene();
		await one.dispatch(race("51"));
		await settle();
		// A listing before any pick changes nothing.
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers).toHaveLength(2);
		one.arenas.pick("gh-51", "codex-1", true);
		await one.runner.settle(REPOSITORY);
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers).toMatchObject([{ key: "51", agent: "Codex", worktree: "/w/gh-51", attempt: { label: "codex-1", kept: true } }]);
	});

	test("a rename that failed, then was run again, moves the kept worker with it", async () => {
		const one = scene();
		await one.dispatch(race("51"));
		await settle();
		one.arenas.pick("gh-51", "codex-1");
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers).toMatchObject([{ worktree: attemptPath("gh-51", "codex-1"), attempt: { kept: true } }]);
		one.arenas.pick("gh-51", "codex-1", true);
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers).toMatchObject([{ agent: "Codex", worktree: "/w/gh-51", attempt: { kept: true } }]);
	});

	test("a listing between a rename's two steps drops nothing that may be the winner", async () => {
		const one = scene();
		await one.dispatch(race("51"));
		await settle();
		one.arenas.pick("gh-51", "codex-1");
		const [arena] = one.arenas.made;
		if (arena?.outcome !== "read") throw new Error("No arena");
		const winner = arena.attempts.find(attempt => attempt.label === "codex-1")!;
		// The pick still holds the arena.
		arena.active = true;
		winner.git = "missing";
		one.worktrees.length = 0;
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers).toMatchObject([{ agent: "Codex", attempt: { label: "codex-1" } }]);
		winner.git = "ok";
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers).toMatchObject([{ agent: "Codex", attempt: { kept: true } }]);
	});

	test("a kept winner removed afterwards is forgotten", async () => {
		const one = scene();
		await one.dispatch(race("51"));
		await settle();
		one.arenas.pick("gh-51", "codex-1");
		await one.runner.settle(REPOSITORY);
		const [arena] = one.arenas.made;
		if (arena?.outcome !== "read") throw new Error("No arena");
		arena.attempts.find(attempt => attempt.label === "codex-1")!.git = "missing";
		one.worktrees.length = 0;
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers).toEqual([]);
	});

	test("a pick of an attempt the app saved no worker for keeps one for it", async () => {
		const one = scene();
		await one.dispatch(race("51"));
		await settle();
		await one.parts.saved.change(REPOSITORY, saved => ({ ...saved, workers: saved.workers.filter(worker => worker.attempt!.label !== "codex-1") }));
		one.arenas.pick("gh-51", "codex-1");
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers).toMatchObject([{ key: "51", agent: "codex", worktree: attemptPath("gh-51", "codex-1"), attempt: { label: "codex-1", kept: true } }]);
	});

	test("a race saved while the arenas were read is left for the next listing", async () => {
		const one = scene();
		await one.dispatch(race("51"));
		await settle();
		const read = one.parts.arenas.list;
		one.parts.arenas.list = async repository => {
			const stale = structuredClone(await read(repository));
			await one.parts.saved.change(repository, saved => ({ ...saved, workers: [...saved.workers, { ...saved.workers[0]!, worktree: "/w/late", attempt: { arena: "gh-52", label: "claude-1" } }] }));
			return stale;
		};
		one.arenas.pick("gh-51", "codex-1");
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers.map(worker => worker.attempt!.arena)).toEqual(["gh-51", "gh-52"]);
	});

	test("Orchestration turned off while the arena is made still starts its agents", async () => {
		const one = scene();
		one.arenas.answer = result => {
			one.switches.enabled = false;
			return result;
		};
		await one.dispatch(race("51"));
		await settle();
		expect(one.opened).toHaveLength(2);
	});

	test("an issue that could not be assigned says so, and its agents start all the same", async () => {
		const one = scene();
		one.update.fails = "Not signed in.";
		await one.dispatch(race("51"));
		await settle();
		expect((await one.state()).failures).toMatchObject([{ kind: "not-assigned", message: "Not signed in." }]);
		expect(one.opened).toHaveLength(2);
	});

	test("an arena removed with nothing kept leaves no workers", async () => {
		const one = scene();
		await one.dispatch(race("51"));
		await settle();
		one.arenas.made.length = 0;
		one.worktrees.length = 0;
		await one.runner.settle(REPOSITORY);
		expect((await one.state()).workers).toEqual([]);
	});

	test("an issue that has a worktree leaves the queue, as any queued one", async () => {
		const one = scene({ worktrees: [linked("51")] });
		await one.dispatch(race("51"));
		await settle();
		expect(one.arenas.asked).toEqual([]);
		expect((await one.state()).failures).toMatchObject([{ kind: "linked" }]);
	});
});

describe("a start from a raced blocker's branch", () => {
	const blocker = { key: "51", title: "Issue 51", url: "https://github.com/example/timber/issues/51" };
	const attempt = (label: string): Worktree => ({ ...linked("51"), id: label, path: `/w/${label}`, canonicalPath: `/w/${label}`, branch: `arena/gh-51/${label}` });
	const offer = (worktrees: Worktree[]) => offeredStart({ blockedBy: [blocker] }, { issues: [], truncated: false, repository: { path: REPOSITORY, failure: null, remotes: ["origin"], worktrees } as unknown as Repository });

	test("waits while the race is undecided, and finds the attempt left after the pick", () => {
		expect(offer([attempt("claude-1"), attempt("codex-1")])).toBeNull();
		expect(offer([attempt("codex-1")])).toMatchObject({ branch: "arena/gh-51/codex-1" });
	});
});
