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
	/**
	 * Only where the text stands as a whole word, as `git grep -w` finds it:
	 * not after or before a letter, digit, or underscore, so `get` does not
	 * find `getUser`. Left out, the text is found anywhere.
	 */
	wholeWord?: boolean;
	/** Whether case counts. Left out, it counts only when the query has a capital letter (`ignoresCase`). */
	matchCase?: boolean;
	/**
	 * One answer for each match rather than for each line, and `files`, what
	 * each matched file holds now, so its matches can be replaced
	 * (./worktree-text-replace.ts): for the side panel's Search view.
	 */
	each?: boolean;
}

/** One line that holds the text, or with `each` one match. */
export interface TextMatch {
	/** Relative to the worktree, with `/` between folders. */
	path: string;
	/** Counted from 1. */
	line: number;
	/** Where the first match, or with `each` this one, starts in the whole line, counted from 1. */
	column: number;
	/** With `each`, where this match starts in `text`. */
	at?: number;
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

/** At most this many matches are answered with `each`, so lines full of them cannot fill the answer. */
export const MAX_EACH_MATCHES = 2000;

/**
 * Why fewer matches are answered than the worktree holds: the limit of
 * matching lines was reached, the time limit, or, with `each`, the limit of
 * matches.
 */
export type TextSearchCut = "matches" | "time" | "rows";

/** With `each`, what a matched file holds: `version` names its text as searched, or `problem` says why its matches are not replaced. */
export type SearchedFile = { version: string } | { problem: string };

export type WorktreeTextSearchResult =
	/** `cut` is null when every matching line is answered. */
	| { outcome: "found"; matches: TextMatch[]; cut: TextSearchCut | null; files?: Record<string, SearchedFile> }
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
 * so no monitor starts. With `wholeWord`, only whole words (`-w`).
 */
export function grepArguments(query: string, wholeWord = false, matchCase = !ignoresCase(query)): string[] {
	return [
		"-c", "core.fsmonitor=false",
		"grep", "-n", "-z", "-I", "-F", ...(matchCase ? [] : ["-i"]), ...(wholeWord ? ["-w"] : []),
		"--untracked", "--no-color", "--no-column", "--no-recurse-submodules",
		"-e", query,
	];
}

/** A letter, digit, or underscore, as Git reads one for `-w`: only ASCII ones. */
const isWordCharacter = (character: string | undefined) => character !== undefined && /^[A-Za-z0-9_]$/.test(character);

/** Whether `length` characters at `at` stand as a whole word in `text`, a string or its characters: no word character just before or just after. */
export function standsAlone(text: string | readonly string[], at: number, length: number): boolean {
	return !isWordCharacter(text[at - 1]) && !isWordCharacter(text[at + length]);
}

const SPECIAL = /[.*+?^${}()|[\]\\]/g;

/**
 * Where every match of a query falls in a line, in order and not
 * overlapping, matching case as `matchCase` says, or by `ignoresCase`. With
 * `wholeWord`, only those that stand as whole words, as `git grep -w` takes
 * them: one that does not is passed over and the search goes on one
 * character later. Listing, marking, and replacing all find matches here, so
 * they cannot differ.
 */
export function matchesIn(text: string, query: string, wholeWord = false, matchCase = !ignoresCase(query)): number[] {
	const found: number[] = [];
	if (query === "") return found;
	// A pattern of the text as typed, so the places found are in `text` itself, whatever lowercasing would do to its length.
	const pattern = new RegExp(query.replace(SPECIAL, "\\$&"), matchCase ? "gu" : "giu");
	for (let match = pattern.exec(text); match !== null; match = pattern.exec(text)) {
		if (!wholeWord || standsAlone(text, match.index, match[0].length)) found.push(match.index);
		else pattern.lastIndex = match.index + (text.codePointAt(match.index)! > 0xffff ? 2 : 1);
	}
	return found;
}

/** A matching line as answered for the match at `found`: whole, or cut to `MATCH_TEXT_CHARACTERS` around it, so one long line cannot fill the answer. */
function answerAt(path: string, line: number, plain: string, found: number): TextMatch {
	const column = found + 1;
	if (plain.length <= MATCH_TEXT_CHARACTERS) return { path, line, column, text: plain, cutBefore: false, cutAfter: false };
	const start = Math.max(0, Math.min(found - BEFORE_MATCH, plain.length - MATCH_TEXT_CHARACTERS));
	const end = start + MATCH_TEXT_CHARACTERS;
	return { path, line, column, text: plain.slice(start, end), cutBefore: start > 0, cutAfter: end < plain.length };
}

/** A line without the carriage return of a Windows line ending. */
export const withoutReturn = (text: string) => (text.endsWith("\r") ? text.slice(0, -1) : text);

/** A matching line as answered, around its first match. */
export function matchOf(path: string, line: number, text: string, query: string, wholeWord = false, matchCase?: boolean): TextMatch {
	const plain = withoutReturn(text);
	return answerAt(path, line, plain, matchesIn(plain, query, wholeWord, matchCase)[0] ?? 0);
}

/** One matching line as Git printed it, without its line ending or a byte order mark. */
export interface GrepRecord {
	path: string;
	line: number;
	text: string;
}

/**
 * The records in `git grep -n -z` output, each `path NUL line NUL text` and
 * a line feed, at most `limit`. A record cut short at the end is left out,
 * and so is a path that is not a plain relative one. Read in order rather
 * than split, so a path holding a line feed is still read.
 */
export function grepRecords(output: string, limit = MAX_TEXT_MATCHES): GrepRecord[] {
	const records: GrepRecord[] = [];
	let at = 0;
	while (records.length < limit) {
		const pathEnd = output.indexOf("\0", at);
		const lineEnd = pathEnd < 0 ? -1 : output.indexOf("\0", pathEnd + 1);
		const textEnd = lineEnd < 0 ? -1 : output.indexOf("\n", lineEnd + 1);
		if (textEnd < 0) break;
		const path = output.slice(at, pathEnd);
		const line = Number(output.slice(pathEnd + 1, lineEnd));
		at = textEnd + 1;
		if (relativePathProblem(path) !== null || !Number.isInteger(line) || line < 1) continue;
		const text = output.slice(lineEnd + 1, textEnd);
		// The editor drops a byte order mark, so a column on the first line must not count it.
		records.push({ path, line, text: withoutReturn(line === 1 && text.startsWith("\uFEFF") ? text.slice(1) : text) });
	}
	return records;
}

/** The matching lines in `git grep -n -z` output, at most `limit`. */
export function parseGrepOutput(output: string, query: string, limit = MAX_TEXT_MATCHES, wholeWord = false, matchCase?: boolean): TextMatch[] {
	return grepRecords(output, limit).map(record => matchOf(record.path, record.line, record.text, query, wholeWord, matchCase));
}

/** One answer for each match of the records' lines, at most `limit`. A line with no match found here, as Git may fold a letter differently, gives none. */
export function eachMatch(records: readonly GrepRecord[], query: string, wholeWord: boolean, matchCase: boolean, limit = MAX_EACH_MATCHES): { matches: TextMatch[]; cut: boolean } {
	const matches: TextMatch[] = [];
	for (const { path, line, text } of records) {
		for (const found of matchesIn(text, query, wholeWord, matchCase)) {
			if (matches.length === limit) return { matches, cut: true };
			const answer = answerAt(path, line, text, found);
			const start = answer.cutBefore ? Math.max(0, Math.min(found - BEFORE_MATCH, text.length - MATCH_TEXT_CHARACTERS)) : 0;
			matches.push({ ...answer, at: found - start });
		}
	}
	return { matches, cut: false };
}

/** How many records `git grep -n -z` output holds: one line feed ends each, as the text of a line has none. */
export function recordsIn(output: string): number {
	let count = 0;
	for (let at = output.indexOf("\n"); at >= 0; at = output.indexOf("\n", at + 1)) count++;
	return count;
}

/**
 * The lines of some files that match, in the order given, at most `limit`,
 * as records, and whether there were more: what `git grep` would print, for
 * the mock engine and to check its answers.
 */
export function matchingRecords(files: readonly { path: string; text: string }[], query: string, limit = MAX_TEXT_MATCHES, wholeWord = false, matchCase?: boolean): { records: GrepRecord[]; more: boolean } {
	const records: GrepRecord[] = [];
	for (const { path, text } of files) {
		const lines = text.split("\n");
		if (lines.at(-1) === "") lines.pop();
		for (const [index, line] of lines.entries()) {
			if (matchesIn(line, query, wholeWord, matchCase).length === 0) continue;
			if (records.length === limit) return { records, more: true };
			records.push({ path, line: index + 1, text: withoutReturn(line) });
		}
	}
	return { records, more: false };
}

/** The matching lines of some files, as the main process would answer for them. */
export function searchTexts(files: readonly { path: string; text: string }[], query: string, limit = MAX_TEXT_MATCHES, wholeWord = false, matchCase?: boolean): { matches: TextMatch[]; cut: TextSearchCut | null } {
	const { records, more } = matchingRecords(files, query, limit, wholeWord, matchCase);
	return { matches: records.map(record => matchOf(record.path, record.line, record.text, query, wholeWord, matchCase)), cut: more ? "matches" : null };
}
