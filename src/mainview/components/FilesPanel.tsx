import { type KeyboardEvent as ReactKeyboardEvent, type RefObject, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { FILE_PATHS_TYPE, worktreeFilePath } from "../terminal-drop";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { iconFor } from "../file-icons";
import { FileIcon } from "./FileIcon";
import { type FolderListing, type TreeRow, type WorktreeTree, keptFocus, treeKeyAction, treeRows } from "../file-tree";
import { MARKS_INCOMPLETE_NOTE } from "../file-marks";
import { KindLetter } from "./KindLetter";
import {
	COLLAPSE_FOLDERS_LABEL, FILES_CLOSE_LABEL, FILES_FILTER_LABEL,
	type FilesBody, collapseUnavailable, filesBody, takesFilesPanelKey,
} from "../files-panel-format";
import { worktreeLabel } from "../format";
import { useAppState, useStore } from "../store/react";
import { currentAppearance, onAppearanceChange } from "../theme-apply";
import { type AppState, selectedWorktree, shownDoc } from "../store/state";
import type { AppStore } from "../store/store";
import { describeTreeEntry, hasTreeModifier, treeRowPlace } from "./files-panel-parts";
import { SidePanelShell, toggleSidePanel, useSidePanelFocus } from "./SidePanel";
import { PanelEmpty, PanelError, PanelFilter, PanelLoading } from "./SidePanelStates";
import { FilteredFiles, useFileFilter } from "./FilesFilter";
import { isMac } from "../platform";

/** Show the file explorer when it is hidden and hide it when it shows, from the shortcut (see ./SidePanel.tsx). */
export function toggleFilesPanel(store: AppStore): boolean {
	return toggleSidePanel(store, "files");
}

/**
 * Give the keyboard to the tree's tab stop after its folders collapsed, when
 * that left the keyboard nowhere: on the page, as after the palette closes or
 * a press that does not focus the button hides the row that had it, or on the
 * panel itself, where a webview that does not focus a clicked button may put
 * it. Asked for once the palette has closed and the rows are drawn again.
 * Anything else that has the keyboard keeps it.
 */
export function keyboardToFileTree(later: (run: () => void) => void = run => void setTimeout(run, 0)): void {
	later(() => {
		const active = document.activeElement;
		if (active !== null && active !== document.body && active.id !== CHOPS_PANEL_ID) return;
		document.querySelector<HTMLElement>('.files-tree [role="treeitem"][tabindex="0"]')?.focus();
	});
}

function Chevron({ open }: { open: boolean }) {
	return (
		<svg aria-hidden="true" className="files-tree-chevron" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
			<path d={open ? "M3 6l5 5 5-5" : "M6 3l5 5-5 5"} />
		</svg>
	);
}

/** What the panel's pieces read and do. */
interface FilesParts {
	store: AppStore;
	state: AppState;
	selected: ReturnType<typeof selectedWorktree>;
	worktreeId: string | null;
	tree: WorktreeTree | undefined;
	rows: TreeRow[];
	/** The row that is the tree's tab stop. */
	current: string | null;
	openPath: string | null;
	appearance: ReturnType<typeof currentAppearance>;
	treeRef: RefObject<HTMLUListElement | null>;
	setFocused: (id: string | null) => void;
}

/** Whether the keyboard is in the tree, on a row other than `current`. */
const keyboardElsewhereIn = (list: HTMLUListElement | null, current: string) =>
	list !== null && list.contains(document.activeElement) && document.activeElement?.getAttribute("data-row") !== current;

/** Give the keyboard to the row `current`, when it is in the tree on another row. */
function keyboardFollows(list: HTMLUListElement | null, current: string) {
	if (keyboardElsewhereIn(list, current)) list?.querySelector<HTMLElement>(`[data-row="${CSS.escape(current)}"]`)?.focus();
}

/** The focused row stays when the rows change, or moves to the nearest one that still shows; the keyboard follows it. */
function useKeptFocus(rows: TreeRow[], worktreeId: string | null, treeRef: RefObject<HTMLUListElement | null>) {
	const [focused, setFocused] = useState<string | null>(null);
	const lastRows = useRef<TreeRow[]>(rows);
	const current = keptFocus(lastRows.current, rows, focused);
	useEffect(() => {
		const before = lastRows.current;
		lastRows.current = rows;
		if (current !== focused) setFocused(current);
		if (before === rows || current === null) return;
		keyboardFollows(treeRef.current, current);
	});
	// Another worktree selected: start again from its first row.
	useEffect(() => setFocused(null), [worktreeId]);
	return { current, setFocused };
}

function focusRow({ treeRef, setFocused }: FilesParts, id: string) {
	setFocused(id);
	treeRef.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(id)}"]`)?.focus();
}

function choose({ store, worktreeId }: FilesParts, row: TreeRow) {
	if (row.kind !== "entry" || worktreeId === null) return;
	if (row.expanded === null) store.openFile(worktreeId, row.entry.path);
	else store.setFolderOpen(worktreeId, row.entry.path, !row.expanded);
}

