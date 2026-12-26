import { type AgentSetting, agentCommand, findAgent, rowAgent } from "../shared/agent";
import { type ModelChoice, applyModelChoice, choiceOf, hasChoice } from "../shared/agent-model";
import { type AgentLocation, type RepositoryPick, defaultAgent, describeNoDefaultAgent, lookupOf, whyNoDefaultAgent } from "../shared/agent-lookup";
import { agentById, type AgentId } from "../shared/agent-registry";
import type { AgentSignInKinds } from "../shared/agent-rules";
import { describeCommandLine } from "../shared/command-line";
import type { Role } from "../shared/crews";
import { isRunningOrchestrator, whyNotOrchestrator } from "../shared/orchestrator";
import { alertStatus, describeShownStatus, type ShownStatus } from "../shared/session-status";
import { isSavedAgent } from "../shared/saved-sessions";
import type { Worktree } from "../shared/model";
import type { TerminalSession } from "../shared/terminal";
import { deletedRole, roleHolder, whyCrewAgentMissing } from "./crew-role-format";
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
	noCheckout: "The main checkout is not listed, so no orchestrator can start.",
	failed: "It did not start.",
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

export interface OrchestratorSources {
	/** Whether the main checkout is listed. */
	listed: boolean;
	/** The main checkout's sessions, in the order they started. */
	sessions: readonly TerminalSession[];
	/** Its sleeping chips, in chip order. */
	sleeping: readonly SavedChip[];
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	pick: RepositoryPick;
	signInKinds: AgentSignInKinds;
	/** The orchestrator of the repository's crew, or null when it sets none. */
	role: Role | null;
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

/** The registry's agent a saved row runs, as far as the window can tell, or null. */
function programOf(agent: AgentSetting, locations: readonly AgentLocation[] | null): AgentId | null {
	const command = agentCommand(agent);
	if (!command.ok) return null;
	const lookup = lookupOf(locations, agent);
	return rowAgent(agent, command.executable, lookup?.state === "found" ? lookup.path : null)?.id ?? null;
}

const nothing = { status: null, seen: false, command: null, note: null, planBlocked: null } as const;

/** The tile of a running conversation. */
function runningTile({ session, typed }: { session: TerminalSession; typed: boolean }, sources: OrchestratorSources): OrchestratorTile {
	const { status } = alertStatus(session);
	const program = typed ? session.typed!.program : session.program ?? null;
	const agent = program === null ? session.name : agentById(program).name;
	const pending = session.prompt?.state === "pending" ? ORCHESTRATOR_TEXT.starting : null;
	return {
		...nothing, target: { kind: "running", session, typed }, agent, status, seen: isSeen(sources.seen, session), words: describeShownStatus(status),
		note: session.prompt?.state === "not-sent" ? session.prompt.message : null,
		planBlocked: whyNotOrchestrator(program, agent, rulesOf(sources)) ?? pending,
	};
}

const rulesOf = ({ signInKinds }: OrchestratorSources) => ({ agentFollowUpsOff: [], agentSignInKinds: signInKinds });

/** Why a plan cannot wake a sleeping chip, or null. */
function chipBlocked(chip: SavedChip, sources: OrchestratorSources): string | null {
	const { saved } = chip;
	// One typed into a terminal comes back as a shell that runs it, which is only known once it started.
	if (saved.kind !== "agent") return ORCHESTRATOR_TEXT.startFirst;
	const row = findAgent(sources.agents, saved.agent);
	if (row === null) return `${saved.agent} is not saved in Settings, Agents.`;
	return whyNotOrchestrator(programOf(row, sources.locations), row.name, rulesOf(sources));
}

/** A saved agent's command with a model and effort, as it then runs, and why they are left out of it when they are. */
function commandWith(setting: AgentSetting, choice: ModelChoice): { command: string; choice: ModelChoice; problem: string | null } {
	const read = agentCommand(setting);
	if (!read.ok || !hasChoice(choice)) return { command: setting.command, choice: {}, problem: null };
	const applied = applyModelChoice(read.executable, read.arguments, setting.agent, choice);
	if (applied.problem !== null) return { command: setting.command, choice: {}, problem: applied.problem };
	return { command: describeCommandLine([read.executable, ...applied.arguments]), choice, problem: null };
}

/** A saved agent's command as a wake runs it: with what of its saved model and effort still fits. */
function wakeCommand(setting: AgentSetting, choice: ModelChoice): string {
	const read = agentCommand(setting);
	if (!read.ok) return setting.command;
	const { arguments: args } = applyModelChoice(read.executable, read.arguments, setting.agent, choice);
	return args.length === read.arguments.length ? setting.command : describeCommandLine([read.executable, ...args]);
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

/** Why neither the program picked for a row nor what its executable is may be the orchestrator, or null. */
function whyRowNot(row: AgentSetting, sources: OrchestratorSources): string | null {
	const { locations } = sources;
	const { agent: _picked, ...unpicked } = row;
	return whyNotOrchestrator(programOf(row, locations), row.name, rulesOf(sources))
		?? whyNotOrchestrator(programOf(unpicked, locations), row.name, rulesOf(sources));
}

/** What Start would start, or why nothing. `gone` says first that the crew's orchestrator was deleted, when it was. */
type Starter = { gone: string } & ({ row: AgentSetting; choice: ModelChoice; note: string | null } | { row: null; agent: string; why: string });

/**
 * The agent Start would start: the crew's orchestrator while it is saved,
 * which never gives way to another by itself, else the default agent.
 */
function starter({ agents, locations, pick, role }: OrchestratorSources): Starter {
	const saved = role === null ? null : findAgent(agents, role.agent);
	if (role !== null && saved !== null) {
		const missing = whyCrewAgentMissing(roleHolder("orchestrator"), saved, locations);
		return missing === null ? { gone: "", row: saved, choice: choiceOf(role), note: null } : { gone: "", row: null, agent: saved.name, why: missing };
	}
	const deleted = role === null ? null : deletedRole("orchestrator", role.agent);
	const gone = deleted === null ? "" : `${deleted}. `;
	const row = defaultAgent(agents, locations, pick);
	return row === null
		? { gone, row: null, agent: "", why: describeNoDefaultAgent(whyNoDefaultAgent(agents, locations, pick)) }
		: { gone, row, choice: {}, note: deleted === null ? null : `${deleted}, so the default agent is used.` };
}

/** The tile with nothing running or asleep: the agent that would start, or why none can. */
function newTile(sources: OrchestratorSources): OrchestratorTile {
	const none = { ...nothing, target: null, words: ORCHESTRATOR_TEXT.notStarted };
	const cannot = (agent: string, why: string): OrchestratorTile => ({ ...none, agent, note: why, planBlocked: why });
	if (!sources.listed) return cannot("", ORCHESTRATOR_TEXT.noCheckout);
	const start = starter(sources);
	if (start.row === null) return cannot(start.agent, `${start.gone}${start.why}`);
	const { row } = start;
	const refused = whyRowNot(row, sources);
	if (refused !== null) return cannot(row.name, `${start.gone}${refused}`);
	const { command, choice, problem } = commandWith(row, start.choice);
	const note = problem === null ? start.note : `The crew's model or effort is left out for ${row.name}: ${problem}.`;
	return { ...none, target: { kind: "new", agent: row.name, ...choice }, agent: row.name, command, note };
}

export function orchestratorTile(sources: OrchestratorSources): OrchestratorTile {
	const target = orchestratorTarget(sources.sessions, sources.sleeping);
	if (target === null) return newTile(sources);
	return target.kind === "running" ? runningTile(target, sources) : asleepTile(target.chip, sources);
}
