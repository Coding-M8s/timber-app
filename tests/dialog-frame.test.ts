import { describe, expect, test } from "bun:test";
import { clickedTitle, type Edge, edgeAt, frameToKeep, keptInside, leastSize, movedFrame, type Placed, placeFrame, readFrame, type Rect, resizedFrame, tallest } from "../src/mainview/components/dialog-frame";
import type { Frame } from "../src/shared/dialog-frames";

/**
 * Where a dialog goes when it is moved or resized (issue 837), without a
 * window: which edge a press takes, what a drag does to the frame, and how a
 * frame is written on the element. The same in a real browser:
 * dialog-window-browser.test.ts.
 */

const rect = (left: number, top: number, width: number, height: number): Rect => ({ left, top, width, height, right: left + width, bottom: top + height });
const VIEW = { width: 1000, height: 800 };
const BOX = rect(200, 100, 400, 300);
const LEAST = { width: 200, height: 150 };
const BOUNDS = { view: VIEW, least: LEAST };
const FRAME: Frame = { left: 200, top: 100, width: null, height: null };

describe("the edge a press takes", () => {
	test("is each side, a little outside the box and a little inside it", () => {
		expect(edgeAt(400, 100, BOX)).toBe("n");
		expect(edgeAt(400, 95, BOX)).toBe("n");
		expect(edgeAt(400, 400, BOX)).toBe("s");
		expect(edgeAt(400, 405, BOX)).toBe("s");
		expect(edgeAt(200, 250, BOX)).toBe("w");
		expect(edgeAt(195, 250, BOX)).toBe("w");
		expect(edgeAt(600, 250, BOX)).toBe("e");
		expect(edgeAt(605, 250, BOX)).toBe("e");
	});

	test("is a corner near either end of a side", () => {
		expect(edgeAt(200, 100, BOX)).toBe("nw");
		expect(edgeAt(210, 99, BOX)).toBe("nw");
		expect(edgeAt(199, 110, BOX)).toBe("nw");
		expect(edgeAt(590, 100, BOX)).toBe("ne");
		expect(edgeAt(601, 112, BOX)).toBe("ne");
		expect(edgeAt(205, 400, BOX)).toBe("sw");
		expect(edgeAt(600, 400, BOX)).toBe("se");
	});

	test("is none inside the box past the edge's inner band, nor far outside, nor beside a side's end", () => {
		expect(edgeAt(400, 103, BOX)).toBeNull();
		expect(edgeAt(203, 250, BOX)).toBeNull();
		expect(edgeAt(400, 250, BOX)).toBeNull();
		expect(edgeAt(400, 92, BOX)).toBeNull();
		expect(edgeAt(190, 250, BOX)).toBeNull();
		expect(edgeAt(150, 50, BOX)).toBeNull();
		expect(edgeAt(190, 50, BOX)).toBeNull();
		expect(edgeAt(400, 450, BOX)).toBeNull();
	});
});

describe("moving", () => {
	test("follows the pointer", () => {
		expect(movedFrame(FRAME, BOX, { dx: 30, dy: -20 }, VIEW, 24)).toEqual({ left: 230, top: 80, width: null, height: null });
	});

	test("keeps the box inside the window sideways", () => {
		expect(movedFrame(FRAME, BOX, { dx: -500, dy: 0 }, VIEW, 24).left).toBe(0);
		expect(movedFrame(FRAME, BOX, { dx: 900, dy: 0 }, VIEW, 24).left).toBe(600);
	});

	test("keeps the top in the window and lets the lower part hang below it, with the title still reachable", () => {
		expect(movedFrame(FRAME, BOX, { dx: 0, dy: -500 }, VIEW, 24).top).toBe(0);
		expect(movedFrame(FRAME, BOX, { dx: 0, dy: 900 }, VIEW, 24).top).toBe(756);
	});

	test("keeps the point it was taken by in the window, however far down the dialog that is", () => {
		expect(movedFrame(FRAME, BOX, { dx: 0, dy: 900 }, VIEW, 240).top).toBe(540);
		expect(movedFrame(FRAME, BOX, { dx: 0, dy: 900 }, { width: 480, height: 200 }, 240).top).toBe(0);
	});

	test("keeps the size it has", () => {
		expect(movedFrame({ ...FRAME, width: 400, height: 300 }, BOX, { dx: 10, dy: 10 }, VIEW, 24)).toEqual({ left: 210, top: 110, width: 400, height: 300 });
	});
});

