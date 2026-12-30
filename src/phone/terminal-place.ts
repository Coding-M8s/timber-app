/**
 * Where the Terminal screen's pane is scrolled (issue 862), as plain decisions
 * so they are tested without a window. The pane holds xterm's screen, taller
 * than the pane once the phone is turned or its keyboard is up. What matters
 * is the last lines: the bottom of the lower of the cursor's row and the last
 * row with text, not the bottom of all 24 rows, which is mostly blank under a
 * short prompt. A person who has them in view, or has scrolled past them,
 * follows: a new size or new output keeps them in view. A person who scrolled
 * up to read keeps that place.
 */

/** How near the last lines, in pixels, the pane counts as at them, so output keeps it there. */
export const AT_END = 24;

/** What the pane measures. */
export interface PaneSize {
	scrollTop: number;
	clientHeight: number;
}

/** The place the person left the pane at. */
export interface Place {
	following: boolean;
	/** The scrollTop of the person's last own scroll: put back when a size change took the pane elsewhere. */
	top: number;
}

export const FIRST_PLACE: Place = { following: true, top: 0 };

/** The row of xterm's active screen the last lines end at: the lower of the cursor's and the last one with text. -1 for none. */
export function lastLinesRow(cursorRow: number, rowTexts: readonly string[]): number {
	let text = -1;
	for (let row = rowTexts.length - 1; row >= 0; row -= 1) {
		if (rowTexts[row]!.trim() !== "") {
			text = row;
			break;
		}
	}
	return Math.max(cursorRow, text);
}

/** Where the last lines end, in pixels from the top of the pane's content. */
export const lastLinesBottom = (screenTop: number, rowHeight: number, row: number): number => screenTop + (row + 1) * rowHeight;

/** The scrollTop that puts the bottom of the last lines at the bottom of the pane, or the top when they fit. */
export const endTop = (bottom: number, clientHeight: number, below: number): number => Math.max(0, Math.ceil(bottom + below - clientHeight));

/** Whether the pane is at the last lines or past them. `below` is the padding the host keeps under the screen. */
export const atLastLines = (pane: PaneSize, bottom: number, below: number): boolean => bottom + below - (pane.scrollTop + pane.clientHeight) < AT_END;

/** The place after a scroll the person made. Up in the history (`newest` is false) they follow nothing, wherever the pane is (issue 1160). */
export const afterScroll = (pane: PaneSize, bottom: number, below: number, newest = true): Place => ({ following: newest && atLastLines(pane, bottom, below), top: pane.scrollTop });

/**
 * The place once output is drawn (issue 1160). A program that left the alternate screen gives back the history where it
 * was, whatever was scrolled meanwhile: up in the history (`newest` is false) nothing is followed.
 */
export const placeDrawn = (place: Place, newest: boolean, top: number): Place => place.following && !newest ? { following: false, top } : place;

/** Where the pane belongs after its size or its content changed: at the last lines when followed, else where the person left it. */
export const settledTop = (place: Place, bottom: number, clientHeight: number, below: number): number => place.following ? endTop(bottom, clientHeight, below) : place.top;

/** Room kept beside the cursor when the pane is scrolled sideways to it. */
const BESIDE = 24;

/** The scrollLeft that shows what lies from `start` to `end`, in pixels from the left of the pane's content (issue 949): where it is when that shows already, else as near as it goes. */
export function leftShowing(pane: { scrollLeft: number; clientWidth: number }, start: number, end: number): number {
	if (start - BESIDE < pane.scrollLeft) return Math.max(0, start - BESIDE);
	return Math.max(pane.scrollLeft, end + BESIDE - pane.clientWidth);
}

/** What of a pane says where it may rest sideways: its width, a cell's, and the padding before the first. */
export interface Sideways {
	paneWidth: number;
	cell: number;
	padding: number;
}

/**
 * Where the pane rests sideways (issue 1161): at the left edge, or at least a quarter of its width in and at the start
 * of a column, never a little to the side with the first letters cut. `past` goes on to the next column in place of back.
 */
export function restSideways(left: number, { paneWidth, cell, padding }: Sideways, past = false): number {
	if (left <= 0 || !(cell > 0)) return 0;
	const least = paneWidth / 4;
	if (!past && left < least) return 0;
	const columns = (Math.max(left, least) - padding) / cell;
	return padding + Math.max(0, past ? Math.ceil(columns) : Math.floor(columns)) * cell;
}

/** `top`, or less where that would leave the cursor's row over the pane's upper edge (issue 1161): a long prompt can be taller than what the keyboard leaves. */
export const topShowing = (top: number, caret: { row: number } | null, rowTop: (row: number) => number): number => caret === null ? top : Math.min(top, Math.max(0, rowTop(caret.row)));

/** Where the pane rests sideways: as `restSideways` says while lines are wrapped to the phone's width, else wherever it is. */
export const sideRest = (wraps: () => boolean, now: () => Sideways) => (left: number, past = false): number => wraps() ? restSideways(left, now(), past) : left;

/**
 * Whether the pane may be moved now (issue 810): never while text is selected, nor while a finger is down (unless
 * the move is asked for outright), nor before xterm has rows.
 */
export const mayMovePane = (state: { selecting: boolean; now: boolean; fingerDown: boolean; rows: number }): boolean => !state.selecting && (state.now || !state.fingerDown) && state.rows > 0;

/** A scroll position kept in proportion when what it scrolls over is scaled from `from` to `to` (a row's height, a cell's width; issue 811). Left as it was when either is not measured. */
export const scaledScroll = (scroll: number, from: number, to: number): number => from > 0 && to > 0 ? scroll * to / from : scroll;

/** A box on the page, as `getBoundingClientRect` gives it. */
interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** Whether a cell of xterm's screen is whole in the pane: not under it, in the history below, nor panned past (issue 1491). */
export function cellInView(cell: { row: number; col: number }, screen: Box, size: { rows: number; cols: number }, pane: Box): boolean {
	const [width, height] = [(screen.right - screen.left) / size.cols, (screen.bottom - screen.top) / size.rows];
	const left = screen.left + Math.min(cell.col, size.cols - 1) * width;
	const top = screen.top + cell.row * height;
	return cell.row < size.rows && top >= pane.top - 1 && top + height <= pane.bottom + 1 && left >= pane.left - 1 && left + width <= pane.right + 1;
}

/**
 * Whether the line at the top of a pane may be put back after output (issue 1491): one that does not follow, at the end of
 * the program's own buffer, where output takes lines up under it, with no finger or pinch on it. In the history xterm holds the line itself.
 */
export const mayPutBack = (state: { following: boolean; normal: boolean; atNewest: boolean; fingerHolds: boolean; pinching: boolean }): boolean =>
	!state.following && state.normal && state.atNewest && !state.fingerHolds && !state.pinching;
