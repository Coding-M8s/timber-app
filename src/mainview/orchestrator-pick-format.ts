import { agentById } from "../shared/agent-registry";
import type { CrewPlanView } from "../shared/crew-plan";
import { PICK_BLOCKS, PICK_LOCKED, type Waiting, isBriefed, pickMessage, whyNotOrchestrator } from "../shared/orchestrator";
import { orchestratorRules } from "../shared/orchestrator-start";
import { isSavedAgent } from "../shared/saved-sessions";
import { alertStatus, describeShownStatus, stillWorking } from "../shared/session-status";
import { sleepingChipName } from "../shared/sleeping-sessions";
import type { TerminalSession } from "../shared/terminal";
import { type OrchestratorSources, chipBlocked, orchestratorTarget } from "./orchestrator-format";
import type { SavedChip } from "./store/state";

/**
 * The list the orchestrator is picked from (issue 1557): the agent chats of the
 * main checkout, and what each pick would send. Pure, so it is tested without a
 * window.
 */

export const PICKER_TEXT = {
	heading: (repository: string) => `Orchestrator chat in ${repository}`,
	label: (name: string) => `Orchestrator chat: ${name}. Pick another`,
	newChat: "New chat",
	switch: "Switch orchestrator\u2026",
	asleep: "Asleep. Picking it starts it.",
	typed: (agent: string) => `${agent} was typed into a terminal, so it cannot lead.`,
	title: (name: string) => `Make ${name} the orchestrator`,
	leads: (name: string, repository: string, old: string | null) => `${name} leads ${repository} from now on.${old === null ? "" : ` ${old} keeps running as an ordinary chat.`}`,
	planWaits: "The plan that waits stays on its card. The new orchestrator is asked to propose it again, so it hears your answer.",
	sent: (name: string) => `Message that is sent to ${name}, once`,
	running: (name: string) => `Nothing starts. The message above goes to ${name}'s session.`,
	nothing: "Nothing starts.",
	runs: (command: string) => `Runs: ${command}`,
	unread: "Looking for what it runs.",
	make: "Make orchestrator",
	newTitle: "Start a new orchestrator chat",
	newLeads: (name: string, repository: string, old: string | null) => `${name} starts in the main checkout and leads ${repository} once it runs.${old === null ? "" : ` ${old} keeps running as an ordinary chat.`}`,
	startsWith: "Message that it starts with",
	start: "Start chat",
	done: (name: string, repository: string) => `${name} orchestrates ${repository} now.`,
	failed: "Could not change the orchestrator",
	gone: "That chat is not there anymore. Close this and pick again.",
	close: "Close",
	planLine: "Show on the board",
} as const;

/** A chat of the main checkout that can stand in the list. */
export type PickerChat = { kind: "running"; session: TerminalSession } | { kind: "asleep"; chip: SavedChip };

export interface PickerEntry {
	/** The session's id, or the sleeping chip's. */
	id: string;
	name: string;
	/** Its state in words, or why it cannot be picked. */
	note: string;
	/** It is the chat the board shows as the orchestrator. */
	current: boolean;
	/** A press on it does nothing: `note` says why, or an approved plan is under way. */
	off: boolean;
	chat: PickerChat;
}

/** What waits with the person, as the engine counts it for the message. */
export const waitingOf = (view: CrewPlanView | undefined): Waiting => ({
	planWaits: view !== undefined && (view.proposed !== null || view.unheard === true),
	asks: view?.asks.map(ask => ask.worker) ?? [],
});

/** Whether a chat was sent the starting prompt. A sleeping one with no conversation to go back to starts without it. */
export const chatBriefed = (chat: PickerChat): boolean => chat.kind === "running"
	? isBriefed(chat.session)
	: chat.chip.saved.kind === "agent" && chat.chip.saved.conversation !== undefined && isBriefed(chat.chip.saved);

/** What a chat is sent as it is picked, null for nothing. A new chat is null. */
export const messageFor = (chat: PickerChat | null, waiting: Waiting, lost = false): string | null => pickMessage(chat !== null && !lost && chatBriefed(chat), waiting);

/** Whether a chat is marked and was sent the prompt, so picking it changes nothing. */
export const leadsAlready = (chat: PickerChat): boolean => chat.kind === "running" && chat.session.orchestrator === true && isBriefed(chat.session);

const typedProgram = (session: TerminalSession): string | null => session.kind === "terminal" && session.typed !== undefined ? agentById(session.typed.program).name : null;

/** Why a running chat cannot be sent its message now, or null. */
function busy(session: TerminalSession): string | null {
	const shown = alertStatus(session).status.kind;
	if (shown === "needs-you") return PICK_BLOCKS.asking;
	if (session.prompt?.state === "pending") return PICK_BLOCKS.starting;
	return shown === "working" || stillWorking(session) ? PICK_BLOCKS.busy : null;
}

/** Why a running agent cannot be picked: the provider rules, or what it is doing while it has to be sent something. */
function runningBlocked(session: TerminalSession, sources: OrchestratorSources, waiting: Waiting): string | null {
	const why = whyNotOrchestrator(session.program ?? null, session.name, orchestratorRules(sources.signInKinds));
	if (why !== null) return why;
	return messageFor({ kind: "running", session }, waiting) === null ? null : busy(session);
}

type Entry = Omit<PickerEntry, "current" | "off"> & { blocked: string | null };

function runningEntry(session: TerminalSession, sources: OrchestratorSources, waiting: Waiting): Entry {
	const typed = typedProgram(session);
	const blocked = typed === null ? runningBlocked(session, sources, waiting) : PICKER_TEXT.typed(typed);
	const note = blocked ?? describeShownStatus(alertStatus(session).status);
	return { id: session.id, name: session.name, note, blocked, chat: { kind: "running", session } };
}

function asleepEntry(chip: SavedChip, sources: OrchestratorSources): Entry {
	const { saved } = chip;
	const typed = saved.kind === "terminal" && saved.typed !== undefined ? agentById(saved.typed.program).name : null;
	const blocked = typed === null ? chipBlocked(chip, sources) : PICKER_TEXT.typed(typed);
	return { id: chip.id, name: sleepingChipName(saved), note: blocked ?? PICKER_TEXT.asleep, blocked, chat: { kind: "asleep", chip } };
}

const running = (session: TerminalSession) => session.state.kind === "running" && session.reviewer !== true;

/**
 * The main checkout's chats: the agents that run, then those asleep, then the
 * agents typed into a terminal, which cannot lead. The current one is ticked
 * and says what it is doing. With `locked`, only the current one is left on.
 */
export function pickerEntries(sources: OrchestratorSources, waiting: Waiting, locked: boolean): PickerEntry[] {
	const target = orchestratorTarget(sources.sessions, sources.sleeping);
	const current = target === null ? null : target.kind === "running" ? target.session.id : target.chip.id;
	const agents = sources.sessions.filter(session => running(session) && session.kind === "agent").map(session => runningEntry(session, sources, waiting));
	const asleep = sources.sleeping.filter(chip => isSavedAgent(chip.saved)).map(chip => asleepEntry(chip, sources));
	const typed = sources.sessions.filter(session => running(session) && typedProgram(session) !== null).map(session => runningEntry(session, sources, waiting));
	return [...agents, ...asleep, ...typed].map(({ blocked, ...entry }) => ({ ...entry, current: entry.id === current, off: locked || blocked !== null }));
}

/** What the footer of the list says while nothing can be picked. */
export const LOCKED_NOTE = PICK_LOCKED;
