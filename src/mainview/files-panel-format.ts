import { hasOpenFolder, treeRows } from "./file-tree";
import { worktreeLabel } from "./format";
import { DEFAULT_SHORTCUTS, type Chord, type ChordKeys, matchesChord, shortcutChord } from "../shared/shortcuts";
import { type AppState, canToggleSidePanel, selectedWorktree } from "./store/state";

/**
 * Words and keys of the side panel's file explorer and of the switch
 * between it and the chops. Pure, so they can be tested without a window.
 */

export const FILES_CLOSE_LABEL = "Hide the files panel";
export const FILES_IGNORED_LABEL = "Show ignored files";
/** How a screen reader names the row of controls under the panel's header. */
export const FILES_TOOLS_LABEL = "File actions";
export const COLLAPSE_FOLDERS_LABEL = "Collapse all folders";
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
	const selected = selectedWorktree(state);
	const empty = describeFilesPanelEmpty(selected ? { name: worktreeLabel(selected.worktree), pathExists: selected.worktree.pathExists } : null);
	if (selected === null || empty !== null) return empty;
	const tree = state.fileTree.trees[selected.worktree.id];
	const root = tree?.listings[""];
	if (!tree || !root || root.entries === null) return root?.failure ?? FILES_NOT_READ;
	return hasOpenFolder(treeRows(tree)) ? null : NO_FOLDER_OPEN;
}
