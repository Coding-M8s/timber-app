// The tiling tree: groups, splits, drops, sizes, and the tabs of each group.
import { expect, test } from "bun:test";
import { activate, afterClose, dropChanges, dropOnPane, dropOnStrip, equalize, equalizeAll, findLeaf, moveTab, orderTabs, orderTree, othersToClose, paneToClose, tabAt, leaf, leaves, mergeFocused, neighbour, reconcile, removeLeaf, removeTab, resizeLeaf, rects, setBoundary, single, splitLeaf, stripInsertion, swapLeaves, zoneAt, type Layout, type Node } from "../src/mainview/tiling/layout";

const sessions = (node: Node) => leaves(node).flatMap(l => l.tabs);
const total = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0);

test("split right then below builds a nested tree", () => {
	let t: Node = single("a", ["A"]).tree;
	t = splitLeaf(t, "a", "row", "after", leaf("b", ["B"]), "s1");
	t = splitLeaf(t, "b", "column", "after", leaf("c", ["C"]), "s2");
	expect(sessions(t)).toEqual(["A", "B", "C"]);
	const r = rects(t);
	expect(r.get("a")).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
	expect(r.get("b")).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
	expect(r.get("c")).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
});

test("splitting on the parent's axis adds a sibling and halves the leaf's share", () => {
	let t: Node = single("a", ["A"]).tree;
	t = splitLeaf(t, "a", "row", "after", leaf("b", ["B"]), "s1");
	t = splitLeaf(t, "b", "row", "before", leaf("c", ["C"]), "s2");
	if (t.kind !== "split") throw new Error();
	expect(t.children.map(c => c.id)).toEqual(["a", "c", "b"]);
	expect(t.sizes).toEqual([0.5, 0.25, 0.25]);
});

test("remove collapses and flattens, and the last leaf stays", () => {
	let t: Node = single("a", ["A"]).tree;
	t = splitLeaf(t, "a", "row", "after", leaf("b", ["B"]), "s1");
	t = splitLeaf(t, "b", "column", "after", leaf("c", ["C"]), "s2");
	t = removeLeaf(t, "b");
	expect(sessions(t)).toEqual(["A", "C"]);
	if (t.kind !== "split") throw new Error();
	expect(t.axis).toBe("row");
	expect(total(t.sizes)).toBeCloseTo(1);
	t = removeLeaf(t, "a");
	expect(t.kind).toBe("leaf");
	expect(removeLeaf(t, "c")).toBe(t);
});

test("remove flattens a same-axis child into its parent", () => {
	let t: Node = single("a", ["A"]).tree;
	t = splitLeaf(t, "a", "row", "after", leaf("b", ["B"]), "s1");
	t = splitLeaf(t, "b", "column", "after", leaf("c", ["C"]), "s2");
	t = removeLeaf(t, "c");
	t = removeLeaf(t, "a");
	expect(t.kind).toBe("leaf");
	let u: Node = single("a", ["A"]).tree;
	u = splitLeaf(u, "a", "row", "after", leaf("b", ["B"]), "s1");
	u = splitLeaf(u, "b", "column", "after", leaf("c", ["C"]), "s2");
	u = splitLeaf(u, "c", "row", "after", leaf("d", ["D"]), "s3");
	u = removeLeaf(u, "b");
	if (u.kind !== "split") throw new Error();
	expect(u.axis).toBe("row");
	expect(sessions(u)).toEqual(["A", "C", "D"]);
	expect(u.children.length).toBe(3);
	expect(total(u.sizes)).toBeCloseTo(1);
});

test("swap and neighbours", () => {
	let t: Node = single("a", ["A"]).tree;
	t = splitLeaf(t, "a", "row", "after", leaf("b", ["B"]), "s1");
	t = splitLeaf(t, "b", "column", "after", leaf("c", ["C"]), "s2");
	expect(neighbour(t, "a", "right")).toBe("b");
	expect(neighbour(t, "b", "down")).toBe("c");
	expect(neighbour(t, "c", "left")).toBe("a");
	expect(neighbour(t, "c", "up")).toBe("b");
	expect(neighbour(t, "a", "left")).toBeNull();
	expect(neighbour(t, "b", "up")).toBeNull();
	expect(sessions(swapLeaves(t, "a", "c"))).toEqual(["C", "B", "A"]);
	expect(leaves(swapLeaves(t, "a", "c")).map(l => l.id)).toEqual(["a", "b", "c"]);
});

