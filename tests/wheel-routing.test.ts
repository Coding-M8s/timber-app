import { describe, expect, test } from "bun:test";
import { crossedDialog, engineScrolls, heldPanels, type Latch, moveEndsTurn, routeWheels, type WheelBox, type WheelScene, type WheelTurn, wheelScrolls } from "../src/mainview/wheel-routing";

/**
 * Which panel one wheel event scrolls (issue 889), without a window: the one
 * under the pointer, else the one in focus, only inside an open dialog, and
 * never past a panel at its end. See src/mainview/wheel-routing.ts.
 */

interface Box extends WheelBox {
	readonly name: string;
	readonly parentElement: Box | null;
	readonly overflowX: string;
	readonly overflowY: string;
	readonly classes: string[];
	readonly rect: { left: number; top: number; right: number; bottom: number };
	readonly children: Box[];
	scrollTop: number;
	scrollLeft: number;
}

interface BoxSpec {
	/** Scrolls up and down, with more than it shows. */
	scrollsY?: boolean;
	/** Scrolls sideways, with more than it shows. */
	scrollsX?: boolean;
	/** `overflow-y: auto` with nothing more to show. */
	fits?: boolean;
	/** How much taller than it shows a box that fits measures, as at a zoom that is not whole. */
	over?: number;
	classes?: string[];
	rect?: { left: number; top: number; right: number; bottom: number };
}

function box(name: string, parent: Box | null, spec: BoxSpec = {}): Box {
	const made: Box = {
		name,
		parentElement: parent,
		overflowY: spec.scrollsY || spec.fits ? "auto" : "visible",
		overflowX: spec.scrollsX ? "auto" : "visible",
		classes: spec.classes ?? [],
		rect: spec.rect ?? { left: 0, top: 0, right: 1000, bottom: 600 },
		children: [],
		scrollTop: 0,
		scrollLeft: 0,
		scrollHeight: spec.scrollsY ? 900 : 100 + (spec.over ?? 0),
		clientHeight: 100,
		scrollWidth: spec.scrollsX ? 900 : 100,
		clientWidth: 100,
		matches: selectors => (spec.classes ?? []).includes(selectors === ".xterm" ? "xterm" : selectors === "input[type=number]" ? "number" : ""),
		getBoundingClientRect: () => made.rect,
	};
	parent?.children.push(made);
	return made;
}

/** Every box under `root`, in page order. */
function descendants(root: Box): Box[] {
	return root.children.flatMap(child => [child, ...descendants(child)]);
}

function scene(over: Partial<WheelScene<Box>> = {}): WheelScene<Box> {
	return {
		dialog: null,
		focused: null,
		latched: { x: null, y: null },
		overflow: (element, axis) => (axis === "y" ? element.overflowY : element.overflowX),
		firstIn: (dialog, scrolls) => [dialog, ...descendants(dialog)].find(scrolls) ?? null,
		...over,
	};
}

function turn(target: Box | null, over: Partial<WheelTurn<Box>> = {}): WheelTurn<Box> {
	return { target, clientX: 500, clientY: 300, deltaX: 0, deltaY: 100, deltaMode: 0, shiftKey: false, ...over };
}

/** What scrolled, by name, and by how much. */
function scrolled(turnOf: WheelTurn<Box>, sceneOf: WheelScene<Box>) {
	return wheelScrolls(turnOf, sceneOf).map(({ panel, left, top }) => ({ panel: panel.name, left, top }));
}

/** The window: a sidebar list beside a workspace with a terminal, and a Settings dialog with its section list and content. */
function window() {
	const root = box("root", null);
	const sidebar = box("sidebar", root, { scrollsY: true });
	const row = box("row", sidebar);
	const header = box("header", root);
	const workspace = box("workspace", root);
	const terminal = box("terminal", workspace, { classes: ["xterm"] });
	const terminalInput = box("terminal-input", terminal);
	const settings = box("settings", root, { rect: { left: 16, top: 24, right: 984, bottom: 576 } });
	const close = box("close", settings);
	const nav = box("nav", settings, { scrollsY: true });
	const navItem = box("nav-item", nav);
	const content = box("content", settings, { scrollsY: true });
	const field = box("field", content);
	const code = box("code", content, { scrollsX: true });
	const codeLine = box("code-line", code);
	return { root, sidebar, row, header, workspace, terminal, terminalInput, settings, close, nav, navItem, content, field, code, codeLine };
}

