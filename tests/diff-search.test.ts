import { describe, expect, test } from "bun:test";
import { type DiffMatch, type FindState, diffFindKey, diffMatches, drawnLineKey, focusToReturn, foundByLine, keepCurrent, lineMatches, openedFind, openingQuery, selectedText, stepMatch } from "../src/mainview/diff-search";
import type { ShownSection } from "../src/mainview/diff-unchanged";
import { lineSegments } from "../src/mainview/diff-highlight";
import { initialState } from "../src/mainview/store/state";
import { MAX_MATCHES } from "../src/mainview/text-editor-format";
import type { DiffLine } from "../src/shared/file-changes";

/** The diff tab's search, tested without a window. The bar itself is tested in ./diff-search-browser.test.ts. */

const context = (line: number, text: string): DiffLine => ({ kind: "context", text, oldLine: line, newLine: line });
const removed = (oldLine: number, text: string): DiffLine => ({ kind: "removed", text, oldLine, newLine: null });
const added = (newLine: number, text: string): DiffLine => ({ kind: "added", text, oldLine: null, newLine });

/** A section of slots as `shownSections` makes them; a slot of unchanged lines not opened has no lines. */
const section = (...hunks: { lines: DiffLine[]; gap?: { shown: boolean } }[]) => ({
	header: [],
	hunks: hunks.map(hunk => ({ header: "", lines: hunk.gap?.shown === false ? [] : hunk.lines, unchanged: hunk.gap ? { count: hunk.lines.length, shown: hunk.gap.shown, from: 1 } : null })),
}) as unknown as ShownSection;

/** One hunk: a kept line, "value" removed and "Value" added in its place, and a kept line. */
const HUNK = [context(1, "keep value"), removed(2, "const value = 1;"), added(2, "const Value = 2;"), context(3, "end")];

const places = (matches: readonly DiffMatch[]) => matches.map(match => `${match.hunk}:${match.line}${match.side === null ? "" : `/${match.side}`}@${match.from}`);

describe("matches in a line", () => {
	test("finds the text as typed, without overlapping, and none for an empty query", () => {
		expect(lineMatches("aaaa", "aa", true)).toEqual([{ from: 0, to: 2 }, { from: 2, to: 4 }]);
		expect(lineMatches("a.b axb", "a.b", true)).toEqual([{ from: 0, to: 3 }]);
		expect(lineMatches("(x) [y] $z", "[y]", true)).toEqual([{ from: 4, to: 7 }]);
		expect(lineMatches("anything", "", false)).toEqual([]);
	});

	test("matches case only when asked", () => {
		expect(lineMatches("Value value", "value", true)).toEqual([{ from: 6, to: 11 }]);
		expect(lineMatches("Value value", "value", false)).toEqual([{ from: 0, to: 5 }, { from: 6, to: 11 }]);
	});

	test("places matches in the line's own text, even where lowercasing would change its length", () => {
		// "İ" lowercases to two characters; the match after it is still at its place in the line.
		expect(lineMatches("İ x", "x", false)).toEqual([{ from: 2, to: 3 }]);
	});
});

describe("matches in the diff as drawn", () => {
	test("in Unified, each line once, in order", () => {
		expect(places(diffMatches([section({ lines: HUNK })], "unified", "value", false))).toEqual(["0:0@5", "0:1@6", "0:2@6"]);
		expect(places(diffMatches([section({ lines: HUNK })], "unified", "Value", true))).toEqual(["0:2@6"]);
	});

	test("in Split, row by row, left then right, a kept line on both sides", () => {
		expect(places(diffMatches([section({ lines: HUNK })], "split", "value", false))).toEqual(["0:0/old@5", "0:0/new@5", "0:1/old@6", "0:2/new@6"]);
	});

	test("unchanged lines not opened are not searched; opened, they are", () => {
		const gap = [context(1, "hidden value")];
		const closed = diffMatches([section({ lines: gap, gap: { shown: false } }, { lines: HUNK })], "unified", "value", false);
		expect(places(closed)).toEqual(["1:0@5", "1:1@6", "1:2@6"]);
		const opened = diffMatches([section({ lines: gap, gap: { shown: true } }, { lines: HUNK })], "unified", "value", false);
		expect(places(opened)).toEqual(["0:0@7", "1:0@5", "1:1@6", "1:2@6"]);
	});

	test("counts at most MAX_MATCHES, and none for an empty query", () => {
		const many = Array.from({ length: MAX_MATCHES / 10 + 5 }, (_, index) => context(index + 1, "x".repeat(10)));
		expect(diffMatches([section({ lines: many })], "unified", "x", true).length).toBe(MAX_MATCHES);
		expect(diffMatches([section({ lines: HUNK })], "unified", "", false)).toEqual([]);
	});
});

