import { type AgentSetting, agentCommand, describeTypedCommand, findAgent } from "../shared/agent";
import { type ModelChoice, applyModelChoice, choiceOf } from "../shared/agent-model";
import { agentById } from "../shared/agent-registry";
import { describeCommandLine } from "../shared/command-line";
import { isRunningOrchestrator, whyNotOrchestrator } from "../shared/orchestrator";
import { NO_CHECKOUT, type StarterSources, agentProgramOf, orchestratorRules, orchestratorStarter } from "../shared/orchestrator-start";
import { alertStatus, describeShownStatus, type ShownStatus } from "../shared/session-status";
import { isSavedAgent } from "../shared/saved-sessions";
import type { Worktree } from "../shared/model";
import type { TerminalSession } from "../shared/terminal";
import { type SeenStatuses, isSeen } from "./seen-status";
import { type AppState, type SavedChip, sessionsOf, sleepingOf } from "./store/state";

/**
 * What the Orchestration board's first tile shows (issue 1229): the
 * repository's orchestrator, or the agent conversation of the primary
 * checkout that stands for it, or what Start would run. Pure, so it is
 * tested without a window.
 */

export const ORCHESTRATOR_TEXT = {
	heading: "Orchestrator",
	mainCheckout: "Main checkout",
	start: "Start",
	stop: "Stop",
	open: "Open",
	plan: "Plan…",
	prompt: "Starting prompt",
	notStarted: "Not started",
	asleep: "Asleep",
	asleepNote: "Its agent is asleep. Start brings it back in its conversation.",
	starting: "It is still starting.",
	startFirst: "Start it, then press Plan.",
	noCheckout: NO_CHECKOUT,
	failed: "It did not start.",
} as const;

/** What the Plan box says, in the window and on a phone (issue 1243). */
export const PLAN_BOX_TEXT = {
	note: "The orchestrator reads the issues and the code, and writes a plan in its own session. It starts nothing.",
	goal: "Goal",
	goalHint: "What should be done, in your own words. Tick issues below, describe a goal, or both.",
	running: "Nothing starts. The message above goes to the orchestrator's session.",
	asking: "If it is asking you something, answer that first.",
	typed: "This agent was typed into a terminal, so the message is pasted with no Enter. Press Enter there to send it.",
	changed: "The orchestrator changed while this was open. Close this and press Plan again.",
	message: "Message",
	empty: "Tick an issue or describe a goal.",
	sent: "Sent the plan to the orchestrator.",
	typedSent: "Pasted the plan. Press Enter to send it.",
	starting: "The orchestrator is starting. The plan goes once it is ready.",
} as const;

/** Where a plan, or Start, would go. */
export type OrchestratorTarget =
	/** A running agent of the main checkout. `typed` is one typed into a terminal. */
	| { kind: "running"; session: TerminalSession; typed: boolean }
	/** A sleeping chip of an agent there, which a press wakes. */
	| { kind: "asleep"; chip: SavedChip }
	/** Nothing runs or sleeps: the crew's orchestrator (issue 1231), else the repository's default agent, by its name in Settings. */
	| ({ kind: "new"; agent: string } & ModelChoice);

export interface OrchestratorTile {
	/** Null when nothing runs or sleeps and nothing can start; `note` says why. */
	target: OrchestratorTarget | null;
	words: string;
	status: ShownStatus | null;
	seen: boolean;
	/** The agent's name, or empty when there is none. */
	agent: string;
	/** What a press would run, while nothing runs: the agent's command in Settings. */
	command: string | null;
	/** Why there is no screen, or why the prompt did not go. */
	note: string | null;
	/** Why Plan is off, or null. */
	planBlocked: string | null;
}

export interface OrchestratorSources extends StarterSources {
	/** The main checkout's sessions, in the order they started. */
	sessions: readonly TerminalSession[];
	/** Its sleeping chips, in chip order. */
	sleeping: readonly SavedChip[];
	seen: SeenStatuses;
}

const running = (session: TerminalSession) => session.state.kind === "running";
const isAgent = (session: TerminalSession) => running(session) && session.kind === "agent";
const isTyped = (session: TerminalSession) => running(session) && session.kind === "terminal" && session.typed !== undefined;
const isMarked = ({ saved }: SavedChip) => saved.kind === "agent" && saved.orchestrator === true;

/**
 * The conversation the tile stands for: the orchestrator, running or asleep,
 * and with none, the newest agent running in the main checkout, or a sleeping
 * one there. Null when there is none.
 */
