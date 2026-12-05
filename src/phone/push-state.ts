import type { PushState } from "../shared/phone/push";

/**
 * The page's decisions about web push (issue 460, see docs/phone.md), kept
 * apart from the hook and markup in use-push.ts so they are tested without a
 * browser.
 */

/** Whether this phone can show notifications at all, or why not. */
export type PushAvailability = { ok: true } | { ok: false; reason: string };

/** What the "Notify this phone" row shows. */
export type PushRow =
	| { kind: "unavailable"; reason: string }
	| { kind: "desktop-off"; reason: string }
	/** `ready` is false while the desktop has not said (not connected, or its answer failed), so the switch cannot be tapped. */
	| { kind: "switch"; on: boolean; ready: boolean };

export const DESKTOP_OFF_REASON = "Turn on Notify phones when an agent needs you in Settings, Phone on the desktop.";

/** The row for this phone's availability, what the desktop said (null until it did), and whether this phone holds a subscription. */
export function pushRow(availability: PushAvailability, state: PushState | null, held: boolean): PushRow {
	if (!availability.ok) return { kind: "unavailable", reason: availability.reason };
	if (state !== null && !state.enabled) return { kind: "desktop-off", reason: DESKTOP_OFF_REASON };
	return { kind: "switch", on: held && state !== null && state.subscribed, ready: state !== null };
}

/** What the switch row draws: the note under its title, whether the switch is on, and whether it cannot be tapped. */
export function pushRowView(row: PushRow, busy: boolean): { note: string | null; checked: boolean; disabled: boolean } {
	if (row.kind !== "switch") return { note: row.reason, checked: false, disabled: true };
	return { note: null, checked: row.on, disabled: !row.ready || busy };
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

/** What the Workspace screen draws and does for "Notify this phone". */
export interface PushView {
	row: PushRow;
	/** Turning it on or off is running. */
	busy: boolean;
	/** Why the last turn on or off failed, or null. */
	error: string | null;
	onToggle: () => void;
}
