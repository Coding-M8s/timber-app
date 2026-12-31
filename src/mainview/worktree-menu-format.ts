import type { Repository, Worktree } from "../shared/model";
import type { PullRequestList } from "../shared/pull-requests";
import { menuIndexAfterKey } from "./agent-format";
import { CLEAN_UP_LABEL, CLEAN_UP_TITLE, GROUP_CLEAN_UP_TITLE, cleanUpUnavailableReason, groupCleanUpUnavailableReason } from "./clean-up-format";
import { BEING_REMOVED_REASON, DONE_CONTROL_TITLE, DONE_PRIMARY_NOTE } from "./done-format";
import { worktreeLabel } from "./format";
import { ADOPT_LABEL, adoptHint } from "./adopt-format";
import { notFromTimber } from "../shared/worktree-origin";
import { RUN_SETUP_LABEL, runSetupHint, setsUp } from "./setup-format";
import { type Tag, type TagColor, tagOf } from "../shared/worktree-tags";
import type { DialogRequest } from "./store/state";
import { type SyncActionKind, isSyncActionKind } from "../shared/sync-actions";
import { type FolderActionId, folderMenuEntries, isFolderActionId } from "./folder-actions-format";
import type { MergeEntry } from "./merge-format";
import { windowFileManager } from "./platform";
import { ASKING_SYNC, type SyncMenuEntry, type SyncOptions, syncMenuEntries } from "./sync-action-format";
import { MERGE_CONTROL_TITLE, REBASE_CONTROL_TITLE } from "./rebase-format";
import { START_WORKFLOW_LABEL, folderWorkReason, rebaseReason, startWorkflowHint } from "./workspace-actions-format";

/**
 * Words and rules for the menu a worktree row opens on a right-click or from
 * the keyboard, and for the one a repository's header opens the same way.
 * Pure but for the file manager's name, read from `navigator.platform`, so
 * they can be tested without a window. A row's menu holds Rebase (or Pull
 * in its place, as More has), Merge in, the sync actions that apply to its branch,
 * such as Pull, the folder's entries, such as Copy path, Run setup, Start
 * workflow, then Done; a
 * header's holds only Clean up merged.
 */

/** The keys that open a focused row's menu, as `aria-keyshortcuts` says them. */
export const WORKTREE_MENU_SHORTCUTS = "Shift+F10 ContextMenu";

/**
 * Done and "sync:" with a sync action are a worktree row's entries, Clean up
 * merged a repository header's; "insert-chop:" and a chop's name are of a
 * session chip's menu (see ./chop-format.ts).
 */
export type WorktreeMenuItemId = FolderActionId | "adopt" | "pin" | "unpin" | "rebase" | "merge" | "done" | "run-setup" | "start-workflow" | "snooze" | "wake" | "sleep" | `sync:${SyncActionKind}` | "clean-up-merged" | `insert-chop:${string}` | "tag" | `tag:${string}` | `tiling:${string}`; // `tiling:` entries of a tab menu or pane menu

/** One entry of a row's menu. A disabled entry says why in `note`, shown under it, and a Push that runs at once shows its command there. */
export interface WorktreeMenuItem {
	id: WorktreeMenuItemId;
	label: string;
	disabled: boolean;
	note: string | null;
	/**
	 * What the entry does, for assistive technology, or null. A disabled
	 * entry's note says why instead. Menu entries have no tooltip: it would
	 * cover the menu.
	 */
	description: string | null;
	/** A tag color shown before the label (issue 409), or "none" for an empty mark, as No color has. Its words are the label. */
	swatch?: TagColor | "none";
	/** Set for an entry of a choice of one, such as a tag: whether it is the one chosen now. */
	checked?: boolean;
	/** Set for an entry that is on or off by itself, as a filter of the sidebar's menu is (issue 848): `checked` says which. */
	checkbox?: boolean;
	/** The entries of the menu this entry opens beside it, such as the tags of Tag. Choosing the entry itself only opens it. */
	submenu?: { label: string; items: readonly WorktreeMenuItem[] };
	/** Set for an entry the menu draws a line after, setting it apart from the usual entries, as Set up with Timber. */
	separatorAfter?: boolean;
}

/**
 * The entries of a worktree's menu: Rebase, as in the workspace header's
 * More (issue 758), then each sync action that applies to its branch, such
 * as Pull, then Copy path, Show in the file manager, and Open terminal here
 * (see ./folder-actions-format.ts), then Done. `pull` is the Pull that takes
 * Rebase's place, from `pullInsteadOfRebase`, as More is given it: then
 * there is no Rebase, and Pull is listed once, first. A sync action that
 * does not apply is not listed, and while Timber removes the worktree one
 * that does is off. As in the workspace header, Done is never offered for a
 * primary checkout, nor while Timber removes the worktree. `pinned` says
 * whether the row is pinned, for Pin or Unpin before Tag (issue 848); left
 * out, as for an arena's attempt or an agent worktree, neither is offered.
 * `merge` is Merge in's entry (`mergeEntry` in ./merge-format.ts), listed
 * below Rebase, or below the Pull in its place.
 */
