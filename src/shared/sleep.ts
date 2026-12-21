import type { RestoreTag, SavedSession } from "./saved-sessions";

/**
 * Putting sessions to sleep and snoozing worktrees (issue 533), as the
 * window and the main process speak of it. A session put to sleep ends as
 * Close ends it, and comes back as a sleeping chip whose Start opens it
 * again: an agent in its conversation, a shell as a new shell in the folder.
 * It is kept as a saved session (see ./saved-sessions.ts), so it survives a
 * restart.
 */

/** Put these sessions to sleep. With `snooze`, the worktree they are in is snoozed too, and none sleeps unless all can. */
export interface SleepRequest {
	sessions: string[];
	/** The worktree's id (`Worktree.id`) to snooze. */
	snooze?: string;
	/**
	 * Also an arena attempt's agent, which Timber started: it sleeps as its
	 * agent typed into a Terminal chip, to come back by the agent's own name
	 * in its conversation, without Timber's arguments. Only for the winner
	 * of a pick that takes the arena's name, whose folder moves (issue 530),
	 * since Timber does not start a renamed winner's agent again.
	 */
	attempts?: boolean;
}

/** A session put to sleep: its saved session, and the tag its chip starts it again with. */
export interface SleptSession {
	id: string;
	tag: RestoreTag;
	saved: SavedSession;
}

/** What came of putting one session to sleep. A session that was kept still runs, and the reason says why. */
export type SleepOutcome =
	| ({ outcome: "asleep" } & SleptSession)
	| { id: string; outcome: "kept"; reason: string };

/**
 * Sessions the main process put to sleep, told to the window before they
 * close, so each chip turns into its sleeping chip at once. `snoozed` names
 * the worktree snoozed with them, if any.
 */
export interface SessionsSlept {
	slept: SleptSession[];
	snoozed: string | null;
	/** Set when they were put to sleep because their programs died, not by the person or the idle timer (issue 953). */
	lost?: SessionsLost;
}

/**
 * Why sessions were put to sleep without being asked (issue 953): the session
 * host went away with every session it kept (`host`), or one agent was
 * killed by a signal (`killed`). `resumable` counts the conversations that
 * can be resumed from their sleeping chips; `unknown`, the agents that ended
 * with no conversation known, which ended with a note instead.
 */
export interface SessionsLost {
	cause: "host" | "killed";
	resumable: number;
	unknown: number;
}

/** What the window says when sessions were put to sleep because their programs died (issue 953). */
export function lostMessage(lost: SessionsLost): string {
	const resumable = lost.resumable === 1 ? "1 conversation can be resumed from its sleeping chip" : `${lost.resumable} conversations can be resumed from their sleeping chips`;
	if (lost.cause === "killed") return "An agent was killed, so its session ended. Its conversation can be resumed from its sleeping chip.";
	const unknown = lost.unknown === 0 ? "" : lost.unknown === 1 ? " The conversation of 1 agent was not known, so it cannot be resumed." : ` The conversations of ${lost.unknown} agents were not known, so they cannot be resumed.`;
	return lost.resumable === 0 ? `The session host stopped, so its sessions ended.${unknown}` : `The session host stopped, so its sessions ended. ${resumable}.${unknown}`;
}

/** Why a session cannot be put to sleep. */
export const SLEEP_REFUSALS = {
	notRunning: "It is not running.",
	conversation: "Timber does not know its conversation, so it could not come back to it.",
	program: "A program runs in it that Timber could not bring back.",
	full: "Its worktree has too many sleeping sessions to keep another.",
	multiplexer: "A multiplexer keeps running after its chip closes, so it is not put to sleep.",
	shell: "Only an agent is put to sleep when idle.",
	others: "Another session of this worktree cannot be put to sleep.",
	elsewhere: "Another copy of Timber that is running keeps the saved sessions, so this one cannot keep a sleeping one until that copy quits.",
} as const;

/** Why a workflow's own agent cannot be put to sleep: it is not an agent Timber can bring back, or its conversation was not found (issue 640). */
export function workflowSleepRefusal(workflow: string): string {
	return `It runs the ${workflow} workflow's own command, and Timber could not find that agent's conversation.`;
}

/** Which agents started from Timber's own command are read as typed (`readsAsTyped`). */
export interface OwnCommandReading {
	attempts: boolean;
	workflows: boolean;
}

/** A running agent session as the sleep decision reads it. `workflow`: the workflow whose own command it runs, or null. */
export interface OwnCommandSession {
	kind: string;
	program: string | null;
	attempt: boolean;
	workflow: string | null;
}

/**
 * Whether an agent started from Timber's own command is read as its agent
 * typed into a Terminal chip, by its own name: a workflow's own agent with
 * `workflows` (issue 640), an arena attempt's with `attempts` (issue 530).
 * The save at quit reads both (issue 791); sleeping reads an attempt's only
 * when asked.
 * A workflow's command may be a wrapper that names no agent, such as a
 * `claude-personal` script that sets the config folder and runs `claude`:
 * then the one agent in front of it is read. An attempt's command always
 * names its agent. Its conversation is the id Timber gave it at start, when
 * its agent takes one (issue 1043), read from its arguments; else it is
 * looked for. The main process and the mock engine both decide by it.
 */
export function readsAsTyped(session: OwnCommandSession, reading: OwnCommandReading): boolean {
	if (session.kind !== "agent") return false;
	if (reading.workflows && session.workflow !== null) return true;
	return reading.attempts && session.attempt && session.program !== null;
}
