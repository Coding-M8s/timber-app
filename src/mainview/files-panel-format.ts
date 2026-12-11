import type { ListedFile } from "../shared/worktree-file-list";
import { type WorktreeTree, hasOpenFolder, treeRows } from "./file-tree";
import { worktreeLabel } from "./format";
import { DEFAULT_SHORTCUTS, type Chord, type ChordKeys, matchesChord, shortcutChord } from "../shared/shortcuts";
import { type AppState, canToggleSidePanel, selectedWorktree } from "./store/state";

/**
 * Words and keys of the side panel's file explorer and of the switch
 * between it and the chops. Pure, so they can be tested without a window.
 */

export const FILES_CLOSE_LABEL = "Hide the files panel";
export const FILES_IGNORED_LABEL = "Show ignored files";
export const FILES_FILTER_LABEL = "Filter files";
export const COLLAPSE_FOLDERS_LABEL = "Collapse all folders";
export const NEW_FILE_LABEL = "New file";
export const NEW_FILE_NAME_LABEL = "Name of the new file";
export const NO_FOLDER_OPEN = "No folder is open.";
export const FILES_NOT_READ = "The files are not read yet.";

/**
 * The shortcut that shows or hides the file explorer. Ctrl+Shift+E keeps
 * the app's own pattern (Ctrl+Shift+P, Ctrl+Shift+J, Ctrl+Shift+K), is
 * where code editors put their explorer, and takes nothing from a terminal
 * program, which cannot tell it from Ctrl+E.
 */
export const FILES_PANEL_SHORTCUT = "Ctrl+Shift+E";
export const FILES_PANEL_SHORTCUT_MAC = "Cmd+Shift+E";

/** Whether a key press is the chord set in Settings, Shortcuts, Ctrl+Shift+E until another is, with Cmd for Ctrl on macOS (`matchesChord`). */
export function isFilesPanelShortcut(event: ChordKeys, mac: boolean, chord: Chord = DEFAULT_SHORTCUTS["files-panel"]): boolean {
	return matchesChord(event, chord, mac);
}

/** Whether the app takes this key from the page, and from a terminal's program, to show or hide the file explorer: the key as set. */
export function takesFilesPanelKey(event: ChordKeys, state: AppState, mac: boolean): boolean {
	return isFilesPanelShortcut(event, mac, shortcutChord(state.preferences.shortcuts, "files-panel")) && canToggleSidePanel(state, "files");
}

/** What the explorer says in place of the tree, or null when it shows the tree. */
export function describeFilesPanelEmpty(selected: { name: string; pathExists: boolean } | null): string | null {
	if (selected === null) return "Select a worktree to see its files.";
	if (!selected.pathExists) return `The folder of ${selected.name} is missing.`;
	return null;
}

/**
 * Why the folders of the selected worktree cannot be collapsed now, or null
 * when they can. The button and the command palette both ask this, so they
 * agree. A tree read before stays collapsible while it is read again, and
 * when that fails, as its folders still show.
 */
export function collapseUnavailable(state: AppState): string | null {
	const read = readTree(state);
	return typeof read === "string" ? read : hasOpenFolder(treeRows(read)) ? null : NO_FOLDER_OPEN;
}

/** The selected worktree's tree once its own folder was read, or why there is none: no worktree, its folder missing, or not read (yet). */
function readTree(state: AppState): WorktreeTree | string {
	const selected = selectedWorktree(state);
	if (selected === null) return describeFilesPanelEmpty(null)!;
	const empty = describeFilesPanelEmpty({ name: worktreeLabel(selected.worktree), pathExists: selected.worktree.pathExists });
	return empty ?? treeOnceRead(state.fileTree.trees[selected.worktree.id]);
}

/** A tree once its own folder was read, or why it was not (yet). */
function treeOnceRead(tree: WorktreeTree | undefined): WorktreeTree | string {
	const root = tree?.listings[""];
	if (!tree || !root || root.entries === null) return root?.failure ?? FILES_NOT_READ;
	return tree;
}

/**
 * Why no new file can be made in the selected worktree now, or null when
 * one can: a worktree is selected, its folder is there, and its own folder
 * was read, as the name box opens in the tree.
 */
export function newFileUnavailable(state: AppState): string | null {
	const read = readTree(state);
	return typeof read === "string" ? read : null;
}

/** A row of the files that match the filter: a folder on the way to one, or a file whose name matches. */
export interface FilteredFileRow {
	path: string;
	name: string;
	/** 1 at the top of the worktree. */
	level: number;
	folder: boolean;
	ignored: boolean;
}

/** At most this many matching files show; the filter says to narrow it past that. */
export const MAX_FILTERED_FILES = 500;

interface FolderNode { folders: Map<string, FolderNode>; files: ListedFile[] }

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base" });

/**
 * The files whose name holds the filter's text, case ignored, each with
 * every folder above it, open: folders first, then files, by name, as the
 * tree lists them. A path that matches only in a folder's name is not
 * listed, so the rows stay the files being looked for.
 */
export function filteredFileRows(files: readonly ListedFile[], text: string): { rows: FilteredFileRow[]; more: boolean } {
	const query = text.trim().toLowerCase();
	const root: FolderNode = { folders: new Map(), files: [] };
	let count = 0;
	for (const file of files) {
		const name = file.path.slice(file.path.lastIndexOf("/") + 1);
		if (query === "" || !name.toLowerCase().includes(query)) continue;
		count += 1;
		if (count > MAX_FILTERED_FILES) break;
		let node = root;
		for (const part of file.path.split("/").slice(0, -1)) {
			const next = node.folders.get(part) ?? { folders: new Map(), files: [] };
			node.folders.set(part, next);
			node = next;
		}
		node.files.push(file);
	}
	const rows: FilteredFileRow[] = [];
	const walk = (node: FolderNode, prefix: string, level: number) => {
		for (const name of [...node.folders.keys()].sort(byName)) {
			const path = prefix + name;
			rows.push({ path, name, level, folder: true, ignored: false });
			walk(node.folders.get(name)!, `${path}/`, level + 1);
		}
		for (const file of [...node.files].sort((a, b) => byName(a.path, b.path))) {
			rows.push({ path: file.path, name: file.path.slice(file.path.lastIndexOf("/") + 1), level, folder: false, ignored: file.ignored });
		}
	};
	walk(root, "", 1);
	return { rows, more: count > MAX_FILTERED_FILES };
}

/** What the filter says when no file matches. */
export function describeNoFilteredFiles(worktree: string, text: string): string {
	return `Nothing in ${worktree} is named like "${text.trim()}".`;
}

/** What the Files view shows in its body, in the shell's states (issue 757). */
export type FilesBody =
	| { kind: "no-worktree" }
	| { kind: "missing"; text: string }
	| { kind: "loading" }
	| { kind: "error"; reason: string }
	| { kind: "empty" }
	| { kind: "tree" };

/** Which state the Files view is in, from the selected worktree and its tree as read. */
export function filesBody(selected: { name: string; pathExists: boolean } | null, tree: WorktreeTree | undefined): FilesBody {
	if (selected === null) return { kind: "no-worktree" };
	const missing = describeFilesPanelEmpty(selected);
	if (missing !== null) return { kind: "missing", text: missing };
	const root = tree?.listings[""];
	if (!root || (root.entries === null && root.failure === null)) return { kind: "loading" };
	if (root.entries === null) return { kind: "error", reason: root.failure ?? "" };
	return root.entries.length === 0 ? { kind: "empty" } : { kind: "tree" };
}
