import type { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { CENTER_ID, editorSelectionText } from "./copy-on-select";
import { type SearchFilesSelection, searchFilesStart } from "./search-files-format";
import { terminalHolding } from "./terminal-view";

/**
 * What search in files starts with when its key opens it (issue 760): the
 * text selected where the keyboard is, read before the box opens and takes
 * the keyboard. The choice itself is `searchFilesStart`, pure, in
 * ./search-files-format.ts.
 */

const NOTHING: SearchFilesSelection = { selection: "", word: null, multiLine: false };
const breaksLine = (text: string) => /[\r\n]/.test(text);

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

/**
 * What is selected where the keyboard is: in the text editor, by its state;
 * in a terminal, by xterm; otherwise the page's selection inside the
 * workspace center, as in a diff or rendered Markdown. A field's own text
 * counts as nothing.
 */
export function selectedForSearch(document: Document): SearchFilesSelection {
	const active = document.activeElement;
	if (active?.closest(".cm-editor")) {
		const editor = EditorView.findFromDOM(active as HTMLElement);
		return editor === null ? NOTHING : editorSelection(editor.state);
	}
	const terminal = active ? terminalHolding(active) : undefined;
	if (terminal !== undefined) {
		const selection = terminal.getSelection();
		return { selection, word: null, multiLine: breaksLine(selection) };
	}
	if (active?.closest("input, textarea, select") || active instanceof HTMLElement && active.isContentEditable) return NOTHING;
	const page = document.getSelection();
	const center = document.getElementById(CENTER_ID);
	if (page === null || page.rangeCount === 0 || page.isCollapsed || center === null) return NOTHING;
	if (!center.contains(page.anchorNode) || !center.contains(page.focusNode)) return NOTHING;
	const selection = page.toString();
	return { selection, word: null, multiLine: breaksLine(selection) };
}

/** The text the box starts with, or undefined for an empty box. */
export function searchFilesStartFrom(document: Document): string | undefined {
	return searchFilesStart(selectedForSearch(document)) ?? undefined;
}
