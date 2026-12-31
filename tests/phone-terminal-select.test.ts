import { describe, expect, test } from "bun:test";
import {
	type Cell,
	type Geometry,
	type TappedLink,
	type WordRow,
	before,
	cellAt,
	actOnClick,
	cellCentre,
	edgeDirection,
	extendWord,
	handlePoint,
	isTap,
	linkNear,
	linkOfLift,
	shownPart,
	pointInBox,
	rowOfLine,
	swallowsLift,
	ordered,
	pushDirection,
	selectArguments,
	wordAt,
} from "../src/phone/terminal-select";

const geometry: Geometry = { left: 10, top: 100, cellWidth: 8, cellHeight: 16, cols: 20, rows: 5, viewportY: 30 };
const cell = (col: number, row: number): Cell => ({ col, row });

/** A row of text, one cell per character, padded with empty cells to 20 columns. */
const row = (text: string, wrapped = false): WordRow => ({
	cells: Array.from({ length: 20 }, (_, col) => ({ chars: text[col] === undefined || text[col] === " " ? "" : text[col]!, width: 1 })),
	wrapped,
});
const rows = (...lines: (string | WordRow)[]) => (at: number): WordRow | null => {
	const line = lines[at];
	return line === undefined ? null : typeof line === "string" ? row(line) : line;
};

describe("cellAt", () => {
	test("maps a point to a column and a row of the whole buffer, from the screen's own top row", () => {
		expect(cellAt({ x: 10, y: 100 }, geometry)).toEqual(cell(0, 30));
		expect(cellAt({ x: 10 + 8 * 3 + 7, y: 100 + 16 * 2 + 15 }, geometry)).toEqual(cell(3, 32));
	});

	test("holds a point past an edge to the cell at that edge", () => {
		expect(cellAt({ x: -50, y: -50 }, geometry)).toEqual(cell(0, 30));
		expect(cellAt({ x: 900, y: 900 }, geometry)).toEqual(cell(19, 34));
	});
});

describe("ordering", () => {
	test("before compares rows, then columns", () => {
		expect(before(cell(5, 1), cell(0, 2))).toBe(true);
		expect(before(cell(2, 2), cell(1, 2))).toBe(false);
		expect(before(cell(1, 2), cell(1, 2))).toBe(false);
	});

	test("ordered puts crossed handles in reading order", () => {
		expect(ordered(cell(9, 4), cell(1, 2))).toEqual({ start: cell(1, 2), end: cell(9, 4) });
		expect(ordered(cell(1, 2), cell(9, 4))).toEqual({ start: cell(1, 2), end: cell(9, 4) });
	});
});

describe("selectArguments", () => {
	test("counts both end cells, in one row and across rows", () => {
		expect(selectArguments(cell(3, 7), cell(6, 7), 20)).toEqual({ column: 3, row: 7, length: 4 });
		expect(selectArguments(cell(18, 7), cell(1, 9), 20)).toEqual({ column: 18, row: 7, length: 2 * 20 + (1 - 18) + 1 });
	});

	test("the same cell twice is one cell, and crossed ends give the same selection", () => {
		expect(selectArguments(cell(3, 7), cell(3, 7), 20).length).toBe(1);
		expect(selectArguments(cell(6, 8), cell(3, 7), 20)).toEqual(selectArguments(cell(3, 7), cell(6, 8), 20));
	});
});

describe("extendWord", () => {
	const word = { start: cell(4, 10), end: cell(8, 10) };
	test("past the word, the far end follows the finger", () => {
		expect(extendWord(word, cell(15, 11))).toEqual([word.start, cell(15, 11)]);
	});
	test("before the word, the word's end stays and the start follows", () => {
		expect(extendWord(word, cell(1, 9))).toEqual([word.end, cell(1, 9)]);
	});
	test("inside the word, the word stays whole", () => {
		expect(extendWord(word, cell(6, 10))).toEqual([word.start, word.end]);
	});
});

describe("handlePoint", () => {
	test("the start handle is at the cell's left edge, the end handle at its right, both under it", () => {
		expect(handlePoint(cell(3, 31), "start", geometry)).toEqual({ x: 24, y: 32 });
		expect(handlePoint(cell(3, 31), "end", geometry)).toEqual({ x: 32, y: 32 });
	});

	test("null when the row is above or below the screen", () => {
		expect(handlePoint(cell(3, 29), "start", geometry)).toBeNull();
		expect(handlePoint(cell(3, 35), "end", geometry)).toBeNull();
		expect(handlePoint(cell(3, 34), "end", geometry)).not.toBeNull();
	});
});

