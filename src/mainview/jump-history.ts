/**
 * Where the caret was before each jump of go to definition (F12, and
 * Ctrl+click) or a picked reference, so go back (Alt+Left) returns there,
 * across files too (issue 754). A short list per worktree, newest last,
 * kept while the app runs and never saved. Pure.
 */

/** A place in a worktree's file: its path as the File tab holds it, and a line and column counted from 1. */
export interface JumpPlace {
	path: string;
	line: number;
	column: number;
}

/** What opening a file does to the places jumped from, once it opens: one more to go back to, or the newest taken. */
export type FileJump = { kind: "from"; place: JumpPlace } | { kind: "back" };

/** At most this many places are kept; the oldest goes first. */
export const MAX_JUMPS = 20;

const samePlace = (a: JumpPlace, b: JumpPlace) => a.path === b.path && a.line === b.line && a.column === b.column;

/** The list with a place added as the newest, unless it is the newest already, cut to `MAX_JUMPS`. */
export function withJump(list: readonly JumpPlace[], place: JumpPlace): JumpPlace[] {
	const last = list.at(-1);
	if (last !== undefined && samePlace(last, place)) return [...list];
	return [...list, place].slice(-MAX_JUMPS);
}
