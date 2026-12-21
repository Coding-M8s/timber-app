import type { CSSProperties } from "react";
import type { Layout } from "../shared/layout";
import { CHOP_SHORTCUT_IDS, type ChordKeys, type ShortcutId, shortcutOf } from "../shared/shortcuts";
import type { ZoomStep } from "../shared/zoom";
import { type AppState, chopsEnabled } from "./store/state";
import { zoomKey } from "./zoom-keys";

/**
 * The decisions of the window's body in App.tsx, kept apart from its markup
 * so they are tested without a window.
 */

/** The sidebar's width as saved, as the style variable the stylesheet reads, which a narrow window can still overrule. */
export function bodyWidths(layout: Pick<Layout, "sidebarWidth">): CSSProperties {
	return { "--sidebar-width": `${layout.sidebarWidth}px` } as CSSProperties;
}

/** The side panel's width as drawn (`panelGeometry`), as the style variable the stylesheet reads. */
export function panelWidthStyle(width: number): CSSProperties {
	return { "--chops-width": `${width}px` } as CSSProperties;
}

/** Whether a shortcut takes its key now. A chop shortcut takes none while chops are off, nor find in a terminal while it is off, so the key zooms. */
function takesKeys(id: ShortcutId, state: AppState): boolean {
	if (id === "terminal-find") return state.preferences.terminalFind;
	return chopsEnabled(state) || !CHOP_SHORTCUT_IDS.includes(id);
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
	if (shortcut !== null && takesKeys(shortcut, now)) return null;
	if (inShortcutField()) return null;
	return step;
}
