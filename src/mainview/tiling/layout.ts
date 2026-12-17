// The pure tiling tree: groups, splits, drops, sizes. No React, no DOM.
export type Direction = "left" | "right" | "up" | "down";
export type Zone = "left" | "right" | "top" | "bottom" | "center";
export type Axis = "row" | "column";

/** A tab group: a pane with its own tabs (session ids). */
export interface Leaf {
	kind: "leaf";
	id: string;
	tabs: string[];
	/** The tab that shows. "" only for the empty group of a worktree with no sessions. */
	active: string;
	/** Tabs by use, the most recent last. A group that loses its active tab shows the most recent of the rest. */
	recent: string[];
}
export interface Split {
	kind: "split";
	id: string;
	/** row: children side by side. column: children stacked. */
	axis: Axis;
	children: Node[];
	/** One fraction per child, summing to 1. */
	sizes: number[];
}
export type Node = Leaf | Split;
export interface Layout {
	tree: Node;
	/** The id of the group that has the keyboard. */
	focus: string;
}

export const MIN_SIZE = 0.15;
const EPS = 1e-9;

export const leaf = (id: string, tabs: string[], active: string = tabs[0] ?? ""): Leaf => ({ kind: "leaf", id, tabs, active, recent: active ? [active] : [] });
/** The default layout: one group holding every session in order. */
export const single = (id: string, tabs: string[], active: string = tabs[0] ?? ""): Layout => ({ tree: leaf(id, tabs, active), focus: id });

export function leaves(node: Node): Leaf[] {
	return node.kind === "leaf" ? [node] : node.children.flatMap(leaves);
}
export const findLeaf = (node: Node, id: string): Leaf | undefined => leaves(node).find(l => l.id === id);
export const groupOf = (node: Node, session: string): Leaf | undefined => leaves(node).find(l => l.tabs.includes(session));

/** The split that holds a node directly, and the node's index in it. */
export function parentOf(root: Node, id: string): { parent: Split; index: number } | null {
	if (root.kind === "leaf") return null;
	for (let index = 0; index < root.children.length; index++) {
		const child = root.children[index]!;
		if (child.id === id) return { parent: root, index };
		const deeper = parentOf(child, id);
		if (deeper) return deeper;
	}
	return null;
}

function mapNode(node: Node, id: string, change: (n: Node) => Node): Node {
	if (node.id === id) return change(node);
	if (node.kind === "leaf") return node;
	let changed = false;
	const children = node.children.map(child => {
		const next = mapNode(child, id, change);
		if (next !== child) changed = true;
		return next;
	});
	return changed ? { ...node, children } : node;
}

const normalize = (sizes: number[]): number[] => {
	const total = sizes.reduce((a, b) => a + b, 0);
	return total <= EPS ? sizes.map(() => 1 / sizes.length) : sizes.map(s => s / total);
};

/** A split with one child becomes the child; a child split on the same axis joins its parent. */
function tidy(node: Node): Node {
	if (node.kind === "leaf") return node;
	let children: Node[] = [];
	let sizes: number[] = [];
	node.children.forEach((raw, i) => {
		const child = tidy(raw);
		if (child.kind === "split" && child.axis === node.axis) {
			child.children.forEach((c, j) => {
				children.push(c);
				sizes.push(node.sizes[i]! * child.sizes[j]!);
			});
		} else {
			children.push(child);
			sizes.push(node.sizes[i]!);
		}
	});
	if (children.length === 1) return children[0]!;
	return { ...node, children, sizes: normalize(sizes) };
}

function replaceLeaf(tree: Node, next: Leaf): Node {
	return mapNode(tree, next.id, () => next);
}

/**
 * Splits a leaf. `side` says where the new leaf goes: before (left or top) or after (right or bottom).
 * Same axis as the parent: the new pane takes half of the leaf's share. Otherwise the leaf becomes a split.
 */
