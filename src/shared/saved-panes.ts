/**
 * The pane layout of a worktree's Workspace, kept with its saved sessions
 * (issue 840): which tabs sit in which pane, in what order, how the panes
 * are split and sized, which tabs are pinned, and whether the focused pane
 * was expanded. Pure.
 *
 * In `sessions.json` each tab is the index of a session in the same
 * worktree's `sessions` (see ./saved-sessions.ts). The window reports the
 * layout to the main process with each tab as a `PaneRef`: a running
 * session by its id, or a sleeping chip by its saved index. The main
 * process turns those into indexes when it writes the file.
 *
 * A kept file or diff tab (issue 909) is a tab of the layout too, by what
 * it shows: a file by its path, a diff by its changed file (`DocRef`), so
 * it comes back in its pane and place. A preview tab is not kept, nor any
 * text being edited. When a file or diff tab showed, covering the chip
 * that shows, the layout says which (`shownDoc`).
 *
 * Pane ids, which focus a pane, are not kept, nor the order tabs were used
 * in: the pane of the tab that shows takes the focus, as it does when a
 * chip is shown.
 */

import type { ChangeArea, FileChangeTarget } from "./file-changes";

export type PaneAxis = "row" | "column";

/** A pane with its tabs, or a split of panes side by side (`row`) or stacked (`column`). */
export type PaneNode<Tab> =
	| { tabs: Tab[]; active: Tab }
	| { axis: PaneAxis; sizes: number[]; children: PaneNode<Tab>[] };

export interface SavedPanes<Tab> {
	tree: PaneNode<Tab>;
	/** The pinned tabs, which show first in their pane's strip. Left out when none is. */
	pinned?: Tab[];
	/** The focused pane filled the Workspace. Left out when it did not. */
	expanded?: true;
	/** The file or diff tab that showed, covering the chip that shows (issue 909). Left out when a chip showed. */
	shownDoc?: Tab;
}

/**
 * A kept file or diff tab (issue 909): a file by its path, relative to the
 * worktree with `/` between folders, or complete when it is `outside` it;
 * a diff by the changed file it shows.
 */
export type DocRef = { file: string; outside?: true } | { diff: FileChangeTarget };

/** A tab as the window reports it: a running session by its id, a sleeping chip by its index in its worktree's saved sessions, or a kept file or diff tab. */
export type PaneRef = { session: string } | { index: number } | DocRef;

/** A tab as the file has it: a session by its index in the worktree's saved sessions, or a kept file or diff tab. */
export type SavedTab = number | DocRef;

/** The most file and diff tabs of one worktree a layout is read with. */
export const DOC_TABS_PER_WORKTREE = 50;
/** The longest path of a kept file or diff tab. A longer one is not kept, so the file stays small. */
export const DOC_PATH_LIMIT = 1024;

/** The deepest split a layout is read with, and the most panes in one split. More is a hand-edited file, not a desk. */
const DEPTH_LIMIT = 8;
const CHILD_LIMIT = 16;
/** The most panes a layout is read with: one per session a worktree may save. */
const PANE_LIMIT = 50;
/** The most tabs one pane is read with: every session a worktree may save (`SAVED_SESSIONS_PER_WORKTREE`), and every file and diff tab. */
const TAB_LIMIT = 50 + DOC_TABS_PER_WORKTREE;
/** The longest session id a report is read with. */
const SESSION_ID_LIMIT = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The key that tells two file or diff tabs apart. */
function docKey(doc: DocRef): string {
	return "file" in doc ? `f${doc.outside === true ? "o" : "w"}${doc.file}` : `d${JSON.stringify([doc.diff.area, doc.diff.path, doc.diff.previousPath])}`;
}

/** Whether a tab is a kept file or diff tab. */
export function isDocRef(tab: PaneRef | SavedTab): tab is DocRef {
	return typeof tab === "object" && ("file" in tab || "diff" in tab);
}

/** The key that tells two refs apart. */
export function refKey(ref: PaneRef): string {
	if (isDocRef(ref)) return docKey(ref);
	return "session" in ref ? `s${ref.session}` : `i${ref.index}`;
}

/** The key that tells two tabs of the file apart. */
export function savedTabKey(tab: SavedTab): string {
	return typeof tab === "number" ? `i${tab}` : docKey(tab);
}

