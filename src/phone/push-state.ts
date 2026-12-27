import type { PushState } from "../shared/phone/push";

/**
 * The page's decisions about web push (issue 460, see docs/phone.md), kept
 * apart from the hook and markup in use-push.ts so they are tested without a
 * browser.
 */

/** Whether this phone can show notifications at all, or why not, with the steps that make them work (none when nothing here can). */
export type PushAvailability = { ok: true } | { ok: false; reason: string; steps: readonly string[] };

/**
 * What the "Notify this phone" row shows: a working switch, or where notifications cannot work a reason and the
 * steps that fix it, with no switch (issue 808).
 */
export type PushRow =
	| { kind: "unavailable"; reason: string; steps: readonly string[] }
	| { kind: "desktop-off"; reason: string; steps: readonly string[] }
	/** `ready` is false while the desktop has not said (not connected, or its answer failed), so the switch cannot be tapped. */
	| { kind: "switch"; on: boolean; ready: boolean };

export const DESKTOP_OFF_REASON = "Turn on a Notify phones setting in Settings, Phone on the desktop.";
export const NEEDS_HTTPS = "Notifications need the HTTPS address.";
export const NEEDS_HOME_SCREEN = "On iPhone, notifications work in the Home Screen app.";
export const NO_PUSH = "This browser cannot show notifications from Timber.";
export const PUSH_BLOCKED = "Notifications are blocked for Timber in this phone's settings.";

const OPEN_HTTPS_STEP = "On the computer, press Connect a phone, open Use it away from home, and scan its code.";
/** The home-screen app keeps its own storage, and the code this page paired with is spent: it pairs with a new one. */
const HOME_SCREEN_STEPS = ["Tap Share.", "Tap Add to Home Screen.", "Open Timber from the icon. If it shows a Connect button, press Connect a phone on the computer, tap Connect, and press Allow."];

/** What the page finds out about the phone to decide whether notifications can work (platform.ts gathers it). */
export interface PushFacts {
	/** The dev server's demo, which has no desktop to notify. */
	demo: boolean;
	/** The page is a secure context: the HTTPS address, or localhost. */
	secure: boolean;
	/** The browser has a service worker, a push manager, and notifications. */
	supported: boolean;
	/** An iPhone or iPad, where notifications need the home-screen app. */
	apple: boolean;
	/** Opened from the home-screen icon. */
	standalone: boolean;
	/** The notification permission, or "unsupported". */
	permission: string;
}

/** Whether notifications can work here, in the order a person fixes them. The steps never name the HTTPS address on a page that is already on it. */
export function pushAvailabilityOf({ demo, secure, supported, apple, standalone, permission }: PushFacts): PushAvailability {
	if (demo) return { ok: false, reason: NO_PUSH, steps: [] };
	// A home-screen icon made from the Wi-Fi address stays on it, so on iPhone it is added again from the HTTPS address.
	if (!secure) return { ok: false, reason: NEEDS_HTTPS, steps: apple ? [OPEN_HTTPS_STEP, ...HOME_SCREEN_STEPS] : [OPEN_HTTPS_STEP, "Pair there."] };
	if (!supported) return apple && !standalone ? { ok: false, reason: NEEDS_HOME_SCREEN, steps: HOME_SCREEN_STEPS } : { ok: false, reason: NO_PUSH, steps: [] };
	if (permission === "denied") return { ok: false, reason: PUSH_BLOCKED, steps: [] };
	return { ok: true };
}

/**
 * The row for this phone's availability, what the desktop said (null until it did), and whether this phone holds a
 * subscription. It is the phone's Settings screen's row and is never hidden: a switch where notifications can work,
 * else the reason and the steps.
 */
export function pushRow(availability: PushAvailability, state: PushState | null, held: boolean): PushRow {
	if (!availability.ok) return { kind: "unavailable", reason: availability.reason, steps: availability.steps };
	if (state !== null && !state.enabled) return { kind: "desktop-off", reason: DESKTOP_OFF_REASON, steps: [] };
	return { kind: "switch", on: held && state !== null && state.subscribed, ready: state !== null };
}

/**
 * What a connect does about a subscription this phone holds, never prompting: nothing without one or while the
 * desktop's setting is off, send it again (endpoints rotate), or when the desktop's key is not the one it was made
 * with (the desktop's keys were remade) drop it and, with permission already given, subscribe again with the new key.
 */
export function resubscribeStep(state: PushState, held: { key: string } | null, permission: string): "none" | "send" | "remake" | "drop" {
	if (held === null) return "none";
	if (held.key !== state.key) return state.enabled && permission === "granted" ? "remake" : "drop";
	return state.enabled ? "send" : "none";
}

/**
 * Whether this push service takes a push that shows nothing (issue 827): only Google's, which Chromium browsers on
 * Android use and which allows a limited number. Apple revokes a subscription after a push that shows nothing, and
 * Mozilla's behavior is not known, so those and anything else are sent none.
 */
export function takesClears(endpoint: string): boolean {
	try {
		const url = new URL(endpoint);
		return url.protocol === "https:" && url.hostname === "fcm.googleapis.com";
	} catch {
		return false;
	}
}

/** The session in a notification's data, or null. The worker has its own (push-notice.ts), which the page must not import. */
function sessionIn(data: unknown): string | null {
	const session = typeof data === "object" && data !== null ? (data as { session?: unknown }).session : null;
	return typeof session === "string" && session !== "" ? session : null;
}

/** The part of a service worker registration that lists and closes what it shows. */
export interface ShownNotices {
	getNotifications(): Promise<{ data: unknown; close(): void }[]>;
}

/**
 * Close the notifications whose session `clears` picks (issue 827). They are read without a tag, since the tag is not
 * reliable on every phone, and a test notification, which has no session, stays. Best effort: never throws.
 */
export async function closeNotices(registration: ShownNotices, clears: (session: string) => boolean): Promise<void> {
	try {
		for (const notice of await registration.getNotifications()) {
			const session = sessionIn(notice.data);
			if (session === null || !clears(session)) continue;
			try {
				notice.close();
			} catch {
				// One that cannot be closed does not keep the others.
			}
		}
	} catch {
		// Left as it is.
	}
}

/** What the Settings screen draws and does for "Notify this phone". */
export interface PushView {
	/** The Settings row. */
	row: PushRow;
	/** Turning it on or off is running. */
	busy: boolean;
	/** Why the last turn on or off failed, or null. */
	error: string | null;
	onToggle: () => void;
}