describe("with no dialog open", () => {
	test("the panel under the pointer scrolls, even while another has the keyboard", () => {
		const page = window();
		expect(scrolled(turn(page.row), scene({ focused: page.terminalInput }))).toEqual([{ panel: "sidebar", left: 0, top: 100 }]);
	});

	test("the nearest panel that scrolls in that direction takes it, even at its end: a sideways panel lets an up and down wheel through", () => {
		const page = window();
		expect(scrolled(turn(page.codeLine), scene())).toEqual([{ panel: "content", left: 0, top: 100 }]);
		expect(scrolled(turn(page.codeLine, { deltaX: 30, deltaY: 0 }), scene())).toEqual([{ panel: "code", left: 30, top: 0 }]);
	});

	test("a box set to scroll with nothing more to show does not take the wheel", () => {
		const root = box("root", null);
		const outer = box("outer", root, { scrollsY: true });
		const inner = box("inner", outer, { fits: true });
		expect(scrolled(turn(inner), scene())).toEqual([{ panel: "outer", left: 0, top: 100 }]);
	});

	test("a box a pixel taller than it shows, as at a zoom that is not whole, does not take the wheel", () => {
		const root = box("root", null);
		const outer = box("outer", root, { scrollsY: true });
		const rounded = box("rounded", outer, { fits: true, over: 1 });
		const taller = box("taller", outer, { fits: true, over: 2 });
		expect(scrolled(turn(rounded), scene())).toEqual([{ panel: "outer", left: 0, top: 100 }]);
		expect(scrolled(turn(taller), scene())).toEqual([{ panel: "taller", left: 0, top: 100 }]);
	});

	test("over something that cannot scroll, the panel in focus scrolls", () => {
		const page = window();
		expect(scrolled(turn(page.header), scene({ focused: page.row }))).toEqual([{ panel: "sidebar", left: 0, top: 100 }]);
		expect(scrolled(turn(page.header), scene())).toEqual([]);
	});

	test("a terminal takes the wheel itself: one it left alone moves nothing else, whatever has the focus", () => {
		const page = window();
		expect(scrolled(turn(page.terminalInput), scene({ focused: page.row }))).toEqual([]);
		expect(scrolled(turn(page.header), scene({ focused: page.terminalInput }))).toEqual([]);
	});

	test("a turn of the wheel keeps the panel it started on, even with another under the pointer now", () => {
		const page = window();
		const going = scene({ latched: { x: null, y: page.sidebar } });
		expect(scrolled(turn(page.codeLine), going)).toEqual([{ panel: "sidebar", left: 0, top: 100 }]);
	});
});

