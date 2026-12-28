// Layout of each worktree in memory, and what keys, clicks and drops do to it.
import { useSyncExternalStore } from "react";
import { isMac } from "../platform";
import { activate, afterClose as afterCloseIn, dropChanges, dropOnPane as dropOnPaneIn, dropResult, equalizeAll, findLeaf, groupOf, leaves, mergeFocused, moveTab, neighbour, orderTabs, orderTree, othersToClose, paneToClose, reconcile, removeTab, renamedTabs, resizeLeaf, single as singleLayout, swapLeaves, tabAt, type Axis, type Direction, type Drop, type Ids, type Layout } from "./layout";
import type { RestoredLayout } from "./layout-saves";

const layouts = new Map<string, Layout>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener));
/** Hears every change of any worktree's layout, pins, or expanded pane. Answers how to stop. */
export const subscribeLayouts = subscribe;
let counter = 0;
export const ids = { next: () => `p${++counter}` };

export const getLayout = (worktree: string): Layout | undefined => layouts.get(worktree);
export function setLayout(worktree: string, layout: Layout): void {
	if (layouts.get(worktree) === layout) return;
	// An expanded pane collapses when the focus leaves it or the panes change.
	const open = expanded.get(worktree);
	if (open && (layout.focus !== open.leaf || !findLeaf(layout.tree, open.leaf) || leaves(layout.tree).length !== open.count)) expanded.delete(worktree);
	layouts.set(worktree, layout);
	listeners.forEach(listener => listener());
}
const noLayout = (): Layout | undefined => undefined;

// The expanded pane and the pinned tabs of each worktree. Saved with the sessions, with the layouts (see ../store/pane-saves.ts).
const expanded = new Map<string, { leaf: string; count: number }>();
const pins = new Map<string, readonly string[]>();
const noExpanded = (): string | undefined => undefined;
/** The group that fills the layout area, if one does. */
export const useExpandedPane = (worktree: string): string | undefined =>
	useSyncExternalStore(subscribe, () => expanded.get(worktree)?.leaf, noExpanded);
const notify = () => listeners.forEach(listener => listener());
const noPins: readonly string[] = [];
export const pinnedOf = (worktree: string | null): readonly string[] => (worktree === null ? noPins : pins.get(worktree) ?? noPins);
/** Tabs as the strip of the shown worktree shows them: pinned first. */
export const stripOrder = (tabs: readonly string[]): string[] => orderTabs(tabs, pinnedOf(host.worktree));
/** The layout of a worktree: its tab groups as a tree. */
export const useTabLayout = (worktree: string): Layout | undefined =>
	useSyncExternalStore(subscribe, () => layouts.get(worktree), noLayout);

/** The worktrees that have a layout. */
export const layoutWorktrees = (): string[] => [...layouts.keys()];

/** A worktree's layout, pins, and whether its focused pane is expanded, for the saves of its sessions. */
export function layoutSaveOf(worktree: string): { layout: Layout; pinned: readonly string[]; expanded: boolean } | undefined {
	const layout = layouts.get(worktree);
	return layout && { layout, pinned: pinnedOf(worktree), expanded: expanded.has(worktree) };
}

/**
 * A worktree's saved layout after a restart (issue 840), made to follow the
 * chips it has now (`chipIds`) and the one shown: a tab with no chip leaves
 * its pane, and a chip with no tab joins the focused pane. A worktree whose
 * panes were already split in this run keeps them.
 */
export function restoreLayout(worktree: string, restored: RestoredLayout, chipIds: readonly string[], shownId: string | null): void {
	const known = layouts.get(worktree);
	if (known && leaves(known.tree).length >= 2) return;
	// The shown chip's pane takes the focus first, so a chip the layout does not know joins that pane.
	const shown = shownId !== null && groupOf(restored.layout.tree, shownId) ? activate(restored.layout, shownId) : restored.layout;
	const followed = reconcile(shown, chipIds, shownId ?? "", null, ids);
	const pinned = restored.pinned.filter(tab => groupOf(followed.tree, tab));
	if (pinned.length > 0) pins.set(worktree, pinned);
	else pins.delete(worktree);
	const layout = { ...followed, tree: orderTree(followed.tree, pinned) };
	setLayout(worktree, layout);
	const count = leaves(layout.tree).length;
	if (restored.expanded && count >= 2) {
		expanded.set(worktree, { leaf: layout.focus, count });
		notify();
	}
}

