import { type ChordKeys, matchesChord, shortcutChord } from "../shared/shortcuts";
import { MAX_TEXT_MATCHES, TEXT_SEARCH_MILLISECONDS, type TextMatch, type WorktreeTextSearchResult, ignoresCase, standsAlone, textQueryProblem } from "../shared/worktree-text-search";
import { quickOpenBlockedReason } from "./quick-open-format";
import type { AppState } from "./store/state";

/**
 * Search in files without React: a box over the text of every file of the
 * selected worktree, opened by a shortcut. What it shows for a search's
 * answer, where the query falls in each line, and when the shortcut is
 * taken. Choosing a line opens the file there in the File tab (`openFile`
 * in the store). Pure, so it can be tested without a window.
 */

export const SEARCH_FILES_LABEL = "Search in files";
export const SEARCH_FILES_KEYWORDS = ["find in files", "grep", "search text", "find text", "content"];
export const SEARCH_FILES_PLACEHOLDER = "Search the text of every file";
/** A search starts once typing pauses this long, so each letter does not start one. */
export const SEARCH_FILES_PAUSE_MILLISECONDS = 150;

/** A search's answer as the box holds it: the query it was for, so its rows mark that query. */
export interface SearchFilesAnswer {
	query: string;
	/** Whether only whole words were searched for, so only those are marked. */
	wholeWord?: boolean;
	result: WorktreeTextSearchResult;
	/** What the rows are, when they are not every match, as for a name's definitions; shown under the list. */
	about?: string;
}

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

export interface SearchFilesModel {
	rows: SearchFilesRow[];
	/** What shows in place of rows, or null when there are rows. */
	empty: string | null;
	/** A note under the list, such as that only the first matches are shown; null when there is none. */
	note: string | null;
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

/**
 * What the box shows for the query as typed and the latest answer, in a
 * worktree named `worktree`. An answer for an older query keeps its rows
 * while the newer one is searched, so the list does not flash empty.
 */
export function searchFilesModel(query: string, answer: SearchFilesAnswer | null, searching: boolean, worktree: string): SearchFilesModel {
	if (textQueryProblem(query) !== null) return { rows: [], empty: `Type to search the text of every file in ${worktree}.`, note: null };
	if (answer === null || answer.result.outcome === "stopped") return { rows: [], empty: "Searching...", note: null };
	const { result } = answer;
	if (result.outcome !== "found") return { rows: [], empty: result.message, note: null };
	const wholeWord = answer.wholeWord === true;
	const rows = result.matches.map((match, index) => searchFilesRow(match, answer.query, index, wholeWord));
	const empty = rows.length === 0 ? (searching ? "Searching..." : `No file holds "${answer.query}"${wholeWord ? " as a whole word" : ""}.`) : null;
	const notes = [answer.about, searchFilesCutNote(result.cut)].filter(note => note !== undefined && note !== null);
	return { rows, empty, note: searching ? "Searching..." : notes.length === 0 ? null : notes.join(" ") };
}

/** What was selected where Ctrl+Shift+F was pressed, read by `selectedForSearch` (./search-files-start.ts). */
export interface SearchFilesSelection {
	/** The selected text, exactly as selected; empty when nothing is selected. */
	selection: string;
	/** The word at the cursor, in the text editor only; null elsewhere or with no word there. */
	word: string | null;
	/** Whether the selection runs across several lines. */
	multiLine: boolean;
}

/**
 * The text search in files starts with (issue 760), or null for an empty
 * box: a selection on one line, exactly as selected; with nothing selected,
 * the word at the cursor. A selection across several lines, or text the
 * search rejects (`textQueryProblem`), starts empty, and never falls back
 * to the word.
 */
export function searchFilesStart({ selection, word, multiLine }: SearchFilesSelection): string | null {
	const start = selection === "" ? word : multiLine ? null : selection;
	return start !== null && textQueryProblem(start) === null ? start : null;
}

/** The line under the list for the highlighted line: what Enter does. */
export function describeSearchFilesRow(row: SearchFilesRow | undefined): string {
	return row === undefined ? "" : `Enter opens ${row.path} at line ${row.line}.`;
}

/** The keys the footer names. */
export function searchFilesKeys(mac = false): { keys: string; words: string }[] {
	return [{ keys: "Enter", words: "open at the line" }, { keys: `${mac ? "Option" : "Alt"}+W`, words: "whole word" }];
}

/** Whether a key in the box switches whole words on or off: Alt+W, read by the key's place, as Option types a character on macOS. */
export function isWholeWordKey(event: { code: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): boolean {
	return event.code === "KeyW" && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
}

/**
 * Whether the app takes this key from the page, and from a terminal's
 * program, to open or close search in files: the chord as set,
 * Ctrl+Shift+F until another is, with a worktree selected whose folder is
 * there and no other dialog or the quit question open, or with the box
 * open, which the key closes. Otherwise the key goes on as if the app had
 * none.
 */
export function takesSearchFilesKey(event: ChordKeys, state: AppState, mac: boolean): boolean {
	if (!matchesChord(event, shortcutChord(state.preferences.shortcuts, "search-files"), mac)) return false;
	if (state.quitRequest !== null) return false;
	if (state.dialog?.kind === "search-files") return true;
	return state.dialog === null && quickOpenBlockedReason(state) === null;
}