test("boundary and resize respect the minimum", () => {
	let t: Node = single("a", ["A"]).tree;
	t = splitLeaf(t, "a", "row", "after", leaf("b", ["B"]), "s1");
	t = setBoundary(t, "s1", 0, 0.02);
	if (t.kind !== "split") throw new Error();
	expect(t.sizes[0]).toBeCloseTo(0.15);
	t = setBoundary(t, "s1", 0, 5);
	if (t.kind !== "split") throw new Error();
	expect(t.sizes[1]).toBeCloseTo(0.15);
	t = equalize(t, "s1", 0);
	if (t.kind !== "split") throw new Error();
	expect(t.sizes).toEqual([0.5, 0.5]);
	t = resizeLeaf(t, "a", 0.05);
	if (t.kind !== "split") throw new Error();
	expect(t.sizes[0]).toBeCloseTo(0.55);
	t = resizeLeaf(t, "b", 0.1);
	if (t.kind !== "split") throw new Error();
	expect(t.sizes[1]).toBeCloseTo(0.55);
	t = resizeLeaf(t, "b", 5);
	if (t.kind !== "split") throw new Error();
	expect(t.sizes[0]).toBeCloseTo(0.15);
});

test("zones", () => {
	expect(zoneAt(0.1, 0.5)).toBe("left");
	expect(zoneAt(0.9, 0.5)).toBe("right");
	expect(zoneAt(0.5, 0.1)).toBe("top");
	expect(zoneAt(0.5, 0.9)).toBe("bottom");
	expect(zoneAt(0.5, 0.5)).toBe("center");
	expect(zoneAt(0.2, 0.1)).toBe("top");
	expect(zoneAt(0.19, 0.5)).toBe("left");
	expect(zoneAt(0.2, 0.5)).toBe("center");
});

test("splitting a small pane shares the room equally", () => {
	let t: Node = single("a", ["A"]).tree;
	t = splitLeaf(t, "a", "row", "after", leaf("b", ["B"]), "s1");
	t = setBoundary(t, "s1", 0, 0.15);
	t = splitLeaf(t, "a", "row", "after", leaf("c", ["C"]), "s2");
	if (t.kind !== "split") throw new Error();
	expect(Math.min(...t.sizes)).toBeGreaterThanOrEqual(0.15 - 1e-9);
	expect(total(t.sizes)).toBeCloseTo(1);
});

const ids = () => {
	let n = 0;
	return { next: () => `g${++n}` };
};
const tabs = (l: Layout) => leaves(l.tree).map(g => g.tabs.join(""));
const focused = (l: Layout) => findLeaf(l.tree, l.focus)!;
/** One group "a" with tabs A B C (A active), then A, B, C used in that order. */
const three = (): Layout => {
	let l = single("a", ["A", "B", "C"], "A");
	l = activate(l, "B");
	l = activate(l, "C");
	return l;
};
/** Groups a: A B | b: C, both showing their last tab. */
const two = (): Layout => {
	const seq = ["b", "sp1"];
	return dropOnPane(three(), "C", "a", "right", { next: () => seq.shift()! });
};

test("default layout is one group with every tab", () => {
	const l = single("a", ["A", "B", "C"], "B");
	expect(tabs(l)).toEqual(["ABC"]);
	expect(focused(l).active).toBe("B");
});

