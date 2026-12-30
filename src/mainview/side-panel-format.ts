import { MAX_CHOPS_WIDTH, MIN_CHOPS_WIDTH, type SidePanelView } from "../shared/layout";
import type { SidePanelSide, SidebarSide } from "../shared/preferences";
import { type Chord, type ChordKeys, type KeyedShortcutId, describeChord, matchesChord, shortcutChord } from "../shared/shortcuts";
import { menuIndexAfterKey } from "./agent-format";
import { unexpectedCount } from "./containers-format";
import { describeNoteCount } from "./review-format";
import { type AppState, canToggleSidePanel, selectedWorktree } from "./store/state";

/**
 * Words, numbers, and layout rules of the side panel's frame (issue 757):
 * the rail of buttons at the window's edge, one for each view, the side the
 * panel is on, and whether it fits beside the workspace or lies on top.
 * Pure, so they can be tested without a window.
 */

/** The rail's width, at the window's edge on the panel's side. */
export const RAIL_WIDTH = 44;
/** The narrowest the workspace gets beside the panel. Narrower, the panel lies on top. */
export const MIN_WORKSPACE_WIDTH = 360;

/** How a screen reader names the rail. */
export const RAIL_LABEL = "Side panel";
/** The line at the top of a panel that lies on top of the window. */
export const OVERLAY_NOTE = "The window is narrow, so the panel lies on top. Esc hides it.";
/** The rail menu's entry that opens Settings at Layout. */
export const SIDE_PANEL_SETTINGS_LABEL = "Side panel settings…";
export const HIDE_SIDE_PANEL_LABEL = "Hide side panel";
/** The setting's label in Settings, Layout, and what its search finds. */
export const SIDE_PANEL_SIDE_LABEL = "Side panel side";

/** The words of each view: its rail button's name and its panel's title. */
export const SIDE_PANEL_VIEW_LABELS: Readonly<Record<SidePanelView, string>> = { chops: "Chops", files: "Files", search: "Search", changes: "Changes", bots: "Bots", workflows: "Workflows", containers: "Containers" };

/** The shortcut that shows or hides each view. */
export const SIDE_PANEL_SHORTCUTS: Readonly<Record<SidePanelView, KeyedShortcutId>> = {
	files: "files-panel",
	search: "search-files",
	changes: "changes-panel",
	chops: "chops-panel",
	bots: "bots-panel",
	workflows: "workflows-panel",
	containers: "containers-panel",
};

/** The `id` of a view's rail button, where the keyboard goes back when nothing else can take it. */
export const railButtonId = (view: SidePanelView) => `side-panel-rail-${view}`;

/** The rail menu's entry that moves the panel to the other side; the palette's entry has the same words. */
export function moveSidePanelLabel(side: SidePanelSide): string {
	return `Move side panel to the ${side === "right" ? "left" : "right"}`;
}

/** The other side. */
export function otherSide(side: SidePanelSide): SidePanelSide {
	return side === "right" ? "left" : "right";
}

/** The number on a rail button's corner: none at 0, and 99+ above 99. */
export function railBadge(count: number): string {
	return count <= 0 ? "" : count > 99 ? "99+" : String(count);
}

/**
 * The count on a view's rail button: the selected worktree's review notes
 * for Changes, and for Bots the bot items of its repository that need the
 * person. For Containers the running containers in no worktree that are not marked Expected, as
 * last read, whichever worktree is selected. None for the others, or with no
 * worktree selected.
 */
export function railCount(state: AppState, view: SidePanelView): number {
	if (view === "containers") return unexpectedCount(state.strayContainers, state.layout.expectedContainers);
	const selected = selectedWorktree(state);
	if (selected === null) return 0;
	if (view === "changes") return state.reviews[selected.worktree.id]?.length ?? 0;
	if (view === "bots") return state.bots[selected.repository.path]?.needsYou.length ?? 0;
	return 0;
}

/** The count in words, as the tooltip and a screen reader say it, or "" for none. */
export function describeRailCount(view: SidePanelView, count: number): string {
	if (count <= 0) return "";
	if (view === "changes") return describeNoteCount(count);
	if (view === "containers") return `${count} running without a worktree`;
	return count === 1 ? "1 needs you" : `${count} need you`;
}

/** A rail button's accessible name: the view, and its full count, such as "Changes, 128 review notes". */
export function railButtonName(view: SidePanelView, count: number): string {
	const words = describeRailCount(view, count);
	return words === "" ? SIDE_PANEL_VIEW_LABELS[view] : `${SIDE_PANEL_VIEW_LABELS[view]}, ${words}`;
}