describe("left to the engine (issue 902)", () => {
	/*
	 * WebKitGTK can draw a panel a script scrolled at its old place while the
	 * pointer acts on the new one, so the window steps in only where the
	 * engine would pick another panel, or none.
	 */
	test("with no dialog open, the panel under the pointer that can move that way is the engine's to scroll, whatever has the keyboard", () => {
		const page = window();
		expect(engineScrolls(turn(page.row), scene())).toBe(true);
		expect(engineScrolls(turn(page.row), scene({ focused: page.terminalInput }))).toBe(true);
		page.sidebar.scrollTop = 400;
		expect(engineScrolls(turn(page.row, { deltaY: -100 }), scene())).toBe(true);
	});

	test("a wheel in both directions is the engine's only when each panel can move its way", () => {
		const page = window();
		expect(engineScrolls(turn(page.codeLine, { deltaX: 20, deltaY: 50 }), scene())).toBe(true);
		page.code.scrollLeft = 800;
		expect(engineScrolls(turn(page.codeLine, { deltaX: 20, deltaY: 50 }), scene())).toBe(false);
	});

	test("a wheel with sideways drift over a vertical-only panel stays the engine's (issue 948)", () => {
		const page = window();
		expect(engineScrolls(turn(page.row, { deltaX: 2, deltaY: 50 }), scene())).toBe(true);
		expect(engineScrolls(turn(page.row, { deltaX: -1, deltaY: 50 }), scene())).toBe(true);
		// Pure sideways drift over a vertical-only panel moves nothing and stays held by the window.
		expect(engineScrolls(turn(page.row, { deltaX: 10, deltaY: 0 }), scene())).toBe(false);
		// Symmetric for a horizontal-only panel with vertical drift.
		const root = box("root", null);
		const wide = box("wide", root, { scrollsX: true });
		expect(engineScrolls(turn(wide, { deltaX: 20, deltaY: 2 }), scene())).toBe(true);
	});

	test("sideways drift over a vertical-only panel does not fall back to a focused or dialog sideways panel (issue 948)", () => {
		const page = window();
		const focusedSideways = scene({ focused: page.codeLine });
		expect(scrolled(turn(page.row, { deltaX: 2, deltaY: 50 }), focusedSideways)).toEqual([{ panel: "sidebar", left: 0, top: 50 }]);
		expect(engineScrolls(turn(page.row, { deltaX: 2, deltaY: 50 }), focusedSideways)).toBe(true);
		// Same inside a dialog: scrolling the vertical nav with sideways drift never scrolls a code block in the content.
		expect(scrolled(turn(page.navItem, { deltaX: 2, deltaY: 50 }), scene({ dialog: page.settings, focused: page.codeLine }))).toEqual([{ panel: "nav", left: 0, top: 50 }]);
		expect(scrolled(turn(page.navItem, { deltaX: 2, deltaY: 50 }), scene({ dialog: page.settings, focused: page.navItem }))).toEqual([{ panel: "nav", left: 0, top: 50 }]);
	});

	test("a panel at its end keeps the wheel, so the window holds it there", () => {
		const page = window();
		expect(engineScrolls(turn(page.row, { deltaY: -100 }), scene())).toBe(false);
		page.sidebar.scrollTop = 800;
		expect(engineScrolls(turn(page.row), scene())).toBe(false);
	});

	test("the window scrolls over something that cannot scroll, over a terminal, and for a turn another panel holds", () => {
		const page = window();
		expect(engineScrolls(turn(page.header), scene({ focused: page.row }))).toBe(false);
		expect(engineScrolls(turn(page.terminalInput), scene())).toBe(false);
		expect(engineScrolls(turn(page.codeLine), scene({ latched: { x: null, y: page.sidebar } }))).toBe(false);
		expect(engineScrolls(turn(null), scene())).toBe(false);
	});
});

describe("left to the engine in a dialog (issue 1153)", () => {
	test("the panel under the pointer that can move that way is the engine's to scroll, whatever has the keyboard", () => {
		const page = window();
		const open = scene({ dialog: page.settings, focused: page.navItem });
		expect(engineScrolls(turn(page.navItem), open)).toBe(true);
		expect(engineScrolls(turn(page.field), open)).toBe(true);
		expect(engineScrolls(turn(page.codeLine, { deltaX: 20, deltaY: 50 }), open)).toBe(true);
		expect(engineScrolls(turn(page.navItem, { deltaX: 2, deltaY: 50 }), open)).toBe(true);
	});

	test("the window keeps the dimmed window, what is outside the dialog, a panel at its end, and a turn another panel holds", () => {
		const page = window();
		const open = scene({ dialog: page.settings, focused: page.field });
		expect(engineScrolls(turn(page.settings, { clientX: 6 }), open)).toBe(false);
		expect(engineScrolls(turn(page.row), open)).toBe(false);
		expect(engineScrolls(turn(page.close), open)).toBe(false);
		expect(engineScrolls(turn(page.field), scene({ dialog: page.settings, latched: { x: null, y: page.nav } }))).toBe(false);
		page.content.scrollTop = 800;
		expect(engineScrolls(turn(page.field), open)).toBe(false);
	});

	test("the window keeps a wheel over a number field with the keyboard, whose number the engine would change", () => {
		const page = window();
		const number = box("number", page.content, { classes: ["number"] });
		expect(engineScrolls(turn(number), scene({ dialog: page.settings, focused: number }))).toBe(false);
		// Without the keyboard, the engine leaves its number alone.
		expect(engineScrolls(turn(number), scene({ dialog: page.settings, focused: page.field }))).toBe(true);
		expect(scrolled(turn(number), scene({ dialog: page.settings, focused: number }))).toEqual([{ panel: "content", left: 0, top: 100 }]);
	});

	test("a dialog inside a panel that scrolls never passes the wheel on to it", () => {
		const root = box("root", null);
		const behind = box("behind", root, { scrollsY: true });
		const dialog = box("dialog", behind);
		const field = box("field", dialog);
		expect(engineScrolls(turn(field), scene({ dialog }))).toBe(false);
		expect(scrolled(turn(field), scene({ dialog }))).toEqual([]);
	});
});

