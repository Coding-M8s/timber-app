// The pieces of the tab groups that need no window: the drop mark, pane styles, menus, drags on a stand-in page, and what a chip's tiling menu does.
import { afterAll, beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { PointerEvent as ReactPointerEvent } from "react";
import { afterCloseTarget, chooseChipMenuItem, chooseTilingTabItem } from "../src/mainview/components/TerminalPanel";
import { handleClipboardKey, handleNewLineKey, handleSessionKey } from "../src/mainview/terminal-view";
import { beginDrag, targetAt } from "../src/mainview/tiling/drag";
import { dropMark } from "../src/mainview/tiling/drop-mark";
import { getLayout, host, isExpanded, layoutFollowing, setLayout, splitTab } from "../src/mainview/tiling/layout-state";
import { leaf, leaves, single, splitLeaf, type Layout } from "../src/mainview/tiling/layout";
import { choosePaneMenuItem } from "../src/mainview/tiling/pane-actions";
import { paneMenuItems, tabMenuItems } from "../src/mainview/tiling/menus";
import { dividerBoundary, labelPlace, moveDivider, paneStyle } from "../src/mainview/tiling/pane-style";

// The page stand-in is there for the whole file: timers of the chips look for an element by id.
const saved = { document: (globalThis as { document?: unknown }).document, window: (globalThis as { window?: unknown }).window };
let doc: ReturnType<typeof makeTarget> & { body: { style: { userSelect: string } }; elementFromPoint: (x: number, y: number) => unknown; getElementById: () => null };
let win: ReturnType<typeof makeTarget> & { clicks: Handler[] };
let under: unknown;
beforeAll(() => {
	doc = Object.assign(makeTarget(), { body: { style: { userSelect: "" } }, elementFromPoint: () => under, getElementById: () => null as null });
	win = Object.assign(makeTarget(), { clicks: [] as Handler[] });
	Object.assign(globalThis, { document: doc, window: win });
});
afterAll(async () => {
	await Bun.sleep(5);
	Object.assign(globalThis, saved);
});

const rect = { left: 100, top: 50, width: 200, height: 100 };

describe("the mark of a drop", () => {
	test("is nothing without a target, and a bar between tabs for a strip", () => {
		expect(dropMark(null)).toEqual({ box: null, label: null });
		const bar = { left: 5, top: 6, width: 2, height: 20 };
		expect(dropMark({ kind: "strip", group: "g", index: 1, bar })).toEqual({ box: { ...bar, background: "var(--focus)" }, label: null });
	});

	test("covers the half of a pane an edge drop would fill, and the whole pane for the middle", () => {
		const of = (zone: "left" | "right" | "top" | "bottom" | "center") => dropMark({ kind: "pane", group: "g", zone, rect });
		expect(of("left")).toEqual({ box: { left: 100, top: 50, width: 100, height: 100 }, label: "New split" });
		expect(of("right")).toEqual({ box: { left: 200, top: 50, width: 100, height: 100 }, label: "New split" });
		expect(of("top")).toEqual({ box: { left: 100, top: 50, width: 200, height: 50 }, label: "New split" });
		expect(of("bottom")).toEqual({ box: { left: 100, top: 100, width: 200, height: 50 }, label: "New split" });
		expect(of("center")).toEqual({ box: rect, label: null });
	});
});

describe("pane looks and divider moves", () => {
	test("a pane is hidden or shown, outlined when focused", () => {
		expect(paneStyle({ flex: "1 1 0px" }, true, false)).toMatchObject({ flex: "1 1 0px", display: "none", outline: "none" });
		expect(paneStyle({}, false, true)).toMatchObject({ display: "flex", outline: "2px solid var(--focus)", flexDirection: "column" });
	});

	test("a divider moves by the share of the split the pointer went along its axis", () => {
		const start = { pos: 100, boundary: 0.5, size: 400 };
		expect(dividerBoundary(start, true, 140, 999)).toBeCloseTo(0.6);
		expect(dividerBoundary(start, false, 999, 60)).toBeCloseTo(0.4);
	});

	test("moving a divider resizes the shown layout, and does nothing without one", () => {
		const start = { pos: 0, boundary: 0.5, size: 100 };
		moveDivider("s1", 0, start, true, 20, 0);
		const resized = getLayout("w")!.tree;
		if (resized.kind !== "split") throw new Error("expected a split");
		expect(resized.sizes[0]).toBeCloseTo(0.7);
		host.worktree = null;
		moveDivider("s1", 0, start, true, 0, 0);
		host.worktree = "nothing";
		moveDivider("s1", 0, start, true, 0, 0);
		expect(getLayout("nothing")).toBeUndefined();
	});

	test("the label beside the pointer stays in the window", () => {
		expect(labelPlace(10, 20, 1000, 800)).toEqual({ left: 20, top: 30 });
		expect(labelPlace(990, 790, 1000, 800)).toEqual({ left: 820, top: 768 });
	});
});

const tree = () => splitLeaf(single("g1", ["a", "b", "c"]).tree, "g1", "row", "after", leaf("g2", ["d"]), "s1");
const twoGroups = (): Layout => ({ tree: tree(), focus: "g1" });

beforeEach(() => {
	host.worktree = "w";
	host.start = null;
	host.show = null;
	host.focusTerminal = null;
	setLayout("w", twoGroups());
});

describe("the menus of a tab and of a pane", () => {
	const byId = (items: { id: string }[]) => items.map(i => i.id);

	test("a tab with others in its pane can split, close others and its pane, and be pinned", () => {
		const items = tabMenuItems("a");
		expect(byId(items)).toEqual(["tiling:split-right", "tiling:split-down", "tiling:close-others", "tiling:close-pane", "tiling:rename", "tiling:pin"]);
		expect(items.every(i => !i.disabled)).toBe(true);
	});

	test("the only tab of a pane cannot split and has no others to close", () => {
		const items = tabMenuItems("d");
		expect(items.filter(i => i.disabled).map(i => i.id)).toEqual(["tiling:split-right", "tiling:split-down", "tiling:close-others"]);
		expect(items.find(i => i.id === "tiling:split-right")!.note).toBe("It is the only tab of its pane.");
	});

	test("a pane's menu has Find after Paste only while finding in a terminal is on (issue 1126)", () => {
		expect(byId(paneMenuItems(false)).slice(0, 3)).toEqual(["tiling:copy", "tiling:paste", "tiling:pane-right"]);
		expect(byId(paneMenuItems(false, true)).slice(0, 4)).toEqual(["tiling:copy", "tiling:paste", "tiling:find", "tiling:pane-right"]);
		// One line sets the usual entries apart from the tiling ones either way.
		for (const find of [false, true]) expect(paneMenuItems(false, find).filter(i => i.separatorAfter).map(i => i.id)).toEqual([find ? "tiling:find" : "tiling:paste"]);
	});

	test("a pane's menu says what cannot be done: copy without a selection, equalize with one pane", () => {
		expect(paneMenuItems(false).find(i => i.id === "tiling:copy")).toMatchObject({ disabled: true, note: "Nothing is selected." });
		expect(paneMenuItems(true).find(i => i.id === "tiling:copy")!.disabled).toBe(false);
		expect(paneMenuItems(true).find(i => i.id === "tiling:equalize")!.disabled).toBe(false);
		setLayout("w", single("g1", ["a"]));
		expect(paneMenuItems(true).find(i => i.id === "tiling:equalize")).toMatchObject({ disabled: true, note: "There is one pane." });
	});
});

describe("splitting a tab from its menu", () => {
	test("moves it to a new group beside its own, and does nothing for an unknown tab or the only tab", () => {
		splitTab("zzz", "right");
		splitTab("d", "right");
		expect(getLayout("w")!.tree).toEqual(tree());
		splitTab("b", "bottom");
		expect(JSON.stringify(getLayout("w")!.tree)).toContain('"b"');
		expect(getLayout("w")!.tree).not.toEqual(tree());
	});

	test("does nothing without a layout", () => {
		host.worktree = "none";
		splitTab("a", "right");
		expect(getLayout("none")).toBeUndefined();
	});
});

describe("what closing a chip shows next", () => {
	const look = { shownId: "a", closing: false, closingIds: [] as string[] };
	test("with several groups, a closed shown tab gives way to its group's most recently used; not while closing several", () => {
		expect(afterCloseTarget(["a", "b", "c", "d"], "a", look, false)).toEqual({ show: "b", focus: "b" });
		expect(afterCloseTarget(["a", "b", "c", "d"], "a", look, true)).toEqual({ show: "b", focus: "b" });
	});
	test("another chip closing keeps the shown one, a closing chip does nothing", () => {
		expect(afterCloseTarget(["a", "b"], "b", look, false)).toEqual({ show: null, focus: "a" });
		expect(afterCloseTarget(["a", "b"], "b", { ...look, closing: true }, false)).toBeNull();
	});
});

describe("a chip's tiling menu entries", () => {
	const store = () => ({ getState: () => ({ files: {}, diffs: {}, commitDiffs: {} }), showSession: mock(() => {}), closeTerminal: mock(() => Promise.resolve()) });
	const run = (name: string, session: string, shownId = "a") => {
		const s = store();
		const onRename = mock(() => {});
		host.show = mock(() => {});
		chooseTilingTabItem(s as never, name, { id: session, ids: ["a", "b", "c", "d"], shownId, closingIds: [], onRename });
		return { s, onRename };
	};

	test("rename asks to rename, pin and unpin toggle the pin", () => {
		expect(run("rename", "a").onRename).toHaveBeenCalledTimes(1);
		run("pin", "b");
		expect(tabMenuItems("b").at(-1)!.id).toBe("tiling:unpin");
		run("unpin", "b");
		expect(tabMenuItems("b").at(-1)!.id).toBe("tiling:pin");
	});

	test("split right moves the tab to a new group", () => {
		run("split-right", "b");
		expect(getLayout("w")!.tree).not.toEqual(tree());
	});

	test("close others closes the others of the pane, and shows this tab first", () => {
		const { s } = run("close-others", "a");
		expect(s.closeTerminal.mock.calls.map(c => (c as unknown[])[0])).toEqual(["b", "c"]);
		expect(s.showSession).not.toHaveBeenCalled();
	});

	test("close pane closes all of its tabs", () => {
		const { s } = run("close-pane", "d", "d");
		expect(s.closeTerminal.mock.calls.map(c => (c as unknown[])[0])).toEqual(["d"]);
	});

	test("an unknown entry does nothing", () => {
		const { s, onRename } = run("constructor", "a");
		expect(s.closeTerminal).not.toHaveBeenCalled();
		expect(onRename).not.toHaveBeenCalled();
	});
});

// A page stand-in: just what the drag reads and listens to.
type Handler = (event: never) => void;
interface Listeners { add: Map<string, Set<Handler>> }
const makeTarget = (): Listeners & { addEventListener: (t: string, h: Handler) => void; removeEventListener: (t: string, h: Handler) => void; fire: (t: string, e: object) => void } => {
	const add = new Map<string, Set<Handler>>();
	return {
		add,
		addEventListener: (t, h) => void (add.get(t) ?? add.set(t, new Set()).get(t)!).add(h),
		removeEventListener: (t, h) => void add.get(t)?.delete(h),
		fire: (t, e) => add.get(t)?.forEach(h => h(e as never)),
	};
};
const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
const el = (attrs: { strip?: string; pane?: string }, bounds: ReturnType<typeof box>, chips: unknown[] = []) => {
	const self: Record<string, unknown> = {
		dataset: attrs,
		getBoundingClientRect: () => bounds,
		querySelectorAll: () => chips,
	};
	self.closest = (selector: string) => ((selector === "[data-strip]" && attrs.strip) || (selector === "[data-pane]" && attrs.pane) ? self : null);
	return self;
};
describe("dragging a tab on a stand-in page", () => {
	const press = (button = 0, x = 0, y = 0) => ({ button, clientX: x, clientY: y }) as unknown as ReactPointerEvent;
	const pointer = (x: number, y: number) => ({ clientX: x, clientY: y });
	beforeEach(() => {
		doc.add.clear();
		win.clicks = [];
		win.addEventListener = (type, h) => void (type === "click" && win.clicks.push(h));
	});

	test("finds a strip with the insertion index, a pane with its zone, or nothing", () => {
		under = el({ strip: "g1" }, box(0, 0, 100, 20), [{ getBoundingClientRect: () => box(0, 0, 40, 20) }, { getBoundingClientRect: () => box(40, 0, 40, 20) }]);
		expect(targetAt(70, 10)).toMatchObject({ kind: "strip", group: "g1", index: 2 });
		under = el({ strip: "g1" }, box(10, 0, 100, 20));
		expect(targetAt(5, 5)).toEqual({ kind: "strip", group: "g1", index: 0, bar: { left: 9, top: 0, width: 2, height: 20 } });
		under = el({ pane: "g2" }, box(0, 0, 100, 100));
		expect(targetAt(50, 50)).toMatchObject({ kind: "pane", group: "g2", zone: "center" });
		expect(targetAt(2, 50)).toMatchObject({ kind: "pane", zone: "left" });
		under = el({ pane: "g2" }, box(0, 0, 0, 0));
		expect(targetAt(1, 1)).toBeNull();
		under = el({}, box(0, 0, 1, 1));
		expect(targetAt(1, 1)).toBeNull();
		under = null;
		expect(targetAt(1, 1)).toBeNull();
	});

	const listeners = (type: string) => doc.add.get(type)?.size ?? 0;

	test("a press that did not move taps on release", () => {
		const taps: string[] = [];
		beginDrag(press(), "a", "A", () => void taps.push("tap"));
		expect(listeners("pointerup")).toBe(1);
		doc.fire("pointermove", pointer(3, 3));
		doc.fire("pointerup", pointer(3, 3));
		expect(taps).toEqual(["tap"]);
		expect(listeners("pointerup")).toBe(0);
		expect(doc.body.style.userSelect).toBe("");
	});

	test("another button, or a drag already going, starts nothing", () => {
		beginDrag(press(2), "a", "A");
		expect(listeners("pointerup")).toBe(0);
		beginDrag(press(), "a", "A");
		doc.fire("pointermove", pointer(50, 50));
		// A drag is going: a second press starts nothing.
		beginDrag(press(), "b", "B");
		expect(listeners("pointerup")).toBe(1);
		doc.fire("pointercancel", {});
		expect(listeners("pointerup")).toBe(0);
	});

	test("past a few pixels it is a drag: a drop on a strip moves the tab, and the click after it is swallowed", () => {
		const taps: string[] = [];
		beginDrag(press(), "d", "D", () => void taps.push("tap"));
		under = el({ strip: "g1" }, box(0, 0, 100, 20), [{ getBoundingClientRect: () => box(0, 0, 40, 20) }]);
		doc.fire("pointermove", pointer(50, 10));
		expect(doc.body.style.userSelect).toBe("none");
		doc.fire("pointerup", pointer(50, 10));
		expect(taps).toEqual([]);
		expect(win.clicks.length).toBe(1);
		expect(getLayout("w")!.tree).not.toEqual(tree());
	});

	test("Escape cancels the drag: nothing drops, and no tap", () => {
		const taps: string[] = [];
		const prevented: string[] = [];
		beginDrag(press(), "d", "D", () => void taps.push("tap"));
		under = el({ strip: "g1" }, box(0, 0, 100, 20), [{ getBoundingClientRect: () => box(0, 0, 40, 20) }]);
		doc.fire("pointermove", pointer(50, 10));
		doc.fire("keydown", { key: "a", preventDefault: () => void prevented.push("a"), stopPropagation: () => {} });
		doc.fire("keydown", { key: "Escape", preventDefault: () => void prevented.push("esc"), stopPropagation: () => {} });
		doc.fire("pointermove", pointer(60, 10));
		doc.fire("pointerup", pointer(60, 10));
		expect(prevented).toEqual(["esc"]);
		expect(taps).toEqual([]);
		expect(getLayout("w")!.tree).toEqual(tree());
	});
});

/** A key press as a terminal's key handler reads it. */
const event = (init: object) => ({ type: "keydown", key: "", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, preventDefault: mock(() => {}), ...init });

describe("the keys of a terminal, that the app keeps for itself", () => {
	const state = { preferences: { shortcuts: {} } };
	test("Ctrl+PageDown and Ctrl+PageUp step the session, and other keys are not taken", () => {
		const store = { getState: () => state, stepSession: mock((_id: string, _by: number) => {}) };
		expect(handleSessionKey(store as never, "a", event({ key: "PageDown", ctrlKey: true }) as never, false)).toBe(true);
		expect(handleSessionKey(store as never, "a", event({ key: "PageUp", ctrlKey: true }) as never, false)).toBe(true);
		expect(store.stepSession.mock.calls).toEqual([["a", 1], ["a", -1]]);
		expect(handleSessionKey(store as never, "a", event({ key: "x" }) as never, false)).toBe(false);
	});

	test("Shift+Enter sends a new line to the program instead of Enter", () => {
		const sent: string[] = [];
		const terminal = { input: (t: string) => void sent.push(t) };
		const enter = event({ key: "Enter", shiftKey: true });
		expect(handleNewLineKey(terminal as never, enter as never)).toBe(true);
		expect(enter.preventDefault).toHaveBeenCalled();
		expect(sent).toEqual(["\x1b\r"]);
		expect(handleNewLineKey(terminal as never, event({ key: "Enter" }) as never)).toBe(false);
	});

	test("Ctrl+Shift+C copies the selection and Ctrl+Shift+V pastes, other keys are the program's", async () => {
		const copied: string[] = [];
		const pasted: string[] = [];
		const store = { getState: () => ({ preferences: { terminalCtrlCopyPaste: false } }), copyText: (t: string) => void copied.push(t), pasteText: () => Promise.resolve("text") };
		const terminal = { hasSelection: () => true, getSelection: () => "sel", paste: (t: string) => void pasted.push(t) };
		expect(handleClipboardKey(store as never, terminal as never, event({ key: "C", ctrlKey: true, shiftKey: true }) as never, false)).toBe(true);
		expect(handleClipboardKey(store as never, terminal as never, event({ key: "V", ctrlKey: true, shiftKey: true }) as never, false)).toBe(true);
		await Bun.sleep(0);
		expect(copied).toEqual(["sel"]);
		expect(pasted).toEqual(["text"]);
		expect(handleClipboardKey(store as never, { ...terminal, hasSelection: () => false } as never, event({ key: "c", ctrlKey: true, shiftKey: true }) as never, false)).toBe(true);
		expect(copied).toEqual(["sel"]);
		expect(handleClipboardKey(store as never, terminal as never, event({ key: "a" }) as never, false)).toBe(false);
	});
});

describe("Ctrl+C and Ctrl+V in a terminal (issue 901)", () => {
	const scene = ({ on = true, selected = "", clipboard = null as string | null } = {}) => {
		const did: string[] = [];
		const element = new EventTarget();
		const store = { getState: () => ({ preferences: { terminalCtrlCopyPaste: on } }), copyText: (t: string) => void did.push(`copy ${t}`), pasteText: () => Promise.resolve(clipboard) };
		const terminal = {
			element, hasSelection: () => selected !== "", getSelection: () => selected,
			clearSelection: () => { selected = ""; did.push("clear"); },
			paste: (t: string) => void did.push(`paste ${t}`), input: (t: string) => void did.push(`input ${JSON.stringify(t)}`),
		};
		const press = (key: string, more = {}, mac = false) => handleClipboardKey(store as never, terminal as never, event({ key, ctrlKey: true, ...more }) as never, mac);
		return { did, press, letGo: (how = "keyup") => element.dispatchEvent(new Event(how)), select: (text: string) => { selected = text; } };
	};

	test("off, both are the program's, also with a selection", async () => {
		const { did, press } = scene({ on: false, selected: "sel", clipboard: "clip" });
		expect([press("c"), press("v")]).toEqual([false, false]);
		await Bun.sleep(0);
		expect(did).toEqual([]);
	});

	test("on, Ctrl+C copies a selection, held down too, and once let go the next one is the program's", () => {
		const { did, press, letGo } = scene({ selected: "sel" });
		expect([press("c"), press("c")]).toEqual([true, true]);
		expect(did).toEqual(["copy sel", "copy sel"]);
		letGo();
		expect(press("c")).toBe(false);
		expect(did.filter(what => what.startsWith("copy"))).toHaveLength(2);
	});

	test("a program that draws over the selected text while the key is down is stopped by the next Ctrl+C", () => {
		const { press, letGo, select } = scene({ selected: "12%" });
		expect(press("c")).toBe(true);
		select("13%");
		letGo();
		expect(press("c")).toBe(false);
	});

	test("when the keyboard leaves before the key is let go, a later selection is not cleared by it", () => {
		const { did, press, letGo, select } = scene({ selected: "sel" });
		expect(press("c")).toBe(true);
		letGo("focusout");
		select("later");
		letGo();
		expect(did).toEqual(["copy sel", "clear"]);
		expect(press("c")).toBe(true);
	});

	test("on, Ctrl+V pastes text, and with none the program gets the key", async () => {
		const text = scene({ clipboard: "clip" });
		expect(text.press("v")).toBe(true);
		const image = scene({ clipboard: null });
		expect(image.press("v")).toBe(true);
		await Bun.sleep(0);
		expect(text.did).toEqual(["paste clip"]);
		expect(image.did).toEqual(['input "\\u0016"']);
	});

	test("on or off, Ctrl+Shift+C and Ctrl+Shift+V copy and paste, keep the selection, and send the program nothing", async () => {
		for (const on of [true, false]) {
			const { did, press, letGo } = scene({ on, selected: "sel", clipboard: "clip" });
			expect([press("C", { shiftKey: true }), press("V", { shiftKey: true })]).toEqual([true, true]);
			await Bun.sleep(0);
			letGo();
			expect(did).toEqual(["copy sel", "paste clip"]);
		}
	});

	test("on macOS the setting does nothing", () => {
		const { press } = scene({ selected: "sel" });
		expect([press("c", {}, true), press("v", {}, true)]).toEqual([false, false]);
	});
});

describe("what a pane's menu does", () => {
	const services = () => {
		const copied: string[] = [];
		const pasted: string[] = [];
		const terminal = () => Promise.resolve({ getSelection: () => "sel", paste: (t: string) => void pasted.push(t) });
		return { copied, pasted, terminal, store: { copyText: (t: string) => void copied.push(t), pasteText: () => Promise.resolve("clip") } };
	};

	test("Copy copies the selection and Paste pastes the clipboard, once the terminal is there", async () => {
		const { copied, pasted, terminal, store } = services();
		choosePaneMenuItem("copy", store, terminal);
		choosePaneMenuItem("paste", store, terminal);
		choosePaneMenuItem("paste", store, () => Promise.resolve(null));
		await Bun.sleep(0);
		expect(copied).toEqual(["sel"]);
		expect(pasted).toEqual(["clip"]);
	});

	test("Expand toggles the focused pane, Equalize evens the sizes, the other names do nothing", () => {
		const { terminal, store } = services();
		choosePaneMenuItem("expand", store, terminal);
		expect(isExpanded()).toBe(true);
		choosePaneMenuItem("expand", store, terminal);
		expect(isExpanded()).toBe(false);
		choosePaneMenuItem("equalize", store, terminal);
		choosePaneMenuItem("pane-right", store, terminal);
		choosePaneMenuItem("pane-down", store, terminal);
		choosePaneMenuItem("nothing", store, terminal);
		expect(getLayout("w")!.tree).toEqual(tree());
	});
});

describe("the layout that follows the sessions", () => {
	test("a worktree without one gets a single group showing the shown session, or the first", () => {
		const first = layoutFollowing(undefined, ["x", "y"], "y");
		expect(leaves(first.tree).map(l => [l.tabs, l.active])).toEqual([[["x", "y"], "y"]]);
		expect(leaves(layoutFollowing(undefined, ["x", "y"], "gone").tree)[0]!.active).toBe("x");
		expect(leaves(layoutFollowing(undefined, [], "gone").tree)[0]!.active).toBe("");
	});

	test("a known one is kept as it is while the sessions are the same, and loses a closed session", () => {
		const known = twoGroups();
		expect(layoutFollowing(known, ["a", "b", "c", "d"], "a")).toBe(known);
		expect(leaves(layoutFollowing(known, ["a", "b", "d"], "a").tree).flatMap(l => l.tabs)).toEqual(["a", "b", "d"]);
		expect(leaves(layoutFollowing(known, ["a", "b", "c", "d", "e"], "e").tree).flatMap(l => l.tabs)).toContain("e");
	});
});

describe("what a chosen entry of a chip's menu does", () => {
	const run = (id: string) => {
		const store = { sleepSession: mock(() => {}), showSession: mock(() => {}), insertChop: mock(() => Promise.resolve()) };
		const onRename = mock(() => {});
		chooseChipMenuItem(store as never, id as never, { session: { id: "a", worktree: "w" } as never, selected: true, ids: ["a", "b"], shownId: "a", closingIds: [], onRename });
		return { store, onRename };
	};
	test("Sleep puts the session to sleep, a tiling entry goes to the tiling, and an unknown entry does nothing", () => {
		expect(run("sleep").store.sleepSession).toHaveBeenCalledWith("a");
		expect(run("tiling:rename").onRename).toHaveBeenCalledTimes(1);
		const none = run("done");
		expect(none.store.insertChop).not.toHaveBeenCalled();
		expect(none.store.sleepSession).not.toHaveBeenCalled();
	});
	test("a chop is inserted into the session, which is shown first unless it is", () => {
		const chosen = run("insert-chop:fix");
		expect(chosen.store.insertChop).toHaveBeenCalledWith("a", "fix");
		expect(chosen.store.showSession).not.toHaveBeenCalled();
	});
});
