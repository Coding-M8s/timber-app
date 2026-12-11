import { messageOf } from "../shared/error-message";
import {
	MAX_TEXT_MATCHES, TEXT_SEARCH_MILLISECONDS, type TextSearchCut, type WorktreeTextSearchRequest, type WorktreeTextSearchResult, grepArguments, parseGrepOutput, recordsIn, textQueryProblem,
} from "../shared/worktree-text-search";
import { type FindRepository, type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { type ReadGitRun, readGit } from "./read-git";

const NOT_SEARCHED = "The files were not searched.";
/** Git is stopped past this much output too, as a few very long lines could fill it before the match limit. */
const SEARCH_BYTES = 8 * 1024 * 1024;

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
			const run = await readGit(grepArguments(request.query, request.wholeWord === true), {
				git, cwd: request.worktree, timeoutMs, limitBytes: SEARCH_BYTES, limitLines: maxMatches + 1, stderrBytes: 2000, signal: mine.signal,
			});
			if (running === mine) running = null;
			if (mine.signal.aborted) return { outcome: "stopped" };
			const failure = failureOf(run);
			if (failure !== null || !run.started) return { outcome: "failed", message: `${failure} ${NOT_SEARCHED}` };
			const matches = parseGrepOutput(run.stdout, request.query, maxMatches, request.wholeWord === true);
			return { outcome: "found", matches, cut: cutOf(run, recordsIn(run.stdout), maxMatches) };
		},
	};
}