/** What a press on a view's rail button, or its shortcut, does now: "Show files" or "Hide files". The chops also say what a chop is. */
export function sidePanelAction(view: SidePanelView, shown: boolean): string {
	const words = `${shown ? "Hide" : "Show"} ${SIDE_PANEL_VIEW_LABELS[view].toLowerCase()}`;
	return view === "chops" && !shown ? `${words}: saved commands and agent prompts` : words;
}

/** The view's key as set in Settings, Shortcuts, for this platform, such as "Ctrl+Shift+E". */
export function sidePanelShortcut(state: AppState, view: SidePanelView, mac: boolean): string {
	return describeChord(shortcutChord(state.preferences.shortcuts, SIDE_PANEL_SHORTCUTS[view]), mac);
}

/** A rail button's description: what a press does, and the key as set, such as "Show files (Ctrl+Shift+E)". */
export function sidePanelButtonHint(view: SidePanelView, shown: boolean, mac: boolean, chord: Chord): string {
	const words = `${shown ? "Hide" : "Show"} ${SIDE_PANEL_VIEW_LABELS[view].toLowerCase()}`;
	// Search's key opens and focuses it, and never hides it.
	return view === "search" && shown ? words : `${words} (${describeChord(chord, mac)})`;
}

/** The key as `aria-keyshortcuts` names it, such as "Control+Shift+E" or "Meta+Shift+E". */
export function ariaKeys(chord: Chord, mac: boolean): string {
	return chord.split("+").map(part => part === "Ctrl" ? (mac ? "Meta" : "Control") : part).join("+");
}

/** Whether the app takes this key, also from a terminal's program, to show, switch, or hide the side panel at this view: the key as set. */
export function takesSidePanelKey(event: ChordKeys, state: AppState, mac: boolean, view: SidePanelView): boolean {
	return matchesChord(event, shortcutChord(state.preferences.shortcuts, SIDE_PANEL_SHORTCUTS[view]), mac) && canToggleSidePanel(state, view);
}

/** The parts of the window's body beside the rail, by name. */
export type BodyPart = "panel" | "panel-resizer" | "sidebar" | "sidebar-resizer" | "workspace";

/**
 * The parts of the window's body beside the rail, in the order they are
 * seen, left to right, so the keyboard reaches them in that order too. The
 * rail is always at the window's edge on the panel's side, and the panel
 * comes next to it. The sidebar keeps its own side: on the other side, it
 * is at the other edge; on the same side, it comes after the panel, toward
 * the workspace. Each resize edge is on its own part's inner side.
 */
export function bodyArrangement(sidebarSide: SidebarSide, panelSide: SidePanelSide): BodyPart[] {
	const fromLeft: BodyPart[] = panelSide === sidebarSide
		? ["panel", "panel-resizer", "sidebar", "sidebar-resizer", "workspace"]
		: ["panel", "panel-resizer", "workspace", "sidebar-resizer", "sidebar"];
	return panelSide === "left" ? fromLeft : [...fromLeft].reverse();
}

/** Where the panel goes and how wide it is drawn. */
export interface PanelGeometry {
	/** True when it cannot fit beside a workspace of `MIN_WORKSPACE_WIDTH`, so it lies on top, next to the rail. */
	overlay: boolean;
	/** Its width in pixels. */
	width: number;
}

/**
 * How the panel is drawn in a window `windowWidth` pixels wide, with the
 * sidebar drawn `sidebarWidth` wide beside the workspace (0 when the sidebar
 * is stacked above it, in a very narrow window): beside the workspace, at
 * its saved width, but never more than a third of the window or than leaves
 * the workspace its 360 pixels; or, when even 240 pixels do not fit, on top,
 * at its saved width, leaving a little of the window uncovered.
 */
export function panelGeometry(windowWidth: number, sidebarWidth: number, savedWidth: number, sidebarStacked = false): PanelGeometry {
	const wanted = Math.max(MIN_CHOPS_WIDTH, Math.min(savedWidth, MAX_CHOPS_WIDTH));
	// The sidebar's edge and the panel's are a pixel each.
	const room = windowWidth - RAIL_WIDTH - (sidebarStacked ? 0 : sidebarWidth + 1) - 1 - MIN_WORKSPACE_WIDTH;
	const third = Math.floor(windowWidth / 3);
	if (!sidebarStacked && room >= MIN_CHOPS_WIDTH) return { overlay: false, width: Math.max(MIN_CHOPS_WIDTH, Math.min(wanted, third, room)) };
	return { overlay: true, width: Math.max(0, Math.min(wanted, windowWidth - RAIL_WIDTH - 56)) };
}