/** Tabs that woke or slept under new ids (`renames`, old to new) keep their places, panes, and pins. */
export function renameTabs(worktree: string, renames: ReadonlyMap<string, string>): void {
	if (renames.size === 0) return;
	const rename = (tab: string) => renames.get(tab) ?? tab;
	const pinned = pins.get(worktree);
	const pinsChanged = pinned?.some(tab => renames.has(tab)) === true;
	if (pinsChanged) pins.set(worktree, pinned!.map(rename));
	let layout = layouts.get(worktree);
	// A tab already under a new id is a stale one, such as a sleeping chip closed while its worktree was not shown, whose id a chip took again: it goes, so no tab is there twice.
	for (const [from, to] of renames) if (layout && groupOf(layout.tree, from) && groupOf(layout.tree, to)) layout = removeTab(layout, to);
	const tree = layout ? renamedTabs(layout.tree, rename) : undefined;
	if (layout && tree && (tree !== layout.tree || layout !== layouts.get(worktree))) setLayout(worktree, { ...layout, tree });
	else if (pinsChanged) notify();
}

/** A worktree that is gone takes its layout, pins, and expanded pane along, so one made again at its folder starts in one pane. */
export function forgetLayout(worktree: string): void {
	const had = [layouts.delete(worktree), pins.delete(worktree), expanded.delete(worktree)].some(Boolean);
	if (had) notify();
}

/** The worktree `from` is now `to` (issue 530): its layout, pins, and expanded pane go along. */
export function moveLayout(from: string, to: string): void {
	if (from === to) return;
	for (const map of [layouts, pins, expanded] as Map<string, unknown>[]) {
		if (!map.has(from)) continue;
		map.set(to, map.get(from));
		map.delete(from);
	}
	notify();
}

/** What the mounted tiling view lends to drops and keys. */
export const host: {
	worktree: string | null;
	sessions: string[];
	show: ((session: string) => void) | null;
	focusTerminal: ((session: string) => void) | null;
	/** Starts a plain terminal in the worktree, as "+" does. */
	start: (() => void) | null;
	/** A preview file or diff tab moved to another pane becomes a normal tab (issue 746). */
	keep: ((tab: string) => void) | null;
} = { worktree: null, sessions: [], show: null, focusTerminal: null, start: null, keep: null };

/** A tab that `next` puts in another pane than `layout` had it in is kept, as dragging a preview tab away keeps it. */
function keepMoved(layout: Layout, next: Layout, tab: string): void {
	if (groupOf(layout.tree, tab)?.id !== groupOf(next.tree, tab)?.id) host.keep?.(tab);
}

/** A new group asked for by a key: the next session that appears goes into it. It lapses if none does. */
let asked: { axis: Axis; from: string; at: number } | null = null;
const ASK_MILLISECONDS = 15000;
/** The asked split, taken once. */
export function takeAsk(): { axis: Axis; from: string } | null {
	const ask = asked;
	asked = null;
	return ask && Date.now() - ask.at < ASK_MILLISECONDS ? { axis: ask.axis, from: ask.from } : null;
}

/** The layout a worktree should have given its sessions and the one shown: a first one, or the known one made to follow them. */
export function layoutFollowing(known: Layout | undefined, chipIds: string[], shownId: string): Layout {
	if (!known) return singleLayout(ids.next(), chipIds, chipIds.includes(shownId) ? shownId : chipIds[0] ?? "");
	const fresh = chipIds.some(id => !groupOf(known.tree, id));
	return reconcile(known, chipIds, shownId, fresh ? takeAsk() : null, ids);
}

