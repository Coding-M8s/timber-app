import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { DragState } from "../src/phone/move-drag";
import { LIST_CHANGED, MOVE_OFFLINE, type Movable, type MoveCall, type ShownList, structureKey } from "../src/phone/moves";
import { PRESS_MS, type PressTarget } from "../src/phone/press";
import { type PressTouch, createPressTouch } from "../src/phone/press-touch";
import { DEFAULT_ROW_ARRANGEMENT } from "../src/shared/row-sort";
import type { Repository } from "../src/shared/model";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";

/*
 * The page's side of a press and hold (issues 912 and 913), on stand-ins for the page that answer only what it asks:
 * which events it hears, that one hold lifts, drags, or opens the sheet and never two of them, that the browser's own
 * menu and the click after a hold come to nothing, and that nothing is heard after it ends. The timer and the frames
 * run only when a test runs them, so nothing here waits. The same in a real page is in ./phone-move-browser.test.ts.
 */

const template = sampleRepositories[0]!;
const repo = (name: string, branches: string[]): Repository => ({ ...template, path: `/r/${name}`, name, worktrees: branches.map(branch => ({ ...template.worktrees[0]!, id: `${name}:${branch}`, path: `/r/${name}/${branch}`, branch })) });
/** Three worktrees in api, each row 50 tall from 0; billing is beside it. */
const list = (): ShownList => ({ repositories: [repo("api", ["main", "fix", "wip"]), repo("billing", ["main"])], tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), rowArrangement: DEFAULT_ROW_ARRANGEMENT, groups: { groups: [], membership: {} }, folded: [] });

const FIX: PressTarget = { kind: "worktree", repository: "/r/api", worktree: "/r/api/fix" };
const ROWS: Record<string, number> = { "/r/api/main": 0, "/r/api/fix": 50, "/r/api/wip": 100 };

/** An element of the stand-in page: its attributes, its box, and what `closest` and the queries find. */
class FakeElement extends EventTarget {
	found: Record<string, FakeElement | null> = {};
	inside: Record<string, FakeElement[]> = {};
	focused = false;
	scrollTop = 0;
	constructor(readonly attributes: Record<string, string> = {}, readonly box = { top: 0, height: 0 }) {
		super();
	}
	getAttribute = (name: string) => this.attributes[name] ?? null;
	closest = (selector: string) => this.found[selector] ?? null;
	matches = () => this.attributes.whole === "yes";
	querySelectorAll = (selector: string) => this.inside[selector] ?? [];
	contains = (other: unknown) => other instanceof FakeElement && other.attributes.outside === undefined;
	getBoundingClientRect = () => ({ ...this.box, bottom: this.box.top + this.box.height });
}

/** The parts of the page the code reads from globals, put back after each test. */
const GLOBALS = ["document", "window", "Element", "HTMLElement", "MouseEvent", "requestAnimationFrame", "cancelAnimationFrame"] as const;
const own = Object.fromEntries(GLOBALS.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));

class FakeMouseEvent extends Event {}

let page: ReturnType<typeof openPage>;

