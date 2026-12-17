import type { TreeRow } from "../mainview/file-tree";

/**
 * Where the phone's tree is, for the bar over it (issue 915): which folder's path it shows while the tree
 * scrolls. Pure, on the rows of the shared tree model (`treeRows`) and the scroll place, so it is tested without a
 * page.
 */

/**
 * The folder row `index` is in: the path of the nearest row before it that is one level up, or "" for the worktree's
 * own. A row's id is not read, since a note's names its folder only as `what:folder`.
 */
function folderOfRow(rows: readonly TreeRow[], index: number): string {
	const level = rows[index]!.level;
	for (let at = index - 1; at >= 0; at--) {
		const above = rows[at]!;
		if (above.level < level) return above.kind === "entry" ? above.entry.path : "";
	}
	return "";
}

/** Where the rows of an open folder end: the index after its own row and every row under it. */
function endOfFolder(rows: readonly TreeRow[], index: number): number {
	const level = rows[index]!.level;
	let end = index + 1;
	while (end < rows.length && rows[end]!.level > level) end++;
	return end;
}

/**
 * The folder the tree's bar shows, as a path with `/` between folders, or "" for the worktree's own. The rows are
 * `treeRows`' and a row's top is its index times `rowHeight`; the view is `height` tall from `top`.
 *
 * It is `opened`, the folder opened last, while that folder is still open in the rows and its own row or any row
 * under it is in the view, so opening a folder at the foot of the screen names it before it is scrolled to.
 * Otherwise it is the folder the row at the top of the view is in; an open folder's own row counts as that folder.
 */
export function folderInSight(rows: readonly TreeRow[], top: number, height: number, rowHeight: number, opened: string | null): string {
	if (rows.length === 0 || rowHeight <= 0) return "";
	if (opened !== null) {
		const at = rows.findIndex(row => row.kind === "entry" && row.entry.path === opened && row.expanded === true);
		if (at !== -1) {
			// Any part of a row in the view counts: it starts before the view ends and ends after the view starts.
			const first = at * rowHeight;
			const last = endOfFolder(rows, at) * rowHeight;
			if (first < top + height && last > top) return opened;
		}
	}
	const index = Math.min(rows.length - 1, Math.max(0, Math.floor(top / rowHeight)));
	const row = rows[index]!;
	return row.kind === "entry" && row.expanded === true ? row.entry.path : folderOfRow(rows, index);
}
