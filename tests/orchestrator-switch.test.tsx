import { describe, expect, spyOn, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ORCHESTRATOR_SWITCH_TEXT, OrchestratorSwitchPanel, withOffers } from "../src/mainview/components/OrchestratorSwitch";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import type { AgentSetting } from "../src/shared/agent";
import type { AgentSignInKinds } from "../src/shared/agent-rules";
import type { CrewQuestion } from "../src/shared/crew";
import { issueWorker, noCrewPlan } from "../src/shared/crew-plan";
import { programByName } from "../src/shared/dispatch-offer";
import type { FollowUpSession } from "../src/shared/follow-up";
import { NOTHING_WAITS, ORCHESTRATOR_BRIEF, PICK_BLOCKS, PICK_CHANGED, PICK_LOCKED, pickMessage } from "../src/shared/orchestrator";
import { ORCHESTRATOR_REVIEWS } from "../src/shared/crew-plan";
import { type LeadFacts, type OrchestratorChange, type OrchestratorSwitch, type OrchestratorSwitchView, orchestratorHandover, readLead, readOrchestratorChange } from "../src/shared/orchestrator-switch";
import { type OrchestratorSwitchParts, createOrchestratorSwitchRunner } from "../src/shared/orchestrator-switch-runner";
import type { Repository } from "../src/shared/model";
import type { OpenTerminalRequest, TerminalSession } from "../src/shared/terminal";
import { manualClock } from "./support/clock";
import { REPOSITORY, pathOf, planRead, settle, setUp } from "./support/dispatch-scene";
import { until } from "./support/runtime";

/** The switch of a repository's orchestrator (issue 1249). */

const FACTS: LeadFacts = {
	goal: "Ship the parser.", paused: true, proposed: true, reviewed: false,
	questions: [
		{ id: "q1", worker: "GH-12", text: "Which port?" },
		{ id: "q2", worker: "GH-13", text: "Drop the table?", passed: true },
	],
	decisions: ["The person sent the plan back: smaller tasks."],
	waiting: ["Starting GH-14, outside the plan"],
	tasks: [{ worker: "GH-12", title: "Parser", agent: "Codex", state: "running", pull: "PR #5", checks: "failing", report: "Half done.", answered: "Asked: Which file? Answered: parser.ts", queued: true }],
};

describe("what the new orchestrator is told", () => {
	const told = orchestratorHandover({ from: "Claude Code", stopped: true, questions: ["Merge it?"] }, FACTS);

	test("has the plan, each worker's state and report, the open questions, and what was decided", () => {
		for (const part of [
			"from Claude Code, which stopped at its plan limit", "Merge it?", "GH-12, questionId q1: Which port?", "questionId q2, left to the person, so do not answer it: Drop the table?",
			"The person sent the plan back: smaller tasks.", "Starting GH-14, outside the plan", "Goal: Ship the parser.", "The person paused the run", "A plan waits for the person's decision.",
			"GH-12: running, Parser, on Codex, PR #5, checks failing, its result still waits for timber crew wait", "Half done.", "Answered: parser.ts",
		]) expect(told).toContain(part);
	});

	test("hears that the app reviews the pull requests, only when it does (issue 1245)", () => {
		expect(told).not.toContain(ORCHESTRATOR_REVIEWS);
		expect(orchestratorHandover({ from: null, stopped: false, questions: [] }, { ...FACTS, reviewed: true })).toContain(ORCHESTRATOR_REVIEWS);
	});

	test("keeps the questions and decisions when the reports are long", () => {
		const tasks = Array.from({ length: 40 }, (_, at) => ({ ...FACTS.tasks[0]!, worker: `GH-${at}`, report: "x".repeat(16_000) }));
		const long = orchestratorHandover({ from: null, stopped: false, questions: [] }, { ...FACTS, tasks });
		expect(long).toContain("GH-13, questionId q2");
		expect(long).toContain("The person sent the plan back");
		expect(long).toContain("from the agent before you.");
		expect(new TextEncoder().encode(long).length).toBeLessThan(32 * 1024);
	});
});