function openPage() {
	const document = Object.assign(new EventTarget(), { hidden: false, activeElement: null as FakeElement | null });
	const timers = new Map<number, { run: () => void; delay: number }>();
	let ids = 0;
	let frame: ((time: number) => void) | null = null;
	const set = (name: (typeof GLOBALS)[number], value: unknown) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
	set("document", document);
	set("window", {
		setTimeout: (run: () => void, delay: number) => (timers.set(++ids, { run, delay }), ids),
		clearTimeout: (id: number) => void timers.delete(id),
	});
	set("Element", FakeElement);
	set("HTMLElement", FakeElement);
	set("MouseEvent", FakeMouseEvent);
	set("requestAnimationFrame", (run: (time: number) => void) => (frame = run, 1));
	set("cancelAnimationFrame", () => void (frame = null));

	const rows = Object.entries(ROWS).map(([path, top]) => new FakeElement({ "data-worktree-path": path }, { top, height: 50 }));
	const section = new FakeElement({ "data-repository": "/r/api" }, { top: 0, height: 150 });
	section.inside["[data-worktree-path]"] = rows;
	const more = new FakeElement({ "data-move": "worktree:/r/api/fix" });
	const scroller = new FakeElement({}, { top: -200, height: 600 });
	scroller.inside = { "section[data-repository]": [section], "[data-move]": [more] };

	const item = new FakeElement({ "data-press": "worktree", "data-press-repository": "/r/api", "data-press-worktree": "/r/api/fix" });
	/** Something in fix's row: its name, or a button of its own. */
	const inRow = (control: FakeElement | null) => Object.assign(new FakeElement(), { found: { "[data-press]": item, "button, a": control } });
	const name = inRow(new FakeElement({ whole: "yes" }));
	const push = inRow(new FakeElement());

	const now = { list: list() as ShownList | null, connected: true, busy: false };
	const states: DragState["phase"][] = [];
	const opened: Array<{ target: PressTarget; opener: unknown }> = [];
	const runs: Array<{ call: MoveCall; movable: Movable }> = [];
	const notes: string[] = [];
	const said = { buzzes: 0, pulls: 0 };
	let answer: () => void = () => {};
	const touch: PressTouch = createPressTouch({
		scroller: scroller as unknown as HTMLElement,
		read: () => now,
		vibrate: () => void said.buzzes++,
		cancelPull: () => void said.pulls++,
		run: (call, movable) => (runs.push({ call, movable }), new Promise<void>(resolve => { answer = resolve; })),
		onOpen: (target, opener) => void opened.push({ target, opener }),
		onNote: text => void notes.push(text),
		onChange: state => void states.push(state.phase),
	});

	const send = <Extra extends object>(to: EventTarget, type: string, target: EventTarget, extra: Extra, event = new Event(type, { cancelable: true })) => {
		Object.defineProperty(event, "target", { value: target });
		to.dispatchEvent(Object.assign(event, extra));
		return event;
	};
	const pointer = (over: object) => ({ pointerId: 1, isPrimary: true, pointerType: "touch", button: 0, clientX: 20, clientY: 75, ...over });
	return {
		document, scroller, item, name, push, more, now, states, opened, runs, notes, said, touch, timers,
		down: (target: EventTarget = name, over: object = {}) => send(scroller, "pointerdown", target, pointer(over)),
		/** A pointer's move, release, or cancel, which are heard on the whole page. */
		later: (type: "pointermove" | "pointerup" | "pointercancel" | "pointerdown", over: object = {}) => send(document, type, name, pointer(over)),
		menu: (target: EventTarget = name) => send(scroller, "contextmenu", target, {}),
		touches: (type: "touchstart" | "touchmove", fingers: number, cancelable = true) => send(scroller, type, name, { touches: { length: fingers } }, new Event(type, { cancelable })),
		click: (detail: number) => send(document, "click", name, { detail }, new FakeMouseEvent("click", { cancelable: true })),
		scroll: () => send(scroller, "scroll", scroller, {}),
		/** The hold is over: every timer with the hold's delay runs. */
		hold() {
			for (const [id, { run, delay }] of [...timers]) {
				if (delay !== PRESS_MS) continue;
				timers.delete(id);
				run();
			}
		},
		frame: (time: number) => {
			const run = frame;
			frame = null;
			run?.(time);
		},
		answer: () => answer(),
	};
}

beforeEach(() => {
	page = openPage();
});

afterEach(() => {
	page.touch.detach();
	for (const name of GLOBALS) {
		const descriptor = own[name];
		if (descriptor === undefined) delete (globalThis as Record<string, unknown>)[name];
		else Object.defineProperty(globalThis, name, descriptor);
	}
});