export function splitLeaf(tree: Node, leafId: string, axis: Axis, side: "before" | "after", fresh: Leaf, splitId: string): Node {
	const where = parentOf(tree, leafId);
	if (where && where.parent.axis === axis) {
		const { parent, index } = where;
		const share = parent.sizes[index]! / 2;
		const children = [...parent.children];
		const sizes = [...parent.sizes];
		const at = side === "before" ? index : index + 1;
		children.splice(at, 0, fresh);
		sizes[index] = share;
		sizes.splice(at, 0, share);
		// Splitting a small pane must not leave a pane under the minimum: share the room equally instead.
		const equal = Math.min(...sizes) < minFor(sizes.length) ? sizes.map(() => 1 / sizes.length) : sizes;
		return mapNode(tree, parent.id, () => ({ ...parent, children, sizes: equal }));
	}
	return mapNode(tree, leafId, n => ({
		kind: "split",
		id: splitId,
		axis,
		children: side === "before" ? [fresh, n] : [n, fresh],
		sizes: [0.5, 0.5],
	}));
}

/** Takes a leaf out. The last leaf cannot be taken out: the tree is returned as it was. */
export function removeLeaf(tree: Node, leafId: string): Node {
	const where = parentOf(tree, leafId);
	if (!where) return tree;
	const { parent, index } = where;
	const children = parent.children.filter((_, i) => i !== index);
	const sizes = normalize(parent.sizes.filter((_, i) => i !== index));
	return tidy(mapNode(tree, parent.id, () => ({ ...parent, children, sizes })));
}

export function swapLeaves(tree: Node, a: string, b: string): Node {
	const la = findLeaf(tree, a);
	const lb = findLeaf(tree, b);
	if (!la || !lb || a === b) return tree;
	// The positions swap their contents; each keeps its id.
	const put = (to: Leaf, from: Leaf): Leaf => ({ ...to, tabs: from.tabs, active: from.active, recent: from.recent });
	return replaceLeaf(replaceLeaf(tree, put(la, lb)), put(lb, la));
}

export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/** Each leaf's rectangle in a unit square, ignoring dividers. */
export function rects(node: Node, box: Rect = { x: 0, y: 0, w: 1, h: 1 }, out = new Map<string, Rect>()): Map<string, Rect> {
	if (node.kind === "leaf") {
		out.set(node.id, box);
		return out;
	}
	let at = 0;
	node.children.forEach((child, i) => {
		const share = node.sizes[i]!;
		const r = node.axis === "row" ? { x: box.x + at * box.w, y: box.y, w: share * box.w, h: box.h } : { x: box.x, y: box.y + at * box.h, w: box.w, h: share * box.h };
		rects(child, r, out);
		at += share;
	});
	return out;
}

/** The empty space from `from` to `r` in a direction, negative when `r` lies behind. */
const gapTo = (from: Rect, r: Rect, direction: Direction): number =>
	direction === "right" ? r.x - (from.x + from.w) : direction === "left" ? from.x - (r.x + r.w) : direction === "down" ? r.y - (from.y + from.h) : from.y - (r.y + r.h);

/** How far `r` and `from` overlap along the axis other than the direction's, and how far their centres are apart there. */
function sideBySide(from: Rect, r: Rect, horizontal: boolean): { overlap: number; offset: number } {
	if (horizontal) return { overlap: Math.min(from.y + from.h, r.y + r.h) - Math.max(from.y, r.y), offset: Math.abs(r.y + r.h / 2 - (from.y + from.h / 2)) };
	return { overlap: Math.min(from.x + from.w, r.x + r.w) - Math.max(from.x, r.x), offset: Math.abs(r.x + r.w / 2 - (from.x + from.w / 2)) };
}

/** The leaf next to `leafId` in a direction: the closest that overlaps along the other axis. */
export function neighbour(tree: Node, leafId: string, direction: Direction): string | null {
	const all = rects(tree);
	const from = all.get(leafId);
	if (!from) return null;
	const horizontal = direction === "left" || direction === "right";
	let best: { id: string; gap: number; offset: number } | null = null;
	for (const [id, r] of all) {
		if (id === leafId) continue;
		const gap = gapTo(from, r, direction);
		if (gap < -EPS) continue;
		const { overlap, offset } = sideBySide(from, r, horizontal);
		if (overlap <= EPS) continue;
		if (!best || gap < best.gap - EPS || (Math.abs(gap - best.gap) <= EPS && offset < best.offset)) best = { id, gap, offset };
	}
	return best?.id ?? null;
}

export const minFor = (count: number) => Math.min(MIN_SIZE, 1 / (count * 2));

