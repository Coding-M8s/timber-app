import { describe, expect, test } from "bun:test";
import { savedMockFile } from "../src/mainview/engine/mock-file-changes";
import { mockPatch, oldSide } from "../src/mainview/engine/mock-patch";
import { fileLines, linesMatchDiff } from "../src/mainview/diff-unchanged";
import { parseDiff } from "../src/shared/file-changes";

const text = (lines: readonly string[]) => `${lines.join("\n")}\n`;

describe("the mock's patches", () => {
	test("print an edit as Git does, with three lines of context, and hunks far apart on their own", () => {
		const before = Array.from({ length: 20 }, (_, line) => `line ${line + 1}`);
		const after = before.map((line, index) => (index === 1 ? "changed" : line));
		after.splice(17, 1);
		expect(mockPatch("a.ts", text(before), text(after)).split("\n").filter(line => line.startsWith("@@") || /^[-+](?![-+])/.test(line)))
			.toEqual(["@@ -1,5 +1,5 @@", "-line 2", "+changed", "@@ -15,6 +15,5 @@", "-line 18"]);
	});

	test("have a new side that is the text, and an old side that is what it was", () => {
		const texts = ["a\nb\nc\n", "", "a\nX\nc\nd\n", "z\n", "a\nb\nb\nb\nc\n", text(Array.from({ length: 30 }, (_, line) => String(line % 7)))];
		for (const before of texts) {
			for (const after of texts) {
				if (before === after) {
					expect(mockPatch("a.ts", before, after)).toBe("");
					continue;
				}
				const patch = mockPatch("a.ts", before, after);
				expect(linesMatchDiff(parseDiff(patch), fileLines(after))).toBe(true);
				expect(oldSide(patch, after)).toBe(before);
			}
		}
	});

	test("a save beside a staged file lists the edit as unstaged, and saving what is staged takes it out again", () => {
		const staged = { change: { area: "staged" as const, kind: "modified" as const, path: "a.ts", previousPath: null, added: null, removed: null, version: "" }, patch: mockPatch("a.ts", "one\n", "two\n") };
		const edited = savedMockFile([staged], "a.ts", "two\n", "three\n");
		expect(edited.map(file => [file.change.area, file.patch === mockPatch("a.ts", "two\n", "three\n")])).toEqual([["staged", false], ["unstaged", true]]);
		expect(savedMockFile(edited, "a.ts", "three\n", "two\n")).toEqual([staged]);
	});
});
