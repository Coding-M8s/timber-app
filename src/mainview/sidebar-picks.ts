import type { Worktree } from "../shared/model";
import { BEING_REMOVED_REASON, DONE_PRIMARY_NOTE } from "./done-format";
import { worktreeLabel } from "./format";
import type { SnoozeEntry, WorktreeMenuItem, WorktreeMenuItemId } from "./worktree-menu-format";

/**
 * Picked worktrees (issue 849): rows gathered with Ctrl-click (Cmd-click on
 * macOS) and Shift-click in one repository, for Snooze, Wake, or Done on all
 * of them at once. Pure, so it can be tested without a window. The selected
 * worktree, the one shown, is another thing: picking never changes it.
 */

/** The picked rows of one repository, by registered path, and the row a Shift-click ranges from. */
export interface Picks {
	repository: string;
	paths: readonly string[];
	anchor: string | null;
}

/** What a modified click or key does to the picks: toggle one row, or pick a range from the anchor. */
export type PickMode = "toggle" | "range";

/** The keys a row picks with, as `aria-keyshortcuts` says them. */
export const PICK_SHORTCUTS = (mac: boolean) => `${mac ? "Meta" : "Control"}+Enter Shift+Enter Delete`;

/**
 * How a click or Enter picks, or null for a plain one, which selects. Cmd on
 * macOS, where Ctrl-click is a right-click, and Ctrl elsewhere.
 */
export function pickModeOf(event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }, mac: boolean): PickMode | null {
	if (event.altKey) return null;
	if (event.shiftKey) return "range";
	return (mac ? event.metaKey : event.ctrlKey) ? "toggle" : null;
}

/**
 * Pick or unpick one row. A row of another repository starts the picks
 * afresh there. The row becomes the anchor. Null once nothing is picked.
 */
export function togglePick(picks: Picks | null, repository: string, path: string): Picks | null {
	const same = picks?.repository === repository ? picks.paths : [];
	const paths = same.includes(path) ? same.filter(candidate => candidate !== path) : [...same, path];
	return paths.length === 0 ? null : { repository, paths, anchor: path };
}

/**
 * Pick the rows from the anchor to this one, in the order drawn (`order`),
 * in place of the rows picked before, as a file manager does. With no anchor
 * in sight, or in another repository, only this row is picked and becomes
 * the anchor.
 */
export function rangePick(picks: Picks | null, repository: string, path: string, order: readonly string[]): Picks {
	const anchor = picks?.repository === repository ? picks.anchor : null;
	const from = anchor === null ? -1 : order.indexOf(anchor);
	const to = order.indexOf(path);
	if (from < 0 || to < 0) return { repository, paths: [path], anchor: path };
	return { repository, paths: order.slice(Math.min(from, to), Math.max(from, to) + 1), anchor };
}

/** The picks after a modified click or key on a row. */
export function pickedAfter(picks: Picks | null, repository: string, path: string, mode: PickMode, order: readonly string[]): Picks | null {
	return mode === "toggle" ? togglePick(picks, repository, path) : rangePick(picks, repository, path, order);
}

/** The picked rows of this repository that are drawn, in the order drawn. A row hidden by the filter or a folded list is not acted on. */
export function pickedInOrder(picks: Picks | null, repository: string, order: readonly string[]): string[] {
	if (picks?.repository !== repository) return [];
	const picked = new Set(picks.paths);
	return order.filter(path => picked.has(path));
}

/** What a key on a row does: Delete alone asks to remove, Ctrl+Enter (Cmd+Enter on macOS) and Shift+Enter pick. Null for any other key. */
export function rowPickKey(event: { key: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }, mac: boolean): { kind: "delete" } | { kind: "pick"; mode: PickMode } | null {
	const modified = event.altKey || event.ctrlKey || event.metaKey || event.shiftKey;
	if (event.key === "Delete") return modified ? null : { kind: "delete" };
	const mode = event.key === "Enter" ? pickModeOf(event, mac) : null;
	return mode === null ? null : { kind: "pick", mode };
}

