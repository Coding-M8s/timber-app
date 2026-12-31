import type { Worktree } from "../shared/model";
import { BEING_REMOVED_REASON, DONE_CONTROL_TITLE, DONE_PRIMARY_NOTE } from "./done-format";
import { type FolderActionId, folderMenuEntries, isFolderActionId } from "./folder-actions-format";
import { worktreeLabel } from "./format";
import type { MergeEntry } from "./merge-format";
import { windowFileManager } from "./platform";
import { MERGE_CONTROL_TITLE, REBASE_CONTROL_TITLE, REBASE_FOLDER_MISSING } from "./rebase-format";
import { RUN_SETUP_FOLDER_MISSING } from "./setup-format";
import type { DialogRequest } from "./store/state";
import type { SyncMenuEntry } from "./sync-action-format";

/**
 * Words and rules for the action bar on the workspace header's title line:
 * Open in editor, then More, whose menu holds Rebase, Merge in, the folder's entries
 * (Copy path, Show in the file manager, Open terminal here, issue 336), Start
 * workflow, and Done. Pure but for the file manager's name, read from `navigator.platform`,
 * so they can be tested without a window. Rebase, Start workflow, and Done open a
 * dialog that shows the command before anything runs, as Pull does unless the
 * Pull setting runs it at once. The folder's entries act at once.
 * A primary checkout whose base is its own upstream has Pull in place of
 * Rebase (`pullInsteadOfRebase` in ./sync-action-format.ts). Merge in (issue
 * 1629) stays below either.
 */

export type WorkspaceMenuItemId = FolderActionId | "rebase" | "merge" | "pull" | "start-workflow" | "done";

/** One entry of the More menu. A disabled entry says why in `note`, shown under it. */
export interface WorkspaceMenuItem {
	id: WorkspaceMenuItemId;
	label: string;
	disabled: boolean;
	note: string | null;
	/** What the entry does, for assistive technology, when it has no note. Menu entries have no tooltip. */
	description: string | null;
}

/**
 * Rebase, off while the folder is missing or Timber removes the worktree,
 * or `pull` in its place when given: "Pull…" when it asks first, off while
 * Timber removes the worktree or a pull without the dialog runs there. Then
 * Merge in, when `merge` is given (`mergeEntry` in ./merge-format.ts), then
 * the folder's entries, Start workflow, then Done, last, so Up opens the menu on it. Done is
 * never offered for a primary checkout nor while Timber removes it.
 */
export function workspaceMenuItems(worktree: Worktree, removing = false, pull: SyncMenuEntry | null = null, merge?: MergeEntry): WorkspaceMenuItem[] {
	const done = menuItem("done", "Done…", doneReason(worktree, removing), DONE_CONTROL_TITLE);
	const folder = folderMenuEntries(worktree, removing, windowFileManager());
	const first = pull !== null
		? menuItem("pull", pull.opensDialog ? `${pull.label}…` : pull.label, pullReason(pull, removing), pull.title)
		: menuItem("rebase", "Rebase…", rebaseReason(worktree, removing), REBASE_CONTROL_TITLE);
	const workflow = menuItem("start-workflow", START_WORKFLOW_LABEL, folderWorkReason(worktree, removing), startWorkflowHint(worktreeLabel(worktree)));
	const mergeIn = merge === undefined ? [] : [menuItem("merge", merge.label, merge.reason, MERGE_CONTROL_TITLE)];
	return [first, ...mergeIn, ...folder, workflow, done];
}

/** Start workflow's label, in both of a worktree's menus (issue 1415). */
export const START_WORKFLOW_LABEL = "Start workflow…";

/** What Start workflow does, for assistive technology. */
export function startWorkflowHint(worktree: string): string {
	return `Opens Start workflow for ${worktree}, which shows the commands before they run.`;
}

/** Why nothing new starts in a worktree: Timber removes it, or its folder is missing. For Run setup and Start workflow. */
export function folderWorkReason(worktree: Worktree, removing: boolean): string | null {
	return removing ? BEING_REMOVED_REASON : worktree.pathExists ? null : RUN_SETUP_FOLDER_MISSING;
}

/** A menu entry, off with `reason` as its note when there is one, else described by `title`. */
function menuItem(id: WorkspaceMenuItemId, label: string, reason: string | null, title: string): WorkspaceMenuItem {
	return { id, label, disabled: reason !== null, note: reason, description: reason === null ? title : null };
}

/** Why Done is off: always for a primary checkout, and while Timber removes the worktree. */
export function doneReason(worktree: Worktree, removing: boolean): string | null {
	return worktree.primary ? DONE_PRIMARY_NOTE : removing ? BEING_REMOVED_REASON : null;
}

/** Why Pull is off: while Timber removes the worktree, or while a pull runs there. */
export function pullReason(pull: SyncMenuEntry, removing: boolean): string | null {
	return removing ? BEING_REMOVED_REASON : pull.busyReason;
}

/** Why Rebase is off: while Timber removes the worktree, or while its folder is missing. */
export function rebaseReason(worktree: Worktree, removing: boolean): string | null {
	return removing ? BEING_REMOVED_REASON : worktree.pathExists ? null : REBASE_FOLDER_MISSING;
}

/**
 * The dialog choosing an entry opens, with the same `pull` the menu was drawn
 * with. Pull opens the row's Pull, which the store runs at once when the Pull
 * setting skips the dialog. Null for a disabled entry, which does nothing,
 * and for the folder's entries, which open no dialog.
 */
export function workspaceMenuChoice(repository: string, worktree: Worktree, id: WorkspaceMenuItemId, removing = false, pull: SyncMenuEntry | null = null, merge?: MergeEntry): DialogRequest | null {
	const item = workspaceMenuItems(worktree, removing, pull, merge).find(candidate => candidate.id === id);
	if (!item || item.disabled || isFolderActionId(item.id)) return null;
	switch (item.id) {
		case "rebase":
			return { kind: "rebase-worktree", repository, worktree: worktree.id };
		case "merge":
			return { kind: "merge-worktree", repository, worktree: worktree.id };
		case "pull":
			return { kind: "sync-action", action: "pull", repository, worktree: worktree.id };
		case "start-workflow":
			return { kind: "start-workflow", repository, worktree: worktree.id };
		case "done":
			return { kind: "done-worktree", repository, worktree: worktree.id };
	}
}

/** The More button's name, as the repository header's More is named. */
export function describeWorkspaceMore(worktree: Worktree): string {
	return `More for ${worktreeLabel(worktree)}`;
}

/** The name of the More menu, for assistive technology. */
export function describeWorkspaceMenu(worktree: Worktree): string {
	return `Actions for ${worktreeLabel(worktree)}`;
}

/**
 * Which entry a key on the More button opens the menu on: Down the first, Up
 * the last. Enter and Space press the button, which opens it on the first.
 */
export function workspaceMoreKeyOpens(key: string): "first" | "last" | null {
	if (key === "ArrowDown") return "first";
	if (key === "ArrowUp") return "last";
	return null;
}

/** The quiet label after the worktree's name: only a primary checkout has one. */
export function workspaceKindLabel(worktree: Worktree): string | null {
	return worktree.primary ? "Primary checkout" : null;
}
