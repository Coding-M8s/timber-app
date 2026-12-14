import { describe, expect, test } from "bun:test";
import { type DiffMatch, type FindEvent, type FindSession, type ShownDiff, currentMatch, diffFindKey, diffMatches, drawnLineKey, foundByLine, initialFind, lineMatches, reduceFind, selectedText, shownEvent } from "../src/mainview/diff-search";
import type { DiffLayout } from "../src/shared/layout";
import type { ShownSection } from "../src/mainview/diff-unchanged";
import { lineSegments } from "../src/mainview/diff-highlight";
import type { OnScreen } from "../src/mainview/on-screen";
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

describe("a find session", () => {
	/** A pretend element: what it is, and whether it is in the search bar. */
	type Element = { name: string; closest(selector: string): unknown };
	const element = (name: string, inBar = false): Element => ({ name, closest: (selector: string) => (inBar && selector === ".diff-find-bar" ? {} : null) });
	/** The diff's section holds everything but the sidebar. */
	const inDiff = { contains: (node: Element) => node.name !== "sidebar" };

	const GAP = [context(1, "hidden value")];
	/** A gap not opened, then HUNK: "value" is at 1:0@5, 1:1@6, and 1:2@6. */
	const SHOWN: ShownDiff = { file: "a", comparison: "uncommitted", sections: [section({ lines: GAP, gap: { shown: false } }, { lines: HUNK })] };
	/** The same diff with its gap opened: a match before the others, at 0:0@7. */
	const GAP_OPENED: ShownDiff = { ...SHOWN, sections: [section({ lines: GAP, gap: { shown: true } }, { lines: HUNK })] };
	/** The same diff read again with the removed line's "value" gone. */
	const READ_AGAIN: ShownDiff = { ...SHOWN, sections: [section({ lines: GAP, gap: { shown: false } }, { lines: [HUNK[0]!, removed(2, "const other = 1;"), HUNK[2]!, HUNK[3]!] })] };

	type Step = FindEvent<Element> | ((session: FindSession<Element>) => FindEvent<Element>);
	const opened = (selected: string, active: Element | null = null, section: typeof inDiff | null = inDiff): Step => ({ type: "opened", selected, active, section });
	/** A step over the matches the session shows now, as the bar steps. */
	const step = (backwards = false, layout: DiffLayout = "unified"): Step => session =>
		({ type: "step", backwards, matches: diffMatches(session.shown.sections, layout, session.query, session.caseSensitive) });
	const run = (steps: readonly Step[]) => steps.reduce((session, event) => reduceFind(session, typeof event === "function" ? event(session) : event), initialFind<Element>(SHOWN));

	/** What the bar shows of a session: whether it is open, its text, the match stepped to, and where the keyboard goes back to. */
	const seen = (session: FindSession<Element>, layout: DiffLayout) => {
		const matches = diffMatches(session.shown.sections, layout, session.query, session.caseSensitive);
		const current = currentMatch(session, matches);
		return { open: session.open, query: session.query, current: current < 0 ? null : places([matches[current]!])[0], returnTo: session.returnTo?.name ?? null };
	};

	const line = element("line");
	const rows: { name: string; steps: Step[]; layout?: DiffLayout; want: Partial<ReturnType<typeof seen>> }[] = [
		{ name: "opening with a selection on one line seeds the query", steps: [opened("value")], want: { open: true, query: "value", current: null } },
		{ name: "opening with a selection over lines keeps the last text", steps: [opened("value"), { type: "closed" }, opened("two\nlines")], want: { open: true, query: "value" } },
		{ name: "opening again with no selection keeps the text and the match stepped to", steps: [opened("value"), step(), opened("")], want: { query: "value", current: "1:0@5" } },
		{ name: "opening with the same text keeps the match stepped to", steps: [opened("value"), step(), opened("value")], want: { current: "1:0@5" } },
		{ name: "opening with another text starts with none stepped to", steps: [opened("value"), step(), opened("keep")], want: { query: "keep", current: null } },
		{ name: "stepping goes to the first, then the next, wrapping at the end", steps: [opened("value"), step(), step(), step(), step()], want: { current: "1:0@5" } },
		{ name: "stepping back goes first to the last, then the one before", steps: [opened("value"), step(true), step(true)], want: { current: "1:1@6" } },
		{ name: "stepping back from the first wraps to the last", steps: [opened("value"), step(), step(true)], want: { current: "1:2@6" } },
		{ name: "stepping with no matches stays with none", steps: [opened("nothing here"), step()], want: { current: null } },
		{ name: "typing starts with none stepped to", steps: [opened("value"), step(), { type: "typed", query: "value" }], want: { current: null } },
		{ name: "Match case keeps the match stepped to", steps: [opened("value"), step(), { type: "caseChanged", caseSensitive: true }], want: { current: "1:0@5" } },
		{ name: "a re-read keeps the stepped match", steps: [opened("value"), step(), step(), { type: "contentReread", shown: GAP_OPENED }], want: { current: "1:1@6" } },
		{ name: "a re-read without the stepped match goes to the next one after its place", steps: [opened("value"), step(), step(), { type: "contentReread", shown: READ_AGAIN }], want: { current: "1:2@6" } },
		{ name: "a re-read without any match after its place wraps to the first", steps: [opened("value"), step(true), { type: "contentReread", shown: { ...READ_AGAIN, sections: [section({ lines: [context(1, "value")] })] } }], want: { current: "0:0@0" } },
		{ name: "in Split, a re-read keeps a kept line's match on the right", layout: "split", steps: [opened("value"), step(false, "split"), step(false, "split"), { type: "contentReread", shown: GAP_OPENED }], want: { current: "1:0/new@5" } },
		{ name: "another file resets the match stepped to, keeping the text", steps: [opened("value"), step(), { type: "fileChanged", shown: { ...SHOWN, file: "b" } }], want: { open: true, query: "value", current: null } },
		{ name: "another comparison resets the match stepped to", steps: [opened("value"), step(), { type: "comparisonChanged", shown: { ...SHOWN, comparison: "base" } }], want: { current: null } },
		{ name: "closing returns focus where it came from, with none stepped to", steps: [opened("value", line), step(), { type: "closed" }], want: { open: false, current: null, returnTo: "line" } },
		{ name: "opening from the bar itself returns focus to the diff's lines", steps: [opened("value", line), opened("", element("field", true)), { type: "closed" }], want: { returnTo: null } },
		{ name: "opening from outside the diff returns focus to the diff's lines", steps: [opened("value", element("sidebar")), { type: "closed" }], want: { returnTo: null } },
		{ name: "opening with nothing focused returns focus to the diff's lines", steps: [opened("value", line), { type: "closed" }, opened("value", null), { type: "closed" }], want: { returnTo: null } },
		{ name: "opening with no section returns focus to the diff's lines", steps: [opened("value", line, null), { type: "closed" }], want: { returnTo: null } },
	];

	for (const row of rows) {
		test(row.name, () => {
			const layout = row.layout ?? "unified";
			expect(seen(run(row.steps), layout)).toMatchObject(row.want);
		});
	}

	const changes: { name: string; shown: ShownDiff; want: string | null }[] = [
		{ name: "the same diff is no change", shown: { ...SHOWN }, want: null },
		{ name: "other lines of the same file and comparison are a re-read", shown: { ...SHOWN, sections: [...SHOWN.sections] }, want: "contentReread" },
		{ name: "another file", shown: { ...SHOWN, file: "b" }, want: "fileChanged" },
		{ name: "another comparison", shown: { ...SHOWN, comparison: "base" }, want: "comparisonChanged" },
		{ name: "a comparison where there was none", shown: { ...SHOWN, comparison: null }, want: "comparisonChanged" },
		{ name: "another file and comparison, as another file", shown: { ...SHOWN, file: "b", comparison: "base" }, want: "fileChanged" },
	];

	for (const row of changes) {
		test(`what changed in the diff shown: ${row.name}`, () => {
			const session = initialFind<Element>(SHOWN);
			const event = shownEvent(session, row.shown);
			expect<string | null>(event?.type ?? null).toBe(row.want);
			// Once told, the session is over that diff, so drawing again tells it nothing.
			if (event !== null) expect(shownEvent(reduceFind(session, event), row.shown)).toBeNull();
		});
	}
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
	const diff = { id: "doc-1", worktree: "w", file: { area: "unstaged" as const, path: "a", previousPath: null }, preview: false };
	const diffShown: OnScreen = { kind: "diff", worktree: "w", diff };
	const free = { dialog: null, quitRequest: null };
	const anywhere = { inFindBar: false, inTextField: false };

	test("opens the diff's search while the diff tab shows, with Ctrl or Cmd", () => {
		expect(diffFindKey(key(), free, diffShown, anywhere)).toBe("open");
		expect(diffFindKey(key({ ctrlKey: false, metaKey: true, key: "F" }), free, diffShown, anywhere)).toBe("open");
	});

	test("from the bar's field selects its text; another field keeps the key", () => {
		expect(diffFindKey(key(), free, diffShown, { inFindBar: true, inTextField: true })).toBe("field");
		expect(diffFindKey(key(), free, diffShown, { inFindBar: false, inTextField: true })).toBeNull();
	});

	test("does nothing with Shift or Alt, without the diff tab, or with a dialog open", () => {
		expect(diffFindKey(key({ shiftKey: true }), free, diffShown, anywhere)).toBeNull();
		expect(diffFindKey(key({ altKey: true }), free, diffShown, anywhere)).toBeNull();
		expect(diffFindKey(key({ ctrlKey: false }), free, diffShown, anywhere)).toBeNull();
		expect(diffFindKey(key(), free, { kind: "worktree", worktree: "w", tab: "pull-request" }, anywhere)).toBeNull();
		expect(diffFindKey(key(), free, { kind: "worktree", worktree: "w", tab: "workspace" }, anywhere)).toBeNull();
		expect(diffFindKey(key(), { ...free, dialog: { kind: "settings", section: "editor" } }, diffShown, anywhere)).toBeNull();
	});
});

describe("the selection", () => {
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