/** What a key on a row runs, from the row's handlers, or null when the key is not one of these (`rowPickKey`). */
export function rowKeyHandler(event: Parameters<typeof rowPickKey>[0], mac: boolean, on: { pick: (mode: PickMode) => void; remove: () => void }): (() => void) | null {
	const key = rowPickKey(event, mac);
	if (key === null) return null;
	return key.kind === "delete" ? on.remove : () => on.pick(key.mode);
}

/**
 * What the Delete key on a row is about. While rows of the repository are
 * picked it is about them, wherever the keyboard is: several open their one
 * confirm, or say why Done is off for them; one opens its own Done dialog.
 * With none picked it is the row's own Done.
 */
export function deleteKeyTarget(rows: readonly PickedRow[]): { kind: "row" } | { kind: "one"; worktree: Worktree } | { kind: "picked" } | { kind: "refused"; note: string } {
	if (rows.length === 0) return { kind: "row" };
	if (rows.length === 1) return { kind: "one", worktree: rows[0]!.worktree };
	const done = pickedMenuItems(rows).find(item => item.id === "done");
	return done?.disabled ? { kind: "refused", note: done.note ?? "" } : { kind: "picked" };
}

/** Do what the Delete key is about (`deleteKeyTarget`), with the handler for each case. */
export function runDeleteKey(rows: readonly PickedRow[], on: { row: () => void; one: (worktree: Worktree) => void; picked: () => void; refused: (note: string) => void }): void {
	const target = deleteKeyTarget(rows);
	switch (target.kind) {
		case "row": return on.row();
		case "one": return on.one(target.worktree);
		case "picked": return on.picked();
		case "refused": return on.refused(target.note);
	}
}

/** Said in a picked row's description, so it is not told by its look alone. */
export const PICKED_DESCRIPTION = "Picked.";

const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** The line above a repository's rows while some are picked, which says how many and what to do with them. */
export function describePicks(count: number): string {
	return `${counted(count, "worktree")} picked. Right-click one for what to do with all, Delete removes them, Escape clears.`;
}

/** The name of the menu of picked rows, for assistive technology. */
export function describePickedMenu(count: number): string {
	return `Actions for ${counted(count, "picked worktree")}`;
}

/** What the menu of picked rows needs to know of each. */
export interface PickedRow {
	worktree: Worktree;
	/** As the row's own menu has it (`snoozeEntry`). */
	snooze: SnoozeEntry;
	/** Whether Timber is removing it, or waits to. */
	removing: boolean;
}

/** The first reason among the rows, named with its row, or null when every row passes. */
function firstReason(rows: readonly PickedRow[], reason: (row: PickedRow) => string | null): string | null {
	for (const row of rows) {
		const why = reason(row);
		if (why !== null) return `${worktreeLabel(row.worktree)}: ${why}`;
	}
	return null;
}

const entry = (id: WorktreeMenuItemId, label: string, note: string | null, description: string): WorktreeMenuItem => ({ id, label, disabled: note !== null, note, description: note === null ? description : null });

/** Why Done cannot run on a picked row, or null when it can. */
export function pickedDoneReason(row: Pick<PickedRow, "worktree" | "removing">): string | null {
	if (row.worktree.primary) return DONE_PRIMARY_NOTE;
	return row.removing ? BEING_REMOVED_REASON : null;
}

/**
 * The menu of picked rows: Snooze, Wake, and Done, each on only when it is
 * for every picked row, and otherwise off with the first row's reason. Each
 * opens one confirm for all of them.
 */
export function pickedMenuItems(rows: readonly PickedRow[]): WorktreeMenuItem[] {
	const count = counted(rows.length, "worktree");
	return [
		entry("snooze", "Snooze", firstReason(rows, row => row.snooze.snoozed ? "It is snoozed already." : row.snooze.note), `Put every session of the ${count} to sleep to free memory, after one confirm.`),
		entry("wake", "Wake", firstReason(rows, row => row.snooze.snoozed ? null : "It is not snoozed."), `Start every sleeping session of the ${count} again, after one confirm.`),
		entry("done", "Done", firstReason(rows, pickedDoneReason), `Remove the ${count} after a preview of each, in one confirm. The Delete key does the same.`),
	];
}

