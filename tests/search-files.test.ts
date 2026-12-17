import { describe, expect, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { NO_WORKTREE_SELECTED, paletteEntries } from "../src/mainview/palette";
import {
	type SearchFilesAnswer, describeSearchFilesRow, isWholeWordKey, searchFilesModel, searchFilesStart, takesSearchFilesKey,
} from "../src/mainview/search-files-format";
import { markedRuns, matchPositions, searchFilesCutNote, searchFilesRow } from "../src/mainview/text-matches";
import { searchBoxStep } from "../src/mainview/components/search-files-parts";
import { terminalLeavesToApp } from "../src/mainview/terminal-app-keys";
import { createAppStore } from "../src/mainview/store/store";
import { MAX_TEXT_MATCHES, MAX_TEXT_QUERY, type TextMatch } from "../src/shared/worktree-text-search";

/**
 * Search in files without a window: where the query is marked in a line,
 * what the box says, when Ctrl+Shift+F is taken, and the store and the mock
 * engine searching. The box itself is tried in a real browser
 * (search-files-browser.test.ts), and the main process's search over real
 * repositories in worktree-text-search.test.ts.
 */

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const FEATURE = sampleRepositories[0]!.worktrees[1]!;
const key = (key: string, modifiers: Partial<Record<"ctrlKey" | "shiftKey" | "metaKey" | "altKey", boolean>> = {}) =>
	({ type: "keydown", key, ctrlKey: false, shiftKey: false, metaKey: false, altKey: false, ...modifiers });
const CTRL_SHIFT_F = key("F", { ctrlKey: true, shiftKey: true });
const match = (text: string, extra: Partial<TextMatch> = {}): TextMatch => ({ path: "src/a.ts", line: 3, column: 1, text, cutBefore: false, cutAfter: false, ...extra });
const found = (query: string, matches: TextMatch[], cut: "matches" | "time" | null = null): SearchFilesAnswer => ({ query, result: { outcome: "found", matches, cut } });
const marked = (text: string, positions: readonly number[]) => [...text].map((char, index) => positions.includes(index) ? char.toUpperCase() : char).join("");

async function startedStore() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { engine, store };
}

describe("whole words in the box", () => {
	test("say so when nothing matches, and show what preset lines are above the cut note", () => {
		const none: SearchFilesAnswer = { query: "foo", wholeWord: true, result: { outcome: "found", matches: [], cut: null } };
		expect(searchFilesModel("foo", none, false, "feat").empty).toBe("No file holds \"foo\" as a whole word.");
		const preset: SearchFilesAnswer = { ...found("foo", [match("function foo() {}")]), wholeWord: true, about: "2 places that look like where foo is defined." };
		expect(searchFilesModel("foo", preset, false, "feat").note).toBe("2 places that look like where foo is defined.");
		expect(searchFilesModel("foo", { ...preset, result: { outcome: "found", matches: [match("foo")], cut: "matches" } }, false, "feat").note)
			.toBe(`2 places that look like where foo is defined. Only the first ${MAX_TEXT_MATCHES} matches are shown.`);
	});

	test("Alt+W switches whole words, by the key's place, with nothing else held", () => {
		const press = (extra: Partial<Record<"altKey" | "ctrlKey" | "metaKey" | "shiftKey", boolean>>) => ({ code: "KeyW", altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...extra });
		expect(isWholeWordKey(press({ altKey: true }))).toBe(true);
		expect(isWholeWordKey({ ...press({ altKey: true }), code: "KeyQ" })).toBe(false);
		expect(isWholeWordKey(press({}))).toBe(false);
		expect(isWholeWordKey(press({ altKey: true, ctrlKey: true }))).toBe(false);
	});

	test("a key in the box switches whole words, or moves and opens as in quick open", () => {
		const keys = (key: string, code: string, extra: Partial<Record<"altKey" | "ctrlKey" | "metaKey" | "shiftKey", boolean>> = {}) =>
			({ key, code, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...extra });
		expect(searchBoxStep(keys("w", "KeyW", { altKey: true }), "foo", 3, 0)).toEqual({ kind: "whole-word" });
		expect(searchBoxStep(keys("ArrowDown", "ArrowDown"), "foo", 3, 0)).toEqual({ kind: "move", index: 1 });
		expect(searchBoxStep(keys("Enter", "Enter"), "foo", 3, 0)).toEqual({ kind: "open" });
		expect(searchBoxStep(keys("w", "KeyW"), "foo", 3, 0)).toBeNull();
	});
});

