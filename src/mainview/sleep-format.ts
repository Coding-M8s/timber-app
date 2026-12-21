import { idleDuration } from "../shared/idle-sleep";
import { type SavedSession, isSavedAgent } from "../shared/saved-sessions";
import { SLEEP_REFUSALS } from "../shared/sleep";
import type { TerminalSession } from "../shared/terminal";
import type { SnoozeEntry, WorktreeMenuItem } from "./worktree-menu-format";

/**
 * What Sleep and Snooze say (issue 533). Pure, so it can be tested without a
 * window.
 */

/** The note under a sleeping chip's description for a session put to sleep: what Start does, and why it sleeps. */
export function asleepNote(saved: SavedSession): string {
	const why = saved.idle === undefined ? "Asleep to free memory." : `Put to sleep after ${idleDuration(saved.idle)} idle.`;
	// A multiplexer's chip that has not started sleeps on in a snoozed worktree.
	const back = saved.kind === "multiplexer" ? "Start attaches to its session again." : comesBack(isSavedAgent(saved));
	return `${why} ${back} What it printed is not kept.`;
}

/** What Start does for a session put to sleep: an agent goes back to its conversation, a shell starts anew in its folder. */
function comesBack(agent: boolean): string {
	return agent ? "Start brings it back in the same conversation." : "Start opens a new shell in its folder.";
}

/** Why a running session's Sleep is off, or null when it is on. */
export function sleepOff(session: TerminalSession, refusal: string | undefined): string | null {
	if (session.state.kind !== "running") return "It has ended.";
	if (session.kind === "multiplexer") return SLEEP_REFUSALS.multiplexer;
	if (session.kind !== "terminal" && session.kind !== "agent") return SLEEP_OTHER;
	return refusal ?? null;
}

/** A Timber command or an editor in a session is never put to sleep: it would not come back. */
const SLEEP_OTHER = "A Timber command or an editor runs in it, which would not come back.";

/** What a session's chip menu offers first: Sleep, off with the reason, or with a warning for one that is busy. */
export function sleepMenuItem(session: TerminalSession, refusal: string | undefined): WorktreeMenuItem {
	const off = sleepOff(session, refusal);
	const busy = session.status?.state === "working" || session.status?.state === "blocked";
	return {
		id: "sleep",
		label: "Sleep",
		disabled: off !== null,
		note: off ?? (busy ? BUSY_NOTE : null),
		description: off === null ? `End ${session.name} to free memory. ${session.kind === "agent" ? comesBack(true) : "Start opens it again in its folder, an agent typed into it back in its conversation."}` : null,
	};
}

/** Sleeping a session that works or waits for the person is their choice, said under the entry. */
export const BUSY_NOTE = "It is working: sleeping stops it.";

/**
 * Snooze for a worktree: off when it has no chip, or when a session of it
 * cannot be put to sleep, with the first reason.
 */
export function snoozeEntry(snoozed: boolean, chips: number, sessions: readonly TerminalSession[], refusals: Readonly<Record<string, string>>): SnoozeEntry {
	if (snoozed) return { snoozed, note: null };
	if (chips === 0) return { snoozed, note: "It has no sessions to put to sleep." };
	for (const session of sessions) {
		if (session.state.kind !== "running") continue;
		const off = sleepOff(session, refusals[session.id]);
		if (off !== null) return { snoozed, note: `${session.name}: ${off}` };
	}
	return { snoozed, note: null };
}
