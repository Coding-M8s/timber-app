import { blockComment, copyLineDown, copyLineUp, deleteLine, history, lineComment, moveLineDown, moveLineUp, toggleBlockComment } from "@codemirror/commands";
import { gotoLine, selectNextOccurrence, selectSelectionMatches } from "@codemirror/search";
import { Annotation, type Compartment, EditorState, type Extension, StateEffect, Text, Transaction, type TransactionSpec } from "@codemirror/state";
import type { EditorView, KeyBinding, ViewUpdate } from "@codemirror/view";
import type { RefObject } from "react";
import type { EditorLanguage } from "../editor-language";
import { hasUnsavedEdits } from "../file-view-format";
import type { AppStore } from "../store/store";
import { type FileEditMemory, caretAfterReload, changeBetween } from "../text-editor-format";

/*
 * What the file tab's editor (./TextEditor.tsx) and a diff's
 * (./DiffEditor.tsx) share: the keys left out, giving the store the text as
 * it is typed, taking the file read again from disk, and the state kept
 * between showings, undo history and all.
 */

/** After this long without typing, the text goes to the store. */
const COMMIT_MILLISECONDS = 150;

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
export const MOD = isMac ? "Cmd" : "Ctrl";

/** A key as a set of its parts, so "Shift-Mod-k" and "Mod-Shift-k" are the same key. */
const keyParts = (key: string) => key.split("-").map(part => part.toLowerCase()).sort().join("-");
/**
 * Keys the window keeps for itself (the palette, chops, the next session, the changes), taken out of the editor's own.
 * Ctrl+Shift+G is find previous in CodeMirror; Shift+Enter and Shift+F3 still do that here. These are the
 * defaults. A key set in Settings, Shortcuts needs no entry here: the window hears it first and prevents it, and
 * CodeMirror leaves a prevented key alone. The editor's main keys (save, find, undo, redo, comment, select all,
 * cut, paste) are kept from shortcuts (`RESERVED_CHORDS` in ../../shared/shortcuts.ts).
 */
const WINDOW_KEYS = new Set(["Mod-Shift-p", "Mod-Shift-k", "Mod-Shift-j", "Mod-Shift-g"].map(keyParts));
/**
 * What CodeMirror's keys would do beyond typing, undo, search, indenting, and toggling a line comment, which this editor
 * leaves out: go to a line, select the next match or every one, block comments, delete, move, or copy a line.
 */
const LEFT_OUT: ReadonlySet<unknown> = new Set([gotoLine, selectNextOccurrence, selectSelectionMatches, toggleBlockComment, lineComment, blockComment, deleteLine, moveLineUp, moveLineDown, copyLineUp, copyLineDown]);
const isWindowKey = (key: string | undefined) => key !== undefined && WINDOW_KEYS.has(keyParts(key));
/** A binding's Shift variant, such as find previous on Shift with Mod-g, is left out when Shift makes it a window key. */
const withoutWindowShift = (binding: KeyBinding): KeyBinding => {
	if (!binding.shift || !(isWindowKey(binding.key && `Shift-${binding.key}`) || isWindowKey(binding.mac && `Shift-${binding.mac}`))) return binding;
	const { shift: _shift, ...rest } = binding;
	return rest;
};
export const editorKeys = (bindings: readonly KeyBinding[]) => bindings
	.filter(binding => !LEFT_OUT.has(binding.run) && !isWindowKey(binding.key) && !isWindowKey(binding.mac))
	.map(withoutWindowShift);

/** Marks a change that shows text the store holds already, such as the file as it is on disk now, which gives the store nothing. */
export const fromDisk = Annotation.define<boolean>();

/**
 * What shows `text`, the file as read again from disk, in place of the
 * editor's text: only the part that differs, with the caret on the same
 * line and column, kept inside the new text. Undo starts again from it:
 * the history in `historySlot` is dropped and made anew, since steps
 * recorded against the old text would put stray text into the new one.
 * Null when the editor shows that text already.
 */
export function reloadFromDisk(state: EditorState, text: string, historySlot: Compartment): TransactionSpec[] | null {
	const change = changeBetween(state.doc.toString(), text);
	if (change === null) return null;
	const head = state.selection.main.head;
	const line = state.doc.lineAt(head);
	const after = state.doc.replace(change.from, change.to, Text.of(change.insert.split("\n")));
	const anchor = caretAfterReload(after, line.number, head - line.from + 1);
	return [
		{ changes: change, selection: { anchor }, effects: historySlot.reconfigure([]), annotations: [fromDisk.of(true), Transaction.addToHistory.of(false)] },
		{ effects: historySlot.reconfigure(history()), annotations: fromDisk.of(true) },
	];
}

