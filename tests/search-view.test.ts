import { describe, expect, test } from "bun:test";
import { Text } from "@codemirror/state";
import { nextSearch } from "../src/mainview/components/use-text-search-run";
import { diffBarPress, everyChange, matchChange } from "../src/mainview/diff-search";
import { isReplaceKey } from "../src/mainview/components/text-editor-parts";
import { searchFilesKey } from "../src/mainview/search-files-format";
import { describeReplaced, newSearch, replacePlan, searchListKey, searchViewCutNote, searchViewModel, searchViewRow } from "../src/mainview/search-view-format";
import type { AppState, SearchViewState } from "../src/mainview/store/state";
import type { TextMatch } from "../src/shared/worktree-text-search";

/** The Search view and replace's keys without a window (issue 1661). */

const match = (path: string, line: number, column: number, text = "one two one"): TextMatch => ({ path, line, column, at: column - 1, text, cutBefore: false, cutAfter: false });
const MATCHES = [match("src/b.ts", 1, 1), match("src/b.ts", 1, 9), match("a.ts", 3, 1)];
const answered = (more: Partial<SearchViewState> = {}): SearchViewState => ({
	...newSearch(),
	query: "one",
	answer: { query: "one", wholeWord: false, matchCase: false, result: { outcome: "found", matches: MATCHES, cut: null, files: { "src/b.ts": { version: "b" }, "a.ts": { version: "a" } } } },
	...more,
});
const stateOf = (search: SearchViewState, files: AppState["files"] = {}) => ({ searches: { w: search }, files });
const unsaved = (path: string) => ({ tab: { worktree: "w", path, outside: false, saving: false, draft: "x", result: { outcome: "read", path, content: { kind: "text", text: "y" } }, mode: "edit" } }) as unknown as AppState["files"];

describe("the Search view's rows", () => {
	test("are grouped by file with counts, in path order", () => {
		const model = searchViewModel(answered(), false, "feature");
		expect(model.summary).toBe("3 results in 2 files");
		expect(model.files.map(file => [file.path, file.name, file.folder, file.rows.length])).toEqual([["a.ts", "a.ts", "", 1], ["src/b.ts", "b.ts", "src", 2]]);
		expect(model.replaceable).toBe(true);
	});

	test("say a cut search counted lines, and that only listed matches are replaced", () => {
		expect(searchViewCutNote("matches")).toBe("The search stopped at 500 matching lines. Only the matches listed are replaced.");
		expect(searchViewCutNote("rows")).toBe("Only the first 2,000 matches are shown. Only the matches listed are replaced.");
		expect(searchViewCutNote("time")).toBe("The search stopped after 10 seconds. Only the matches listed are replaced.");
		expect(searchViewCutNote(null)).toBeNull();
	});

	test("show the line around one match, a long start cut", () => {
		expect(searchViewRow(match("a.ts", 1, 9), "one", false, false)).toMatchObject({ before: "one two ", match: "one", after: "" });
		const long = `    ${"x".repeat(100)}one end`;
		const row = searchViewRow(match("a.ts", 1, long.indexOf("one") + 1, long), "one", false, false);
		expect(row.before).toBe(`...${"x".repeat(12)}`);
		expect(row.after).toBe(" end");
	});

	test("cannot be replaced once the words or switches change, or while they are searched", () => {
		expect(searchViewModel(answered({ query: "two" }), false, "w").replaceable).toBe(false);
		expect(searchViewModel(answered({ matchCase: true }), false, "w").replaceable).toBe(false);
		expect(searchViewModel(answered(), true, "w").replaceable).toBe(false);
		expect(replacePlan(stateOf(answered({ wholeWord: true })), "w", "all").count).toBe(0);
	});

	test("lines found already, with no file versions, are not replaceable", () => {
		const search = answered();
		search.answer = { ...search.answer!, result: { outcome: "found", matches: MATCHES, cut: null } };
		expect(searchViewModel(search, false, "w").replaceable).toBe(false);
	});
});

describe("what a replace sends", () => {
	test("one match, one file, or everything", () => {
		const state = stateOf(answered());
		expect(replacePlan(state, "w", { path: "src/b.ts", line: 1, column: 9 }).files).toEqual([{ path: "src/b.ts", version: "b", matches: [{ line: 1, column: 9 }] }]);
		expect(replacePlan(state, "w", { path: "src/b.ts" }).count).toBe(2);
		expect(replacePlan(state, "w", "all")).toMatchObject({ count: 3, skipped: [] });
	});

	test("leaves out a file with unsaved edits, and names it", () => {
		const plan = replacePlan(stateOf(answered(), unsaved("a.ts")), "w", "all");
		expect(plan.files.map(file => file.path)).toEqual(["src/b.ts"]);
		expect(plan.skipped).toEqual([{ path: "a.ts", reason: "unsaved edits" }]);
		expect(describeReplaced([{ count: 2 }], plan.skipped)).toBe("Replaced 2 matches in 1 file. Skipped a.ts (unsaved edits).");
	});

	test("leaves out a file the search could not read for replacing, with why", () => {
		const search = answered();
		if (search.answer?.result.outcome === "found") search.answer.result.files!["a.ts"] = { problem: "not UTF-8 text" };
		expect(replacePlan(stateOf(search), "w", "all").skipped).toEqual([{ path: "a.ts", reason: "not UTF-8 text" }]);
	});
});

