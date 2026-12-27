import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { SleepingSession, WakeSessionRequest } from "../shared/sleeping-sessions";
import type { TerminalSession } from "../shared/terminal";

/**
 * The sleeping sessions of a worktree on the phone (issue 1164), as pure functions and one small runner. The words and
 * the command come from the desktop with each session (`SleepingSession`); none are written here. One tap on a row starts
 * it (issue 1221), so the row says everything that a tap does.
 */

/** The heading over the sleeping sessions in the Sessions tab. */
export const ASLEEP_HEADING = "Asleep";

/** Why Start is off while the phone has no connection. */
export const WAKE_OFF = "Not connected to Timber, so no session can start.";

/**
 * The sessions that still sleep: those read last, without any that a session heard since runs from. Worked out from the
 * sessions as they are now, never kept, since the same place can sleep again after a wake.
 */
export function stillAsleep(listed: readonly SleepingSession[], worktree: string, sessions: readonly TerminalSession[]): SleepingSession[] {
	const awake = new Set(sessions.flatMap(({ state, restored }) => state.kind === "running" && restored?.worktree === worktree ? [restored.index] : []));
	return listed.filter(({ index }) => !awake.has(index));
}

/** The line under a session's name: what starts, with the agent when that does not say it, as for one typed into a terminal. */
export const sleepingDetail = ({ what, agent }: Pick<SleepingSession, "what" | "agent">): string => agent === null || what.includes(agent) ? what : `${agent}: ${what}`;

/** Ask the desktop to start a session as it was listed: the session, or why not. An answer that did not come says so, since the session may run. */
export async function runWake(engine: Pick<PhoneEngine, "wakeSession">, request: WakeSessionRequest): Promise<{ session: TerminalSession } | { message: string }> {
	try {
		const result = await engine.wakeSession(request);
		return result.outcome === "opened" ? { session: result.session } : { message: result.message };
	} catch (error) {
		return { message: `The phone did not hear whether the session started, so it may run: ${messageOf(error)}` };
	}
}

/** What `wakeInTurn` tells as it goes. */
export interface WakeHeard {
	/** The place of the session starting now, and null once none is. */
	starting: (index: number | null) => void;
	woke: (session: TerminalSession) => void;
	/** Why the session at this place did not start, and null as it is tried again. */
	failed: (index: number, message: string | null) => void;
}

/** Start these one after another. One that does not start does not stop the rest. */
export async function wakeInTurn(engine: Pick<PhoneEngine, "wakeSession">, place: { repository: string; worktree: string }, listed: readonly Pick<SleepingSession, "index" | "key">[], heard: WakeHeard): Promise<void> {
	for (const { index, key } of listed) {
		heard.starting(index);
		heard.failed(index, null);
		const ended = await runWake(engine, { ...place, index, key });
		if ("session" in ended) heard.woke(ended.session);
		else heard.failed(index, ended.message);
	}
	heard.starting(null);
}