/** Moves the divider after child `index` of a split to `boundary` (a fraction of the split), keeping every child at the minimum or more. */
export function setBoundary(tree: Node, splitId: string, index: number, boundary: number): Node {
	return mapNode(tree, splitId, n => {
		if (n.kind !== "split" || index < 0 || index >= n.children.length - 1) return n;
		const min = minFor(n.children.length);
		const before = n.sizes.slice(0, index).reduce((a, b) => a + b, 0);
		const pair = n.sizes[index]! + n.sizes[index + 1]!;
		const lo = before + min;
		const hi = before + pair - min;
		const at = Math.min(hi, Math.max(lo, boundary));
		const sizes = [...n.sizes];
		sizes[index] = at - before;
		sizes[index + 1] = before + pair - at;
		return { ...n, sizes };
	});
}

/** Makes the two children beside a divider equal. */
export function equalize(tree: Node, splitId: string, index: number): Node {
	return mapNode(tree, splitId, n => {
		if (n.kind !== "split" || index < 0 || index >= n.children.length - 1) return n;
		const pair = n.sizes[index]! + n.sizes[index + 1]!;
		const sizes = [...n.sizes];
		sizes[index] = pair / 2;
		sizes[index + 1] = pair / 2;
		return { ...n, sizes };
	});
}

/** Grows (positive delta) or shrinks a leaf along its parent split, taking from or giving to the next sibling, or the previous one for the last. */
export function resizeLeaf(tree: Node, leafId: string, delta: number): Node {
	const where = parentOf(tree, leafId);
	if (!where) return tree;
	const { parent, index } = where;
	const other = index < parent.children.length - 1 ? index + 1 : index - 1;
	const min = minFor(parent.children.length);
	const sum = parent.sizes[index]! + parent.sizes[other]!;
	const mine = Math.min(sum - min, Math.max(min, parent.sizes[index]! + delta));
	const sizes = [...parent.sizes];
	sizes[index] = mine;
	sizes[other] = sum - mine;
	return mapNode(tree, parent.id, () => ({ ...parent, sizes }));
}

/** Where in a pane body a pointer is, from its position as fractions of the body: the outer fifth of a side, else the middle. */
export function zoneAt(fx: number, fy: number): Zone {
	const edge = Math.min(fx, 1 - fx, fy, 1 - fy);
	if (edge >= 0.2) return "center";
	if (edge === fx) return "left";
	if (edge === 1 - fx) return "right";
	return edge === fy ? "top" : "bottom";
}

const ZONE_SPLIT = { left: ["row", "before"], right: ["row", "after"], top: ["column", "before"], bottom: ["column", "after"] } as const;

export interface Ids {
	next(): string;
}

/** A group without `session`, or null when that was its last tab. An active tab that leaves hands over to the most recent remaining one, else the neighbour. */
function dropTab(group: Leaf, session: string): Leaf | null {
	const i = group.tabs.indexOf(session);
	if (i < 0) return group;
	const tabs = group.tabs.filter(t => t !== session);
	if (tabs.length === 0) return null;
	const recent = group.recent.filter(t => t !== session && tabs.includes(t));
	const active = group.active === session ? (recent[recent.length - 1] ?? tabs[Math.min(i, tabs.length - 1)]!) : group.active;
	return { ...group, tabs, active, recent };
}

/** A group with `session` added at `index` (or the end), as its active tab. */
function addTab(group: Leaf, session: string, index: number = group.tabs.length): Leaf {
	const tabs = group.tabs.filter(t => t !== session);
	tabs.splice(Math.max(0, Math.min(index, tabs.length)), 0, session);
	return { ...group, tabs, active: session, recent: [...group.recent.filter(t => t !== session && tabs.includes(t)), session] };
}

/** The group nearest to a group, left first, for the focus after it goes. */
function nearest(tree: Node, id: string): string | null {
	return neighbour(tree, id, "left") ?? neighbour(tree, id, "right") ?? neighbour(tree, id, "up") ?? neighbour(tree, id, "down");
}

/** Takes a whole group out of the layout (its space goes to its sibling). The focus moves to a sibling when it was on that group. */
function dropGroup(layout: Layout, id: string): Layout {
	if (leaves(layout.tree).length < 2) return layout;
	const near = nearest(layout.tree, id);
	const tree = removeLeaf(layout.tree, id);
	const focus = layout.focus !== id && findLeaf(tree, layout.focus) ? layout.focus : near && findLeaf(tree, near) ? near : leaves(tree)[0]!.id;
	return { tree, focus };
}

