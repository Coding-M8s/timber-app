import { describe, expect, test } from "bun:test";
import { describeFilePathCopy, forgetUnlisted, settleTabs } from "../src/mainview/file-view-format";
import type { AppState } from "../src/mainview/store/state";

const file = (id: string, worktree: string) => ({ id, worktree });
const state = (files: Record<string, unknown>, diffs: Record<string, unknown>, ids: string[], shownDocs: Record<string, string> = {}, commitDiffs: Record<string, unknown> = {}) =>
	({ files, diffs, commitDiffs, shownDocs, repositories: [{ worktrees: ids.map(id => ({ id })) }] }) as unknown as Pick<AppState, "files" | "diffs" | "commitDiffs" | "shownDocs" | "repositories">;

describe("forgetting the tabs of worktrees that left the list", () => {
	test("changes nothing with nothing open", () => {
		expect(forgetUnlisted(state({}, {}, []))).toEqual({});
	});

	test("gives back only what changed", () => {
		const a = file("doc-1", "a");
		expect<unknown>(forgetUnlisted(state({ "doc-1": a, "doc-2": file("doc-2", "gone") }, { "doc-3": file("doc-3", "a") }, ["a"]))).toEqual({ files: { "doc-1": a } });
		expect<unknown>(forgetUnlisted(state({ "doc-1": a }, { "doc-3": file("doc-3", "gone") }, ["a"]))).toEqual({ diffs: {} });
		expect<unknown>(forgetUnlisted(state({}, {}, ["a"], {}, { "doc-4": file("doc-4", "gone"), "doc-5": file("doc-5", "a") }))).toEqual({ commitDiffs: { "doc-5": file("doc-5", "a") } });
	});
});

describe("settling the shown tabs", () => {
	test("a worktree's shown tab that is gone gives way to its chip", () => {
		const a = file("doc-1", "a");
		expect<unknown>(settleTabs(state({ "doc-1": a }, {}, ["a", "b"], { a: "doc-1", b: "doc-2" }))).toEqual({ shownDocs: { a: "doc-1" } });
		expect(settleTabs(state({ "doc-1": a }, {}, ["a"], { a: "doc-1" }))).toBeNull();
		// A commit's diff tab that shows stays shown (issue 836).
		expect(settleTabs(state({}, {}, ["a"], { a: "doc-4" }, { "doc-4": file("doc-4", "a") }))).toBeNull();
		expect<unknown>(settleTabs(state({ "doc-1": a }, {}, [], { a: "doc-1" }))).toEqual({ files: {}, shownDocs: {} });
	});
});

test("Copy path says which path was copied, or that it was not", () => {
	expect(describeFilePathCopy("src/a.ts", true)).toBe("Copied the path src/a.ts.");
	expect(describeFilePathCopy("/tmp/a.log", false)).toBe("The path /tmp/a.log could not be put on the clipboard.");
});