describe("what is read back", () => {
	test("a record with no history and no switch is none", () => {
		expect(readLead({ history: [] })).toBeNull();
		expect(readLead("Claude Code")).toBeNull();
		expect(readLead({ history: [{ agent: "" }, { agent: "Codex", provider: 4, model: "gpt" }], pending: { to: 2 } })).toEqual({ history: [{ agent: "Codex", provider: null, account: null, model: "gpt" }] });
	});

	test("a change names its repository, the orchestrator seen, and what to do", () => {
		const change: OrchestratorChange = { kind: "switch", agent: "Codex" };
		expect(readOrchestratorChange({ repository: "/r", session: null, change })).toEqual({ repository: "/r", session: null, change });
		for (const wrong of [null, { repository: "/r", change }, { repository: "/r", session: "s", change: { kind: "switch" } }, { repository: "", session: "s", change }]) expect(readOrchestratorChange(wrong)).toBeNull();
	});
});

const lead = (name: string, change: Partial<FollowUpSession> = {}): FollowUpSession => ({
	id: `id ${name}`, agent: name === "Claude Code" ? "claude" : "codex", name, conversation: null, block: null, state: "done", worked: true, asks: false, ...change,
});

const AGENTS: AgentSetting[] = [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }];

/** A repository whose approved plan has one task, led by Claude Code, over sessions and plan limits a test drives. */
async function scene(agents: AgentSetting[] = AGENTS) {
	const dispatch = setUp();
	const state = {
		running: lead("Claude Code") as FollowUpSession | null, asleep: false, enabled: true, ready: true, elsewhere: null as string | null, openFails: null as string | null,
		signInKinds: {} as AgentSignInKinds, facts: FACTS,
	};
	const happened: string[] = [];
	const opened: { request: OpenTerminalRequest; brief: string }[] = [];
	const told: OrchestratorSwitchView[] = [];
	const questions: CrewQuestion[] = [];
	const plans = new Map<string, ReturnType<typeof planRead>>();
	const parts: OrchestratorSwitchParts = {
		saved: dispatch.parts.saved,
		crewPlans: {
			inTurn: (_repository, run) => run(),
			async facts(_repository, left) {
				happened.push(`facts left by ${left}`);
				return state.facts;
			},
			underWay: async () => false,
			waiting: async () => NOTHING_WAITS,
			handOn: async () => {},
			decisionsTold: async () => {},
		},
		chat: () => null,
		lead: async () => ({ ok: false, message: "No chat is picked here." }),
		openPicked: async () => ({ outcome: "failed", message: "No chat is picked here." }),
		unleadSleeping: async () => {},
		repositories: async () => [REPOSITORY],
		includes: async path => path === REPOSITORY,
		preferences: async () => ({ agents, agentSignInKinds: state.signInKinds, showOrchestration: state.enabled, crews: { list: [], default: "", repositories: {} } }),
		programOf: programByName,
		installed: () => true,
		planFor: async row => plans.get(row.name) ?? null,
		accountFor: row => row.command,
		orchestrator: async () => state.running,
		asleep: async () => state.asleep,
		async close(id) {
			happened.push(`close ${id}`);
			state.running = null;
		},
		async open(request, brief) {
			happened.push(`open ${request.agent}`);
			opened.push({ request, brief });
			if (state.openFails !== null) return { outcome: "failed", message: state.openFails };
			state.running = lead(request.agent!, { id: `next ${opened.length}`, state: "working" });
			return { outcome: "opened", session: {} as never };
		},
		questions: () => questions,
		leftSaved: async () => void happened.push("folder saved"),
		ready: () => state.ready,
		elsewhere: () => state.elsewhere,
		tell: view => void told.push(view),
		clock: dispatch.parts.clock!,
	};
	const delegated = issueWorker("github", "12");
	await dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, workers: [{ worktree: pathOf("12"), tracker: "github", key: "12", workflow: null, agent: "Codex", delegated }], crewPlan: noCrewPlan() }));
	const runner = createOrchestratorSwitchRunner(parts);
	const read = async (offers = false) => (await runner.read(REPOSITORY, offers))!.lead;
	const offered = async () => (await read(true))!.offers.map(offer => offer.agent);
	const change = (change: OrchestratorChange, session = state.running?.id ?? null) => runner.change({ repository: REPOSITORY, session, change });
	const to = (agent: string, session?: string | null) => change({ kind: "switch", agent }, session);
	/** The agent's 5-hour window is used up, and resets in two hours. */
	const usedUp = (name: string) => plans.set(name, planRead(name === "Claude Code" ? "claude" : "codex", 100));
	const record = () => dispatch.saved().lead;
	return { dispatch, state, happened, opened, told, questions, plans, parts, runner, read, offered, change, to, usedUp, record };
}

