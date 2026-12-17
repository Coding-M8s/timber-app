import { MAX_TEXT_MATCHES, TEXT_SEARCH_MILLISECONDS, type TextMatch, ignoresCase, standsAlone } from "../shared/worktree-text-search";

/**
 * The parts of a search in files' rows that need no window, so the desktop's
 * box (./search-files-format.ts) and the phone page share them: where a
 * query falls in a line, the line as a row, and the note when a limit cut the
 * answer short. This file imports nothing of the window's store.
 */

/** One matching line, ready to draw. */
export interface SearchFilesRow {
	/** Unique in the list. */
	key: string;
	path: string;
	line: number;
	/** Where the first match starts, counted from 1, for the caret. */
	column: number;
	/** The line, its leading spaces left out, with "..." where a long line was cut. */
	text: string;
	/** Indexes into `[...text]`, the characters of the query's matches. */
	positions: readonly number[];
	/** The text in pieces, the matches marked, for drawing. */
	runs: readonly MarkedRun[];
}

/**
 * The characters of every match of the query in a text, case ignored by
 * `ignoresCase`, only whole words with `wholeWord` (`standsAlone`), as
 * indexes into `[...text]`.
 */
export function matchPositions(text: string, query: string, wholeWord = false): number[] {
	const fold = ignoresCase(query) ? (char: string) => char.toLowerCase() : (char: string) => char;
	const chars = [...text].map(fold);
	const wanted = [...query].map(fold);
	const positions: number[] = [];
	if (wanted.length === 0) return positions;
	const alone = (start: number) => !wholeWord || standsAlone(chars, start, wanted.length);
	for (let start = 0; start + wanted.length <= chars.length;) {
		if (wanted.every((char, offset) => chars[start + offset] === char) && alone(start)) {
			for (let offset = 0; offset < wanted.length; offset++) positions.push(start + offset);
			start += wanted.length;
		} else start++;
	}
	return positions;
}

/** A piece of a line, marked as a match or not. */
export interface MarkedRun {
	text: string;
	marked: boolean;
}

/** A text split where marks start and end, so a row draws a node per piece rather than per character. */
export function markedRuns(text: string, positions: readonly number[]): MarkedRun[] {
	const marked = new Set(positions);
	const runs: MarkedRun[] = [];
	for (const [index, char] of [...text].entries()) {
		const last = runs.at(-1);
		if (last !== undefined && last.marked === marked.has(index)) last.text += char;
		else runs.push({ text: char, marked: marked.has(index) });
	}
	return runs;
}

/** A matching line as a row: its leading spaces left out, a cut marked with "...", and the query's matches found in it. */
export function searchFilesRow(match: TextMatch, query: string, index: number, wholeWord = false): SearchFilesRow {
	const trimmed = match.cutBefore ? match.text : match.text.trimStart();
	const text = `${match.cutBefore ? "..." : ""}${trimmed}${match.cutAfter ? "..." : ""}`;
	const shift = match.cutBefore ? 3 : 0;
	const inner = matchPositions(trimmed, query, wholeWord).map(position => position + shift);
	return { key: `${index}:${match.path}:${match.line}`, path: match.path, line: match.line, column: match.column, text, positions: inner, runs: markedRuns(text, inner) };
}

/** The line under the list when a limit cut the answer short. */
export function searchFilesCutNote(cut: "matches" | "time" | null): string | null {
	if (cut === "matches") return `Only the first ${MAX_TEXT_MATCHES} matches are shown.`;
	if (cut === "time") return `The search stopped after ${TEXT_SEARCH_MILLISECONDS / 1000} seconds. Only the matches found by then are shown.`;
	return null;
}
