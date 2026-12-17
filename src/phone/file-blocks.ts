/**
 * How the File screen draws up to 20,000 lines without freezing the page
 * (issue 822): the lines are cut into fixed blocks of fixed-height lines, and
 * only the blocks near what is on screen hold lines; the others are
 * placeholders of the same height. Pure, so it is tested without a page.
 */

/** Lines in one block, except perhaps the last. */
export const BLOCK_LINES = 200;
/** The height of every line in pixels, which the style sheet takes from the pane's own variable. */
export const LINE_HEIGHT = 20;

export const blockCount = (lines: number): number => Math.ceil(lines / BLOCK_LINES);

/** The first and last line, as indexes, of a block. `to` is past the last. */
export function blockRange(block: number, lines: number): { from: number; to: number } {
	return { from: block * BLOCK_LINES, to: Math.min(lines, (block + 1) * BLOCK_LINES) };
}

/** The height a block takes, whether it holds its lines or stands in for them. */
export function blockHeight(block: number, lines: number): number {
	const { from, to } = blockRange(block, lines);
	return (to - from) * LINE_HEIGHT;
}

/**
 * The blocks to fill, as the first and the last: those the viewport
 * (`top` to `top + height` pixels) touches and one more on each side, so a
 * quick scroll shows lines at once. Null when there are no lines.
 */
export function nearBlocks(top: number, height: number, lines: number): { first: number; last: number } | null {
	const count = blockCount(lines);
	if (count === 0) return null;
	const at = (pixels: number) => Math.min(count - 1, Math.max(0, Math.floor(pixels / (BLOCK_LINES * LINE_HEIGHT))));
	return { first: Math.max(0, at(top) - 1), last: Math.min(count - 1, at(top + height) + 1) };
}

/** The digits the gutter's line numbers need. */
export const gutterDigits = (lines: number): number => String(Math.max(1, lines)).length;

/**
 * Where to scroll a pane so that a line, counted from 1, is in its middle, as far as the pane can scroll. `top` is
 * where the lines start in the pane, under whatever is drawn above them.
 */
export function centeredPlace(top: number, line: number, viewHeight: number, scrollHeight: number): number {
	const middle = top + (line - 1) * LINE_HEIGHT + LINE_HEIGHT / 2 - viewHeight / 2;
	return Math.max(0, Math.min(middle, scrollHeight - viewHeight));
}