export function worktreeMenuItems(worktree: Worktree, removing = false, options: SyncOptions = ASKING_SYNC, tags?: { tags: readonly Tag[]; current: string }, snooze?: SnoozeEntry, pull: SyncMenuEntry | null = null, pinned?: boolean, merge?: MergeEntry): WorktreeMenuItem[] {
	const reason = worktree.primary ? DONE_PRIMARY_NOTE : removing ? BEING_REMOVED_REASON : null;
	const listed = syncMenuEntries(worktree, options).filter(entry => pull === null || entry.action !== "pull");
	const sync = listed.map(entry => syncMenuItem(entry, removing));
	const first = pull === null ? rebaseMenuItem(worktree, removing) : syncMenuItem(pull, removing);
	// Tag, before Done, when the tags are known: a worktree's own label, so it is offered while Timber removes it too.
	const tag: WorktreeMenuItem[] = tags === undefined ? [] : [{
		id: "tag",
		label: "Tag",
		disabled: false,
		note: null,
		description: `Choose the tag of ${worktreeLabel(worktree)}. It is ${tagOf(tags.tags, tags.current).name} now.`,
		submenu: { label: `Tag of ${worktreeLabel(worktree)}`, items: tagMenuItems(tags.tags, tags.current) },
	}];
	const setup = setsUp(worktree) ? [runSetupMenuItem(worktree, removing)] : [];
	const folder = folderMenuEntries(worktree, removing, windowFileManager());
	const mergeIn = merge === undefined ? [] : [mergeMenuItem(merge)];
	return [...adoptMenuItems(worktree, removing), first, ...mergeIn, ...sync, ...folder, ...pinMenuItems(worktree, pinned), ...tag, ...setup, startWorkflowMenuItem(worktree, removing), ...snoozeMenuItems(worktree, snooze), { id: "done", label: "Done", disabled: reason !== null, note: reason, description: reason === null ? DONE_CONTROL_TITLE : null }];
}

/**
 * A sync action's entry, such as Pull: off while Timber removes the worktree
 * or it runs there. One that runs a Timber command at once shows the command
 * under it, since a menu entry has no tooltip and its description is not drawn.
 */
function syncMenuItem(entry: SyncMenuEntry, removing: boolean): WorktreeMenuItem {
	const off = removing ? BEING_REMOVED_REASON : entry.busyReason;
	const shown = entry.command === null ? null : `Pushes now, without asking first. Runs ${entry.command}`;
	return { id: `sync:${entry.action}`, label: entry.label, disabled: off !== null, note: off ?? shown, description: off === null ? entry.title : null };
}

/** Rebase, which opens the dialog that shows the Timber command. Off when More's is (`rebaseReason`). */
function rebaseMenuItem(worktree: Worktree, removing: boolean): WorktreeMenuItem {
	const off = rebaseReason(worktree, removing);
	return { id: "rebase", label: "Rebase…", disabled: off !== null, note: off, description: off === null ? REBASE_CONTROL_TITLE : null };
}

/** Merge in, which opens the dialog that shows the Timber command (issue 1629). */
function mergeMenuItem({ label, reason }: MergeEntry): WorktreeMenuItem {
	return { id: "merge", label, disabled: reason !== null, note: reason, description: reason === null ? MERGE_CONTROL_TITLE : null };
}

/**
 * Set up with Timber, first and set apart by a line, only for a worktree not
 * created with Timber (issue 324). Off while Timber removes the worktree.
 */
function adoptMenuItems(worktree: Worktree, removing: boolean): WorktreeMenuItem[] {
	if (!notFromTimber(worktree)) return [];
	const off = removing ? BEING_REMOVED_REASON : null;
	return [{ id: "adopt", label: ADOPT_LABEL, disabled: off !== null, note: off, description: off === null ? adoptHint(worktreeLabel(worktree)) : null, separatorAfter: true }];
}

/**
 * Pin, or Unpin on a pinned row (issue 848). A worktree's own place in the
 * list, so it is offered while Timber removes the worktree too.
 */
function pinMenuItems(worktree: Worktree, pinned: boolean | undefined): WorktreeMenuItem[] {
	if (pinned === undefined) return [];
	const name = worktreeLabel(worktree);
	return pinned
		? [{ id: "unpin", label: "Unpin", disabled: false, note: null, description: `Let ${name} go back to its place among the worktrees that are not pinned.` }]
		: [{ id: "pin", label: "Pin", disabled: false, note: null, description: `Keep ${name} first in its repository, with the other pinned worktrees.` }];
}