/** A path a kept tab may have: on one line, not too long, and not empty. Where it leads is checked again when the tab opens. */
function isDocPath(value: unknown): value is string {
	return typeof value === "string" && value !== "" && value.length <= DOC_PATH_LIMIT && !/[\0\r\n]/.test(value);
}

const CHANGE_AREAS: readonly ChangeArea[] = ["staged", "unstaged", "conflicted", "base", "untracked"];

/** A kept file or diff tab as a file or a request may carry it, or null when it is not one. */
export function readDocRef(value: unknown): DocRef | null {
	if (!isRecord(value)) return null;
	if ("file" in value) return isDocPath(value.file) ? { file: value.file, ...(value.outside === true ? { outside: true as const } : {}) } : null;
	if (!isRecord(value.diff)) return null;
	const { area, path, previousPath } = value.diff;
	if (!CHANGE_AREAS.includes(area as ChangeArea) || !isDocPath(path) || (previousPath !== null && !isDocPath(previousPath))) return null;
	return { diff: { area: area as ChangeArea, path, previousPath } };
}

/** A ref as a request may carry it, or null when it is not one. `indexLimit`: the most sessions a worktree may save. */
export function readRef(value: unknown, indexLimit: number): PaneRef | null {
	if (!isRecord(value)) return null;
	if ("file" in value || "diff" in value) return readDocRef(value);
	if (typeof value.session === "string") return value.session !== "" && value.session.length <= SESSION_ID_LIMIT ? { session: value.session } : null;
	const index = value.index;
	return Number.isInteger(index) && (index as number) >= 0 && (index as number) < indexLimit ? { index: index as number } : null;
}

/**
 * `readTab` that reads at most `DOC_TABS_PER_WORKTREE` file and diff
 * tabs, the first ones met: one more is left out, as a tab that cannot be
 * trusted is.
 */
export function withDocLimit<Tab extends PaneRef | SavedTab>(readTab: (raw: unknown) => Tab | null): (raw: unknown) => Tab | null {
	const docs = new Set<string>();
	return raw => {
		const tab = readTab(raw);
		if (tab === null || !isDocRef(tab)) return tab;
		const key = docKey(tab);
		if (!docs.has(key) && docs.size >= DOC_TABS_PER_WORKTREE) return null;
		docs.add(key);
		return tab;
	};
}

/** A node's shape as read, with its tabs not yet checked, or null when its shape cannot be trusted. Counts panes in `panes`. */
function readNode(value: unknown, depth: number, panes: { count: number }): PaneNode<unknown> | null {
	if (!isRecord(value) || depth > DEPTH_LIMIT) return null;
	if (Array.isArray(value.tabs)) {
		panes.count += 1;
		return panes.count > PANE_LIMIT || value.tabs.length > TAB_LIMIT ? null : { tabs: [...value.tabs], active: value.active };
	}
	const { axis, sizes, children } = value;
	if ((axis !== "row" && axis !== "column") || !Array.isArray(children) || !Array.isArray(sizes)) return null;
	if (children.length < 2 || children.length > CHILD_LIMIT || sizes.length !== children.length) return null;
	if (!sizes.every(size => typeof size === "number" && Number.isFinite(size) && size > 0)) return null;
	const read: PaneNode<unknown>[] = [];
	for (const child of children) {
		const node = readNode(child, depth + 1, panes);
		if (node === null) return null;
		read.push(node);
	}
	return { axis, sizes: [...sizes] as number[], children: read };
}

/**
 * A layout as read from a file or a request, each tab through `readTab`,
 * which answers null for a tab to leave out. Null when the shape cannot be
 * trusted, or no tab is left: then the worktree shows its sessions in one
 * pane, as before the layout was kept.
 */
export function readPanes<Tab>(value: unknown, readTab: (raw: unknown) => Tab | null, keyOf: (tab: Tab) => string): SavedPanes<Tab> | null {
	if (!isRecord(value)) return null;
	const tree = readNode(value.tree, 0, { count: 0 });
	if (tree === null) return null;
	const pinned = Array.isArray(value.pinned) ? value.pinned.slice(0, TAB_LIMIT) : [];
	const shownDoc = value.shownDoc === undefined ? {} : { shownDoc: value.shownDoc };
	return mapPanes({ tree, pinned, ...(value.expanded === true ? { expanded: true as const } : {}), ...shownDoc }, readTab, keyOf);
}