/** What a key on a rail button does: open the rail's menu, hide the panel lying on top, move to another button, or nothing. */
export type RailKey = { kind: "menu" } | { kind: "hide" } | { kind: "move"; to: SidePanelView } | null;

/**
 * The rail's keys, as a vertical toolbar: Up and Down step and wrap, Home
 * and End jump, Shift+F10 or the menu key open its menu, and Escape hides
 * the panel while it lies on top, as it does from inside the panel.
 */
export function railKey(key: string, shift: boolean, views: readonly SidePanelView[], view: SidePanelView, overlayShown: boolean): RailKey {
	if (key === "ContextMenu" || (shift && key === "F10")) return { kind: "menu" };
	if (key === "Escape") return overlayShown ? { kind: "hide" } : null;
	const at = views.indexOf(view);
	const steps: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: views.length - 1 };
	const next = steps[key];
	return next === undefined ? null : { kind: "move", to: views[(next + views.length) % views.length]! };
}

/** The rail's one Tab stop: the button of the view that shows, else the one last moved to, else the first. */
export function railTabStop(views: readonly SidePanelView[], shown: SidePanelView | null, last: SidePanelView | null): SidePanelView | undefined {
	if (shown !== null && views.includes(shown)) return shown;
	return last !== null && views.includes(last) ? last : views[0];
}

/** Where a view's menu sits in the window, as inline style. */
export type PanelMenuPlace =
	| { position: "fixed"; top: number; right: number; left: "auto" }
	| { position: "fixed"; bottom: number; top: "auto"; right: number; left: "auto" };

/**
 * Where a view's ⋯ menu goes (issue 757): right-aligned to its button and
 * under it, or over it when it would not fit below but does above, so a
 * scrolling list never cuts it. Where the engine makes the panel, a size
 * container, hold fixed boxes as the window would, the place is measured
 * from `frame`, the panel's box, else from the window; it fits against the
 * window.
 */
export function panelMenuPlace(
	box: { top: number; bottom: number; right: number }, height: number, window: { width: number; height: number },
	frame: { top: number; bottom: number; right: number } = { top: 0, bottom: window.height, right: window.width },
): PanelMenuPlace {
	const right = Math.max(frame.right - box.right, 4 - (window.width - frame.right));
	if (box.bottom + 4 + height <= window.height - 4 || box.top - 4 - height < 4) return { position: "fixed", top: box.bottom + 4 - frame.top, right, left: "auto" };
	return { position: "fixed", bottom: frame.bottom - box.top + 4, top: "auto", right, left: "auto" };
}

/** What a key does in one of the side panel's menus: close it, giving the keyboard back to its button or not; move to an item; or nothing. */
export type MenuKey = { kind: "close"; focusBack: boolean } | { kind: "move"; to: number } | null;

/**
 * A key in one of the side panel's menus. Escape closes it and gives the
 * keyboard back to its button. Tab closes it too, and gives the keyboard
 * back only when `tabReturns`, as the rail's menu does; a view's menu lets
 * Tab go on. Up, Down, Home, and End move through its `count` items from
 * `at` (-1 when none has the keyboard), going round at the ends.
 */
export function menuKey(key: string, at: number, count: number, tabReturns: boolean): MenuKey {
	if (key === "Escape" || key === "Tab") return { kind: "close", focusBack: key === "Escape" || tabReturns };
	const to = menuIndexAfterKey(count, Math.max(at, 0), key);
	return to === null ? null : { kind: "move", to };
}

/** What a key does in the filtered files: open the file it is on, move to a row, or nothing. */
export type FilteredListKey = { kind: "open" } | { kind: "move"; to: number } | null;

/** A key in the filtered files: Enter opens the file at `at`, never a folder; Up, Down, Home, and End move through the `count` rows. */
export function filteredListKey(key: string, at: number, count: number, onFolder: boolean): FilteredListKey {
	if (key === "Enter") return at >= 0 && !onFolder ? { kind: "open" } : null;
	const to = menuIndexAfterKey(count, Math.max(at, 0), key);
	return to === null ? null : { kind: "move", to };
}

/** What Escape does in the panel, unless something in it used the key: go back from a form inside it, or hide a panel that lies on top. */
export function panelEscape({ key, defaultPrevented }: { key: string; defaultPrevented: boolean }, overlay: boolean, inside: boolean): "back" | "hide" | null {
	if (key !== "Escape" || defaultPrevented) return null;
	if (inside) return "back";
	return overlay ? "hide" : null;
}

/** The key a rail button's tooltip shows: none for Search while it shows, as its key then only focuses it. */
export const sidePanelTooltipKey = (view: SidePanelView, shown: boolean, key: string): string | null => (view === "search" && shown ? null : key);
