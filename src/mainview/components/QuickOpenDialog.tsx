import { type RefObject, useEffect, useId, useMemo, useRef, useState } from "react";
import { nameOrder } from "../file-order";
import type { PointerAt } from "../palette";
import { recentIn } from "../../shared/recent-files";
import { RECENT_HEADING } from "../find-files";
import {
	OTHER_FILES_HEADING, type QuickOpenList, type QuickOpenModel, type QuickOpenRow, choiceList, describeQuickOpenRow, quickOpenKeys, quickOpenModel, quickOpenPlace, quickOpenRowClass, quickOpenWords, takesQuickOpenKey,
} from "../quick-open-format";
import { useAppState, useStore } from "../store/react";
import type { FilePlace, TerminalPathChoice } from "../store/state";
import type { AppStore } from "../store/store";
import { isMac } from "../platform";
import { useDialogDismiss } from "./dialog-dismiss";
import { quickOpenStep } from "./quick-open-parts";
import { FooterKeys, ListGroup, Marked, onRowPointer, useModalSearch, useWorktreeBoxUpkeep, useWorktreeName } from "./search-box-parts";

/** The files of the worktree, listed once when the box opens; an answer after it closed is dropped. A choice's files are not listed again. */
function useFiles(store: AppStore, worktree: string, choice: TerminalPathChoice | undefined): QuickOpenList {
	const [list, setList] = useState<QuickOpenList>(() => choice === undefined ? { outcome: "listing" } : choiceList(choice));
	useEffect(() => {
		if (choice !== undefined) return;
		let open = true;
		void store.listWorktreeFiles(worktree).then(answer => {
			if (open) setList(answer);
		});
		return () => {
			open = false;
		};
	}, [store, worktree]);
	return list;
}

/** The files opened lately in the worktree, newest first: the same array until one is opened. */
function useRecent(worktree: string): readonly string[] {
	const { repositories, layout } = useAppState();
	const path = repositories.flatMap(repository => repository.worktrees).find(candidate => candidate.id === worktree)?.path ?? "";
	return recentIn(new Map(layout.recentFiles), path);
}

/** What the box's pieces read and change, from `useQuickOpen`. */
interface QuickOpenParts {
	store: AppStore;
	worktree: string;
	name: string | null;
	model: QuickOpenModel;
	/** Where a file opens: the query's line, else the clicked link's. */
	at: FilePlace | null;
	words: { label: string; placeholder: string };
	query: string;
	current: number;
	highlighted: QuickOpenRow | undefined;
	id: string;
	dialog: RefObject<HTMLDialogElement | null>;
	input: RefObject<HTMLInputElement | null>;
	pointer: RefObject<PointerAt | null>;
	setQuery: (query: string) => void;
	setActive: (index: number) => void;
	rowId: (index: number) => string;
}

/** The box's state, and the focus and scrolling that follow it. */
function useQuickOpen(worktree: string, choice: TerminalPathChoice | undefined): QuickOpenParts {
	const store = useStore();
	const name = useWorktreeName(worktree);
	const list = useFiles(store, worktree, choice);
	const recent = useRecent(worktree);
	const dialog = useRef<HTMLDialogElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const pointer = useRef<PointerAt | null>(null);
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const id = useId();
	const label = name ?? "the worktree";
	// Matched against the files, the query, and the files opened lately only, never the rest of the app's state, so a long list is not searched again on every change.
	const model = useMemo(() => quickOpenModel(list, query, label, recent), [list, query, label, recent]);
	const current = Math.min(active, model.rows.length - 1);
	const rowId = (index: number) => `${id}-row-${index}`;
	useModalSearch(dialog, input);
	useWorktreeBoxUpkeep(store, name, current, rowId);
	const highlighted = current >= 0 ? model.rows[current] : undefined;
	return { store, worktree, name, model, at: quickOpenPlace(model.at, choice), words: quickOpenWords(choice), query, current, highlighted, id, dialog, input, pointer, setQuery, setActive, rowId };
}

/** Close the box, then open the file, at the query's line when it names one, as the Files view and terminal links open one. */
function choose({ store, worktree, at, model }: QuickOpenParts, row: QuickOpenRow | undefined) {
	if (row === undefined) return;
	store.closeDialog();
	store.openFile(worktree, row.path, at ?? undefined, undefined, { from: { order: nameOrder(model.rows), path: row.path } });
}