/** Without a session: it leaves its group, the group falls back by use, and an empty group goes. */
export function removeTab(layout: Layout, session: string): Layout {
	const group = groupOf(layout.tree, session);
	if (!group) return layout;
	const next = dropTab(group, session);
	if (next) return { ...layout, tree: replaceLeaf(layout.tree, next) };
	if (leaves(layout.tree).length < 2) return { ...layout, tree: replaceLeaf(layout.tree, { ...group, tabs: [], active: "", recent: [] }) };
	return dropGroup(layout, group.id);
}

/** A tab pressed: it shows in its group and the group takes the focus. */
export function activate(layout: Layout, session: string): Layout {
	const group = groupOf(layout.tree, session);
	if (!group) return layout;
	if (group.active === session && layout.focus === group.id) return layout;
	const tree = group.active === session ? layout.tree : replaceLeaf(layout.tree, addTab(group, session, group.tabs.indexOf(session)));
	return { tree, focus: group.id };
}

/** A drop on a tab strip, at an insertion index counted in the target's tabs as they are now. */
export function dropOnStrip(layout: Layout, session: string, target: string, index: number): Layout {
	const from = groupOf(layout.tree, session);
	const to = findLeaf(layout.tree, target);
	if (!from || !to) return layout;
	if (from.id === to.id) {
		const at = from.tabs.indexOf(session);
		const into = Math.max(0, Math.min(index > at ? index - 1 : index, from.tabs.length - 1));
		if (into === at) return layout;
		const tabs = from.tabs.filter(t => t !== session);
		tabs.splice(into, 0, session);
		return { ...layout, tree: replaceLeaf(layout.tree, { ...from, tabs }) };
	}
	const rest = dropTab(from, session);
	let tree = replaceLeaf(layout.tree, addTab(to, session, index));
	tree = rest ? replaceLeaf(tree, rest) : removeLeaf(tree, from.id);
	return { tree, focus: to.id };
}

/** The shape of a tree by tabs only: two trees of the same shape look alike. */
const shape = (node: Node): string => (node.kind === "leaf" ? `[${node.tabs.join(",")}]` : `${node.axis}(${node.children.map(shape).join(" ")})`);

/**
 * A drop on a pane body. The middle moves the tab into that group. An edge splits a new group out beside the target,
 * holding only that tab: this also works on the tab's own group when it has other tabs. Nothing happens when the
 * result would be the layout as it is: the only tab of a group dropped on its own group, or on the edge of its
 * sibling that faces it.
 */
export function dropOnPane(layout: Layout, session: string, target: string, zone: Zone, ids: Ids): Layout {
	const from = groupOf(layout.tree, session);
	const to = findLeaf(layout.tree, target);
	if (!from || !to) return layout;
	if (zone === "center") return from.id === to.id ? layout : dropOnStrip(layout, session, to.id, to.tabs.length);
	if (from.id === to.id && from.tabs.length === 1) return layout;
	const [axis, side] = ZONE_SPLIT[zone];
	const rest = dropTab(from, session);
	const without = rest ? replaceLeaf(layout.tree, rest) : removeLeaf(layout.tree, from.id);
	const fresh = ids.next();
	const tree = splitLeaf(without, to.id, axis, side, leaf(fresh, [session]), ids.next());
	if (!rest && shape(tree) === shape(layout.tree)) return layout;
	return { tree, focus: fresh };
}

/** Where a dragged tab would land: at an insertion index of a group's strip, or on a zone of a group's pane body. */
export type Drop = { kind: "strip"; group: string; index: number } | { kind: "pane"; group: string; zone: Zone };

/** The layout after a drop. The same object when the drop changes nothing. */
export function dropResult(layout: Layout, session: string, drop: Drop, ids: Ids): Layout {
	return drop.kind === "strip" ? dropOnStrip(layout, session, drop.group, drop.index) : dropOnPane(layout, session, drop.group, drop.zone, ids);
}

/** Whether a drop would change the layout. A drag shows no mark where it would not, so a mark always means the release does something. */
export function dropChanges(layout: Layout, session: string, drop: Drop): boolean {
	let n = 0;
	return dropResult(layout, session, drop, { next: () => `probe${++n}` }) !== layout;
}

export interface TabBox {
	left: number;
	top: number;
	width: number;
	height: number;
}

