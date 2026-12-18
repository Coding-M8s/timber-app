import { closeBrackets, insertBracket } from "@codemirror/autocomplete";
import { cursorCharLeft, cursorCharRight, cursorLineDown, cursorLineUp, defaultKeymap, history, historyKeymap, indentMore, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
import { closeSearchPanel, findNext, findPrevious, openSearchPanel, search, searchPanelOpen, setSearchQuery } from "@codemirror/search";
import { Compartment, EditorState, Text, Transaction } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from "@codemirror/view";
import { codeHighlighting, pickLanguage } from "../mainview/editor-language";
import { caretAfterReload, changeBetween, indentUnitOf } from "../mainview/text-editor-format";
import { countMatches, searchFor } from "../mainview/text-editor-search";
import { colorsLines } from "./file-colors";

/**
 * The phone's editor of one file (issue 823), on the same CodeMirror packages,
 * languages, and colors as the desktop's file tab. This module holds those
 * packages, so the page loads it only through `import()`, when the person
 * presses Edit. The screen around it (screens/FileEditor.tsx) draws every
 * button and never touches CodeMirror.
 */

/** What the screen draws of the editor, told at each change. */
export interface EditorReport {
	/** Whether the text differs from the one last given as saved. */
	dirty: boolean;
	canUndo: boolean;
	canRedo: boolean;
	lines: number;
	/** The matches of the search, and which one is selected (-1 for none). Null while no search is open. */
	found: { count: number; current: number } | null;
}

export type CaretMove = "left" | "right" | "up" | "down";

export interface PhoneEditor {
	text(): string;
	/** Show another text in place of this one, with the caret's line kept and undo started again from it. */
	replace(text: string): void;
	/** The text that counts as saved, or null when none does. */
	settle(saved: string | null): void;
	undo(): void;
	redo(): void;
	/** Type a character at the caret, closing a bracket or a quote as typing it would. */
	insert(character: string): void;
	/** A tab, or the spaces the file indents with; with lines selected, those are indented. */
	indent(): void;
	move(way: CaretMove): void;
	/** Search for a text, or with null end the search. */
	find(text: string | null): void;
	findNext(way: "next" | "previous"): void;
	goToLine(line: number): void;
	focus(): void;
	destroy(): void;
}

export interface EditorOptions {
	path: string;
	text: string;
	/** The text that counts as saved, or null when none does. */
	saved: string | null;
	/** The line to open at, from 1. */
	line: number;
	onReport(report: EditorReport): void;
	/** The text changed. Told before the report. */
	onEdit(): void;
	onSave(): void;
}

const MOVES: Record<CaretMove, (view: EditorView) => boolean> = { left: cursorCharLeft, right: cursorCharRight, up: cursorLineUp, down: cursorLineDown };

/** The lines kept in sight around the caret, in pixels, so the line typed in is never right at the keyboard's edge. */
const CARET_MARGIN = 28;

const showCaret = (view: EditorView) => EditorView.scrollIntoView(view.state.selection.main.head, { y: "nearest", yMargin: CARET_MARGIN });

/** The language's coloring under the preview's own limits: its size, and no line over 5,000 characters. Null when it stays plain, as when a parser cannot load. */
async function loadColors(path: string, text: string) {
	const lines = text.split("\n");
	const picked = colorsLines(lines) ? pickLanguage(path, { lines: lines.length, length: text.length }) : null;
	return picked?.kind === "colored" ? picked.description.load().catch(() => null) : null;
}

export function openPhoneEditor(parent: HTMLElement, options: EditorOptions): PhoneEditor {
	const { path, onReport, onEdit, onSave } = options;
	const languageSlot = new Compartment();
	const historySlot = new Compartment();
	let saved = options.saved === null ? null : Text.of(options.saved.split("\n"));

	const report = (state: EditorState) => onReport({
		dirty: saved === null || !state.doc.eq(saved),
		canUndo: undoDepth(state) > 0,
		canRedo: redoDepth(state) > 0,
		lines: state.doc.lines,
		found: searchPanelOpen(state) ? countMatches(state) : null,
	});

	const doc = Text.of(options.text.split("\n"));
	const start = doc.line(Math.min(Math.max(options.line, 1), doc.lines)).from;
	const view = new EditorView({
		parent,
		scrollTo: EditorView.scrollIntoView(start, { y: "start" }),
		state: EditorState.create({
			doc,
			selection: { anchor: start },
			extensions: [
				lineNumbers(),
				highlightActiveLineGutter(),
				highlightSpecialChars(),
				highlightActiveLine(),
				drawSelection(),
				EditorView.lineWrapping,
				historySlot.of(history()),
				indentUnit.of(indentUnitOf(options.text)),
				EditorState.tabSize.of(4),
				languageSlot.of([]),
				codeHighlighting,
				bracketMatching(),
				closeBrackets(),
				// The screen draws the search bar; the panel only has to be open for the matches to be marked.
				search({ top: true, literal: true, createPanel: () => ({ dom: document.createElement("div"), top: true }) }),
				// A keyboard paired with the phone.
				keymap.of([{ key: "Mod-s", run: () => (onSave(), true) }, ...defaultKeymap, ...historyKeymap]),
				EditorView.contentAttributes.of({ "aria-label": `Text of ${path}`, spellcheck: "false", autocapitalize: "off", autocorrect: "off" }),
				EditorView.updateListener.of(update => {
					if (update.docChanged) onEdit();
					if (update.docChanged || update.selectionSet || update.transactions.length > 0) report(update.state);
				}),
			],
		}),
	});

	let gone = false;
	void loadColors(path, options.text).then(support => {
		if (!gone && support !== null) view.dispatch({ effects: languageSlot.reconfigure(support) });
	});

	// The keyboard opens, closes, or the phone turns: the line typed in stays in sight above it.
	const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
		if (view.hasFocus) view.dispatch({ effects: showCaret(view) });
	});
	resized?.observe(parent);
	report(view.state);

	return {
		text: () => view.state.doc.toString(),
		replace(text) {
			const change = changeBetween(view.state.doc.toString(), text);
			if (change === null) return;
			const { head } = view.state.selection.main;
			const line = view.state.doc.lineAt(head);
			const after = view.state.doc.replace(change.from, change.to, Text.of(change.insert.split("\n")));
			view.dispatch({ changes: change, selection: { anchor: caretAfterReload(after, line.number, head - line.from + 1) }, effects: historySlot.reconfigure([]), annotations: Transaction.addToHistory.of(false) });
			view.dispatch({ effects: historySlot.reconfigure(history()) });
		},
		settle(text) {
			saved = text === null ? null : Text.of(text.split("\n"));
			report(view.state);
		},
		undo: () => void undo(view),
		redo: () => void redo(view),
		insert(character) {
			view.dispatch(insertBracket(view.state, character) ?? view.state.update(view.state.replaceSelection(character), { userEvent: "input.type" }));
			view.dispatch({ effects: showCaret(view) });
		},
		indent() {
			if (!view.state.selection.main.empty) return void indentMore(view);
			view.dispatch(view.state.update(view.state.replaceSelection(view.state.facet(indentUnit)), { userEvent: "input.type" }));
			view.dispatch({ effects: showCaret(view) });
		},
		move: way => void MOVES[way](view),
		find(text) {
			if (text === null) return void closeSearchPanel(view);
			if (!searchPanelOpen(view.state)) openSearchPanel(view);
			view.dispatch({ effects: setSearchQuery.of(searchFor(text, false)) });
		},
		findNext: way => void (way === "next" ? findNext : findPrevious)(view),
		goToLine(line) {
			const { from } = view.state.doc.line(line);
			view.dispatch({ selection: { anchor: from }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
			view.focus();
		},
		focus: () => view.focus(),
		destroy() {
			gone = true;
			resized?.disconnect();
			view.destroy();
		},
	};
}