describe("stepping through the matches", () => {
	test("goes to the next and the previous, wrapping around at the ends", () => {
		expect(stepMatch(0, 3, false)).toBe(1);
		expect(stepMatch(2, 3, false)).toBe(0);
		expect(stepMatch(0, 3, true)).toBe(2);
		expect(stepMatch(2, 3, true)).toBe(1);
	});

	test("starts at the first, or the last going back, and has nowhere to go with none", () => {
		expect(stepMatch(-1, 3, false)).toBe(0);
		expect(stepMatch(-1, 3, true)).toBe(2);
		expect(stepMatch(5, 3, false)).toBe(0);
		expect(stepMatch(-1, 0, false)).toBe(-1);
	});

	test("keeps the match stepped to when the matches change, or goes to the next one after it", () => {
		const gap = [context(1, "hidden value")];
		const before = diffMatches([section({ lines: gap, gap: { shown: false } }, { lines: HUNK })], "unified", "value", false);
		const after = diffMatches([section({ lines: gap, gap: { shown: true } }, { lines: HUNK })], "unified", "value", false);
		// The second match before the section opened is the third after it.
		expect(keepCurrent(before[1]!, after)).toBe(2);
		// A match gone: the next one after its place, or the first past the end.
		expect(keepCurrent({ ...before[1]!, from: 3 }, after)).toBe(2);
		expect(keepCurrent({ ...before[2]!, from: 99 }, after)).toBe(0);
		expect(keepCurrent(null, after)).toBe(-1);
		expect(keepCurrent(before[0]!, [])).toBe(-1);
	});

	test("in Split, a kept line's match on the right stays on the right", () => {
		const matches = diffMatches([section({ lines: HUNK })], "split", "value", false);
		expect(keepCurrent(matches[1]!, matches)).toBe(1);
	});
});

describe("the marks of each line", () => {
	test("groups the matches by line and side", () => {
		const lines = foundByLine(diffMatches([section({ lines: HUNK })], "split", "value", false));
		expect(lines.get(drawnLineKey(0, 0, 0, "old"))).toEqual([{ from: 5, to: 10 }]);
		expect(lines.get(drawnLineKey(0, 0, 0, "new"))).toEqual([{ from: 5, to: 10 }]);
		expect(lines.get(drawnLineKey(0, 0, 3, "new"))).toBeUndefined();
	});

	test("cut a colored line where a match starts and ends, keeping its colors, and say which match each piece is in", () => {
		const segments = lineSegments("const value = 1;", [{ from: 0, to: 5, className: "keyword" }], null, [{ from: 4, to: 11 }, { from: 11, to: 13 }]);
		expect(segments).toEqual([
			{ text: "cons", className: "keyword", word: false, found: null },
			{ text: "t", className: "keyword", word: false, found: 0 },
			{ text: " value", className: null, word: false, found: 0 },
			{ text: " =", className: null, word: false, found: 1 },
			{ text: " 1;", className: null, word: false, found: null },
		]);
	});
});