describe("cellCentre", () => {
	test("is the middle of the cell in page pixels", () => {
		expect(cellCentre(cell(2, 32), geometry)).toEqual({ x: 10 + 2.5 * 8, y: 100 + 2.5 * 16 });
	});
});

describe("edgeDirection", () => {
	const pane = { left: 0, top: 100, right: 390, bottom: 600 };
	test("near the top or the bottom, and the sides", () => {
		expect(edgeDirection({ x: 200, y: 110 }, pane)).toEqual({ x: 0, y: -1 });
		expect(edgeDirection({ x: 200, y: 590 }, pane)).toEqual({ x: 0, y: 1 });
		expect(edgeDirection({ x: 5, y: 300 }, pane)).toEqual({ x: -1, y: 0 });
		expect(edgeDirection({ x: 380, y: 590 }, pane)).toEqual({ x: 1, y: 1 });
	});
	test("in the middle, and just outside the zone, nothing", () => {
		expect(edgeDirection({ x: 200, y: 300 }, pane)).toEqual({ x: 0, y: 0 });
		expect(edgeDirection({ x: 200, y: 132 }, pane)).toEqual({ x: 0, y: 0 });
		expect(edgeDirection({ x: 200, y: 131 }, pane)).toEqual({ x: 0, y: -1 });
	});
});

describe("wordAt", () => {
	test("takes the word under a cell, to xterm's separators", () => {
		const at = rows("run src/phone/x.ts now");
		expect(wordAt(cell(6, 0), at)).toEqual({ start: cell(4, 0), end: cell(17, 0) });
		expect(wordAt(cell(4, 0), at)).toEqual({ start: cell(4, 0), end: cell(17, 0) });
		expect(wordAt(cell(17, 0), at)).toEqual({ start: cell(4, 0), end: cell(17, 0) });
	});

	test("stops at brackets, quotes, commas and backticks", () => {
		const at = rows("f(a_b,'c')`d`");
		expect(wordAt(cell(2, 0), at)).toEqual({ start: cell(2, 0), end: cell(4, 0) });
		expect(wordAt(cell(7, 0), at)).toEqual({ start: cell(7, 0), end: cell(7, 0) });
		expect(wordAt(cell(11, 0), at)).toEqual({ start: cell(11, 0), end: cell(11, 0) });
	});

	test("on a blank cell takes the nearest word on that row, the left one on a tie", () => {
		const at = rows("ab     cd");
		expect(wordAt(cell(3, 0), at)).toEqual({ start: cell(0, 0), end: cell(1, 0) });
		expect(wordAt(cell(5, 0), at)).toEqual({ start: cell(7, 0), end: cell(8, 0) });
		expect(wordAt(cell(4, 0), at)).toEqual({ start: cell(0, 0), end: cell(1, 0) });
		expect(wordAt(cell(19, 0), at)).toEqual({ start: cell(7, 0), end: cell(8, 0) });
	});

	test("a separator counts as blank", () => {
		expect(wordAt(cell(2, 0), rows("ab (cd)"))).toEqual({ start: cell(0, 0), end: cell(1, 0) });
	});

	test("none on the row means no word", () => {
		expect(wordAt(cell(3, 1), rows("abc", "    ()  "))).toBeNull();
		expect(wordAt(cell(3, 5), rows("abc"))).toBeNull();
	});

	test("runs across rows that wrapped, from either row", () => {
		// "start " then a word that fills the first row's 20 columns and goes on in the second.
		const wrapped = rows(row("start 01234567890123"), row("4567 end", true), "next");
		expect(wordAt(cell(18, 0), wrapped)).toEqual({ start: cell(6, 0), end: cell(3, 1) });
		expect(wordAt(cell(1, 1), wrapped)).toEqual({ start: cell(6, 0), end: cell(3, 1) });
	});

	test("a row that is not wrapped starts its own word", () => {
		const at = rows("0123456789012345678x", "yz");
		expect(wordAt(cell(0, 1), at)).toEqual({ start: cell(0, 1), end: cell(1, 1) });
	});

	test("holds a wide character whole: the second cell of one finds its first", () => {
		const wide: WordRow = { cells: [{ chars: "a", width: 1 }, { chars: "世", width: 2 }, { chars: "", width: 0 }, { chars: "b", width: 1 }, { chars: "", width: 1 }], wrapped: false };
		const at = (n: number) => (n === 0 ? wide : null);
		expect(wordAt(cell(2, 0), at)).toEqual({ start: cell(0, 0), end: cell(3, 0) });
		expect(wordAt(cell(1, 0), at)).toEqual({ start: cell(0, 0), end: cell(3, 0) });
	});

	test("a wide character ends a word with its second cell inside", () => {
		const wide: WordRow = { cells: [{ chars: "x", width: 1 }, { chars: " ", width: 1 }, { chars: "世", width: 2 }, { chars: "", width: 0 }, { chars: "", width: 1 }], wrapped: false };
		expect(wordAt(cell(2, 0), n => (n === 0 ? wide : null))).toEqual({ start: cell(2, 0), end: cell(3, 0) });
	});
});

