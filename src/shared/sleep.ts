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
}

/** Why a session cannot be put to sleep. */
export const SLEEP_REFUSALS = {
	notRunning: "It is not running.",
	conversation: "Timber does not know its conversation, so it could not come back to it.",
	program: "A program runs in it that Timber could not bring back.",
	full: "Its worktree has too many sleeping sessions to keep another.",
	shell: "Only an agent is put to sleep when idle.",
	others: "Another session of this worktree cannot be put to sleep.",
} as const;
