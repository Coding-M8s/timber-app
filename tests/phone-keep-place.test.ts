import { describe, expect, test } from "bun:test";
import { remember, restoreBy } from "../src/shared/keep-place";

describe("the place kept in a list", () => {
	const row = { id: "row" };

	test("is the first row in view and its offset from the top edge, or the top", () => {
		expect(remember(300, { row, top: 130 }, 100)).toEqual({ kind: "row", row, offset: 30 });
		expect(remember(0, { row, top: 130 }, 100)).toEqual({ kind: "top" });
		expect(remember(1, { row, top: 130 }, 100)).toEqual({ kind: "top" });
		expect(remember(300, null, 100)).toEqual({ kind: "top" });
	});

	test("is put back by the pixels the row is off, or not at all when it is within half a pixel", () => {
		const place = remember(300, { row, top: 130 }, 100);
		expect(restoreBy(place, 300, 190, 100)).toBe(60);
		expect(restoreBy(place, 300, 40, 100)).toBe(-90);
		expect(restoreBy(place, 300, 130.4, 100)).toBeNull();
		expect(restoreBy(place, 300, null, 100)).toBeNull();
	});

	test("at the top stays at the top", () => {
		expect(restoreBy({ kind: "top" }, 80, 0, 0)).toBe(-80);
		expect(restoreBy({ kind: "top" }, 0, 0, 0)).toBeNull();
	});
});
