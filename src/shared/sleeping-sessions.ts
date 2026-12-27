import { ORCHESTRATOR_NAME } from "./orchestrator";
import { type AgentId, agentById } from "./agent-registry";
import { idleDuration } from "./idle-sleep";
import { choiceOf } from "./agent-model";
import { type RestoreTag, type SavedSession, isSavedAgent } from "./saved-sessions";
import type { OpenTerminalRequest } from "./terminal";

/**
 * A saved session while it sleeps, before it starts again: its words, the
 * request that starts it, and how a phone sees and wakes one (issue 1164).
 * The window's sleeping chips (src/mainview/components/TerminalPanel.tsx) and
 * the main process (src/bun/session-wakes.ts) both read these, so a phone
 * shows the desktop's words. Pure.
 */

/** A session that sleeps in a worktree, as a phone lists it. It carries nothing the phone could start by itself: it wakes by `index` and `key`. */
export interface SleepingSession {
	/** Its index among its worktree's saved sessions (`RestoreTag`). */
	index: number;
	/** What sleeps there and what would run, as one opaque word. Waking is refused once it is another. */
	key: string;
	/** What its chip says. */
	name: string;
	/** The agent it comes back as, by its name in Settings or, typed into a terminal, its own; null for a shell or a multiplexer. */
	agent: string | null;
	/** That agent in the registry, for its mark, or null for one the app does not know. */
	program: AgentId | null;
	/** What will start, as the chip's pane says it. */
	what: string;
	/** What Start does, as the chip's pane says it. */
	note: string;
	/** Whether `note` says that its conversation will not be back, which is said where one tap starts it (issue 1221). */
	lost: boolean;
	/** The command line that would run, or null when it cannot start. A new conversation's id, made at the start, reads as `NEW_CONVERSATION_ID`. */
	command: string | null;
	/** Why it cannot start, or null. */
	problem: string | null;
}

/** A worktree where sessions sleep (issue 1221), by `Worktree.id`: how many, and whether it is snoozed. */
export interface SleepingWorktree {
	worktree: string;
	sessions: number;
	snoozed: boolean;
}

/** What sleeps in a worktree as the saved sessions have it, for the window to make the chips it lacks (issue 1221). Never sent to a phone. */
export interface AsleepWorktree {
	worktree: string;
	snoozed: boolean;
	/** Each with its index among the worktree's saved sessions, which leaves holes where one started or was closed. */
	sessions: { index: number; session: SavedSession }[];
}

/** The saved sessions still asleep, by worktree, as `SavedCarry.pending` and `snoozed` have them. */
export function asleepWorktrees(pending: ReadonlyMap<string, readonly { index: number; session: SavedSession }[]>, snoozed: ReadonlySet<string>): AsleepWorktree[] {
	return [...pending].map(([worktree, sessions]) => ({ worktree, snoozed: snoozed.has(worktree), sessions: sessions.map(({ index, session }) => ({ index, session })) }));
}

/** The same as a phone's Workspace list needs it: nothing of a session itself. */
export const sleepingWorktrees = (asleep: readonly AsleepWorktree[]): SleepingWorktree[] =>
	asleep.map(({ worktree, sessions, snoozed }) => ({ worktree, sessions: sessions.length, snoozed }));

/** The worktree whose sleeping sessions are asked for. */
export interface SleepingSessionsRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path. */
	worktree: string;
}

/** Wake one listed session, as it was shown. */
export interface WakeSessionRequest extends SleepingSessionsRequest {
	index: number;
	key: string;
}

/** How a saved agent will not be back in its conversation: `lost` starts it fresh, and `shell` opens a shell in place of a typed agent. */
export type ConversationLoss = "lost" | "shell";

/** What a request would start, as the main process works it out, with nothing started. */
export interface StartPreview {
	/** The command line, a new conversation's id as `NEW_CONVERSATION_ID`. */
	command: string;
	program: AgentId | null;
	loss: ConversationLoss | null;
	/** Everything that decides what runs: the words, the environment's changes, and the folder. Never shown or sent. */
	identity: string;
}

/** Asked right before a session's program starts, with what starts: why it must not, or null. */
export type StartGate = (start: StartPreview) => string | null;

/** What stands in a shown command for the id of a conversation that has not started. */
export const NEW_CONVERSATION_ID = "<new id>";

/** What its chip says: the name the person gave it, else its agent's or multiplexer's name, else "Terminal". */
export function sleepingChipName(saved: SavedSession): string {
	if (saved.name !== undefined) return saved.name;
	if (saved.kind === "multiplexer") return saved.multiplexer;
	if (saved.kind !== "agent") return "Terminal";
	return saved.orchestrator === true ? ORCHESTRATOR_NAME : saved.agent;
}

/** The agent that comes back, or null for a shell or a multiplexer. */
export function sleepingAgentName(saved: SavedSession): string | null {
	if (saved.kind === "agent") return saved.agent;
	return saved.kind === "terminal" && saved.typed !== undefined ? agentById(saved.typed.program).name : null;
}

/** What will start when the chip is shown, for the pane and the chip's description. */
export function describeSleepingChip(saved: SavedSession, path: string): string {
	if (saved.kind === "terminal") return `Terminal in ${path}`;
	if (saved.kind === "multiplexer") return `${saved.multiplexer}, attached to its session again`;
	return saved.conversation === undefined ? `${saved.agent}, in a new conversation` : `${saved.agent}, back in its conversation`;
}

/** The note under the description: what Start does. */
export const SLEEPING_NOTE = "Start opens it again. What it printed last time is not kept.";

/** The note under a sleeping chip's description for a session put to sleep: what Start does, and why it sleeps. */
export function asleepNote(saved: SavedSession): string {
	const why = saved.idle === undefined ? "Asleep to free memory." : `Put to sleep after ${idleDuration(saved.idle)} idle.`;
	// A multiplexer's chip that has not started sleeps on in a snoozed worktree.
	const back = saved.kind === "multiplexer" ? "Start attaches to its session again." : comesBack(isSavedAgent(saved));
	return `${why} ${back} What it printed is not kept.`;
}

/** What Start does for a session put to sleep: an agent goes back to its conversation, a shell starts anew in its folder. */
export function comesBack(agent: boolean): string {
	return agent ? "Start brings it back in the same conversation." : "Start opens a new shell in its folder.";
}

/** The request that starts a saved session again in its worktree, at the size every new session starts with until its pane fits it. */
export function savedRequest(place: { repository: string; path: string }, tag: RestoreTag, saved: SavedSession): OpenTerminalRequest {
	const request: OpenTerminalRequest = { repository: place.repository, worktree: place.path, cols: 80, rows: 24, restore: { worktree: tag.worktree, index: tag.index } };
	if (saved.kind === "agent") {
		request.agent = saved.agent;
		Object.assign(request, choiceOf(saved));
		if (saved.conversation !== undefined) request.resume = saved.conversation;
		if (saved.orchestrator) request.orchestrator = {};
	}
	// By its name only: the main process takes its command from Settings.
	if (saved.kind === "multiplexer") request.multiplexer = saved.multiplexer;
	if (saved.name !== undefined) request.name = saved.name;
	return request;
}