/** What a pinned row's description starts with (issue 848). */
export const PINNED_DESCRIPTION = "Pinned.";

/** What a snoozed row says, and its description (issue 533). */
export const SNOOZED_WORD = "snoozed";
export const SNOOZED_DESCRIPTION = "Snoozed.";

/** Snoozing in a row's menu (issue 533): whether the worktree is snoozed, and why Snooze is off, or null when it is on. */
export interface SnoozeEntry {
	snoozed: boolean;
	note: string | null;
}

/** Snooze, or Wake on a snoozed worktree, before Done. None when the row offers neither. */
function snoozeMenuItems(worktree: Worktree, snooze: SnoozeEntry | undefined): WorktreeMenuItem[] {
	if (snooze === undefined) return [];
	const name = worktreeLabel(worktree);
	if (snooze.snoozed) return [{ id: "wake", label: "Wake", disabled: false, note: null, description: `Start every sleeping session of ${name} again` }];
	return [{ id: "snooze", label: "Snooze", disabled: snooze.note !== null, note: snooze.note, description: snooze.note === null ? `Put every session of ${name} to sleep to free memory. Start brings each back in its conversation.` : null }];
}

/** The tags as entries of a Tag menu, each with its color and the current one checked. */
export function tagMenuItems(tags: readonly Tag[], current: string): WorktreeMenuItem[] {
	const chosen = tagOf(tags, current).id;
	return tags.map(tag => ({ id: `tag:${tag.id}`, label: tag.name, disabled: false, note: null, description: null, swatch: tag.color, checked: tag.id === chosen }));
}

/** The tag id a Tag menu entry stands for, or null for any other entry. */
export function tagOfMenuItem(id: string): string | null {
	return id.startsWith("tag:") ? id.slice("tag:".length) : null;
}

/**
 * The entries of a repository's menu. Clean up merged is offered only when
 * at least one linked worktree of the repository has a merged pull request.
 */
export function cleanUpMenuItems(repository: Repository, pullRequests: PullRequestList | undefined): WorktreeMenuItem[] {
	const reason = cleanUpUnavailableReason(repository, pullRequests);
	return [{ id: "clean-up-merged", label: CLEAN_UP_LABEL, disabled: reason !== null, note: reason, description: reason === null ? CLEAN_UP_TITLE : null }];
}

/**
 * Clean up merged in a group's menu (issue 690), for the repositories in it
 * and its subgroups at any depth: enabled once one of them can run it.
 */
export function groupCleanUpMenuItem(repositories: readonly Repository[], pullRequests: Readonly<Record<string, PullRequestList | undefined>>): WorktreeMenuItem {
	const reason = groupCleanUpUnavailableReason(repositories, pullRequests);
	return { id: "clean-up-merged", label: CLEAN_UP_LABEL, disabled: reason !== null, note: reason, description: reason === null ? GROUP_CLEAN_UP_TITLE : null };
}

/** The dialog choosing an entry of a repository's menu opens. Null for a disabled entry, which does nothing. */
export function repositoryMenuChoice(repository: Repository, pullRequests: PullRequestList | undefined, id: WorktreeMenuItemId): DialogRequest | null {
	const item = cleanUpMenuItems(repository, pullRequests).find(candidate => candidate.id === id);
	if (!item || item.disabled) return null;
	return { kind: "clean-up-merged", repository: repository.path };
}

/** Run setup, which opens a dialog that shows the command (issue 527). Off while Timber removes the worktree or its folder is missing. */
function runSetupMenuItem(worktree: Worktree, removing: boolean): WorktreeMenuItem {
	const off = folderWorkReason(worktree, removing);
	return { id: "run-setup", label: RUN_SETUP_LABEL, disabled: off !== null, note: off, description: off === null ? runSetupHint(worktreeLabel(worktree)) : null };
}

/** Start workflow, which opens a dialog that shows the commands (issue 1415). Off as Run setup is, and offered on a primary checkout too. */
function startWorkflowMenuItem(worktree: Worktree, removing: boolean): WorktreeMenuItem {
	const off = folderWorkReason(worktree, removing);
	return { id: "start-workflow", label: START_WORKFLOW_LABEL, disabled: off !== null, note: off, description: off === null ? startWorkflowHint(worktreeLabel(worktree)) : null };
}

/** The name of a worktree's menu, for assistive technology. */
export function describeWorktreeMenu(worktree: Worktree): string {
	return `Actions for ${worktreeLabel(worktree)}`;
}

