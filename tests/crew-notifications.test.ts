import { describe, expect, spyOn, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import { orchestratorSession } from "../src/shared/orchestrator";
import type { Attention } from "../src/shared/attention";
import type { CrewQuestion } from "../src/shared/crew";
import * as planRunner from "../src/shared/crew-plan-runner";
import * as crewWatch from "../src/shared/crew-watch";
import * as switchRunner from "../src/shared/orchestrator-switch-runner";
import { mutedNoticeId } from "../src/shared/status-notices";
import type { TerminalSession } from "../src/shared/terminal";

/**
 * A crew run's notifications (issue 1514) through the mock engine, which
 * links the alert policy, the crew watch, and the crew notices as the main
 * process does.
 */

const REPOSITORY = "/work/timber";
const COVERED = { visible: true, focused: true, selected: null, session: null, cover: { kind: "orchestration" as const, repository: REPOSITORY } };
const AWAY = { visible: true, focused: false, selected: null, session: null };

async function settle(done: () => Promise<boolean> | boolean = () => false): Promise<void> {
	for (let turn = 0; turn < 200 && !await done(); turn += 1) await new Promise(resolve => setTimeout(resolve, 0));
}

/** An engine with Orchestration on, the window unfocused, and its orchestrator running. */
async function crewRun() {
	const engine = createMockEngine(sampleRepositories);
	await engine.savePreferences({ showOrchestration: true });
	engine.attend(AWAY);
	const opened = await engine.openTerminal({ repository: REPOSITORY, worktree: REPOSITORY, agent: "Claude Code", orchestrator: {}, cols: 80, rows: 24 });
	if (opened.outcome !== "opened") throw new Error("The orchestrator did not start.");
	const orchestrator = opened.session.id;
	const titles = () => engine.notices().map(notice => notice.title);
	/** The orchestrator's `timber crew` command, taken up as the main process does at its next beat. */
	const run = async (command: Parameters<typeof engine.crewCommand>[1]) => engine.crewReply((await engine.crewCommand(orchestrator, command))!);
	const propose = async () => {
		await run({ command: "propose", text: JSON.stringify({ tasks: [{ title: "Fix a typo", brief: "Fix it.", branch: "fix-typo" }] }) });
		await settle(() => titles().includes("A plan waits for your approval"));
		return (await engine.readCrewPlan(REPOSITORY))!.proposed!;
	};
	/** The agent of a worker the person dispatched, or with `handedOut` one the orchestrator did. */
	const worker = async (handedOut: boolean) => {
		if (handedOut) {
			const proposed = await propose();
			await engine.decideCrewPlan({ repository: REPOSITORY, planId: proposed.id, decision: "approve", revision: proposed.revision, rows: proposed.rows });
			await run({ command: "delegate", worker: "worker:fix-typo", text: "Fix it." });
		} else {
			await engine.dispatchIssues({ repository: REPOSITORY, issues: [], fixes: [{ branch: "fix-mine", brief: "Fix it", workflow: null, agent: "Claude Code" }] });
		}
		await settle(async () => (await engine.readDispatches(REPOSITORY))!.workers[0]?.place === true);
		const { worktree } = (await engine.readDispatches(REPOSITORY))!.workers[0]!;
		const agent = (await engine.listTerminals()).find(session => session.path === worktree && session.kind === "agent")!;
		await settle();
		return agent.id;
	};
	const of = (session: string) => engine.notices().filter(notice => notice.session === session).map(notice => notice.title);
	return { engine, orchestrator, titles, propose, worker, of };
}

describe("a crew run's notifications (issue 1514)", () => {
	test("a waiting plan notifies once, goes once decided, and a click on it opens the Orchestration board", async () => {
		const { engine, titles, propose } = await crewRun();
		const proposed = await propose();
		expect(titles()).toEqual(["A plan waits for your approval"]);
		const opened: string[] = [];
		const shown: string[] = [];
		engine.onShowOrchestration(repository => void opened.push(repository));
		engine.onShowSession(id => void shown.push(id));
		engine.clickNotice(engine.notices()[0]!.session);
		expect(opened).toEqual([REPOSITORY]);
		expect(shown).toEqual([]);

		await engine.decideCrewPlan({ repository: REPOSITORY, planId: proposed.id, decision: "send-back", revision: proposed.revision, comment: "Split it." });
		await settle(() => titles().length === 0);
		expect(titles()).toEqual([]);
	});

	test("none while the board is on screen", async () => {
		const { engine, titles, propose } = await crewRun();
		engine.attend(COVERED);
		await propose();
		await settle();
		expect(titles()).toEqual([]);
	});

	test("a handed out worker's Done says nothing and its Needs you still does", async () => {
		const { engine, worker, of } = await crewRun();
		const agent = await worker(true);
		engine.agentStatus(agent, "state=working");
		engine.agentStatus(agent, "state=done");
		await settle();
		expect(of(agent)).toEqual([]);
		engine.agentStatus(agent, "state=blocked");
		await settle(() => of(agent).length === 1);
		expect(of(agent)).toHaveLength(1);
	});

	test("a worker the person dispatched, and any worker with the setting off, is told as before", async () => {
		for (const mute of [true, false]) {
			const { engine, worker, of } = await crewRun();
			if (!mute) await engine.savePreferences({ muteWorkerNotifications: false });
			const agent = await worker(!mute);
			engine.agentStatus(agent, "state=working");
			engine.agentStatus(agent, "state=done");
			await settle(() => of(agent).length === 1);
			expect(of(agent)).toHaveLength(1);
		}
	});

	test("an orchestrator that stops leaves one summary of what was muted", async () => {
		const { engine, orchestrator, titles, worker } = await crewRun();
		const agent = await worker(true);
		engine.agentStatus(agent, "state=working");
		engine.agentStatus(agent, "state=done");
		await settle();
		await engine.closeTerminal(orchestrator);
		await settle(() => titles().includes("1 worker stopped while muted"));
		expect(titles().filter(title => title === "1 worker stopped while muted")).toHaveLength(1);
	});

	test("a switch of the orchestrator is not its stopping", async () => {
		const { engine, orchestrator, titles, worker } = await crewRun();
		const agent = await worker(true);
		engine.agentStatus(agent, "state=working");
		engine.agentStatus(agent, "state=done");
		await settle();
		// One shown for a moment would have reached the person, so each change is looked at.
		const shown: string[] = [];
		engine.onTerminalChanged(() => void shown.push(...titles()));
		expect(await engine.changeOrchestrator({ repository: REPOSITORY, session: orchestrator, change: { kind: "switch", agent: "Codex" } })).toEqual({ outcome: "done" });
		await settle();
		expect([...shown, ...titles()].filter(title => title.includes("muted"))).toEqual([]);
	});

	test("the window says what covers the worktree, and a click opens the board", async () => {
		const engine = createMockEngine(sampleRepositories);
		await engine.savePreferences({ showOrchestration: true });
		const told: Attention[] = [];
		const attend = engine.attend.bind(engine);
		engine.attend = next => {
			told.push(next);
			attend(next);
		};
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle(() => told.length > 0 && store.getState().preferences.showOrchestration);
		store.openOrchestration(REPOSITORY);
		expect(told.at(-1)!.cover).toEqual({ kind: "orchestration", repository: REPOSITORY });
		store.select(sampleRepositories.find(each => each.path === REPOSITORY)!.worktrees[0]!.id);
		expect(told.at(-1)!.cover).toBeNull();
		engine.clickNotice(mutedNoticeId(REPOSITORY));
		expect(store.getState().main).toEqual({ kind: "orchestration", repository: REPOSITORY });
	});
});

test("a tap opens the orchestrator that leads, not the shell an earlier one left (issue 1514)", () => {
	const session = (id: string, more: Partial<TerminalSession>) =>
		({ id, repository: REPOSITORY, path: REPOSITORY, orchestrator: true, kind: "agent", state: { kind: "running" }, ...more }) as TerminalSession;
	const shell = session("shell", { kind: "terminal" });
	expect(orchestratorSession([shell, session("lead", {})], REPOSITORY)?.id).toBe("lead");
	expect(orchestratorSession([shell], REPOSITORY)?.id).toBe("shell");
	expect(orchestratorSession([session("other", { repository: "/other" })], REPOSITORY)).toBeUndefined();
});

test("a question that waits for an orchestrator goes on waiting while one is switched (issue 1514)", async () => {
	let switching = false;
	let watched: crewWatch.CrewWatchParts | undefined;
	const makeWatch = crewWatch.createCrewWatch;
	const makePlans = planRunner.createCrewPlanRunner;
	const makeSwitches = switchRunner.createOrchestratorSwitchRunner;
	const spies = [
		spyOn(crewWatch, "createCrewWatch").mockImplementation(parts => makeWatch(watched = parts)),
		spyOn(planRunner, "createCrewPlanRunner").mockImplementation(parts => ({ ...makePlans(parts), personsQuestion: async () => "unled" as const })),
		spyOn(switchRunner, "createOrchestratorSwitchRunner").mockImplementation(parts => ({ ...makeSwitches(parts), switching: () => switching })),
	];
	try {
		createMockEngine(sampleRepositories);
		const question = { repository: REPOSITORY } as CrewQuestion;
		expect(await watched!.personsQuestion(question)).toBe("unled");
		switching = true;
		expect(await watched!.personsQuestion(question)).toBeNull();
	} finally {
		for (const spy of spies) spy.mockRestore();
	}
});