describe("marking a matching line", () => {
	test("marks every match, case ignored unless the query has a capital letter", () => {
		expect(marked("hello Hello hello", matchPositions("hello Hello hello", "hello"))).toBe("HELLO HELLO HELLO");
		expect(marked("hello Hello", matchPositions("hello Hello", "Hello"))).toBe("hello HELLO");
		expect(matchPositions("aaaa", "aa")).toEqual([0, 1, 2, 3]);
		expect(matchPositions("abc", "")).toEqual([]);
	});

	test("with whole words, marks only the matches that stand alone", () => {
		expect(marked("get getUser(get)", matchPositions("get getUser(get)", "get", true))).toBe("GET getUser(GET)");
		expect(searchFilesRow(match("  foo(foobar)"), "foo", 0, true).positions).toEqual([0, 1, 2]);
	});

	test("counts characters, not code units, as the marked text draws them", () => {
		expect(matchPositions("😀 find", "find")).toEqual([2, 3, 4, 5]);
	});

	test("splits a line into marked and plain pieces, so a row draws a node per piece", () => {
		expect(markedRuns("say hello hello", matchPositions("say hello hello", "hello"))).toEqual([
			{ text: "say ", marked: false }, { text: "hello", marked: true }, { text: " ", marked: false }, { text: "hello", marked: true },
		]);
		expect(markedRuns("abc", [])).toEqual([{ text: "abc", marked: false }]);
		expect(markedRuns("", [])).toEqual([]);
		expect(searchFilesRow(match("aa"), "a", 0).runs).toEqual([{ text: "aa", marked: true }]);
	});

	test("a row leaves out the line's leading spaces, and shows a cut with ... and the marks after it", () => {
		const row = searchFilesRow(match("\t\tconst value = 1;"), "value", 0);
		expect(row.text).toBe("const value = 1;");
		expect(marked(row.text, row.positions)).toBe("const VALUE = 1;");
		const cut = searchFilesRow(match("  the value here", { cutBefore: true, cutAfter: true }), "value", 1);
		expect(cut.text).toBe("...  the value here...");
		expect(marked(cut.text, cut.positions)).toBe("...  the VALUE here...");
		expect(cut.key).not.toBe(row.key);
	});
});

describe("what the box says", () => {
	test("before typing, while searching, after a failure, with no match, and with rows", () => {
		expect(searchFilesModel("", null, false, "feature-x").empty).toBe("Type to search the text of every file in feature-x.");
		expect(searchFilesModel("  ", null, false, "feature-x").rows).toEqual([]);
		expect(searchFilesModel("hello", null, true, "feature-x").empty).toBe("Searching...");
		expect(searchFilesModel("hello", { query: "hello", result: { outcome: "failed", message: "Git could not." } }, false, "x").empty).toBe("Git could not.");
		expect(searchFilesModel("zzz", found("zzz", []), false, "x").empty).toBe(`No file holds "zzz".`);
		const model = searchFilesModel("hello", found("hello", [match("hello")]), false, "x");
		expect([model.rows.length, model.empty, model.note]).toEqual([1, null, null]);
	});

	test("keeps the rows of the last answer, marked with its query, while a newer query is searched", () => {
		const model = searchFilesModel("hello w", found("hello", [match("hello world")]), true, "x");
		expect(model.rows.map(row => marked(row.text, row.positions))).toEqual(["HELLO world"]);
		expect(model.note).toBe("Searching...");
	});

	test("says when only the first matches are shown, or the search ran out of time", () => {
		expect(searchFilesCutNote("matches")).toBe(`Only the first ${MAX_TEXT_MATCHES} matches are shown.`);
		expect(searchFilesCutNote("time")).toBe("The search stopped after 10 seconds. Only the matches found by then are shown.");
		expect(searchFilesCutNote(null)).toBeNull();
		expect(searchFilesModel("hello", found("hello", [match("hello")], "matches"), false, "x").note).toBe(`Only the first ${MAX_TEXT_MATCHES} matches are shown.`);
	});

	test("the footer says where Enter opens the file", () => {
		expect(describeSearchFilesRow(undefined)).toBe("");
		expect(describeSearchFilesRow(searchFilesRow(match("hello"), "hello", 0))).toBe("Enter opens src/a.ts at line 3.");
	});
});

