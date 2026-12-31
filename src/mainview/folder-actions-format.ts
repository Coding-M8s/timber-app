import type { Worktree } from "../shared/model";
import { BEING_REMOVED_REASON } from "./done-format";
import { worktreeLabel } from "./format";

/** Why nothing that starts a session in a worktree is offered. Here, not in ./palette.ts, so that the phone's first load does not reach the palette. */
export const FOLDER_MISSING_FOR_SESSION = "The worktree's folder is missing, so a terminal cannot start there.";

/**
 * Words and rules for the entries a worktree's folder gives both its menus,
 * the sidebar row's and the workspace header's More (issue 336): Copy path,
 * Show in the file manager, and Open terminal here. None opens a dialog: each
 * acts at once. Pure, so they can be tested without a window.
 */

export type FolderActionId = "copy-path" | "show-in-file-manager" | "open-terminal";

/** One folder entry, in the shape both menus draw. */
export interface FolderMenuEntry {
	id: FolderActionId;
	label: string;
	disabled: boolean;
	note: string | null;
	description: string | null;
}

/** What the system's file manager is called: Finder on macOS, Explorer on Windows, Files elsewhere. */
export type FileManagerName = "Files" | "Finder" | "Explorer";

/** The file manager's name from `navigator.platform`, such as "MacIntel", "Win32", or "Linux x86_64". */
export function fileManagerName(platform: string): FileManagerName {
	if (/Mac/.test(platform)) return "Finder";
	if (/Win/.test(platform)) return "Explorer";
	return "Files";
}

export const COPY_PATH_LABEL = "Copy path";
export const OPEN_TERMINAL_HERE_LABEL = "Open terminal here";
export const showInFileManagerLabel = (name: FileManagerName) => `Show in ${name}`;

/** Why Copy path is off: the folder is missing, so the path leads nowhere. */
export const FOLDER_MISSING_FOR_PATH = "The worktree's folder is missing, so its path leads nowhere.";
/** Why Show in the file manager is off: the folder is missing. */
export const FOLDER_MISSING_FOR_FILE_MANAGER = "The worktree's folder is missing, so there is nothing to show.";

/** Whether a menu entry's id is one of the folder entries. */
export function isFolderActionId(id: string): id is FolderActionId {
	return id === "copy-path" || id === "show-in-file-manager" || id === "open-terminal";
}

/**
 * Copy path, Show in the file manager, and Open terminal here. Each is off
 * while the folder is missing. While Timber removes the worktree, Copy path
 * stays on, as it changes nothing, and the other two are off, as nothing
 * opens in a folder being deleted.
 */
export function folderMenuEntries(worktree: Worktree, removing: boolean, fileManager: FileManagerName): FolderMenuEntry[] {
	const name = worktreeLabel(worktree);
	const missing = !worktree.pathExists;
	const opening = (folderMissing: string) => (missing ? folderMissing : removing ? BEING_REMOVED_REASON : null);
	return [
		entry("copy-path", COPY_PATH_LABEL, missing ? FOLDER_MISSING_FOR_PATH : null, `Copy the path of ${name}, ${worktree.path}`),
		entry("show-in-file-manager", showInFileManagerLabel(fileManager), opening(FOLDER_MISSING_FOR_FILE_MANAGER), `Show the folder of ${name} in ${fileManager}`),
		entry("open-terminal", OPEN_TERMINAL_HERE_LABEL, opening(FOLDER_MISSING_FOR_SESSION), `Start a shell in ${worktree.path} and show it on the Workspace tab`),
	];
}

function entry(id: FolderActionId, label: string, reason: string | null, description: string): FolderMenuEntry {
	return { id, label, disabled: reason !== null, note: reason, description: reason === null ? description : null };
}

/** What a copied path's toast says. */
export function describePathCopied(worktree: Worktree): string {
	return `Copied the path of ${worktreeLabel(worktree)}.`;
}

/** What a toast says when the path could not be put on the clipboard. */
export function describePathNotCopied(worktree: Worktree): string {
	return `The path of ${worktreeLabel(worktree)} could not be put on the clipboard.`;
}