test("split out from own pane takes the shown tab to a new group on that side, the source shows its most recent tab", () => {
	const l = three();
	const out = dropOnPane(l, "C", "a", "right", ids());
	expect(tabs(out)).toEqual(["AB", "C"]);
	expect(leaves(out.tree).length).toBe(2);
	expect(findLeaf(out.tree, "a")!.active).toBe("B");
	expect(focused(out).tabs).toEqual(["C"]);
	expect(rects(out.tree).get("a")!.w).toBeCloseTo(0.5);
	// top: stacked, new group first
	const up = dropOnPane(l, "C", "a", "top", ids());
	expect(tabs(up)).toEqual(["C", "AB"]);
	expect(rects(up.tree).get("a")!.h).toBeCloseTo(0.5);
});

test("moving a tab to a strip reorders in the same group by the insertion index", () => {
	const l = single("a", ["A", "B", "C"], "A");
	expect(dropOnStrip(l, "A", "a", 3).tree).toMatchObject({ tabs: ["B", "C", "A"], active: "A" });
	expect(dropOnStrip(l, "C", "a", 0).tree).toMatchObject({ tabs: ["C", "A", "B"] });
	expect(dropOnStrip(l, "A", "a", 0)).toBe(l);
	expect(dropOnStrip(l, "A", "a", 1)).toBe(l);
	expect(dropOnStrip(l, "B", "a", 1)).toBe(l);
	expect(dropOnStrip(l, "B", "a", 2)).toBe(l);
});

test("moving a tab to another group's strip inserts at the index, activates it, focuses that group, and the source falls back by use", () => {
	const l = two(); // a: A B (B active after split out), b: C
	const out = dropOnStrip(l, "B", "b", 0);
	expect(tabs(out)).toEqual(["A", "BC"]);
	expect(findLeaf(out.tree, "b")!.active).toBe("B");
	expect(out.focus).toBe("b");
	expect(findLeaf(out.tree, "a")!.active).toBe("A");
	// inactive tab moved: the source keeps its active tab
	const moved = dropOnStrip(l, "A", "b", 1);
	expect(findLeaf(moved.tree, "a")!.active).toBe("B");
	expect(findLeaf(moved.tree, "b")!.tabs).toEqual(["C", "A"]);
});

test("centre drop moves the tab to the end of that group", () => {
	const l = two();
	const out = dropOnPane(l, "A", "b", "center", ids());
	expect(tabs(out)).toEqual(["B", "CA"]);
	expect(focused(out).active).toBe("A");
});

test("moving the last tab out collapses the source and its sibling takes the space", () => {
	const l = two();
	const out = dropOnStrip(l, "C", "a", 1);
	expect(leaves(out.tree).length).toBe(1);
	expect(out.tree.kind).toBe("leaf");
	expect(tabs(out)).toEqual(["ACB"]);
	expect(out.focus).toBe("a");
});

test("no-op: the only tab of a group dropped on its own group", () => {
	const l = two();
	expect(dropOnPane(l, "C", "b", "center", ids())).toBe(l);
	expect(dropOnPane(l, "C", "b", "left", ids())).toBe(l);
	expect(dropOnPane(l, "C", "b", "bottom", ids())).toBe(l);
	expect(dropOnStrip(l, "C", "b", 0)).toBe(l);
	expect(dropOnStrip(l, "C", "b", 1)).toBe(l);
});

test("no-op: the only tab of a group dropped on the facing edge of its sibling", () => {
	const l = two(); // a | b
	expect(dropOnPane(l, "C", "a", "right", ids())).toBe(l);
	// a different edge is a real move
	expect(dropOnPane(l, "C", "a", "left", ids())).not.toBe(l);
	expect(tabs(dropOnPane(l, "C", "a", "left", ids()))).toEqual(["C", "AB"]);
	// three in a row: the middle one onto a neighbour's facing edge
	const row = dropOnPane(l, "B", "b", "right", { next: () => "c" }); // a: A, b: C, c: B
	expect(tabs(row)).toEqual(["A", "C", "B"]);
	expect(dropOnPane(row, "C", "a", "right", ids())).toBe(row);
	expect(dropOnPane(row, "C", "c", "left", ids())).toBe(row);
});

