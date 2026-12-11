import { describe, expect, test } from "bun:test";
import type { FileChange, FileChangesResult } from "../src/shared/file-changes";
import type { Repository } from "../src/shared/model";
import { changesAfterRead, diffTabsAfterRead, emptyChanges, unlistedDropped } from "../src/mainview/store/changes-read";
import type { ChangesView, DiffTab } from "../src/mainview/store/state";

function change(area: FileChange["area"], path: string): FileChange {
	return { area, kind: "modified", path, previousPath: null } as FileChange;
}

function read(files: FileChange[], compared: "uncommitted" | "base" = "uncommitted"): Extract<FileChangesResult, { outcome: "read" }> {
	return { outcome: "read", files, more: false, compared, base: null, hasCommit: true, operation: null, detached: false } as unknown as Extract<FileChangesResult, { outcome: "read" }>;
}

const target = (file: FileChange) => ({ area: file.area, path: file.path, previousPath: file.previousPath });
const diffShown = { outcome: "read", file: null, diff: { kind: "binary" } } as const;

describe("emptyChanges", () => {
	test("has nothing read yet for the worktree", () => {
		expect(emptyChanges("/repo", "w")).toMatchObject({ repository: "/repo", worktree: "w", files: null, selected: null, settledWrites: 0, hasCommit: true });
	});
});

describe("changesAfterRead", () => {
	const a = change("unstaged", "a.txt");

	test("without a diff tab, selects nothing", () => {
		const after = changesAfterRead(emptyChanges("/repo", "w"), read([a]), undefined, [], 3);
		expect(after.selected).toBeNull();
		expect(after.kept).toBeUndefined();
		expect(after.next).toMatchObject({ files: [a], settledWrites: 3, problem: null, diff: null, unchanged: null });
	});

	test("the diff tab's file keeps its diff while the comparison is the same", () => {
		const view: ChangesView = { ...emptyChanges("/repo", "w"), compared: "uncommitted", selected: target(a), diff: diffShown, unchanged: ["x"] };
		const after = changesAfterRead(view, read([a]), { file: target(a) }, [], 0);
		expect(after.kept).toBe(a);
		expect(after.selected).toEqual(target(a));
		expect(after.next.diff).toBe(diffShown);
		expect(after.next.unchanged).toEqual(["x"]);
	});

	test("another comparison drops the diff shown", () => {
		const view: ChangesView = { ...emptyChanges("/repo", "w"), compared: "base", selected: target(a), diff: diffShown };
		expect(changesAfterRead(view, read([a]), { file: target(a) }, [], 0).next.diff).toBeNull();
	});

	test("a file just staged moves the tab to its new entry", () => {
		const staged = change("staged", "a.txt");
		const after = changesAfterRead(emptyChanges("/repo", "w"), read([staged]), { file: target(a) }, ["a.txt"], 1);
		expect(after.kept).toBe(staged);
		expect(after.selected).toEqual(target(staged));
	});

	test("a file no longer changed, and not moved, is not kept", () => {
		const after = changesAfterRead(emptyChanges("/repo", "w"), read([]), { file: target(a) }, [], 0);
		expect(after.kept).toBeUndefined();
		expect(after.selected).toBeNull();
	});
});

describe("diffTabsAfterRead", () => {
	const a = change("unstaged", "a.txt");
	const b = change("unstaged", "b.txt");
	const staged = change("staged", "a.txt");
	const tab = (id: string, file: FileChange, worktree = "w"): DiffTab => ({ id, worktree, file: target(file), preview: false });

	test("moves each tab of the worktree to its file's new entry", () => {
		const diffs = { "doc-1": tab("doc-1", a), "doc-2": tab("doc-2", b) };
		expect(diffTabsAfterRead(diffs, "w", [staged, b], ["a.txt"])).toEqual({ diffs: { "doc-1": tab("doc-1", staged), "doc-2": diffs["doc-2"] }, closed: [] });
	});

	test("closes the tabs whose file is no longer listed, and leaves other worktrees' tabs", () => {
		const diffs = { "doc-1": tab("doc-1", a), "doc-2": tab("doc-2", b), "doc-3": tab("doc-3", a, "v") };
		const after = diffTabsAfterRead(diffs, "w", [b], []);
		expect(after.closed).toEqual(["doc-1"]);
		expect(Object.keys(after.diffs!)).toEqual(["doc-2", "doc-3"]);
	});

	test("two tabs that come to show one file keep the first", () => {
		const diffs = { "doc-1": tab("doc-1", staged), "doc-2": tab("doc-2", a) };
		const after = diffTabsAfterRead(diffs, "w", [staged], ["a.txt"]);
		expect(after.closed).toEqual(["doc-2"]);
		expect(Object.keys(after.diffs!)).toEqual(["doc-1"]);
	});

	test("changes nothing when every tab's entry is the same", () => {
		expect(diffTabsAfterRead({ "doc-1": tab("doc-1", a) }, "w", [a], [])).toEqual({ closed: [] });
		expect(diffTabsAfterRead({}, "w", [a], [])).toEqual({ closed: [] });
	});
});

describe("unlistedDropped", () => {
	const repositories = [{ worktrees: [{ id: "w" }] }] as unknown as Repository[];

	test("is null with no marks or filters, or none of a worktree gone", () => {
		expect(unlistedDropped({ repositories, viewed: {}, changeFilters: {} })).toBeNull();
		expect(unlistedDropped({ repositories, viewed: { w: { a: "1" } }, changeFilters: { w: "x" } })).toBeNull();
	});

	test("drops the viewed marks of a worktree that left the list", () => {
		expect(unlistedDropped({ repositories, viewed: { w: { a: "1" }, gone: { b: "2" } }, changeFilters: {} })).toEqual({ viewed: { w: { a: "1" } } });
	});

	test("drops the filter of a worktree that left the list", () => {
		expect(unlistedDropped({ repositories, viewed: {}, changeFilters: { gone: "x" } })).toEqual({ changeFilters: {} });
	});
});
