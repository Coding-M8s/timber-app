/**
 * What the service worker (sw.ts) decides about a push and a tap on its
 * notification, kept apart so it is tested without a worker (issue 460, see
 * docs/phone.md). Only sw.ts imports this file, and nothing in the page does:
 * a module both entries import would be hoisted into a shared chunk, and a
 * classic worker cannot import.
 */

/** The cache and request the worker saves a tapped session in, and the page reads it from (platform.ts holds the same two). */
export const OPEN_CACHE = "timber-push";
export const OPEN_REQUEST = "./open-session";
/** The request the worker keeps the desktop time of the last badge it applied under, in the same cache (issue 828; badge.ts holds it too). */
export const BADGE_REQUEST = "./badge-stamp";
/** How long a push service holds a push (src/bun/web-push.ts's TTL, an hour): no push is older than this when it arrives. */
export const PUSH_TTL = 3_600_000;

/** The icon a notification shows, beside sw.js at the page's root. */
const ICON = "./icon-192.png";

/** What a push shows when it cannot be read: Safari revokes a subscription whose pushes show nothing. */
const GENERIC = { title: "Timber", body: "An agent needs you." };

/** The tag of a test notification, which opens no session. */
const TEST_TAG = "timber-test";

export interface Notice {
	title: string;
	options: { body: string; tag: string; renotify: true; data: { session: string | null; open?: string }; icon: string };
}

/** What a push reads as: the payload without `kind`'s unknown values, which count as absent. */
interface ReadPayload {
	title: string;
	body: string;
	session: string | null;
	kind: "bell" | null;
	/** The session a tap opens where it is not `session`. */
	open: string | null;
	clear: boolean;
	/** The count of sessions that need the person and when it was counted, or null when either is not usable (issue 828). */
	badge: { count: number; at: number } | null;
}

/** A text that says something, or null. */
const filled = (value: unknown): string | null => typeof value === "string" && value !== "" ? value : null;

/** The badge a payload holds: a nonnegative whole number counted at a finite time, else null. Never makes the payload unreadable. */
function readBadge(badge: unknown, at: unknown): ReadPayload["badge"] {
	if (typeof badge !== "number" || !Number.isSafeInteger(badge) || badge < 0) return null;
	return typeof at === "number" && Number.isFinite(at) ? { count: badge, at } : null;
}

/** The value as a record of unknown values, or an empty one when it is not an object. */
function asRecord(value: unknown): Record<string, unknown> {
	return (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
}

/** The desktop's payload (src/shared/phone/push.ts) from the bytes' text, or null when it is not one. */
function readPayload(text: string): ReadPayload | null {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return null;
	}
	const { v, title, body, session, kind, open, clear, badge, at } = asRecord(value);
	if (v !== 1 || typeof title !== "string" || typeof body !== "string") return null;
	if (session !== null && typeof session !== "string") return null;
	return { title, body, session, kind: kind === "bell" ? "bell" : null, open: filled(open), clear: clear === true, badge: readBadge(badge, at) };
}

/** The notification for a push whose data reads as `text` (null when it had none). Always one, readable or not. */
export function noticeFor(text: string | null): Notice {
	const read = text === null ? null : readPayload(text);
	const shown = read ?? { ...GENERIC, session: null, kind: null, open: null };
	const session = shown.session !== null && shown.session !== "" ? shown.session : null;
	return {
		title: shown.title === "" ? GENERIC.title : shown.title,
		// renotify: a second Needs you for the same session sounds on Android instead of replacing the first silently.
		// A bell has its own tag, so it never replaces a Needs you notification for the same session (issue 825).
		options: { body: shown.body, tag: session === null ? TEST_TAG : shown.kind === "bell" ? `${session}:bell` : session, renotify: true, data: { session, ...shown.open === null ? {} : { open: shown.open } }, icon: ICON },
	};
}

/** What a push does (issue 827): take a session's notifications back, or show one. */
export type PushStep = { kind: "clear"; session: string } | { kind: "show"; notice: Notice };

/**
 * What a push does. A readable one that says `clear` for a session takes that session's notifications back and shows
 * nothing; anything else, even a clear with no session to name, shows a notification, since Safari revokes a
 * subscription whose pushes show nothing.
 */
export function pushStep(text: string | null): PushStep {
	const read = text === null ? null : readPayload(text);
	if (read !== null && read.clear && read.session !== null && read.session !== "") return { kind: "clear", session: read.session };
	return { kind: "show", notice: noticeFor(text) };
}

/** What a push does to the icon's badge (issue 828): leave it, or set it to `count`, counted at the desktop's time `at` (0 clears). */
export type BadgeStep = { kind: "leave" } | { kind: "set"; count: number; at: number };

/**
 * What a push does to the badge, given the desktop time of the last badge applied here (null when none). Pushes held
 * while a phone was offline arrive in any order, so one counted before the kept time is skipped, unless the kept time
 * is more than a push's whole lifetime newer: no push waits that long, so the desktop's clock was set back.
 */
export function badgeStep(text: string | null, kept: number | null): BadgeStep {
	const badge = text === null ? null : readPayload(text)?.badge ?? null;
	if (badge === null) return { kind: "leave" };
	if (kept !== null && badge.at < kept && kept - badge.at <= PUSH_TTL) return { kind: "leave" };
	return { kind: "set", count: badge.count, at: badge.at };
}

/** The notifications among `shown` that carry this session, and no others. */
export function withSession<Shown extends { data: unknown }>(shown: readonly Shown[], session: string): Shown[] {
	return shown.filter(each => sessionOf(each.data) === session);
}

/** The session a notification carries in its data, or null. */
export function sessionOf(data: unknown): string | null {
	const session = (typeof data === "object" && data !== null ? (data as { session?: unknown }).session : null) ?? null;
	return typeof session === "string" && session !== "" ? session : null;
}

/** The session a tap on a notification opens: what it says to open, else its own session. */
export function tappedSession(data: unknown): string | null {
	return filled(asRecord(data).open) ?? sessionOf(data);
}

/** What a tap does: tell an open window, or open one. */
export function tapStep(windowCount: number): "focus" | "open" {
	return windowCount > 0 ? "focus" : "open";
}
