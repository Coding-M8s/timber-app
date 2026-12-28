import type { TreeRow } from "./file-tree";
import type { QuickOpenRow } from "./find-files";

/**
 * The files of the list a file was opened from, as that list was drawn (issues 915 and 1419), for Previous and Next on
 * the phone's File screen and in the window's file tab. Captured when the file opens, so the list changing afterwards
 * does not move the steps. Pure.
 */

/** A file to open, and the line to open it at, or null. */
export interface OpenTarget {
	path: string;
	line: number | null;
}

/** The list a file was opened from, and the path it is listed under there (a link that leads out shows another). */
export interface ListedFrom {
	order: readonly OpenTarget[];
	path: string;
}

/** The file on the phone's File screen and the files of its list. */
export interface Opened extends OpenTarget {
	order: readonly OpenTarget[];
}

/** The tree's files as drawn: every row that is not a folder, in order. A link is a row that opens. */
export const treeOrder = (rows: readonly TreeRow[]): OpenTarget[] =>
	rows.flatMap(row => row.kind === "entry" && row.entry.kind !== "folder" ? [{ path: row.entry.path, line: null }] : []);

/** The files a search by name lists, in the order drawn. */
export const nameOrder = (rows: readonly Pick<QuickOpenRow, "path">[]): OpenTarget[] => rows.map(row => ({ path: row.path, line: null }));

/** The files of the text results, in the order each first appears, each at its first matching line. */
export function textOrder(rows: readonly { path: string; line: number }[]): OpenTarget[] {
	const first = new Map<string, number>();
	for (const row of rows) if (!first.has(row.path)) first.set(row.path, row.line);
	return [...first].map(([path, line]) => ({ path, line }));
}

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
