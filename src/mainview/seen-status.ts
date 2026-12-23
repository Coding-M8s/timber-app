import { type ShownStatus, type ShownStatusKind, alertStatus, canBeSeen, hasStatusMark, shownStatus } from "../shared/session-status";
import type { TerminalSession } from "../shared/terminal";

/**
 * Which agent statuses the person has seen, so a Done, an Error, or a crash
 * they already looked at turns quiet. Everything here is pure.
 *
 * A status is seen once its session is on screen in a window that shows and
 * has the focus: the chosen chip of the selected worktree, while the
 * Workspace tab shows. Needs you is never seen, because the agent still
 * waits on the person. A new state from the agent starts unseen again: the
 * mark is kept only while the session stays in the state it was seen in. A
 * new report in the same state, such as Done with a new message, stays seen.
 * The main process keeps the mark too (`TerminalSession.seen`, issue 815), so
 * a status seen on a phone is seen here, and the other way round, and the
 * window forgets nothing when it reloads. The session host keeps it too, so
 * a kept session is still seen after a restart of the app (issue 1206).
 */

/** The session id and the state it was seen in. */
export type SeenStatuses = Readonly<Record<string, ShownStatusKind>>;

/**
 * The seen statuses after a change, from the sessions and the session on
 * screen in a focused window, or null when none is. A session that left the
 * state it was seen in, or is gone, is forgotten; the one on screen is seen
 * when its state can be; one the main process says was seen (`seen`, set on a
 * phone) is seen in the state it shows. Answers the same object when nothing
 * changed.
 */
export function withSeenStatuses(seen: SeenStatuses, terminals: readonly TerminalSession[], onScreen: string | null): SeenStatuses {
	const shown = new Map(terminals.map(session => [session.id, shownStatus(session).kind]));
	const before = Object.entries(seen);
	const kept = before.filter(([id, kind]) => shown.get(id) === kind);
	// Every mark is the state its session shows now, so a mark from the main process never changes one that is kept.
	const next: Record<string, ShownStatusKind> = { ...Object.fromEntries(kept), ...seenIn(terminals) };
	const here = onScreen === null ? undefined : shown.get(onScreen);
	if (onScreen !== null && here !== undefined && canBeSeen(here)) next[onScreen] = here;
	return kept.length === before.length && Object.keys(next).length === kept.length ? seen : next;
}

/** The statuses the main process says were seen (`TerminalSession.seen`): what a phone shows quiet, since it keeps no seen state of its own. */
export function seenIn(sessions: readonly TerminalSession[]): SeenStatuses {
	return Object.fromEntries(sessions.flatMap(session => session.seen !== undefined && shownStatus(session).kind === session.seen ? [[session.id, session.seen] as const] : []));
}

/** Whether a session's status as shown now was seen. */
export function isSeen(seen: SeenStatuses, session: Pick<TerminalSession, "id" | "state" | "status"> & Partial<Pick<TerminalSession, "endedAgent" | "endedSetup">>): boolean {
	const kind = shownStatus(session).kind;
	return canBeSeen(kind) && seen[session.id] === kind;
}

/**
 * The statuses a collapsed repository header sums up: the status that counts
 * for each session with a status mark (`alertStatus`, so a task that needs
 * you counts as the session needing you), less those that are the session's
 * own status and were seen. A task that needs you is never left out.
 */
export function unseenStatuses(sessions: readonly TerminalSession[], seen: SeenStatuses): ShownStatus[] {
	return sessions.filter(hasStatusMark).flatMap(session => {
		const counted = alertStatus(session);
		return counted.child === null && isSeen(seen, session) ? [] : [counted.status];
	});
}
