import { ensureSyntaxTree } from "@codemirror/language";
import type { EditorState, Extension } from "@codemirror/state";
import { EditorView, type KeyBinding } from "@codemirror/view";
import { type NameAt, definitionInTree, inCommentOrString, isName, nameAt } from "../definition-lookup";
import type { JumpPlace } from "../jump-history";
import type { AppStore } from "../store/store";
import { placeOffset } from "../text-editor-format";

/**
 * Finding a name from the text editor (issue 754), by text and syntax, with
 * no language server: go to definition (F12, and Ctrl+click), find
 * references (Shift+F12), and go back (Alt+Left; Ctrl+- on macOS, where
 * Option+Left moves by word). The file's own syntax tree is read first
 * (../definition-lookup.ts); the rest of the worktree through the store,
 * one whole-word search at most.
 */

/** What the editor's navigation works with. */
export interface NavigationSetup {
	store: AppStore;
	worktreeId: string;
	path: string;
	/** The name CodeMirror's language data gives the file's language, or null for plain text. */
	language: string | null;
	/** Show a short message in the status line, or clear it. */
	say: (message: string | null) => void;
}

/** As much of the editor as the lookups use, so tests can drive them without a window. */
export type NavigationView = Pick<EditorView, "state" | "dispatch" | "focus">;

/** How long the syntax tree may take to be parsed to the end, so the lookup sees the whole file. */
const PARSE_MILLISECONDS = 200;

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform);

/** The caret's place, as go back keeps it. */
export function placeOf(state: EditorState, path: string, at = state.selection.main.head): JumpPlace {
	const line = state.doc.lineAt(at);
	return { path, line: line.number, column: at - line.from + 1 };
}

/**
 * The name at a place: by the syntax tree when the file has one, else the
 * word there, as in plain text or a grammar with no node per name. None in
 * a comment or a string.
 */
export function nameAtPlace(state: EditorState, at: number): NameAt | null {
	const parsed = ensureSyntaxTree(state, at, PARSE_MILLISECONDS);
	const tree = parsed === null || parsed.length === 0 ? null : parsed;
	const read = (from: number, to: number) => state.sliceDoc(from, to);
	const found = tree === null ? null : nameAt(tree, read, at);
	if (found !== null) return found;
	if (tree !== null && inCommentOrString(tree, at)) return null;
	const word = state.wordAt(at);
	if (word === null) return null;
	const name = read(word.from, word.to);
	return isName(name) ? { name, from: word.from, to: word.to, property: false } : null;
}

/** Put the caret at `at`, its line in the middle of the view. */
function moveTo(view: NavigationView, at: number) {
	view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: "center" }) });
	view.focus();
}

/**
 * Go to the definition of the name at `at`, the caret unless clicked: in
 * this file when its syntax tree defines it where `at` sees it, else
 * elsewhere in the worktree. The caret stays where it was until it jumps.
 */
export function goToDefinition(view: NavigationView, setup: NavigationSetup, at = view.state.selection.main.head): boolean {
	const { state } = view;
	const wanted = nameAtPlace(state, at);
	if (wanted === null) {
		setup.say("No name at the cursor");
		return true;
	}
	// Go back returns to the caret; the line looked up, maybe clicked elsewhere, is no definition of its own name.
	const from = placeOf(state, setup.path);
	const asked = placeOf(state, setup.path, at);
	const tree = setup.language === null ? null : ensureSyntaxTree(state, state.doc.length, PARSE_MILLISECONDS);
	// The grammar loads after the file shows; until then the file's own definitions cannot be read.
	if (setup.language !== null && tree === null) {
		setup.say(`The ${setup.language} syntax is still loading; press F12 again in a moment`);
		return true;
	}
	const here = tree === null ? null : definitionInTree(tree, (start, end) => state.sliceDoc(start, end), wanted, setup.language);
	if (here?.kind === "found") {
		setup.store.jumpedInFile(setup.worktreeId, from);
		moveTo(view, here.definition.from);
		return true;
	}
	setup.say(`Looking for the definition of ${wanted.name}...`);
	void setup.store.findDefinitionElsewhere(setup.worktreeId, { name: wanted.name, language: setup.language, from, asked }).then(answer => {
		setup.say(answer.kind === "said" ? answer.message : null);
	});
	return true;
}

/** Find the references of the name at the caret: search in files for it, whole words only. */
export function findReferences(view: NavigationView, setup: NavigationSetup): boolean {
	const wanted = nameAtPlace(view.state, view.state.selection.main.head);
	if (wanted === null) {
		setup.say("No name at the cursor");
		return true;
	}
	setup.store.toggleSearchFiles({ query: wanted.name, wholeWord: true, from: placeOf(view.state, setup.path) });
	return true;
}

/** Go back to where the caret was before the last jump; in another file, it opens there. */
export function goBack(view: NavigationView, setup: NavigationSetup): boolean {
	const step = setup.store.goBack(setup.worktreeId, setup.path);
	if (step.kind === "here") moveTo(view, placeOffset(view.state.doc, step.place));
	else if (step.kind === "none") setup.say("Nothing to go back to");
	return true;
}

/** The keys, ahead of CodeMirror's own, so Alt+Left goes back rather than moving by syntax. */
export function navigationKeys(setup: NavigationSetup): KeyBinding[] {
	return [
		{ key: "F12", run: view => goToDefinition(view, setup), preventDefault: true },
		{ key: "Shift-F12", run: view => findReferences(view, setup), preventDefault: true },
		{ key: "Alt-ArrowLeft", mac: "Ctrl--", run: view => goBack(view, setup), preventDefault: true },
	];
}

/** Whether a press is Ctrl+click (Cmd+click on macOS) with the main button and nothing else held. */
export function isDefinitionClick(event: { button: number; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }, mac: boolean): boolean {
	const held = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
	return event.button === 0 && held && !event.altKey && !event.shiftKey;
}

/** Ctrl+click on a name goes to its definition, as F12 does. */
export function navigationClicks(setup: NavigationSetup): Extension {
	return EditorView.domEventHandlers({
		mousedown: (event, view) => {
			if (!isDefinitionClick(event, isMac)) return false;
			const at = view.posAtCoords({ x: event.clientX, y: event.clientY });
			if (at === null) return false;
			event.preventDefault();
			view.focus();
			return goToDefinition(view, setup, at);
		},
	});
}