describe("the text the box starts with", () => {
	test("a selection on one line, exactly as selected, spaces and all", () => {
		expect(searchFilesStart({ selection: "retries", word: null, multiLine: false })).toBe("retries");
		expect(searchFilesStart({ selection: " retries = 5 ", word: "other", multiLine: false })).toBe(" retries = 5 ");
	});

	test("with nothing selected, the word at the cursor, or nothing when there is none", () => {
		expect(searchFilesStart({ selection: "", word: "computeTotal", multiLine: false })).toBe("computeTotal");
		expect(searchFilesStart({ selection: "", word: null, multiLine: false })).toBeNull();
	});

	test("a selection across several lines starts empty, and never falls back to the word", () => {
		expect(searchFilesStart({ selection: "one\ntwo", word: "one", multiLine: true })).toBeNull();
		expect(searchFilesStart({ selection: "one two", word: "one", multiLine: true })).toBeNull();
		expect(searchFilesStart({ selection: "one\n", word: null, multiLine: false })).toBeNull();
	});

	test("text the search rejects starts empty: only spaces, too long, or a NUL", () => {
		expect(searchFilesStart({ selection: "   ", word: "word", multiLine: false })).toBeNull();
		expect(searchFilesStart({ selection: "x".repeat(MAX_TEXT_QUERY + 1), word: null, multiLine: false })).toBeNull();
		expect(searchFilesStart({ selection: "a\0b", word: null, multiLine: false })).toBeNull();
		expect(searchFilesStart({ selection: "", word: "x".repeat(MAX_TEXT_QUERY + 1), multiLine: false })).toBeNull();
	});
});

