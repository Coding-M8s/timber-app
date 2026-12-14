import type { TerminalSession } from "../shared/terminal";
import { waitingCount } from "../shared/session-status";
import type { PushRow } from "./push-state";

/**
 * What the page does with the icon's badge (issue 828, see docs/phone.md), kept apart from the hook in use-badge.ts so
 * it is tested without a browser.
 */

/** What the page knows when it decides. */
export interface BadgeFacts {
	connected: boolean;
	demo: boolean;
	/** The sessions were read from the desktop since this connect, so they are not the empty first list or the old one from before a lost connection. */
	read: boolean;
	/** The "Notify this phone" row, or null where there is none (the demo). */
	row: PushRow | null;
	sessions: readonly TerminalSession[];
}

/** Leave the icon as it is, or put `count` on it (0 takes it off). */
export type BadgeAction = { kind: "leave" } | { kind: "set"; count: number };

const LEAVE: BadgeAction = { kind: "leave" };

/**
 * The icon from what the page knows. Left alone in the demo, while not connected, before the sessions were read since
 * this connect, while the desktop has not said what this phone's notifications are, and where they are unavailable.
 * Off when this phone's notifications or the desktop's are off, since nothing could correct a number while Timber is
 * closed. Otherwise the sessions that need the person.
 */
export function badgeAction({ connected, demo, read, row, sessions }: BadgeFacts): BadgeAction {
	if (demo || !connected || !read || row === null) return LEAVE;
	if (row.kind === "unavailable") return LEAVE;
	if (row.kind === "desktop-off") return { kind: "set", count: 0 };
	if (!row.ready) return LEAVE;
	return { kind: "set", count: row.on ? waitingCount(sessions) : 0 };
}
