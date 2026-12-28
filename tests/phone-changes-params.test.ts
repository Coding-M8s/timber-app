import { describe, expect, test } from "bun:test";
import { readChangesParams, readDiffParams, readIssueDetailsParams, readWorktreeRequestParams } from "../src/shared/phone/changes-params";

const list = { repository: "/r", worktree: "/r-worktrees/w", compare: "uncommitted" as const };
const file = { area: "staged" as const, path: "src/a.txt", previousPath: null };

describe("the Changes list request", () => {
	test("takes repository, worktree, and the uncommitted comparison", () => {
		expect(readChangesParams(list)).toEqual(list);
		expect(readChangesParams({ ...list, extra: 1 })).toEqual(list);
	});

	test("takes the base comparison too, and never a ref", () => {
		expect(readChangesParams({ ...list, compare: "base" })).toEqual({ ...list, compare: "base" });
		expect(readChangesParams({ ...list, compare: "base", ref: "origin/main" })).toEqual({ ...list, compare: "base" });
	});

	test("refuses any other comparison, or none, with a reason naming both", () => {
		for (const bad of [{ ...list, compare: "Uncommitted" }, { ...list, compare: "origin/main" }, { ...list, compare: 1 }, { repository: "/r", worktree: "/w" }]) {
			expect(() => readChangesParams(bad)).toThrow("base or uncommitted");
		}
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

	test("never asks for a staged file's unstaged edits, which only the window shows with it", () => {
		expect(readDiffParams({ ...list, file, withUnstaged: true })).toEqual({ ...list, file });
	});

	test("takes the conflicted, base, and untracked areas of the base comparison", () => {
		const base = { ...list, compare: "base" as const };
		for (const area of ["conflicted", "base", "untracked"] as const) {
			expect(readDiffParams({ ...base, file: { ...file, area } })).toEqual({ ...base, file: { ...file, area } });
		}
	});

	test("refuses a pairing of comparison and area that the list never shows", () => {
		const base = { ...list, compare: "base" as const };
		for (const area of ["staged", "unstaged"]) expect(() => readDiffParams({ ...base, file: { ...file, area } })).toThrow("area");
		expect(() => readDiffParams({ ...list, file: { ...file, area: "base" } })).toThrow("area");
	});

	test("refuses an unknown area and a bad file", () => {
		expect(() => readDiffParams({ ...list, file: { ...file, area: 1 } })).toThrow("area");
		expect(() => readDiffParams({ ...list, file: { ...file, path: 5 } })).toThrow("path");
		expect(() => readDiffParams({ ...list, file: { ...file, previousPath: 5 } })).toThrow("previousPath");
		expect(() => readDiffParams({ ...list, file: { area: "staged", path: "a" } })).toThrow("previousPath");
		expect(() => readDiffParams({ ...list })).toThrow("file");
		expect(() => readDiffParams({ ...list, file: "a.txt" })).toThrow("file");
		expect(() => readDiffParams({ ...list, compare: "ref", file })).toThrow("base or uncommitted");
		expect(() => readDiffParams(null)).toThrow();
	});
});

describe("the worktree request, for the pull request comments and the linked issue", () => {
	test("takes a repository and a worktree and returns only those two", () => {
		expect(readWorktreeRequestParams({ repository: "/r", worktree: "/r-worktrees/w" })).toEqual({ repository: "/r", worktree: "/r-worktrees/w" });
		expect(readWorktreeRequestParams({ repository: "/r", worktree: "/w", branch: "main", extra: 1 })).toEqual({ repository: "/r", worktree: "/w" });
	});

	test("refuses a shape that is not an object, a missing or non-text path, and an empty one, with a reason", () => {
		for (const bad of [null, undefined, "x", 5, [], [{ repository: "/r", worktree: "/w" }]]) expect(() => readWorktreeRequestParams(bad)).toThrow();
		expect(() => readWorktreeRequestParams({ worktree: "/w" })).toThrow("repository");
		expect(() => readWorktreeRequestParams({ repository: "/r", worktree: 3 })).toThrow("worktree");
		expect(() => readWorktreeRequestParams({ repository: "", worktree: "/w" })).toThrow("repository");
		expect(() => readWorktreeRequestParams({ repository: "/r", worktree: "" })).toThrow("worktree");
	});
});

describe("the issue details request", () => {
	const issue = { repository: "/r", tracker: "jira" as const, key: "PROJ-12" };

	test("takes a repository, a tracker, and a key of its shape, and passes on nothing else", () => {
		expect(readIssueDetailsParams(issue)).toEqual(issue);
		expect(readIssueDetailsParams({ repository: "/r", tracker: "github", key: "41", url: "https://x" })).toEqual({ repository: "/r", tracker: "github", key: "41" });
		expect(readIssueDetailsParams({ repository: "/r", tracker: "linear", key: "ENG-7" })).toMatchObject({ tracker: "linear" });
	});

	test("refuses a shape that is not an object, an empty repository, another tracker, and a key of another shape", () => {
		for (const bad of [null, undefined, "x", 5, [], [issue]]) expect(() => readIssueDetailsParams(bad)).toThrow();
		expect(() => readIssueDetailsParams({ ...issue, repository: "" })).toThrow("repository");
		expect(() => readIssueDetailsParams({ ...issue, repository: 1 })).toThrow("repository");
		expect(() => readIssueDetailsParams({ ...issue, tracker: "gitlab" })).toThrow("tracker");
		expect(() => readIssueDetailsParams({ ...issue, tracker: "Jira" })).toThrow("tracker");
		expect(() => readIssueDetailsParams({ ...issue, key: "not a key" })).toThrow("key");
		expect(() => readIssueDetailsParams({ ...issue, key: "41" })).toThrow("key");
		expect(() => readIssueDetailsParams({ ...issue, key: 5 })).toThrow("key");
	});
});