describe("resizing", () => {
	const resize = (edge: Edge, dx: number, dy: number, box = BOX) => resizedFrame(FRAME, box, edge, { dx, dy }, BOUNDS);

	test("an east edge moves the right side and leaves the left and the height", () => {
		expect(resize("e", 50, 999)).toEqual({ left: 200, top: 100, width: 450, height: null });
	});

	test("a west edge moves the left side and leaves the right where it was", () => {
		expect(resize("w", -50, 999)).toEqual({ left: 150, top: 100, width: 450, height: null });
	});

	test("a north edge moves the top and a south edge the bottom", () => {
		expect(resize("n", 999, -40)).toEqual({ left: 200, top: 60, width: null, height: 340 });
		expect(resize("s", 999, 40)).toEqual({ left: 200, top: 100, width: null, height: 340 });
	});

	test("a corner resizes both ways, the opposite corner staying put", () => {
		expect(resize("se", 20, 30)).toEqual({ left: 200, top: 100, width: 420, height: 330 });
		expect(resize("nw", -20, -30)).toEqual({ left: 180, top: 70, width: 420, height: 330 });
		expect(resize("ne", 20, -30)).toEqual({ left: 200, top: 70, width: 420, height: 330 });
		expect(resize("sw", -20, 30)).toEqual({ left: 180, top: 100, width: 420, height: 330 });
	});

	test("stops at the least size, with the opposite edge where it was", () => {
		expect(resize("e", -900, 0).width).toBe(200);
		expect(resize("w", 900, 0)).toMatchObject({ left: 400, width: 200 });
		expect(resize("s", 0, -900).height).toBe(150);
		expect(resize("n", 0, 900)).toMatchObject({ top: 250, height: 150 });
	});

	test("stops at the window's edge and at its size", () => {
		expect(resize("e", 900, 0).width).toBe(800);
		expect(resize("w", -900, 0)).toMatchObject({ left: 0, width: 600 });
		expect(resize("n", 0, -900)).toMatchObject({ top: 0, height: 400 });
		expect(resize("s", 0, 900)).toMatchObject({ top: 100, height: 700 });
		expect(resizedFrame(FRAME, rect(0, 0, 900, 700), "se", { dx: 900, dy: 900 }, BOUNDS)).toMatchObject({ width: 1000, height: 800 });
	});

	test("a dialog hanging below the window does not jump when its bottom is dragged: it can only come up", () => {
		expect(resize("s", 0, 10, rect(200, 600, 400, 300))).toMatchObject({ top: 600, height: 300 });
		expect(resize("s", 0, -10, rect(200, 600, 400, 300))).toMatchObject({ top: 600, height: 290 });
	});

	test("a dialog a pixel past the window by rounding is not hanging: its left and top edges still shrink it", () => {
		expect(resize("w", 100, 0, rect(601, 100, 400, 300))).toMatchObject({ left: 701, width: 300 });
		expect(resize("n", 0, 60, rect(200, 501, 400, 300))).toMatchObject({ top: 561, height: 240 });
	});

	test("the top of a dialog hanging below the window only goes up, so its title does not follow it out", () => {
		expect(resize("n", 0, 900, rect(200, 700, 400, 300))).toMatchObject({ top: 700, height: 300 });
		expect(resize("n", 0, -50, rect(200, 700, 400, 300))).toMatchObject({ top: 650, height: 350 });
	});
});

describe("least size", () => {
	test("is the stylesheet's, within the size the dialog opened at and the window", () => {
		expect(leastSize({ width: 448, height: 272 }, { width: 520, height: 300 }, VIEW)).toEqual({ width: 448, height: 272 });
		expect(leastSize({ width: 448, height: 272 }, { width: 360, height: 200 }, VIEW)).toEqual({ width: 360, height: 200 });
		expect(leastSize({ width: 448, height: 272 }, { width: 520, height: 300 }, { width: 400, height: 250 })).toEqual({ width: 400, height: 250 });
	});
});

describe("a smaller window", () => {
	test("pulls the whole box back inside", () => {
		expect(keptInside({ left: 500, top: 700, width: null, height: null }, rect(500, 700, 400, 300), { width: 700, height: 500 }, LEAST)).toEqual({ left: 300, top: 200, width: null, height: null });
	});

	test("cuts a size set by hand to the window", () => {
		expect(keptInside({ left: 100, top: 20, width: 900, height: 700 }, rect(100, 20, 900, 700), { width: 600, height: 500 }, LEAST)).toEqual({ left: 0, top: 0, width: 600, height: 500 });
	});

	test("brings a size the window had cut below the least back up to it once there is room", () => {
		expect(keptInside({ left: 0, top: 0, width: 150, height: 100 }, rect(0, 0, 150, 100), VIEW, LEAST)).toEqual({ left: 0, top: 0, width: 200, height: 150 });
	});

	test("counts a height the stylesheet decides as no more than that allows", () => {
		expect(keptInside({ left: 0, top: 100, width: null, height: null }, rect(0, 100, 400, 700), { width: 700, height: 500 }, LEAST).top).toBe(48);
	});

	test("does so with a frame remembered from a larger one: cut to what fits, its least size kept, and whole inside", () => {
		const remembered: Frame = { left: 1200, top: 640, width: 1100, height: 180 };
		expect(keptInside(remembered, rect(1200, 640, 1000, 180), VIEW, LEAST)).toEqual({ left: 0, top: 620, width: 1000, height: 180 });
		expect(keptInside({ ...remembered, width: null, height: null }, rect(1200, 640, 520, 300), VIEW, LEAST)).toEqual({ left: 480, top: 500, width: null, height: null });
	});

	test("leaves a box that fits where it is", () => {
		expect(keptInside({ left: 100, top: 20, width: 300, height: 200 }, rect(100, 20, 300, 200), VIEW, LEAST)).toEqual({ left: 100, top: 20, width: 300, height: 200 });
	});
});

