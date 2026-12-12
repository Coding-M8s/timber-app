import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { blockComment, copyLineDown, copyLineUp, defaultKeymap, deleteLine, history, historyKeymap, indentWithTab, lineComment, moveLineDown, moveLineUp, toggleBlockComment } from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
import { SearchQuery, closeSearchPanel, findNext, findPrevious, getSearchQuery, gotoLine, search, searchKeymap, searchPanelOpen, selectNextOccurrence, selectSelectionMatches, setSearchQuery } from "@codemirror/search";
import { Annotation, Compartment, EditorState, type Extension, StateEffect, Text, Transaction, type TransactionSpec } from "@codemirror/state";
import { EditorView, type KeyBinding, type ViewUpdate, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from "@codemirror/view";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type EditorLanguage, codeHighlighting, describeLanguage, pickLanguage } from "../editor-language";
import { hasUnsavedEdits } from "../file-view-format";
import { useStore } from "../store/react";
import { LineBlame } from "./LineBlame";
import type { AppStore } from "../store/store";
import type { FilePlace } from "../store/state";
import { type FileEditMemory, MAX_MATCHES, caretAfterReload, changeBetween, describeCaret, describeLineCount, describeMatches, indentUnitOf, placeOffset } from "../text-editor-format";
import { type FindFieldKey, findFieldKey, loadedSupport, reloadApplies, updateShows } from "./text-editor-parts";
import { type NavigationSetup, navigationClicks, navigationKeys } from "./text-editor-navigation";

/** After this long without typing, the text goes to the store. */
const COMMIT_MILLISECONDS = 150;

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);
const MOD = isMac ? "Cmd" : "Ctrl";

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

/** The search: the text as typed (no patterns), matching case only when asked. */
const searchFor = (text: string, caseSensitive: boolean) => new SearchQuery({ search: text, caseSensitive, literal: true });

/** How many matches the query has, up to `MAX_MATCHES`, and which one is selected (-1 for none). */
export function countMatches(state: EditorState): { count: number; current: number } {
	const query = getSearchQuery(state);
	if (!query.valid) return { count: 0, current: -1 };
	const { from, to } = state.selection.main;
	let count = 0;
	let current = -1;
	const cursor = query.getCursor(state);
	for (let next = cursor.next(); !next.done && count < MAX_MATCHES; next = cursor.next()) {
		if (next.value.from === from && next.value.to === to) current = count;
		count++;
	}
	return { count, current };
}

/** Marks the change that shows the file as it is on disk now, which gives the store nothing. */
const fromDisk = Annotation.define<boolean>();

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

const caretOf = (state: EditorState) => {
	const head = state.selection.main.head;
	const line = state.doc.lineAt(head);
	return { line: line.number, column: head - line.from + 1, lines: state.doc.lines };
};


/** What the search bar shows: the query, whether it matches case, and its matches. */
interface Found { query: string; caseSensitive: boolean; count: number; current: number }

/** What the editor's handlers, made once, read when they run. */
interface Latest { baseText: Text; onSave: () => void; editable: boolean }

/** What the editor, made once as it appears, is made with and reports to. */
interface EditorSetup {
	store: AppStore;
	worktreeId: string;
	/** The file tab's id, which names the file in the store. */
	fileId: string;
	path: string;
	draft: string;
	editable: boolean;
	saving: boolean;
	language: EditorLanguage;
	latest: RefObject<Latest>;
	commitNow: RefObject<() => void>;
	fieldTakesKeyboard: RefObject<boolean>;
	readOnly: Compartment;
	languageSlot: Compartment;
	historySlot: Compartment;
	setView: (view: EditorView | null) => void;
	setPanel: (panel: HTMLElement | null) => void;
	setCaret: (caret: { line: number; column: number; lines: number }) => void;
	setFound: (found: Found) => void;
	setLanguageProblem: (problem: string | null) => void;
	/** A short message in the status line, as go to definition finding nothing; null clears it. */
	setNotice: (notice: string | null) => void;
}

/** What finding a name from the editor works with (./text-editor-navigation.ts). */
const navigationOf = ({ store, worktreeId, path, language, setNotice }: EditorSetup): NavigationSetup => ({
	store, worktreeId, path, language: language.kind === "colored" ? language.name : null, say: setNotice,
});

/** Gives the store the editor's text: at once, or after a short pause without typing. */
interface Committer {
	commit: (editor: EditorView) => void;
	/** Takes `doc` as given already, as the file on disk now, which the store holds. */
	settle: (doc: Text) => void;
	later: (editor: EditorView) => void;
}

