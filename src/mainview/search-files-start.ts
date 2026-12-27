import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { CENTER_ID, editorSelectionText } from "./copy-on-select";
import { type SearchFilesSelection, searchFilesStart } from "./search-files-format";
import { terminalHolding } from "./terminal-registry";

/**
 * What search in files starts with when its key opens it (issue 760): the
 * text selected where the keyboard is, read before the box opens and takes
 * the keyboard. The choice itself is `searchFilesStart`, pure, in
 * ./search-files-format.ts.
 */

const NOTHING: SearchFilesSelection = { selection: "", word: null, multiLine: false };
const breaksLine = (text: string) => /[\r\n]/.test(text);
/** Fields, whose own text is never the page's selection here. */
const FIELDS = "input, textarea, select, [contenteditable]:not([contenteditable=\"false\"])";

/** The text editor's selection, or with nothing selected the word at its cursor. Read from its state, so lines out of view count. */
export function editorSelection(state: EditorState): SearchFilesSelection {
	const selection = editorSelectionText(state);
	if (selection === "") {
		const word = state.wordAt(state.selection.main.head);
		return { selection, word: word === null ? null : state.sliceDoc(word.from, word.to), multiLine: false };
	}
	const ranges = state.selection.ranges.filter(range => !range.empty);
	const multiLine = ranges.length > 1 || ranges.some(range => state.doc.lineAt(range.from).number !== state.doc.lineAt(range.to).number);
	return { selection, word: null, multiLine };
}

/** Text selected outside the editor, in a terminal or on the page: no word, and several lines when it breaks a line. */
export function textSelection(selection: string): SearchFilesSelection {
	return { selection, word: null, multiLine: breaksLine(selection) };
}

/** The page's selection, as much of it as is read here. */
type PageSelection = Pick<Selection, "isCollapsed" | "anchorNode" | "focusNode" | "toString">;

/** The page's selection when it lies inside the workspace center, as in a diff or rendered Markdown; nothing otherwise. */
export function pageSelection(page: PageSelection | null, center: Pick<Node, "contains"> | null): SearchFilesSelection {
	if (page === null || page.isCollapsed || center === null) return NOTHING;
	return center.contains(page.anchorNode) && center.contains(page.focusNode) ? textSelection(page.toString()) : NOTHING;
}

/** Where the keyboard can be that holds its own selection: the text editor and a terminal. */
export interface SelectionHolders {
	/** The state of the text editor holding `active`, or null. */
	editorOf(active: Element): EditorState | null;
	/** The terminal holding `active`, or undefined. */
	terminalOf(active: Element): { getSelection(): string } | undefined;
}

const HOLDERS: SelectionHolders = {
	editorOf: active => active.closest(".cm-editor") === null ? null : EditorView.findFromDOM(active as HTMLElement)?.state ?? null,
	terminalOf: terminalHolding,
};

/** What the editor or terminal holding `active` has selected, or null when neither holds it. */
function heldSelection(active: Element, holders: SelectionHolders): SearchFilesSelection | null {
	const editor = holders.editorOf(active);
	if (editor !== null) return editorSelection(editor);
	const terminal = holders.terminalOf(active);
	return terminal === undefined ? null : textSelection(terminal.getSelection());
}

/** The page, as much of it as is read here. */
export type SelectionPage = Pick<Document, "activeElement" | "body" | "getSelection" | "getElementById">;

/**
 * What is selected where the keyboard is: in the text editor, by its state;
 * in a terminal, by xterm; otherwise the page's selection inside the
 * workspace center. A field's own text counts as nothing.
 */
export function selectedForSearch(page: SelectionPage, holders: SelectionHolders = HOLDERS): SearchFilesSelection {
	const active = page.activeElement ?? page.body;
	const held = heldSelection(active, holders);
	if (held !== null) return held;
	return active.closest(FIELDS) === null ? pageSelection(page.getSelection(), page.getElementById(CENTER_ID)) : NOTHING;
}

/** The text the box starts with, or undefined for an empty box. */
export function searchFilesStartFrom(document: Document): string | undefined {
	return searchFilesStart(selectedForSearch(document)) ?? undefined;
}
