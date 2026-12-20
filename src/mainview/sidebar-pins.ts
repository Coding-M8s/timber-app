import { stepBefore } from "../shared/repository-order";

/**
 * Pinned worktrees (issue 848): a pinned row sits first in its repository,
 * the pinned rows in their saved order (issue 418), then the rest in theirs.
 * A row moves only among the rows of its own block, pinned or not, so a drag
 * or Alt+Up and Alt+Down never pins or unpins it. Pure, so it is tested
 * without a window. The pins are kept in the layout (`pinnedWorktrees`).
 */

/** The rows with the pinned ones first, each block in the order it had. The same array when nothing moves. */
export function pinnedFirst<Row extends { path: string }>(rows: readonly Row[], pins: readonly string[]): readonly Row[] {
	if (pins.length === 0) return rows;
	const pinned = rows.filter(row => pins.includes(row.path));
	if (pinned.length === 0) return rows;
	const ordered = [...pinned, ...rows.filter(row => !pins.includes(row.path))];
	return ordered.every((row, at) => row === rows[at]) ? rows : ordered;
}

/** The paths of the block `path` is in: the pinned ones, or the rest, in the order of `order`. */
export function blockOf(order: readonly string[], pins: readonly string[], path: string): string[] {
	const pinned = pins.includes(path);
	return order.filter(candidate => pins.includes(candidate) === pinned);
}

/**
 * Where a row goes in the whole pinned-first `order`, as `moveBefore` takes
 * it, when it is moved before `before` in its block (null for the block's
 * end). The end of the pinned block is before the first row that is not
 * pinned. Undefined when `before` is in the other block, so the move is
 * refused.
 */
export function beforeInOrder(order: readonly string[], pins: readonly string[], path: string, before: string | null): string | null | undefined {
	const block = blockOf(order, pins, path);
	if (before !== null) return block.includes(before) ? before : undefined;
	if (!pins.includes(path)) return null;
	return order.find(candidate => !pins.includes(candidate)) ?? null;
}

/** Where a row goes when Alt+Up (-1) or Alt+Down (1) moves it one place in its block, as `beforeInOrder` says it; undefined at the block's edge. */
export function stepInBlock(order: readonly string[], pins: readonly string[], path: string, step: -1 | 1): string | null | undefined {
	const before = stepBefore(blockOf(order, pins, path), path, step);
	return before === undefined ? undefined : beforeInOrder(order, pins, path, before);
}
