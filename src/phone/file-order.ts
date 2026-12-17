import type { TreeRow } from "../mainview/file-tree";
import type { QuickOpenRow } from "../mainview/find-files";
import type { MatchGroup } from "./text-results";

/**
 * The files of the list a file was opened from, as that list was drawn (issue 915), for the File screen's Previous and
 * Next. Captured when the file opens, so the list changing behind the screen does not move the steps. Pure.
 */

/** A file to open, and the line to open it at, or null. */
export interface OpenTarget {
	path: string;
	line: number | null;
}

/** The file on the File screen and the files of its list. */
export interface Opened extends OpenTarget {
	order: readonly OpenTarget[];
}

/** The tree's files as drawn: every row that is not a folder, in order. A link is a row that opens. */
export const treeOrder = (rows: readonly TreeRow[]): OpenTarget[] =>
	rows.flatMap(row => row.kind === "entry" && row.entry.kind !== "folder" ? [{ path: row.entry.path, line: null }] : []);

/** The files a search by name lists, in the order drawn. */
export const nameOrder = (rows: readonly Pick<QuickOpenRow, "path">[]): OpenTarget[] => rows.map(row => ({ path: row.path, line: null }));

/** The files of the text results, each at its first matching line. */
export const textOrder = (groups: readonly MatchGroup[]): OpenTarget[] =>
	groups.map(group => ({ path: group.path, line: group.lines[0]?.line ?? null }));

export interface FileSteps {
	previous: OpenTarget | null;
	next: OpenTarget | null;
	position: number;
	total: number;
}

/** Where `path` is among the files it was opened from, or null when there is nothing to step to. The list does not go round. */
export function fileSteps(order: readonly OpenTarget[], path: string): FileSteps | null {
	const index = order.findIndex(each => each.path === path);
	if (index < 0 || order.length < 2) return null;
	return { previous: order[index - 1] ?? null, next: order[index + 1] ?? null, position: index + 1, total: order.length };
}
