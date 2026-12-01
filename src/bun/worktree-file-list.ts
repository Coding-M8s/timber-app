import { messageOf } from "../shared/error-message";
import { type WorktreeFilesRequest, type WorktreeFilesResult, listedFiles, pathsOfListing, trackedOfStage } from "../shared/worktree-file-list";
import { type FindRepository, findListedWorktree } from "./listed-worktree";
import { type ReadGitRun, readGit } from "./read-git";

const NOT_LISTED = "The files were not listed.";
/** Git is stopped after this long for the files it does not ignore, and nothing is listed. */
const LIST_MILLISECONDS = 20_000;
/** Git is stopped after this long, or past this much output, for the ignored files, which can be many, as in `node_modules`; the others are still listed. */
const IGNORED_MILLISECONDS = 10_000;
const IGNORED_BYTES = 16 * 1024 * 1024;
const LIST_BYTES = 64 * 1024 * 1024;

export interface WorktreeFileListDependencies {
	/** The repository in the app's list, read again (see ./listed-worktree.ts). */
	findRepository: FindRepository;
	/** The Git executable. Tests may pass another. */
	git?: string;
}

/** Quick open's side in the main process. */
export interface WorktreeFileList {
	list(request: WorktreeFilesRequest): Promise<WorktreeFilesResult>;
}

/** Why a run of `git ls-files` gave no usable listing, or null when it did. Output cut short at its limit is usable, as far as it goes. */
function failureOf(run: ReadGitRun): string | null {
	if (!run.started) return `Could not run Git: ${messageOf(run.error)}`;
	if (run.truncated) return null;
	if (run.timedOut) return "Git took too long to list the files.";
	if (run.exitCode !== 0) return `Git could not list the files: ${run.stderr.trim() || `it ended with ${run.exitCode}`}`;
	return null;
}

/**
 * Every file of a worktree, for quick open, from `git ls-files`: the
 * tracked ones still on disk and the untracked ones Git does not ignore,
 * then, when asked, the ignored ones. Only a worktree Timber lists, in a
 * repository in the app's list, with its folder there. Read-only: Git runs
 * without optional locks and with `core.fsmonitor` off, so no index is
 * written and no monitor starts, and nothing else is read or written.
 * Submodules and nested repositories are left out, as Git lists their
 * folders and not their files. The ignored files are listed with a time
 * and size limit of their own, and when they run past it the others are
 * still answered, marked as not complete.
 */
export function createWorktreeFileList(dependencies: WorktreeFileListDependencies): WorktreeFileList {
	const { findRepository, git = "git" } = dependencies;
	const lsFiles = (cwd: string, args: readonly string[], limits: { timeoutMs: number; limitBytes: number }) =>
		readGit(["-c", "core.fsmonitor=false", "ls-files", "-z", ...args], { git, cwd, stderrBytes: 2000, ...limits });

	return {
		async list(request) {
			const listed = await findListedWorktree(findRepository, request.repository, request.worktree, NOT_LISTED);
			if (!listed.ok) return { outcome: "not-listed", message: listed.message };
			const cwd = request.worktree;
			const limits = { timeoutMs: LIST_MILLISECONDS, limitBytes: LIST_BYTES };
			const [stage, others, deleted, ignored] = await Promise.all([
				lsFiles(cwd, ["--stage"], limits),
				lsFiles(cwd, ["--others", "--exclude-standard"], limits),
				lsFiles(cwd, ["--deleted"], limits),
				request.ignored ? lsFiles(cwd, ["--others", "--ignored", "--exclude-standard"], { timeoutMs: IGNORED_MILLISECONDS, limitBytes: IGNORED_BYTES }) : null,
			]);
			for (const run of [stage, others, deleted]) {
				const failure = failureOf(run);
				if (failure !== null) return { outcome: "failed", message: `${failure} ${NOT_LISTED}` };
			}
			const gone = new Set(pathsOfListing(stdoutOf(deleted)));
			const kept = [...trackedOfStage(stdoutOf(stage)), ...pathsOfListing(stdoutOf(others))].filter(path => !gone.has(path));
			// Ignored files Git stopped listing are kept as far as they go, each path whole.
			const ignoredPaths = ignored === null ? [] : pathsOfListing(stdoutOf(ignored));
			const cut = [stage, others].some(isCut) || (ignored !== null && (isCut(ignored) || failureOf(ignored) !== null));
			return { outcome: "listed", ...listedFiles(kept, ignoredPaths, cut) };
		},
	};
}

const stdoutOf = (run: ReadGitRun) => run.started ? run.stdout : "";
const isCut = (run: ReadGitRun) => run.started && run.truncated;
