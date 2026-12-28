import { expect, test } from "bun:test";
import { type OrchestrationOptions, createAppOrchestration } from "../src/bun/engine-parts";
import type { AgentSetting } from "../src/shared/agent";
import { defaultPreferences } from "../src/shared/preferences";
import { PLAN_NOW, REPOSITORY, issue, listedIssue, pathOf, planRead, settle } from "./support/dispatch-scene";

type Parts = Parameters<typeof createAppOrchestration>[0];

/** The app's runners over these parts, with every option a test does not give left quiet; answers Dispatch. */
function dispatchesOver(parts: object, options: object) {
	const quiet = () => {};
	return createAppOrchestration(parts as Parts, {
		copy: { sessionsKnown: () => true, quitting: () => false, hostTaken: () => false, sessionsElsewhere: () => false, openedElsewhere: () => false },
		tell: { dispatches: quiet, followUps: quiet, workerLimits: quiet, reviewLoops: quiet, crewPlan: quiet, orchestratorSwitch: quiet, crew: quiet },
		sleepingOrchestratorWorktrees: () => [],
		...options,
	} as unknown as OrchestrationOptions).dispatches;
}

/** What the main process gives Dispatch of the plan limits (issue 1230): the reader, the orchestrators, and the two amounts. */
test("the plan limits come from the reader, the orchestrators from the sessions and sleeping ones, the amounts from Settings", async () => {
	const asked: string[] = [];
	const accounts: string[] = [];
	let queue: unknown[] = [];
	const preferences = { ...defaultPreferences(), showOrchestration: true, planHoldPercent: 5, orchestratorReservePercent: 30 };
	const dispatches = dispatchesOver({
		repositories: { watchTargets: async () => [{ path: REPOSITORY }], includes: async () => true, find: async () => null, findKnown: async () => null },
		preferences: { load: async () => preferences },
		terminals: { list: () => [], followUpSessions: () => [], orchestratorAgents: () => ["Claude Code"], commandProgram: () => null, locateAgent: () => ({ state: "missing" }), open: async () => ({ outcome: "failed", message: "" }) },
		crew: { questions: () => [], reportsSaved: async () => {} },
	}, {
		saved: {
			read: async () => structuredClone({ workers: [], queue, limit: 3 }) as never,
			change: async (_repository: string, next: (saved: never) => { queue: unknown[] }) => void (queue = next({ workers: [], queue: queue as never, limit: 3 } as never).queue),
		},
		create: async () => { throw new Error("Nothing starts."); },
		workflows: async () => ({ ok: true, workflows: [] }) as never,
		setupWait: async () => null,
		changed: () => {},
		setMergeBase: async () => true,
		listIssues: async () => ({ ok: true, outcome: "found", issues: [listedIssue("51")], truncated: false, sprint: null }),
		readIssueDetails: async () => ({ ok: false, message: "No tracker." }) as never,
		searchIssues: async () => ({ ok: false, message: "No tracker." }) as never,
		arenas: {} as never,
		updateIssue: async () => ({ outcome: "failed", reason: "failed", message: "No tracker.", detail: null }),
		sleeping: () => [],
		// The only one on the worker's account.
		sleepingOrchestrators: () => ["Codex"],
		usage: {
			planFor: async (row: AgentSetting) => {
				asked.push(row.name);
				// 20% left: held only where the 30 of the reserve are added to the 5.
				return planRead("codex", 80, { readAt: Date.now(), hours: (Date.now() - PLAN_NOW) / 3_600_000 + 1 });
			},
			accountFor: (row: AgentSetting) => {
				accounts.push(row.name);
				return row.command.split(" ")[0]!;
			},
		},
	});
	await dispatches.dispatch({ repository: REPOSITORY, issues: [issue("51")] });
	await settle();
	expect(asked).toEqual(["Codex"]);
	expect(accounts).toContain("Codex");
	expect((await dispatches.read(REPOSITORY))!.queue[0]!.limit?.why).toBe("Codex's 5-hour limit has 20% left, kept for the orchestrator.");
	dispatches.forget(REPOSITORY);
});

test("a place is held by an agent that sleeps, found in the last listing by its worktree's id", async () => {
	const dispatches = dispatchesOver({
		repositories: { watchTargets: async () => [{ path: REPOSITORY }], includes: async () => true, find: async () => null, findKnown: async () => ({ worktrees: [{ id: "id-51", path: pathOf("51") }] }) },
		preferences: { load: async () => defaultPreferences() },
		terminals: { list: () => [], followUpSessions: () => [], orchestratorAgents: () => [], commandProgram: () => null },
		crew: { questions: () => [] },
	}, {
		saved: { read: async () => ({ workers: [{ ...issue("51"), worktree: pathOf("51") }], queue: [], limit: 3 }), change: async () => {} },
		sleeping: () => ["id-51"],
		sleepingOrchestrators: () => [],
		usage: { planFor: async () => null, accountFor: () => null },
	});
	expect((await dispatches.read(REPOSITORY))!.taken).toBe(1);
});
