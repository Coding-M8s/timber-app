import { describe, expect, test } from "bun:test";
import { getSearchQuery, search, setSearchQuery } from "@codemirror/search";
import { EditorState, Text } from "@codemirror/state";
import { everyChange, lineMatches, matchChange } from "../src/mainview/diff-search";
import { badPattern, describeResults, escapePattern, expandReplacement, findSwitchKey, keepCase } from "../src/mainview/find-options";
import { initialFind, reduceFind } from "../src/mainview/diff-search";
import { countMatches, findScope, plainedSearch, queryMatches, replacements, replaceStep, searchFor, toggledScope, typedSearch, withinLines } from "../src/mainview/text-editor-search";

/*
 * The find widget's switches (issue 1661), as VS Code has them, without a
 * window: their keys and count, Whole word, regular expressions, Preserve
 * case, and Find in selection, in a file's editor and in a diff.
 */

const chord = (code: string, extra: Partial<Parameters<typeof findSwitchKey>[0]> = {}) => ({ code, altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, ...extra });

/** An editor's state with a search set, as the widget sets it. */
function searching(doc: string, query: ReturnType<typeof searchFor>, selection?: { anchor: number; head: number }): EditorState {
	const state = EditorState.create({ doc, extensions: [findScope, search()], ...(selection ? { selection } : {}) });
	return state.update({ effects: setSearchQuery.of(query) }).state;
}

/** The text after Replace is pressed `times`. */
function pressed(state: EditorState, times: number, preserveCase = false): string {
	let now = state;
	for (let press = 0; press < times; press++) {
		const step = replaceStep(now, preserveCase);
		if (step) now = now.update(step).state;
	}
	return now.doc.toString();
}

/** The text after Replace all. */
function replaced(state: EditorState, preserveCase = false): string {
	return state.update({ changes: replacements(state, getSearchQuery(state), preserveCase) }).state.doc.toString();
}

describe("the widget's switches", () => {
	test("Alt with C, W, R, P, or L turns one, and no other key does", () => {
		expect(["KeyC", "KeyW", "KeyR", "KeyP", "KeyL"].map(code => findSwitchKey(chord(code)))).toEqual(["caseSensitive", "wholeWord", "regex", "preserveCase", "scope"]);
		expect(findSwitchKey(chord("KeyA"))).toBeNull();
		for (const other of [{ altKey: false }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true }]) expect(findSwitchKey(chord("KeyC", other))).toBeNull();
	});

	test("the count says the match and the total, as VS Code does", () => {
		expect(describeResults(0, -1, false)).toBe("No results");
		expect(describeResults(12, -1, false)).toBe("? of 12");
		expect(describeResults(12, 2, false)).toBe("3 of 12");
		expect(describeResults(10_000, 0, false)).toMatch(/\+$/);
		expect(describeResults(0, -1, true)).toBe("Bad pattern");
	});

	test("a pattern that cannot be read is said, and text is made a pattern that finds it", () => {
		expect([badPattern("("), badPattern("a+"), badPattern("")]).toEqual([true, false, false]);
		expect(new RegExp(escapePattern("a.b(c)*[d]\\e"), "u").exec("a.b(c)*[d]\\e")?.[0]).toBe("a.b(c)*[d]\\e");
	});

	test("a replacement takes the groups a pattern found", () => {
		expect(expandReplacement("$2-$1 $& $$ $3 \\n\\t\\\\", ["ab", "a", "b"])).toBe("b-a ab $ $3 \n\t\\");
		expect(expandReplacement("$12", ["ab", "a"])).toBe("a2");
	});

	test("Preserve case follows the capitals of what is replaced", () => {
		expect([keepCase("MY-NAME", "new-title"), keepCase("My_Name", "new_title")]).toEqual(["NEW-TITLE", "New_Title"]);
		expect([keepCase("NAME", "title"), keepCase("name", "Title"), keepCase("Name", "title"), keepCase("nAme", "Title"), keepCase("42", "Title")]).toEqual(["TITLE", "title", "Title", "title", "Title"]);
	});
});