describe("switching the orchestrator", () => {
	test("works with no limit: only the orchestrator is closed, and the new one gets the run", async () => {
		const one = await scene();
		one.questions.push({ session: "id Claude Code", id: "a", text: "Merge it?" } as CrewQuestion, { session: "a worker", id: "b", text: "Which port?" } as CrewQuestion);
		expect(await one.read()).toEqual({ session: "id Claude Code", from: "Claude Code", offers: [], led: [] });
		expect(await one.offered()).toEqual(["Codex"]);
		expect(await one.to("Codex")).toEqual({ outcome: "done" });
		expect(one.happened).toEqual(["close id Claude Code", "folder saved", "facts left by id Claude Code", "open Codex"]);
		const [{ request, brief }] = one.opened as [(typeof one.opened)[number]];
		expect(request).toMatchObject({ repository: REPOSITORY, worktree: REPOSITORY, agent: "Codex", orchestrator: {} });
		expect(brief.startsWith(ORCHESTRATOR_BRIEF)).toBe(true);
		for (const part of ["from Claude Code.", "Merge it?", "Half done."]) expect(brief).toContain(part);
		expect(brief).not.toContain("questionId b");
		expect(one.record()).toMatchObject({ history: [{ agent: "Claude Code" }, { agent: "Codex", provider: "openai" }], session: "next 1", handover: brief });
		expect(one.record()!.pending).toBeUndefined();
		expect((await one.read())!.led).toEqual(["Claude Code", "Codex"]);
		// The workers are as they were.
		expect(one.dispatch.saved().workers).toHaveLength(1);
	});

	test("one stopped at its limit is told of with who can take over, and why", async () => {
		const one = await scene();
		one.usedUp("Claude Code");
		one.state.running = lead("Claude Code", { state: "error" });
		await one.runner.look(REPOSITORY);
		expect(one.told.at(-1)!.lead).toMatchObject({ stopped: { why: "Claude Code's 5-hour limit is used up." }, offers: [{ agent: "Codex", command: "codex" }] });
		expect(one.record()!.history).toMatchObject([{ agent: "Claude Code", out: true }]);
		expect(await one.to("Codex")).toEqual({ outcome: "done" });
		expect(one.opened[0]!.brief).toContain("which stopped at its plan limit");
	});

	test("one stopped at its limit is looked at again, until its repository is removed (issue 1407)", async () => {
		const one = await scene();
		one.usedUp("Claude Code");
		one.state.running = lead("Claude Code", { state: "error" });
		const before = one.dispatch.timers().length;
		await one.runner.look(REPOSITORY);
		expect(one.dispatch.timers()).toHaveLength(before + 1);
		one.plans.clear();
		one.dispatch.pass(5 * 60_000);
		await settle();
		expect(one.told.at(-1)!.lead?.stopped).toBeUndefined();
		one.usedUp("Claude Code");
		await one.runner.look(REPOSITORY);
		const told = one.told.length;
		one.runner.forget(REPOSITORY);
		await settle();
		expect(one.dispatch.timers()).toHaveLength(before);
		await one.runner.look(REPOSITORY);
		expect(one.told).toHaveLength(told + 1);
	});

	test("works when the old one was closed already", async () => {
		const one = await scene();
		await one.runner.look(REPOSITORY);
		one.state.running = null;
		expect(await one.read()).toEqual({ session: null, from: "Claude Code", offers: [], led: [] });
		expect(await one.to("Codex")).toEqual({ outcome: "done" });
		expect(one.happened).toEqual(["folder saved", "facts left by id Claude Code", "open Codex"]);
		expect(one.opened[0]!.brief).toContain("from Claude Code.");
	});

	test("has nothing to switch with no orchestrator and no run", async () => {
		const one = await scene();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, workers: [] }));
		one.state.running = null;
		expect(await one.read()).toBeNull();
		expect(await one.to("Codex")).toEqual({ outcome: "refused", message: "There is no orchestrator to switch." });
		expect(one.opened).toEqual([]);
	});

	test("an orchestrator whose sign-in is not said still has offers", async () => {
		const one = await scene([{ name: "OpenCode", command: "opencode" }, ...AGENTS]);
		one.state.running = lead("OpenCode", { agent: "opencode" });
		expect(await one.offered()).toEqual(["Claude Code", "Codex"]);
	});

	test("a second account of a provider whose limit is used up is never offered, also after another switch", async () => {
		const one = await scene([...AGENTS, { name: "Claude Work", command: "claude-work", agent: "claude" }]);
		one.usedUp("Claude Code");
		one.state.running = lead("Claude Code", { state: "error" });
		expect(await one.offered()).toEqual(["Codex"]);
		expect(await one.to("Claude Work")).toEqual({ outcome: "refused", message: "Claude Work would use a second account of a provider this orchestrator used already." });
		expect(one.happened).toEqual([]);
		expect(await one.to("Codex")).toEqual({ outcome: "done" });
		expect(await one.offered()).not.toContain("Claude Work");
	});

	test("refuses before it closes anything", async () => {
		const one = await scene();
		const refused = async (message: string, agent = "Codex", session?: string) => expect(await one.to(agent, session)).toEqual({ outcome: "refused", message });
		await refused("The orchestrator changed meanwhile. Look at its tile again.", "Codex", "an older one");
		await refused("Claude Code leads already.", "Claude Code");
		await refused("There is no agent named Nobody in Settings, Agents.", "Nobody");
		one.usedUp("Codex");
		await refused("Codex is at its plan limit.");
		one.plans.clear();
		one.state.enabled = false;
		await refused("Orchestration is off.");
		one.state.enabled = true;
		one.state.ready = false;
		await refused("Timber is still looking for its sessions.");
		one.state.ready = true;
		one.state.elsewhere = "Another copy has the queue.";
		await refused("Another copy has the queue.");
		expect(one.happened).toEqual([]);
		expect(await one.runner.change({ repository: "/not/listed", session: null, change: { kind: "dismiss" } })).toEqual({ outcome: "refused", message: "That repository is not in this app's list." });
		expect(await one.runner.change({ repository: REPOSITORY })).toMatchObject({ outcome: "refused" });
	});

	test("closes and starts in the crew plan's turn", async () => {
		const one = await scene();
		one.parts.crewPlans = {
			...one.parts.crewPlans,
			async inTurn(_repository, run) {
				one.happened.push("turn begins");
				try {
					return await run();
				} finally {
					one.happened.push("turn ends");
				}
			},
		};
		expect(await one.to("Codex")).toEqual({ outcome: "done" });
		expect(one.happened).toEqual(["turn begins", "close id Claude Code", "folder saved", "facts left by id Claude Code", "open Codex", "turn ends"]);
	});

	test("one that changed while its turn was waited for is not closed", async () => {
		const one = await scene();
		await one.runner.look(REPOSITORY);
		const before = one.record();
		one.parts.crewPlans = {
			...one.parts.crewPlans,
			inTurn(_repository, run) {
				one.state.running = lead("Claude Code", { id: "by hand" });
				return run();
			},
		};
		expect(await one.to("Codex")).toEqual({ outcome: "refused", message: "The orchestrator changed meanwhile. Look at its tile again." });
		expect(one.happened).toEqual([]);
		// Kept as it was before the switch, then caught up with the one that runs now.
		expect(one.record()).toEqual({ ...before!, session: "by hand" });
	});

	test("one that sleeps is woken or closed first", async () => {
		const one = await scene();
		one.state.running = null;
		one.state.asleep = true;
		expect(await one.read()).toMatchObject({ asleep: true, offers: [] });
		expect(await one.to("Codex", null)).toEqual({ outcome: "refused", message: "The orchestrator sleeps. Press Start to wake it, or Stop to close it, then switch." });
		expect(one.happened).toEqual([]);
	});

	test("one that sleeps beside a running one stops the switch before anything is closed", async () => {
		const one = await scene();
		one.state.asleep = true;
		expect(await one.to("Codex")).toMatchObject({ outcome: "refused" });
		expect(one.happened).toEqual([]);
	});

	test("an agent the switch started and could not save keeps who led before, with their accounts", async () => {
		const one = await scene([...AGENTS, { name: "Claude Work", command: "claude-work", agent: "claude" }]);
		const before = { agent: "Claude Code", provider: "anthropic", account: "claude", out: true as const };
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, lead: { history: [before], pending: { to: "Codex", questions: [] } } }));
		one.state.running = lead("Codex");
		await one.runner.look(REPOSITORY);
		expect(one.record()).toMatchObject({ history: [before, { agent: "Codex" }] });
		expect(one.record()!.pending).toBeUndefined();
		expect(await one.offered()).not.toContain("Claude Work");
	});

	test("a limit that has reset is not said of the old one", async () => {
		const one = await scene();
		one.usedUp("Claude Code");
		one.state.running = lead("Claude Code", { state: "error" });
		await one.runner.look(REPOSITORY);
		one.plans.clear();
		one.state.running = lead("Claude Code");
		expect(await one.to("Codex")).toEqual({ outcome: "done" });
		expect(one.opened[0]!.brief).not.toContain("stopped at its plan limit");
	});

	test("a start that fails keeps the questions, and can be tried again or dismissed", async () => {
		const one = await scene();
		one.questions.push({ session: "id Claude Code", id: "a", text: "Merge it?" } as CrewQuestion);
		one.state.openFails = "codex: command not found";
		expect(await one.to("Codex")).toEqual({ outcome: "refused", message: "codex: command not found" });
		// The closed one's questions went with its folder.
		one.questions.length = 0;
		expect(await one.read()).toMatchObject({ session: null, unfinished: { to: "Codex", why: "codex: command not found" }, offers: [{ agent: "Claude Code" }, { agent: "Codex" }] });
		one.state.openFails = null;
		expect(await one.to("Codex")).toEqual({ outcome: "done" });
		expect(one.opened[1]!.brief).toContain("Merge it?");
		expect(one.record()!.failed).toBeUndefined();

		one.state.openFails = "no";
		await one.to("Claude Code");
		expect(await one.change({ kind: "dismiss" })).toEqual({ outcome: "done" });
		expect((await one.read())!.unfinished).toBeUndefined();
		expect(one.record()!.pending).toBeUndefined();
	});

	test("a switch another start got ahead of is over once that one runs", async () => {
		const one = await scene();
		one.state.openFails = "This repository's orchestrator already runs.";
		await one.to("Codex");
		one.state.running = lead("Claude Code", { id: "by hand" });
		await one.runner.look(REPOSITORY);
		expect(one.record()!.pending).toBeUndefined();
		expect((await one.read())!.unfinished).toBeUndefined();
	});

	test("a switch cut short by a quit is offered again, and never starts by itself", async () => {
		const one = await scene();
		one.parts.open = () => new Promise(() => {});
		void one.to("Codex");
		await settle();
		expect(await one.read()).toMatchObject({ switching: "Codex" });
		const after = createOrchestratorSwitchRunner({ ...one.parts, open: async () => { throw new Error("Started by itself."); } });
		after.lookAll();
		await settle();
		expect((await after.read(REPOSITORY, false))!.lead).toMatchObject({ unfinished: { to: "Codex", why: "The app closed before it started." } });
	});
});

