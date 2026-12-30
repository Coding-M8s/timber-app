import { describe, expect, test } from "bun:test";
import { AT_END, FIRST_PLACE, afterScroll, atLastLines, endTop, lastLinesBottom, lastLinesRow, mayMovePane, placeDrawn, scaledScroll, settledTop, cellInView, mayPutBack } from "../src/phone/terminal-place";
import { createTypedLine } from "../src/phone/typed-line";

describe("the last lines of the Terminal screen", () => {
	test("end at the lower of the cursor's row and the last row with text", () => {
		expect(lastLinesRow(3, ["a", "b", "", "", ""])).toBe(3);
		expect(lastLinesRow(0, ["a", "b", "", "c  ", ""])).toBe(3);
		expect(lastLinesRow(0, ["", "", ""])).toBe(0);
		expect(lastLinesRow(0, [])).toBe(0);
	});

	test("are measured in pixels from the top of the pane's content", () => {
		expect(lastLinesBottom(8, 15, 3)).toBe(68);
	});

	test("are put at the bottom of the pane, or the top when they fit", () => {
		expect(endTop(68, 150, 8)).toBe(0);
		expect(endTop(368, 150, 8)).toBe(226);
	});

	test("are followed from the person's own scrolls: in view or scrolled past follows, scrolled up does not", () => {
		const bottom = 368;
		expect(atLastLines({ scrollTop: 226, clientHeight: 150 }, bottom, 8)).toBe(true);
		expect(atLastLines({ scrollTop: 226 - AT_END + 1, clientHeight: 150 }, bottom, 8)).toBe(true);
		expect(atLastLines({ scrollTop: 226 - AT_END - 1, clientHeight: 150 }, bottom, 8)).toBe(false);
		expect(atLastLines({ scrollTop: 400, clientHeight: 150 }, bottom, 8)).toBe(true);
		expect(afterScroll({ scrollTop: 100, clientHeight: 150 }, bottom, 8)).toEqual({ following: false, top: 100 });
	});

	test("are not followed from up in the history, also when a program gives the history back (issue 1160)", () => {
		expect(afterScroll({ scrollTop: 400, clientHeight: 150 }, 368, 8, false)).toEqual({ following: false, top: 400 });
		expect(placeDrawn(FIRST_PLACE, false, 7)).toEqual({ following: false, top: 7 });
		expect(placeDrawn(FIRST_PLACE, true, 7)).toBe(FIRST_PLACE);
		const up = { following: false, top: 90 };
		expect(placeDrawn(up, false, 7)).toBe(up);
	});

	test("after a size change or output go to the end when followed and back to the old place when not", () => {
		expect(settledTop(FIRST_PLACE, 368, 150, 8)).toBe(226);
		expect(settledTop(FIRST_PLACE, 368, 300, 8)).toBe(76);
		expect(settledTop({ following: false, top: 90 }, 368, 150, 8)).toBe(90);
	});

	test("keeps about the same rows on top when the row height changes, and the same share across when the cell width does", () => {
		// 90px down at 15px rows is row 6: at 20px rows that is 120px.
		expect(scaledScroll(90, 15, 20)).toBe(120);
		expect(scaledScroll(90, 15, 7.5)).toBe(45);
		expect(scaledScroll(0, 15, 20)).toBe(0);
		// Nothing measured before or after: left as it was.
		expect(scaledScroll(90, 0, 20)).toBe(90);
		expect(scaledScroll(90, 15, 0)).toBe(90);
	});
});

describe("whether the pane may be moved", () => {
	const free = { selecting: false, now: false, fingerDown: false, rows: 24 };
	test("it may when nothing holds it", () => {
		expect(mayMovePane(free)).toBe(true);
	});
	test("never while text is selected, even asked for outright", () => {
		expect(mayMovePane({ ...free, selecting: true })).toBe(false);
		expect(mayMovePane({ ...free, selecting: true, now: true })).toBe(false);
	});
	test("not under a finger, unless asked for outright", () => {
		expect(mayMovePane({ ...free, fingerDown: true })).toBe(false);
		expect(mayMovePane({ ...free, fingerDown: true, now: true })).toBe(true);
	});
	test("not before xterm has rows", () => {
		expect(mayMovePane({ ...free, rows: 0 })).toBe(false);
	});
});

test("a cell is in view only whole in the pane, and not in the history below the screen (issue 1491)", () => {
	const screen = { left: 0, top: -40, right: 100, bottom: 160 };
	const pane = { left: 0, top: 0, right: 80, bottom: 100 };
	const inView = (row: number, col: number) => cellInView({ row, col }, screen, { rows: 10, cols: 10 }, pane);
	expect(inView(2, 0)).toBe(true);
	expect(inView(6, 7)).toBe(true);
	// Panned past, under the pane, and off to the side.
	expect([inView(1, 0), inView(7, 0), inView(2, 8)]).toEqual([false, false, false]);
	// A row under the screen is in the history below it, however much room the pane has.
	expect(cellInView({ row: 10, col: 0 }, screen, { rows: 10, cols: 10 }, { ...pane, bottom: 500 })).toBe(false);
});

test("the top line is put back only where output takes lines up under a pane that does not follow (issue 1491)", () => {
	const state = { following: false, normal: true, atNewest: true, fingerHolds: false, pinching: false };
	expect(mayPutBack(state)).toBe(true);
	for (const other of [{ following: true }, { normal: false }, { atNewest: false }, { fingerHolds: true }, { pinching: true }]) expect(mayPutBack({ ...state, ...other })).toBe(false);
});

test("what is typed shows while its row is out of view, told once a change, and goes once the pane follows (issue 1491)", () => {
	const state = { following: false, inView: false, text: "$ a" };
	const told: (string | null)[] = [];
	const line = createTypedLine({ following: () => state.following, inView: () => state.inView, text: () => state.text, tell: each => void told.push(each) });
	// Nothing was typed yet.
	line.show();
	line.typed();
	line.show();
	state.text = "$ ab";
	line.show();
	state.inView = true;
	line.show();
	state.inView = false;
	line.show();
	state.following = true;
	line.show();
	state.following = false;
	line.show();
	expect(told).toEqual(["$ a", "$ ab", null, "$ ab", null]);
});
