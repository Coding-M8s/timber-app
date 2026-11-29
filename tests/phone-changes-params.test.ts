import { describe, expect, test } from "bun:test";
import { readChangesParams, readDiffParams } from "../src/shared/phone/changes-params";

const list = { repository: "/r", worktree: "/r-worktrees/w", compare: "uncommitted" as const };
const file = { area: "staged" as const, path: "src/a.txt", previousPath: null };

describe("the Changes list request", () => {
	test("takes repository, worktree, and the uncommitted comparison", () => {
		expect(readChangesParams(list)).toEqual(list);
		expect(readChangesParams({ ...list, extra: 1 })).toEqual(list);
	});

	test("refuses any other comparison, or none, with a reason", () => {
		expect(() => readChangesParams({ ...list, compare: "base" })).toThrow("uncommitted");
		expect(() => readChangesParams({ repository: "/r", worktree: "/w" })).toThrow("uncommitted");
		expect(() => readChangesParams({ ...list, compare: "Uncommitted" })).toThrow("uncommitted");
	});

	test("refuses a shape that is not an object with text paths", () => {
		for (const bad of [null, undefined, "x", 5, [], [list]]) expect(() => readChangesParams(bad)).toThrow();
		expect(() => readChangesParams({ ...list, repository: 1 })).toThrow("repository");
		expect(() => readChangesParams({ ...list, worktree: null })).toThrow("worktree");
	});
});

describe("the diff request", () => {
	test("takes a listed file in the areas of the uncommitted list", () => {
		for (const area of ["conflicted", "staged", "unstaged", "untracked"] as const) {
			expect(readDiffParams({ ...list, file: { ...file, area } })).toEqual({ ...list, file: { ...file, area } });
		}
		expect(readDiffParams({ ...list, file: { ...file, previousPath: "old.txt" } }).file.previousPath).toBe("old.txt");
	});

	test("refuses the base area, an unknown area, and a bad file", () => {
		expect(() => readDiffParams({ ...list, file: { ...file, area: "base" } })).toThrow("area");
		expect(() => readDiffParams({ ...list, file: { ...file, area: 1 } })).toThrow("area");
		expect(() => readDiffParams({ ...list, file: { ...file, path: 5 } })).toThrow("path");
		expect(() => readDiffParams({ ...list, file: { ...file, previousPath: 5 } })).toThrow("previousPath");
		expect(() => readDiffParams({ ...list, file: { area: "staged", path: "a" } })).toThrow("previousPath");
		expect(() => readDiffParams({ ...list })).toThrow("file");
		expect(() => readDiffParams({ ...list, file: "a.txt" })).toThrow("file");
		expect(() => readDiffParams({ ...list, compare: "base", file })).toThrow("uncommitted");
		expect(() => readDiffParams(null)).toThrow();
	});
});