test("a group with two tabs may drop on its own edge, and keeps the rest", () => {
	const l = single("a", ["A", "B"], "A");
	const out = dropOnPane(l, "A", "a", "left", ids());
	expect(tabs(out)).toEqual(["A", "B"]);
	expect(leaves(out.tree).length).toBe(2);
	expect(findLeaf(out.tree, "a")!.active).toBe("B");
});

test("removing a session: fallback by use, then neighbour, empty group goes", () => {
	const l = three(); // used A, B, C
	expect(findLeaf(removeTab(l, "C").tree, "a")!.active).toBe("B");
	const fresh = single("a", ["A", "B", "C"], "B"); // used B only
	expect(findLeaf(removeTab(fresh, "B").tree, "a")!.active).toBe("C");
	const last = single("a", ["A", "B", "C"], "C");
	expect(findLeaf(removeTab(last, "C").tree, "a")!.active).toBe("B");
	const l2 = two();
	const gone = removeTab(l2, "C");
	expect(tabs(gone)).toEqual(["AB"]);
	expect(gone.focus).toBe("a");
	// the only group never goes
	const empty = removeTab(removeTab(single("a", ["A"]), "A"), "Z");
	expect(leaves(empty.tree).length).toBe(1);
	expect(leaves(empty.tree)[0]!.tabs).toEqual([]);
	expect(afterClose(two(), "B")).toBe("A");
	expect(afterClose(three(), "C")).toBeNull();
});

test("reconcile: new session joins the focused group as active, a gone one leaves, the shown one takes focus", () => {
	const l = two(); // focus b
	const joined = reconcile(l, ["A", "B", "C", "D"], "D", null, ids());
	expect(tabs(joined)).toEqual(["AB", "CD"]);
	expect(focused(joined).active).toBe("D");
	const refocus = reconcile(joined, ["A", "B", "C", "D"], "A", null, ids());
	expect(refocus.focus).toBe("a");
	expect(findLeaf(refocus.tree, "a")!.active).toBe("A");
	expect(findLeaf(refocus.tree, "b")!.active).toBe("D");
	expect(reconcile(refocus, ["A", "B", "C", "D"], "A", null, ids())).toBe(refocus);
	const gone = reconcile(refocus, ["A", "B"], "A", null, ids());
	expect(tabs(gone)).toEqual(["AB"]);
	// an asked split puts the new session in a new group beside the one asked
	const asked = reconcile(l, ["A", "B", "C", "N"], "N", { axis: "column", from: "a" }, ids());
	expect(tabs(asked)).toEqual(["AB", "N", "C"]);
	expect(focused(asked).tabs).toEqual(["N"]);
});

test("a click activates in its group and focuses it, changing no other group", () => {
	const l = two();
	const out = activate(l, "A");
	expect(out.focus).toBe("a");
	expect(findLeaf(out.tree, "a")!.active).toBe("A");
	expect(findLeaf(out.tree, "b")).toBe(findLeaf(l.tree, "b"));
	expect(activate(out, "A")).toBe(out);
});

test("merge moves the focused group's tabs into a neighbour: left, else right", () => {
	const l = two(); // focus b (right group)
	const out = mergeFocused(l);
	expect(tabs(out)).toEqual(["ABC"]);
	expect(out.focus).toBe("a");
	expect(findLeaf(out.tree, "a")!.active).toBe("C");
	const left = mergeFocused({ ...l, focus: "a" });
	expect(tabs(left)).toEqual(["CAB"]);
	expect(mergeFocused(three())).toEqual(three());
});


