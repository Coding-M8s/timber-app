import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { AT_THE_END, AT_THE_START, type HeldAt, LIFT_MS, createKeyDrag, createKeyHold, onOutside, scrollFor } from "../src/phone/key-touch";
import { PRESS_MS } from "../src/phone/press";

/*
 * The page's side of arranging the key row (issue 1158), on stand-ins for the page that answer only what it asks. The
 * timers and the frames run only when a test runs them, so nothing here waits. The same in a real page is in
 * ./phone-direct-typing-browser.test.ts.
 */

class FakeElement extends EventTarget {
	found: Record<string, FakeElement | null> = {};
	tiles: FakeElement[] = [];
	dataset: Record<string, string> = {};
	style = { translate: "" };
	disabled = false;
	scrollLeft = 0;
	constructor(readonly offsetLeft = 0, readonly offsetWidth = 0) {
		super();
	}
	closest = (selector: string) => this.found[selector] ?? null;
	querySelectorAll = () => this.tiles;
	getBoundingClientRect = () => ({ left: 0, right: 200 });
}

const GLOBALS = ["document", "window", "Element", "MouseEvent", "requestAnimationFrame", "cancelAnimationFrame"] as const;
const own = Object.fromEntries(GLOBALS.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
let page: ReturnType<typeof openPage>;

function openPage() {
	const document = Object.assign(new EventTarget(), { hidden: false });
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
	set("MouseEvent", class extends Event {});
	set("requestAnimationFrame", (run: (time: number) => void) => (frame = run, 1));
	set("cancelAnimationFrame", () => void (frame = null));
	const send = (to: EventTarget, type: string, target: EventTarget, extra: object = {}, cancelable = true) => {
		const event = Object.assign(new Event(type, { cancelable }), extra);
		Object.defineProperty(event, "target", { value: target });
		to.dispatchEvent(event);
		return event;
	};
	const finger = (over: object) => ({ pointerId: 1, isPrimary: true, pointerType: "touch", button: 0, clientX: 20, clientY: 20, ...over });
	return {
		document,
		send,
		down: (to: EventTarget, target: EventTarget, over: object = {}) => send(to, "pointerdown", target, finger(over)),
		later: (type: "pointermove" | "pointerup" | "pointercancel", over: object = {}) => send(document, type, new FakeElement(), finger(over)),
		wait(milliseconds: number) {
			for (const [id, { run, delay }] of [...timers]) {
				if (delay !== milliseconds) continue;
				timers.delete(id);
				run();
			}
		},
		frame(time: number) {
			const run = frame;
			frame = null;
			run?.(time);
		},
		framing: () => frame !== null,
	};
}

beforeEach(() => {
	page = openPage();
});

afterEach(() => {
	for (const name of GLOBALS) {
		const descriptor = own[name];
		if (descriptor === undefined) delete (globalThis as Record<string, unknown>)[name];
		else Object.defineProperty(globalThis, name, descriptor);
	}
});

describe("a hold on the key bar", () => {
	const bar = () => {
		const element = new FakeElement();
		const held: HeldAt[] = [];
		const key = (inRow: boolean, disabled = false) => {
			const button = Object.assign(new FakeElement(), { disabled, found: { ".key-row": inRow ? element : null } as Record<string, FakeElement | null> });
			button.found.button = button;
			return button;
		};
		return { element, held, key, stop: createKeyHold(element as unknown as HTMLElement, at => void held.push(at)) };
	};

	test("is heard once the finger rested, in the row and on the button beside it", () => {
		const { element, held, key } = bar();
		page.down(element, key(true));
		page.wait(PRESS_MS);
		page.down(element, key(false));
		page.wait(PRESS_MS);
		expect(held).toEqual([{ scrolled: 0, right: 200 }, AT_THE_END]);
	});

	test("is none when the finger moved, lifted, or became a scroll, on a key that is off, between keys, or once stopped", () => {
		const { element, held, key, stop } = bar();
		const broken: (() => unknown)[] = [
			() => page.later("pointermove", { clientX: 40 }), () => page.later("pointerup"), () => page.later("pointercancel"),
			() => page.down(element, key(true), { pointerId: 2, isPrimary: false }), stop,
		];
		for (const act of [() => page.down(element, key(true, true)), () => page.down(element, new FakeElement())]) {
			act();
			page.wait(PRESS_MS);
		}
		for (const act of broken) {
			page.down(element, key(true));
			act();
			page.wait(PRESS_MS);
		}
		expect(held).toEqual([]);
	});

	test("lets a finger tremble, and opens no menu of the phone's", () => {
		const { element, held, key } = bar();
		page.down(element, key(true));
		page.later("pointermove", { clientX: 25 });
		page.later("pointermove", { clientX: 90, pointerId: 7 });
		expect(page.send(element, "contextmenu", element).defaultPrevented).toBe(true);
		page.wait(PRESS_MS);
		expect(held).toHaveLength(1);
	});
});

describe("dragging a key", () => {
	/** Three keys, 40 wide and 10 apart, in a row 200 wide. */
	const row = () => {
		const element = new FakeElement();
		const tiles = (["esc", "tab", "enter"] as const).map((name, at) => {
			const tile = Object.assign(new FakeElement(at * 50, 40), { dataset: { tile: name } as Record<string, string> });
			tile.found["[data-tile]"] = tile;
			return tile;
		});
		element.tiles = tiles;
		const drags: unknown[] = [];
		const drops: unknown[] = [];
		const drag = createKeyDrag({ row: element as unknown as HTMLElement, onDrag: now => void drags.push(now), onDrop: (key, before) => void drops.push([key, before]) });
		return { element, tiles, drags, drops, drag };
	};

	test("lifts it after a short rest, keeps it under the finger, and puts it where it is let go", () => {
		const { element, tiles, drags, drops } = row();
		page.down(element, tiles[0]!);
		page.wait(LIFT_MS);
		expect(drags).toEqual([{ key: "esc", before: "tab" }]);
		page.later("pointermove", { clientX: 80 });
		expect(tiles[0]!.style.translate).toBe("60px");
		page.later("pointermove", { clientX: 180 });
		expect(drags.slice(1)).toEqual([{ key: "esc", before: "enter" }, { key: "esc", before: null }]);
		page.later("pointerup");
		expect(drags.at(-1)).toBeNull();
		expect(drops).toEqual([["esc", null]]);
		expect(tiles[0]!.style.translate).toBe("");
	});

	test("a key only lifted goes nowhere, and the row does not scroll", () => {
		const { element, tiles, drops } = row();
		page.down(element, tiles[0]!, { clientX: 2 });
		page.wait(LIFT_MS);
		for (const time of [0, 16, 32]) page.frame(time);
		page.later("pointerup");
		expect([drops, element.scrollLeft, page.framing()]).toEqual([[], 0, false]);
	});

	test("near an end of the row scrolls it, and the key stays under the finger", () => {
		const { element, tiles } = row();
		page.down(element, tiles[0]!);
		page.wait(LIFT_MS);
		page.later("pointermove", { clientX: 198 });
		for (const time of [0, 16, 32]) page.frame(time);
		expect(element.scrollLeft).toBeGreaterThan(0);
		expect(tiles[0]!.style.translate).toBe(`${178 + element.scrollLeft}px`);
		const far = element.scrollLeft;
		page.later("pointermove", { clientX: 100 });
		for (const time of [48, 64]) page.frame(time);
		expect(element.scrollLeft).toBe(far);
	});

	test("a quick swipe is a scroll, and lifts nothing", () => {
		const { element, tiles, drags } = row();
		page.down(element, tiles[0]!);
		page.later("pointermove", { clientX: 60 });
		page.wait(LIFT_MS);
		page.down(element, element);
		page.wait(LIFT_MS);
		expect(drags).toEqual([]);
		expect(page.send(element, "touchmove", tiles[0]!).defaultPrevented).toBe(false);
	});

	test("a finger that rests on a minus lifts nothing, so its tap takes the key away", () => {
		const { element, tiles, drags } = row();
		const minus = new FakeElement();
		minus.found = { ".key-minus": minus, "[data-tile]": tiles[0]! };
		page.down(element, minus);
		page.wait(LIFT_MS);
		expect(drags).toEqual([]);
	});

	test("holds the row still while a key is lifted, and is broken off, with nothing moved, by all that ends a touch", () => {
		const { element, tiles, drags, drops, drag } = row();
		const breaks: (() => unknown)[] = [
			() => page.later("pointercancel"),
			() => page.down(element, tiles[1]!, { pointerId: 2, isPrimary: false }),
			() => page.send(element, "touchmove", tiles[0]!, {}, false),
			() => {
				page.document.hidden = true;
				page.send(page.document, "visibilitychange", page.document);
				page.document.hidden = false;
			},
			() => drag.detach(),
		];
		for (const act of breaks) {
			page.down(element, tiles[0]!);
			page.wait(LIFT_MS);
			page.later("pointermove", { clientX: 80 });
			expect(page.send(element, "touchmove", tiles[0]!).defaultPrevented).toBe(true);
			act();
			expect([drags.at(-1), page.framing()]).toEqual([null, false]);
			page.later("pointerup");
		}
		drag.place();
		expect(drops).toEqual([]);
	});
});

test("a finger or the focus outside the bar and its sheet is heard, until it is stopped", () => {
	let heard = 0;
	const stop = onOutside(() => void heard++);
	const inside = Object.assign(new FakeElement(), { found: { ".key-bar, [data-sheet]": new FakeElement() } });
	page.down(page.document, inside);
	expect(heard).toBe(0);
	page.down(page.document, new FakeElement());
	page.send(page.document, "focusin", inside);
	expect(heard).toBe(1);
	page.send(page.document, "focusin", new FakeElement());
	expect(heard).toBe(2);
	stop();
	page.down(page.document, new FakeElement());
	expect(heard).toBe(2);
});

test("the arranged row starts where it was, with the held key in sight", () => {
	expect([scrollFor({ scrolled: 30, right: 100 }, 200), scrollFor({ scrolled: 0, right: 300 }, 200)]).toEqual([30, 108]);
	expect([scrollFor(AT_THE_START, 200), scrollFor(AT_THE_END, 200)]).toEqual([0, AT_THE_END.scrolled]);
});
