import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, indentUnit } from "@codemirror/language";
import { closeSearchPanel, findNext, findPrevious, getSearchQuery, search, searchKeymap, searchPanelOpen, setSearchQuery } from "@codemirror/search";
import { Compartment, EditorState, type Extension, Text } from "@codemirror/state";
import { EditorView, type KeyBinding, type ViewUpdate, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from "@codemirror/view";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type EditorLanguage, codeHighlighting, describeLanguage, pickLanguage } from "../editor-language";
import { useStore } from "../store/react";
import { LineBlame } from "./LineBlame";
import type { AppStore } from "../store/store";
import type { FilePlace } from "../store/state";
import { describeCaret, describeLineCount, describeMatches, indentUnitOf, placeOffset } from "../text-editor-format";
import { countMatches, searchFor } from "../text-editor-search";
import { type FindFieldKey, findFieldKey, loadedSupport, reloadApplies, updateShows } from "./text-editor-parts";
import { type Committer, MOD, createCommitter, editorKeys, followDraft, giveChange, keptState, loadLanguage, reloadFromDisk } from "./text-editor-core";
import { type NavigationSetup, navigationClicks, navigationKeys } from "./text-editor-navigation";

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
	/** Takes a draft another editor of the file gave the store. */
	followNow: RefObject<() => void>;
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

function showFound(setFound: (found: Found) => void, state: EditorState) {
	if (!searchPanelOpen(state)) return;
	const query = getSearchQuery(state);
	setFound({ query: query.search, caseSensitive: query.caseSensitive, ...countMatches(state) });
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

/** Makes the editor in `parent`, and gives back what keeps its state and takes it away. */
function mountEditor(parent: HTMLElement, setup: EditorSetup): () => void {
	const memory = setup.store.fileEditMemory(setup.fileId, setup.path);
	const committer = createCommitter(setup, memory);
	const state = keptState(memory, editorExtensions(setup, committer), setup.draft, setup.historySlot);
	const editor = new EditorView({ state, parent });
	committer.settle(state.doc);
	setup.commitNow.current = () => committer.commit(editor);
	setup.followNow.current = () => followDraft(editor, setup, committer);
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
		setup.followNow.current = () => {};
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
function useReloadFromDisk(view: EditorView | null, baseText: Text, draft: string, historySlot: Compartment, followNow: RefObject<() => void>) {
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
	// Then the draft another editor of the file changed, such as its diff's.
	useLayoutEffect(() => followNow.current(), [draft]);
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
	const followNow = useRef<() => void>(() => {});
	// Whether the search bar should take the keyboard as it shows: not when it comes back open with the editor.
	const fieldTakesKeyboard = useRef(true);
	return { baseText, latest, commitNow, followNow, fieldTakesKeyboard };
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
	useReloadFromDisk(view, handles.baseText, draft, slots.historySlot, handles.followNow);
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
