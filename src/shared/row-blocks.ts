import { moveBefore, stepBefore } from "./repository-order";
import { type SidebarTags, type Tag, tagOf, worktreeTagId } from "./worktree-tags";

/**
 * The blocks a repository's worktree rows sit in (issue 1526): the rows of one
 * tag together, one tag after another in the order of the tags in Settings,
 * each block in its saved order (issue 418). A row moves only among the rows of
 * its own block, so a move never changes a tag. The window's sidebar and the
 * phone's Workspace list both draw and move their rows by this. Only the view
 * is grouped: nothing but the one saved order is kept. Pure.
 */

/** Which block a row is in, by its path: rows of a lower number are drawn first, and those of the same number are one block. */
export type BlockRank = (path: string) => number;

/** A row's block by its tag alone: the place of the tag in Settings. A row whose tag was removed is among Work's. */
export function tagRank(tags: readonly Tag[], sidebarTags: SidebarTags, repository: string): BlockRank {
	return path => {
		const { id } = tagOf(tags, worktreeTagId(sidebarTags, repository, path));
		return tags.findIndex(tag => tag.id === id);
	};
}

/** A row's block by the choice of Group by tag (issue 1635): its tag's, or with grouping off the one block of them all. */
export function rowRank(tags: readonly Tag[], sidebarTags: SidebarTags, repository: string, groupByTag: boolean): BlockRank {
	return groupByTag ? tagRank(tags, sidebarTags, repository) : () => 0;
}

/**
 * `rank` for the rows in `movable` alone, every other row in no block. A move made with it on a whole saved order
 * changes places only among rows that can move, and leaves an arena's attempts and agent worktrees where they are.
 */
export function rankAmong(rank: BlockRank, movable: readonly string[]): BlockRank {
	const rows = new Set(movable);
	// NaN equals nothing, itself included.
	return path => (rows.has(path) ? rank(path) : Number.NaN);
}

/** The rows block after block, each block in the order it had. */
export function inBlocks<Row extends { path: string }>(rows: readonly Row[], rank: BlockRank): Row[] {
	return [...rows].sort((one, other) => rank(one.path) - rank(other.path));
}

/** The paths of the block `path` is in, in the order of `order`; none when it is not in `order`. */
export function blockOf(order: readonly string[], rank: BlockRank, path: string): string[] {
	if (!order.includes(path)) return [];
	const own = rank(path);
	return order.filter(candidate => rank(candidate) === own);
}

/**
 * The whole `order` after `path` went before `before` in its block, or to the
 * block's end for null: only the block's rows change places. Null when `path`
 * is not in the order, `before` is not in its block, or nothing would change.
 */
export function moveInBlock(order: readonly string[], rank: BlockRank, path: string, before: string | null): string[] | null {
	const block = blockOf(order, rank, path);
	if (block.length === 0 || before === path || (before !== null && !block.includes(before))) return null;
	const moved = moveBefore(block, path, before);
	if (moved.every((candidate, at) => candidate === block[at])) return null;
	const inBlock = new Set(block);
	const next = moved[Symbol.iterator]();
	return order.map(candidate => (inBlock.has(candidate) ? next.next().value! : candidate));
}

/** The whole `order` after Alt+Up (-1) or Alt+Down (1) moved `path` one place in its block, or null at the block's edge. */
export function stepInBlock(order: readonly string[], rank: BlockRank, path: string, step: -1 | 1): string[] | null {
	const before = stepBefore(blockOf(order, rank, path), path, step);
	return before === undefined ? null : moveInBlock(order, rank, path, before);
}