/** What a picked action does to each worktree. */
export type PickedAction = "snooze" | "wake" | "done";

/** The action an entry of the picked menu stands for, when it is on; null otherwise. */
export function pickedMenuAction(rows: readonly PickedRow[], id: WorktreeMenuItemId): PickedAction | null {
	const item = pickedMenuItems(rows).find(candidate => candidate.id === id);
	if (!item || item.disabled) return null;
	return id === "snooze" || id === "wake" || id === "done" ? id : null;
}

/** The title of the confirm for Snooze or Wake. */
export function describeSleepConfirmTitle(action: "snooze" | "wake", count: number, repository: string): string {
	return `${action === "snooze" ? "Snooze" : "Wake"} ${counted(count, "worktree")} in ${repository}?`;
}

/** The confirm's button for Snooze or Wake. */
export function describeSleepSubmit(action: "snooze" | "wake", count: number): string {
	return `${action === "snooze" ? "Snooze" : "Wake"} ${counted(count, "worktree")}`;
}

/** What one row of the Snooze or Wake confirm says will happen to it. */
export function describeSleepEffect(action: "snooze" | "wake", sessions: number): string {
	if (action === "wake") return sessions === 0 ? "Nothing sleeps in it; it is marked awake." : `${counted(sessions, "sleeping session")} start${sessions === 1 ? "s" : ""} again, each in its conversation.`;
	return sessions === 0 ? "Nothing runs in it; it is marked snoozed." : `${counted(sessions, "running session")} ${sessions === 1 ? "goes" : "go"} to sleep. What ${sessions === 1 ? "it" : "they"} printed is not kept.`;
}

/** The title of the Done confirm: "Delete anyway?" when a ticked row would lose files or commits, as the single Done dialog says. */
export function describePickedDoneHeading(count: number, repository: string, losing: boolean): { title: string; cancelLabel: string } {
	if (losing) return { title: "Delete anyway?", cancelLabel: "Keep" };
	return { title: count === 0 ? `Remove picked worktrees from ${repository}?` : `Remove ${counted(count, "worktree")} from ${repository}?`, cancelLabel: "Cancel" };
}

/** The label of the choice that adds the agent worktrees nested under the picked rows (issue 503). */
export function describeNestedChoice(count: number): string {
	return `Include the ${counted(count, "agent worktree")} nested under them`;
}

/** Said under the rows when more were picked than one confirm previews. */
export function describePickedOverLimit(limit: number): string {
	return `Only ${limit} worktrees are previewed at a time. Pick the rest again once these are done.`;
}

/** The names of worktrees, joined for a sentence. */
function names(labels: readonly string[]): string {
	if (labels.length <= 1) return labels.join("");
	return `${labels.slice(0, -1).join(", ")} and ${labels[labels.length - 1]}`;
}

/** The words of each action's toast: what it did, and what a worktree it did not do was not. */
const ENDED_WORDS: Record<PickedAction, { past: string; not: string }> = {
	done: { past: "Removed", not: "removed" },
	snooze: { past: "Snoozed", not: "snoozed" },
	wake: { past: "Woke", not: "woken" },
};

/**
 * The toast once a picked action ended: how many it did, and every worktree
 * it did not, by name.
 */
export function describePickedEnded(action: PickedAction, repository: string, worked: number, failed: readonly string[]): string {
	const { past, not } = ENDED_WORDS[action];
	const total = worked + failed.length;
	if (failed.length === 0) return `${past} ${counted(worked, "worktree")} in ${repository}.`;
	const head = worked === 0 ? `None of ${counted(total, "worktree")} in ${repository} was ${not}.` : `${past} ${worked} of ${counted(total, "worktree")} in ${repository}.`;
	return `${head} Not ${not}: ${names(failed)}.`;
}
