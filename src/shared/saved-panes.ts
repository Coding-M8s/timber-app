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
 * File and diff tabs are not kept, and neither are pane ids, which focus a
 * pane, nor the order tabs were used in: the pane of the chip that shows
 * takes the focus, as it does when a chip is shown.
 */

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
}

/** A tab as the window reports it: a running session by its id, or a sleeping chip by its index in its worktree's saved sessions. */
export type PaneRef = { session: string } | { index: number };

/** The deepest split a layout is read with, and the most panes in one split. More is a hand-edited file, not a desk. */
const DEPTH_LIMIT = 8;
const CHILD_LIMIT = 16;
/** The most panes a layout is read with: one per session a worktree may save. */
const PANE_LIMIT = 50;
/** The longest session id a report is read with. */
const SESSION_ID_LIMIT = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The key that tells two refs apart. */
export function refKey(ref: PaneRef): string {
	return "session" in ref ? `s${ref.session}` : `i${ref.index}`;
}

/** A ref as a request may carry it, or null when it is not one. `indexLimit`: the most sessions a worktree may save. */
export function readRef(value: unknown, indexLimit: number): PaneRef | null {
	if (!isRecord(value)) return null;
	if (typeof value.session === "string") return value.session !== "" && value.session.length <= SESSION_ID_LIMIT ? { session: value.session } : null;
	const index = value.index;
	return Number.isInteger(index) && (index as number) >= 0 && (index as number) < indexLimit ? { index: index as number } : null;
}

/** A node's shape as read, with its tabs not yet checked, or null when its shape cannot be trusted. Counts panes in `panes`. */
function readNode(value: unknown, depth: number, panes: { count: number }): PaneNode<unknown> | null {
	if (!isRecord(value) || depth > DEPTH_LIMIT) return null;
	if (Array.isArray(value.tabs)) {
		panes.count += 1;
		return panes.count > PANE_LIMIT || value.tabs.length > PANE_LIMIT ? null : { tabs: [...value.tabs], active: value.active };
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
	const pinned = Array.isArray(value.pinned) ? value.pinned.slice(0, PANE_LIMIT) : [];
	return mapPanes({ tree, pinned, ...(value.expanded === true ? { expanded: true as const } : {}) }, readTab, keyOf);
}

/** The panes of a node, in order. */
function panesOf<Tab>(node: PaneNode<Tab>): { tabs: Tab[]; active: Tab }[] {
	return "tabs" in node ? [node] : node.children.flatMap(child => panesOf(child));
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
	return { tree, ...(pinned.length === 0 ? {} : { pinned }), ...(expanded ? { expanded: true as const } : {}) };
}

/** A file's layout with each tab a ref to its saved index, as the main process keeps a layout the window has not reported yet. */
export function indexRefs(panes: SavedPanes<number>): SavedPanes<PaneRef> {
	return mapPanes(panes, index => ({ index }), refKey)!;
}
