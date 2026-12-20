import { describe, expect, test } from "bun:test";
import { beforeInOrder, blockOf, pinnedFirst, stepInBlock } from "../src/mainview/sidebar-pins";

const rows = ["/a", "/b", "/c", "/d"].map(path => ({ path }));

describe("pinnedFirst", () => {
	test("puts the pinned rows first, each block in its saved order", () => {
		expect(pinnedFirst(rows, ["/d", "/b"]).map(row => row.path)).toEqual(["/b", "/d", "/a", "/c"]);
	});

	test("answers the same array when nothing moves, and ignores a pin of a row not listed", () => {
		expect(pinnedFirst(rows, [])).toBe(rows);
		expect(pinnedFirst(rows, ["/a"])).toBe(rows);
		expect(pinnedFirst(rows, ["/gone"])).toBe(rows);
	});
});

describe("moving inside a block", () => {
	// As shown: /b and /d pinned, then /a and /c.
	const order = ["/b", "/d", "/a", "/c"];
	const pins = ["/b", "/d"];

	test("a row's block is the pinned rows or the others", () => {
		expect(blockOf(order, pins, "/d")).toEqual(["/b", "/d"]);
		expect(blockOf(order, pins, "/a")).toEqual(["/a", "/c"]);
	});

	test("the end of the pinned block is before the first row that is not pinned, and the other block's end is the end", () => {
		expect(beforeInOrder(order, pins, "/b", null)).toBe("/a");
		expect(beforeInOrder(order, pins, "/a", null)).toBeNull();
		expect(beforeInOrder(["/b", "/d"], pins, "/b", null)).toBeNull();
	});

	test("a place in the other block is refused", () => {
		expect(beforeInOrder(order, pins, "/a", "/b")).toBeUndefined();
		expect(beforeInOrder(order, pins, "/b", "/c")).toBeUndefined();
		expect(beforeInOrder(order, pins, "/d", "/b")).toBe("/b");
	});

	test("Alt+Up and Alt+Down stop at the block's edges", () => {
		expect(stepInBlock(order, pins, "/b", -1)).toBeUndefined();
		expect(stepInBlock(order, pins, "/d", 1)).toBeUndefined();
		expect(stepInBlock(order, pins, "/a", -1)).toBeUndefined();
		expect(stepInBlock(order, pins, "/b", 1)).toBe("/a");
		expect(stepInBlock(order, pins, "/c", -1)).toBe("/a");
		expect(stepInBlock(order, pins, "/a", 1)).toBeNull();
	});
});
