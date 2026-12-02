import type { ChildStatus, ProgramStatus, StatusState } from "./program-status";

/**
 * Putting idle agent sessions to sleep (issue 533): the setting, and which
 * sessions the timer may put to sleep. Pure, so it can be tested without a
 * window.
 */

/** The choices of "Put idle agents to sleep", in minutes. 0 is Never, the default. */
export const IDLE_SLEEP_CHOICES = [0, 15, 30, 60, 120] as const;
export type IdleSleepMinutes = typeof IDLE_SLEEP_CHOICES[number];

/** A saved choice, or undefined when it is not one of the choices. */
export function readIdleSleep(value: unknown): IdleSleepMinutes | undefined {
	return (IDLE_SLEEP_CHOICES as readonly unknown[]).includes(value) ? value as IdleSleepMinutes : undefined;
}

/** How a choice reads in Settings and in a sleeping chip's pane. */
export function idleSleepLabel(minutes: IdleSleepMinutes): string {
	if (minutes === 0) return "Never";
	return `After ${idleDuration(minutes)} idle`;
}

/** "15 minutes", "1 hour", "2 hours". */
export function idleDuration(minutes: number): string {
	if (minutes % 60 === 0) return minutes === 60 ? "1 hour" : `${minutes / 60} hours`;
	return minutes === 1 ? "1 minute" : `${minutes} minutes`;
}

/** What the timer reads of one session. */
export interface IdleCandidate {
	id: string;
	/** Whether its process still runs. */
	running: boolean;
	/** What the program last reported about itself, or null when it reported nothing. */
	status: ProgramStatus | null;
	/** Its subagents' and background tasks' records. */
	children: readonly ChildStatus[];
	/** When it last printed or was typed into, in milliseconds. */
	lastActive: number;
	/** Whether its terminal is on screen in a visible window. */
	onScreen: boolean;
}

/** The states in which a program is at rest: it finished its turn, or waits for nothing. */
const RESTING: readonly StatusState[] = ["idle", "done"];

/**
 * Whether the timer may put a session to sleep now. Only a program that
 * reports its status, so a shell never is, and only when it and every child
 * record rest: one that works, waits for the person (`blocked`), or reported
 * an error is never put to sleep, nor one whose status is not known. Not the
 * session on screen, and not before `minutes` without output or typing.
 */
export function canSleepIdle(session: IdleCandidate, minutes: IdleSleepMinutes, now: number): boolean {
	if (minutes === 0 || !session.running || session.onScreen || session.status === null) return false;
	if (!RESTING.includes(session.status.state)) return false;
	if (session.children.some(child => !RESTING.includes(child.state))) return false;
	return now - session.lastActive >= minutes * 60_000;
}
