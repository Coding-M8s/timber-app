import { expect, test } from "bun:test";
import { createWordSelect, lineColumns, wordBoundary, wordSelectKey, type WordSelectTerminal } from "../src/mainview/terminal-word-select";

const key = (name: string, mods: { alt?: boolean; shift?: boolean; ctrl?: boolean; meta?: boolean } = { alt: true, shift: true }) =>
	({ type: "keydown", key: name, altKey: mods.alt ?? false, shiftKey: mods.shift ?? false, ctrlKey: mods.ctrl ?? false, metaKey: mods.meta ?? false });

test("Option+Shift+Left and Right are the word selection keys on macOS only", () => {
	expect(wordSelectKey(key("ArrowLeft"), true)).toBe(true);
	expect(wordSelectKey(key("ArrowRight"), true)).toBe(true);
	expect(wordSelectKey(key("ArrowLeft"), false)).toBe(false);
	expect(wordSelectKey(key("ArrowUp"), true)).toBe(false);
	expect(wordSelectKey(key("ArrowLeft", { alt: true }), true)).toBe(false);
	expect(wordSelectKey({ ...key("ArrowLeft"), type: "keyup" }, true)).toBe(false);
});

test("a word move skips the word and the separators beside it", () => {
	const chars = [..."ab cd"];
	expect(wordBoundary(chars, 5, "left", " ")).toBe(3);
	expect(wordBoundary(chars, 3, "left", " ")).toBe(0);
	expect(wordBoundary(chars, 0, "right", " ")).toBe(3);
	expect(wordBoundary(chars, 3, "right", " ")).toBe(5);
	expect(wordBoundary(chars, 0, "left", " ")).toBe(0);
});

test("lineColumns stops after the last character and keeps a wide character's columns", () => {
	const line = {
		length: 6,
		getCell: (column: number) => {
			if (column === 0) return { getChars: () => "a", getWidth: () => 1 };
			if (column === 1) return { getChars: () => "漢", getWidth: () => 2 };
			if (column === 2) return { getChars: () => "", getWidth: () => 0 };
			return { getChars: () => "", getWidth: () => 1 };
		},
	};
	expect(lineColumns(line)).toEqual(["a", "漢", ""]);
});

function fakeTerminal(text: string, cursor: number): WordSelectTerminal & { selection: string } {
	const chars = [...text];
	let range: { start: number; end: number } | null = null;
	const terminal: WordSelectTerminal & { selection: string } = {
		selection: "",
		buffer: {
			active: {
				baseY: 0,
				cursorY: 0,
				cursorX: cursor,
				getLine: () => ({
					length: Math.max(chars.length, cursor),
					getCell: column => ({ getChars: () => chars[column] ?? "", getWidth: () => 1 }),
				}),
			},
		},
		options: { wordSeparator: " " },
		hasSelection: () => range !== null && range.end > range.start,
		getSelectionPosition: () => range ? { start: { x: range.start, y: 0 }, end: { x: range.end, y: 0 } } : undefined,
		select: (column, _row, length) => {
			range = { start: column, end: column + length };
			terminal.selection = text.slice(column, column + length);
		},
		clearSelection: () => {
			range = null;
			terminal.selection = "";
		},
	};
	return terminal;
}

test("Option+Shift+Left selects the word before the cursor, and a second press takes the word before that", () => {
	const terminal = fakeTerminal("% electme", 9);
	const select = createWordSelect();
	expect(select(terminal, key("ArrowLeft"), true)).toBe(true);
	expect(terminal.selection).toBe("electme");
	expect(select(terminal, key("ArrowLeft"), true)).toBe(true);
	expect(terminal.selection).toBe("% electme");
});

test("Option+Shift+Right from the start of a word selects that word", () => {
	const terminal = fakeTerminal("electme next", 0);
	const select = createWordSelect();
	expect(select(terminal, key("ArrowRight"), true)).toBe(true);
	expect(terminal.selection).toBe("electme ");
});

test("the key is left alone off macOS", () => {
	const terminal = fakeTerminal("electme", 7);
	expect(createWordSelect()(terminal, key("ArrowLeft"), false)).toBe(false);
	expect(terminal.selection).toBe("");
});
