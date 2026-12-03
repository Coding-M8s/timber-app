import { describe, expect, test } from "bun:test";
import {
	baseCommit, bringsNoteIntoView, closeTargets, fileNotesOf, firstTabStop, forThisFile, hunkTabStop, layoutHunks, notedNewLines, noteInView, noteShownHere,
} from "../src/mainview/components/diff-view-parts";
import type { ShownSection } from "../src/mainview/diff-unchanged";
import type { ChangesView } from "../src/mainview/store/state";
import type { DiffLine, FileDiffResult } from "../src/shared/file-changes";
import type { ReviewNote } from "../src/shared/review";

const removed = (oldLine: number): DiffLine => ({ kind: "removed", text: "old", oldLine, newLine: null });
const added = (newLine: number): DiffLine => ({ kind: "added", text: "new", oldLine: null, newLine });
const context = (line: number): DiffLine => ({ kind: "context", text: "same", oldLine: line, newLine: line });
const note: DiffLine = { kind: "note", text: "No newline at end of file", oldLine: null, newLine: null };
const section = (...hunks: DiffLine[][]) => ({ header: [], hunks: hunks.map(lines => ({ header: "", lines, unchanged: null })) }) as unknown as ShownSection;

const file = { path: "src/a.ts", previousPath: null, area: "unstaged" } as unknown as ReviewNote["file"];
const reviewNote = (id: string, change: Partial<ReviewNote> = {}): ReviewNote => ({
	id, comparison: "uncommitted", file, lines: [{ kind: "added", oldLine: null, newLine: 4, text: "new" }], text: "Check this.", outdated: false, ...change,
} as ReviewNote);

describe("the line number button that is the diff's tab stop", () => {
	test("in Unified, the first line that can take a note", () => {
		expect(hunkTabStop([note, removed(1), added(1)], "unified")).toEqual({ line: 1, side: null });
		expect(hunkTabStop([note], "unified")).toBeNull();
		expect(hunkTabStop([], "unified")).toBeNull();
	});

	test("in Split, row by row, the left one first", () => {
		expect(hunkTabStop([removed(1), added(1)], "split")).toEqual({ line: 0, side: "old" });
		expect(hunkTabStop([added(1)], "split")).toEqual({ line: 0, side: "new" });
		expect(hunkTabStop([context(1)], "split")).toEqual({ line: 0, side: "old" });
		expect(hunkTabStop([], "split")).toBeNull();
	});

	test("is in the first hunk that has one, across sections", () => {
		expect(firstTabStop([section([], [note]), section([note], [note, added(2)])], "unified")).toEqual({ section: 1, hunk: 1, line: 1, side: null });
		expect(firstTabStop([section([], [added(1)])], "split")).toEqual({ section: 0, hunk: 1, line: 0, side: "new" });
		expect(firstTabStop([section([note])], "unified")).toBeNull();
		expect(firstTabStop([], "split")).toBeNull();
	});
});

describe("a draft or a drag", () => {
	test("belongs to this diff only in its file and comparison", () => {
		const draft = { key: "a", comparison: "uncommitted" as const, text: "" };
		expect(forThisFile(draft, "a", "uncommitted")).toBe(draft);
		expect(forThisFile(draft, "b", "uncommitted")).toBeNull();
		expect(forThisFile(draft, "a", "base")).toBeNull();
		expect(forThisFile(null, "a", "uncommitted")).toBeNull();
	});
});