export function orchestratorTarget(sessions: readonly TerminalSession[], sleeping: readonly SavedChip[]): Exclude<OrchestratorTarget, { kind: "new" }> | null {
	const marked = sessions.find(isRunningOrchestrator);
	if (marked !== undefined) return { kind: "running", session: marked, typed: false };
	const markedChip = sleeping.find(isMarked);
	if (markedChip !== undefined) return { kind: "asleep", chip: markedChip };
	const newest = sessions.filter(session => isAgent(session) || isTyped(session)).at(-1);
	if (newest !== undefined) return { kind: "running", session: newest, typed: newest.kind !== "agent" };
	const chip = sleeping.find(candidate => isSavedAgent(candidate.saved));
	return chip === undefined ? null : { kind: "asleep", chip };
}

/**
 * Whether the tile holds a worktree's conversation, so the desktop's board
 * has no worker for it: the primary checkout's alone, at the repository's path.
 */
export const orchestratorHolds = (state: AppState, repository: string) => (worktree: Worktree): boolean =>
	worktree.path === repository && orchestratorTarget(sessionsOf(state, worktree.id), sleepingOf(state, worktree.id)) !== null;

const nothing = { status: null, seen: false, command: null, note: null, planBlocked: null } as const;

/** What a running conversation of the primary checkout says of itself: its agent, its state in words, and the program it runs. */
export function describeRunningOrchestrator({ session, typed }: { session: TerminalSession; typed: boolean }, seen: SeenStatuses) {
	const { status } = alertStatus(session);
	const program = typed ? session.typed!.program : session.program ?? null;
	const agent = program === null ? session.name : agentById(program).name;
	return { program, agent, status, seen: isSeen(seen, session), words: describeShownStatus(status) };
}

/** The tile of a running conversation. */
function runningTile(running: { session: TerminalSession; typed: boolean }, sources: OrchestratorSources): OrchestratorTile {
	const { session, typed } = running;
	const { program, ...said } = describeRunningOrchestrator(running, sources.seen);
	const pending = session.prompt?.state === "pending" ? ORCHESTRATOR_TEXT.starting : null;
	return {
		...nothing, target: { kind: "running", session, typed }, ...said,
		note: session.prompt?.state === "not-sent" ? session.prompt.message : null,
		planBlocked: whyNotOrchestrator(program, said.agent, rulesOf(sources)) ?? pending,
	};
}

const rulesOf = ({ signInKinds }: OrchestratorSources) => orchestratorRules(signInKinds);

/** Why a plan cannot wake a sleeping chip, or null. */
export function chipBlocked(chip: SavedChip, sources: OrchestratorSources): string | null {
	const { saved } = chip;
	// One typed into a terminal comes back as a shell that runs it, which is only known once it started.
	if (saved.kind !== "agent") return ORCHESTRATOR_TEXT.startFirst;
	const row = findAgent(sources.agents, saved.agent);
	if (row === null) return `${saved.agent} is not saved in Settings, Agents.`;
	return whyNotOrchestrator(agentProgramOf(row, sources.locations), row.name, rulesOf(sources));
}

/** A saved agent's command as a wake runs it: with what of its saved model and effort still fits. */
function wakeCommand(setting: AgentSetting, choice: ModelChoice): string {
	const read = agentCommand(setting);
	if (!read.ok) return setting.command;
	const { arguments: args } = applyModelChoice(read.executable, read.arguments, setting.agent, choice);
	return args.length === read.arguments.length ? describeTypedCommand(setting) : describeCommandLine([read.executable, ...args]);
}

/** The tile of a sleeping one. */
function asleepTile(chip: SavedChip, sources: OrchestratorSources): OrchestratorTile {
	const { saved } = chip;
	const name = saved.kind === "agent" ? saved.agent : saved.kind === "terminal" && saved.typed !== undefined ? agentById(saved.typed.program).name : "";
	const row = saved.kind === "agent" ? findAgent(sources.agents, saved.agent) : null;
	return {
		...nothing, target: { kind: "asleep", chip }, agent: name, words: ORCHESTRATOR_TEXT.asleep, note: ORCHESTRATOR_TEXT.asleepNote,
		command: row === null || saved.kind !== "agent" ? null : wakeCommand(row, choiceOf(saved)),
		planBlocked: chipBlocked(chip, sources),
	};
}

/** The tile with nothing running or asleep: the agent that would start, or why none can. */
function newTile(sources: OrchestratorSources): OrchestratorTile {
	const none = { ...nothing, target: null, words: ORCHESTRATOR_TEXT.notStarted };
	const starter = orchestratorStarter(sources);
	if ("why" in starter) return { ...none, agent: starter.agent, note: starter.why, planBlocked: starter.why };
	const { agent, choice, command, note } = starter;
	return { ...none, target: { kind: "new", agent, ...choice }, agent, command, note };
}

export function orchestratorTile(sources: OrchestratorSources): OrchestratorTile {
	const target = orchestratorTarget(sources.sessions, sources.sleeping);
	if (target === null) return newTile(sources);
	return target.kind === "running" ? runningTile(target, sources) : asleepTile(target.chip, sources);
}