function createCommitter({ store, fileId, latest }: EditorSetup, memory: FileEditMemory): Committer {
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
	};
}

function showFound(setFound: (found: Found) => void, state: EditorState) {
	if (!searchPanelOpen(state)) return;
	const query = getSearchQuery(state);
	setFound({ query: query.search, caseSensitive: query.caseSensitive, ...countMatches(state) });
}

/** A text change goes to the store: at once when the file turns unsaved or saved, else after a pause. */
function giveChange(update: ViewUpdate, { store, fileId, latest }: EditorSetup, committer: Committer) {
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

function onEditorUpdate(update: ViewUpdate, setup: EditorSetup, committer: Committer) {
	const { state } = update;
	const shows = updateShows(update);
	if (shows.caret) {
		setup.setCaret(caretOf(state));
		setup.setNotice(null);
	}
	if (update.docChanged) giveChange(update, setup, committer);
	if (shows.found) showFound(setup.setFound, state);
}

/** The search, with its bar drawn by React in the panel CodeMirror makes for it. */
function findPanel(setPanel: (panel: HTMLElement | null) => void): Extension {
	return search({
		top: true,
		literal: true,
		createPanel: () => {
			const dom = document.createElement("div");
			dom.className = "text-editor-find";
			return { dom, top: true, mount: () => setPanel(dom), destroy: () => setPanel(null) };
		},
	});
}

function editorKeymap(setup: EditorSetup, committer: Committer): readonly KeyBinding[] {
	const { editable, latest } = setup;
	return [
		...navigationKeys(navigationOf(setup)),
		...(editable ? closeBracketsKeymap : []),
		{
			key: "Mod-s",
			run: editor => {
				if (!latest.current.editable) return false;
				committer.commit(editor);
				latest.current.onSave();
				return true;
			},
		},
		indentWithTab,
		...editorKeys(defaultKeymap),
		...editorKeys(historyKeymap),
		...editorKeys(searchKeymap),
	];
}

function editorExtensions(setup: EditorSetup, committer: Committer): Extension[] {
	const { path, draft, editable, saving, language, readOnly, languageSlot, historySlot } = setup;
	return [
		lineNumbers(),
		highlightActiveLineGutter(),
		highlightSpecialChars(),
		highlightActiveLine(),
		drawSelection(),
		historySlot.of(history()),
		indentUnit.of(indentUnitOf(draft)),
		EditorState.tabSize.of(4),
		readOnly.of(EditorState.readOnly.of(!editable || saving)),
		// A parser loaded before, as for the last showing, colors at once; else it comes when loaded.
		languageSlot.of(loadedSupport(language)),
		codeHighlighting,
		bracketMatching(),
		closeBrackets(),
		findPanel(setup.setPanel),
		keymap.of(editorKeymap(setup, committer)),
		navigationClicks(navigationOf(setup)),
		EditorView.contentAttributes.of({ "aria-label": `Text of ${path}`, spellcheck: "false", autocapitalize: "off", autocorrect: "off" }),
		EditorView.domEventHandlers({ blur: (_, editor) => committer.commit(editor) }),
		EditorView.updateListener.of(update => onEditorUpdate(update, setup, committer)),
	];
}

/**
 * The state kept from the last showing, undo history, caret, and search and all, with this editor's handlers in place of
 * the last one's. It holds the draft, which was given to the store as the last editor went, unless the file was read
 * again from disk meanwhile with nothing unsaved: then the new text goes into it in place, as while it shows.
 */
function keptState(memory: FileEditMemory, extensions: Extension[], draft: string, historySlot: Compartment): EditorState {
	if (memory.state === null) return EditorState.create({ doc: draft, extensions });
	let state = memory.state.update({ effects: StateEffect.reconfigure.of(extensions) }).state;
	for (const spec of reloadFromDisk(state, draft, historySlot) ?? []) state = state.update(spec).state;
	return state;
}

/** Loads the language's coloring when it is not loaded yet; the function given back stops waiting for it. */
function loadLanguage(editor: EditorView, { language, languageSlot, setLanguageProblem }: EditorSetup): () => void {
	let gone = false;
	if (language.kind === "colored" && !language.description.support) {
		language.description.load().then(
			support => { if (!gone) editor.dispatch({ effects: languageSlot.reconfigure(support) }); },
			() => { if (!gone) setLanguageProblem(`Plain text: the ${language.name} coloring could not be loaded`); },
		);
	}
	return () => { gone = true; };
}

/** Makes the editor in `parent`, and gives back what keeps its state and takes it away. */
function mountEditor(parent: HTMLElement, setup: EditorSetup): () => void {
	const memory = setup.store.fileEditMemory(setup.fileId, setup.path);
	const committer = createCommitter(setup, memory);
	const state = keptState(memory, editorExtensions(setup, committer), setup.draft, setup.historySlot);
	const editor = new EditorView({ state, parent });
	committer.settle(state.doc);
	setup.commitNow.current = () => committer.commit(editor);
	// A search bar that comes back open with the editor leaves the keyboard in the text.
	setup.fieldTakesKeyboard.current = !searchPanelOpen(state);
	editor.scrollDOM.scrollTop = memory.scrollTop;
	editor.scrollDOM.scrollLeft = memory.scrollLeft;
	editor.focus();
	setup.setView(editor);
	setup.setCaret(caretOf(state));
	showFound(setup.setFound, state);
	const stopLoading = loadLanguage(editor, setup);

	return () => {
		stopLoading();
		committer.commit(editor);
		setup.commitNow.current = () => {};
		memory.state = editor.state;
		memory.scrollTop = editor.scrollDOM.scrollTop;
		memory.scrollLeft = editor.scrollDOM.scrollLeft;
		editor.destroy();
		setup.setView(null);
	};
}

/**
 * The file read again from disk with new text while the editor held nothing unsaved: the new text shows in place,
 * with the caret line, scroll, and search kept. In a layout effect, so no keystroke lands between the store's new text
 * and the editor's. A save changes the file to the editor's own text, which is left as it is. Before the place a link
 * asks for, so a link that lands with new text goes to its line in the new text.
 */
function useReloadFromDisk(view: EditorView | null, baseText: Text, draft: string, historySlot: Compartment) {
	// The file as read that the editor's text was last measured against, to tell when it was read again with new text.
	const shownBase = useRef(baseText);
	useLayoutEffect(() => {
		const before = shownBase.current;
		shownBase.current = baseText;
		if (!reloadApplies(view, before, baseText)) return;
		const specs = reloadFromDisk(view.state, draft, historySlot);
		if (specs === null) return;
		const { scrollTop, scrollLeft } = view.scrollDOM;
		for (const spec of specs) view.dispatch(spec);
		view.scrollDOM.scrollTop = scrollTop;
		view.scrollDOM.scrollLeft = scrollLeft;
	}, [baseText, view]);
}

/** The place a link asks for, the read-only switch, and the search field taking the keyboard, as they change. */
function useEditorFollows({ store, fileId, view, goTo, readOnly, editable, saving, panel, field, fieldTakesKeyboard }: {
	store: AppStore;
	fileId: string;
	view: EditorView | null;
	goTo: FilePlace | null;
	readOnly: Compartment;
	editable: boolean;
	saving: boolean;
	panel: HTMLElement | null;
	field: RefObject<HTMLInputElement | null>;
	fieldTakesKeyboard: RefObject<boolean>;
}) {
	// Before paint, so the scroll kept from the last showing never flashes first.
	useLayoutEffect(() => {
		if (!view || goTo === null) return;
		const at = placeOffset(view.state.doc, goTo);
		view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
		view.focus();
		store.wentTo(fileId, goTo);
	}, [goTo, store, view, fileId]);

	useEffect(() => {
		view?.dispatch({ effects: readOnly.reconfigure(EditorState.readOnly.of(!editable || saving)) });
	}, [editable, readOnly, saving, view]);

	// The search field takes the keyboard when the search opens, but not when it comes back open with the editor.
	useEffect(() => {
		if (panel === null) return;
		if (fieldTakesKeyboard.current) {
			field.current?.focus();
			field.current?.select();
		}
		fieldTakesKeyboard.current = true;
	}, [panel]);
}

/** What the search bar works with. */
interface FindParts {
	path: string;
	editable: boolean;
	found: Found;
	field: RefObject<HTMLInputElement | null>;
	commitNow: RefObject<() => void>;
	onSave: () => void;
	view: EditorView | null;
}

function searchText(view: EditorView | null, text: string, caseSensitive: boolean) {
	view?.dispatch({ effects: setSearchQuery.of(searchFor(text, caseSensitive)) });
}

function goToMatch(view: EditorView | null, backwards: boolean) {
	if (!view) return;
	if (backwards) findPrevious(view);
	else findNext(view);
}

function closeFind(view: EditorView | null) {
	if (!view) return;
	closeSearchPanel(view);
	view.focus();
}

const FIND_KEYS: Record<FindFieldKey, (parts: FindParts, event: KeyboardEvent<HTMLInputElement>) => void> = {
	go: (parts, event) => goToMatch(parts.view, event.shiftKey),
	close: parts => closeFind(parts.view),
	select: parts => parts.field.current?.select(),
	// Save works from the search field too.
	save: parts => {
		parts.commitNow.current();
		parts.onSave();
	},
};

function onFindKey(event: KeyboardEvent<HTMLInputElement>, parts: FindParts) {
	const action = findFieldKey(event, parts.editable);
	if (action === null) return;
	event.preventDefault();
	FIND_KEYS[action](parts, event);
}

function findBar(parts: FindParts) {
	const { path, found, field, view } = parts;
	return (
		<div className="text-editor-find-bar" role="search" aria-label={`Search ${path}`}>
			<input
				ref={field}
				// CodeMirror gives this field the keyboard when Ctrl+F is pressed with the bar open.
				main-field="true"
				type="search"
				className="text-editor-find-field"
				aria-label="Find"
				placeholder="Find"
				value={found.query}
				spellCheck={false}
				onKeyDown={event => onFindKey(event, parts)}
				onChange={event => searchText(view, event.target.value, found.caseSensitive)}
			/>
			<span className="text-editor-find-count" role="status">{describeMatches(found.query, found.count, found.current)}</span>
			<button type="button" className="button quiet" disabled={found.count === 0} title="Previous match (Shift+Enter)" onClick={() => goToMatch(view, true)}>Previous</button>
			<button type="button" className="button quiet" disabled={found.count === 0} title="Next match (Enter)" onClick={() => goToMatch(view, false)}>Next</button>
			<label className="text-editor-find-case">
				<input type="checkbox" checked={found.caseSensitive} onChange={event => searchText(view, found.query, event.target.checked)} />
				Match case
			</label>
			<button type="button" className="button quiet" title="Close (Escape)" onClick={() => closeFind(view)}>Close</button>
		</div>
	);
}

/** The search bar in the panel CodeMirror made for it, while that is open. */
const findPanelBar = (panel: HTMLElement | null, parts: FindParts) => panel !== null && createPortal(findBar(parts), panel);

function statusLine({ caret, language, languageProblem, blame, editable, notice }: {
	caret: { line: number; column: number; lines: number };
	language: EditorLanguage;
	languageProblem: string | null;
	/** Who last changed the caret's line, or null when that is not shown. */
	blame: ReactNode;
	editable: boolean;
	notice: string | null;
}) {
	return (
		<div className="text-editor-status">
			<span>{describeCaret(caret.line, caret.column)}</span>
			<span>{describeLineCount(caret.lines)}</span>
			<span className="text-editor-language">{languageProblem ?? describeLanguage(language)}</span>
			{blame}
			<span className="text-editor-hint" aria-live="polite">
				{notice ?? (editable
					? `${MOD}+S to save, ${MOD}+F to find, ${MOD}+Z to undo, ${MOD}+/ to comment, F12 to go to a definition, Escape then Tab to leave the text`
					: `Read-only. ${MOD}+F to find, F12 to go to a definition, Escape then Tab to leave the text`)}
			</span>
		</div>
	);
}

interface TextEditorProps {
	/** The file tab: its id, which names the file in the store, and its worktree's, for go to definition and go back. */
	tab: { id: string; worktree: string };
	path: string;
	/** The text to show: the store's draft, or the file as read while there is none. Taken when the editor appears, and again when the file is read again with nothing unsaved. */
	draft: string;
	/** The file as last read or saved, with plain new lines: the draft differs from it while unsaved. */
	base: string;
	/** False to show the text read-only. */
	editable: boolean;
	saving: boolean;
	font: { fontFamily: string; fontSize: number };
	/** Where to put the caret, once; null when nowhere. */
	goTo: FilePlace | null;
	/** Show who last changed the caret's line, with the commit the worktree is at; null to show nothing, as for a file outside it. */
	blame: { head: string | null } | null;
	onSave: () => void;
}

/** What shows beside the text: the editor once made, the search bar's panel, the caret, and the matches. */
function useEditorShown(draft: string) {
	const [view, setView] = useState<EditorView | null>(null);
	const [panel, setPanel] = useState<HTMLElement | null>(null);
	const [caret, setCaret] = useState(() => ({ line: 1, column: 1, lines: draft.split("\n").length }));
	const [found, setFound] = useState<Found>({ query: "", caseSensitive: false, count: 0, current: -1 });
	const [notice, setNotice] = useState<string | null>(null);
	return { view, setView, panel, setPanel, caret, setCaret, found, setFound, notice, setNotice };
}

/** Who last changed the caret's line, once the editor is there, unless `blame` is null. */
function blameItem(blame: TextEditorProps["blame"], fileId: string, { view, caret, setNotice }: ReturnType<typeof useEditorShown>): ReactNode {
	if (blame === null || view === null) return null;
	return <LineBlame fileId={fileId} doc={view.state.doc} line={caret.line} head={blame.head} say={setNotice} />;
}

/** What the editor's handlers, made once, reach for when they run. */
function useEditorHandles(base: string, onSave: () => void, editable: boolean) {
	const baseText = useMemo(() => Text.of(base.split("\n")), [base]);
	// What the editor's handlers, made once, read when they run.
	const latest = useRef<Latest>({ baseText, onSave, editable });
	latest.current = { baseText, onSave, editable };
	// Gives the store the editor's text now; set while the editor is there, for the search field's Ctrl+S.
	const commitNow = useRef<() => void>(() => {});
	// Whether the search bar should take the keyboard as it shows: not when it comes back open with the editor.
	const fieldTakesKeyboard = useRef(true);
	return { baseText, latest, commitNow, fieldTakesKeyboard };
}

/** The editor's switchable parts, and its language. */
function useEditorSlots(path: string, draft: string) {
	const [readOnly] = useState(() => new Compartment());
	const [languageSlot] = useState(() => new Compartment());
	const [historySlot] = useState(() => new Compartment());
	// The language is picked once, from the name and the text the editor starts with.
	const [language] = useState(() => pickLanguage(path, { lines: draft.split("\n").length, length: draft.length }));
	const [languageProblem, setLanguageProblem] = useState<string | null>(null);
	return { readOnly, languageSlot, historySlot, language, languageProblem, setLanguageProblem };
}

/**
 * A file tab's editor, on CodeMirror: one file's text with line numbers,
 * undo and redo, search, Save, coloring by language (`editor-language.ts`),
 * matching and closing brackets, and Ctrl+/ to toggle a line comment. F12
 * and Ctrl+click go to a name's definition, Shift+F12 finds its references,
 * and Alt+Left goes back, by text and syntax (./text-editor-navigation.ts).
 * No completion, language servers, linting, or replace. CodeMirror draws and
 * colors only the lines in view, so a long file types as quickly as a short
 * one.
 *
 * Not `editable`, it shows the text read-only, as Markdown's Source and a
 * file whose line endings could not be saved, and gives nothing to the store.
 *
 * The text goes to the store's draft at once when the file turns unsaved or
 * saved, else after a short pause, and always on leaving the editor, on
 * Save, and when the editor goes. So a keystroke renders nothing but this
 * editor's status line. The editor's whole state, undo history included,
 * is kept between showings in the store's `fileEditMemory`.
 *
 * A place to go to (`goTo`), as a terminal link such as `src/a.ts:45:4`
 * asks, puts the caret there, its line in the middle of the view and the
 * keyboard in the text, then tells the store it is done. It is a line of
 * the text shown, the draft while there is one.
 */
export function TextEditor({ tab, path, draft, base, editable, saving, font, goTo, blame, onSave }: TextEditorProps) {
	const store = useStore();
	const host = useRef<HTMLDivElement>(null);
	const field = useRef<HTMLInputElement>(null);
	const shown = useEditorShown(draft);
	const handles = useEditorHandles(base, onSave, editable);
	const slots = useEditorSlots(path, draft);
	const { view, panel, found } = shown;
	const { commitNow, fieldTakesKeyboard } = handles;

	useLayoutEffect(() => {
		const parent = host.current;
		if (!parent) return;
		return mountEditor(parent, { store, worktreeId: tab.worktree, fileId: tab.id, path, draft, editable, saving, ...shown, ...handles, ...slots });
		// Made once as the editor appears: later drafts come from this editor itself.
	}, []);
	useReloadFromDisk(view, handles.baseText, draft, slots.historySlot);
	useEditorFollows({ store, fileId: tab.id, view, goTo, readOnly: slots.readOnly, editable, saving, panel, field, fieldTakesKeyboard });

	return (
		<div className="text-editor">
			<div ref={host} className="text-editor-host" style={font} />
			{findPanelBar(panel, { path, editable, found, field, commitNow, onSave, view })}
			{statusLine({
				caret: shown.caret, language: slots.language, languageProblem: slots.languageProblem, editable, notice: shown.notice,
				blame: blameItem(blame, tab.id, shown),
			})}
		</div>
	);
}