describe("the notes of a diff", () => {
	const first = reviewNote("n1");
	const other = reviewNote("n2", { comparison: "base" });
	const reviews = { "/work/app": [first, other] };

	test("the note in view is the worktree's one asked for", () => {
		expect(noteInView({ worktree: "/work/app", id: "n2" }, reviews, "/work/app")).toBe(other);
		expect(noteInView({ worktree: "/work/app", id: "gone" }, reviews, "/work/app")).toBeNull();
		expect(noteInView({ worktree: "/work/other", id: "n1" }, reviews, "/work/app")).toBeNull();
		expect(noteInView({ worktree: "/work/new", id: "n1" }, reviews, "/work/new")).toBeNull();
		expect(noteInView(null, reviews, "/work/app")).toBeNull();
	});

	test("it is marked here only on this file in this comparison", () => {
		expect(noteShownHere(first, "uncommitted", file)).toBe(first);
		expect(noteShownHere(first, "base", file)).toBeNull();
		expect(noteShownHere(first, "uncommitted", { ...file, path: "src/b.ts" })).toBeNull();
		expect(noteShownHere(null, "uncommitted", file)).toBeNull();
	});

	test("the kept notes here, and the new lines they are on", () => {
		expect(fileNotesOf(reviews["/work/app"], "uncommitted", file)).toEqual([first]);
		expect(fileNotesOf(undefined, "uncommitted", file)).toEqual([]);
		const removedOnly = reviewNote("n3", { lines: [{ kind: "removed", oldLine: 2, newLine: null, text: "old" }] });
		expect(notedNewLines([first, removedOnly, reviewNote("n4", { lines: [{ kind: "context", oldLine: 7, newLine: 8, text: "same" }] })])).toEqual([4, 8]);
	});
});

describe("the diff's layout and focus", () => {
	test("Split can show only for the hunks of a text diff that was read", () => {
		const hunk = { header: "@@ -1 +1 @@", lines: [added(1)] };
		const read = { outcome: "read", diff: { kind: "text", sections: [{ header: [], hunks: [hunk] }, { header: [], hunks: [hunk] }] } } as unknown as FileDiffResult;
		expect(layoutHunks(read)).toEqual([hunk, hunk]);
		expect(layoutHunks({ outcome: "read", diff: { kind: "binary" } } as unknown as FileDiffResult)).toEqual([]);
		expect(layoutHunks({ outcome: "failed", message: "No." } as unknown as FileDiffResult)).toEqual([]);
		expect(layoutHunks(null)).toEqual([]);
	});

	test("the keyboard goes back to the note's line on its side in Split, or on either side for one from Unified", () => {
		expect(closeTargets("unified", "old")).toEqual([null]);
		expect(closeTargets("split", null)).toEqual(["new", "old"]);
		expect(closeTargets("split", "old")).toEqual(["old"]);
	});

	test("the base commit is named only for a diff against a usable base", () => {
		const base = { usable: true, commit: "abc123" } as unknown as ChangesView["base"];
		expect(baseCommit({ compared: "base", base })).toBe("abc123");
		expect(baseCommit({ compared: "uncommitted", base })).toBeNull();
		expect(baseCommit({ compared: "base", base: { usable: false, commit: "abc123" } as unknown as ChangesView["base"] })).toBeNull();
		expect(baseCommit({ compared: "base", base: null })).toBeNull();
	});
});

describe("a reference chosen in the Review section", () => {
	const inView = { worktree: "w", id: "n1" };
	const asked = { worktree: "w", diffRead: true, scrolled: null, note: null, selected: null };

	test("comes into view once this worktree's diff was read", () => {
		expect(bringsNoteIntoView(inView, asked)).toBe(true);
		expect(bringsNoteIntoView(inView, { ...asked, worktree: "other" })).toBe(false);
		expect(bringsNoteIntoView(inView, { ...asked, diffRead: false })).toBe(false);
	});

	test("only once", () => {
		expect(bringsNoteIntoView(inView, { ...asked, scrolled: inView })).toBe(false);
		expect(bringsNoteIntoView(inView, { ...asked, scrolled: { ...inView } })).toBe(true);
	});

	test("with a note, only once the note's file is the one selected", () => {
		const noted = { ...asked, note: reviewNote("n1") };
		expect(bringsNoteIntoView(inView, noted)).toBe(false);
		expect(bringsNoteIntoView(inView, { ...noted, selected: file })).toBe(true);
		expect(bringsNoteIntoView(inView, { ...noted, selected: { ...file, path: "src/b.ts" } })).toBe(false);
	});
});