/** Stores a layout and makes the active tab of its focused group the shown session. Layout first, so a render in between does not undo it. */
function commit(layout: Layout, focusKeyboard: boolean): void {
	if (host.worktree === null) return;
	setLayout(host.worktree, layout);
	const session = findLeaf(layout.tree, layout.focus)?.active;
	if (!session) return;
	host.show?.(session);
	if (focusKeyboard) host.focusTerminal?.(session);
}

const current = (): Layout | undefined => (host.worktree === null ? undefined : layouts.get(host.worktree));

/** The expanded pane goes back to its place. */
function collapse(): void {
	if (host.worktree !== null && expanded.delete(host.worktree)) notify();
}

/** Expands the focused pane, or collapses it. Needs two or more panes to expand. */
export function toggleExpand(): void {
	const layout = current();
	if (!layout || host.worktree === null) return;
	if (expanded.has(host.worktree)) return collapse();
	const count = leaves(layout.tree).length;
	if (count < 2) return;
	expanded.set(host.worktree, { leaf: layout.focus, count });
	notify();
}
export const isExpanded = (): boolean => host.worktree !== null && expanded.has(host.worktree);
export const paneCount = (): number => { const layout = current(); return layout ? leaves(layout.tree).length : 0; };

/** A new terminal in a new pane beside the focused one: when it appears it goes into the new group. */
export function newPane(axis: Axis): void {
	const layout = current();
	if (!layout) return;
	collapse();
	asked = { axis, from: layout.focus, at: Date.now() };
	host.start?.();
}

/** Every split equal. */
export function equalizePanes(): void {
	const layout = current();
	if (!layout) return;
	collapse();
	const tree = equalizeAll(layout.tree);
	if (tree !== layout.tree) setLayoutFor({ ...layout, tree });
}

// ---- the tab menu
const probe: Ids = { next: (() => { let n = 0; return () => `probe${++n}`; })() };
/** The current layout and the group holding a tab, or null when there is none of either. */
function groupOfTab(session: string) {
	const layout = current();
	const group = layout && groupOf(layout.tree, session);
	return layout && group ? { layout, group } : null;
}
/** Whether "Split right" or "Split down" of a tab would change the layout. */
export function canSplitTab(session: string, zone: "right" | "bottom"): boolean {
	const found = groupOfTab(session);
	return !!found && dropOnPaneIn(found.layout, session, found.group.id, zone, probe) !== found.layout;
}
/** Moves a tab into a new group beside its own: the same as dragging it to that edge. */
export function splitTab(session: string, zone: "right" | "bottom"): void {
	const found = groupOfTab(session);
	if (!found) return;
	collapse();
	const next = dropOnPaneIn(found.layout, session, found.group.id, zone, ids);
	if (next === found.layout) return;
	keepMoved(found.layout, next, session);
	commit(next, true);
}
export const isPinned = (session: string): boolean => pinnedOf(host.worktree).includes(session);
export function togglePin(session: string): void {
	const layout = current();
	if (!layout || host.worktree === null) return;
	const now = pinnedOf(host.worktree);
	const next = now.includes(session) ? now.filter(t => t !== session) : [...now, session];
	// A pinned preview tab is kept, so a single click never replaces it.
	if (!now.includes(session)) host.keep?.(session);
	pins.set(host.worktree, next);
	// A new layout object so the strips draw again.
	setLayout(host.worktree, { ...layout, tree: orderTree(layout.tree, next) });
}
/** The tabs "Close others" would close, and those "Close pane" would. */
export const othersOf = (session: string): string[] => { const l = current(); return l ? othersToClose(l, session, pinnedOf(host.worktree)) : []; };
export const paneOf = (session: string): string[] => { const l = current(); return l ? paneToClose(l, session) : []; };