describe("the search in files shortcut and the store", () => {
	test("Ctrl+Shift+F is taken only with a worktree selected and no other dialog open, and then from a terminal too", async () => {
		const { store } = await startedStore();
		const none = { ...store.getState(), selection: null };
		expect(takesSearchFilesKey(CTRL_SHIFT_F, none, false)).toBe(false);
		expect(terminalLeavesToApp(CTRL_SHIFT_F, none, false)).toBe(false);
		store.select(FEATURE.id);
		expect(takesSearchFilesKey(CTRL_SHIFT_F, store.getState(), false)).toBe(true);
		expect(terminalLeavesToApp(CTRL_SHIFT_F, store.getState(), false)).toBe(true);
		// On macOS it is Cmd+Shift+F.
		expect(takesSearchFilesKey(key("F", { metaKey: true, shiftKey: true }), store.getState(), true)).toBe(true);
		expect(takesSearchFilesKey(key("P", { ctrlKey: true }), store.getState(), false)).toBe(false);
		store.openDialog({ kind: "settings" });
		expect(takesSearchFilesKey(CTRL_SHIFT_F, store.getState(), false)).toBe(false);
	});

	test("a key set in Settings takes its place", async () => {
		const { store } = await startedStore();
		store.select(FEATURE.id);
		expect(await store.savePreferences({ shortcuts: { "search-files": "Ctrl+Shift+Q" } })).toMatchObject({ outcome: "saved" });
		expect(takesSearchFilesKey(CTRL_SHIFT_F, store.getState(), false)).toBe(false);
		expect(takesSearchFilesKey(key("Q", { ctrlKey: true, shiftKey: true }), store.getState(), false)).toBe(true);
	});

	test("toggleSearchFiles opens it over the selected worktree and closes it again; nothing opens with another dialog open", async () => {
		const { store } = await startedStore();
		store.select(FEATURE.id);
		store.toggleSearchFiles();
		expect(store.getState().dialog).toEqual({ kind: "search-files", worktree: FEATURE.id });
		expect(takesSearchFilesKey(CTRL_SHIFT_F, store.getState(), false)).toBe(true);
		store.toggleSearchFiles();
		expect(store.getState().dialog).toBeNull();
		store.toggleSearchFiles({ query: "retries" });
		expect(store.getState().dialog).toEqual({ kind: "search-files", worktree: FEATURE.id, query: "retries" });
		store.toggleSearchFiles({ query: "other" });
		expect(store.getState().dialog).toBeNull();
		store.openDialog({ kind: "settings" });
		store.toggleSearchFiles();
		expect(store.getState().dialog?.kind).toBe("settings");
	});

	test("searches the worktree's text files on the mock engine, skipping ignored and binary ones, and stops at the limit", async () => {
		const { store } = await startedStore();
		const lines = async (query: string) => {
			const answer = await store.searchWorktreeText(FEATURE.id, query);
			return answer.outcome === "found" ? answer.matches.map(each => `${each.path}:${each.line}`) : [answer.outcome];
		};
		expect(await lines("checked 120")).toEqual([]);
		expect(await lines("checks the password")).toEqual(["tests/unit/login.test.ts:1"]);
		expect(await lines("padStart")).toEqual([]);
		const many = await store.searchWorktreeText(FEATURE.id, "compute(");
		expect(many.outcome === "found" && [many.matches.length, many.cut]).toEqual([MAX_TEXT_MATCHES, "matches"]);
		expect(await store.searchWorktreeText("no such worktree", "x")).toMatchObject({ outcome: "not-listed" });
	});

	test("the mock holds an answer until released, even after a newer search, and counts the stops", async () => {
		const { engine, store } = await startedStore();
		engine.holdTextSearch("plan");
		let held: unknown = null;
		void store.searchWorktreeText(FEATURE.id, "plan").then(answer => { held = answer; });
		store.stopWorktreeTextSearch();
		await store.searchWorktreeText(FEATURE.id, "plans");
		await settle();
		expect(held).toBeNull();
		engine.releaseTextSearch("plan");
		await settle();
		expect(held).toMatchObject({ outcome: "found" });
		expect(engine.textSearches()).toEqual({ queries: ["plan", "plans"], stops: 1 });
	});

	test("the palette lists it with its key, and says why it cannot run with no worktree selected", async () => {
		const { store } = await startedStore();
		const none = paletteEntries({ ...store.getState(), selection: null }, false).find(candidate => candidate.id === "action:search-files");
		expect(none).toMatchObject({ label: "Search in files", disabledReason: NO_WORKTREE_SELECTED, shortcut: "Ctrl+Shift+F" });
		store.select(FEATURE.id);
		const entry = paletteEntries(store.getState(), false).find(candidate => candidate.id === "action:search-files");
		expect(entry).toMatchObject({ disabledReason: null, shortcut: "Ctrl+Shift+F", action: { kind: "dialog", request: { kind: "search-files", worktree: FEATURE.id } } });
		expect(paletteEntries(store.getState(), true).find(candidate => candidate.id === "action:search-files")?.shortcut).toBe("Cmd+Shift+F");
	});
});
