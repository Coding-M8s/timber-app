import { afterEach, expect, spyOn, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { agentPullRequest } from "../src/mainview/engine/mock-pull-requests";
import type { OrchestratorSwitchView } from "../src/shared/orchestrator-switch";
import * as switchRunner from "../src/shared/orchestrator-switch-runner";

/**
 * The mock hears the outside events the main process hears (issue 1331):
 * both get their runners from ../src/shared/orchestration-wiring.ts, and
 * these are the four it did not pass on before.
 */

const REPOSITORY = "/work/timber";

const restores: (() => void)[] = [];
afterEach(() => restores.splice(0).forEach(restore => restore()));

async function settle(done: () => Promise<boolean> | boolean = () => false): Promise<void> {
	for (let turn = 0; turn < 200 && !await done(); turn += 1) await new Promise(resolve => setTimeout(resolve, 0));
}

/** One dispatched quick fix whose agent failed at its account's 5-hour limit. */
async function stoppedWorker() {
	const engine = createMockEngine(sampleRepositories);
	await engine.savePreferences({ showOrchestration: true });
	const fixes = [{ branch: "fix-one", brief: "Fix it", workflow: null, agent: "Claude Code" }];
	expect(await engine.dispatchIssues({ repository: REPOSITORY, issues: [], fixes })).toEqual({ outcome: "started" });
	await settle(async () => (await engine.readDispatches(REPOSITORY))!.workers[0]?.place === true);
	const { worktree } = (await engine.readDispatches(REPOSITORY))!.workers[0]!;
	const agent = (await engine.listTerminals()).find(session => session.path === worktree && session.kind === "agent")!;
	const resetsAt = new Date(Date.now() + 3_600_000).toISOString();
	engine.setUsage("claude", { state: "read", windows: [{ label: "5-hour", percentUsed: 100, resetsAt, model: null }], asOf: Date.now() });
	engine.agentStatus(agent.id, "state=working");
	await settle();
	engine.agentStatus(agent.id, "state=error");
	const card = async () => (await engine.readWorkerLimits(REPOSITORY))!.workers.find(one => one.worktree === worktree);
	await settle(async () => (await card())?.stopped !== undefined);
	expect((await card())?.stopped).toBeDefined();
	return { engine, worktree, agent, card };
}

test("an agent that goes on before the reset drops the message that waited for it", async () => {
	const { engine, worktree, agent } = await stoppedWorker();
	expect(await engine.changeWorkerLimit({ repository: REPOSITORY, worktree, change: { kind: "wait" } })).toEqual({ outcome: "done" });
	const waiting = async () => (await engine.readFollowUps(REPOSITORY))!.followUps;
	expect(await waiting()).toMatchObject([{ worktree }]);

	engine.agentStatus(agent.id, "state=working");
	await settle(async () => (await waiting()).length === 0);
	expect(await waiting()).toEqual([]);
});

test("a read of the pull requests tells the worker limits, so a merged one is no longer stopped", async () => {
	const { engine, worktree, card } = await stoppedWorker();
	engine.setPullRequests(REPOSITORY, { ok: true, worktrees: [{ path: worktree, branch: "fix-one", outcome: "found", pullRequest: { ...agentPullRequest("timber", "fix-one", 7), state: "merged" } }] });

	await engine.readPullRequests(REPOSITORY);
	await settle(async () => (await card())?.stopped === undefined);
	expect((await card())?.stopped).toBeUndefined();
});

test("saved preferences tell the orchestrator's switch", async () => {
	const engine = createMockEngine(sampleRepositories);
	await engine.savePreferences({ showOrchestration: true });
	const told: OrchestratorSwitchView[] = [];
	engine.onOrchestratorSwitchChanged(view => told.push(view));
	expect((await engine.openTerminal({ repository: REPOSITORY, worktree: REPOSITORY, agent: "Claude Code", orchestrator: {}, cols: 80, rows: 24 })).outcome).toBe("opened");
	await settle(() => told.at(-1)?.lead != null);
	expect(told.at(-1)?.lead).toMatchObject({ from: "Claude Code" });

	await engine.savePreferences({ showOrchestration: false });
	await settle(() => told.at(-1)?.lead === null);
	expect(told.at(-1)).toEqual({ repository: REPOSITORY, lead: null });
});

/**
 * A turn's look at the switch changes nothing the look at the same session's
 * change does not, so only the looks can be counted: one for the change, and
 * one for the turn.
 */
test("an agent's turn makes the orchestrator's switch look", async () => {
	const looks: string[] = [];
	const make = switchRunner.createOrchestratorSwitchRunner;
	const spy = spyOn(switchRunner, "createOrchestratorSwitchRunner").mockImplementation(parts => {
		const runner = make(parts);
		return { ...runner, look: repository => (looks.push(repository), runner.look(repository)) };
	});
	restores.push(() => spy.mockRestore());
	const engine = createMockEngine(sampleRepositories);
	const opened = await engine.openTerminal({ repository: REPOSITORY, worktree: REPOSITORY, agent: "Claude Code", cols: 80, rows: 24 });
	if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
	await settle();
	looks.length = 0;

	engine.agentStatus(opened.session.id, "state=working");
	await settle();
	expect(looks).toEqual([REPOSITORY, REPOSITORY]);
});
