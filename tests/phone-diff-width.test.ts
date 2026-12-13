import { describe, expect, test } from "bun:test";
import type { DiffLine } from "../src/shared/file-changes";
import { MARKER_COLUMNS, TAB_SIZE, textColumns, widestColumns } from "../src/phone/diff-width";

const line = (text: string): DiffLine => ({ kind: "context", text, oldLine: 1, newLine: 1 });

describe("the width a diff needs", () => {
	test("counts a plain line by its characters", () => {
		expect(textColumns("")).toBe(0);
		expect(textColumns("const a = 1;")).toBe(12);
	});

	test("counts a tab as far as the next tab stop, wherever it falls", () => {
		expect(textColumns("\tx")).toBe(TAB_SIZE + 1);
		expect(textColumns("ab\tx")).toBe(TAB_SIZE + 1);
		expect(textColumns("abcdefgh\tx")).toBe(2 * TAB_SIZE + 1);
		expect(textColumns("\t\t")).toBe(2 * TAB_SIZE);
	});

	test("counts wide characters twice, and a pair of surrogates once as the one character it is", () => {
		expect(textColumns("日本")).toBe(4);
		expect(textColumns("a😀")).toBe(3);
		expect(textColumns("é")).toBe(1);
	});

	test("takes the widest line of every piece, with the marker, and nothing for no lines", () => {
		expect(widestColumns([])).toBe(0);
		expect(widestColumns([{ lines: [] }])).toBe(0);
		expect(widestColumns([{ lines: [line("short"), line("\tlonger line")] }, { lines: [line("x".repeat(30))] }])).toBe(30 + MARKER_COLUMNS);
	});
});
