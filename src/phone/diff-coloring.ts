import type { DiffHunk, DiffLine } from "../shared/file-changes";

/**
 * How a diff gets its syntax colors without freezing the page (issue 816). The diff is drawn as plain text at once.
 * Colors are worked out one hunk at a time, each in its own task, and put on the rows one block of lines at a time,
 * each block in a task of its own, so no task is long however many lines a hunk has. Pure: the parser comes in as a
 * function, so this is tested without CodeMirror.
 */

/** The lines a block of rows takes its colors in at once. Rows are memoized by block. */
export const COLOR_BLOCK_LINES = 200;

/** A colored stretch of a line, as the desktop's highlighter makes it. */
export interface Span {
	from: number;
	to: number;
	className: string;
}

/**
 * A hunk is parsed in pieces of this many lines, one piece per task, so parsing a hunk of 5,000 lines is not one long
 * task. Parsing 4,980 lines of TypeScript at once took about 0.5 s in Bun and a piece of 400 lines about
 * 0.1 s; in headless Chrome on a busy machine a piece or a block took up to 0.6 s, so the pieces are small. A piece is parsed alone: a comment or string that runs over a piece's edge is colored wrongly, as
 * one that starts before a hunk already is. A multiple of the block, so a block is never cut by two pieces.
 */
export const COLOR_PIECE_LINES = 2 * COLOR_BLOCK_LINES;

/** One hunk's colors so far: for each block of its lines that has them, the spans of its lines. A block not there yet is drawn plain. */
export interface HunkColors {
	blocks: readonly (readonly (readonly Span[])[])[];
}

/** The lines of `lines` in block `block`. */
export const blockOf = <Item>(lines: readonly Item[], block: number): Item[] => lines.slice(block * COLOR_BLOCK_LINES, (block + 1) * COLOR_BLOCK_LINES);

/** How many blocks `count` lines make. */
export const blockCount = (count: number) => Math.ceil(count / COLOR_BLOCK_LINES);

/** A task of its own: what comes next runs after the page has had its turn, which `requestIdleCallback` would not give on iOS. */
export const nextTask = () => new Promise<void>(done => void setTimeout(done, 0));

export interface ColoringRun {
	hunks: readonly DiffHunk[];
	/** The colors of some lines of a hunk, the one slow step. */
	color: (lines: readonly DiffLine[]) => readonly (readonly Span[])[];
	/** Put a hunk's colors on the rows, a block more each time. */
	put: (index: number, colors: HunkColors) => void;
	/** False once the screen is gone or the diff changed: nothing more is done. */
	alive: () => boolean;
	pause?: () => Promise<void>;
}

/** The places in a hunk's lines where its pieces start. */
const pieceStarts = (count: number): number[] => Array.from({ length: Math.ceil(count / COLOR_PIECE_LINES) }, (_, piece) => piece * COLOR_PIECE_LINES);

/**
 * Colors every hunk in turn: parse a piece of one, then put its blocks on the rows one at a time, each step after a
 * pause. Stops as soon as `alive` says so. A block's spans array is made once and never changes, so a block already
 * drawn with its colors is not drawn again.
 */
export async function colorInTasks(run: ColoringRun): Promise<void> {
	for (const [index, hunk] of run.hunks.entries()) {
		if (!(await colorOneHunk(run, index, hunk.lines))) return;
	}
}

/** One hunk of `colorInTasks`. Answers whether to go on. */
async function colorOneHunk({ color, put, alive, pause = nextTask }: ColoringRun, index: number, lines: readonly DiffLine[]): Promise<boolean> {
	let blocks: (readonly (readonly Span[])[])[] = [];
	for (const from of pieceStarts(lines.length)) {
		await pause();
		if (!alive()) return false;
		const spans = color(lines.slice(from, from + COLOR_PIECE_LINES));
		for (let block = 0; block < blockCount(spans.length); block++) {
			if (block > 0) await pause();
			if (!alive()) return false;
			blocks = [...blocks, blockOf(spans, block)];
			put(index, { blocks });
		}
	}
	return true;
}
