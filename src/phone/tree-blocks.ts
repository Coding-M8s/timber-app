import type { TreeRow } from "../mainview/file-tree";

/**
 * How the Files tree draws 20,000 rows without freezing the page (issue 915), as the File screen does for lines
 * (src/phone/file-blocks.ts): the rows are cut into fixed blocks, and only the blocks near what is on screen hold
 * rows. An entry row is exactly 44px, so a stretch of blocks that is far away is one placeholder of its rows times 44.
 * A block that holds a note is always drawn, since a note can wrap and be taller, so every placeholder's height is
 * exact. Pure, so it is tested without a page.
 */

/** The height of an entry row in pixels. A note is this tall at least. */
export const TREE_ROW = 44;
/** Rows in one block, except perhaps the last. */
export const BLOCK_ROWS = 50;
/** The height of a block of entries. */
export const BLOCK_PIXELS = BLOCK_ROWS * TREE_ROW;

const blockOf = (index: number): number => Math.floor(index / BLOCK_ROWS);

/** The blocks that hold at least one note: those are always drawn, since their height is not known. */
export function noteBlocks(rows: readonly TreeRow[]): ReadonlySet<number> {
	const blocks = new Set<number>();
	rows.forEach((row, index) => {
		if (row.kind === "note") blocks.add(blockOf(index));
	});
	return blocks;
}

/** Where a row starts in the tree, assuming every row above it is 44px: a note that wraps makes the real place a little lower. */
export const rowTop = (index: number): number => index * TREE_ROW;

/** A stretch of rows to draw, or a placeholder standing in for the rows `from` to `to` (past the last) with their height. */
export type TreePiece = { kind: "rows"; from: number; to: number } | { kind: "gap"; from: number; to: number; height: number };

/** Whether a block is drawn: near the view (one more on each side), holding a note, or holding the focused row. */
function blockDrawn(blocks: number, notes: ReadonlySet<number>, view: { top: number; height: number }, focused: number | null, count: number): (block: number) => boolean {
	const at = (pixels: number) => Math.min(blocks - 1, Math.max(0, Math.floor(pixels / BLOCK_PIXELS)));
	const first = Math.max(0, at(view.top) - 1);
	const last = Math.min(blocks - 1, at(view.top + view.height) + 1);
	const focusedBlock = focused === null || focused < 0 || focused >= count ? null : blockOf(focused);
	return block => (block >= first && block <= last) || notes.has(block) || block === focusedBlock;
}

/**
 * What to draw for `count` rows: the blocks the view (`top` to `top + height` pixels, from the tree's own top) touches
 * and one more on each side, so a quick scroll shows rows at once, the blocks with a note, and the block of the row
 * with keyboard focus (`focused`, an index, or null) so it is not removed from under the focus. Consecutive blocks are
 * one piece, a stretch of rows or a gap. No rows, no pieces.
 */
export function drawPlan(count: number, notes: ReadonlySet<number>, view: { top: number; height: number }, focused: number | null): TreePiece[] {
	const blocks = Math.ceil(count / BLOCK_ROWS);
	const drawn = blockDrawn(blocks, notes, view, focused, count);
	const pieces: TreePiece[] = [];
	for (let block = 0; block < blocks; block++) {
		const to = Math.min(count, (block + 1) * BLOCK_ROWS);
		const kind = drawn(block) ? "rows" : "gap";
		const previous = pieces.at(-1);
		if (previous?.kind === kind) extend(previous, to);
		else pieces.push(startPiece(kind, block * BLOCK_ROWS, to));
	}
	return pieces;
}

const startPiece = (kind: TreePiece["kind"], from: number, to: number): TreePiece => kind === "rows" ? { kind, from, to } : { kind, from, to, height: (to - from) * TREE_ROW };

/** Makes a piece reach to `to`, a gap taking the height of the rows it now stands in for. */
function extend(piece: TreePiece, to: number): void {
	piece.to = to;
	if (piece.kind === "gap") piece.height = (to - piece.from) * TREE_ROW;
}

/**
 * The scroll place that brings a row into view: the same place when the row is in it, the row's top when it is above,
 * and the place that puts its foot at the view's foot when it is below. `row` is the row's top in the pane.
 */
export function placeToShow(row: number, scrollTop: number, viewHeight: number): number {
	if (row < scrollTop) return row;
	if (row + TREE_ROW > scrollTop + viewHeight) return row + TREE_ROW - viewHeight;
	return scrollTop;
}
