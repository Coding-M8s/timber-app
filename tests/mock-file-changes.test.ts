import { describe, expect, test } from "bun:test";
import { type MockFileChange, samplePatch, stagedEntries, unstagedEntries } from "../src/mainview/engine/mock-file-changes";
import type { FileChange } from "../src/shared/file-changes";

const entry = (area: FileChange["area"], kind: FileChange["kind"], path: string, previousPath: string | null = null): MockFileChange =>
	({ change: { area, kind, path, previousPath, added: null, removed: null, version: "" }, patch: `patch of ${path}` });
const shape = (files: readonly MockFileChange[]) => files.map(file => [file.change.area, file.change.kind, file.change.path]);

describe("the mock index writes' parts", () => {
	test("staging gives a staged entry, unless the file has one", () => {
		expect(stagedEntries(entry("unstaged", "modified", "a.ts"), [])).toEqual([{ ...entry("staged", "modified", "a.ts"), patch: "patch of a.ts" }]);
		expect(stagedEntries(entry("unstaged", "modified", "a.ts"), [entry("staged", "modified", "a.ts")])).toEqual([]);
	});

	test("a new file is staged as added, a conflict as the edit it was resolved to, and a rename loses its old path", () => {
		expect(shape(stagedEntries(entry("untracked", "untracked", "n.ts"), []))).toEqual([["staged", "added", "n.ts"]]);
		const resolved = stagedEntries(entry("conflicted", "conflicted", "c.ts"), []);
		expect(shape(resolved)).toEqual([["staged", "modified", "c.ts"]]);
		expect(resolved[0]!.patch).toBe(samplePatch("c.ts"));
		expect(stagedEntries(entry("unstaged", "renamed", "b.ts", "a.ts"), [])[0]!.change.previousPath).toBeNull();
	});

	test("unstaging a rename gives the old path's deletion and the new path untracked, unless that is listed", () => {
		expect(shape(unstagedEntries(entry("staged", "renamed", "b.ts", "a.ts"), []))).toEqual([["unstaged", "deleted", "a.ts"], ["untracked", "untracked", "b.ts"]]);
		expect(shape(unstagedEntries(entry("staged", "renamed", "b.ts", "a.ts"), [entry("untracked", "untracked", "b.ts")]))).toEqual([["unstaged", "deleted", "a.ts"]]);
	});

	test("unstaging an added file makes it untracked and takes its unstaged edit out", () => {
		const kept = [entry("unstaged", "modified", "n.ts"), entry("unstaged", "modified", "other.ts")];
		expect(shape(unstagedEntries(entry("staged", "added", "n.ts"), kept))).toEqual([["untracked", "untracked", "n.ts"]]);
		expect(shape(kept)).toEqual([["unstaged", "modified", "other.ts"]]);
	});

	test("unstaging an edit gives its unstaged entry, unless it has one", () => {
		expect(shape(unstagedEntries(entry("staged", "modified", "a.ts"), []))).toEqual([["unstaged", "modified", "a.ts"]]);
		expect(unstagedEntries(entry("staged", "modified", "a.ts"), [entry("unstaged", "modified", "a.ts")])).toEqual([]);
		expect(shape(unstagedEntries(entry("staged", "renamed", "b.ts"), []))).toEqual([["unstaged", "renamed", "b.ts"]]);
	});
});
