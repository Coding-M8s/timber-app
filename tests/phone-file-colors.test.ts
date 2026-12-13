import { describe, expect, test } from "bun:test";
import { MAX_COLORED_LINE_LENGTH, asHunk, colorLines, colorsLines } from "../src/phone/file-colors";

describe("the colors of a file on the phone", () => {
	test("the lines are one hunk of context lines", () => {
		expect(asHunk(["a", "b"])).toEqual([{ kind: "context", text: "a", oldLine: null, newLine: null }, { kind: "context", text: "b", oldLine: null, newLine: null }]);
	});

	test("a line over the limit leaves the whole file plain", async () => {
		expect(colorsLines(["x".repeat(MAX_COLORED_LINE_LENGTH)])).toBe(true);
		expect(colorsLines(["x".repeat(MAX_COLORED_LINE_LENGTH + 1)])).toBe(false);
		expect(await colorLines("a.ts", ["const a = 1;", "x".repeat(MAX_COLORED_LINE_LENGTH + 1)])).toBeNull();
	});

	test("a kind of file with no coloring stays plain", async () => {
		expect(await colorLines("notes.unknownkind", ["const a = 1;"])).toBeNull();
	});

	test("a keyword, a string, and a comment of a TypeScript file get colors, and a blank line none", async () => {
		const lines = ["const text = \"hi\"; // note", "", "export function run() {", "\treturn 1;", "}"];
		const colors = await colorLines("a.ts", lines);
		expect(colors).not.toBeNull();
		expect(colors![1]).toBeNull();
		const first = colors![0]!;
		expect(first.map(piece => piece.text).join("")).toBe(lines[0]!);
		expect(first.some(piece => piece.className !== null)).toBe(true);
		expect(first.find(piece => piece.text === "const")?.className).toEqual(expect.any(String));
		expect(first.find(piece => piece.text.includes("// note"))?.className).toEqual(expect.any(String));
		expect(first.find(piece => piece.text === "const")?.className).not.toBe(first.find(piece => piece.text.includes("// note"))?.className);
	});
});
