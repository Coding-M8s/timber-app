import { describe, expect, test } from "bun:test";
import { EditorSelection, EditorState } from "@codemirror/state";
import { copiesFromPress, copiesOnSelect, editorCopy, editorSelectionText, forcesSelection, inFileTab, pageCopy, pressMadeSelection, sameSpot, spotOf, terminalCopies, textToCopy } from "../src/mainview/copy-on-select";

/**
 * Copy on select (issue 415), the rules without a window. How a real press
 * and release copy, in a terminal and the rest of the workspace center, is
 * tested in tests/copy-on-select-browser.test.ts.
 */

const NONE = { shiftKey: false, altKey: false };
const SHIFT = { shiftKey: true, altKey: false };

/** Whether a press in a terminal copies, with the program taking the mouse (`tracking`) or not, as Linux and Windows decide. */
const copies = (tracking: string, press: { shiftKey: boolean; altKey: boolean }) => terminalCopies(tracking, forcesSelection(press, false));

describe("what is copied", () => {
	test("text is copied as it is, and nothing or only white space never is", () => {
		expect(textToCopy("bun test")).toBe("bun test");
		expect(textToCopy("  indented\n")).toBe("  indented\n");
		expect(textToCopy("")).toBeNull();
		expect(textToCopy(" \n\t ")).toBeNull();
		expect(textToCopy(null)).toBeNull();
		expect(textToCopy(undefined)).toBeNull();
	});

	test("an editor's selection is read from its state, every range joined by its line break, lines out of view included", () => {
		const doc = Array.from({ length: 2000 }, (_, line) => `line ${line + 1}`).join("\n");
		const whole = EditorState.create({ doc, selection: EditorSelection.single(0, doc.length) });
		expect(editorSelectionText(whole)).toBe(doc);
		const two = EditorState.create({ doc: "alpha beta\ngamma", selection: EditorSelection.create([EditorSelection.range(0, 5), EditorSelection.range(11, 16)]), extensions: EditorState.allowMultipleSelections.of(true) });
		expect(editorSelectionText(two)).toBe("alpha\ngamma");
		expect(editorSelectionText(EditorState.create({ doc: "alpha", selection: EditorSelection.cursor(2) }))).toBe("");
	});

	test("a press that left the page's selection where it was selected nothing new", () => {
		const node = {};
		const spot = { anchorNode: node, anchorOffset: 1, focusNode: node, focusOffset: 4 };
		expect(sameSpot(spot, { ...spot })).toBe(true);
		expect(sameSpot(spot, { ...spot, focusOffset: 5 })).toBe(false);
		expect(sameSpot(spot, { ...spot, focusNode: {} })).toBe(false);
		expect(sameSpot(null, null)).toBe(true);
		expect(sameSpot(null, spot)).toBe(false);
	});
});

describe("where a press can copy", () => {
	/** An element inside the ones `inside` matches, as `closest` finds them. */
	const at = (...inside: string[]) => ({ closest: (selectors: string) => selectors.split(",").some(selector => inside.includes(selector.trim())) ? {} as Element : null });

	test("in the center's text, the editor's text included", () => {
		expect(copiesFromPress(at("#workspace-panel"))).toBe(true);
		expect(copiesFromPress(at("#workspace-panel", ".cm-editor", ".cm-content"))).toBe(true);
	});

	test("never outside the center, nor in a terminal, a field, a dialog, a menu, the editor's search bar, or its gutter", () => {
		expect(copiesFromPress(at())).toBe(false);
		for (const part of [".xterm", "input", "textarea", "select", "dialog", "[role=\"menu\"]", ".cm-panels"]) expect(copiesFromPress(at("#workspace-panel", part))).toBe(false);
		expect(copiesFromPress(at("#workspace-panel", ".cm-editor"))).toBe(false);
	});

	test("a file tab is the file viewer, whatever part of it: Edit, Rendered, Source, or its bar (issue 997)", () => {
		expect(inFileTab(at("#workspace-panel", ".file-viewer", ".cm-editor", ".cm-content"))).toBe(true);
		expect(inFileTab(at("#workspace-panel", ".file-viewer"))).toBe(true);
		expect(inFileTab(at("#workspace-panel"))).toBe(false);
		expect(inFileTab(at("#workspace-panel", ".doc-pane"))).toBe(false);
	});
});

