import { type RefObject, useEffect, useId, useMemo, useRef, useState } from "react";
import { worktreeLabel } from "../format";
import type { PointerAt } from "../palette";
import {
	QUICK_OPEN_LABEL, QUICK_OPEN_PLACEHOLDER, type QuickOpenList, type QuickOpenModel, type QuickOpenRow, describeQuickOpenRow, quickOpenKeys, quickOpenModel, quickOpenRowClass, takesQuickOpenKey,
} from "../quick-open-format";
import { useAppState, useStore } from "../store/react";
import { selectionFor } from "../store/state";
import type { AppStore } from "../store/store";
import { isMac } from "../platform";
import { quickOpenStep } from "./quick-open-parts";
import { FooterKeys, Marked, onRowPointer, useModalSearch } from "./search-box-parts";

/** The name the box gives the worktree, or null once it is no longer listed. */
function useWorktreeName(worktree: string): string | null {
	const state = useAppState();
	const selection = selectionFor(state.repositories, worktree);
	const found = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktree);
	return found ? worktreeLabel(found) : null;
}

/** The files of the worktree, listed once when the box opens; an answer after it closed is dropped. */
function useFiles(store: AppStore, worktree: string): QuickOpenList {
	const [list, setList] = useState<QuickOpenList>({ outcome: "listing" });
	useEffect(() => {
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

/** What the box's pieces read and change, from `useQuickOpen`. */
interface QuickOpenParts {
	store: AppStore;
	worktree: string;
	name: string | null;
	model: QuickOpenModel;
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
function useQuickOpen(worktree: string): QuickOpenParts {
	const store = useStore();
	const name = useWorktreeName(worktree);
	const list = useFiles(store, worktree);
	const dialog = useRef<HTMLDialogElement>(null);
	const input = useRef<HTMLInputElement>(null);
	const pointer = useRef<PointerAt | null>(null);
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const id = useId();
	const label = name ?? "the worktree";
	// Matched against the files and the query only, never the rest of the app's state, so a long list is not searched again on every change.
	const model = useMemo(() => quickOpenModel(list, query, label), [list, query, label]);
	const current = Math.min(active, model.rows.length - 1);
	const rowId = (index: number) => `${id}-row-${index}`;
	useModalSearch(dialog, input);
	// The worktree went from the list while the box was open: nothing is left to open there.
	useEffect(() => {
		if (name === null) store.closeDialog();
	}, [name === null]);
	useEffect(() => {
		if (current >= 0) document.getElementById(rowId(current))?.scrollIntoView?.({ block: "nearest" });
	}, [current]);
	const highlighted = current >= 0 ? model.rows[current] : undefined;
	return { store, worktree, name, model, query, current, highlighted, id, dialog, input, pointer, setQuery, setActive, rowId };
}

/** Close the box, then open the file, at the query's line when it names one, as the Files view and terminal links open one. */
function choose({ store, worktree, model }: QuickOpenParts, row: QuickOpenRow | undefined) {
	if (row === undefined) return;
	store.closeDialog();
	store.openFile(worktree, row.path, model.at ?? undefined);
}

/** The search box, and the worktree whose files it searches. */
function searchBox(parts: QuickOpenParts) {
	const { model, query, current, highlighted, id, input, name, setQuery, setActive, rowId } = parts;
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
				aria-label={QUICK_OPEN_LABEL}
				placeholder={QUICK_OPEN_PLACEHOLDER}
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

/**
 * Quick open: one box over every file of the worktree selected when it
 * opened (`QuickOpenShortcut`), listed once, the ignored ones as the Files
 * view shows them. Typing narrows the list (`findFiles`), the query's
 * letters marked; a query ending in `:line`, or `:line:column`, opens the
 * file there. Enter, or a click, opens the highlighted file in the File
 * tab through the store's `openFile`, after the box closes, so a file with
 * unsaved edits asks first as it would from the Files view.
 */
export function QuickOpenDialog({ worktree }: { worktree: string }) {
	const parts = useQuickOpen(worktree);
	const { store, dialog, model, highlighted, id } = parts;
	return (
		<dialog
			ref={dialog}
			className="dialog palette quick-open"
			aria-label={QUICK_OPEN_LABEL}
			onCancel={event => {
				event.preventDefault();
				store.closeDialog();
			}}
			onClick={event => {
				if (event.target === dialog.current) store.closeDialog();
			}}
		>
			{searchBox(parts)}
			<ul className="palette-list" id={`${id}-list`} role="listbox" aria-label="Files">
				{model.rows.map((row, index) => fileRow(parts, row, index))}
				{model.empty !== null && <li className="palette-empty" role="presentation">{model.empty}</li>}
			</ul>
			<div className="palette-footer">
				<span className="palette-hint" id={`${id}-hint`}>{model.note ?? describeQuickOpenRow(highlighted, model.at)}</span>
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