describe("the key that opens replace", () => {
	const key = (more: Partial<Parameters<typeof isReplaceKey>[0]> = {}) => ({ key: "h", code: "KeyH", shiftKey: false, ctrlKey: true, metaKey: false, altKey: false, ...more });

	test("is Ctrl+H, or Cmd+Option+F on macOS", () => {
		expect(isReplaceKey(key(), false)).toBe(true);
		expect(isReplaceKey(key({ shiftKey: true }), false)).toBe(false);
		expect(isReplaceKey(key(), true)).toBe(false);
		expect(isReplaceKey(key({ key: "ƒ", code: "KeyF", ctrlKey: false, metaKey: true, altKey: true }), true)).toBe(true);
	});

	test("opens the diff's bar only where Ctrl+F would, with its replace row", () => {
		const free = { dialog: null, quitRequest: null };
		const diff = { kind: "diff" } as Parameters<typeof diffBarPress>[3];
		const anywhere = { inFindBar: false, inTextField: false };
		const on = { mac: false, findAndReplace: true };
		const find = key({ key: "f", code: "KeyF" });
		expect(diffBarPress(key(), on, free, diff, anywhere)).toEqual({ open: true, replaceShown: true });
		expect(diffBarPress(find, on, free, diff, anywhere)).toEqual({ open: true, replaceShown: false });
		expect(diffBarPress(key(), on, free, diff, { inFindBar: true, inTextField: true })).toEqual({ open: false, replaceShown: true });
		expect(diffBarPress(key(), on, free, diff, { inFindBar: false, inTextField: true })).toBeNull();
		expect(diffBarPress(key(), { ...on, findAndReplace: false }, free, diff, anywhere)).toBeNull();
		expect(diffBarPress(find, { ...on, findAndReplace: false }, free, diff, anywhere)).toEqual({ open: true, replaceShown: null });
	});
});

describe("replacing in the diff's text", () => {
	const doc = Text.of(["one two", "two two"]);
	const search = { query: "two", caseSensitive: false, replacement: "2" };

	test("changes the match at its place, or nothing when it is not there", () => {
		expect(matchChange(doc, { kind: "text", line: 1, from: 4 }, search)).toEqual({ from: 12, to: 15, insert: "2" });
		expect(matchChange(doc, { kind: "text", line: 1, from: 1 }, search)).toBeNull();
		// A match on a removed line is not in the text.
		expect(matchChange(doc, { kind: "diff", key: "0-0-0", from: 4 }, search)).toBeNull();
		expect(matchChange(doc, null, search)).toBeNull();
	});

	test("changes every match for Replace all", () => {
		expect(everyChange(doc, search).map(change => change.from)).toEqual([4, 8, 12]);
		expect(everyChange(doc, { ...search, query: "three" })).toEqual([]);
	});
});

describe("the view's list and its searches", () => {
	test("Up and Down move, Left and Right fold a file's row", () => {
		expect(searchListKey("ArrowDown", { file: undefined, index: 1 })).toEqual({ to: 2 });
		expect(searchListKey("ArrowUp", { file: "a.ts", index: 1 })).toEqual({ to: 0 });
		expect(searchListKey("ArrowLeft", { file: "a.ts", index: 0 })).toEqual({ fold: "a.ts", away: true });
		expect(searchListKey("ArrowRight", { file: "a.ts", index: 0 })).toEqual({ fold: "a.ts", away: false });
		expect(searchListKey("ArrowLeft", { file: undefined, index: 1 })).toBeNull();
		expect(searchListKey("Enter", { file: "a.ts", index: 0 })).toBeNull();
	});

	test("an answer for the words shown is kept until it is stale", () => {
		const shown = answered().answer!;
		const key = searchFilesKey(shown);
		expect(nextSearch(shown, "one", key)).toBe("keep");
		expect(nextSearch({ ...shown, stale: true }, "one", key)).toBe("search");
		expect(nextSearch(shown, "two", "other")).toBe("search");
		expect(nextSearch(null, " ", key)).toBe("clear");
	});
});
