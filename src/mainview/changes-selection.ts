/**
 * Selecting several files of the Changes list, as VS Code's lists do it:
 * Ctrl+click (Cmd on a Mac) adds a file or takes it out, Shift+click takes
 * the files from the anchor to it. Files are kept by `fileKey`, so a file in
 * both Staged and Unstaged is two. Pure, so it is tested without a window.
 */

import type { FileChange, FileChangeTarget } from "../shared/file-changes";
import { fileIndexAction, fileKey } from "./changes-format";
import { type DiscardStep, discardSteps, fileDiscardable } from "../shared/discard-files";
import { isNestedRepository } from "../shared/nested-repository";

export interface FileSelection {
	/** The selected files' keys, also those the filter hides. Empty while none is selected: then the open file is the marked one, as ever. */
	keys: readonly string[];
	/** Where a range starts: the file last clicked or moved to. Null means the open file. */
	anchor: string | null;
	/** The file whose diff is open, as the selection last saw it. */
	open: string | null;
}

export const NO_SELECTION: FileSelection = { keys: [], anchor: null, open: null };

/** What a click with a modifier does to the selection. */
export type SelectBy = "toggle" | "range";

type Modifiers = Pick<MouseEvent, "shiftKey" | "ctrlKey" | "metaKey">;

/** How a click selects, or null for a plain click, which opens the file. On a Mac, Ctrl+click is the right-click, so Cmd is the key there. */
export function selectBy(event: Modifiers, mac: boolean): SelectBy | null {
	if (event.shiftKey) return "range";
	return (mac ? event.metaKey : event.ctrlKey) ? "toggle" : null;
}

/** The files that stay selected of `keys` when a new range from `anchor` replaces the one around it. */
function outsideRun(order: readonly string[], keys: readonly string[], anchor: number): string[] {
	const selected = (index: number) => index === anchor || keys.includes(order[index]!);
	let first = anchor;
	let last = anchor;
	while (first > 0 && selected(first - 1)) first -= 1;
	while (last < order.length - 1 && selected(last + 1)) last += 1;
	const run = new Set(order.slice(first, last + 1));
	return keys.filter(key => !run.has(key));
}

/** The selection after `key` was clicked with a modifier. `order` is the keys of the files shown, in the list's order. */
export function selectFile(now: FileSelection, order: readonly string[], key: string, by: SelectBy): FileSelection {
	const open = now.open !== null && order.includes(now.open) ? now.open : null;
	if (by === "toggle") {
		// The open file is the one marked while nothing is selected, so it is the first of the selection.
		const from = now.keys.length === 0 && open !== null ? [open] : now.keys;
		return { ...now, keys: from.includes(key) ? from.filter(other => other !== key) : [...from, key], anchor: key };
	}
	const anchor = now.anchor !== null && order.includes(now.anchor) ? now.anchor : (open ?? key);
	const [from, to] = [order.indexOf(anchor), order.indexOf(key)];
	const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
	return { ...now, keys: [...new Set([...outsideRun(order, now.keys, from), ...range])], anchor };
}

/**
 * The selection once the list was read again or another diff opened: a file
 * that left the list, or moved to another group, is no longer selected.
 * `listed` is every file's key, or null while the list is being read. The
 * same object when nothing changed.
 */
export function settleSelection(now: FileSelection, listed: readonly string[] | null, open: string | null): FileSelection {
	const keys = listed === null ? now.keys : now.keys.filter(key => listed.includes(key));
	if (keys.length === now.keys.length && open === now.open) return now;
	return { keys, anchor: open === now.open ? now.anchor : null, open };
}

/** What a key in the list does to the selection: Ctrl+A selects every file shown, Escape selects none, and Shift with a moving key takes the files along. */
export function selectionKey(event: Pick<KeyboardEvent, "key" | "altKey"> & Modifiers, mac: boolean, selecting: boolean): "all" | "clear" | "toggle" | "extend" | null {
	const primary = mac ? event.metaKey : event.ctrlKey;
	if (event.altKey) return null;
	if (primary && !event.shiftKey && event.key.toLowerCase() === "a") return "all";
	// Ctrl on a Mac too: Cmd+Space is the system's there.
	if (event.ctrlKey && !event.shiftKey && event.key === " ") return "toggle";
	if (event.ctrlKey || event.metaKey) return null;
	if (event.key === "Escape") return selecting ? "clear" : null;
	return event.shiftKey && ["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) ? "extend" : null;
}

const holds = (files: readonly FileChange[], file: FileChangeTarget) => files.some(other => fileKey(other) === fileKey(file));

/** The files a row's own button or menu acts on: the selected ones when it is one of them, else its own file alone. */
export const rowFiles = (selected: readonly FileChange[], file: FileChange): readonly FileChange[] => (holds(selected, file) ? selected : [file]);

/** The files a key acts on: the selected ones, wherever the keyboard is, else the file it is on. The first says which action Space does. */
export function keyFiles(selected: readonly FileChange[], file: FileChange): readonly FileChange[] {
	if (selected.length === 0) return [file];
	return holds(selected, file) ? [file, ...selected.filter(other => fileKey(other) !== fileKey(file))] : selected;
}

/** What can be done to some files, and to which of them. Never a nested repository, and no conflict but to mark it resolved. */
export interface FilesActions {
	stage: FileChange[];
	unstage: FileChange[];
	resolve: FileChange[];
	/** A stash takes every file but a nested repository; `whyNoStash` says when it takes none. */
	stash: FileChange[];
	discard: FileChange[];
	/** The discard's commands, one for each group, in the order they run. */
	discardSteps: DiscardStep[];
}

export function filesActions(files: readonly FileChange[], hasCommit: boolean): FilesActions {
	const taking = (label: string) => files.filter(file => fileIndexAction(file)?.label === label);
	const discard = files.filter(file => fileDiscardable(file, hasCommit));
	const stash = files.filter(file => !isNestedRepository(file));
	return { stage: taking("Stage"), unstage: taking("Unstage"), resolve: taking("Mark resolved"), stash, discard, discardSteps: discardSteps(discard, hasCommit) };
}

/** The files of `files` that take the same action as `file`: all that Stage stages, say. */
export function sameAction(files: readonly FileChange[], file: FileChange): FileChange[] {
	const label = fileIndexAction(file)?.label;
	return label === undefined ? [] : files.filter(other => fileIndexAction(other)?.label === label);
}

/** "3 files": how many files an action takes. */
export const countFiles = (count: number) => `${count} ${count === 1 ? "file" : "files"}`;

/** What a screen reader hears as the selection changes. Nothing without one. */
export const describeSelection = (count: number) => (count === 0 ? "" : `${countFiles(count)} selected`);