function onKeyDown(parts: FilesParts, event: ReactKeyboardEvent<HTMLUListElement>) {
	const { worktreeId } = parts;
	if (hasTreeModifier(event) || worktreeId === null) return;
	const action = treeKeyAction(parts.rows, parts.current, event.key);
	if (action === null) return;
	event.preventDefault();
	treeAction(parts, worktreeId, action);
}

function treeAction(parts: FilesParts, worktreeId: string, action: NonNullable<ReturnType<typeof treeKeyAction>>) {
	if (action.kind === "focus") focusRow(parts, action.id);
	else if (action.kind === "open-file") parts.store.openFile(worktreeId, action.path);
	else parts.store.setFolderOpen(worktreeId, action.path, action.kind === "open-folder");
}

/** A line under an open folder that is not an entry. */
function noteRow({ current, setFocused }: FilesParts, row: Extract<TreeRow, { kind: "note" }>) {
	const { tabIndex, indent } = treeRowPlace(row, current);
	return (
		<li key={row.id} data-row={row.id} role="treeitem" aria-level={row.level} aria-disabled="true" tabIndex={tabIndex}
			className={row.failure ? "files-tree-row files-tree-note failure" : "files-tree-row files-tree-note"} style={indent}
			onFocus={() => setFocused(row.id)}>
			{row.text}
		</li>
	);
}

/** A file, folder, or link of the worktree. */
function entryRow(parts: FilesParts, row: Extract<TreeRow, { kind: "entry" }>) {
	const { selected, tree, current, openPath, appearance, setFocused } = parts;
	const { entry } = row;
	const { tabIndex, indent } = treeRowPlace(row, current);
	const look = describeTreeEntry(entry, tree?.marks, openPath);
	const { mark } = look;
	return (
		<li
			key={row.id}
			data-row={row.id}
			role="treeitem"
			aria-level={row.level}
			aria-setsize={row.count}
			aria-posinset={row.position}
			aria-expanded={row.expanded ?? undefined}
			aria-current={look.current}
			aria-description={look.description}
			tabIndex={tabIndex}
			data-side-panel-focus={tabIndex === 0 ? "" : undefined}
			className={look.className}
			style={indent}
			title={look.title}
			onFocus={() => setFocused(row.id)}
			onClick={() => {
				focusRow(parts, row.id);
				choose(parts, row);
			}}
			// A click opens a file in the pane's preview tab, a double click in a tab of its own (issue 746).
			onDoubleClick={() => {
				if (row.expanded === null && parts.worktreeId !== null) parts.store.openFile(parts.worktreeId, row.entry.path, undefined, undefined, true);
			}}
			// Dragged onto a session, its absolute path pastes at the prompt (see ../path-drop.ts).
			draggable={selected !== null}
			onDragStart={event => {
				if (!selected) return;
				const path = worktreeFilePath(selected.worktree.path, entry.path);
				event.dataTransfer.setData(FILE_PATHS_TYPE, JSON.stringify([path]));
				event.dataTransfer.setData("text/plain", path);
				event.dataTransfer.effectAllowed = "copy";
			}}
		>
			<span className="files-tree-mark" aria-hidden="true">{row.expanded === null ? null : <Chevron open={row.expanded} />}</span>
			<FileIcon className="files-tree-icon" icon={iconFor(entry.name, row.expanded === null ? "file" : "folder", row.expanded === true, appearance)} />
			<span className="files-tree-name">{entry.name}</span>
			{entry.kind === "link" && <span className="files-tree-tag" aria-hidden="true">link</span>}
			{mark?.kind === "file" && <KindLetter file={{ kind: mark.change }} />}
			{mark?.kind === "folder" && <span className="files-tree-dot" aria-hidden="true" />}
		</li>
	);
}

/** The tree itself, once the worktree's own folder was read. */
function treeList(parts: FilesParts, tree: WorktreeTree, root: FolderListing) {
	const { selected, rows, treeRef } = parts;
	const name = selected ? worktreeLabel(selected.worktree) : "";
	return (
		<>
		{tree.marks?.more && <p className="dialog-note files-marks-note">{MARKS_INCOMPLETE_NOTE}</p>}
		<ul ref={treeRef} className="files-tree" role="tree" aria-label={`Files of ${name}`} aria-busy={root.reading} onKeyDown={event => onKeyDown(parts, event)}>
			{rows.map(row => row.kind === "note" ? noteRow(parts, row) : entryRow(parts, row))}
		</ul>
		</>
	);
}

