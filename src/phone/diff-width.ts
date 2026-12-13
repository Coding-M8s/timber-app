import type { DiffHunk } from "../shared/file-changes";

/**
 * How wide the diff's pane must scroll, worked out from the text and not from the rows on screen (issue 816). A block
 * of rows the browser has not drawn (`content-visibility: auto`) adds nothing to the pane's width, so scrolling
 * sideways would change as rows come into view. The widest line, in columns of the pane's mono font, is laid out as
 * a spacer of that width (`ch` units), and what is on screen still counts by its own width as a fallback. Pure.
 */

/** A tab advances to the next multiple of this, as the browser draws it in a `white-space: pre` line. */
export const TAB_SIZE = 8;

/** The marker column, "+ " and the like, before each line's text. */
export const MARKER_COLUMNS = 2;

/** The code points drawn two columns wide in a mono font: East Asian wide forms and emoji, each range from first to last. */
const WIDE: readonly (readonly [number, number])[] = [
	[0x1100, 0x115f], [0x2e80, 0xa4cf], [0xac00, 0xd7a3], [0xf900, 0xfaff], [0xfe30, 0xfe6f], [0xff00, 0xff60], [0xffe0, 0xffe6], [0x1f300, 0x1faff],
];

const isWide = (code: number): boolean => code >= WIDE[0]![0] && WIDE.some(([first, last]) => code >= first && code <= last);

/** The columns a line's text takes: tabs to the next tab stop, wide characters twice, everything else once. */
export function textColumns(text: string): number {
	let columns = 0;
	for (const character of text) {
		if (character === "\t") columns += TAB_SIZE - (columns % TAB_SIZE);
		else columns += isWide(character.codePointAt(0)!) ? 2 : 1;
	}
	return columns;
}

/** The columns of the widest line of the pieces, with the marker. Zero when there is no line. */
export function widestColumns(pieces: readonly Pick<DiffHunk, "lines">[]): number {
	let widest = -1;
	for (const piece of pieces) for (const line of piece.lines) widest = Math.max(widest, textColumns(line.text));
	return widest < 0 ? 0 : widest + MARKER_COLUMNS;
}
