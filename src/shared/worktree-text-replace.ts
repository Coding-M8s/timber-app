/**
 * Replacing matches of a search across a worktree's files, from the side
 * panel's Search view. Pure: the main process reads and writes the files
 * (see src/bun/worktree-text-replace.ts), and the mock engine and the tests
 * use these too.
 */

import { relativePathProblem } from "./file-changes";
import { MAX_EACH_MATCHES, matchesIn, textQueryProblem, withoutReturn } from "./worktree-text-search";

/** A listed match: its line, and where it starts in it, both counted from 1. */
export interface ReplaceMatch {
	line: number;
	column: number;
}

/** A file's listed matches, and `version`, the file as the search read it. */
export interface ReplaceFile {
	path: string;
	version: string;
	matches: ReplaceMatch[];
}

/** What is searched for and what takes its place. */
export interface Replacement {
	query: string;
	replacement: string;
	matchCase: boolean;
	wholeWord: boolean;
}

/** Replace listed matches in files of a worktree. */
export interface WorktreeTextReplaceRequest extends Replacement {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	files: ReplaceFile[];
}

/** A file left as it was, and why, such as "changed on disk since the search". */
export interface SkippedFile {
	path: string;
	reason: string;
}

export type WorktreeTextReplaceResult =
	/** `files` are those written, with how many matches each had replaced. */
	| { outcome: "replaced"; files: { path: string; count: number }[]; skipped: SkippedFile[] }
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

/** A replacement longer than this is refused. */
export const MAX_REPLACEMENT = 1000;
export const NOT_REPLACED = "Nothing was replaced.";
export const CHANGED_SINCE = "changed on disk since the search";

const isPlace = (value: unknown) => Number.isInteger(value) && (value as number) >= 1;

function fileProblem(file: unknown): boolean {
	const { path, version, matches } = (file ?? {}) as Partial<ReplaceFile>;
	if (typeof path !== "string" || relativePathProblem(path) !== null || typeof version !== "string" || !Array.isArray(matches)) return true;
	return matches.length === 0 || matches.some(match => !isPlace(match?.line) || !isPlace(match?.column));
}

/** Why a request is not carried out at all, or null when it is. */
export function replaceRequestProblem(request: WorktreeTextReplaceRequest): string | null {
	const query = textQueryProblem(request.query);
	if (query !== null) return query;
	const { replacement, files } = request;
	if (typeof replacement !== "string" || /[\n\r\0]/.test(replacement)) return "The replacement holds a line break or a NUL character.";
	if (replacement.length > MAX_REPLACEMENT) return `The replacement is longer than ${MAX_REPLACEMENT} characters.`;
	if (!Array.isArray(files) || files.length > MAX_EACH_MATCHES || files.some(fileProblem)) return "The matches to replace could not be read.";
	const paths = new Set(files.map(file => file.path));
	return paths.size === files.length ? null : "A file is listed twice.";
}

/**
 * The text with the listed matches replaced, or null when one of them is no
 * longer a match where it was listed. Only the matches' own characters
 * change, so line endings stay as they are.
 */
export function replacedText(text: string, { query, replacement, matchCase, wholeWord }: Replacement, matches: readonly ReplaceMatch[]): { text: string; count: number } | null {
	const lines = text.split("\n");
	const wanted = new Map<number, Set<number>>();
	for (const { line, column } of matches) {
		const columns = wanted.get(line) ?? new Set();
		wanted.set(line, columns.add(column - 1));
	}
	let count = 0;
	for (const [line, columns] of wanted) {
		const whole = lines[line - 1];
		if (whole === undefined) return null;
		const found = new Set(matchesIn(withoutReturn(whole), query, wholeWord, matchCase));
		let next = whole;
		// From the end, so a replacement of another length does not move the ones before it.
		for (const at of [...columns].sort((a, b) => b - a)) {
			if (!found.has(at)) return null;
			// A match is as long as the query: case folding here never changes a letter's length.
			next = next.slice(0, at) + replacement + next.slice(at + query.length);
			count++;
		}
		lines[line - 1] = next;
	}
	return { text: lines.join("\n"), count };
}