describe("pushDirection", () => {
	const pane = { left: 0, top: 100, right: 390, bottom: 600 };
	const from = { x: 200, y: 110 };

	test("a drag that began inside the zone does not push until the finger moved past the slop toward the edge", () => {
		expect(pushDirection(from, { x: 200, y: 110 }, pane)).toEqual({ x: 0, y: 0 });
		expect(pushDirection(from, { x: 260, y: 105 }, pane)).toEqual({ x: 0, y: 0 });
		expect(pushDirection(from, { x: 200, y: 100 }, pane)).toEqual({ x: 0, y: 0 });
		expect(pushDirection(from, { x: 200, y: 99 }, pane)).toEqual({ x: 0, y: -1 });
	});

	test("moving away from an edge does not push it, and each axis and direction stands on its own", () => {
		expect(pushDirection({ x: 200, y: 590 }, { x: 200, y: 560 }, pane)).toEqual({ x: 0, y: 0 });
		expect(pushDirection({ x: 200, y: 590 }, { x: 200, y: 599 }, pane)).toEqual({ x: 0, y: 0 });
		expect(pushDirection({ x: 200, y: 590 }, { x: 200, y: 601 }, pane)).toEqual({ x: 0, y: 1 });
		expect(pushDirection({ x: 20, y: 110 }, { x: 5, y: 120 }, pane)).toEqual({ x: -1, y: 0 });
		expect(pushDirection({ x: 380, y: 590 }, { x: 389, y: 599 }, pane)).toEqual({ x: 0, y: 0 });
		expect(pushDirection({ x: 380, y: 590 }, { x: 395, y: 611 }, pane)).toEqual({ x: 1, y: 1 });
	});

	test("a drag from the middle to an edge pushes at once", () => {
		expect(pushDirection({ x: 200, y: 400 }, { x: 200, y: 105 }, pane)).toEqual({ x: 0, y: -1 });
	});
});

describe("pointInBox", () => {
	const box = { left: 10, top: 20, right: 50, bottom: 60 };
	test("edges count, outside does not", () => {
		expect(pointInBox({ x: 10, y: 20 }, box)).toBe(true);
		expect(pointInBox({ x: 50, y: 60 }, box)).toBe(true);
		expect(pointInBox({ x: 30, y: 40 }, box)).toBe(true);
		for (const point of [{ x: 9, y: 40 }, { x: 51, y: 40 }, { x: 30, y: 19 }, { x: 30, y: 61 }]) expect(pointInBox(point, box)).toBe(false);
	});
});

describe("a lift on the pane", () => {
	const press = { dead: false, recognized: false, at: 1000 };
	test("is a tap when quick, still, not a long press, and text is selected", () => {
		expect(isTap(press, 1100, true)).toBe(true);
		expect(isTap(press, 1449, true)).toBe(true);
	});
	test("is not a tap when slow, drifted, a long press, or nothing is selected", () => {
		expect(isTap(press, 1450, true)).toBe(false);
		expect(isTap({ ...press, dead: true }, 1100, true)).toBe(false);
		expect(isTap({ ...press, recognized: true }, 1100, true)).toBe(false);
		expect(isTap(press, 1100, false)).toBe(false);
	});
	test("swallows the touchend of a long press or a tap that ends a selection, and only when it can", () => {
		expect(swallowsLift({ ...press, recognized: true }, false, true)).toBe(true);
		expect(swallowsLift(press, true, true)).toBe(true);
		expect(swallowsLift(press, false, true)).toBe(false);
		expect(swallowsLift({ ...press, recognized: true }, true, false)).toBe(false);
	});
});

describe("rowOfLine", () => {
	const line = (chars: string[], isWrapped = false) => ({
		isWrapped,
		getCell: (col: number) => (chars[col] === undefined ? undefined : { getChars: () => chars[col]!, getWidth: () => (chars[col] === "\u4e16" ? 2 : 1) }),
	});
	test("reads every column's characters and width, and whether the line wrapped", () => {
		expect(rowOfLine(line(["a", "\u4e16", ""], true), 3)).toEqual({ cells: [{ chars: "a", width: 1 }, { chars: "\u4e16", width: 2 }, { chars: "", width: 1 }], wrapped: true });
	});
	test("a column past the line's end is an empty cell", () => {
		expect(rowOfLine(line(["a"]), 3)).toEqual({ cells: [{ chars: "a", width: 1 }, { chars: "", width: 1 }, { chars: "", width: 1 }], wrapped: false });
	});
	test("null past the buffer", () => {
		expect(rowOfLine(undefined, 3)).toBeNull();
	});
});

