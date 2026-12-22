import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { SleepingSession, WakeSessionRequest } from "../shared/sleeping-sessions";
import type { TerminalSession } from "../shared/terminal";
import type { ActionOutcome } from "./action-plan";

/**
 * The sleeping sessions of a worktree on the phone (issue 1164), as pure functions and one small runner. The words and
 * the command come from the desktop with each session (`SleepingSession`); none are written here.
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

/** What the sheet shows of a session. Without a command, `blocker` says why. */
export function wakeSheet(asleep: SleepingSession, connected: boolean): { title: string; notes: string[]; command: string; commandLabel: string | undefined; blocker: string | null } {
	return {
		title: `Start ${asleep.name}`,
		notes: [sleepingDetail(asleep), asleep.note],
		command: asleep.command ?? "",
		commandLabel: asleep.command === null ? "Cannot start" : undefined,
		blocker: asleep.problem ?? (connected ? null : WAKE_OFF),
	};
}

/** Ask the desktop to start a session as it was shown: the session, or how it ended. An answer that did not come says so, since the session may run. */
export async function runWake(engine: Pick<PhoneEngine, "wakeSession">, request: WakeSessionRequest): Promise<{ session: TerminalSession } | { outcome: ActionOutcome }> {
	const ended = (text: string) => ({ outcome: { tone: "failed" as const, title: null, text, files: [], link: null, shell: false } });
	try {
		const result = await engine.wakeSession(request);
		return result.outcome === "opened" ? { session: result.session } : ended(result.message);
	} catch (error) {
		return ended(`The phone did not hear whether the session started, so it may run: ${messageOf(error)}`);
	}
}