/**
 * Where a pointer over a strip would insert a tab, from the boxes of its tabs in order. The tabs may wrap onto several
 * lines: only the line under the pointer counts (the nearest line when it is between lines). On that line the index is
 * before the first tab whose middle is right of the pointer, else after the line's last tab. `bar` is where to draw the
 * insertion mark; null with no tabs.
 */
export function stripInsertion(tabs: readonly TabBox[], x: number, y: number): { index: number; bar: TabBox | null } {
	if (tabs.length === 0) return { index: 0, bar: null };
	const away = (t: TabBox) => Math.max(t.top - y, 0, y - (t.top + t.height));
	const nearest = tabs.reduce((best, t) => (away(t) < away(best) ? t : best));
	// Tabs of one line overlap it in height; lines never overlap each other.
	const onLine = (t: TabBox) => t.top < nearest.top + nearest.height && nearest.top < t.top + t.height;
	let last = -1;
	for (let i = 0; i < tabs.length; i++) {
		const t = tabs[i]!;
		if (!onLine(t)) continue;
		if (x < t.left + t.width / 2) return { index: i, bar: { left: t.left - 1, top: t.top, width: 2, height: t.height } };
		last = i;
	}
	const end = tabs[last]!;
	return { index: last + 1, bar: { left: end.left + end.width - 1, top: end.top, width: 2, height: end.height } };
}

/** A new group beside the group `from`, holding `session`, for a new terminal ("after" is right or below). */
export function splitWith(layout: Layout, from: string, axis: Axis, session: string, ids: Ids): Layout {
	const base = findLeaf(layout.tree, from) ? from : layout.focus;
	const fresh = ids.next();
	return { tree: splitLeaf(layout.tree, base, axis, "after", leaf(fresh, [session]), ids.next()), focus: fresh };
}

/** Moves the focused group's tabs into a neighbour (left, else right, up, down). Nothing with one group. */
export function mergeFocused(layout: Layout): Layout {
	const group = findLeaf(layout.tree, layout.focus);
	if (!group) return layout;
	const to = nearest(layout.tree, group.id);
	const dest = to ? findLeaf(layout.tree, to) : undefined;
	if (!dest) return layout;
	const merged: Leaf = { ...dest, tabs: [...dest.tabs, ...group.tabs], active: group.active, recent: [...dest.recent, ...group.recent] };
	return { tree: removeLeaf(replaceLeaf(layout.tree, merged), group.id), focus: dest.id };
}

/** With no split asked, one tab gone and one new is a sleeping tab that woke under a new id: it keeps its place, group and role. */
function swapWoken(layout: Layout, ids: readonly string[], ask: { axis: Axis; from: string } | null): Layout {
	const gone = leaves(layout.tree).flatMap(l => l.tabs).filter(t => !ids.includes(t));
	const added = ids.filter(id => !groupOf(layout.tree, id));
	if (ask || gone.length !== 1 || added.length !== 1) return layout;
	const [was, now] = [gone[0]!, added[0]!];
	const group = groupOf(layout.tree, was)!;
	const swap = (t: string) => (t === was ? now : t);
	return { ...layout, tree: replaceLeaf(layout.tree, { ...group, tabs: group.tabs.map(swap), active: swap(group.active), recent: group.recent.map(swap) }) };
}

/** A tab in no group takes the group the asked split makes, or joins the focused group. */
function joinNew(layout: Layout, id: string, wanted: { axis: Axis; from: string } | null, fresh: Ids): Layout {
	if (wanted) return splitWith(layout, wanted.from, wanted.axis, id, fresh);
	const group = findLeaf(layout.tree, layout.focus) ?? leaves(layout.tree)[0]!;
	return { ...layout, tree: replaceLeaf(layout.tree, group.tabs.length === 0 ? addTab(group, id) : { ...group, tabs: [...group.tabs, id] }) };
}

/** Every tab renamed by `rename`, as a chip that woke or slept under a new id. The same node comes back when no tab changes. */
export function renamedTabs(node: Node, rename: (tab: string) => string): Node {
	if (node.kind === "leaf") {
		const tabs = node.tabs.map(rename);
		if (tabs.every((tab, at) => tab === node.tabs[at]) && rename(node.active) === node.active) return node;
		return { ...node, tabs, active: rename(node.active), recent: node.recent.map(rename) };
	}
	const children = node.children.map(child => renamedTabs(child, rename));
	return children.every((child, at) => child === node.children[at]) ? node : { ...node, children };
}

