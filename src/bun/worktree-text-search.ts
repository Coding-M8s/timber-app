import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { join } from "node:path";
import { messageOf } from "../shared/error-message";
import {
	type GrepRecord, MAX_TEXT_MATCHES, type SearchedFile, TEXT_SEARCH_MILLISECONDS, type TextSearchCut, type WorktreeTextSearchRequest, type WorktreeTextSearchResult, eachMatch, grepArguments, grepRecords, ignoresCase, matchOf, recordsIn, textQueryProblem, withoutReturn,
} from "../shared/worktree-text-search";
import { type FileContent, MAX_FILE_BYTES } from "../shared/worktree-files";
import { type FindRepository, type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { type ReadGitRun, readGit } from "./read-git";
import { readPlainFile } from "./worktree-files";

const NOT_SEARCHED = "The files were not searched.";
/** Git is stopped past this much output too, as a few very long lines could fill it before the match limit. */
const SEARCH_BYTES = 8 * 1024 * 1024;
/** How many matched files are read at once, for `each`. */
const READS_AT_ONCE = 8;

/** A name for a file's text, to tell later that it holds the same. */
export const versionOf = (text: string) => createHash("sha256").update(text).digest("hex");

export interface WorktreeTextSearchDependencies {
	/**
	 * The repository in the app's list (see ./listed-worktree.ts). With
	 * `known` and `fresh`, the last listing is enough when it lists the
	 * worktree, as a launch decides, so a search after each pause in typing
	 * does not wait for `timber ls`, which takes most of a second on a large
	 * repository.
	 */
	findRepository: FindRepository | LaunchFinders;
	/** The Git executable. Tests may pass another. */
	git?: string;
	/** Tests may pass shorter limits. */
	timeoutMs?: number;
	maxMatches?: number;
}

/** The search in files box's side in the main process. */
export interface WorktreeTextSearch {
	/** Search a worktree's files, stopping the search still running, which answers `stopped`. */
	search(request: WorktreeTextSearchRequest): Promise<WorktreeTextSearchResult>;
	/** Stop the search still running, if any. */
	stop(): void;
}

/** Why a run of `git grep` gave no usable answer, or null when it did. No match is exit code 1; a run stopped at a limit answers what it found. */
function failureOf(run: ReadGitRun): string | null {
	if (!run.started) return `Could not run Git: ${messageOf(run.error)}`;
	if (run.truncated || run.timedOut) return null;
	if (run.exitCode === 0 || run.exitCode === 1) return null;
	return `Git could not search the files: ${run.stderr.trim() || `it ended with ${run.exitCode}`}`;
}

/** Which limit cut the answer short, or null when none did. */
function cutOf(run: Extract<ReadGitRun, { started: true }>, found: number, maxMatches: number): TextSearchCut | null {
	if (run.timedOut) return "time";
	return run.truncated || found > maxMatches ? "matches" : null;
}

/** Why the matches of a file holding this are not replaced. */
function contentProblem(content: Exclude<FileContent, { kind: "text" }>): string {
	if (content.kind === "too-large") return `larger than ${MAX_FILE_BYTES / 1024} KB or too long to edit here`;
	return "not UTF-8 text";
}

/**
 * What a matched file holds now: its version, when it is a plain file, not a
 * link, and still has every line Git printed, so the listed matches are of
 * this text.
 */
async function searchedFile(root: string, path: string, records: readonly GrepRecord[]): Promise<SearchedFile> {
	const expected = join(root, ...path.split("/"));
	const real = await realpath(expected).catch(() => null);
	if (real === null) return { problem: "no longer there" };
	if (real !== expected) return { problem: "a link, or inside one" };
	const read = await readPlainFile(real, path, "");
	if (read.outcome !== "read") return { problem: "could not be read" };
	if (read.content.kind !== "text") return { problem: contentProblem(read.content) };
	const lines = read.content.text.split("\n");
	const same = records.every(record => withoutReturn(lines[record.line - 1] ?? "") === record.text);
	return same ? { version: versionOf(read.content.text) } : { problem: "changed while it was searched" };
}

/** Each matched file as it is now, a few read at a time, until stopped. */
async function searchedFiles(worktree: string, records: readonly GrepRecord[], signal: AbortSignal): Promise<Record<string, SearchedFile>> {
	const byPath = new Map<string, GrepRecord[]>();
	for (const record of records) {
		const same = byPath.get(record.path);
		if (same) same.push(record);
		else byPath.set(record.path, [record]);
	}
	const root = await realpath(worktree);
	const queue = [...byPath];
	const files: [string, SearchedFile][] = [];
	const next = async () => {
		for (let entry = queue.shift(); entry !== undefined && !signal.aborted; entry = queue.shift()) {
			files.push([entry[0], await searchedFile(root, entry[0], entry[1])]);
		}
	};
	await Promise.all(Array.from({ length: READS_AT_ONCE }, next));
	return Object.fromEntries(files);
}

/** What a finished run of `git grep` answers. */
async function answerOf(request: WorktreeTextSearchRequest, run: Extract<ReadGitRun, { started: true }>, maxMatches: number, signal: AbortSignal): Promise<WorktreeTextSearchResult> {
	const { query } = request;
	const wholeWord = request.wholeWord === true;
	const matchCase = request.matchCase ?? !ignoresCase(query);
	const records = grepRecords(run.stdout, maxMatches);
	const cut = cutOf(run, recordsIn(run.stdout), maxMatches);
	if (request.each !== true) return { outcome: "found", matches: records.map(record => matchOf(record.path, record.line, record.text, query, wholeWord, matchCase)), cut };
	const each = eachMatch(records, query, wholeWord, matchCase);
	const shown = new Set(each.matches.map(match => match.path));
	let files: Record<string, SearchedFile>;
	try {
		files = await searchedFiles(request.worktree, records.filter(record => shown.has(record.path)), signal);
	} catch (error) {
		// The worktree's folder can go between Git's read and ours.
		return { outcome: "failed", message: `${messageOf(error)} ${NOT_SEARCHED}` };
	}
	return { outcome: "found", matches: each.matches, cut: each.cut ? "rows" : cut, files };
}

/**
 * Searches the text of every file of a worktree with `git grep`, run as an
 * executable with an argument array, never through a shell: literal text,
 * case ignored unless the query has a capital letter, only whole words when
 * asked, binary files and
 * files Git ignores skipped. Only a worktree Timber lists, in a repository
 * in the app's list, with its folder there. Read-only: Git runs without
 * optional locks and with `core.fsmonitor` off, so nothing is written. At
 * most `MAX_TEXT_MATCHES` lines, within `TEXT_SEARCH_MILLISECONDS`; Git is
 * stopped at either limit and the lines found by then are answered. One
 * search runs at a time: a new one, or `stop`, stops Git for the one before.
 */
export function createWorktreeTextSearch(dependencies: WorktreeTextSearchDependencies): WorktreeTextSearch {
	const { findRepository, git = "git", timeoutMs = TEXT_SEARCH_MILLISECONDS, maxMatches = MAX_TEXT_MATCHES } = dependencies;
	let running: AbortController | null = null;
	const stop = () => {
		running?.abort();
		running = null;
	};

	return {
		stop,
		async search(request) {
			stop();
			const problem = textQueryProblem(request.query);
			if (problem !== null) return { outcome: "failed", message: `${problem} ${NOT_SEARCHED}` };
			const mine = new AbortController();
			running = mine;
			const listed = await findListedWorktree(findRepository, request.repository, request.worktree, NOT_SEARCHED);
			if (mine.signal.aborted) return { outcome: "stopped" };
			if (!listed.ok) return { outcome: "not-listed", message: listed.message };
			// One line more than the limit is read, so a search with exactly the limit's lines is not called cut short.
			const run = await readGit(grepArguments(request.query, request.wholeWord === true, request.matchCase), {
				git, cwd: request.worktree, timeoutMs, limitBytes: SEARCH_BYTES, limitLines: maxMatches + 1, stderrBytes: 2000, signal: mine.signal,
			});
			const failure = failureOf(run);
			const answer: WorktreeTextSearchResult = mine.signal.aborted || failure !== null || !run.started
				? { outcome: "failed", message: `${failure} ${NOT_SEARCHED}` }
				: await answerOf(request, run, maxMatches, mine.signal);
			if (running === mine) running = null;
			return mine.signal.aborted ? { outcome: "stopped" } : answer;
		},
	};
}
