import { type ChangedFileTextResult, type DiffHunk, type DiffLine, type DiffSection, type FileDiff, MAX_DIFF_LINES } from "../shared/file-changes";
import { type UnchangedGap, describeUnchangedLines, fileLines, linesMatchDiff, trailingGap, unchangedGaps } from "../mainview/diff-unchanged";

/**
 * The unchanged lines the phone's diff leaves out, opened by a tap (issue 816). Git's diff already leaves them out:
 * each gap is the stretch before a hunk, or the rest of the file after the last. The counts between hunks come from
 * the hunk headers alone. The file's text is read only when a gap is first opened (see `use-unchanged-lines.ts`), and
 * then the gap fills from it a piece at a time. Pure, so it is tested without a page.
 */

/** A tap opens at most this many lines of a gap. The row stays with what is left. */
export const OPEN_AT_A_TIME = 500;

/** Git leaves this many lines of context after a change, so a last hunk with fewer ends where the file ends. */
export const CONTEXT_LINES = 3;

/** Said where a row would open more, once the diff holds `MAX_DIFF_LINES` lines. */
export const TOO_MANY_LINES = "Too many lines to show here";

export const SHOW_REST_OF_FILE = "Show the rest of the file";

export const READING_FILE = "Reading…";

/** Said when the text read is not the new side of the diff: the file was edited, or Git converts its line ends. The diff is read again. */
export const FILE_CHANGED = "The file on disk does not match this diff. The diff was read again.";

/** One gap of the diff, by its place: gap `id` lies before hunk `id`, and the last lies after the last hunk. */
export interface FoldGap extends UnchangedGap {
	id: number;
	/** How many lines it holds, or null for the rest of the file until its text is read. Zero means no row. */
	count: number | null;
}

/** Lines of context at the end of a hunk, not counting Git's notes such as "No newline at end of file". */
export function trailingContext(hunk: DiffHunk): number {
	let count = 0;
	for (let at = hunk.lines.length - 1; at >= 0; at--) {
		const line = hunk.lines[at]!;
		if (line.kind === "note") continue;
		if (line.kind !== "context") break;
		count += 1;
	}
	return count;
}

/**
 * The gaps of a one-section diff, by the hunk headers alone, with the file's `lineCount` once its text is read. A
 * hunk Git did not number, as in a combined diff, has none. Before the text is read the rest of the file has an
 * unknown count, and none at all when the last hunk ends in fewer context lines than Git leaves.
 */
export function foldGaps(section: DiffSection, lineCount: number | null): (FoldGap | null)[] {
	const before = unchangedGaps(section);
	const rest = trailingGap(section, lineCount ?? 0);
	const last = section.hunks.at(-1);
	const restCount = rest === null || last === undefined ? 0
		: lineCount !== null ? Math.max(0, lineCount - rest.from + 1)
		: trailingContext(last) >= CONTEXT_LINES ? null : 0;
	return [
		...before.map((gap, id) => gap === null ? null : { ...gap, id, count: Math.max(0, gap.to - gap.from + 1) }),
		rest === null ? null : { ...rest, id: section.hunks.length, count: restCount },
	];
}

/** How many lines the diff draws as it is: the lines of its hunks. */
export const hunkLineCount = (section: DiffSection) => section.hunks.reduce((total, hunk) => total + hunk.lines.length, 0);

/** How many more lines may be drawn, with the hunks' and the `opened` ones of each gap. */
export function roomLeft(section: DiffSection, opened: Readonly<Record<number, number>>): number {
	const open = Object.values(opened).reduce((total, count) => total + count, 0);
	return Math.max(0, MAX_DIFF_LINES - hunkLineCount(section) - open);
}

/** How many lines a tap on a gap's row opens now: at most `OPEN_AT_A_TIME`, what is left of the gap, and what room is left. */
export function opensNow(gap: FoldGap, opened: number, room: number): number {
	const left = gap.count === null ? Number.POSITIVE_INFINITY : gap.count - opened;
	return Math.max(0, Math.min(OPEN_AT_A_TIME, left, room));
}

/** How much of each gap is open after a tap on gap `id`'s row, with the file's `lineCount` known. */
export function openedAfterTap(section: DiffSection, id: number, opened: Readonly<Record<number, number>>, lineCount: number): Readonly<Record<number, number>> {
	const gap = foldGaps(section, lineCount)[id] ?? null;
	const before = opened[id] ?? 0;
	return { ...opened, [id]: before + (gap === null ? 0 : opensNow(gap, before, roomLeft(section, opened))) };
}

/** What a gap's row says and whether it can be tapped. Null when the gap has nothing left to open. */
export function gapRowText(gap: FoldGap, opened: number, room: number): { text: string; disabled: boolean } | null {
	if (gap.count === null) return room === 0 ? { text: TOO_MANY_LINES, disabled: true } : { text: SHOW_REST_OF_FILE, disabled: false };
	const left = gap.count - opened;
	if (left <= 0) return null;
	if (room === 0) return { text: TOO_MANY_LINES, disabled: true };
	return { text: opened === 0 ? describeUnchangedLines(left) : `Show ${left} more unchanged ${left === 1 ? "line" : "lines"}`, disabled: false };
}

/** The unchanged lines `from` to `to` (counting from 0 within the gap) as context lines of the diff, numbered on both sides. */
export function gapSlice(gap: UnchangedGap, lines: readonly string[], from: number, to: number): DiffLine[] {
	const filled: DiffLine[] = [];
	for (let at = from; at < to && gap.from + at <= gap.to && gap.from + at <= lines.length; at++) {
		const number = gap.from + at;
		filled.push({ kind: "context", text: lines[number - 1]!, oldLine: number + gap.offset, newLine: number });
	}
	return filled;
}

/** What reading the file's text came to: its lines, or why they are not used and whether the diff should be read again. */
export type TextCheck = { lines: string[] } | { problem: string; again: boolean };

/** Whether the text read is the new side of the diff. A text that is not means the file changed since the diff was read. */
export function checkText(diff: FileDiff, answer: ChangedFileTextResult): TextCheck {
	if (answer.outcome !== "read") return { problem: answer.message, again: false };
	const lines = fileLines(answer.text);
	return linesMatchDiff(diff, lines) ? { lines } : { problem: FILE_CHANGED, again: true };
}

/** The pieces a gap has open, each made like a hunk with no header so it is colored and drawn as one: `opened` lines in pieces of `OPEN_AT_A_TIME`, as ranges counted from the gap's first line. */
export function openedRanges(opened: number): { from: number; to: number }[] {
	return Array.from({ length: Math.ceil(opened / OPEN_AT_A_TIME) }, (_, piece) => ({ from: piece * OPEN_AT_A_TIME, to: Math.min(opened, (piece + 1) * OPEN_AT_A_TIME) }));
}
