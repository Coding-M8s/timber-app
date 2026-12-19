import type { BotOverview, BotOverviewRow } from "../shared/bot-overview";
import type { TerminalSession } from "../shared/terminal";

/** What the phone's Bots view says and offers beside the window's own words (issue 917). Pure. */

export const BOTS_EMPTY_ON_PHONE = "No bots in .timber/bots yet. Make one on the desktop.";
export const BOTS_READING = "Reading bots…";

/** The one line in place of the rows. The window's empty line names its New bot button, which a phone has not. */
export const botsMessage = (overview: Exclude<BotOverview, { state: "listed" }>): string => overview.state === "empty" ? BOTS_EMPTY_ON_PHONE : overview.message;

/** Whether the phone offers a bot's switch: where the window does, but turning on needs the approval that only the desktop gives. */
export const canTurn = (row: Pick<BotOverviewRow, "canSwitch" | "on" | "approved">): boolean => row.canSwitch && (row.on || row.approved);

/** The switch's name. The desktop says "on this machine", which on a phone would be the phone. */
export const switchLabel = (name: string): string => `Run ${name} on the desktop`;

/** A switch that was pressed: which bot, to what, and, once the desktop said yes, the bots as they were shown then. */
export interface Turning {
	name: string;
	on: boolean;
	seen?: BotOverview | null;
}

/**
 * Whether a press is done: the desktop said yes, and the bots shown have the new state or were read again since. The
 * answer comes before the window's own read of its bots, so ending at the answer would show the old state as settled.
 */
export function isTurned({ name, on, seen }: Turning, shown: BotOverview | null): boolean {
	if (seen === undefined) return false;
	return shown !== seen || (shown?.state === "listed" && shown.bots.some(row => row.name === name && row.on === on));
}

/** Whether a bot's switch waits: for its own change to show, or for the answer to another's. */
export const switchWaits = (turning: Turning | null, name: string): boolean => turning !== null && (turning.name === name || turning.seen === undefined);

/** What a bot waits for that the phone cannot do, or null. */
export function approvalNote(row: Pick<BotOverviewRow, "name" | "canSwitch" | "on" | "approved">): string | null {
	if (!row.canSwitch || row.approved) return null;
	return row.on ? `Approve ${row.name} on the desktop before it runs again.` : `Approve ${row.name} on the desktop to turn it on.`;
}

/** An agent session a bot started, with the issue it works on. */
export interface BotSession {
	session: TerminalSession;
	issue: string;
	title: string;
}

/** The agent sessions open now in the worktrees a bot started its agent in, newest worktree first. One the person started there is among them, as on the desktop. */
export function botSessions(row: Pick<BotOverviewRow, "worktrees">, sessions: readonly TerminalSession[]): BotSession[] {
	return [...row.worktrees].reverse().flatMap(({ path, key, title }) =>
		sessions.filter(session => session.kind === "agent" && session.path === path).map(session => ({ session, issue: key, title })));
}

/** When a bot did something: the time, with the day when it was not today. */
export function botTime(at: number, now: number): string {
	const then = new Date(at);
	const time = then.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
	return then.toDateString() === new Date(now).toDateString() ? time : `${then.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}
