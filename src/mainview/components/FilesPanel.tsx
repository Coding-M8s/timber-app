import { type KeyboardEvent as ReactKeyboardEvent, type RefObject, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { FILE_PATHS_TYPE, worktreeFilePath } from "../terminal-drop";
import { CHOPS_PANEL_ID } from "../chops-panel-format";
import { fileIconUrl, iconFor } from "../file-icons";
import { type FolderListing, type TreeRow, type WorktreeTree, keptFocus, treeKeyAction, treeRows } from "../file-tree";
import { MARKS_INCOMPLETE_NOTE } from "../file-marks";
import { KindLetter } from "./KindLetter";
import {
	COLLAPSE_FOLDERS_LABEL, FILES_CLOSE_LABEL, FILES_PANEL_TITLE, FILES_TOOLS_LABEL,
	collapseUnavailable, describeFilesPanelEmpty, takesFilesPanelKey,
} from "../files-panel-format";
import { worktreeLabel } from "../format";
import { useAppState, useStore } from "../store/react";
import { currentAppearance, onAppearanceChange } from "../theme-apply";
import { type AppState, selectedWorktree } from "../store/state";
import type { AppStore } from "../store/store";
import { describeTreeEntry, hasTreeModifier, treeRowPlace } from "./files-panel-parts";
import { SidePanelTitle, hideSidePanel, toggleSidePanel, useSidePanelFocus } from "./SidePanel";
import { isMac } from "../platform";

/** Show the file explorer when it is hidden and hide it when it shows, from the title bar button or the shortcut (see ./SidePanel.tsx). */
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

/**
 * A row's icon, from ../file-icons.ts. It is decorative: the name beside it
 * says what the row is. The box keeps its size while the SVG loads, and the
 * row, not the image, is what a drag picks up.
 */
function RowIcon({ icon }: { icon: string }) {
	return <img className="files-tree-icon" src={fileIconUrl(icon)} alt="" aria-hidden="true" width={16} height={16} loading="lazy" decoding="async" draggable={false} />;
}

/** What the panel's pieces read and do. */
interface FilesParts {
	store: AppStore;
	state: AppState;
	selected: ReturnType<typeof selectedWorktree>;
	worktreeId: string | null;
	tree: WorktreeTree | undefined;
	/** Why there is nothing to list, or null. */
	empty: string | null;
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
			className={look.className}
			style={indent}
			title={look.title}
			onFocus={() => setFocused(row.id)}
			onClick={() => {
				focusRow(parts, row.id);
				choose(parts, row);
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
			<RowIcon icon={iconFor(entry.name, row.expanded === null ? "file" : "folder", row.expanded === true, appearance)} />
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

/** What the panel shows under its tools: why there is nothing, the reading, the failure, or the tree. */
function body(parts: FilesParts) {
	const { store, worktreeId, tree, empty } = parts;
	const root = tree?.listings[""];
	if (empty !== null) return <p className="dialog-note">{empty}</p>;
	if (!tree || !root || (root.entries === null && root.failure === null)) return <p className="dialog-note" role="status">Reading the files</p>;
	if (root.entries === null) {
		return (
			<>
				<p className="dialog-note" role="alert">{root.failure}</p>
				<button type="button" className="button quiet chops-panel-empty-new" onClick={() => worktreeId !== null && store.readFoldersAgain(worktreeId)}>Try again</button>
			</>
		);
	}
	return treeList(parts, tree, root);
}

function panelHead({ store }: FilesParts, titleId: string) {
	return (
		<div className="chops-panel-head">
			<SidePanelTitle view="files" titleId={titleId} title={FILES_PANEL_TITLE} />
			<button type="button" className="icon-button chops-panel-close" aria-label={FILES_CLOSE_LABEL} title={FILES_CLOSE_LABEL} onClick={() => hideSidePanel(store)}>
				<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
					<path d="M4 4l8 8M12 4l-8 8" />
				</svg>
			</button>
		</div>
	);
}

function panelTools({ store, state, worktreeId }: FilesParts) {
	const noCollapse = collapseUnavailable(state);
	return (
		<div className="files-panel-tools" role="group" aria-label={FILES_TOOLS_LABEL}>
			{/* Not `disabled`, which would drop the keyboard to the page as a press on it turns it off. */}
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
		</div>
	);
}

/**
 * The selected worktree's files, in the side panel: a tree of its folders
 * that opens a file in the File tab. Folders are read as they open, and read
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

	const selected = selectedWorktree(state);
	const worktreeId = selected?.worktree.id ?? null;
	const tree = worktreeId === null ? undefined : state.fileTree.trees[worktreeId];
	const empty = describeFilesPanelEmpty(selected ? { name: worktreeLabel(selected.worktree), pathExists: selected.worktree.pathExists } : null);
	const rows = tree && empty === null ? treeRows(tree) : [];
	const openPath = worktreeId === null ? null : state.files[worktreeId]?.path ?? null;
	const { current, setFocused } = useKeptFocus(rows, worktreeId, treeRef);
	const parts: FilesParts = { store, state, selected, worktreeId, tree, empty, rows, current, openPath, appearance, treeRef, setFocused };

	return (
		<aside id={CHOPS_PANEL_ID} className="chops-panel files-panel" data-view="files" aria-labelledby={titleId} tabIndex={-1}>
			{panelHead(parts, titleId)}
			{panelTools(parts)}
			<div className="chops-panel-body files-panel-body">{body(parts)}</div>
		</aside>
	);
}

/**
 * Shows or hides the file explorer from the keyboard, as the title bar's
 * Files button does. It draws nothing. It listens on the window in the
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
