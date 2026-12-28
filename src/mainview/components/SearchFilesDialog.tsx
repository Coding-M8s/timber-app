import { type RefObject, memo, useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { textOrder } from "../file-order";
import { textQueryProblem } from "../../shared/worktree-text-search";
import type { PointerAt } from "../palette";
import { isMac } from "../platform";
import {
	SEARCH_FILES_LABEL, SEARCH_FILES_PAUSE_MILLISECONDS, SEARCH_FILES_PLACEHOLDER, type SearchFilesAnswer, type SearchFilesModel, type SearchFilesRow,
	describeSearchFilesRow, searchFilesKeys, searchFilesModel, takesSearchFilesKey,
} from "../search-files-format";
import { searchFilesStartFrom } from "../search-files-start";
import { useStore } from "../store/react";
import type { SearchFilesStart } from "../store/state";
import type { AppStore } from "../store/store";
import type { JumpPlace } from "../jump-history";
import { useDialogDismiss } from "./dialog-dismiss";
import { type SearchBoxStep, searchBoxStep } from "./search-files-parts";
import { FooterKeys, onRowPointer, useModalSearch, useWorktreeBoxUpkeep, useWorktreeName } from "./search-box-parts";

/** The answer a box opened with lines found already starts with, as a name's definitions; null for none. */
function presetAnswer(start: SearchFilesStart): SearchFilesAnswer | null {
	if (start.preset === undefined) return null;
	return { query: start.query ?? "", wholeWord: start.wholeWord === true, result: { outcome: "found", matches: start.preset.matches, cut: null }, about: start.preset.about };
}

/**
 * The latest answer for the query as typed, whole words only or not. Each
 * change stops the search still running at once, and starts a new one after
 * a pause in typing. Only the newest search's answer is kept: an older one
 * that comes late is dropped, so it never replaces newer results. Closing
 * the box stops the search still running. Lines the box opened with are
 * shown, unsearched, until the query or whole words first change.
 */
function useSearch(store: AppStore, worktree: string, query: string, wholeWord: boolean, start: SearchFilesStart): { answer: SearchFilesAnswer | null; searching: boolean } {
	const [answer, setAnswer] = useState<SearchFilesAnswer | null>(() => presetAnswer(start));
	const [searching, setSearching] = useState(false);
	const latest = useRef(0);
	const running = useRef(false);
	// The query and whole words the lines opened with are for, until either first changes.
	const preset = useRef(start.preset === undefined ? null : `${start.wholeWord === true}:${start.query ?? ""}`);
	useEffect(() => {
		const mine = ++latest.current;
		if (running.current) {
			store.stopWorktreeTextSearch();
			running.current = false;
		}
		if (preset.current === `${wholeWord}:${query}`) return;
		preset.current = null;
		if (textQueryProblem(query) !== null) {
			setAnswer(null);
			setSearching(false);
			return;
		}
		setSearching(true);
		const timer = setTimeout(() => {
			running.current = true;
			void store.searchWorktreeText(worktree, query, wholeWord).then(result => {
				if (mine !== latest.current) return;
				running.current = false;
				// Stopped by something other than this box: the rows stay as they were.
				if (result.outcome !== "stopped") setAnswer({ query, wholeWord, result });
				setSearching(false);
			});
		}, SEARCH_FILES_PAUSE_MILLISECONDS);
		return () => clearTimeout(timer);
	}, [store, worktree, query, wholeWord]);
	useEffect(() => () => {
		latest.current++;
		if (running.current) store.stopWorktreeTextSearch();
	}, [store]);
	return { answer, searching };
}

/** What the box's pieces read and change, from `useSearchFiles`. */
interface SearchFilesParts {
	store: AppStore;
	worktree: string;
	name: string | null;
	model: SearchFilesModel;
	query: string;
	wholeWord: boolean;
	setWholeWord: (wholeWord: boolean) => void;
	current: number;
	highlighted: SearchFilesRow | undefined;
	id: string;
	dialog: RefObject<HTMLDialogElement | null>;
	input: RefObject<HTMLInputElement | null>;
	pointer: RefObject<PointerAt | null>;
	setQuery: (query: string) => void;
	setActive: (index: number) => void;
	rowId: (index: number) => string;
	/** Close the box and open a row's file at its line; the same function while the list is the same, so rows that did not change are not drawn again. */
	pick: (row: SearchFilesRow) => void;
}

/** The box's elements, and the ids of its list's rows. */
function useBoxElements() {
	const dialog = useRef<HTMLDialogElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const pointer = useRef<PointerAt | null>(null);
	const id = useId();
	useModalSearch(dialog, input);
	return { dialog, input, pointer, id, rowId: (index: number) => `${id}-row-${index}` };
}

/** The highlighted row, back on the first when new rows come. Set while rendering, not in an effect: an effect runs after the rows show, and took back an arrow key pressed by then (issue 1130). */
function useActiveRow(answer: SearchFilesAnswer | null) {
	const [active, setActive] = useState(0);
	const [listed, setListed] = useState(answer);
	if (listed !== answer) {
		setListed(answer);
		setActive(0);
	}
	return [active, setActive] as const;
}

/** The box's state, and the focus and scrolling that follow it. It starts with `start`'s text, selected, so typing replaces it. */
function useSearchFiles(worktree: string, start: SearchFilesStart): SearchFilesParts {
	const store = useStore();
	const name = useWorktreeName(worktree);
	const { dialog, input, pointer, id, rowId } = useBoxElements();
	// After the box took the keyboard (`useModalSearch`, declared before).
	useEffect(() => input.current?.select(), []);
	const [query, setQuery] = useState(start.query ?? "");
	const [wholeWord, setWholeWord] = useState(start.wholeWord === true);
	const { answer, searching } = useSearch(store, worktree, query, wholeWord, start);
	const [active, setActive] = useActiveRow(answer);
	const label = name ?? "the worktree";
	const model = useMemo(() => searchFilesModel(query, answer, searching, label), [query, answer, searching, label]);
	const current = Math.min(active, model.rows.length - 1);
	useWorktreeBoxUpkeep(store, name, current, rowId);
	const highlighted = current >= 0 ? model.rows[current] : undefined;
	const from = start.from;
	const pick = useCallback((row: SearchFilesRow) => choose(store, worktree, row, model.rows, from), [store, worktree, model, from]);
	return { store, worktree, name, model, query, wholeWord, setWholeWord, current, highlighted, id, dialog, input, pointer, setQuery, setActive, rowId, pick };
}

/**
 * Close the box, then open the file at the matched line, as quick open does,
 * so unsaved edits ask first. Opened from a place in the text editor, as
 * Shift+F12 opens it, the line picked is a jump that go back returns from.
 */
function choose(store: AppStore, worktree: string, row: SearchFilesRow | undefined, rows: readonly SearchFilesRow[], from: JumpPlace | undefined) {
	if (row === undefined) return;
	store.closeDialog();
	store.openFile(worktree, row.path, { line: row.line, column: row.column }, from === undefined ? undefined : { kind: "from", place: from }, { from: { order: textOrder(rows), path: row.path } });
}

/** Take a step of a key in the box (`searchBoxStep`). */
function takeBoxStep(parts: SearchFilesParts, step: NonNullable<SearchBoxStep>) {
	if (step.kind === "whole-word") parts.setWholeWord(!parts.wholeWord);
	else if (step.kind === "move") parts.setActive(step.index);
	else if (parts.highlighted !== undefined) parts.pick(parts.highlighted);
}

/** The search box, and the worktree whose files it searches. */
function searchBox(parts: SearchFilesParts) {
	const { model, query, wholeWord, setWholeWord, current, highlighted, id, input, name, setQuery, rowId } = parts;
	return (
		<div className="palette-search">
			<input
				ref={input}
				className="palette-input"
				type="text"
				role="combobox"
				aria-expanded="true"
				aria-controls={`${id}-list`}
				aria-activedescendant={highlighted !== undefined ? rowId(current) : undefined}
				aria-describedby={`${id}-hint`}
				aria-autocomplete="list"
				aria-label={SEARCH_FILES_LABEL}
				placeholder={SEARCH_FILES_PLACEHOLDER}
				autoComplete="off"
				spellCheck={false}
				value={query}
				onChange={event => setQuery(event.target.value)}
				onKeyDown={event => {
					const step = searchBoxStep(event.nativeEvent, query, model.rows.length, current);
					if (step === null) return;
					event.preventDefault();
					takeBoxStep(parts, step);
				}}
			/>
			<label className="search-files-word" title={`Only where the text stands as a whole word (${isMac() ? "Option" : "Alt"}+W)`}>
				<input type="checkbox" checked={wholeWord} onChange={event => setWholeWord(event.target.checked)} />
				Whole word
			</label>
			{name !== null && <span className="quick-open-where">in {name}</span>}
		</div>
	);
}

interface MatchRowProps {
	row: SearchFilesRow;
	index: number;
	active: boolean;
	elementId: string;
	pointer: RefObject<PointerAt | null>;
	setActive: (index: number) => void;
	pick: (row: SearchFilesRow) => void;
}

/**
 * One matching line: the line with the query marked, a node per marked or
 * plain piece, then the file and line number, dimmed. Drawn again only when
 * its own props change, so moving the highlight through 500 rows redraws two.
 */
const MatchRow = memo(function MatchRow({ row, index, active, elementId, pointer, setActive, pick }: MatchRowProps) {
	return (
		<li
			id={elementId}
			role="option"
			aria-selected={active}
			className={active ? "palette-row search-files-row active" : "palette-row search-files-row"}
			onMouseMove={event => onRowPointer(pointer, event, () => setActive(index))}
			onClick={() => pick(row)}
		>
			<span className="search-files-text">{row.runs.map((run, at) => run.marked ? <mark key={at} className="palette-mark">{run.text}</mark> : run.text)}</span>
			<span className="search-files-place">{row.path}:{row.line}</span>
		</li>
	);
});

/**
 * Search in files: one box over the text of every file of the worktree
 * selected when it opened (`SearchFilesShortcut`). Typing searches, after a
 * pause, with `git grep` in the main process; each change stops the search
 * still running. Each row is a matching line, the query marked, with its
 * file and line. Enter, or a click, opens the file in a file tab at the
 * line through the store's `openFile`, after the box closes, so a file with
 * unsaved edits asks first. It may start with a text, selected, and
 * searches it as if it were typed, and with whole words only, which a
 * checkbox and Alt+W switch (issue 754). Opened for a name's definitions,
 * it shows those lines first, without searching.
 */
export function SearchFilesDialog({ worktree, start = {} }: { worktree: string; start?: SearchFilesStart }) {
	const parts = useSearchFiles(worktree, start);
	const { store, dialog, model, highlighted, id } = parts;
	const dismiss = useDialogDismiss(() => store.closeDialog(), { picker: true });
	return (
		<dialog
			ref={dialog}
			className="dialog palette search-files"
			aria-label={SEARCH_FILES_LABEL}
			{...dismiss}
		>
			{searchBox(parts)}
			<ul className="palette-list search-files-list" id={`${id}-list`} role="listbox" aria-label="Matching lines">
				{model.rows.map((row, index) => (
					<MatchRow key={row.key} row={row} index={index} active={index === parts.current} elementId={parts.rowId(index)} pointer={parts.pointer} setActive={parts.setActive} pick={parts.pick} />
				))}
				{model.empty !== null && <li className="palette-empty" role="presentation">{model.empty}</li>}
			</ul>
			<div className="palette-footer">
				<span className="palette-hint" id={`${id}-hint`}>{model.note ?? describeSearchFilesRow(highlighted)}</span>
				<FooterKeys keys={searchFilesKeys(isMac())} className="quick-open-keys" />
			</div>
		</dialog>
	);
}

/**
 * Opens search in files from the keyboard, and closes it again. It draws
 * nothing. It listens on the window in the capture phase, so it hears the
 * keys of a focused terminal too. The key is taken only while the box can
 * open or is open (`takesSearchFilesKey`); otherwise it goes on as if the
 * app had no such key. Opening, it starts with the text selected where the
 * keyboard is (`searchFilesStartFrom`), read before the box takes the
 * keyboard.
 */
export function SearchFilesShortcut() {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (!takesSearchFilesKey(event, store.getState(), isMac())) return;
			event.preventDefault();
			// A held chord opens or closes it once.
			if (event.repeat) return;
			store.toggleSearchFiles({ query: store.getState().dialog === null ? searchFilesStartFrom(document) : undefined });
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [store]);
	return null;
}