describe("with a dialog open", () => {
	test("over the section list or the content, that one scrolls", () => {
		const page = window();
		const open = scene({ dialog: page.settings, focused: page.navItem });
		expect(scrolled(turn(page.navItem), open)).toEqual([{ panel: "nav", left: 0, top: 100 }]);
		expect(scrolled(turn(page.field), open)).toEqual([{ panel: "content", left: 0, top: 100 }]);
	});

	test("over the dimmed window, the area in focus scrolls, never the sidebar", () => {
		const page = window();
		// The backdrop is the dialog's own: the event names the dialog, at a point outside its box.
		const backdrop = turn(page.settings, { clientX: 6, clientY: 300 });
		expect(scrolled(backdrop, scene({ dialog: page.settings, focused: page.navItem }))).toEqual([{ panel: "nav", left: 0, top: 100 }]);
		expect(scrolled(backdrop, scene({ dialog: page.settings, focused: page.field }))).toEqual([{ panel: "content", left: 0, top: 100 }]);
	});

	test("an element outside the dialog is never scrolled, whatever the engine names or held", () => {
		const page = window();
		expect(scrolled(turn(page.row), scene({ dialog: page.settings, focused: page.field }))).toEqual([{ panel: "content", left: 0, top: 100 }]);
		expect(scrolled(turn(page.row), scene({ dialog: page.settings, focused: page.field, latched: { x: null, y: page.sidebar } }))).toEqual([{ panel: "content", left: 0, top: 100 }]);
	});

	test("with the focus on nothing that scrolls, or outside the dialog, the dialog's first panel that scrolls takes it", () => {
		const page = window();
		const backdrop = turn(page.settings, { clientX: 6, clientY: 300 });
		expect(scrolled(backdrop, scene({ dialog: page.settings, focused: page.close }))).toEqual([{ panel: "nav", left: 0, top: 100 }]);
		expect(scrolled(backdrop, scene({ dialog: page.settings, focused: page.row }))).toEqual([{ panel: "nav", left: 0, top: 100 }]);
		expect(scrolled(turn(page.close), scene({ dialog: page.settings, focused: null }))).toEqual([{ panel: "nav", left: 0, top: 100 }]);
	});

	test("a dialog that scrolls as a whole takes the wheel over itself and over the dimmed window", () => {
		const root = box("root", null);
		box("sidebar", root, { scrollsY: true });
		const dialog = box("dialog", root, { scrollsY: true, rect: { left: 240, top: 24, right: 760, bottom: 576 } });
		const field = box("field", dialog);
		expect(scrolled(turn(field), scene({ dialog }))).toEqual([{ panel: "dialog", left: 0, top: 100 }]);
		expect(scrolled(turn(dialog, { clientX: 6 }), scene({ dialog, focused: field }))).toEqual([{ panel: "dialog", left: 0, top: 100 }]);
	});
});

describe("how far", () => {
	test("Shift turns an up and down wheel sideways", () => {
		const page = window();
		expect(scrolled(turn(page.codeLine, { shiftKey: true }), scene())).toEqual([{ panel: "code", left: 100, top: 0 }]);
	});

	test("a wheel that counts in lines moves 40 pixels a line", () => {
		const page = window();
		expect(scrolled(turn(page.row, { deltaY: 3, deltaMode: 1 }), scene())).toEqual([{ panel: "sidebar", left: 0, top: 120 }]);
	});

	test("a wheel that counts in pages moves the panel's own height a page", () => {
		const page = window();
		expect(scrolled(turn(page.row, { deltaY: 1, deltaMode: 2 }), scene())).toEqual([{ panel: "sidebar", left: 0, top: 100 }]);
	});

	test("a wheel in both directions scrolls each panel in its own", () => {
		const page = window();
		expect(scrolled(turn(page.codeLine, { deltaX: 20, deltaY: 50 }), scene())).toEqual([
			{ panel: "content", left: 0, top: 50 },
			{ panel: "code", left: 20, top: 0 },
		]);
		const both = box("both", null, { scrollsX: true, scrollsY: true });
		expect(scrolled(turn(both, { deltaX: 20, deltaY: 50 }), scene())).toEqual([{ panel: "both", left: 20, top: 50 }]);
	});
});

