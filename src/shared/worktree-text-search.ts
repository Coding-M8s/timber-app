/**
 * Searching the text of every file of a worktree, for the search in files
 * box (Ctrl+Shift+F). Pure: the main process asks Git (see
 * src/bun/worktree-text-search.ts), and the mock engine and the tests use
 * these too.
 */

import { relativePathProblem } from "./file-changes";

/** Ask for the lines of a worktree's files that hold a text. */
export interface WorktreeTextSearchRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	/** The text to find, as typed: literal, never a pattern. */
	query: string;
}

/** One line that holds the text. */
export interface TextMatch {
	/** Relative to the worktree, with `/` between folders. */
	path: string;
	/** Counted from 1. */
	line: number;
	/** Where the first match starts in the whole line, counted from 1. */
	column: number;
	/** The line, or the part of a long one around the first match. */
	text: string;
	/** Whether `text` leaves out the start of the line, or its end. */
	cutBefore: boolean;
	cutAfter: boolean;
}

/** At most this many matching lines are answered. */
export const MAX_TEXT_MATCHES = 500;
/** Git is stopped after this long, and the lines found by then are answered. */
export const TEXT_SEARCH_MILLISECONDS = 10_000;
/** A query longer than this is not searched. */
export const MAX_TEXT_QUERY = 1000;
/** A matching line longer than this is cut down to this much around its first match. */
export const MATCH_TEXT_CHARACTERS = 240;
/** How much of a cut line comes before its first match. */
const BEFORE_MATCH = 60;

/** Why fewer lines are answered than the worktree holds: the match limit was reached, or the time limit. */
export type TextSearchCut = "matches" | "time";

export type WorktreeTextSearchResult =
	/** `cut` is null when every matching line is answered. */
	| { outcome: "found"; matches: TextMatch[]; cut: TextSearchCut | null }
	/** A newer search, or the box closing, stopped this one before it answered. */
	| { outcome: "stopped" }
	/** The repository is not in the app's list, Timber does not list the worktree, or its folder is gone. */
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

/** Whether a search ignores case: only when the query has no capital letter, as many editors do. */
export function ignoresCase(query: string): boolean {
	return query === query.toLowerCase();
}

/** Why a query is not searched, or null when it is. An empty or blank one would match every line. */
export function textQueryProblem(query: unknown): string | null {
	if (typeof query !== "string" || query.trim() === "") return "Type some text to search for.";
	if (query.length > MAX_TEXT_QUERY) return `The text is longer than ${MAX_TEXT_QUERY} characters.`;
	if (/[\n\r\0]/.test(query)) return "The text holds a line break or a NUL character.";
	return null;
}

/**
 * The arguments for `git grep` that find a query in a worktree: literal
 * text (`-F`, after `-e` so a query starting with `-` is no option), case
 * ignored by `ignoresCase`, binary files skipped (`-I`), untracked files
 * searched and ignored ones not, and output that a person's Git settings
 * cannot change (no color, no column, no submodules). `core.fsmonitor` off,
 * so no monitor starts.
 */
export function grepArguments(query: string): string[] {
	return [
		"-c", "core.fsmonitor=false",
		"grep", "-n", "-z", "-I", "-F", ...(ignoresCase(query) ? ["-i"] : []),
		"--untracked", "--no-color", "--no-column", "--no-recurse-submodules",
		"-e", query,
	];
}

/** Where a query first falls in a line, case ignored by `ignoresCase`, or -1. */
export function firstMatchIn(text: string, query: string): number {
	return ignoresCase(query) ? text.toLowerCase().indexOf(query) : text.indexOf(query);
}

/** A matching line as answered: whole, or cut to `MATCH_TEXT_CHARACTERS` around its first match, so one long line cannot fill the answer. */
export function matchOf(path: string, line: number, text: string, query: string): TextMatch {
	const plain = text.endsWith("\r") ? text.slice(0, -1) : text;
	const found = Math.max(0, firstMatchIn(plain, query));
	const column = found + 1;
	if (plain.length <= MATCH_TEXT_CHARACTERS) return { path, line, column, text: plain, cutBefore: false, cutAfter: false };
	const start = Math.max(0, Math.min(found - BEFORE_MATCH, plain.length - MATCH_TEXT_CHARACTERS));
	const end = start + MATCH_TEXT_CHARACTERS;
	return { path, line, column, text: plain.slice(start, end), cutBefore: start > 0, cutAfter: end < plain.length };
}

/**
 * The matching lines in `git grep -n -z` output, each `path NUL line NUL
 * text` and a line feed, at most `limit`. A record cut short at the end is
 * left out, and so is a path that is not a plain relative one. Read in
 * order rather than split, so a path holding a line feed is still read.
 */
export function parseGrepOutput(output: string, query: string, limit = MAX_TEXT_MATCHES): TextMatch[] {
	const matches: TextMatch[] = [];
	let at = 0;
	while (matches.length < limit) {
		const pathEnd = output.indexOf("\0", at);
		const lineEnd = pathEnd < 0 ? -1 : output.indexOf("\0", pathEnd + 1);
		const textEnd = lineEnd < 0 ? -1 : output.indexOf("\n", lineEnd + 1);
		if (textEnd < 0) break;
		const path = output.slice(at, pathEnd);
		const line = Number(output.slice(pathEnd + 1, lineEnd));
		at = textEnd + 1;
		if (relativePathProblem(path) !== null || !Number.isInteger(line) || line < 1) continue;
		matches.push(matchOf(path, line, output.slice(lineEnd + 1, textEnd), query));
	}
	return matches;
}

/** How many records `git grep -n -z` output holds: one line feed ends each, as the text of a line has none. */
export function recordsIn(output: string): number {
	let count = 0;
	for (let at = output.indexOf("\n"); at >= 0; at = output.indexOf("\n", at + 1)) count++;
	return count;
}

/**
 * The matching lines of some files, as the main process would answer for
 * them, at most `limit`: for the mock engine, and to check its answers.
 * Files are searched in the order given.
 */
export function searchTexts(files: readonly { path: string; text: string }[], query: string, limit = MAX_TEXT_MATCHES): { matches: TextMatch[]; cut: TextSearchCut | null } {
	const matches: TextMatch[] = [];
	for (const { path, text } of files) {
		const lines = text.split("\n");
		if (lines.at(-1) === "") lines.pop();
		for (const [index, line] of lines.entries()) {
			if (firstMatchIn(line, query) < 0) continue;
			if (matches.length === limit) return { matches, cut: "matches" };
			matches.push(matchOf(path, index + 1, line, query));
		}
	}
	return { matches, cut: null };
}