describe("Ctrl+F in the window", () => {
	const key = (change: Partial<KeyboardEvent> = {}) => ({ key: "f", ctrlKey: true, metaKey: false, shiftKey: false, altKey: false, ...change });
	const diffShown = { ...initialState, tab: "workspace" as const, selection: { repository: "/r", worktree: "w" }, shownDocs: { w: "doc-1" }, diffs: { "doc-1": { id: "doc-1", worktree: "w", file: { area: "unstaged" as const, path: "a", previousPath: null }, preview: false } } };
	const anywhere = { inFindBar: false, inTextField: false };

	test("opens the diff's search while the diff tab shows, with Ctrl or Cmd", () => {
		expect(diffFindKey(key(), diffShown, anywhere)).toBe("open");
		expect(diffFindKey(key({ ctrlKey: false, metaKey: true, key: "F" }), diffShown, anywhere)).toBe("open");
	});

	test("from the bar's field selects its text; another field keeps the key", () => {
		expect(diffFindKey(key(), diffShown, { inFindBar: true, inTextField: true })).toBe("field");
		expect(diffFindKey(key(), diffShown, { inFindBar: false, inTextField: true })).toBeNull();
	});

	test("does nothing with Shift or Alt, without the diff tab, or with a dialog open", () => {
		expect(diffFindKey(key({ shiftKey: true }), diffShown, anywhere)).toBeNull();
		expect(diffFindKey(key({ altKey: true }), diffShown, anywhere)).toBeNull();
		expect(diffFindKey(key({ ctrlKey: false }), diffShown, anywhere)).toBeNull();
		expect(diffFindKey(key(), { ...diffShown, tab: "pull-request" }, anywhere)).toBeNull();
		expect(diffFindKey(key(), { ...diffShown, shownDocs: {} }, anywhere)).toBeNull();
		expect(diffFindKey(key(), { ...diffShown, dialog: { kind: "settings", section: "editor" } }, anywhere)).toBeNull();
	});

	test("opens with the selection when it is on one line, else with what was searched last", () => {
		expect(openingQuery("value", "old")).toBe("value");
		expect(openingQuery("two\nlines", "old")).toBe("old");
		expect(openingQuery("", "old")).toBe("old");
	});
});

describe("opening and closing the bar", () => {
	const closed: FindState = { open: false, query: "value", caseSensitive: false, stepped: null };
	const stepped = diffMatches([section({ lines: HUNK })], "unified", "value", false)[1]!;

	test("opens with the selection, or the last text, keeping the match stepped to only for the same text", () => {
		expect(openedFind({ ...closed, stepped }, "")).toEqual({ ...closed, open: true, stepped });
		expect(openedFind({ ...closed, stepped }, "value")).toEqual({ ...closed, open: true, stepped });
		expect(openedFind({ ...closed, stepped }, "keep")).toEqual({ ...closed, open: true, query: "keep", stepped: null });
	});

	/** A pretend element: where it is, and whether it is in the search bar. */
	const element = (name: string, inBar = false) => ({ name, closest: (selector: string) => (inBar && selector === ".diff-find-bar" ? {} : null) });

	test("gives the keyboard back to where it was in the diff, never to the bar itself, or to the diff's lines", () => {
		const line = element("line");
		const inDiff = { contains: (node: { name: string }) => node.name !== "sidebar" };
		expect(focusToReturn(line, inDiff)).toBe(line);
		expect(focusToReturn(element("field", true), inDiff)).toBeNull();
		expect(focusToReturn(element("sidebar"), inDiff)).toBeNull();
		expect(focusToReturn<ReturnType<typeof element>>(null, inDiff)).toBeNull();
		expect(focusToReturn(line, null)).toBeNull();
	});

	test("takes the selection only when it is in the diff's lines", () => {
		const selection = (anchorNode: string, focusNode = anchorNode, isCollapsed = false) => ({ isCollapsed, anchorNode, focusNode, toString: () => "value" });
		const body = { contains: (node: string | null) => node !== null && node.startsWith("diff") };
		expect(selectedText(selection("diff-a", "diff-b"), body)).toBe("value");
		expect(selectedText(selection("diff-a", "sidebar"), body)).toBe("");
		expect(selectedText(selection("diff-a", "diff-a", true), body)).toBe("");
		expect(selectedText(null, body)).toBe("");
		expect(selectedText(selection("diff-a"), null)).toBe("");
	});
});