describe("under the orchestrator's tile", () => {
	const lead: OrchestratorSwitch = { session: "s", from: "Codex", offers: [{ agent: "Claude Code", command: "claude" }], led: [] };
	const panel = (change: Partial<OrchestratorSwitch>, looking = false, failure: string | null = null) => renderToStaticMarkup(
		<OrchestratorSwitchPanel lead={{ ...lead, ...change }} looking={looking} busy={false} failure={failure} now={0} onChange={() => {}} onCopy={() => {}} />,
	);

	test("shows why it stopped, who takes over, the command, and what the new one gets", () => {
		const markup = panel({ stopped: { why: "Codex's 5-hour limit is used up.", resetsAt: new Date(3_600_000).toISOString() } });
		for (const part of ["5-hour limit is used up.", "Resets ", ORCHESTRATOR_SWITCH_TEXT.replaces("Codex"), "Continue with Claude Code", ">claude</pre>", "Workers keep running."]) expect(markup).toContain(part);
	});

	test("opened by hand, warns of a turn started since the offers were read", () => {
		const asked = { lead: { ...lead, offers: [{ agent: "Codex", command: "codex" }] } };
		expect(withOffers({ ...lead, offers: [], working: true }, asked)).toMatchObject({ working: true, offers: asked.lead.offers });
		expect(withOffers({ ...lead, offers: [] }, { lead: null }).noOffer).toBe(ORCHESTRATOR_SWITCH_TEXT.unread);
	});

	test("says what stands in the way", () => {
		expect(panel({ working: true })).toContain(ORCHESTRATOR_SWITCH_TEXT.working);
		expect(panel({ asleep: true })).toContain("It sleeps.");
		expect(panel({ asleep: true })).not.toContain("Continue with");
		expect(panel({ switching: "Claude Code" })).toContain("Handing over to Claude Code.");
		expect(panel({ switching: "Claude Code" })).not.toContain("Continue with");
		expect(panel({ unfinished: { to: "Claude Code", why: "It did not start." } })).toContain(ORCHESTRATOR_SWITCH_TEXT.dismiss);
		expect(panel({ offers: [], noOffer: "No other saved agent can take over now." })).toContain("No other saved agent");
		expect(panel({}, true)).toContain(ORCHESTRATOR_SWITCH_TEXT.looking);
		expect(panel({}, false, "Refused.")).toContain("Refused.");
		expect(panel({ led: ["Codex", "Claude Code"], handover: "the handover" })).toContain("Led by Codex, then Claude Code.");
	});
});