describe("a press that ended", () => {
	const at = (left: number, top: number): Frame => ({ left, top, width: null, height: null });

	test("was a click on the title when the dialog is where it was, or a few pixels off", () => {
		expect(clickedTitle(null, BOX, at(200, 100))).toBe(true);
		expect(clickedTitle(null, BOX, at(203, 97))).toBe(true);
	});

	test("was not one after a drag, or on an edge", () => {
		expect(clickedTitle(null, BOX, at(204, 100))).toBe(false);
		expect(clickedTitle(null, BOX, at(200, 96))).toBe(false);
		expect(clickedTitle("n", BOX, at(200, 100))).toBe(false);
	});
});

describe("what is remembered of a dialog that was let go of", () => {
	const left: Frame = { left: 10, top: 20, width: 700, height: 500 };
	/** What it was given: larger than a window of 700 by 500, and inside `VIEW`. */
	const given: Frame = { left: 300, top: 200, width: 900, height: 600 };
	const SMALL = { width: 700, height: 500 };

	test("is where it is and how big, when it was given nothing before, or the window has room for what it was given", () => {
		expect(frameToKeep(left, null, null, SMALL)).toEqual(left);
		expect(frameToKeep(left, null, "se", SMALL)).toEqual(left);
		expect(frameToKeep(left, given, null, VIEW)).toEqual(left);
	});

	test("after a move is its new place, and the size a window too small for it is cutting", () => {
		expect(frameToKeep(left, given, null, SMALL)).toEqual({ left: 10, top: 20, width: 900, height: 600 });
		expect(frameToKeep({ ...left, height: null }, { ...given, height: null }, null, SMALL)).toEqual({ left: 10, top: 20, width: 900, height: null });
	});

	test("after a resize is the new size along the side that was dragged", () => {
		expect(frameToKeep(left, given, "e", SMALL)).toEqual({ left: 10, top: 20, width: 700, height: 600 });
		expect(frameToKeep(left, given, "n", SMALL)).toEqual({ left: 10, top: 20, width: 900, height: 500 });
		expect(frameToKeep(left, given, "sw", SMALL)).toEqual(left);
	});
});

describe("how tall it may grow", () => {
	test("is what the window leaves under its top, or the least, when the bottom is inside the window", () => {
		expect(tallest(100, 400, VIEW, 272)).toBe(700);
		expect(tallest(700, 790, VIEW, 272)).toBe(272);
	});

	test("is as tall as it is when a person left its lower part hanging", () => {
		expect(tallest(600, 900, VIEW, 272)).toBe(300);
	});

	test("is never more than a dialog takes by itself", () => {
		expect(tallest(0, 752, VIEW, 272)).toBe(752);
	});
});

describe("placing a frame on an element", () => {
	const element = (): Placed => ({ style: { left: "", top: "", right: "", bottom: "", margin: "", width: "", height: "", maxWidth: "", maxHeight: "" }, dataset: {} });

	test("frees it of the stylesheet's centering, inside the window, and marks a height set by hand", () => {
		const placed = element();
		placeFrame(placed, { left: 10.4, top: 20, width: 300, height: 250.6 }, VIEW);
		expect(placed.style).toEqual({ left: "10px", top: "20px", right: "auto", bottom: "auto", margin: "0", width: "300px", height: "251px", maxWidth: "1000px", maxHeight: "800px" });
		expect(placed.dataset.sized).toBe("");
	});

	test("leaves a size the stylesheet decides, and no mark, for a dialog only moved", () => {
		const placed = element();
		placeFrame(placed, { left: 10, top: 20, width: null, height: null }, VIEW);
		expect(placed.style).toMatchObject({ left: "10px", width: "", height: "", maxHeight: "752px" });
		expect(placed.dataset.sized).toBeUndefined();
	});

	test("grows no taller than it is told while nobody has set its height", () => {
		const placed = element();
		placeFrame(placed, { left: 10, top: 20, width: null, height: null }, VIEW, 288.6);
		expect(placed.style.maxHeight).toBe("289px");
	});

	test("with null puts it back where the stylesheet puts it, and takes the mark off", () => {
		const placed = element();
		placeFrame(placed, { left: 10, top: 20, width: 300, height: 250 }, VIEW);
		placeFrame(placed, null, VIEW);
		expect(placed.style).toEqual(element().style);
		expect(placed.dataset.sized).toBeUndefined();
	});

	test("reads back what was placed: the box, and the size set by hand", () => {
		const placed = element();
		placeFrame(placed, { left: 10, top: 20, width: 300, height: null }, VIEW);
		expect(readFrame({ style: placed.style as unknown as CSSStyleDeclaration, getBoundingClientRect: () => rect(10, 20, 300, 180) as DOMRect })).toEqual({ left: 10, top: 20, width: 300, height: null });
	});
});