/**
 * The dialog choosing an entry opens, for the row's own worktree and never
 * the selected one, with the same `pull` the menu was drawn with. Null for a
 * disabled entry, which does nothing.
 */
export function worktreeMenuChoice(repository: string, worktree: Worktree, id: WorktreeMenuItemId, removing = false, options: SyncOptions = ASKING_SYNC, pull: SyncMenuEntry | null = null, merge?: MergeEntry): DialogRequest | null {
	const item = worktreeMenuItems(worktree, removing, options, undefined, undefined, pull, undefined, merge).find(candidate => candidate.id === id);
	// Tag and its entries open no dialog: the row sets the tag itself. Nor do the folder's entries, which act at once.
	if (!item || item.disabled || item.submenu !== undefined || isFolderActionId(item.id)) return null;
	if (item.id.startsWith("sync:")) {
		const action = item.id.slice("sync:".length);
		return isSyncActionKind(action) ? { kind: "sync-action", action, repository, worktree: worktree.id } : null;
	}
	if (item.id === "rebase") return { kind: "rebase-worktree", repository, worktree: worktree.id };
	if (item.id === "merge") return { kind: "merge-worktree", repository, worktree: worktree.id };
	if (item.id === "adopt") return { kind: "adopt-worktree", repository, worktree: worktree.id };
	if (item.id === "run-setup") return { kind: "run-setup", repository, worktree: worktree.id };
	if (item.id === "start-workflow") return { kind: "start-workflow", repository, worktree: worktree.id };
	return { kind: "done-worktree", repository, worktree: worktree.id };
}

/** The menu of a row that is open, and where. */
export interface OpenRowMenu<Of extends { name: string }> {
	row: Of;
	at: { left: number; top: number };
	/** Opened under its button, by a key or a press on it, and not at the pointer. */
	underButton: boolean;
}

/**
 * The menu to show when a row asks for its own: at the pointer, or under its
 * button when `at` is null. A browser may follow Shift+F10 with a contextmenu
 * event on the same row; the menu the key opened stays where it is.
 */
export function openRowMenu<Of extends { name: string }>(now: OpenRowMenu<Of> | null, row: Of, at: OpenRowMenu<Of>["at"] | null, button: OpenRowMenu<Of>["at"]): OpenRowMenu<Of> {
	if (at === null) return { row, at: button, underButton: true };
	return now?.underButton && now.row.name === row.name ? now : { row, at, underButton: false };
}

/** Whether a key opens a focused row's menu: the context menu key, or Shift+F10. */
export function opensWorktreeMenu(event: { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean {
	if (event.altKey || event.ctrlKey || event.metaKey) return false;
	return event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey);
}

/**
 * What a key does in an open menu of `count` entries with entry `index`
 * focused: move to another entry, close and give the keyboard back to the
 * row (Escape, and Tab, so Tab and Shift+Tab move on from the row), or
 * nothing the menu handles. Escape and the moves stop the browser's own use
 * of the key; Tab keeps it.
 */
export type WorktreeMenuKeyAction =
	| { kind: "move"; index: number }
	| { kind: "close"; preventDefault: boolean }
	/** Open the focused entry's menu beside it, with the keyboard in it. */
	| { kind: "open" }
	/** Close this menu, opened beside an entry, and give the keyboard back to that entry. */
	| { kind: "back" }
	| null;

/**
 * `place` says whether the focused entry opens a menu beside it, where Right
 * opens it, and whether this is such a menu, where Left and Escape go back.
 * Right and Left keep to these meanings when the menus open the other way.
 */
export function worktreeMenuKeyAction(count: number, index: number, key: string, place: { opens?: boolean; inner?: boolean } = {}): WorktreeMenuKeyAction {
	if (place.inner && (key === "ArrowLeft" || key === "Escape")) return { kind: "back" };
	if (place.opens && key === "ArrowRight") return { kind: "open" };
	const next = menuIndexAfterKey(count, index, key);
	if (next !== null) return { kind: "move", index: next };
	if (key === "Escape") return { kind: "close", preventDefault: true };
	if (key === "Tab") return { kind: "close", preventDefault: false };
	return null;
}

interface Size {
	width: number;
	height: number;
}

/** The space kept between a menu and the window's edges, in pixels. */
const EDGE = 4;

/**
 * Where a menu asked for at `point` goes so it stays inside the window: moved
 * left or up just enough, and never past the top left corner.
 */
export function placeMenu(point: { left: number; top: number }, menu: Size, window: Size): { left: number; top: number } {
	const left = Math.max(EDGE, Math.min(point.left, window.width - menu.width - EDGE));
	const top = Math.max(EDGE, Math.min(point.top, window.height - menu.height - EDGE));
	return { left, top };
}
