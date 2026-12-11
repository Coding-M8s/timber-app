import { describe, expect, test } from "bun:test";
import { EditorState } from "@codemirror/state";
import { isDefinitionClick, nameAtPlace, navigationKeys, placeOf } from "../src/mainview/components/text-editor-navigation";
import { pickLanguage } from "../src/mainview/editor-language";
import type { AppStore } from "../src/mainview/store/store";

/**
 * The text editor's side of finding a name (issue 754) without a window:
 * the name at a place, the caret's place, which press is a Ctrl+click, and
 * the keys. The keys working in the editor are tried in a real browser
 * (text-editor-navigation-browser.test.ts).
 */

const click = (extra: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>>, button = 0) =>
	({ button, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...extra });

describe("the editor's navigation", () => {
	test("Ctrl+click is the main button with Ctrl, or Cmd on macOS, and nothing else held", () => {
		expect(isDefinitionClick(click({ ctrlKey: true }), false)).toBe(true);
		expect(isDefinitionClick(click({ metaKey: true }), false)).toBe(false);
		expect(isDefinitionClick(click({ metaKey: true }), true)).toBe(true);
		expect(isDefinitionClick(click({ ctrlKey: true }), true)).toBe(false);
		expect(isDefinitionClick(click({ ctrlKey: true, shiftKey: true }), false)).toBe(false);
		expect(isDefinitionClick(click({ ctrlKey: true, altKey: true }), false)).toBe(false);
		expect(isDefinitionClick(click({ ctrlKey: true }, 2), false)).toBe(false);
	});

	test("the caret's place counts lines and columns from 1", () => {
		const state = EditorState.create({ doc: "one\ntwo three\n", selection: { anchor: 8 } });
		expect(placeOf(state, "a.txt")).toEqual({ path: "a.txt", line: 2, column: 5 });
		expect(placeOf(state, "a.txt", 0)).toEqual({ path: "a.txt", line: 1, column: 1 });
	});

	test("the name at a place is the word there in plain text, and the syntax tree's leaf in code", async () => {
		const plain = EditorState.create({ doc: "call helper now. 12" });
		expect(nameAtPlace(plain, 7)?.name).toBe("helper");
		expect(nameAtPlace(plain, 16)).toBeNull();
		expect(nameAtPlace(plain, 18)).toBeNull();

		const php = pickLanguage("a.php", { lines: 1, length: 1 });
		if (php.kind !== "colored") throw new Error("PHP is not colored");
		const code = EditorState.create({ doc: "<?php echo $count; // note", extensions: [await php.description.load()] });
		expect(nameAtPlace(code, code.doc.toString().indexOf("count"))?.name).toBe("$count");
		expect(nameAtPlace(code, code.doc.toString().indexOf("note"))).toBeNull();

		const markdown = pickLanguage("a.md", { lines: 1, length: 1 });
		if (markdown.kind !== "colored") throw new Error("Markdown is not colored");
		const notes = EditorState.create({ doc: "# Notes\n\nSee helper here.\n", extensions: [await markdown.description.load()] });
		expect(nameAtPlace(notes, notes.doc.toString().indexOf("helper") + 1)?.name).toBe("helper");
	});

	test("F12, Shift+F12, and Alt+Left (Ctrl+- on macOS) are taken ahead of the editor's own keys", () => {
		const keys = navigationKeys({ store: {} as AppStore, worktreeId: "w", path: "a.ts", language: null, say: () => {} });
		expect(keys.map(key => [key.key, key.mac])).toEqual([["F12", undefined], ["Shift-F12", undefined], ["Alt-ArrowLeft", "Ctrl--"]]);
	});
});