describe("in the pretend app", () => {
	const PATH = (sampleRepositories[0] as Repository).path;

	/** An orchestrator whose approved plan has one task, whose worker runs and has asked. */
	async function running() {
		const engine = createMockEngine(sampleRepositories);
		const store = createAppStore(engine, manualClock().schedule);
		store.start();
		await store.savePreferences({ showOrchestration: true });
		await store.runOrchestrator(PATH, { kind: "new", agent: "Claude Code" }, null);
		const sessionWhere = async (wanted: (one: TerminalSession) => boolean) => {
			let found: TerminalSession | undefined;
			await until(async () => (found = (await engine.listTerminals()).find(wanted)) !== undefined);
			return found!;
		};
		const old = await sessionWhere(one => one.orchestrator === true);
		const run = async (session: string, command: Parameters<typeof engine.crewCommand>[1]) => (await engine.crewCommand(session, command))!;
		const proposal = await run(old.id, { command: "propose", text: JSON.stringify({ goal: "Fix it.", tasks: [{ title: "Fix a typo", brief: "Fix the typo.", branch: "fix-typo" }] }) });
		await engine.crewReply(proposal);
		const proposed = (await engine.readCrewPlan(PATH))!.proposed!;
		await engine.decideCrewPlan({ repository: PATH, planId: proposed.id, decision: "approve", revision: proposed.revision, rows: proposed.rows });
		await engine.crewReply(await run(old.id, { command: "delegate", worker: "worker:fix-typo", text: "Fix the typo." }));
		const task = () => engine.readDispatches(PATH).then(state => state!.workers[0]);
		await until(async () => (await task())?.worktree !== undefined);
		const { worktree } = (await task())!;
		const worker = await sessionWhere(one => one.path === worktree && one.kind === "agent");
		const question = (await engine.askCrew(worker.id, "Which port?"))!;
		return { engine, store, old, worker, question, run, sessionWhere };
	}

	test("the worker keeps running, its question reaches the new one, and the old one can ask nothing", async () => {
		const one = await running();
		const answer = await one.store.changeOrchestrator({ repository: PATH, session: one.old.id, change: { kind: "switch", agent: "Codex" } });
		expect(answer).toEqual({ outcome: "done" });
		const next = await one.sessionWhere(each => each.orchestrator === true && each.state.kind === "running");
		expect(next.id).not.toBe(one.old.id);
		const sessions = await one.engine.listTerminals();
		expect(sessions.filter(each => each.orchestrator && each.state.kind === "running")).toHaveLength(1);
		expect(sessions.find(each => each.id === one.worker.id)?.state.kind).toBe("running");
		const view = await one.store.readOrchestratorSwitch(PATH, false);
		expect(view).toMatchObject({ session: next.id, led: ["Claude Code", "Codex"] });
		for (const part of ["Fix a typo", "Which port?", "from Claude Code."]) expect(view!.handover).toContain(part);

		// The old one is closed, so it can ask nothing more.
		expect(await one.engine.crewCommand(one.old.id, { command: "delegate", worker: "worker:fix-typo", text: "Again." })).toBeNull();
		const told = await one.run(next.id, { command: "wait" });
		let reply: Record<string, unknown> | null = null;
		await until(async () => (reply = await one.engine.crewReply(told)) !== null);
		expect(reply!).toMatchObject({ event: { questionId: one.question.id, text: "Which port?" } });
	});

	test("the tile's state follows: a stop shows by itself", async () => {
		const one = await running();
		await until(async () => (await one.store.readOrchestratorSwitch(PATH, false))?.session === one.old.id);
		await one.engine.closeTerminal(one.old.id);
		await until(() => Promise.resolve(one.store.getState().orchestratorSwitches[PATH]?.session === null));
		expect(await one.store.readOrchestratorSwitch(PATH, true)).toMatchObject({ from: "Claude Code", offers: expect.arrayContaining([expect.objectContaining({ agent: "Codex" })]) });
	});
});