/**
 * Makes a layout agree with the tabs that exist, the one shown, and a split that was asked for.
 * Tabs that are gone leave their groups. A tab in no group joins the focused group, or takes the group the asked
 * split makes. The shown tab becomes its group's active one and the group takes the focus.
 * Returns the same object when nothing changes.
 */
export function reconcile(layout: Layout, ids: readonly string[], shown: string, ask: { axis: Axis; from: string } | null, fresh: Ids): Layout {
	let next = swapWoken(layout, ids, ask);
	for (const l of leaves(next.tree)) {
		for (const t of l.tabs) if (!ids.includes(t)) next = removeTab(next, t);
	}
	let wanted = ask;
	for (const id of ids) {
		if (groupOf(next.tree, id)) continue;
		next = joinNew(next, id, wanted, fresh);
		wanted = null;
	}
	const holder = groupOf(next.tree, shown);
	if (holder) next = activate(next, shown);
	return next.tree === layout.tree && next.focus === layout.focus ? layout : next;
}

/** The tab to show after `session` closes, by use, when its group has other tabs and there are several groups. */
export function afterClose(layout: Layout, session: string): string | null {
	if (leaves(layout.tree).length < 2) return null;
	const group = groupOf(layout.tree, session);
	if (!group || group.active !== session) return null;
	return dropTab(group, session)?.active ?? null;
}

// Equalize all, tab order, pins, close others.

/** Every split gets equal sizes. The same tree comes back when every split already has. */
export function equalizeAll(tree: Node): Node {
	if (tree.kind === "leaf") return tree;
	const children = tree.children.map(equalizeAll);
	const share = 1 / tree.children.length;
	const same = children.every((c, i) => c === tree.children[i]) && tree.sizes.every(s => Math.abs(s - share) < EPS);
	return same ? tree : { ...tree, children, sizes: tree.children.map(() => share) };
}

/** Tabs as a strip shows them: pinned ones first, each part in its own order. */
export const orderTabs = (tabs: readonly string[], pinned: readonly string[]): string[] => [...tabs.filter(t => pinned.includes(t)), ...tabs.filter(t => !pinned.includes(t))];

/** Every group's tabs in strip order. The same tree comes back when none changes. */
export function orderTree(tree: Node, pinned: readonly string[]): Node {
	if (tree.kind === "leaf") {
		const tabs = orderTabs(tree.tabs, pinned);
		return tabs.every((t, i) => t === tree.tabs[i]) ? tree : { ...tree, tabs };
	}
	const children = tree.children.map(c => orderTree(c, pinned));
	return children.every((c, i) => c === tree.children[i]) ? tree : { ...tree, children };
}

/** A tab one place left (-1) or right (1) in its group's strip, which shows pinned tabs first. A pinned tab stays among the pinned. */
export function moveTab(layout: Layout, session: string, delta: -1 | 1, pinned: readonly string[] = []): Layout {
	const group = groupOf(layout.tree, session);
	if (!group) return layout;
	const shown = orderTabs(group.tabs, pinned);
	const at = shown.indexOf(session);
	const to = at + delta;
	if (to < 0 || to >= shown.length) return layout;
	if (pinned.includes(shown[to]!) !== pinned.includes(session)) return layout;
	const tabs = [...shown];
	tabs[at] = shown[to]!;
	tabs[to] = session;
	return { ...layout, tree: replaceLeaf(layout.tree, { ...group, tabs }) };
}

/** The tab `place` (1 is the first, 9 or more the last) of a group's strip, or null with no tabs. */
export function tabAt(group: Leaf, place: number, pinned: readonly string[] = []): string | null {
	const shown = orderTabs(group.tabs, pinned);
	if (shown.length === 0) return null;
	return place >= 9 ? shown[shown.length - 1]! : (shown[place - 1] ?? null);
}

/** The tabs "Close others" closes: the others in this tab's group, except pinned ones. */
export function othersToClose(layout: Layout, session: string, pinned: readonly string[] = []): string[] {
	const group = groupOf(layout.tree, session);
	return group ? group.tabs.filter(t => t !== session && !pinned.includes(t)) : [];
}

/** The tabs "Close pane" closes: every tab of the group, with two or more groups. */
export function paneToClose(layout: Layout, session: string): string[] {
	const group = groupOf(layout.tree, session);
	return group && leaves(layout.tree).length >= 2 ? [...group.tabs] : [];
}
