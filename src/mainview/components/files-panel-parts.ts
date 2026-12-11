import type { FolderEntry } from "../../shared/worktree-folders";
import { type RowMark, type TreeMarks, describeRowMark, rowMark } from "../file-marks";
import type { TreeRow } from "../file-tree";

/**
 * What one entry row of the file explorer says about itself, worked out from
 * the entry alone. Pure, so the rows can be tested without a window.
 */
export interface TreeEntryLook {
	className: string;
	title: string;
	/** Ignored and its Git status in words, or undefined when it has neither. */
	description: string | undefined;
	/** "true" on the file open in the File tab. */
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

/** Whether a key comes with Alt, Ctrl, or Cmd, which the tree leaves to others. */
export function hasTreeModifier(event: { altKey: boolean; ctrlKey: boolean; metaKey: boolean }): boolean {
	return event.altKey || event.ctrlKey || event.metaKey;
}
