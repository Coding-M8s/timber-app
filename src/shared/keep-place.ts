/**
 * Where a list was scrolled to when the person last scrolled it (issue 862), as plain decisions so they are tested
 * without a window. Turning the phone changes the width, so text wraps again and every row below the top moves; the
 * scroll offset in pixels then points at some other row. What is remembered instead is the row at the top of the
 * view and how far it sat below the top edge, and the list is scrolled to put it there again. At the very top the
 * list stays at the top.
 */

/** What the person left in view. */
export type Remembered<Row> = { kind: "top" } | { kind: "row"; row: Row; offset: number };

/** Within this many pixels of the top the list counts as at the top. */
export const AT_TOP = 1;

/** The row at the top of the view and its offset from the top edge, taken after a scroll of the person's own. */
export function remember<Row>(scrollTop: number, first: { row: Row; top: number } | null, edge: number): Remembered<Row> {
	if (scrollTop <= AT_TOP || first === null) return { kind: "top" };
	return { kind: "row", row: first.row, offset: first.top - edge };
}

/** How many pixels to scroll by to put what was remembered back, or null when there is nothing to do. `top` is where the row is now. */
export function restoreBy<Row>(place: Remembered<Row>, scrollTop: number, top: number | null, edge: number): number | null {
	if (place.kind === "top") return scrollTop > 0 ? -scrollTop : null;
	if (top === null) return null;
	const by = top - edge - place.offset;
	return Math.abs(by) < 0.5 ? null : by;
}