describe("searching a file's editor", () => {
	test("Whole word leaves names that only hold the word", () => {
		const state = searching("add added add_one add", searchFor("add", false, "sum", { wholeWord: true }));
		expect(replaced(state)).toBe("sum added add_one sum");
		expect(countMatches(state).count).toBe(2);
	});

	test("a regular expression replaces with its groups, and a bad one finds nothing", () => {
		expect(replaced(searching("a=1\nb=2", searchFor("(\\w)=(\\d)", false, "$2=$1", { regex: true })))).toBe("1=a\n2=b");
		expect(queryMatches(searching("((", searchFor("(", false, "", { regex: true })), searchFor("(", false, "", { regex: true }))).toEqual([]);
	});

	test("Preserve case replaces each match in its own capitals, one at a time too", () => {
		const state = searching("name Name NAME", searchFor("name", false, "title"), { anchor: 5, head: 9 });
		expect(replaced(state, true)).toBe("title Title TITLE");
		expect(pressed(state, 1, true)).toBe("name Title NAME");
	});

	test("Replace pressed again and again goes on through the matches, adding to no place twice", () => {
		expect(pressed(searching("a\nb\nc", searchFor("$", false, ";", { regex: true })), 4)).toBe("a;\nb;\nc;");
		expect(pressed(searching("aaaa", searchFor("aa", false, "a")), 3)).toBe("aa");
		expect(pressed(searching("a", searchFor("a", false, "\\r\\n", { regex: true })), 2)).toBe("\n");
		expect(pressed(searching("abcdef", searchFor("\\w{3}", false, "x", { regex: true })), 3)).toBe("xx");
	});

	test("a pattern stays within a line unless it names a line break, and the field shows it as typed", () => {
		const state = searching("a  \n\n  b\nc\n", searchFor("\\s+$", false, "", { regex: true }));
		expect(replaced(state)).toBe("a\n\n  b\nc\n");
		expect(typedSearch(getSearchQuery(state))).toBe("\\s+$");
		expect(replaced(searching('a="x\ny"', searchFor('[^"]+"', false, "-", { regex: true })))).toBe("-x\n-");
		expect(replaced(searching("a\nb", searchFor("a\\nb", false, "ab", { regex: true })))).toBe("ab");
		for (const pattern of ["[\\r\\n]+", "[\\n]", "[\\s\\n]+"]) expect(replaced(searching("a\n\nb", searchFor(pattern, false, "", { regex: true })))).toBe("ab");
		expect(replaced(searching("a\nb", searchFor("[^\\n]+", false, "-", { regex: true })))).toBe("-\n-");
		expect(replaced(searching("1\n2", searchFor("\\P{L}+\\s?", false, "-", { regex: true })))).toBe("-\n-");
		expect(withinLines("\\d[\\s]\\.")).toBe("\\d(?:(?!\\n)[\\s])\\.");
	});

	test("replacing one match leaves a group that matched nothing empty", () => {
		expect(pressed(searching("a", searchFor("(a)(b)?", false, "$1-$2", { regex: true })), 2)).toBe("a-");
	});

	test("with the setting off the switches and the part searched are dropped", () => {
		const state = searching("a.a axa", searchFor("a.a", false, "", { regex: true }));
		const plain = state.update({ effects: plainedSearch(state) }).state;
		expect([typedSearch(getSearchQuery(plain)), getSearchQuery(plain).regexp, countMatches(plain).count]).toEqual(["a.a", false, 1]);
		expect(plainedSearch(plain)).toEqual([]);
	});

	test("Find in selection keeps to the text selected, moving with edits, until turned off", () => {
		const before = searching("one\none\none", searchFor("one", false, "1"), { anchor: 4, head: 7 });
		const scoped = before.update({ effects: toggledScope(before) }).state;
		expect(replaced(scoped)).toBe("one\n1\none");
		const edited = scoped.update({ changes: { from: 0, insert: "new\n" } }).state;
		expect(replaced(edited)).toBe("new\none\n1\none");
		const off = scoped.update({ effects: toggledScope(scoped) }).state;
		expect(replaced(off)).toBe("1\n1\n1");
	});
});

describe("searching a diff", () => {
	test("finds what the file's editor does with Whole word and regular expressions", () => {
		expect(lineMatches("add added", "add", false, { wholeWord: true })).toEqual([{ from: 0, to: 3 }]);
		expect(lineMatches("x1 y22", "\\d+", false, { regex: true })).toEqual([{ from: 1, to: 2 }, { from: 4, to: 6 }]);
		expect(lineMatches("abc", "x*", false, { regex: true })).toEqual([]);
		expect(lineMatches("abc", "(", false, { regex: true })).toEqual([]);
	});

	test("after a replacement with a line break, goes on from the line it ends on", () => {
		const shown = { file: "a", comparison: "uncommitted" as const, sections: [] };
		const match = { section: 0, hunk: 0, line: 1, side: null, row: 1, from: 4, to: 5 };
		const after = reduceFind(initialFind(shown), { type: "replaced", match, inserted: "x\nyz" });
		expect(after.stepped).toEqual({ ...match, line: 2, row: 2, from: 2, to: 2 });
	});

	test("replaces with groups and capitals, in one place or in the part selected", () => {
		const doc = Text.of(["Item-1 item-2", "item-3"]);
		const how = { query: "(item)-(\\d)", caseSensitive: false, regex: true, preserveCase: true, replacement: "row $2" };
		expect(everyChange(doc, how).map(change => change.insert)).toEqual(["Row 1", "row 2", "row 3"]);
		expect(everyChange(doc, how, { from: 7, to: 13 })).toEqual([{ from: 7, to: 13, insert: "row 2" }]);
		expect(matchChange(doc, { kind: "text", line: 1, from: 0 }, how)).toEqual({ from: 14, to: 20, insert: "row 3" });
		expect(matchChange(doc, { kind: "text", line: 1, from: 2 }, how)).toBeNull();
	});
});
