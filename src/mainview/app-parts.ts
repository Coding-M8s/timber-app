import type { CSSProperties } from "react";
import type { Layout } from "../shared/layout";
import { CHOP_SHORTCUT_IDS, type ChordKeys, shortcutOf } from "../shared/shortcuts";
import type { ZoomStep } from "../shared/zoom";
import { type AppState, chopsEnabled } from "./store/state";
import { zoomKey } from "./zoom-keys";

/**
 * The decisions of the window's body in App.tsx, kept apart from its markup
 * so they are tested without a window.
 */

/** The sidebar's width, and the side panel's while it shows, as the style variables the stylesheet reads. */
export function bodyWidths(layout: Pick<Layout, "sidebarWidth" | "chopsWidth">, shown: boolean): CSSProperties {
	return { "--sidebar-width": `${layout.sidebarWidth}px`, ...(shown ? { "--chops-width": `${layout.chopsWidth}px` } : {}) } as CSSProperties;
}

/** The body's parts in the order they are seen: the sidebar's first, or last and reversed when it is on the right. */
export function bodyOrder<T>(right: boolean, sidebar: T[], main: T[]): T[] {
	return right ? [...main, ...sidebar.reverse()] : [...sidebar, ...main];
}

/**
 * The zoom step a key in the window takes, or null when it is not zoom's: not
 * a zoom key, a shortcut's chord as set, or typed in a field of Settings,
 * Shortcuts. The state is read only for a zoom key, and the field only when
 * no shortcut has the key.
 */
export function zoomStepOf(event: ChordKeys, state: () => AppState, mac: boolean, inShortcutField: () => boolean): ZoomStep | null {
	const step = zoomKey(event, mac);
	if (step === null) return null;
	const now = state();
	const shortcut = shortcutOf(event, now.preferences.shortcuts, mac);
	// A chop shortcut takes no key while chops are off, so the key zooms.
	if (shortcut !== null && (chopsEnabled(now) || !CHOP_SHORTCUT_IDS.includes(shortcut))) return null;
	if (inShortcutField()) return null;
	return step;
}
