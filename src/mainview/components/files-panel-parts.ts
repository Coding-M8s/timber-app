import type { FolderEntry } from "../../shared/worktree-folders";
import { type RowMark, type TreeMarks, describeRowMark, rowMark } from "../file-marks";
import type { TreeRow } from "../file-tree";
import { NEW_FILE_NAME_LABEL } from "../files-panel-format";
import { newFilePath, newFilePathProblem } from "../../shared/new-file";

/**
 * What one entry row of the file explorer says about itself, worked out from
 * the entry alone. Pure, so the rows can be tested without a window.
 */
export interface TreeEntryLook {
	className: string;
	title: string;
	/** Ignored and its Git status in words, or undefined when it has neither. */
	description: string | undefined;
	/** "true" on the file open in a file tab. */
	current: "true" | undefined;
	/** Its Git status: a letter on a changed file, a dot on a folder above changes. */
	mark: RowMark | null;
}

const joined = (parts: readonly string[], between: string) => parts.filter(Boolean).join(between);

export function describeTreeEntry(entry: FolderEntry, marks: TreeMarks | undefined, openPath: string | null): TreeEntryLook {
	const open = entry.path === openPath;
	const mark = rowMark(marks, entry.path, entry.kind === "folder");
	const markWords = mark === null ? "" : describeRowMark(mark);
	const ignored = entry.ignored ? "ignored by Git" : "";
	const description = joined([entry.ignored ? "Ignored" : "", markWords], ", ");
	return {
		className: joined(["files-tree-row", entry.ignored ? "ignored" : "", open ? "current" : ""], " "),
		title: joined([entry.path, entry.kind === "link" ? "a link" : "", ignored, markWords], ", "),
		description: description === "" ? undefined : description,
		current: open ? "true" : undefined,
		mark,
	};
}

/** How far a row at `level` (1 at the top) is indented: 12 pixels a level for 5 levels, then 5, so a deep file keeps room for its name. */
export function treeIndent(level: number): number {
	const depth = level - 1;
	return 8 + Math.min(depth, 5) * 12 + Math.max(0, depth - 5) * 5;
}

/** A row's tab stop, only on the focused row, and its indent by level. */
export function treeRowPlace(row: Pick<TreeRow, "id" | "level">, current: string | null): { tabIndex: number; indent: { paddingInlineStart: string } } {
	return { tabIndex: row.id === current ? 0 : -1, indent: { paddingInlineStart: `${treeIndent(row.level)}px` } };
}

/**
 * The folder the New file box opens in: the selected folder, or the folder
 * of the selected file or link. Selected is the row last clicked or moved
 * to by key; when none shows, the file whose tab shows, whose row is
 * marked current; else the worktree's own folder ("").
 */
export function newFileFolder(rows: readonly TreeRow[], chosen: string | null, openPath: string | null): string {
	const row = rows.find(candidate => candidate.id === chosen);
	if (row?.kind === "entry" && row.entry.kind === "folder") return row.entry.path;
	const file = row?.kind === "entry" ? row.entry.path : openPath;
	const slash = file?.lastIndexOf("/") ?? -1;
	return slash === -1 ? "" : file!.slice(0, slash);
}

/**
 * What the tree's focus does after its rows were drawn: the row to focus,
 * whether the row asked for ahead (`wanted`, as a new file before its
 * folder is read again) was reached and is done, and whether the keyboard
 * follows the focus. A wanted row wins once it shows; otherwise the kept
 * row (`current`, from `keptFocus`) stays, and the keyboard follows it only
 * when the rows changed.
 */
export function focusAfterRows(rowsChanged: boolean, rows: readonly TreeRow[], current: string | null, wanted: string | null): { focus: string | null; reached: boolean; follow: boolean } {
	if (wanted !== null && rows.some(row => row.id === wanted)) return { focus: wanted, reached: true, follow: false };
	return { focus: current, reached: false, follow: rowsChanged && current !== null };
}

/** What a key does in the New file box: Escape cancels, Enter makes the file unless one is being made, and the rest type. */
export function newFileBoxKey(key: string, busy: boolean): "cancel" | "submit" | null {
	if (key === "Escape") return "cancel";
	return key === "Enter" && !busy ? "submit" : null;
}

/** Whether leaving the New file box cancels it: only when it is empty and nothing is being made. */
export const cancelsOnLeave = (name: string, busy: boolean) => name.trim() === "" && !busy;

/** The New file box's name for a screen reader, with the folder it is in. */
export function newFileBoxLabel(folder: string): string {
	return folder === "" ? NEW_FILE_NAME_LABEL : `${NEW_FILE_NAME_LABEL} in ${folder}`;
}

/** The name whose icon the New file box shows: the last part of what is typed, "" before anything is. */
export const newFileIconName = (typed: string) => typed.trim().split("/").pop() ?? "";

/** The path to make from the box, or why not: an empty name is said as one, not as an empty part after the folder. */
export function newFileSubmit(folder: string, typed: string): { path: string } | { problem: string } {
	const path = newFilePath(folder, typed);
	const problem = newFilePathProblem(typed.trim() === "" ? "" : path);
	return problem === null ? { path } : { problem };
}

/** Whether a key comes with Alt, Ctrl, or Cmd, which the tree leaves to others. */
export function hasTreeModifier(event: { altKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean {
	return event.altKey || event.ctrlKey || event.metaKey;
}