describe("picking a chat as the orchestrator (issue 1557)", () => {
	const chat = (id: string, more: Partial<TerminalSession> = {}) => ({ id, repository: REPOSITORY, path: REPOSITORY, name: id, kind: "agent", state: { kind: "running" }, ...more }) as TerminalSession;
	const message = pickMessage(false, NOTHING_WAITS);

	/** The scene with one chat that can be picked. */
	async function picking() {
		const one = await scene();
		one.parts.chat = id => id === "other" ? chat("other") : id === "lead" ? chat("lead", { orchestrator: true, briefed: true }) : null;
		one.parts.lead = async (id, _repository, sent) => {
			one.happened.push(`lead ${id} ${sent === null ? "silent" : "told"}`);
			return { ok: true, session: chat(id, { orchestrator: true }) };
		};
		one.parts.unleadSleeping = async () => void one.happened.push("unlead sleeping");
		one.parts.crewPlans.handOn = async (_repository, session) => void one.happened.push(`hand on to ${session}`);
		const pick = (request: unknown) => one.runner.pick(request);
		return { ...one, pick, running: (session = "other", sent: string | null = message) => pick({ repository: REPOSITORY, chat: { session }, message: sent }) };
	}

	test("the chat takes the mark, the sleeping ones lose it, and the plan is handed on", async () => {
		const one = await picking();
		expect(await one.running()).toMatchObject({ outcome: "picked", session: { id: "other" } });
		expect(one.happened).toEqual(["lead other told", "unlead sleeping", "hand on to other"]);
	});

	test("the one that leads already and was told how changes nothing", async () => {
		const one = await picking();
		expect(await one.running("lead", null)).toMatchObject({ outcome: "picked" });
		expect(one.happened).toEqual([]);
	});

	test("nothing changes for a stale message, a chat that is gone, a locked list, or a request that names no chat", async () => {
		const one = await picking();
		expect(await one.running("other", null)).toEqual({ outcome: "refused", message: PICK_CHANGED });
		expect(await one.running("gone")).toEqual({ outcome: "refused", message: PICK_BLOCKS.gone });
		expect(await one.pick({ repository: REPOSITORY, chat: {}, message: null })).toMatchObject({ outcome: "refused" });
		expect(await one.pick({ repository: "/elsewhere", chat: { session: "other" }, message })).toMatchObject({ outcome: "refused" });
		one.parts.crewPlans.underWay = async () => true;
		expect(await one.running()).toEqual({ outcome: "refused", message: PICK_LOCKED });
		expect(one.happened).toEqual([]);
	});

	test("a chat that cannot be sent the message leaves the orchestrator as it was", async () => {
		const one = await picking();
		one.parts.lead = async () => ({ ok: false, message: PICK_BLOCKS.asking });
		expect(await one.running()).toEqual({ outcome: "refused", message: PICK_BLOCKS.asking });
		expect(one.happened).toEqual([]);
	});

	test("once the mark moved, a step that fails after it is no refusal and stops none of the others", async () => {
		const one = await picking();
		one.parts.unleadSleeping = async () => {
			throw new Error("The disk is full.");
		};
		const warned = spyOn(console, "warn").mockImplementation(() => {});
		expect(await one.running()).toMatchObject({ outcome: "picked" });
		expect(one.happened).toEqual(["lead other told", "hand on to other"]);
		expect(warned).toHaveBeenCalledTimes(1);
		warned.mockRestore();
	});

	test("a chat that does not start leaves it too, and one that starts leads", async () => {
		const one = await picking();
		const open = { repository: REPOSITORY, worktree: REPOSITORY, agent: "Codex", orchestrator: {}, cols: 80, rows: 24 };
		one.parts.openPicked = async () => ({ outcome: "failed", message: "not started" });
		expect(await one.pick({ repository: REPOSITORY, chat: { open }, message })).toEqual({ outcome: "refused", message: "not started" });
		expect(one.happened).toEqual([]);
		one.parts.openPicked = async (_request, sent) => {
			one.happened.push(sent === message ? "open with the prompt" : "open");
			return { outcome: "opened", session: chat("new", { orchestrator: true }) };
		};
		expect(await one.pick({ repository: REPOSITORY, chat: { open }, message })).toMatchObject({ outcome: "picked" });
		expect(one.happened).toEqual(["open with the prompt", "unlead sleeping", "hand on to new"]);
	});
});