/** What the panel shows: why there is nothing, the reading, the failure, the empty worktree, or the tree. */
function body(parts: FilesParts, state: FilesBody) {
	const { store, worktreeId, tree } = parts;
	const root = tree?.listings[""];
	switch (state.kind) {
		case "no-worktree":
			return <PanelEmpty icon="files" title="No worktree selected" text="Pick a worktree in the sidebar to see its files." />;
		case "missing":
			return <PanelEmpty icon="files" title="The worktree's folder is missing" text={state.text} />;
		case "loading":
			return <PanelLoading label="Reading the files" />;
		case "error":
			return <PanelError title="Could not read the files" detail={state.reason} onRetry={() => worktreeId !== null && store.readFoldersAgain(worktreeId)} />;
		case "empty":
			return <PanelEmpty icon="files" title="This worktree has no files" text="Only the .git folder is here." />;
		default:
			return tree && root ? treeList(parts, tree, root) : null;
	}
}

/** Collapse all folders, in the header, dimmed with the reason while no folder is open. */
function collapseButton({ store, state, worktreeId }: FilesParts) {
	const noCollapse = collapseUnavailable(state);
	return (
		// Not `disabled`, which would drop the keyboard to the page as a press on it turns it off.
		<button
			type="button"
			className="icon-button files-panel-collapse"
			aria-label={COLLAPSE_FOLDERS_LABEL}
			title={noCollapse === null ? COLLAPSE_FOLDERS_LABEL : `${COLLAPSE_FOLDERS_LABEL}. ${noCollapse}`}
			aria-disabled={noCollapse !== null}
			onClick={() => {
				if (noCollapse !== null || worktreeId === null) return;
				store.closeAllFolders(worktreeId);
				keyboardToFileTree();
			}}
		>
			<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
				<path d="M8 4h11a1 1 0 0 1 1 1v11" />
				<rect x="4" y="8" width="12" height="12" rx="1" />
				<path d="M7.5 14h5" />
			</svg>
		</button>
	);
}

/** The path of the file tab that shows in a worktree, if a file tab shows, for its row's mark. */
function shownFilePath(state: AppState, worktreeId: string): string | null {
	const shown = shownDoc(state, worktreeId);
	return shown?.kind === "file" && !shown.view.outside ? shown.view.path : null;
}

/** What the Files view draws from the state: the selected worktree, its tree, the state of its body, its rows, and the path of the file tab that shows. */
function filesViewOf(state: AppState) {
	const selected = selectedWorktree(state);
	if (selected === null) return { selected, worktreeId: null, tree: undefined, name: null, shows: filesBody(null, undefined), rows: [], openPath: null };
	const worktreeId = selected.worktree.id;
	const tree = state.fileTree.trees[worktreeId];
	const name = worktreeLabel(selected.worktree);
	const shows = filesBody({ name, pathExists: selected.worktree.pathExists }, tree);
	const rows = tree && shows.kind === "tree" ? treeRows(tree) : [];
	return { selected, worktreeId, tree, name, shows, rows, openPath: shownFilePath(state, worktreeId) };
}

/**
 * The selected worktree's files, in the side panel: a tree of its folders
 * that opens a file in a file tab. Folders are read as they open, and read
 * again when what is in them changes. It works by keyboard as a WAI-ARIA
 * tree: one row is a tab stop, the arrows move and open, Enter opens.
 */
export function FilesPanel() {
	const store = useStore();
	const state = useAppState();
	const titleId = useId();
	const treeRef = useRef<HTMLUListElement>(null);
	useSidePanelFocus("files");
	const appearance = useSyncExternalStore(onAppearanceChange, currentAppearance, currentAppearance);

	const { selected, worktreeId, tree, name, shows, rows, openPath } = filesViewOf(state);
	const { current, setFocused } = useKeptFocus(rows, worktreeId, treeRef);
	const parts: FilesParts = { store, state, selected, worktreeId, tree, rows, current, openPath, appearance, treeRef, setFocused };
	const filter = useFileFilter(store, worktreeId);
	const filtering = filter.text.trim() !== "";
	const toolbar = <PanelFilter label={FILES_FILTER_LABEL} value={filter.text} onChange={filter.setText} disabled={shows.kind !== "tree" && !filtering} />;
	const content = filtering && selected ? <FilteredFiles filter={filter} worktree={selected.worktree} openPath={openPath} appearance={appearance} /> : body(parts, shows);

	return (
		<SidePanelShell view="files" className="files-panel" bodyClassName="files-panel-body" titleId={titleId} context={name} actions={collapseButton(parts)} closeLabel={FILES_CLOSE_LABEL} toolbar={toolbar}>
			{content}
		</SidePanelShell>
	);
}

/**
 * Shows or hides the file explorer from the keyboard, as its rail button
 * does. It draws nothing. It listens on the window in the
 * capture phase, so it hears the keys of a focused terminal too. The key is
 * taken only when it showed or hid the panel.
 */
export function FilesShortcut() {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (!takesFilesPanelKey(event, store.getState(), isMac())) return;
			event.preventDefault();
			// A held chord shows or hides the panel once.
			if (!event.repeat) toggleFilesPanel(store);
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [store]);
	return null;
}