/** The search box, and the worktree whose files it searches. */
function searchBox(parts: QuickOpenParts) {
	const { model, query, current, highlighted, id, input, name, words, setQuery, setActive, rowId } = parts;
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
				aria-label={words.label}
				placeholder={words.placeholder}
				autoComplete="off"
				spellCheck={false}
				value={query}
				onChange={event => {
					setQuery(event.target.value);
					setActive(0);
				}}
				onKeyDown={event => {
					const step = quickOpenStep(event.nativeEvent, query, model.rows.length, current);
					if (step === null) return;
					event.preventDefault();
					if (step.kind === "open") choose(parts, highlighted);
					else setActive(step.index);
				}}
			/>
			{name !== null && <span className="quick-open-where">in {name}</span>}
		</div>
	);
}

/** A file's name, then the folder it is in, dimmed, with the query's letters marked in both. */
function FileRowBody({ row }: { row: QuickOpenRow }) {
	return (
		<span className="quick-open-body">
			<span className="palette-label"><Marked text={row.name} positions={row.namePositions} /></span>
			{row.folder !== "" && <span className="quick-open-folder"><Marked text={row.folder} positions={row.folderPositions} /></span>}
			{row.ignored && <span className="quick-open-ignored">ignored</span>}
		</span>
	);
}

/** One file of the list, highlighted as the arrows or the pointer move. */
function fileRow(parts: QuickOpenParts, row: QuickOpenRow, index: number) {
	const { current, pointer, setActive, rowId } = parts;
	const active = index === current;
	return (
		<li
			key={row.path}
			id={rowId(index)}
			role="option"
			aria-selected={active}
			className={quickOpenRowClass(row, active)}
			onMouseMove={event => onRowPointer(pointer, event, () => setActive(index))}
			onClick={() => choose(parts, row)}
		>
			<FileRowBody row={row} />
			{active && <kbd className="palette-shortcut">Enter</kbd>}
		</li>
	);
}

/** The rows, in two headed sections while the files opened lately lead them. */
function fileRows(parts: QuickOpenParts) {
	const { rows, recentRows } = parts.model;
	const drawn = rows.map((row, index) => fileRow(parts, row, index));
	if (recentRows === 0) return drawn;
	return (
		<>
			<ListGroup heading={RECENT_HEADING}>{drawn.slice(0, recentRows)}</ListGroup>
			{drawn.length > recentRows && <ListGroup heading={OTHER_FILES_HEADING}>{drawn.slice(recentRows)}</ListGroup>}
		</>
	);
}

/**
 * Quick open: one box over every file of the worktree selected when it
 * opened (`QuickOpenShortcut`), listed once, the ignored ones as the Files
 * view shows them. The files opened lately come first. Typing narrows the
 * list (`findFiles`), the query's letters marked; a query ending in `:line`,
 * or `:line:column`, opens the file there. Enter, or a click, opens the highlighted file in the File
 * tab through the store's `openFile`, after the box closes, so a file with
 * unsaved edits asks first as it would from the Files view. With `choice`,
 * from a terminal link several files end in, it lists only those, and opens
 * one at the link's line unless the query names another.
 */
export function QuickOpenDialog({ worktree, choice }: { worktree: string; choice: TerminalPathChoice | undefined }) {
	const parts = useQuickOpen(worktree, choice);
	const { store, dialog, model, at, words, highlighted, id } = parts;
	const dismiss = useDialogDismiss(() => store.closeDialog(), { picker: true });
	return (
		<dialog
			ref={dialog}
			className="dialog palette quick-open"
			aria-label={words.label}
			{...dismiss}
		>
			{searchBox(parts)}
			<ul className="palette-list" id={`${id}-list`} role="listbox" aria-label="Files">
				{fileRows(parts)}
				{model.empty !== null && <li className="palette-empty" role="presentation">{model.empty}</li>}
			</ul>
			<div className="palette-footer">
				<span className="palette-hint" id={`${id}-hint`}>{model.note ?? describeQuickOpenRow(highlighted, at)}</span>
				<FooterKeys keys={quickOpenKeys()} className="quick-open-keys" />
			</div>
		</dialog>
	);
}

/**
 * Opens quick open from the keyboard, and closes it again. It draws
 * nothing. It listens on the window in the capture phase, so it hears the
 * keys of a focused terminal too. The key is taken only while quick open
 * can open or is open (`takesQuickOpenKey`); otherwise it goes on as if the
 * app had no such key.
 */
export function QuickOpenShortcut() {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (!takesQuickOpenKey(event, store.getState(), isMac())) return;
			event.preventDefault();
			// A held chord opens or closes it once.
			if (!event.repeat) store.toggleQuickOpen();
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [store]);
	return null;
}