/** The panes of a node, in order. */
function panesOf<Tab>(node: PaneNode<Tab>): { tabs: Tab[]; active: Tab }[] {
	return "tabs" in node ? [node] : node.children.flatMap(child => panesOf(child));
}

/** Every tab of a layout, pane by pane, each in its order. */
export function tabsOfPanes<Tab>(panes: SavedPanes<Tab>): Tab[] {
	return panesOf(panes.tree).flatMap(pane => pane.tabs);
}

/** A node with each tab mapped, a tab mapped to null or seen before left out, an empty pane closed, and a split of one pane made that pane. Null when no tab is left. */
function mapNode<From, To>(node: PaneNode<From>, map: (tab: From) => To | null, keyOf: (tab: To) => string, seen: Set<string>): PaneNode<To> | null {
	if ("tabs" in node) {
		const tabs: To[] = [];
		for (const tab of node.tabs) {
			const mapped = map(tab);
			if (mapped === null || seen.has(keyOf(mapped))) continue;
			seen.add(keyOf(mapped));
			tabs.push(mapped);
		}
		if (tabs.length === 0) return null;
		const active = map(node.active);
		const activeKey = active === null ? null : keyOf(active);
		return { tabs, active: tabs.find(tab => keyOf(tab) === activeKey) ?? tabs[0]! };
	}
	const children: PaneNode<To>[] = [];
	const sizes: number[] = [];
	node.children.forEach((child, at) => {
		const mapped = mapNode(child, map, keyOf, seen);
		if (mapped === null) return;
		children.push(mapped);
		sizes.push(node.sizes[at]!);
	});
	if (children.length === 0) return null;
	if (children.length === 1) return children[0]!;
	const total = sizes.reduce((sum, size) => sum + size, 0);
	return { axis: node.axis, sizes: sizes.map(size => size / total), children };
}

/**
 * A layout with each tab mapped through `map`: a tab it answers null for,
 * as a session that did not come back, leaves its pane, and an empty pane
 * closes. A tab in two places is kept in the first. Pins of tabs that are
 * gone go, and an expanded layout of one pane is not expanded. Null when
 * no tab is left.
 */
export function mapPanes<From, To>(panes: SavedPanes<From>, map: (tab: From) => To | null, keyOf: (tab: To) => string): SavedPanes<To> | null {
	const tree = mapNode(panes.tree, map, keyOf, new Set());
	if (tree === null) return null;
	const present = new Set(panesOf(tree).flatMap(pane => pane.tabs.map(keyOf)));
	const pinnedSeen = new Set<string>();
	const pinned = (panes.pinned ?? []).flatMap(tab => {
		const mapped = map(tab);
		if (mapped === null || !present.has(keyOf(mapped)) || pinnedSeen.has(keyOf(mapped))) return [];
		pinnedSeen.add(keyOf(mapped));
		return [mapped];
	});
	const expanded = panes.expanded === true && panesOf(tree).length >= 2;
	const shownDoc = panes.shownDoc === undefined ? null : map(panes.shownDoc);
	const shown = shownDoc !== null && present.has(keyOf(shownDoc)) ? { shownDoc } : {};
	return { tree, ...(pinned.length === 0 ? {} : { pinned }), ...(expanded ? { expanded: true as const } : {}), ...shown };
}

/** A file's layout with each session's tab a ref to its saved index, as the main process keeps a layout the window has not reported yet. */
export function indexRefs(panes: SavedPanes<SavedTab>): SavedPanes<PaneRef> {
	return mapPanes(panes, tab => (typeof tab === "number" ? { index: tab } : tab), refKey)!;
}

/** A layout with its file and diff tabs left out, as when the file would grow too large with them; null when no tab is left. */
export function withoutDocs<Tab extends PaneRef | SavedTab>(panes: SavedPanes<Tab>, keyOf: (tab: Tab) => string): SavedPanes<Tab> | null {
	return mapPanes(panes, tab => (isDocRef(tab) ? null : tab), keyOf);
}
