import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { apart, pinchSize, pinchedSize, readPinch, writePinch } from "../src/phone/pinch";
import { NO_PINCH, type Pinch, pinchFor } from "../src/phone/terminal-pinch";
import type { TextSizeChoice } from "../src/phone/text-size";

test("the switch is off until it was turned on", () => {
	expect([null, "", "off", "true"].map(readPinch)).toEqual([false, false, false, false]);
	expect([readPinch(writePinch(true)), readPinch(writePinch(false))]).toEqual([true, false]);
});

describe("the size of a pinch", () => {
	test("follows the fingers in tenths, from 8 to 24, and from a fit size under 8 no smaller than that", () => {
		expect(apart({ clientX: 0, clientY: 0 }, { clientX: 30, clientY: 40 })).toBe(50);
		expect([pinchSize(12, 100, 150), pinchSize(12, 100, 101), pinchSize(12, 100, 10), pinchSize(12, 100, 900)]).toEqual([18, 12.1, 8, 24]);
		expect([pinchSize(4.5, 100, 50), pinchSize(4.5, 100, 200), pinchSize(12, 0, 2)]).toEqual([4.5, 9, 24]);
	});

	test("ends on whole pixels from 8 to 24, or on nothing new", () => {
		expect([pinchedSize(12, 13.4), pinchedSize(12, 23.9), pinchedSize(4.5, 6)]).toEqual([13, 24, 8]);
		expect([pinchedSize(12, 12), pinchedSize(12, 12.3), pinchedSize(4.5, 4.5), pinchedSize(9.6, 9.6)]).toEqual([null, null, null, null]);
	});
});