describe("which settings a press follows (issue 997)", () => {
	const settings = (copyOnSelect: boolean, copyOnSelectInFiles: boolean) => ({ copyOnSelect, copyOnSelectInFiles });

	test("outside a file tab only copy on select counts", () => {
		expect(copiesOnSelect(settings(true, false), false)).toBe(true);
		expect(copiesOnSelect(settings(true, true), false)).toBe(true);
		expect(copiesOnSelect(settings(false, false), false)).toBe(false);
		expect(copiesOnSelect(settings(false, true), false)).toBe(false);
	});

	test("in a file tab both must be on", () => {
		expect(copiesOnSelect(settings(true, true), true)).toBe(true);
		expect(copiesOnSelect(settings(true, false), true)).toBe(false);
		expect(copiesOnSelect(settings(false, true), true)).toBe(false);
		expect(copiesOnSelect(settings(false, false), true)).toBe(false);
	});
});

describe("only what a press selected is copied", () => {
	test("in the editor: a selection the press changed, never one left as it was", () => {
		const before = EditorSelection.single(0, 5);
		expect(editorCopy(before, EditorState.create({ doc: "alpha beta", selection: EditorSelection.single(6, 10) }))).toBe("beta");
		expect(editorCopy(before, EditorState.create({ doc: "alpha beta", selection: EditorSelection.single(0, 5) }))).toBeNull();
		expect(editorCopy(before, EditorState.create({ doc: "alpha    ", selection: EditorSelection.single(5, 9) }))).toBeNull();
	});

	/** A page selection over `text`, from `anchor` to `focus`. */
	const selected = (text: string, anchor: object, focus: object = anchor) => ({ anchorNode: anchor, anchorOffset: 0, focusNode: focus, focusOffset: text.length, rangeCount: 1, toString: () => text });
	const inCenter = {};
	const inSidebar = {};
	const center = { contains: (node: unknown) => node === inCenter };

	test("on the page: a selection the press moved, inside the center, and not only white space", () => {
		expect(pageCopy(null, selected("plain words", inCenter), center)).toBe("plain words");
		expect(pageCopy(spotOf(selected("plain words", inCenter)), selected("plain words", inCenter), center)).toBeNull();
		expect(pageCopy(null, selected("plain words", inCenter, inSidebar), center)).toBeNull();
		expect(pageCopy(null, selected("   ", inCenter), center)).toBeNull();
		expect(pageCopy(null, null, center)).toBeNull();
		expect(pageCopy(null, selected("plain words", inCenter), null)).toBeNull();
	});

	test("a page with nothing selected has no spot", () => {
		expect(spotOf(null)).toBeNull();
		expect(spotOf({ ...selected("", inCenter), rangeCount: 0 })).toBeNull();
	});
});

describe("a terminal copies only when no program would copy for itself", () => {
	test("no program takes the mouse (a shell, Cursor Agent, Grok Build): a plain drag copies", () => {
		expect(copies("none", NONE)).toBe(true);
		expect(copies("none", SHIFT)).toBe(true);
	});

	test("a program that copies by itself takes the mouse (Claude Code, Codex, OpenCode): a plain drag writes nothing a second time", () => {
		for (const tracking of ["x10", "vt200", "drag", "any"]) expect(copies(tracking, NONE)).toBe(false);
	});

	test("a program takes the mouse without copying (Gemini CLI, Copilot CLI): Shift+drag forces a selection, and copies", () => {
		for (const tracking of ["vt200", "drag", "any"]) expect(copies(tracking, SHIFT)).toBe(true);
	});

	test("on macOS, as xterm does, only Option forces a selection, and only with its option on, which the app leaves off", () => {
		expect(forcesSelection(SHIFT, true)).toBe(false);
		expect(forcesSelection({ shiftKey: false, altKey: true }, true)).toBe(false);
		expect(forcesSelection({ shiftKey: false, altKey: true }, true, true)).toBe(true);
		expect(terminalCopies("any", forcesSelection(SHIFT, true))).toBe(false);
	});
});

describe("a terminal copies only a selection the press made", () => {
	const range = (from: number, to: number) => ({ start: { x: from, y: 0 }, end: { x: to, y: 0 } });

	test("xterm cleared the old selection as the press started: what is selected at release is new, even the same cells again", () => {
		expect(pressMadeSelection({ before: range(0, 5), cleared: true }, range(0, 5))).toBe(true);
		expect(pressMadeSelection({ before: null, cleared: false }, range(2, 9))).toBe(true);
	});

	test("the press moved the selection, as Shift extends it", () => {
		expect(pressMadeSelection({ before: range(0, 5), cleared: false }, range(0, 11))).toBe(true);
	});

	test("a press xterm never handled left the old selection where it was, and nothing selected copies nothing", () => {
		expect(pressMadeSelection({ before: range(0, 5), cleared: false }, range(0, 5))).toBe(false);
		expect(pressMadeSelection({ before: range(0, 5), cleared: true }, null)).toBe(false);
	});
});