describe("a press and hold on the page", () => {
	test("lifts, and let go without moving opens the sheet once, with no move", () => {
		page.down();
		expect(page.states).toEqual(["pressed"]);
		page.hold();
		expect(page.states).toEqual(["pressed", "lifted"]);
		expect([page.said, page.opened]).toEqual([{ buzzes: 1, pulls: 1 }, []]);
		page.later("pointerup");
		expect(page.opened).toEqual([{ target: FIX, opener: null }]);
		expect(page.states.at(-1)).toBe("idle");
		expect(page.runs).toEqual([]);
	});

	test("moved, it drags and makes the call of the row it is over, and opens no sheet; the answer ends the lift", async () => {
		page.down();
		page.hold();
		page.later("pointermove", { clientY: 10 });
		page.later("pointerup", { clientY: 10 });
		expect(page.runs).toEqual([{ call: { method: "reorderWorktrees", repository: "/r/api", order: ["/r/api/fix", "/r/api/main", "/r/api/wip"] }, movable: { kind: "worktree", repository: "/r/api", path: "/r/api/fix" } }]);
		expect(page.opened).toEqual([]);
		expect(page.states.at(-1)).toBe("dropped");
		page.answer();
		await new Promise(done => setImmediate(done));
		expect(page.states.at(-1)).toBe("idle");
	});

	test("a tap, a swipe, a scroll, and a second finger end the wait, and its timer does nothing", () => {
		for (const end of [() => page.later("pointerup"), () => page.later("pointermove", { clientY: 95 }), () => page.scroll(), () => page.touches("touchstart", 2), () => page.down(page.name, { pointerId: 2, isPrimary: false })]) {
			page.down();
			const timers = [...page.timers.values()];
			end();
			expect(page.timers.size).toBe(0);
			for (const { run } of timers) run();
			page.later("pointerup");
		}
		expect([page.opened, page.said]).toEqual([[], { buzzes: 0, pulls: 0 }]);
	});

	test("what cannot be dragged now opens its sheet as soon as the hold is over: a button in the row, a mouse, no connection, a move that runs, and nowhere to go", () => {
		const cases: Array<() => void> = [
			() => page.down(page.push),
			() => page.down(page.name, { pointerType: "mouse" }),
			() => ((page.now.connected = false), page.down()),
			() => ((page.now.connected = true), (page.now.busy = true), page.down()),
			() => ((page.now.busy = false), (page.now.list = { ...list(), repositories: [repo("api", ["fix"])] }), page.down()),
			() => ((page.now.list = null), page.down()),
		];
		for (const [at, press] of cases.entries()) {
			press();
			page.hold();
			expect(page.opened).toHaveLength(at + 1);
			page.later("pointerup");
			expect(page.opened).toHaveLength(at + 1);
		}
		expect(page.states).not.toContain("lifted");
	});

	test("a press beside every row, or with a mouse's other button, starts nothing", () => {
		page.down(new FakeElement());
		page.down(new EventTarget());
		page.down(page.name, { pointerType: "mouse", button: 2 });
		expect([page.states, page.timers.size]).toEqual([[], 0]);
	});

	test("another pointer's moves and release are not the held one's, and a new first finger replaces one whose end was not heard", () => {
		page.down();
		page.later("pointermove", { pointerId: 7, clientY: 400 });
		page.later("pointerup", { pointerId: 7 });
		page.later("pointercancel", { pointerId: 7 });
		expect(page.states).toEqual(["pressed"]);
		page.down(page.name, { pointerId: 8 });
		expect(page.timers.size).toBe(1);
		page.hold();
		page.later("pointerup", { pointerId: 8 });
		expect(page.opened).toHaveLength(1);
	});

	test("a touch the system takes opens the sheet of what was lifted and not moved, and ends a drag with no call", () => {
		page.down();
		page.hold();
		page.later("pointercancel");
		expect(page.opened).toHaveLength(1);
		page.down();
		page.hold();
		page.later("pointermove", { clientY: 10 });
		page.later("pointercancel");
		expect([page.opened.length, page.runs]).toEqual([1, []]);
		expect(page.states.at(-1)).toBe("idle");
	});
});

describe("the browser's own menu", () => {
	test("is never shown over a row, opens nothing with a finger down, and opens the sheet once with none, with the focus to give back", () => {
		page.down();
		expect(page.menu().defaultPrevented).toBe(true);
		page.hold();
		expect(page.menu().defaultPrevented).toBe(true);
		expect(page.opened).toEqual([]);
		page.later("pointermove", { clientY: 10 });
		page.later("pointermove", { clientY: 75 });
		page.later("pointerup");
		expect(page.opened).toEqual([]);
		// A screen reader's, with the focus on nothing in the list: the thing's More is where it goes back to.
		page.menu();
		expect(page.opened).toEqual([{ target: FIX, opener: page.more }]);
		// The same press asking again opens nothing more.
		expect(page.menu().defaultPrevented).toBe(true);
		expect(page.opened).toHaveLength(1);
		expect(page.menu(new FakeElement()).defaultPrevented).toBe(false);
	});

	test("asked for by a key gives the focus back to what had it in the list, and to More when that was outside", () => {
		page.document.activeElement = page.name;
		page.menu();
		expect(page.opened[0]!.opener).toBe(page.name);
	});

	test("from a focus outside the list gives it to More", () => {
		page.document.activeElement = new FakeElement({ outside: "yes" });
		page.menu();
		expect(page.opened[0]!.opener).toBe(page.more);
	});
});

