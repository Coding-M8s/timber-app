import { describe, expect, test } from "bun:test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { searchFilesStart } from "../src/mainview/search-files-format";
import { editorSelection } from "../src/mainview/search-files-start";

/**
 * What the text editor gives search in files to start with (issue 760):
 * its selection, or the word at its cursor. Read from an editor state, so
 * no window is needed. Search in files in a real browser covers the diff,
 * a terminal, and rendered Markdown (search-files-browser.test.ts).
 */

const DOC = "const retries = 5;\nexport function computeTotal(items) {\n\n}";

function stateWith(selection: EditorSelection): EditorState {
	return EditorState.create({ doc: DOC, selection, extensions: EditorState.allowMultipleSelections.of(true) });
}

const starts = (selection: EditorSelection) => searchFilesStart(editorSelection(stateWith(selection)));

describe("what the text editor starts search in files with", () => {
	test("a selection on one line, as selected", () => {
		expect(editorSelection(stateWith(EditorSelection.single(6, 15)))).toEqual({ selection: "retries =", word: null, multiLine: false });
		expect(starts(EditorSelection.single(6, 15))).toBe("retries =");
	});

	test("with nothing selected, the word at the cursor, from its middle or its end", () => {
		const middle = DOC.indexOf("computeTotal") + 4;
		expect(starts(EditorSelection.single(middle))).toBe("computeTotal");
		expect(starts(EditorSelection.single(DOC.indexOf("computeTotal") + "computeTotal".length))).toBe("computeTotal");
	});

	test("with no word at the cursor, an empty box", () => {
		const blank = DOC.indexOf("\n\n") + 1;
		expect(editorSelection(stateWith(EditorSelection.single(blank)))).toEqual({ selection: "", word: null, multiLine: false });
		expect(starts(EditorSelection.single(blank))).toBeNull();
	});

	test("a selection across lines, or several selections, start empty", () => {
		expect(editorSelection(stateWith(EditorSelection.single(6, 25))).multiLine).toBe(true);
		expect(starts(EditorSelection.single(6, 25))).toBeNull();
		const two = EditorSelection.create([EditorSelection.range(0, 5), EditorSelection.range(6, 13)]);
		expect(editorSelection(stateWith(two)).multiLine).toBe(true);
		expect(starts(two)).toBeNull();
	});
});
