import { describe, expect, test } from "bun:test";
import { watchFingers } from "../src/phone/fingers";

/** A touch event as the page sees it: its type, and how many fingers are still on the screen and on its own target. */
const touch = (type: string, fingers: number, onTarget: number) => Object.assign(new Event(type, { bubbles: true }), { touches: { length: fingers }, targetTouches: { length: onTarget } });

/** An element whose row's touchstart reaches it, as bubbling does, and whose row's touchend never does, as for a row taken out of the page. */
function rowOf(element: EventTarget) {
	const row = new EventTarget();
	return {
		start(fingers: number) {
			const event = touch("touchstart", fingers, fingers);
			Object.defineProperty(event, "target", { value: row });
			element.dispatchEvent(event);
		},
		end: (type: "touchend" | "touchcancel", fingers: number, onTarget = 0) => void row.dispatchEvent(touch(type, fingers, onTarget)),
	};
}

describe("watchFingers", () => {
	test.each(["touchend", "touchcancel"] as const)("a %s on a row no longer in the page still lifts the finger, once", type => {
		const element = new EventTarget();
		let lifts = 0;
		const fingers = watchFingers(element as HTMLElement, () => void (lifts += 1));
		const row = rowOf(element);
		expect(fingers.down()).toBe(false);
		row.start(1);
		expect(fingers.down()).toBe(true);
		row.end(type, 0);
		row.end(type, 0);
		expect([fingers.down(), lifts]).toEqual([false, 1]);
	});

	test("with two fingers down, only the last one lifts", () => {
		const element = new EventTarget();
		let lifts = 0;
		const fingers = watchFingers(element as HTMLElement, () => void (lifts += 1));
		const [one, two] = [rowOf(element), rowOf(element)];
		one.start(1);
		two.start(2);
		one.end("touchend", 1);
		expect([fingers.down(), lifts]).toEqual([true, 0]);
		two.end("touchend", 0);
		expect([fingers.down(), lifts]).toEqual([false, 1]);
	});

	test("a pinch with both fingers on one row lifts when the last one does", () => {
		const element = new EventTarget();
		let lifts = 0;
		const fingers = watchFingers(element as HTMLElement, () => void (lifts += 1));
		const row = rowOf(element);
		row.start(1);
		row.start(2);
		row.end("touchend", 1, 1);
		expect([fingers.down(), lifts]).toEqual([true, 0]);
		row.end("touchend", 0);
		expect([fingers.down(), lifts]).toEqual([false, 1]);
	});

	test("stopped, it hears no more", () => {
		const element = new EventTarget();
		const fingers = watchFingers(element as HTMLElement, () => undefined);
		fingers.stop();
		rowOf(element).start(1);
		expect(fingers.down()).toBe(false);
	});
});
