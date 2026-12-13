import { describe, expect, test } from "bun:test";
import { type MockFileChange, samplePatch, stagedEntries, textMockChangedFile, unstagedEntries } from "../src/mainview/engine/mock-file-changes";
import type { ChangedFileTextResult, Comparison, FileChange } from "../src/shared/file-changes";
import type { Worktree } from "../src/shared/model";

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

describe("the mock text of a changed file", () => {
	const worktree = (base: Worktree["base"]) => ({ path: "/w", base }) as Worktree;
	const withText = (area: FileChange["area"], kind: FileChange["kind"], path: string, text: string | undefined): MockFileChange => ({ ...entry(area, kind, path), ...(text === undefined ? {} : { text }) });
	const files = [
		withText("unstaged", "modified", "a.ts", "a\nb\n"),
		withText("staged", "modified", "s.ts", "staged text\n"),
		withText("staged", "modified", "both.ts", "staged\n"),
		withText("unstaged", "modified", "both.ts", "both\n"),
		withText("base", "modified", "committed.ts", "committed\n"),
		withText("unstaged", "deleted", "gone.ts", "x"),
		withText("untracked", "untracked", "new.ts", "new\n"),
		withText("conflicted", "conflicted", "clash.ts", "x"),
		withText("unstaged", "modified", "no-text.ts", undefined),
		withText("unstaged", "modified", "bin.dat", "a\u0000b"),
	];
	const assigned: Worktree["base"] = { kind: "assigned", ref: "refs/heads/main" };
	const ask = (area: FileChange["area"], path: string, compare: Comparison = "uncommitted", base: Worktree["base"] = assigned): ChangedFileTextResult =>
		textMockChangedFile(files, worktree(base), { repository: "/r", worktree: "/w", compare, file: { area, path, previousPath: null } });

	test("answers the text of an unstaged, a staged, and a base-area file", () => {
		expect(ask("unstaged", "a.ts")).toEqual({ outcome: "read", text: "a\nb\n" });
		expect(ask("staged", "s.ts")).toEqual({ outcome: "read", text: "staged text\n" });
		expect(ask("base", "committed.ts", "base")).toEqual({ outcome: "read", text: "committed\n" });
		expect(ask("base", "a.ts", "base")).toEqual({ outcome: "read", text: "a\nb\n" });
	});

	test("refuses what the main process refuses", () => {
		for (const [area, path] of [["staged", "both.ts"], ["unstaged", "gone.ts"], ["untracked", "new.ts"], ["conflicted", "clash.ts"], ["unstaged", "nowhere.ts"], ["unstaged", "no-text.ts"], ["unstaged", "bin.dat"], ["base", "committed.ts"]] as const) {
			expect(ask(area, path)).toMatchObject({ outcome: "unavailable" });
		}
		expect(ask("unstaged", "a.ts", "base")).toMatchObject({ outcome: "unavailable" });
		expect(ask("unstaged", "../a.ts")).toMatchObject({ outcome: "failed" });
	});

	test("answers no base-area file when the base cannot be used", () => {
		expect(ask("base", "committed.ts", "base", { kind: "unassigned" })).toMatchObject({ outcome: "unavailable" });
		expect(ask("base", "a.ts", "base", null)).toMatchObject({ outcome: "unavailable" });
	});
});
