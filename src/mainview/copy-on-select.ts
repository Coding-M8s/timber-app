import type { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import type { Preferences } from "../shared/preferences";

/**
 * Copy on select (issue 415): text selected with the mouse in the workspace
 * center is copied when the button is released, as Claude Code and Codex do.
 * Only a selection the press itself made counts, so a click on a button after
 * selecting never copies an old selection over something copied since, and a
 * selection made by search or by code copies nothing. Terminals copy through
 * `terminalCopies` in ./terminal-view.ts; everything else in the center
 * through `watchCopyOnSelect`. A file tab copies only while its own setting
 * is on too (issue 997, `copiesOnSelect`). See docs/architecture.md, "Copy,
 * paste, links".
 */

/** The text to put on the clipboard, or null to leave it alone: nothing, or only white space, is never copied. */
export function textToCopy(text: string | null | undefined): string | null {
	if (text == null || text.trim() === "") return null;
	return text;
}

/**
 * Whether xterm makes a selection even while the program in the terminal
 * takes the mouse, as its own `shouldForceSelection` decides: Shift on Linux
 * and Windows; on macOS only Option, and only with
 * `macOptionClickForcesSelection`, which the app leaves off.
 */
export function forcesSelection(press: { shiftKey: boolean; altKey: boolean }, mac: boolean, macOptionClickForcesSelection = false): boolean {
	return mac ? press.altKey && macOptionClickForcesSelection : press.shiftKey;
}

/**
 * Whether a press in a terminal may copy the selection it makes: only while
 * no program takes the mouse (`mouseTrackingMode` "none"), or when the
 * selection is forced, as with Shift+drag. A program that takes the mouse,
 * such as Claude Code, Codex, or OpenCode in full screen, copies by itself,
 * and the app never writes over what it copied.
 */
export function terminalCopies(mouseTrackingMode: string, forced: boolean): boolean {
	return mouseTrackingMode === "none" || forced;
}

/** Where a terminal's selection runs, in buffer cells, as xterm's `getSelectionPosition` gives it. */
interface CellRange {
	start: { x: number; y: number };
	end: { x: number; y: number };
}

/** A press in a terminal: the selection before it, and whether xterm cleared that selection as the press started. */
export interface TerminalPress {
	before: CellRange | null;
	cleared: boolean;
}

/**
 * Whether the selection at release is one the press made: xterm cleared the
 * old one as the press started (a plain press, a double or a triple click),
 * or the press moved it (Shift extends it). A press xterm never handled,
 * such as one beside its rows, leaves the old one where it was.
 */
export function pressMadeSelection(press: TerminalPress, after: CellRange | null): boolean {
	if (after === null) return false;
	if (press.cleared || press.before === null) return true;
	const { start, end } = press.before;
	return start.x !== after.start.x || start.y !== after.start.y || end.x !== after.end.x || end.y !== after.end.y;
}

/** The text of an editor's selection, every range of it, joined by the editor's line break. Read from the state, so lines scrolled out of view count. */
export function editorSelectionText(state: EditorState): string {
	return state.selection.ranges.filter(range => !range.empty).map(range => state.sliceDoc(range.from, range.to)).join(state.lineBreak);
}

/** Where a page selection starts and ends, to tell whether a press moved it. */
export interface SelectionSpot {
	anchorNode: unknown;
	anchorOffset: number;
	focusNode: unknown;
	focusOffset: number;
}

export function sameSpot(one: SelectionSpot | null, other: SelectionSpot | null): boolean {
	if (one === null || other === null) return one === other;
	return one.anchorNode === other.anchorNode && one.anchorOffset === other.anchorOffset && one.focusNode === other.focusNode && one.focusOffset === other.focusOffset;
}

/** The id of the workspace center's tab panel, which Workspace.tsx gives it. */
export const CENTER_ID = "workspace-panel";

/**
 * Whether a press on this element can copy what it selects: inside the
 * workspace center, and not in a terminal (which copies by itself, see
 * ./terminal-view.ts), a field, a dialog, a menu, or the editor's search bar.
 */
export function copiesFromPress(target: Pick<Element, "closest">): boolean {
	if (target.closest(`#${CENTER_ID}`) === null) return false;
	if (target.closest(".xterm, input, textarea, select, dialog, [role=\"menu\"], .cm-panels") !== null) return false;
	// In the editor, only its text: not its gutter of line numbers.
	return target.closest(".cm-editor") === null || target.closest(".cm-content") !== null;
}

/** A file tab in the center: Edit, a Markdown file's Rendered and Source, and the bar above them (FileViewer.tsx). */
const FILE_TAB = ".file-viewer";

/** The text of a diff that is edited in it, which is the file's, as in its tab; not what the diff draws around it. */
const DIFF_TEXT = ".diff-text-editor .cm-content";

/** Whether a press on this element is in a file tab, or in a file's text in its diff, which follows its own setting too (issue 997). */
export function inFileTab(target: Pick<Element, "closest">): boolean {
	return target.closest(FILE_TAB) !== null || target.closest("[contenteditable]")?.matches(DIFF_TEXT) === true;
}

/** The settings copy on select follows. */
type CopySettings = Pick<Preferences, "copyOnSelect" | "copyOnSelectInFiles">;

/**
 * Whether a press may copy what it selects: never with copy on select off,
 * and in a file tab only while copying in file tabs is on too (issue 997).
 */
export function copiesOnSelect(settings: CopySettings, inFile: boolean): boolean {
	return settings.copyOnSelect && (!inFile || settings.copyOnSelectInFiles);
}

interface CopyOnSelectOptions {
	/** The settings as they are now, read at each press, so a change takes effect at once. */
	settings(): CopySettings;
	copy(text: string): void;
}

/** What a press found before it changed anything: an editor and its selection, or the page's selection. */
type Before = { editor: EditorView; selection: EditorSelection } | { editor: null; spot: SelectionSpot | null };

/** The page's selection, as much of it as copy on select reads. */
export interface PageSelection extends SelectionSpot {
	rangeCount: number;
	toString(): string;
}

export function spotOf(selection: PageSelection | null): SelectionSpot | null {
	if (selection === null || selection.rangeCount === 0) return null;
	return { anchorNode: selection.anchorNode, anchorOffset: selection.anchorOffset, focusNode: selection.focusNode, focusOffset: selection.focusOffset };
}

/** The text an editor's press selected, or null when its selection is as it was at the press. */
export function editorCopy(before: EditorSelection, state: EditorState): string | null {
	return state.selection.eq(before) ? null : textToCopy(editorSelectionText(state));
}

/** The workspace center, as much of it as copy on select asks. */
type Center = Pick<Node, "contains">;

/**
 * The text a press selected on the page, or null: when the selection is
 * where it was at the press, or runs out of the center, as a drag that ends
 * in the sidebar does.
 */
export function pageCopy(before: SelectionSpot | null, selection: PageSelection | null, center: Center | null): string | null {
	if (selection === null || center === null || sameSpot(before, spotOf(selection))) return null;
	const inside = center.contains(selection.anchorNode as Node | null) && center.contains(selection.focusNode as Node | null);
	return inside ? textToCopy(selection.toString()) : null;
}

/** The text a press selected, or null when it selected nothing new. */
function selectedSince(before: Before, center: Element | null): string | null {
	if (before.editor !== null) return editorCopy(before.selection, before.editor.state);
	return pageCopy(before.spot, window.getSelection(), center);
}

/** The element the left button was pressed on, or null for another button or a press on no element. */
function pressedElement(event: MouseEvent): Element | null {
	return event.button === 0 && event.target instanceof Element ? event.target : null;
}

/** What a press on `target` finds before the editor or the page changes the selection. */
function beforePress(target: Element): Before {
	const editor = target.closest(".cm-editor") === null || target.closest("[contenteditable]")?.getAttribute("contenteditable") === "false" ? null : EditorView.findFromDOM(target as HTMLElement);
	return editor ? { editor, selection: editor.state.selection } : { editor: null, spot: spotOf(window.getSelection()) };
}

/**
 * Copy what a mouse press selects in the workspace center, outside its
 * terminals, once the button is released: a diff tab, the Pull request tab,
 * the Review tab, and, while its own setting is on too, a file tab (Edit,
 * Rendered, and Source). Listens on
 * the whole window, from before any part of the page handles the press to
 * after every part handled the release, so the editor and the page have set
 * their selection by then. Answers a function that stops listening.
 */
export function watchCopyOnSelect(options: CopyOnSelectOptions): () => void {
	let before: Before | null = null;
	const onDown = (event: MouseEvent) => {
		const target = pressedElement(event);
		before = target !== null && copiesFromPress(target) && copiesOnSelect(options.settings(), inFileTab(target)) ? beforePress(target) : null;
	};
	const onUp = (event: MouseEvent) => {
		// Another button let go during the press leaves it as it is.
		if (event.button !== 0 || before === null) return;
		const pressed = before;
		before = null;
		const text = selectedSince(pressed, document.getElementById(CENTER_ID));
		if (text !== null) options.copy(text);
	};
	// Capture on the window hears the press first; bubbling on the window hears the release last, after the editor's own listener on the document.
	window.addEventListener("mousedown", onDown, { capture: true });
	window.addEventListener("mouseup", onUp);
	return () => {
		window.removeEventListener("mousedown", onDown, { capture: true });
		window.removeEventListener("mouseup", onUp);
	};
}