describe("what follows a hold", () => {
	test("the release's click goes nowhere, once, and a keyboard's is let through", () => {
		page.down();
		page.hold();
		expect(page.click(0).defaultPrevented).toBe(false);
		page.later("pointerup");
		expect(page.click(1).defaultPrevented).toBe(true);
		expect(page.click(1).defaultPrevented).toBe(false);
	});

	test("a click after the next press began, or a while after the release, is its own", () => {
		page.down();
		page.hold();
		page.later("pointerup");
		page.later("pointerdown");
		expect(page.click(1).defaultPrevented).toBe(false);
		page.down();
		page.hold();
		page.later("pointerup");
		for (const { run } of [...page.timers.values()]) run();
		expect(page.click(1).defaultPrevented).toBe(false);
	});

	test("the list is kept still only under a lifted thing, and a move that cannot be stopped ends the drag", () => {
		page.down();
		page.touches("touchstart", 1);
		expect(page.touches("touchmove", 1).defaultPrevented).toBe(false);
		page.hold();
		expect(page.touches("touchmove", 1).defaultPrevented).toBe(true);
		// The row's own touch still has its moves once the row is out of the page, until the touch ends.
		const own = new Event("touchmove", { cancelable: true });
		page.name.dispatchEvent(own);
		expect(own.defaultPrevented).toBe(true);
		page.name.dispatchEvent(new Event("touchend"));
		const after = new Event("touchmove", { cancelable: true });
		page.name.dispatchEvent(after);
		expect(after.defaultPrevented).toBe(false);
		page.touches("touchmove", 1, false);
		expect(page.states.at(-1)).toBe("idle");
	});
});

describe("a drag under way", () => {
	const drag = (clientY = 10) => {
		page.down();
		page.hold();
		page.later("pointermove", { clientY });
	};

	test("scrolls the list near an edge, by frames, and not before the finger moved", () => {
		page.down(page.name, { clientY: 395 });
		page.hold();
		page.frame(0);
		page.frame(16);
		expect(page.scroller.scrollTop).toBe(0);
		page.later("pointermove", { clientY: 380 });
		page.frame(32);
		expect(page.scroller.scrollTop).toBeGreaterThan(0);
		page.scroll();
		expect(page.states.at(-1)).toBe("lifted");
		page.later("pointercancel");
		const still = page.scroller.scrollTop;
		page.frame(48);
		expect(page.scroller.scrollTop).toBe(still);
	});

	test("ends with a sentence when the list changed or the connection was lost, and silently when the page goes away", () => {
		drag();
		page.touch.structure(structureKey(list()));
		expect(page.states.at(-1)).toBe("lifted");
		page.touch.structure(null);
		expect(page.notes).toEqual([LIST_CHANGED]);
		page.later("pointerup");
		drag();
		page.touch.connection(false);
		expect(page.notes).toEqual([LIST_CHANGED, MOVE_OFFLINE]);
		page.later("pointerup");
		drag();
		page.document.dispatchEvent(new Event("visibilitychange"));
		expect(page.states.at(-1)).toBe("lifted");
		page.document.hidden = true;
		page.document.dispatchEvent(new Event("visibilitychange"));
		expect(page.states.at(-1)).toBe("idle");
		expect([page.notes.length, page.runs, page.opened]).toEqual([2, [], []]);
	});

	test("a list that is gone at the drop makes no call", () => {
		drag();
		page.now.list = null;
		page.later("pointerup", { clientY: 10 });
		expect([page.runs, page.notes]).toEqual([[], [LIST_CHANGED]]);
	});

	test("once detached, no press is heard, and none that was under way goes on", () => {
		page.down();
		page.touch.detach();
		expect(page.timers.size).toBe(0);
		const before = page.states.length;
		page.down();
		page.menu();
		page.touches("touchstart", 2);
		expect([page.states.length, page.opened]).toEqual([before, []]);
	});
});
