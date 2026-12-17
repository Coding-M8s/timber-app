import { describe, expect, test } from "bun:test";
import { WORKTREE_COLORS, WORKTREE_COLORS_LABELS, WORKTREE_COLORS_NOTE, WORKTREE_COLORS_TITLE, readWorktreeColors } from "../src/phone/worktree-colors";

describe("the phone's Worktree colors setting (issue 912)", () => {
	test("is Full color until a choice is saved, and a saved value that is not a choice reads as Full color", () => {
		expect(readWorktreeColors(null)).toBe("full");
		expect(readWorktreeColors(undefined)).toBe("full");
		for (const value of ["", "Full", "sepia", "EDGE", 1, {}, []]) expect(readWorktreeColors(value)).toBe("full");
	});

	test("reads each choice it offers back", () => {
		expect(WORKTREE_COLORS).toEqual(["full", "edge"]);
		for (const colors of WORKTREE_COLORS) expect(readWorktreeColors(colors)).toBe(colors);
	});

	test("names its choices and says what a press does and where the choice stays", () => {
		expect(WORKTREE_COLORS_TITLE).toBe("Worktree colors");
		expect(WORKTREE_COLORS.map(colors => WORKTREE_COLORS_LABELS[colors])).toEqual(["Full color", "Left edge only"]);
		expect(WORKTREE_COLORS_NOTE).toContain("Press and hold");
		expect(WORKTREE_COLORS_NOTE).toContain("stays on this phone");
	});
});