describe("tapping a link (issue 812)", () => {
	const link = { address: "https://example.com/", shown: "https://example.com/" };
	const press = { dead: false, recognized: false, at: 1000, link };
	const opens = (held: typeof press, now: number, selecting: boolean, cancelable: boolean, type = "touchend") => linkOfLift(held, now, selecting, { type, cancelable }) === link;
	test("a quick, still, one-finger lift opens the link it went down on; a touch the browser took away, a swipe, a long press, a lift while text is selected, and the end of a scroll do not", () => {
		expect(opens(press, 1100, false, true)).toBe(true);
		expect(opens(press, 1450, false, true)).toBe(false);
		expect(opens({ ...press, dead: true }, 1100, false, true)).toBe(false);
		expect(opens({ ...press, recognized: true }, 1100, false, true)).toBe(false);
		expect(opens(press, 1100, true, true)).toBe(false);
		expect(opens(press, 1100, false, false)).toBe(false);
		expect(opens(press, 1100, false, true, "touchcancel")).toBe(false);
		expect(linkOfLift({ ...press, link: null }, 1100, false, { type: "touchend", cancelable: true })).toBeNull();
	});

	const screen = { left: 0, top: 0, right: 100, bottom: 100 };
	/** Two links, on the rows from 20 to 30 and from 40 to 50, from x 20 to 60. */
	const linkAt = ({ x, y }: { x: number; y: number }) => {
		const address = x < 20 || x > 60 ? null : y >= 20 && y < 30 ? "first" : y >= 40 && y < 50 ? "second" : null;
		return address === null ? null : { address, shown: address };
	};
	test("the link under the finger wins, also with another near", () => {
		expect(linkNear({ x: 30, y: 29 }, screen, linkAt, 15)?.address).toBe("first");
	});
	test("a near miss takes the only link in reach, and neither of two", () => {
		expect(linkNear({ x: 30, y: 15 }, screen, linkAt)?.address).toBe("first");
		expect(linkNear({ x: 65, y: 25 }, screen, linkAt)?.address).toBe("first");
		expect(linkNear({ x: 30, y: 35 }, screen, linkAt)).toBeNull();
		expect(linkNear({ x: 30, y: 75 }, screen, linkAt)).toBeNull();
	});
	test("a link scrolled out of the pane is not near", () => {
		const pane = { left: 0, top: 31, right: 80, bottom: 90 };
		expect(shownPart(screen, pane)).toEqual({ left: 0, top: 31, right: 80, bottom: 90 });
		expect(linkNear({ x: 30, y: 33 }, shownPart(screen, pane), linkAt)).toBeNull();
		expect(linkNear({ x: 30, y: 33 }, screen, linkAt)?.address).toBe("first");
	});
	test("points outside the screen are never asked for: xterm would answer for the cell at its edge", () => {
		const asked: number[] = [];
		linkNear({ x: 3, y: 3 }, screen, at => (asked.push(at.x, at.y), null));
		expect(Math.min(...asked)).toBeGreaterThanOrEqual(0);
	});
});

describe("a mouse click on the terminal", () => {
	const link = { kind: "url", url: "https://example.com/" } as unknown as TappedLink;

	/** What a click that went down at 10, 10 did. */
	function clicked(at: { x: number; y: number }, on: { link?: typeof link; tap?: boolean; held?: boolean } = {}) {
		const did: unknown[] = [];
		const held = on.held === false ? null : { start: { x: 10, y: 10 }, link: on.link ?? null, tap: on.tap === false ? null : () => void did.push("tap") };
		actOnClick(held, at, opened => void did.push(opened));
		return did;
	}

	test("opens the link it went down on, and otherwise does what a tap does", () => {
		expect(clicked({ x: 12, y: 12 }, { link })).toEqual([link]);
		expect(clicked({ x: 10, y: 10 })).toEqual(["tap"]);
		expect(clicked({ x: 10, y: 10 }, { tap: false })).toEqual([]);
	});

	test("does nothing after a drag, or with no press of the left button", () => {
		expect(clicked({ x: 40, y: 10 }, { link })).toEqual([]);
		expect(clicked({ x: 10, y: 10 }, { held: false })).toEqual([]);
	});
});
