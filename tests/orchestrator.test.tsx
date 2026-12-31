import { describe, expect, spyOn, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { OrchestratorView, type OrchestratorViewProps } from "../src/mainview/components/Orchestrator";
import { orchestratorIn } from "../src/mainview/orchestration-state";
import { PLAN_TEXT } from "../src/mainview/components/PlanDialog";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { memorySessionStorage } from "../src/mainview/engine/mock-session-storage";
import { type WorkerSources, workersOf } from "../src/mainview/orchestration-format";
import { phoneWorkers } from "../src/phone/orchestration";
import { ORCHESTRATOR_TEXT, type OrchestratorSources, orchestratorTile } from "../src/mainview/orchestrator-format";
import type { SavedChip } from "../src/mainview/store/state";
import { StoreProvider } from "../src/mainview/store/react";
import { PickOrchestratorDialog } from "../src/mainview/components/PickOrchestratorDialog";
import { restoreRequest } from "../src/mainview/store/restore";
import { createAppStore } from "../src/mainview/store/store";
import type { AgentLocation } from "../src/shared/agent-lookup";
import type { Repository, Worktree } from "../src/shared/model";
import { GOAL_LIMIT, NOTHING_WAITS, ORCHESTRATOR_BRIEF, orchestratorPrompt, pickMessage, readPlan, whyNotOrchestrator } from "../src/shared/orchestrator";
import type { TerminalSession } from "../src/shared/terminal";
import { manualClock } from "./support/clock";

/**
 * The orchestrator (issue 1229): what it is sent, what the Orchestration
 * board's first tile shows, who is left out of the workers, and how the
 * store starts, plans, and wakes it.
 */

const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
const NO_CHOICES = { agentFollowUpsOff: [], agentSignInKinds: {} };

describe("what the orchestrator is sent", () => {
	test("the starting prompt says the job, the crew commands, and what it may not do", () => {
		for (const words of ["timber crew propose", "timber crew delegate", "wait for the person to approve", "merge", "force-push", "remove a worktree", "permission prompt"]) {
			expect(ORCHESTRATOR_BRIEF).toContain(words);
		}
		expect(orchestratorPrompt(null)).toBe(`${ORCHESTRATOR_BRIEF}\n\nWait for the person to say what to plan.`);
	});

	test("ticked issues, a goal, or both, issues by key and tracker only", () => {
		const issues = [{ tracker: "github" as const, key: "41" }, { tracker: "jira" as const, key: "APP-7" }];
		expect(orchestratorPrompt({ issues, goal: "" })).toEndWith("Plan this work.\n\nIssues: #41 (github), APP-7 (jira)");
		expect(orchestratorPrompt({ issues: [], goal: " Fix login \n" })).toEndWith("Plan this work.\n\nGoal:\nFix login");
		expect(orchestratorPrompt({ issues, goal: "Fix login" })).toEndWith("Issues: #41 (github), APP-7 (jira)\n\nGoal:\nFix login");
	});

	test("a plan with nothing in it, an issue twice, too long a goal, or a paste's end is refused", () => {
		const issue = { tracker: "github", key: "41" };
		for (const value of [null, { issues: [], goal: "  " }, { issues: [issue, issue], goal: "" }, { issues: [{ tracker: "github" }], goal: "x" }, { issues: [], goal: "a".repeat(GOAL_LIMIT + 1) }, { issues: [], goal: "a\x1b[201~b" }]) {
			expect(readPlan(value)).toMatchObject({ ok: false });
		}
		expect(readPlan({ issues: [issue], goal: "", session: "extra" })).toEqual({ ok: true, plan: { issues: [{ tracker: "github", key: "41" }], goal: "" } });
	});

	test("only an agent the provider's rules refuse outright cannot be the orchestrator", () => {
		expect(whyNotOrchestrator("claude", "Claude Code", NO_CHOICES)).toBeNull();
		expect(whyNotOrchestrator("codex", "Codex", NO_CHOICES)).toBeNull();
		expect(whyNotOrchestrator(null, "Mine", NO_CHOICES)).toBeNull();
		expect(whyNotOrchestrator("cursor", "Cursor", NO_CHOICES)).toStartWith("Cursor cannot be the orchestrator.");
	});
});

const AGENTS = [{ name: "Claude Code", command: "claude" }, { name: "Cursor", command: "cursor-agent" }];
const LOCATIONS: AgentLocation[] = [
	{ name: "Claude Code", command: "claude", lookup: { state: "found", path: "/bin/claude" } },
	{ name: "Cursor", command: "cursor-agent", lookup: { state: "found", path: "/bin/cursor-agent" } },
];
const session = (id: string, fields: Partial<TerminalSession> = {}): TerminalSession => ({
	id, repository: TIMBER, worktree: `id:${TIMBER}`, path: TIMBER, name: id, shell: "/bin/zsh", kind: "agent", state: { kind: "running" }, status: null, children: [], ...fields,
} as TerminalSession);
const chip = (id: string, orchestrator?: true): SavedChip => ({
	id, repository: TIMBER, worktree: `id:${TIMBER}`, path: TIMBER, index: 0,
	saved: { kind: "agent", name: id, agent: "Claude Code", ...(orchestrator ? { orchestrator } : {}) },
} as SavedChip);
const sources = (fields: Partial<OrchestratorSources> = {}): OrchestratorSources => ({
	listed: true, sessions: [], sleeping: [], agents: AGENTS, locations: LOCATIONS,
	pick: "Claude Code", signInKinds: {}, role: null, seen: {}, ...fields,
});

describe("what the first tile stands for", () => {
	test("the orchestrator first, running then asleep, then an agent of the main checkout, running then asleep", () => {
		const marked = session("marked", { orchestrator: true });
		const plain = session("plain");
		const target = (fields: Partial<OrchestratorSources>) => orchestratorTile(sources(fields)).target;
		expect(target({ sessions: [plain, marked], sleeping: [chip("kept", true)] })).toMatchObject({ kind: "running", session: { id: "marked" } });
		expect(target({ sessions: [plain], sleeping: [chip("other"), chip("kept", true)] })).toMatchObject({ kind: "asleep", chip: { id: "kept" } });
		expect(target({ sessions: [session("old"), plain], sleeping: [chip("other")] })).toMatchObject({ kind: "running", session: { id: "plain" }, typed: false });
		expect(target({ sessions: [session("typed", { kind: "terminal", typed: { program: "claude" } as NonNullable<TerminalSession["typed"]> })] })).toMatchObject({ kind: "running", typed: true });
		expect(target({ sessions: [session("shell", { kind: "terminal" })], sleeping: [chip("other")] })).toMatchObject({ kind: "asleep", chip: { id: "other" } });
		expect(target({ sessions: [session("ended", { orchestrator: true, state: { kind: "exited", exitCode: 0, signal: null } })] })).toMatchObject({ kind: "new", agent: "Claude Code" });
	});

	test("with nothing there, the default agent and its command", () => {
		expect(orchestratorTile(sources())).toMatchObject({ target: { kind: "new", agent: "Claude Code" }, command: "claude", words: ORCHESTRATOR_TEXT.notStarted, planBlocked: null });
	});

	test("with no default agent, or one the rules refuse, the tile says why", () => {
		const none = orchestratorTile(sources({ agents: [], locations: [] }));
		expect(none.target).toBeNull();
		expect(none.note).toContain("agent");
		expect(none.planBlocked).toBe(none.note);
		expect(orchestratorTile(sources({ agents: [AGENTS[1]!], locations: [LOCATIONS[1]!], pick: "Cursor" })))
			.toMatchObject({ target: null, note: expect.stringContaining("Cursor cannot be the orchestrator.") });
		expect(orchestratorTile(sources({ listed: false }))).toMatchObject({ target: null, note: ORCHESTRATOR_TEXT.noCheckout });
	});

	test("a missing default agent does not stop a conversation that is already there", () => {
		expect(orchestratorTile(sources({ agents: [], locations: [], sessions: [session("marked", { orchestrator: true })] })))
			.toMatchObject({ target: { kind: "running" }, planBlocked: null });
	});

	test("Plan waits while the starting prompt does, and a prompt not sent is said", () => {
		expect(orchestratorTile(sources({ sessions: [session("s", { prompt: { state: "pending" } })] })).planBlocked).toBe(ORCHESTRATOR_TEXT.starting);
		expect(orchestratorTile(sources({ sessions: [session("s", { prompt: { state: "not-sent", message: "Not ready." } })] }))).toMatchObject({ note: "Not ready.", planBlocked: null });
	});
});

const primary = { id: `id:${TIMBER}`, path: TIMBER, canonicalPath: TIMBER, branch: "main", head: null, primary: true, detached: false, locked: false, prunable: false, pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: { kind: "linked", tracker: "github", key: "1", url: "https://github.com/example/timber/issues/1" }, sync: null, baseCounts: null } as Worktree;
const workers = (sessions: TerminalSession[], held?: WorkerSources["held"]) => workersOf({ worktrees: [primary], remotes: ["origin"] }, {
	arenas: undefined, pullRequests: undefined, issues: {}, dispatches: undefined, sessionsOf: () => sessions, asleep: () => false, seen: {}, ...(held ? { held } : {}),
});

describe("the orchestrator is not counted as a worker", () => {
	test("nor on the phone, whose card holds the primary checkout's conversation as the desktop's tile does", () => {
		const repository = { path: TIMBER, worktrees: [primary], remotes: ["origin"] } as unknown as Repository;
		const phone = (sessions: TerminalSession[], sleeping: string[]) => phoneWorkers(repository, { arenas: undefined, pullRequests: undefined, sessions, sleeping });
		expect(phone([], [primary.id])).toEqual([]);
		expect(phone([], [])).toHaveLength(1);
		expect(phone([session("plain")], [primary.id])).toEqual([]);
		expect(phone([session("plain")], [])).toEqual([]);
	});

	test("neither while it runs, nor as the shell it left, nor the conversation the tile holds", () => {
		expect(workers([session("plain")])).toHaveLength(1);
		expect(workers([session("marked", { orchestrator: true }), session("plain")])).toEqual([]);
		expect(workers([session("plain")], () => true)).toEqual([]);
		// A shell the orchestrator left is no worker's agent, though the worktree still shows for its issue.
		expect(workers([session("shell", { kind: "terminal", orchestrator: true })])[0]?.session).toBeNull();
	});
});

function view(fields: Partial<OrchestratorViewProps>) {
	const press = () => {};
	return renderToStaticMarkup(<OrchestratorView tile={orchestratorTile(sources())} busy={false} failure={null} screen={null} onStart={press} onOpen={press} onStop={press} onPlan={press} {...fields} />);
}

describe("the tile", () => {
	// Its worktree has no worker's card while the tile holds it, so the question is answered here (issue 1235).
	test("a question of the orchestrator shows on it, and it needs you", () => {
		const question = { session: "s1", id: "a".repeat(32), repository: TIMBER, worktree: `id:${TIMBER}`, path: TIMBER, name: "Claude Code", text: "Approve the plan?", askedAt: 1, waiting: true };
		const store = createAppStore(createMockEngine(sampleRepositories));
		const markup = renderToStaticMarkup(<StoreProvider store={store}><OrchestratorView tile={orchestratorTile(sources())} busy={false} failure={null} screen={null} onStart={() => {}} onOpen={() => {}} onStop={() => {}} onPlan={() => {}} questions={[question]} /></StoreProvider>);
		expect(markup).toContain("Asks a question");
		expect(markup).toContain("Approve the plan?");
		expect(markup).toContain("Asked by Claude Code");
		expect(markup).toContain("screen-tile highlighted");
	});

	test("before it starts it shows the command, the starting prompt, Start, and Plan", () => {
		const markup = view({});
		expect(markup).toContain('aria-label="Command that Start runs">claude</pre>');
		expect(markup).toContain("timber crew propose");
		expect(markup).toContain('aria-label="Start orchestrator"');
		expect(markup).toContain('aria-label="Plan orchestrator"');
		expect(markup).not.toContain('aria-label="Stop orchestrator"');
	});

	test("running it has Open and Stop, and a failure is said", () => {
		const markup = view({ tile: orchestratorTile(sources({ sessions: [session("s", { orchestrator: true })] })), failure: "It broke." });
		expect(markup).toContain('aria-label="Open orchestrator"');
		expect(markup).toContain('aria-label="Stop orchestrator"');
		expect(markup).not.toContain('aria-label="Start orchestrator"');
		expect(markup).toContain('role="alert">It broke.</p>');
	});

	test("with no default agent it says why, with Start off", () => {
		const markup = view({ tile: orchestratorTile(sources({ agents: [], locations: [] })) });
		expect(markup).toMatch(/<button[^>]*aria-label="Start orchestrator" disabled=""/);
		expect(markup).toContain(orchestratorTile(sources({ agents: [], locations: [] })).note!);
	});
});

describe("the store starts, plans, and wakes it", () => {
	async function started(storage = memorySessionStorage()) {
		const engine = createMockEngine(sampleRepositories, undefined, { savedSessions: storage });
		const clock = manualClock();
		const store = createAppStore(engine, clock.schedule);
		store.start();
		await settle();
		await store.savePreferences({ showOrchestration: true });
		await store.locateAgents();
		await settle();
		const tile = () => orchestratorIn(store.getState(), TIMBER);
		return { engine, store, tile, storage };
	}

	test("Start opens the default agent in the main checkout, and a second press finds it", async () => {
		const { store, tile } = await started();
		const before = tile();
		expect(before.target?.kind).toBe("new");
		expect(await store.runOrchestrator(TIMBER, before.target!, null)).toBeNull();
		await settle();
		const after = tile();
		expect(after.target).toMatchObject({ kind: "running", session: { orchestrator: true, name: "Claude Code", path: TIMBER } });
		// Another press with what was seen before starts nothing and says so.
		expect(await store.runOrchestrator(TIMBER, before.target!, null)).toContain("already runs");
		expect(store.getState().terminals.filter(one => one.orchestrator)).toHaveLength(1);
		await store.closeTerminal((after.target as { session: TerminalSession }).session.id);
		await settle();
		expect(tile().target?.kind).toBe("new");
	});

	test("Start passes the crew's orchestrator with its model and effort (issue 1231)", async () => {
		const { engine, store, tile } = await started();
		await store.savePreferences({ crews: { list: [{ name: "Duo", orchestrator: { agent: "Claude Code", model: "opus", effort: "high" } }], default: "Duo", repositories: {} } });
		const open = engine.openTerminal.bind(engine);
		const asked: unknown[] = [];
		engine.openTerminal = async request => {
			asked.push(request);
			return open(request);
		};
		expect(await store.runOrchestrator(TIMBER, tile().target!, null)).toBeNull();
		expect(asked).toMatchObject([{ agent: "Claude Code", model: "opus", effort: "high" }]);
	});

	test("an agent already running in the main checkout stands in the tile, and Plan goes to it", async () => {
		const { engine, store, tile } = await started();
		await store.openTerminal({ repository: TIMBER, worktree: TIMBER, cols: 80, rows: 24, agent: "Claude Code" });
		await settle();
		const id = store.getState().terminals.find(one => one.path === TIMBER)!.id;
		expect(tile().target).toMatchObject({ kind: "running", session: { id }, typed: false });
		const sent: unknown[] = [];
		const plan = engine.planWithOrchestrator.bind(engine);
		engine.planWithOrchestrator = async request => {
			sent.push(request);
			return plan(request);
		};
		const failed = await store.runOrchestrator(TIMBER, tile().target!, { issues: [], goal: "Ship it" });
		expect(sent).toEqual([{ repository: TIMBER, session: id, issues: [], goal: "Ship it" }]);
		expect(failed).toBeNull();
		expect(store.getState().orchestratorPlans[TIMBER]?.goal).toBe("Ship it");
	});

	test("Plan wakes a sleeping one with the prompt and the plan", async () => {
		const first = await started();
		await first.store.runOrchestrator(TIMBER, first.tile().target!, null);
		await settle();
		first.store.select(sampleRepositories[0]!.worktrees.find(one => !one.primary)!.id);
		await settle();
		if (!first.engine.requestQuit()) await first.store.confirmQuit();
		const second = await started(first.storage);
		expect(await second.store.runOrchestrator(TIMBER, second.tile().target!, { issues: [], goal: "Ship it" })).toBeNull();
		await settle();
		expect(second.tile().target).toMatchObject({ kind: "running", session: { orchestrator: true, prompt: expect.anything() } });
	});

	test("a sleeping chat picked wakes and takes over, the other sleeping ones lead no more, and one with nothing to hear is sent nothing (issue 1557)", async () => {
		type Started = Awaited<ReturnType<typeof started>>;
		/** Quit on a worktree that is not the main checkout, so its chats sleep after the next start. */
		const again = async (one: Started) => {
			one.store.select(sampleRepositories[0]!.worktrees.find(tree => !tree.primary)!.id);
			await settle();
			if (!one.engine.requestQuit()) await one.store.confirmQuit();
			return started(one.storage);
		};
		const chips = (one: Started) => one.store.getState().savedChips.filter(chip => chip.path === TIMBER && !one.store.getState().settledChips.includes(chip.id));
		const marked = (one: Started) => chips(one).map(chip => chip.saved.kind === "agent" && chip.saved.orchestrator === true);
		const pick = async (one: Started, name: string, message: string | null) => {
			const chip = chips(one).find(each => (each.saved.name ?? "Claude Code") === name)!;
			const failed = await one.store.pickOrchestrator(TIMBER, { chip: chip.id, request: restoreRequest(chip) }, message);
			await settle();
			return { failed, session: one.store.getState().terminals.find(session => session.name === name)! };
		};

		const first = await started();
		// Its starting prompt stays unsent until this app quits: else its Enter, 100 ms of real time later,
		// can come first on a busy machine, and it was briefed after all (issue 1685).
		first.engine.holdNewAgents(true);
		await first.store.runOrchestrator(TIMBER, first.tile().target!, null);
		await first.store.openTerminal({ repository: TIMBER, worktree: TIMBER, cols: 80, rows: 24, agent: "Claude Code", name: "two" });
		await settle();

		const second = await again(first);
		expect(marked(second)).toEqual([true, false]);
		const brief = pickMessage(false, NOTHING_WAITS);
		const two = await pick(second, "two", brief);
		expect(two.failed).toBeNull();
		expect(two.session).toMatchObject({ orchestrator: true });
		// Typed once its agent is ready, which takes a moment of real time.
		for (let tries = 0; tries < 200 && second.store.getState().terminals[0]!.briefed !== true; tries++) await Bun.sleep(20);
		expect(second.store.getState().terminals[0]!.briefed).toBe(true);
		// Its chip is the session now, and the one that sleeps is no longer the orchestrator.
		expect(chips(second).map(chip => chip.saved.name)).not.toContain("two");
		expect(marked(second)).toEqual([false]);

		// The one that led was never sent the starting prompt here, so it gets it as it takes over.
		const third = await again(second);
		expect((await pick(third, "Claude Code", brief)).failed).toBeNull();

		// The one picked before was sent it, so it takes over again with nothing typed into it.
		const fourth = await again(third);
		const back = await pick(fourth, "two", null);
		expect(back.failed).toBeNull();
		expect(back.session).toMatchObject({ orchestrator: true });
		expect(back.session.prompt).toBeUndefined();
		expect(marked(fourth)).toEqual([false]);
	});

	test("the pick dialog shows who leads, the message, and what happens before the press (issue 1557)", async () => {
		const { store, tile } = await started();
		await store.runOrchestrator(TIMBER, tile().target!, null);
		await store.openTerminal({ repository: TIMBER, worktree: TIMBER, cols: 80, rows: 24, agent: "Claude Code", name: "two" });
		await settle();
		const repository = store.getState().repositories.find(candidate => candidate.path === TIMBER)!;
		const two = store.getState().terminals.find(session => session.name === "two")!;
		const dialog = (chat: string | null) => renderToStaticMarkup(<StoreProvider store={store}><PickOrchestratorDialog repository={repository} chat={chat} /></StoreProvider>);
		expect(dialog(two.id)).toContain("Make two the orchestrator");
		expect(dialog(two.id)).toContain("Message that will be sent");
		expect(dialog(null)).toContain("Start a new orchestrator chat");
	});

	test("the Plan box says what runs, reads the issues, and shows what a running one is told first", async () => {
		const { store, tile } = await started();
		const box = () => renderToStaticMarkup(<App store={store} />);
		store.openDialog({ kind: "plan-orchestrator", repository: TIMBER });
		expect(box()).toContain("Plan work in timber");
		expect(box()).toContain("Reading the open issues.");
		expect(box()).toContain("Tick an issue or describe a goal.");
		await store.readBoardTrackers(TIMBER);
		await store.readOpenIssues(TIMBER, "github");
		// Only a list read after the dialog opened shows, and each render here opens it anew.
		const clockAtStart = spyOn(Date, "now").mockReturnValue(0);
		expect(box()).toContain('aria-label="Open issues"');
		expect(box()).toContain("Look up GitHub issues by number");
		clockAtStart.mockRestore();
		store.closeDialog();

		await store.runOrchestrator(TIMBER, tile().target!, null);
		await settle();
		store.openDialog({ kind: "plan-orchestrator", repository: TIMBER });
		expect(box()).toContain(PLAN_TEXT.asking);
		// The markup escapes the apostrophe of the rest of it.
		expect(box()).toContain("Nothing starts. The message above");
	});

	test("after a restart it sleeps in the tile, and Start wakes it as the orchestrator", async () => {
		const first = await started();
		await first.store.runOrchestrator(TIMBER, first.tile().target!, null);
		await settle();
		// Another worktree is shown at quit, so the main checkout's chips stay asleep at the next launch.
		first.store.select(sampleRepositories[0]!.worktrees.find(one => !one.primary)!.id);
		await settle();
		// The pretend engine saves at quit, as the main process does.
		if (!first.engine.requestQuit()) await first.store.confirmQuit();
		const second = await started(first.storage);
		const target = second.tile().target;
		expect(target).toMatchObject({ kind: "asleep", chip: { saved: { orchestrator: true } } });
		expect(await second.store.runOrchestrator(TIMBER, target!, null)).toBeNull();
		await settle();
		expect(second.tile().target).toMatchObject({ kind: "running", session: { orchestrator: true } });
	});
});

describe("the crew's orchestrator (issue 1231)", () => {
	const tile = (role: OrchestratorSources["role"], fields: Partial<OrchestratorSources> = {}) => orchestratorTile(sources({ role, ...fields }));
	const two = [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }];
	const located: AgentLocation[] = two.map(({ name, command }) => ({ name, command, lookup: { state: "found", path: `/bin/${command}` } }));

	test("starts with its model and effort, and shows the command that runs", () => {
		const found = tile({ agent: "Codex", model: "gpt-5", effort: "high" }, { agents: two, locations: located });
		expect(found.target).toEqual({ kind: "new", agent: "Codex", model: "gpt-5", effort: "high" });
		expect(found.command).toBe(`codex --model gpt-5 --config 'model_reasoning_effort="high"'`);
		expect(found.note).toBeNull();
	});

	test("one deleted gives way to the default agent and says so; one barred or not found starts nothing", () => {
		const deleted = tile({ agent: "Helium" });
		expect(deleted.target).toEqual({ kind: "new", agent: "Claude Code" });
		expect(deleted.note).toBe("The crew's orchestrator, Helium, is not saved in Settings, Agents, so the default agent is used.");
		expect(tile({ agent: "Cursor" }).target).toBeNull();
		expect(tile({ agent: "Cursor" }).note).toStartWith("Cursor cannot be the orchestrator.");
		// With no default agent either, the deleted one is still said first.
		expect(tile({ agent: "Helium" }, { agents: [], locations: [] }).note).toStartWith("The crew's orchestrator, Helium, is not saved in Settings, Agents. ");
		const gone = tile({ agent: "Codex" }, { agents: two, locations: [located[0]!, { name: "Codex", command: "codex", lookup: { state: "not-found" } }] });
		expect(gone.target).toBeNull();
		expect(gone.note).toBe("Codex, the crew's orchestrator, was not found.");
	});

	test("a sleeping one shows the command with what it was started with", () => {
		const asleep = chip("kept", true);
		const kept = { ...asleep, saved: { ...asleep.saved, model: "opus" } } as SavedChip;
		expect(tile(null, { sleeping: [kept] }).command).toBe("claude --model opus");
		// Of a choice that no longer fits whole, the part that does is shown, as a wake runs it.
		const both = { ...asleep, saved: { ...asleep.saved, model: "opus", effort: "high" } } as SavedChip;
		const fixed = [{ name: "Claude Code", command: "claude --model haiku" }];
		expect(tile(null, { sleeping: [both], agents: fixed }).command).toBe("claude --model haiku --effort high");
	});
});
