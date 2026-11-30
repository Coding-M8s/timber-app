import { describe, expect, test } from "bun:test";
import { SearchQuery, setSearchQuery } from "@codemirror/search";
import { EditorState, StateEffect, Text } from "@codemirror/state";
import { findFieldKey, loadedSupport, reloadApplies, updateShows } from "../src/mainview/components/text-editor-parts";
import { pickLanguage } from "../src/mainview/editor-language";

const key = (name: string, change: Partial<{ shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) =>
	({ key: name, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...change });

describe("the keys of the editor's search field", () => {
	test("Enter and F3 go to a match, with or without Shift, and Escape closes the bar", () => {
		expect(findFieldKey(key("Enter"), true)).toBe("go");
		expect(findFieldKey(key("Enter", { shiftKey: true }), true)).toBe("go");
		expect(findFieldKey(key("F3"), false)).toBe("go");
		expect(findFieldKey(key("Escape"), false)).toBe("close");
	});

	test("Ctrl+F or Cmd+F selects the field's text, read-only too", () => {
		expect(findFieldKey(key("f", { ctrlKey: true }), false)).toBe("select");
		expect(findFieldKey(key("F", { metaKey: true }), true)).toBe("select");
		expect(findFieldKey(key("f", { ctrlKey: true, shiftKey: true }), true)).toBeNull();
		expect(findFieldKey(key("f", { ctrlKey: true, altKey: true }), true)).toBeNull();
		expect(findFieldKey(key("f"), true)).toBeNull();
	});

	test("Ctrl+S saves only when the file can be edited", () => {
		expect(findFieldKey(key("s", { ctrlKey: true }), true)).toBe("save");
		expect(findFieldKey(key("S", { metaKey: true }), true)).toBe("save");
		expect(findFieldKey(key("s", { ctrlKey: true }), false)).toBeNull();
		expect(findFieldKey(key("s", { metaKey: true, shiftKey: true }), true)).toBeNull();
		expect(findFieldKey(key("s"), true)).toBeNull();
	});

	test("any other key is left to the field", () => {
		expect(findFieldKey(key("a"), true)).toBeNull();
		expect(findFieldKey(key("a", { ctrlKey: true }), true)).toBeNull();
	});
});

describe("what an editor update shows again", () => {
	const searched = { effects: [setSearchQuery.of(new SearchQuery({ search: "a" }))] };
	const other = { effects: [StateEffect.reconfigure.of([])] };

	test("the caret and the matches when the text or the selection changed", () => {
		expect(updateShows({ docChanged: true, selectionSet: false, transactions: [] })).toEqual({ caret: true, found: true });
		expect(updateShows({ docChanged: false, selectionSet: true, transactions: [other] })).toEqual({ caret: true, found: true });
	});

	test("only the matches when the search changed", () => {
		expect(updateShows({ docChanged: false, selectionSet: false, transactions: [other, searched] })).toEqual({ caret: false, found: true });
	});

	test("nothing otherwise", () => {
		expect(updateShows({ docChanged: false, selectionSet: false, transactions: [other] })).toEqual({ caret: false, found: false });
	});
});

describe("the file read again from disk, in place", () => {
	const before = Text.of(["one"]);
	const after = Text.of(["two"]);
	const showing = (text: string) => ({ state: EditorState.create({ doc: text }) });

	test("goes in when the editor still shows the text it was read with", () => {
		expect(reloadApplies(showing("one"), before, after)).toBe(true);
	});

	test("waits for an editor, a new read, and nothing unsaved", () => {
		expect(reloadApplies(null, before, after)).toBe(false);
		expect(reloadApplies(showing("one"), before, before)).toBe(false);
		expect(reloadApplies(showing("one, edited"), before, after)).toBe(false);
	});
});

describe("the coloring an editor starts with", () => {
	test("is nothing for plain text, and the parser once it is loaded", async () => {
		expect(loadedSupport({ kind: "plain", reason: "too long" })).toEqual([]);
		const language = pickLanguage("a.ts", { lines: 1, length: 1 });
		if (language.kind !== "colored") throw new Error("a.ts should be colored");
		const support = await language.description.load();
		expect(loadedSupport(language)).toBe(support);
	});
});