export function focusLeaf(leaf: string, focusKeyboard = true): void {
	const layout = current();
	if (!layout || !findLeaf(layout.tree, leaf) || (layout.focus === leaf && !focusKeyboard)) return;
	commit({ ...layout, focus: leaf }, focusKeyboard);
}

/** A tab pressed (on pointer up, not after a drag): it shows in its group, the group takes the focus, the keyboard goes to its terminal. */
export function tabClick(session: string): void {
	const layout = current();
	if (!layout || !leaves(layout.tree).some(l => l.tabs.includes(session))) return void host.show?.(session);
	commit(activate(layout, session), true);
}

/** The tab to show after the shown tab closes, by use, with several groups. Null: the chip row's own choice stands. */
export function tabAfterClose(session: string): string | null {
	const layout = current();
	return layout ? afterCloseIn(layout, session) : null;
}

/** A drop on a tab strip, or on a pane body. Dropping anywhere else does nothing. */
export function applyDrop(session: string, target: Drop | null): void {
	const layout = current();
	if (!layout || !target) return;
	const next = dropResult(layout, session, target, ids);
	if (next === layout) return;
	collapse();
	keepMoved(layout, next, session);
	commit(next, true);
}

/** Whether dropping a tab there would change the layout of the shown worktree: a drag marks only such places. */
export function dropWouldChange(session: string, target: Drop): boolean {
	const layout = current();
	return !!layout && dropChanges(layout, session, target);
}

export interface KeyLike {
	key: string;
	code?: string;
	ctrlKey: boolean;
	altKey: boolean;
	shiftKey: boolean;
	metaKey: boolean;
}

const ARROWS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };
const STEP = 0.05;

type KeyRun = (layout: Layout) => void;

/** The key with Ctrl and Shift held: new pane, the tab before or after, merge, expand, move the tab. */
function ctrlShiftKey(event: KeyLike, key: string, lower: string, mac: boolean): KeyRun | null {
	if (lower === "d" && !mac) return () => newPane("row");
	if (event.code === "BracketLeft" || event.code === "BracketRight") {
		const delta = event.code === "BracketLeft" ? -1 : 1;
		return layout => {
			const group = findLeaf(layout.tree, layout.focus);
			if (!group || group.tabs.length < 2) return;
			const order = orderTabs(group.tabs, pinnedOf(host.worktree));
			const at = order.indexOf(group.active);
			commit(activate(layout, order[(at + delta + order.length) % order.length]!), true);
		};
	}
	if (lower === "w") {
		return layout => {
			const next = mergeFocused(layout);
			if (next !== layout) commit(next, true);
		};
	}
	if (key === "Enter") return () => toggleExpand();
	if (key === "PageUp" || key === "PageDown") {
		const delta = key === "PageUp" ? -1 : 1;
		return layout => {
			const group = findLeaf(layout.tree, layout.focus);
			const next = group ? moveTab(layout, group.active, delta, pinnedOf(host.worktree)) : layout;
			if (next !== layout) setLayoutFor(next);
		};
	}
	return null;
}

/** The key with Alt and Shift held: new pane, equalize, focus a neighbour, resize. */
function altShiftKey(event: KeyLike, key: string, lower: string, mac: boolean): KeyRun | null {
	// Option types characters on macOS, so a new pane below is Cmd+Shift+D there.
	if (lower === "d" && !mac) return () => newPane("column");
	if (event.code === "Digit0" || event.code === "Numpad0" || key === "0" || key === ")") return () => equalizePanes();
	const direction = ARROWS[key];
	if (direction) {
		return layout => {
			const to = neighbour(layout.tree, layout.focus, direction);
			if (to) focusLeaf(to);
		};
	}
	const plus = event.code === "Equal" || event.code === "NumpadAdd" || key === "+" || key === "=";
	const minus = event.code === "Minus" || event.code === "NumpadSubtract" || key === "-" || key === "_";
	if (!plus && !minus) return null;
	return layout => {
		collapse();
		const tree = resizeLeaf(layout.tree, layout.focus, plus ? STEP : -STEP);
		if (tree !== layout.tree) setLayoutFor({ ...layout, tree });
	};
}