/** How an editor's text goes to the store. */
export interface DraftLink {
	store: AppStore;
	/** The open file's id, which names it in the store. */
	fileId: string;
	/** Read when the editor's handlers, made once, run. */
	latest: RefObject<{ baseText: Text; editable: boolean }>;
}

/** An editor's coloring. */
interface LanguageLink {
	language: EditorLanguage;
	languageSlot: Compartment;
	setLanguageProblem: (problem: string | null) => void;
}

/** Gives the store the editor's text: at once, or after a short pause without typing. */
export interface Committer {
	commit: (editor: EditorView) => void;
	/** Takes `doc` as given already, as the file on disk now, which the store holds. */
	settle: (doc: Text) => void;
	later: (editor: EditorView) => void;
	/** Whether the store has the text `doc` from here already. */
	given: (doc: Text) => boolean;
}

export function createCommitter({ store, fileId, latest }: DraftLink, memory: FileEditMemory): Committer {
	// The text last given to the store; the editor starts with the draft.
	let committed: Text | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	const stop = () => {
		if (timer !== null) clearTimeout(timer);
		timer = null;
	};
	const given = (doc: Text) => committed === null || doc.eq(committed);
	const commit = (editor: EditorView) => {
		stop();
		const { doc } = editor.state;
		// Read-only gives nothing; nor does an editor whose draft was dropped, as by Discard, while it goes.
		if (!latest.current.editable || memory.forgotten || given(doc)) return;
		committed = doc;
		store.changeDraft(fileId, doc.toString());
	};
	return {
		commit,
		settle: doc => {
			stop();
			committed = doc;
		},
		later: editor => {
			stop();
			timer = setTimeout(() => commit(editor), COMMIT_MILLISECONDS);
		},
		given,
	};
}

/** A text change goes to the store: at once when the file turns unsaved or saved, else after a pause. */
export function giveChange(update: ViewUpdate, { store, fileId, latest }: DraftLink, committer: Committer) {
	const { state } = update;
	if (update.transactions.some(transaction => transaction.annotation(fromDisk))) {
		// The file as it is on disk now, which the store holds already: nothing to give it.
		committer.settle(state.doc);
		return;
	}
	// The file turning unsaved, or saved again, goes to the store at once, so quitting asks about it. What the store
	// holds now is the measure, since a save changes the file without a change here.
	const unsaved = !state.doc.eq(latest.current.baseText);
	const shown = store.getState().files[fileId];
	if (!shown || unsaved !== hasUnsavedEdits(shown)) committer.commit(update.view);
	else committer.later(update.view);
}

/**
 * The draft as the store has it goes into an editor that gave it another
 * text last and has nothing typed since: another editor of the same file,
 * as its file tab beside its diff, changed it. Undo keeps its steps.
 */
export function followDraft(editor: EditorView, { store, fileId }: DraftLink, committer: Committer): void {
	const draft = store.getState().files[fileId]?.draft;
	if (draft == null || !committer.given(editor.state.doc)) return;
	const change = changeBetween(editor.state.doc.toString(), draft);
	if (change !== null) editor.dispatch({ changes: change, annotations: [fromDisk.of(true), Transaction.addToHistory.of(false)] });
}

/**
 * The state kept from the last showing, undo history, caret, and search and all, with this editor's handlers in place of
 * the last one's. It holds the draft, which was given to the store as the last editor went, unless the file was read
 * again from disk meanwhile with nothing unsaved: then the new text goes into it in place, as while it shows.
 */
export function keptState(memory: FileEditMemory, extensions: Extension[], draft: string, historySlot: Compartment): EditorState {
	if (memory.state === null) return EditorState.create({ doc: draft, extensions });
	let state = memory.state.update({ effects: StateEffect.reconfigure.of(extensions) }).state;
	for (const spec of reloadFromDisk(state, draft, historySlot) ?? []) state = state.update(spec).state;
	return state;
}

/** Loads the language's coloring when it is not loaded yet; the function given back stops waiting for it. */
export function loadLanguage(editor: EditorView, { language, languageSlot, setLanguageProblem }: LanguageLink): () => void {
	let gone = false;
	if (language.kind === "colored" && !language.description.support) {
		language.description.load().then(
			support => { if (!gone) editor.dispatch({ effects: languageSlot.reconfigure(support) }); },
			() => { if (!gone) setLanguageProblem(`Plain text: the ${language.name} coloring could not be loaded`); },
		);
	}
	return () => { gone = true; };
}
