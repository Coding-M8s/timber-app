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
