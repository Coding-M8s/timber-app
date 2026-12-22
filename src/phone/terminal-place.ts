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

/**
 * Whether the pane may be moved now (issue 810): never while text is selected, nor while a finger is down (unless
 * the move is asked for outright), nor before xterm has rows.
 */
export const mayMovePane = (state: { selecting: boolean; now: boolean; fingerDown: boolean; rows: number }): boolean => !state.selecting && (state.now || !state.fingerDown) && state.rows > 0;

/** A scroll position kept in proportion when what it scrolls over is scaled from `from` to `to` (a row's height, a cell's width; issue 811). Left as it was when either is not measured. */
export const scaledScroll = (scroll: number, from: number, to: number): number => from > 0 && to > 0 ? scroll * to / from : scroll;
