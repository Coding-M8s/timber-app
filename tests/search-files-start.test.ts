import { describe, expect, test } from "bun:test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { searchFilesStart } from "../src/mainview/search-files-format";
import { type SelectionHolders, type SelectionPage, editorSelection, pageSelection, selectedForSearch } from "../src/mainview/search-files-start";

/**
 * What the text editor gives search in files to start with (issue 760):
 * its selection, or the word at its cursor. Read from an editor state, so
 * no window is needed; so are the choice of where to read and the page's
 * selection, over stand-ins for the page. Search in files in a real
 * browser covers the editor, the diff, a terminal, and rendered Markdown
 * (search-files-browser.test.ts).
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

/** An element that matches the selectors holding any of `marks`, as `closest` asks. */
function element(...marks: string[]): Element {
	return { closest: (selectors: string) => marks.some(mark => selectors.includes(mark)) ? {} : null } as unknown as Element;
}

const CENTER = { contains: (node: Node | null) => node === INSIDE };
const INSIDE = { inside: true } as unknown as Node;
const OUTSIDE = { inside: false } as unknown as Node;

function selection(text: string, anchor = INSIDE, focus = anchor): Selection {
	return { isCollapsed: text === "", anchorNode: anchor, focusNode: focus, toString: () => text } as unknown as Selection;
}

function page(active: Element | null, selected: Selection | null): SelectionPage {
	return { activeElement: active, body: element(), getSelection: () => selected, getElementById: () => CENTER } as unknown as SelectionPage;
}

const NONE: SelectionHolders = { editorOf: () => null, terminalOf: () => undefined };

describe("where the text is read", () => {
	test("the text editor holding the keyboard, by its state, before the page's selection", () => {
		const holders: SelectionHolders = { ...NONE, editorOf: () => stateWith(EditorSelection.single(6, 13)) };
		expect(selectedForSearch(page(element(), selection("on the page")), holders)).toEqual({ selection: "retries", word: null, multiLine: false });
	});

	test("a terminal holding the keyboard, by its selection, several lines when it breaks a line", () => {
		const holding = (text: string): SelectionHolders => ({ ...NONE, terminalOf: () => ({ getSelection: () => text }) });
		expect(selectedForSearch(page(element(), selection("on the page")), holding("first"))).toEqual({ selection: "first", word: null, multiLine: false });
		expect(selectedForSearch(page(element(), null), holding("one\r\ntwo")).multiLine).toBe(true);
		expect(selectedForSearch(page(element(), null), holding(""))).toEqual({ selection: "", word: null, multiLine: false });
	});

	test("otherwise the page's selection in the center, read from the page's body when nothing is focused", () => {
		expect(selectedForSearch(page(null, selection("retries = 5")), NONE)).toEqual({ selection: "retries = 5", word: null, multiLine: false });
		expect(selectedForSearch(page(element(), selection("# Notes\n\nA paragraph")), NONE).multiLine).toBe(true);
	});

	test("a field holding the keyboard gives nothing, its own text included", () => {
		for (const field of ["input", "textarea", "select", "[contenteditable]"]) {
			expect(selectedForSearch(page(element(field), selection("typed")), NONE)).toEqual({ selection: "", word: null, multiLine: false });
		}
	});

	test("a page selection that is empty, missing, or runs out of the center gives nothing", () => {
		const nothing = { selection: "", word: null, multiLine: false };
		expect(pageSelection(null, CENTER)).toEqual(nothing);
		expect(pageSelection(selection(""), CENTER)).toEqual(nothing);
		expect(pageSelection(selection("words"), null)).toEqual(nothing);
		expect(pageSelection(selection("words", INSIDE, OUTSIDE), CENTER)).toEqual(nothing);
		expect(pageSelection(selection("words", OUTSIDE, INSIDE), CENTER)).toEqual(nothing);
		expect(pageSelection(selection("words"), CENTER)).toEqual({ selection: "words", word: null, multiLine: false });
	});
});
