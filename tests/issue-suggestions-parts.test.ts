import { describe, expect, test } from "bun:test";
import { arrowTarget } from "../src/mainview/components/worktree-modes/issue-suggestions";

describe("where an arrow key moves the highlight", () => {
	test("from nothing highlighted, Down goes to the first issue and Up to the last", () => {
		expect(arrowTarget(3, -1, 1)).toBe(0);
		expect(arrowTarget(3, -1, -1)).toBe(2);
	});

	test("moves one issue at a time, wrapping around at either end", () => {
		expect(arrowTarget(3, 0, 1)).toBe(1);
		expect(arrowTarget(3, 2, 1)).toBe(0);
		expect(arrowTarget(3, 1, -1)).toBe(0);
		expect(arrowTarget(3, 0, -1)).toBe(2);
	});

	test("stays on the only issue of a list of one", () => {
		expect(arrowTarget(1, 0, 1)).toBe(0);
		expect(arrowTarget(1, 0, -1)).toBe(0);
	});
});
