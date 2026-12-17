import { describe, expect, test } from "bun:test";
import type { TreeRow } from "../src/mainview/file-tree";
import { BLOCK_PIXELS, BLOCK_ROWS, TREE_ROW, drawPlan, noteBlocks, placeToShow, rowTop } from "../src/phone/tree-blocks";

const entry = (index: number): TreeRow => ({ kind: "entry", id: `f${index}`, entry: { name: `f${index}`, path: `f${index}`, kind: "file", ignored: false }, level: 1, expanded: null, position: index + 1, count: 1 });
const note = (index: number): TreeRow => ({ kind: "note", id: `note:${index}`, level: 1, text: "more", failure: false });
const entries = (count: number) => Array.from({ length: count }, (_, index) => entry(index));
const none: ReadonlySet<number> = new Set();

describe("which blocks of the tree are drawn", () => {
	test("no rows, no pieces", () => {
		expect(drawPlan(0, none, { top: 0, height: 800 }, null)).toEqual([]);
	});

	test("a short tree is drawn whole", () => {
		expect(drawPlan(30, none, { top: 0, height: 800 }, null)).toEqual([{ kind: "rows", from: 0, to: 30 }]);
	});

	test("at the top, the view's blocks and one more are drawn, the rest is one placeholder of its rows times 44", () => {
		const plan = drawPlan(5000, none, { top: 0, height: 800 }, null);
		expect(plan).toEqual([{ kind: "rows", from: 0, to: 2 * BLOCK_ROWS }, { kind: "gap", from: 2 * BLOCK_ROWS, to: 5000, height: (5000 - 2 * BLOCK_ROWS) * TREE_ROW }]);
	});

	test("deep in the tree, a placeholder above, the blocks around the view, a placeholder below; the heights add up to the whole tree", () => {
		const top = 2500 * TREE_ROW;
		const plan = drawPlan(5000, none, { top, height: 800 }, null);
		expect(plan.map(piece => piece.kind)).toEqual(["gap", "rows", "gap"]);
		const drawn = plan[1]!;
		// The view's rows are inside the drawn stretch, with a block to spare on each side.
		expect(drawn.from * TREE_ROW).toBeLessThanOrEqual(top - BLOCK_PIXELS);
		expect(drawn.to * TREE_ROW).toBeGreaterThanOrEqual(top + 800 + BLOCK_PIXELS);
		expect(plan[0]).toMatchObject({ from: 0, to: drawn.from, height: drawn.from * TREE_ROW });
		expect(plan[2]).toMatchObject({ from: drawn.to, to: 5000, height: (5000 - drawn.to) * TREE_ROW });
		// Every row is in exactly one piece, in order.
		expect(plan.reduce((end, piece) => (piece.from === end ? piece.to : -1), 0)).toBe(5000);
	});

	test("at the very end the last row is drawn, and a place past the end or above the start is clamped", () => {
		const end = drawPlan(5000, none, { top: 5000 * TREE_ROW, height: 800 }, null);
		expect(end.at(-1)).toMatchObject({ kind: "rows", to: 5000 });
		expect(drawPlan(5000, none, { top: 99_999_999, height: 800 }, null).at(-1)).toMatchObject({ kind: "rows", to: 5000 });
		expect(drawPlan(5000, none, { top: -300, height: 800 }, null)[0]).toMatchObject({ kind: "rows", from: 0 });
	});

	test("a block with a note is always drawn, so its height may be more than 44px", () => {
		const rows = [...entries(2000), note(1), ...entries(2000)];
		const notes = noteBlocks(rows);
		expect([...notes]).toEqual([Math.floor(2000 / BLOCK_ROWS)]);
		const plan = drawPlan(rows.length, notes, { top: 0, height: 800 }, null);
		expect(plan.map(piece => piece.kind)).toEqual(["rows", "gap", "rows", "gap"]);
		expect(plan[2]).toMatchObject({ from: 2000, to: 2000 + BLOCK_ROWS });
		// The gaps hold entries only, so their heights are exact.
		for (const piece of plan) if (piece.kind === "gap") expect(rows.slice(piece.from, piece.to).every(row => row.kind === "entry")).toBe(true);
	});

	test("the block of the focused row is drawn, and a focus that is gone from the rows is ignored", () => {
		const far = drawPlan(5000, none, { top: 0, height: 800 }, 3000);
		expect(far.map(piece => piece.kind)).toEqual(["rows", "gap", "rows", "gap"]);
		expect(far[2]).toMatchObject({ from: 3000 - (3000 % BLOCK_ROWS), to: 3000 - (3000 % BLOCK_ROWS) + BLOCK_ROWS });
		expect(drawPlan(5000, none, { top: 0, height: 800 }, -1)).toEqual(drawPlan(5000, none, { top: 0, height: 800 }, null));
		expect(drawPlan(5000, none, { top: 0, height: 800 }, 9999)).toEqual(drawPlan(5000, none, { top: 0, height: 800 }, null));
	});

	test("20,000 rows draw a bounded number of rows at the top, in the middle, and at the end, and the heights add up", () => {
		const count = 20_000;
		for (const top of [0, 10_000 * TREE_ROW, count * TREE_ROW]) {
			const plan = drawPlan(count, none, { top, height: 800 }, null);
			const drawn = plan.filter(piece => piece.kind === "rows").reduce((sum, piece) => sum + piece.to - piece.from, 0);
			expect(drawn).toBeLessThanOrEqual(3 * BLOCK_ROWS);
			expect(drawn).toBeGreaterThan(0);
			// Drawn rows are 44px each and the placeholders hold the rest: the whole tree's height, to the pixel.
			const height = plan.reduce((sum, piece) => sum + (piece.kind === "gap" ? piece.height : (piece.to - piece.from) * TREE_ROW), 0);
			expect(height).toBe(count * TREE_ROW);
			expect(plan.reduce((end, piece) => (piece.from === end ? piece.to : -1), 0)).toBe(count);
		}
	});

	test("a last block that is not full has its own height", () => {
		const plan = drawPlan(BLOCK_ROWS * 10 + 7, none, { top: 0, height: 100 }, null);
		expect(plan.at(-1)).toMatchObject({ kind: "gap", to: BLOCK_ROWS * 10 + 7, height: (BLOCK_ROWS * 10 + 7 - 2 * BLOCK_ROWS) * TREE_ROW });
	});
});

describe("where a row is, and bringing it into view", () => {
	test("a row's top is its index times 44", () => {
		expect(rowTop(0)).toBe(0);
		expect(rowTop(10)).toBe(440);
	});

	test("a row in view leaves the place, one above goes to its top, one below to its foot", () => {
		expect(placeToShow(500, 400, 800)).toBe(400);
		expect(placeToShow(100, 400, 800)).toBe(100);
		expect(placeToShow(2000, 400, 800)).toBe(2000 + TREE_ROW - 800);
		expect(placeToShow(400 + 800 - TREE_ROW, 400, 800)).toBe(400);
	});
});

describe("notes", () => {
	test("only blocks with a note are listed", () => {
		expect([...noteBlocks(entries(200))]).toEqual([]);
		expect([...noteBlocks([...entries(BLOCK_ROWS - 1), note(1), note(2)])].sort()).toEqual([0, 1]);
	});
});