describe("two fingers on the terminal", () => {
	const real = { ask: globalThis.requestAnimationFrame, cancel: globalThis.cancelAnimationFrame };
	let frames: (() => void)[] = [];
	beforeEach(() => {
		frames = [];
		globalThis.requestAnimationFrame = draw => frames.push(() => draw(0));
		globalThis.cancelAnimationFrame = () => {};
	});
	afterEach(() => {
		globalThis.requestAnimationFrame = real.ask;
		globalThis.cancelAnimationFrame = real.cancel;
	});

	const ANCHOR = { left: 40, width: 800 };

	function setUp({ scale = 1, selecting = false, choice = { kind: "size", px: 12 } as TextSizeChoice, size = 12 } = {}) {
		const pane = Object.assign(new EventTarget(), { style: { touchAction: "" } });
		const viewport = Object.assign(new EventTarget(), { scale });
		const drawn: (number | "fit")[] = [];
		const kept: number[] = [];
		const wasActive: boolean[] = [];
		let pinch: Pinch | null = null;
		pinch = pinchFor(px => void kept.push(px), {
			pane: pane as unknown as HTMLElement, viewport: viewport as unknown as VisualViewport, choice: () => choice, selecting: () => selecting,
			sizing: {
				size: () => size,
				anchor: () => ANCHOR,
				apply(next, from) {
					expect(from).toBe(ANCHOR);
					wasActive.push(pinch!.active());
					drawn.push(next.kind === "fit" ? "fit" : next.px);
				},
			},
		});
		// The fingers' own target is not in the pane, as a row xterm took out of the page is not: only its own listeners hear it.
		const row = new EventTarget();
		const send = (type: string, xs: number[], cancelable = true, target: EventTarget = pane, on: EventTarget = row, ids = xs.map((_, index) => index)) => {
			const event = Object.assign(new Event(type, { cancelable }), { touches: xs.map((x, index) => ({ identifier: ids[index]!, clientX: x, clientY: 0, target: on })) });
			target.dispatchEvent(event);
			return event.defaultPrevented;
		};
		const draw = () => frames.splice(0).forEach(run => run());
		return { pane, viewport, row, send, draw, drawn, kept, wasActive, pinch };
	}

	test("draws one size a frame while they move, keeps the whole size once one lifts, and holds the pane until both did", () => {
		const { row, send, draw, drawn, kept, wasActive, pinch } = setUp();
		expect(send("touchstart", [0])).toBe(false);
		expect(send("touchmove", [30])).toBe(false);
		expect(send("touchstart", [0, 100])).toBe(true);
		// Within the slop nothing is drawn.
		expect(send("touchmove", [0, 105], true, row)).toBe(true);
		expect([frames.length, pinch.active()]).toEqual([0, false]);
		send("touchmove", [0, 110], true, row);
		send("touchmove", [0, 120], true, row);
		send("touchmove", [0, 125], true, row);
		expect([frames.length, drawn]).toEqual([1, []]);
		draw();
		expect(drawn).toEqual([13.6]);
		send("touchmove", [0, 132], true, row);
		send("touchend", [0], true, row);
		expect([drawn, kept]).toEqual([[13.6, 14.4, 14], [14]]);
		expect(wasActive).toEqual([true, true, true]);
		expect(pinch.active()).toBe(false);
		// The finger that stayed does not scroll, and once it lifts one finger is the browser's again.
		expect(send("touchmove", [9], true, row)).toBe(true);
		send("touchend", [], true, row);
		expect(send("touchmove", [9], true, row)).toBe(false);
	});

	test("one that ends where it began draws the choice again, also a fit, and keeps nothing", () => {
		const { row, send, draw, drawn, kept } = setUp({ choice: { kind: "fit" }, size: 9.6 });
		send("touchstart", [0, 100]);
		send("touchmove", [0, 110], true, row);
		send("touchmove", [0, 150], true, row);
		draw();
		send("touchmove", [0, 110], true, row);
		send("touchcancel", [], true, row);
		expect([drawn, kept]).toEqual([[13.1, 9.6, "fit"], []]);
	});

	test("a third finger changes nothing, and the pane scrolls again once it lifted last", () => {
		const { pane, row, send, draw, drawn, kept, pinch } = setUp();
		const third = new EventTarget();
		send("touchstart", [0, 100]);
		send("touchmove", [0, 110], true, row);
		send("touchstart", [0, 110, 400], true, pane, third);
		send("touchmove", [0, 110, 500], true, third);
		draw();
		expect(drawn).toEqual([]);
		// The first finger lifts: the pinch is over, with the choice drawn again, and the two that stay are no new one.
		send("touchend", [110, 500], true, row, row, [1, 2]);
		send("touchmove", [110, 900], true, third, third, [1, 2]);
		draw();
		expect([drawn, kept, pinch.active()]).toEqual([[12], [], false]);
		send("touchend", [900], true, row, third, [2]);
		expect(send("touchmove", [901], true, third, third, [2])).toBe(true);
		send("touchend", [], true, third);
		expect([send("touchmove", [5]), send("touchmove", [5], true, third)]).toEqual([false, false]);
	});

	test("a lift nobody told of ends with the next first finger, and fingers on the pane itself leave its own listener", () => {
		const { pane, send, draw, kept } = setUp();
		send("touchstart", [0, 100], true, pane, pane);
		send("touchmove", [0, 110], true, pane, pane);
		send("touchmove", [0, 165], true, pane, pane);
		draw();
		expect(send("touchstart", [0], true, pane, pane)).toBe(false);
		expect(kept).toEqual([18]);
		expect(send("touchmove", [30], true, pane, pane)).toBe(false);
		// The next pinch's moves are heard on the pane, though its fingers are on something else.
		send("touchstart", [0, 100]);
		expect(send("touchmove", [0, 120], true, pane)).toBe(true);
	});

	test("does nothing while text is selected, nor against a scroll the browser already makes", () => {
		const selecting = setUp({ selecting: true });
		expect(selecting.send("touchstart", [0, 100])).toBe(true);
		selecting.send("touchmove", [0, 200]);
		const scrolling = setUp();
		scrolling.send("touchstart", [0, 100], false);
		scrolling.send("touchmove", [0, 200]);
		scrolling.send("touchend", []);
		expect([frames.length, selecting.drawn, scrolling.drawn]).toEqual([0, [], []]);
		const late = setUp();
		late.send("touchstart", [0, 100]);
		late.send("touchmove", [0, 200], false);
		expect(frames.length).toBe(0);
	});

	test("is nobody's without the switch: nothing listens and the pane is untouched", () => {
		const pane = {} as HTMLElement;
		const none = pinchFor(undefined, { pane, viewport: null, choice: () => ({ kind: "fit" }), selecting: () => false, sizing: { size: () => 12, anchor: () => ANCHOR, apply: () => {} } });
		expect(none).toBe(NO_PINCH);
		expect(none.active()).toBe(false);
		none.dispose();
	});

	test("is left to the browser while the page is zoomed, and taken again once it is not", () => {
		const { pane, viewport, send, pinch } = setUp({ scale: 2 });
		expect([pane.style.touchAction, send("touchstart", [0, 100]), send("gesturestart", [])]).toEqual(["", false, false]);
		viewport.scale = 1;
		viewport.dispatchEvent(new Event("resize"));
		expect([pane.style.touchAction, send("gesturestart", []), send("touchstart", [0, 100])]).toEqual(["pan-x pan-y", true, true]);
		pinch.dispose();
		expect([pane.style.touchAction, send("touchstart", [0, 100]), send("gesturestart", [])]).toEqual(["", false, false]);
	});
});
