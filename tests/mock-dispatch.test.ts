import { expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import type { DispatchState } from "../src/shared/dispatch";

/** Dispatch over the mock's own sessions (issue 1284). What Dispatch does is tests/dispatch-runner.test.ts's. */

const REPOSITORY = "/work/timber";

test("a worker whose agent is put to sleep keeps its place, until its sleeping chip is closed", async () => {
	const engine = createMockEngine(sampleRepositories);
	await engine.savePreferences({ showOrchestration: true });
	const state = async () => (await engine.readDispatches(REPOSITORY))!;
	const settle = async (what: (now: DispatchState) => boolean = () => false) => {
		for (let turn = 0; turn < 200 && !what(await state()); turn += 1) await new Promise(resolve => setTimeout(resolve, 0));
	};
	const agent = async (path: string) => (await engine.listTerminals()).find(session => session.path === path && session.kind === "agent");

	await engine.changeDispatchQueue({ repository: REPOSITORY, change: { kind: "limit", limit: 1 } });
	// Quick fixes, so no tracker decides what waits.
	const fixes = ["fix-one", "fix-two"].map(branch => ({ branch, brief: "Fix it", workflow: null, agent: "Claude Code" }));
	expect(await engine.dispatchIssues({ repository: REPOSITORY, issues: [], fixes })).toEqual({ outcome: "started" });
	await settle(now => now.workers[0]?.place === true);
	const [worker] = (await state()).workers;
	const session = (await agent(worker!.worktree))!;

	const [outcome] = await engine.sleepSessions({ sessions: [session.id] });
	if (outcome?.outcome !== "asleep") throw new Error(JSON.stringify(outcome));
	await settle();
	expect(await agent(worker!.worktree)).toBeUndefined();
	expect((await state()).taken).toBe(1);
	expect((await state()).queue).toMatchObject([{ branch: "fix-two" }]);

	await engine.dropSavedSession(outcome.tag);
	await settle(now => now.workers.length === 2);
	expect((await state()).queue).toEqual([]);
});

test("a race makes an arena of linked attempts, each with its agent, and a pick keeps one", async () => {
	const engine = createMockEngine(sampleRepositories);
	await engine.savePreferences({ showOrchestration: true });
	const state = async () => (await engine.readDispatches(REPOSITORY))!;
	const settle = async (what: (now: DispatchState) => boolean) => {
		for (let turn = 0; turn < 200 && !what(await state()); turn += 1) await new Promise(resolve => setTimeout(resolve, 0));
	};
	const tracker = (await engine.readIssueTrackers(REPOSITORY));
	if (!tracker.ok || tracker.defaultTracker === null) throw new Error(JSON.stringify(tracker));
	const open = await engine.listIssues({ repository: REPOSITORY, list: "open", tracker: "github" });
	if (!open.ok || open.outcome !== "found") throw new Error(JSON.stringify(open));
	const free = open.issues.find(one => one.worktree === null && one.assignee === null && one.blocked !== true)!;
	const racers = [{ agent: "Claude Code" }, { agent: "Codex" }];

	expect(await engine.dispatchIssues({ repository: REPOSITORY, issues: [{ tracker: "github", key: free.key, workflow: null, agent: null, racers }] })).toEqual({ outcome: "started" });
	await settle(now => now.workers.length === 2 && now.workers.every(worker => worker.place === true));
	expect((await state()).failures).toEqual([]);
	expect((await state()).workers.map(worker => [worker.agent, worker.attempt!.label])).toEqual([["Claude Code", "claude-1"], ["Codex", "codex-1"]]);
	const listed = (await engine.listRepositories()).find(repository => repository.path === REPOSITORY)!;
	const worktrees = (await state()).workers.map(worker => listed.worktrees.find(worktree => worktree.path === worker.worktree)!);
	expect(worktrees.map(worktree => worktree.issue)).toMatchObject([{ kind: "linked", key: free.key }, { kind: "linked", key: free.key }]);

	const arena = (await state()).workers[0]!.attempt!.arena;
	// A winner takes the arena's name only once nothing runs in it.
	const winner = (await state()).workers[1]!.worktree;
	await Promise.all((await engine.listTerminals()).filter(session => session.path === winner).map(session => engine.closeTerminal(session.id)));
	expect(await engine.pickArena({ repository: REPOSITORY, arena, winner: "codex-1", takeName: true })).toMatchObject({ outcome: "picked" });
	await settle(now => now.workers.length === 1);
	expect((await state()).workers).toMatchObject([{ agent: "Codex", attempt: { label: "codex-1", kept: true } }]);
	expect((await state()).workers[0]!.worktree.endsWith(`/${arena}`)).toBe(true);
});

test("a removed worktree takes what is kept of it, and a send not answered is refused (issue 1399)", async () => {
	const engine = createMockEngine(sampleRepositories);
	await engine.savePreferences({ showOrchestration: true });
	const state = async () => (await engine.readDispatches(REPOSITORY))!;
	const settle = async (done: () => Promise<boolean>) => {
		for (let turn = 0; turn < 200 && !await done(); turn += 1) await new Promise(resolve => setTimeout(resolve, 0));
	};
	const fixes = [{ branch: "fix-one", brief: "Fix it", workflow: null, agent: "Claude Code" }];
	expect(await engine.dispatchIssues({ repository: REPOSITORY, issues: [], fixes })).toEqual({ outcome: "started" });
	await settle(async () => (await state()).workers[0]?.place === true);
	const { worktree } = (await state()).workers[0]!;
	const orchestrator = await engine.openTerminal({ repository: REPOSITORY, worktree: REPOSITORY, agent: "Claude Code", orchestrator: {}, cols: 80, rows: 24 });
	if (orchestrator.outcome !== "opened") throw new Error(JSON.stringify(orchestrator));
	// No plan is approved, so the message waits for the person's press and the command for its answer.
	const id = (await engine.crewCommand(orchestrator.session.id, { command: "send", worker: "worker:fix-one", text: "Go on." }))!;
	expect(await engine.crewReply(id)).toBeNull();
	const waiting = async () => (await engine.readFollowUps(REPOSITORY))!.followUps;
	expect(await waiting()).toHaveLength(1);
	await Promise.all((await engine.listTerminals()).filter(session => session.path === worktree).map(session => engine.closeTerminal(session.id)));
	const preview = await engine.previewDone({ repository: REPOSITORY, path: worktree, options: { keepBranch: true, keepIgnored: false, base: null, review: "keep" } });
	if (preview.outcome !== "previewed") throw new Error(JSON.stringify(preview));
	expect(await engine.applyDone({ repository: REPOSITORY, path: worktree, preview: preview.id })).toMatchObject({ outcome: "removed" });
	// The worktree is gone, but a listing Timber could not make drops nothing, asked for or heard.
	engine.failTimber(REPOSITORY, "Timber could not list.");
	await engine.listRepositories();
	engine.announceChange(REPOSITORY);
	await settle(async () => false);
	expect((await state()).workers).toHaveLength(1);
	expect(await waiting()).toHaveLength(1);
	engine.failTimber(REPOSITORY, null);
	await engine.listRepositories();
	expect((await state()).workers).toEqual([]);
	expect(await waiting()).toEqual([]);
	expect(await engine.crewReply(id)).toMatchObject({ outcome: "refused", reason: "The worker's worktree was removed." });
});