/** A digit key, by its physical key (a digit key may type a symbol with a modifier held), as 1 to 9. */
function digitOf(event: KeyLike, key: string): number | null {
	return /^Digit[1-9]$/.test(event.code ?? "") ? Number(event.code!.slice(5)) : /^[1-9]$/.test(key) ? Number(key) : null;
}

/** A digit with Alt (Ctrl on macOS, where Option types characters): the tab at that place of the focused group, 9 the last. */
function tabDigitKey(event: KeyLike, key: string): KeyRun | null {
	const digit = digitOf(event, key);
	if (digit === null) return null;
	return layout => {
		const group = findLeaf(layout.tree, layout.focus);
		const tab = group ? tabAt(group, digit, pinnedOf(host.worktree)) : null;
		if (tab) commit(activate(layout, tab), true);
	};
}

/** Ctrl+Tab: the tab used before the active one. */
const recentTabKey: KeyRun = layout => {
	const group = findLeaf(layout.tree, layout.focus);
	const before = group?.recent.filter(t => t !== group.active && group.tabs.includes(t)).at(-1);
	if (before) commit(activate(layout, before), true);
};

/** Ctrl, Alt and Shift with an arrow: swap the focused group with its neighbour. */
function swapKey(key: string): KeyRun | null {
	const direction = ARROWS[key];
	if (!direction) return null;
	return layout => {
		const to = neighbour(layout.tree, layout.focus, direction);
		if (to) commit({ tree: swapLeaves(layout.tree, layout.focus, to), focus: to }, true);
	};
}

/** Cmd on macOS: Cmd+D opens a pane to the right and Cmd+Shift+D below, as in terminals there. Cmd is never a tiling key elsewhere. */
function cmdKey(event: KeyLike, mac: boolean): KeyRun | null {
	if (!mac || event.ctrlKey || event.altKey || event.key.toLowerCase() !== "d") return null;
	return () => newPane(event.shiftKey ? "column" : "row");
}

/** Ctrl alone: Ctrl+Tab, and on macOS (where Option types characters) Ctrl and a digit. */
function ctrlOnlyKey(event: KeyLike, mac: boolean): KeyRun | null {
	if (event.key === "Tab") return recentTabKey;
	return mac ? tabDigitKey(event, event.key) : null;
}

/** What a key does, from which of Ctrl, Alt, Shift and Cmd are held. Keys follow our research's defaults where the shell or the app does not already use them. */
function keyRun(event: KeyLike, mac: boolean): KeyRun | null {
	const key = event.key;
	const lower = key.toLowerCase();
	if (event.metaKey) return cmdKey(event, mac);
	const held = `${event.ctrlKey ? "C" : ""}${event.altKey ? "A" : ""}${event.shiftKey ? "S" : ""}`;
	switch (held) {
		case "CS": return ctrlShiftKey(event, key, lower, mac);
		case "AS": return altShiftKey(event, key, lower, mac);
		case "CAS": return swapKey(key);
		case "C": return ctrlOnlyKey(event, mac);
		case "A": return mac ? null : tabDigitKey(event, key);
		default: return null;
	}
}

/**
 * Runs a tiling key. True when the key is one, so the caller keeps it from the program.
 * Alt+Shift+Arrow (Option on macOS) focuses the pane that way only when there is one.
 * With no pane in that direction the key is left alone, so on macOS the terminal can select by word (issue 1379).
 */
export function handleKey(event: KeyLike, mac = isMac()): boolean {
	const run = keyRun(event, mac);
	if (run === null) return false;
	const layout = current();
	const direction = event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey ? ARROWS[event.key] : undefined;
	if (direction && (!layout || !neighbour(layout.tree, layout.focus, direction))) return false;
	if (layout) run(layout);
	return true;
}

function setLayoutFor(layout: Layout): void {
	if (host.worktree !== null) setLayout(host.worktree, layout);
}
