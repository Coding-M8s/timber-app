import { describe, expect, test } from "bun:test";
import { movedRow } from "../src/mainview/file-tree";

describe("movedRow", () => {
	test("Down moves one row, from the first when none is focused, and stops at the last", () => {
		expect(movedRow(3, -1, "ArrowDown")).toBe(0);
		expect(movedRow(3, 0, "ArrowDown")).toBe(1);
		expect(movedRow(3, 2, "ArrowDown")).toBe(2);
	});

	test("Up moves one row and stops at the first", () => {
		expect(movedRow(3, 2, "ArrowUp")).toBe(1);
		expect(movedRow(3, 0, "ArrowUp")).toBe(0);
		expect(movedRow(3, -1, "ArrowUp")).toBe(0);
	});

	test("Home and End jump to the first and the last row", () => {
		expect(movedRow(4, 2, "Home")).toBe(0);
		expect(movedRow(4, 1, "End")).toBe(3);
	});

	test("another key moves nothing", () => {
		expect(movedRow(4, 1, "a")).toBeNull();
	});
});