describe("a turn of the wheel", () => {
	const panel = (name: string, isConnected = true) => ({ name, isConnected });
	const sidebar = panel("sidebar");
	const latch = (over: Partial<Latch<{ name: string; isConnected: boolean }>> = {}): Latch<{ name: string; isConnected: boolean }> => ({
		x: null,
		y: sidebar,
		dialog: null,
		at: 1000,
		pointer: { x: 50, y: 300 },
		crossed: false,
		...over,
	});

	test("keeps its panel while the next event comes within 200 milliseconds", () => {
		expect(heldPanels(latch(), null, 1150)).toEqual({ x: null, y: sidebar });
		expect(heldPanels(latch(), null, 1201)).toEqual({ x: null, y: null });
		expect(heldPanels(null, null, 1000)).toEqual({ x: null, y: null });
	});

	test("ends when a dialog opens or closes, or its panel leaves the page", () => {
		const settings = panel("settings");
		expect(heldPanels(latch(), settings, 1050)).toEqual({ x: null, y: null });
		expect(heldPanels(latch({ dialog: settings }), null, 1050)).toEqual({ x: null, y: null });
		expect(heldPanels(latch({ y: panel("gone", false) }), null, 1050)).toEqual({ x: null, y: null });
	});

	test("crosses a dialog that opens while it goes on, for 600 milliseconds after its last event, and not one that closes", () => {
		const settings = panel("settings");
		const confirm = panel("confirm");
		expect(crossedDialog(latch(), settings, 1600)).toBe(true);
		expect(crossedDialog(latch(), settings, 1601)).toBe(false);
		expect(crossedDialog(latch({ dialog: settings }), confirm, 1050)).toBe(true);
		expect(crossedDialog(latch({ dialog: settings }), settings, 1050)).toBe(false);
		expect(crossedDialog(latch({ dialog: settings, crossed: true }), settings, 1600)).toBe(true);
		expect(crossedDialog(latch({ dialog: settings, crossed: true }), null, 1050)).toBe(false);
		expect(crossedDialog(null, settings, 1000)).toBe(false);
	});

	test("ends when the pointer moves elsewhere, not when the engine says it moved where it stands", () => {
		expect(moveEndsTurn(latch(), { x: 50, y: 300 })).toBe(false);
		expect(moveEndsTurn(latch(), { x: 51, y: 300 })).toBe(true);
		expect(moveEndsTurn(null, { x: 51, y: 300 })).toBe(false);
	});
});