test("equalizeAll makes every split equal, at every depth, and keeps an equal tree", () => {
	let t: Node = single("a", ["A"]).tree;
	t = splitLeaf(t, "a", "row", "after", leaf("b", ["B"]), "s1");
	t = splitLeaf(t, "b", "column", "after", leaf("c", ["C"]), "s2");
	t = setBoundary(t, "s1", 0, 0.8);
	t = setBoundary(t, "s2", 0, 0.7);
	const out = equalizeAll(t);
	const inner = out.kind === "split" ? out.children[1] : undefined;
	if (out.kind !== "split" || inner?.kind !== "split") throw new Error();
	expect(out.sizes).toEqual([0.5, 0.5]);
	expect(inner.sizes).toEqual([0.5, 0.5]);
	expect(equalizeAll(out)).toBe(out);
	const leafOnly = single("a", ["A"]).tree;
	expect(equalizeAll(leafOnly)).toBe(leafOnly);
	let w: Node = single("a", ["A"]).tree;
	w = splitLeaf(w, "a", "row", "after", leaf("b", ["B"]), "s1");
	w = splitLeaf(w, "b", "row", "after", leaf("c", ["C"]), "s2");
	if (w.kind !== "split") throw new Error();
	const third = equalizeAll(w);
	if (third.kind !== "split") throw new Error();
	expect(third.sizes.every(x => Math.abs(x - 1 / 3) < 1e-9)).toBe(true);
});

test("moveTab moves the tab one place within its group and stops at the ends", () => {
	const l = single("a", ["A", "B", "C"], "B");
	expect(findLeaf(moveTab(l, "B", -1).tree, "a")!.tabs).toEqual(["B", "A", "C"]);
	expect(findLeaf(moveTab(l, "B", 1).tree, "a")!.tabs).toEqual(["A", "C", "B"]);
	expect(moveTab(l, "A", -1)).toBe(l);
	expect(moveTab(l, "C", 1)).toBe(l);
	expect(moveTab(l, "Z", 1)).toBe(l);
	const moved = moveTab(l, "B", -1);
	expect(findLeaf(moved.tree, "a")!.active).toBe("B");
	expect(moved.focus).toBe("a");
	// another group is untouched
	const o = two();
	expect(findLeaf(moveTab(o, "C", -1).tree, "b")).toBe(findLeaf(o.tree, "b"));
});

test("pinned tabs sort first, in their own order, and a move never crosses the pin line", () => {
	expect(orderTabs(["A", "B", "C", "D"], ["C", "A"])).toEqual(["A", "C", "B", "D"]);
	expect(orderTabs(["A", "B"], [])).toEqual(["A", "B"]);
	const l = single("a", ["A", "B", "C", "D"], "D");
	const ordered = orderTree(l.tree, ["C"]);
	expect(leaves(ordered)[0]!.tabs).toEqual(["C", "A", "B", "D"]);
	expect(orderTree(ordered, ["C"])).toBe(ordered);
	const pinned = { ...l, tree: ordered };
	expect(moveTab(pinned, "C", 1, ["C"])).toBe(pinned);
	expect(moveTab(pinned, "A", -1, ["C"])).toBe(pinned);
	expect(findLeaf(moveTab(pinned, "A", 1, ["C"]).tree, "a")!.tabs).toEqual(["C", "B", "A", "D"]);
	expect(tabAt(leaves(ordered)[0]!, 1, ["C"])).toBe("C");
});

test("tabAt: the Nth tab of the strip, 9 is the last, none past the end", () => {
	const g = leaves(single("a", ["A", "B", "C"]).tree)[0]!;
	expect(tabAt(g, 1)).toBe("A");
	expect(tabAt(g, 3)).toBe("C");
	expect(tabAt(g, 4)).toBeNull();
	expect(tabAt(g, 9)).toBe("C");
	expect(tabAt(leaves(single("a", []).tree)[0]!, 9)).toBeNull();
});

test("close others picks the group's other tabs except pinned ones; close pane needs two groups", () => {
	const l = three();
	expect(othersToClose(l, "B")).toEqual(["A", "C"]);
	expect(othersToClose(l, "B", ["A"])).toEqual(["C"]);
	expect(othersToClose(l, "B", ["A", "C"])).toEqual([]);
	expect(othersToClose(l, "Z")).toEqual([]);
	expect(paneToClose(l, "B")).toEqual([]);
	const o = two();
	expect(othersToClose(o, "A")).toEqual(["B"]);
	expect(paneToClose(o, "A")).toEqual(["A", "B"]);
	expect(paneToClose(o, "C")).toEqual(["C"]);
});

