import { describe, expect, test } from "bun:test";
import { forgetUnlisted, tabGivingWay } from "../src/mainview/file-view-format";
import type { AppState } from "../src/mainview/store/state";

const state = (files: Record<string, unknown>, diffs: Record<string, unknown>, ids: string[]) =>
	({ files, diffs, repositories: [{ worktrees: ids.map(id => ({ id })) }] }) as unknown as Pick<AppState, "files" | "diffs" | "repositories">;

describe("forgetting the tabs of worktrees that left the list", () => {
	test("changes nothing with nothing open", () => {
		expect(forgetUnlisted(state({}, {}, []))).toEqual({});
	});

	test("gives back only what changed", () => {
		expect<unknown>(forgetUnlisted(state({ a: 1, gone: 2 }, { a: 3 }, ["a"]))).toEqual({ files: { a: 1 } });
		expect<unknown>(forgetUnlisted(state({ a: 1 }, { gone: 3 }, ["a"]))).toEqual({ diffs: {} });
	});
});

describe("the tab that gives way to the Workspace tab", () => {
	test("is the File or diff tab with nothing open for the selected worktree", () => {
		expect(tabGivingWay("file", "a", {}, { a: 1 })).toBe("workspace");
		expect(tabGivingWay("file", undefined, { a: 1 }, {})).toBe("workspace");
		expect(tabGivingWay("file", "a", { a: 1 }, {})).toBeUndefined();
		expect(tabGivingWay("diff", "a", { a: 1 }, {})).toBe("workspace");
		expect(tabGivingWay("diff", "a", {}, { a: 1 })).toBeUndefined();
	});

	test("is never another tab", () => {
		expect(tabGivingWay("workspace", undefined, {}, {})).toBeUndefined();
	});
});