describe("the window's wheel listener", () => {
	/** An element as the listener reads it, that keeps whole pixels as WebKit does and stops at its ends. */
	interface FakeElement {
		parentElement: FakeElement | null;
		isConnected: boolean;
		scrollTop: number;
		scrollLeft: number;
		scrollHeight: number;
		scrollWidth: number;
		clientHeight: number;
		clientWidth: number;
		overflowX: string;
		overflowY: string;
		scrollCalls: { left: number; top: number }[];
		matches(selectors: string): boolean;
		closest(selectors: string): FakeElement | null;
		querySelectorAll(selectors: string): FakeElement[];
		getBoundingClientRect(): { left: number; top: number; right: number; bottom: number };
		scrollBy(options: { left: number; top: number }): void;
	}

	function element(parent: FakeElement | null, scrolling: boolean, sideways = false): FakeElement {
		const made: FakeElement = {
			parentElement: parent,
			isConnected: true,
			scrollTop: 0,
			scrollLeft: 0,
			scrollHeight: scrolling ? 900 : 100,
			scrollWidth: sideways ? 900 : 100,
			clientHeight: 100,
			clientWidth: 100,
			overflowX: sideways ? "auto" : "visible",
			overflowY: scrolling ? "auto" : "visible",
			scrollCalls: [],
			matches: () => false,
			closest: () => null,
			querySelectorAll: () => [],
			getBoundingClientRect: () => ({ left: 0, top: 0, right: 1000, bottom: 600 }),
			scrollBy: ({ left, top }) => {
				made.scrollCalls.push({ left, top });
				made.scrollLeft = Math.min(Math.max(made.scrollLeft + Math.trunc(left), 0), made.scrollWidth - made.clientWidth);
				made.scrollTop = Math.min(Math.max(made.scrollTop + Math.trunc(top), 0), made.scrollHeight - made.clientHeight);
			},
		};
		return made;
	}

	function fakeWindow() {
		const listeners = new Map<string, (event: unknown) => void>();
		const body = element(null, false);
		const fake = {
			document: { activeElement: body, body, querySelectorAll: () => [] },
			getComputedStyle: (box: FakeElement) => ({ overflowY: box.overflowY, overflowX: box.overflowX }),
			addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
			removeEventListener: (type: string) => listeners.delete(type),
		};
		return { window: fake as unknown as Window, listeners, body };
	}

	/** Give the keyboard to an element. */
	function focus(window: Window, element: FakeElement) {
		(window.document as unknown as { activeElement: FakeElement }).activeElement = element;
	}

	function wheelEvent(target: FakeElement, over: Record<string, unknown> = {}) {
		const event = { target, clientX: 50, clientY: 300, deltaX: 0, deltaY: 100, deltaMode: 0, shiftKey: false, ctrlKey: false, cancelable: true, defaultPrevented: false, timeStamp: 1000, cancelled: false, ...over };
		return Object.assign(event, { preventDefault: () => (event.cancelled = true) });
	}

	test("leaves the engine to scroll the panel under the pointer that can move, and holds one at its end, until stopped", () => {
		const { window, listeners, body } = fakeWindow();
		const sidebar = element(body, true);
		const row = element(sidebar, false);
		const stop = routeWheels(window);
		const free = wheelEvent(row);
		listeners.get("wheel")!(free);
		expect(free.cancelled).toBe(false);
		expect(sidebar.scrollTop).toBe(0);
		sidebar.scrollTop = 800;
		const atEnd = wheelEvent(row, { timeStamp: 2000 });
		listeners.get("wheel")!(atEnd);
		expect(atEnd.cancelled).toBe(true);
		expect(sidebar.scrollTop).toBe(800);
		stop();
		expect([...listeners.keys()]).toEqual([]);
	});

	test("cancels the engine's scrolling and scrolls the panel itself where the engine would pick another", () => {
		const { window, listeners, body } = fakeWindow();
		const sidebar = element(body, true);
		const header = element(body, false);
		routeWheels(window);
		focus(window, sidebar);
		const event = wheelEvent(header);
		listeners.get("wheel")!(event);
		expect(event.cancelled).toBe(true);
		expect(sidebar.scrollTop).toBe(100);
	});

	test("leaves alone an event a part cancelled, one with Ctrl, and one that cannot be cancelled", () => {
		const { window, listeners, body } = fakeWindow();
		const sidebar = element(body, true);
		routeWheels(window);
		for (const over of [{ defaultPrevented: true }, { ctrlKey: true }, { cancelable: false }]) {
			const event = wheelEvent(sidebar, over);
			listeners.get("wheel")!(event);
			expect(event.cancelled).toBe(false);
		}
		expect(sidebar.scrollTop).toBe(0);
	});

	test("keeps the panel for the rest of the turn, until the pointer moves elsewhere", () => {
		const { window, listeners, body } = fakeWindow();
		const outer = element(body, true);
		const inner = element(outer, true);
		const innerChild = element(inner, false);
		routeWheels(window);
		// The engine scrolls the panel under the pointer.
		listeners.get("wheel")!(wheelEvent(outer));
		// The list inside came under the pointer as the panel scrolled: the window keeps the wheel on the panel.
		const held = wheelEvent(innerChild, { timeStamp: 1100 });
		listeners.get("wheel")!(held);
		expect(held.cancelled).toBe(true);
		expect([outer.scrollTop, inner.scrollTop]).toEqual([100, 0]);
		// A move the engine reports where the pointer stands keeps the turn; one elsewhere ends it.
		listeners.get("mousemove")!({ clientX: 50, clientY: 300 });
		listeners.get("wheel")!(wheelEvent(innerChild, { timeStamp: 1200 }));
		expect([outer.scrollTop, inner.scrollTop]).toEqual([200, 0]);
		listeners.get("mousemove")!({ clientX: 60, clientY: 300 });
		const fresh = wheelEvent(innerChild, { timeStamp: 1250, clientX: 60 });
		listeners.get("wheel")!(fresh);
		expect(fresh.cancelled).toBe(false);
		expect([outer.scrollTop, inner.scrollTop]).toEqual([200, 0]);
	});

	test("keeps a wheel still turning as a dialog opens until it pauses or the pointer moves (issues 889, 1153)", () => {
		const { window, listeners, body } = fakeWindow();
		const sidebar = element(body, true);
		const dialog = element(body, false);
		const panel = element(dialog, true);
		let open: FakeElement[] = [];
		(window.document as unknown as { querySelectorAll(): FakeElement[] }).querySelectorAll = () => open;
		routeWheels(window);
		const cancelled = (target: FakeElement, timeStamp: number, clientX = 50) => {
			const event = wheelEvent(target, { timeStamp, clientX, deltaY: 10 });
			listeners.get("wheel")!(event);
			return event.cancelled;
		};
		expect(cancelled(sidebar, 1000)).toBe(false);
		open = [dialog];
		expect([cancelled(panel, 1100), cancelled(panel, 1600), cancelled(panel, 2100)]).toEqual([true, true, true]);
		expect([sidebar.scrollTop, panel.scrollTop]).toEqual([0, 30]);
		// After a pause, the engine's again.
		expect(cancelled(panel, 2800)).toBe(false);
		// A dialog closing under the wheel leaves the engine in charge.
		open = [];
		expect(cancelled(sidebar, 2850)).toBe(false);
		// A pointer move ends the engine's tie, so the window lets go at once.
		open = [dialog];
		expect(cancelled(panel, 2900)).toBe(true);
		listeners.get("mousemove")!({ clientX: 60, clientY: 300 });
		expect(cancelled(panel, 2950, 60)).toBe(false);
	});

	test("adds up less than a pixel from a slow touchpad stroke, in an engine that keeps whole pixels", () => {
		const { window, listeners, body } = fakeWindow();
		const panel = element(body, true);
		const header = element(body, false);
		routeWheels(window);
		// Over something that cannot scroll, the panel in focus scrolls: the window moves it.
		focus(window, panel);
		for (let tick = 0; tick < 4; tick += 1) listeners.get("wheel")!(wheelEvent(header, { deltaY: 0.4, timeStamp: 1000 + tick }));
		expect(panel.scrollTop).toBe(1);
	});

	test("leaves 2D touchpad wheels over vertical-only panels to the engine, and cancels without scrollBy at a panel's ends (issue 948)", () => {
		const { window, listeners, body } = fakeWindow();
		const panel = element(body, true);
		const inner = element(panel, true);
		const row = element(panel, false);
		routeWheels(window);
		// Normal vertical swipe with sideways drift stays uncancelled and never calls scrollBy.
		const swipe = wheelEvent(row, { deltaX: 2, deltaY: 50, timeStamp: 1000 });
		listeners.get("wheel")!(swipe);
		expect(swipe.cancelled).toBe(false);
		expect(panel.scrollCalls).toEqual([]);
		// Momentum at the top or bottom cancels to stop chaining, keeps the latch, and does not call scrollBy.
		const atTop = wheelEvent(row, { deltaX: 1, deltaY: -40, timeStamp: 1050 });
		listeners.get("wheel")!(atTop);
		expect(atTop.cancelled).toBe(true);
		expect(panel.scrollCalls).toEqual([]);
		panel.scrollTop = 800;
		const atBottom = wheelEvent(row, { deltaX: -1, deltaY: 40, timeStamp: 1100 });
		listeners.get("wheel")!(atBottom);
		expect(atBottom.cancelled).toBe(true);
		expect(panel.scrollCalls).toEqual([]);
		// Still latched to panel at its bottom, so an inner scroller under the pointer does not steal the momentum.
		const overInner = wheelEvent(inner, { deltaX: 0, deltaY: 40, timeStamp: 1150 });
		listeners.get("wheel")!(overInner);
		expect(overInner.cancelled).toBe(true);
		expect(panel.scrollCalls).toEqual([]);
		expect(inner.scrollCalls).toEqual([]);
		// When one axis is at its end on a two-axis panel and the other can move, scrollBy moves only the axis that can move.
		const both = element(body, true, true);
		both.scrollLeft = 800;
		const corner = wheelEvent(both, { deltaX: 20, deltaY: 50, timeStamp: 2000 });
		listeners.get("wheel")!(corner);
		expect(corner.cancelled).toBe(true);
		expect(both.scrollCalls).toEqual([{ left: 0, top: 50 }]);
	});
});