test("reconcile: a sleeping tab that wakes under a new id keeps its place and group", () => {
	const l = two(); // groups AB and C, focus b
	const woke = reconcile(l, ["X", "B", "C"], "X", null, ids());
	expect(tabs(woke)).toEqual(["XB", "C"]);
	expect(findLeaf(woke.tree, "a")!.active).toBe("X");
});

test("dropChanges: the only tab of a group marks nothing on its own pane or strip", () => {
	const l = two(); // groups AB and C
	for (const zone of ["left", "right", "top", "bottom", "center"] as const) expect(dropChanges(l, "C", { kind: "pane", group: "b", zone })).toBe(false);
	for (const index of [0, 1]) expect(dropChanges(l, "C", { kind: "strip", group: "b", index })).toBe(false);
	// The edge of its sibling that faces it gives the layout as it is; the far edge does not.
	expect(dropChanges(l, "C", { kind: "pane", group: "a", zone: "right" })).toBe(false);
	expect(dropChanges(l, "C", { kind: "pane", group: "a", zone: "left" })).toBe(true);
	expect(dropChanges(l, "C", { kind: "pane", group: "a", zone: "center" })).toBe(true);
	expect(dropChanges(l, "C", { kind: "strip", group: "a", index: 0 })).toBe(true);
});

test("dropChanges: a tab of a group with others splits off its own pane, active or not, and moves in its strip", () => {
	const l = two(); // group a holds A and B
	for (const tab of ["A", "B"]) {
		for (const zone of ["left", "right", "top", "bottom"] as const) expect(dropChanges(l, tab, { kind: "pane", group: "a", zone })).toBe(true);
		expect(dropChanges(l, tab, { kind: "pane", group: "a", zone: "center" })).toBe(false);
		expect(dropChanges(l, tab, { kind: "pane", group: "b", zone: "center" })).toBe(true);
	}
	// Either side of itself is where it is; past its neighbour is a move.
	expect(dropChanges(l, "A", { kind: "strip", group: "a", index: 0 })).toBe(false);
	expect(dropChanges(l, "A", { kind: "strip", group: "a", index: 1 })).toBe(false);
	expect(dropChanges(l, "A", { kind: "strip", group: "a", index: 2 })).toBe(true);
	expect(dropChanges(l, "B", { kind: "strip", group: "a", index: 0 })).toBe(true);
	// One group only: an edge still splits, the middle does nothing.
	const one = single("a", ["A", "B"]);
	expect(dropChanges(one, "A", { kind: "pane", group: "a", zone: "right" })).toBe(true);
	expect(dropChanges(one, "A", { kind: "pane", group: "a", zone: "center" })).toBe(false);
	expect(dropChanges(single("a", ["A"]), "A", { kind: "pane", group: "a", zone: "right" })).toBe(false);
});

test("stripInsertion: the index follows the line of tabs under the pointer", () => {
	const box = (left: number, top: number) => ({ left, top, width: 100, height: 26 });
	// Three tabs on the first line, two on the second.
	const tabs = [box(0, 0), box(104, 0), box(208, 0), box(0, 30), box(104, 30)];
	expect(stripInsertion([], 5, 5)).toEqual({ index: 0, bar: null });
	expect(stripInsertion(tabs, 10, 13).index).toBe(0);
	expect(stripInsertion(tabs, 60, 13).index).toBe(1);
	expect(stripInsertion(tabs, 400, 13)).toEqual({ index: 3, bar: { left: 307, top: 0, width: 2, height: 26 } });
	expect(stripInsertion(tabs, 10, 43)).toEqual({ index: 3, bar: { left: -1, top: 30, width: 2, height: 26 } });
	expect(stripInsertion(tabs, 120, 43).index).toBe(4);
	expect(stripInsertion(tabs, 400, 43)).toEqual({ index: 5, bar: { left: 203, top: 30, width: 2, height: 26 } });
	// Between the lines the nearer line counts, and below the last line the last line.
	expect(stripInsertion(tabs, 10, 27).index).toBe(0);
	expect(stripInsertion(tabs, 10, 29).index).toBe(3);
	expect(stripInsertion(tabs, 400, 90).index).toBe(5);
});
