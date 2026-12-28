import { type FileChange, MAX_STATUS_BYTES, committedNamesArguments, contentSinceArguments, isCommitHash, parseNameStatus, parseNumstatPaths, parseStatus, savedBaseRef, statusArguments } from "../shared/file-changes";
import { type FileOverlapsRequest, type FileOverlapsResult, changedPaths, fileOverlaps } from "../shared/file-overlaps";
import type { Repository, Worktree } from "../shared/model";
import { inBatches } from "./file-changes";
import { listedIn } from "../shared/listed-worktree";
import { type LaunchFinders, isFolder } from "./listed-worktree";
import { readGit } from "./read-git";

/** A Git command of this read is stopped after this long. */
const GIT_MILLISECONDS = 20_000;

/** Worktrees read at once, so a board with many workers does not start them all together. */
const WORKTREES_AT_ONCE = 4;

export interface FileOverlapsDependencies {
	/** `known` is asked first, so a read after an agent's turn runs no `timber ls`. */
	findRepository: LaunchFinders;
	git?: string;
	timeoutMilliseconds?: number;
}

export interface FileOverlaps {
	read(request: FileOverlapsRequest): Promise<FileOverlapsResult>;
}

/**
 * Which files the worktrees of a repository both change (issue 1234),
 * committed since each one's saved base or not. Everything here only reads:
 * Git takes no lock and rewrites no index.
 *
 * A worktree's changes are what its commits since the branch point changed,
 * tree to tree, and what `git status` lists. With no base to compare with,
 * as on the primary checkout, only the second, as the Changes view does.
 */
export function createFileOverlaps({ findRepository, git = "git", timeoutMilliseconds = GIT_MILLISECONDS }: FileOverlapsDependencies): FileOverlaps {
	const ask = (cwd: string, args: readonly string[]) => readGit(["-c", "core.fsmonitor=false", ...args], { git, cwd, timeoutMs: timeoutMilliseconds, limitBytes: MAX_STATUS_BYTES });

	/** What Git printed, cut short at the limit or not, or null when it failed. */
	async function output(cwd: string, args: readonly string[]): Promise<{ text: string; truncated: boolean } | null> {
		const answer = await ask(cwd, args);
		if (!answer.started || answer.timedOut || (!answer.truncated && answer.exitCode !== 0)) return null;
		return { text: answer.stdout, truncated: answer.truncated };
	}

	/** The branch point with the saved base, null when there is none to compare with, undefined when Git did not answer. */
	async function branchPoint(worktree: Worktree): Promise<string | null | undefined> {
		const base = savedBaseRef(worktree.base);
		if (!base.ok) return null;
		const answer = await ask(worktree.path, ["merge-base", base.ref, "HEAD"]);
		if (!answer.started || answer.timedOut) return undefined;
		const commit = answer.stdout.trim();
		return answer.exitCode === 0 && isCommitHash(commit) ? commit : null;
	}

	/**
	 * The paths both the commits and the status name whose file is as it was
	 * at the branch point, as after a change was undone and not committed yet.
	 * Git is asked only when there is such a path.
	 */
	async function undone(worktree: string, commit: string, committed: readonly string[], status: readonly FileChange[]): Promise<Set<string>> {
		const uncommitted = new Set(changedPaths(status.filter(file => file.area !== "conflicted")));
		const both = committed.filter(path => uncommitted.has(path));
		if (both.length === 0) return new Set();
		const content = await output(worktree, contentSinceArguments(commit));
		// A failed or cut read drops nothing.
		if (content === null || content.truncated) return new Set();
		const named = parseNumstatPaths(content.text);
		return new Set(both.filter(path => !named.has(path)));
	}

	/** The paths a worktree changes, or null when Git could not say. */
	async function pathsOf(worktree: Worktree): Promise<string[] | null> {
		const commit = await branchPoint(worktree);
		if (commit === undefined) return null;
		const [status, since] = await Promise.all([
			output(worktree.path, statusArguments()),
			commit === null ? { text: "", truncated: false } : output(worktree.path, committedNamesArguments(commit)),
		]);
		if (status === null || since === null) return null;
		const files = parseStatus(status.text);
		const committed = changedPaths(parseNameStatus(since.text));
		const dropped = commit === null ? new Set<string>() : await undone(worktree.path, commit, committed, files);
		return [...new Set([...committed, ...changedPaths(files)])].filter(path => !dropped.has(path));
	}

	/** The repository as last listed when that names every worktree asked for, else read again. */
	async function listing({ repository, worktrees }: FileOverlapsRequest): Promise<Repository | null> {
		const known = await findRepository.known(repository).catch(() => null);
		if (known !== null && worktrees.every(path => known.worktrees.some(worktree => worktree.path === path))) return known;
		return findRepository.fresh(repository).catch(() => null);
	}

	return {
		async read(request) {
			const listed = await listing(request);
			if (listed === null || !listed.available || listed.failure !== null) {
				return { ok: false, message: `Timber could not list the worktrees of ${request.repository}, so no files were compared.` };
			}
			const targets = [...new Set(request.worktrees)].flatMap(path => {
				const found = listedIn(listed, request.repository, path, "No files were compared.", () => isFolder(path));
				return found.ok ? [found.worktree] : [];
			});
			const read = await inBatches(targets, async worktree => ({ worktree: worktree.path, paths: await pathsOf(worktree) }), WORKTREES_AT_ONCE);
			return {
				ok: true,
				overlaps: fileOverlaps(read.flatMap(({ worktree, paths }) => paths === null ? [] : [{ worktree, paths }])),
				unread: read.flatMap(({ worktree, paths }) => paths === null ? [worktree] : []),
			};
		},
	};
}
