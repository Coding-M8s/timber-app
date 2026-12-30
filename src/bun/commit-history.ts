import { messageOf } from "../shared/error-message";
import {
	type CommitFileDiffRequest, type CommitFileDiffResult, type CommitFilesRequest, type CommitFilesResult, type CommitHistoryRequest, type CommitHistoryResult,
	HISTORY_MILLISECONDS, commitFileDiffArguments, commitFileProblem, commitFilesArguments, commitMessageArguments, historyArguments, historyInput,
	historyRequestProblem, parseCommitFiles, parseHistory, parseRefTips, parseWorktreeHeads, readCommitMessage, refTipsArguments, tipArguments,
} from "../shared/commit-history";
import { type CommitImageRequest, type DiffImageResult, diffImageSides } from "../shared/diff-images";
import { MAX_DIFF_BYTES, MAX_STATUS_BYTES, isCommitHash, parseNameStatus, readDiffOutput } from "../shared/file-changes";
import { readBlobImage } from "./diff-images";
import { type FindRepository, type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { type ReadGitRun, readGit } from "./read-git";

const NOT_READ = "The history was not read.";
const FILES_NOT_READ = "Its files were not read.";
/** One page is a few kilobytes; this leaves room for long names and many refs. */
const PAGE_BYTES = 1024 * 1024;

export interface CommitHistoryDependencies {
	/** The repository in the app's list. With `known` and `fresh`, the last listing is enough, as for the Changes view. */
	findRepository: FindRepository | LaunchFinders;
	/** The Git executable. Tests may pass another. */
	git?: string;
	/** Tests may pass a shorter limit. */
	timeoutMs?: number;
}

/** The Changes view's graph in the main process (issue 836). */
export interface CommitHistory {
	/** One page of the worktree's history. Stops the read still running for the same worktree, which answers `stopped`. */
	read(request: CommitHistoryRequest): Promise<CommitHistoryResult>;
	/** The files and message of one commit. */
	files(request: CommitFilesRequest): Promise<CommitFilesResult>;
	/** One file's diff in a commit, against its first parent. */
	fileDiff(request: CommitFileDiffRequest): Promise<CommitFileDiffResult>;
	/** One side of a picture a commit changed (see `readCommitImage` in src/shared/engine.ts). */
	image(request: CommitImageRequest): Promise<DiffImageResult>;
}

/** Why a run gave no answer, or null when it did. With `cutIsAnswer`, Git stopped at its byte limit answered the start. */
function runProblem(run: ReadGitRun, { cutIsAnswer = false } = {}): string | null {
	if (!run.started) return `Could not run Git: ${messageOf(run.error)}`;
	if (run.timedOut) return "Git took too long.";
	if (cutIsAnswer && run.truncated) return null;
	if (run.exitCode !== 0) return run.stderr.trim() || "Git failed.";
	return null;
}

const output = (run: ReadGitRun): string => run.started ? run.stdout : "";

/**
 * Reads a worktree's history for the graph, a commit's files, and one file's
 * diff in it.
 *
 * - Only a worktree Timber lists, of a repository in the app's list, whose
 *   folder is there (`findListedWorktree`), as for the Changes view.
 * - Read-only: Git runs as an executable with an argument array, without
 *   optional locks (`readGit`), with a time limit and a byte limit, and
 *   nothing is written.
 * - A commit is named only by its full hash, a branch only as a full ref
 *   after `--end-of-options`, and the tips of a page go on standard input,
 *   so none can be read as an option or a range.
 * - A page goes on from the tips the first page started from, so a commit
 *   or a fetch between pages never shifts the rows.
 */
export function createCommitHistory({ findRepository, git = "git", timeoutMs = HISTORY_MILLISECONDS }: CommitHistoryDependencies): CommitHistory {
	const running = new Map<string, AbortController>();
	const run = (cwd: string, args: string[], limitBytes: number, extra: { input?: string; signal?: AbortSignal } = {}) =>
		readGit(args, { git, cwd, timeoutMs, limitBytes, stderrBytes: 2000, ...extra });

	/** The commits the first page starts from, or null when there are none to show. */
	async function firstTips(request: CommitHistoryRequest, signal: AbortSignal): Promise<{ tips: string[] } | { problem: string } | null> {
		const tip = await run(request.worktree, tipArguments(request.scope, request.ref), 4096, { signal });
		const head = output(tip).trim();
		if (request.scope !== "all") {
			if (isCommitHash(head)) return { tips: [head] };
			// `--verify --quiet` ends with 1 and prints nothing when the revision names no commit: no commit yet, or no such branch.
			if (tip.started && !tip.timedOut && tip.exitCode === 1) return null;
			return { problem: runProblem(tip) ?? "Git's answer could not be read." };
		}
		const [refs, worktrees] = await Promise.all([
			run(request.worktree, refTipsArguments(), MAX_STATUS_BYTES, { signal }),
			run(request.worktree, ["worktree", "list", "--porcelain"], MAX_STATUS_BYTES, { signal }),
		]);
		const problem = runProblem(refs) ?? runProblem(worktrees);
		if (problem !== null) return { problem };
		const tips = [...new Set([...(isCommitHash(head) ? [head] : []), ...parseWorktreeHeads(output(worktrees)), ...parseRefTips(output(refs))])];
		return tips.length === 0 ? null : { tips };
	}

	async function read(request: CommitHistoryRequest, signal: AbortSignal): Promise<CommitHistoryResult> {
		const problem = historyRequestProblem(request);
		if (problem !== null) return { outcome: "failed", message: `${problem} ${NOT_READ}` };
		const found = await findListedWorktree(findRepository, request.repository, request.worktree, NOT_READ);
		if (!found.ok) return { outcome: "not-listed", message: found.message };
		let tips = request.tips;
		if (tips === null) {
			const first = await firstTips(request, signal);
			if (signal.aborted) return { outcome: "stopped" };
			if (first === null) return { outcome: "empty" };
			if ("problem" in first) return { outcome: "failed", message: first.problem };
			tips = first.tips;
		}
		const answer = await run(request.worktree, historyArguments(request.skip), PAGE_BYTES, { input: historyInput(tips), signal });
		if (signal.aborted) return { outcome: "stopped" };
		const failure = runProblem(answer);
		if (failure !== null) return { outcome: "failed", message: failure };
		if (answer.started && answer.truncated) return { outcome: "failed", message: "Git's answer was too long to read." };
		return { outcome: "read", ...parseHistory(output(answer)), tips };
	}

	async function files(request: CommitFilesRequest): Promise<CommitFilesResult> {
		if (typeof request.commit !== "string" || !isCommitHash(request.commit)) return { outcome: "failed", message: `That is not a commit's full hash. ${FILES_NOT_READ}` };
		const found = await findListedWorktree(findRepository, request.repository, request.worktree, FILES_NOT_READ);
		if (!found.ok) return { outcome: "not-listed", message: found.message };
		const [shown, names, counts] = await Promise.all([
			run(request.worktree, commitMessageArguments(request.commit), PAGE_BYTES),
			run(request.worktree, commitFilesArguments(request.commit, "--name-status"), MAX_STATUS_BYTES),
			run(request.worktree, commitFilesArguments(request.commit, "--numstat"), MAX_STATUS_BYTES),
		]);
		const problem = runProblem(shown, { cutIsAnswer: true }) ?? runProblem(names, { cutIsAnswer: true }) ?? runProblem(counts, { cutIsAnswer: true });
		if (problem !== null) return { outcome: "failed", message: problem };
		const listed = parseCommitFiles(output(names), output(counts));
		return { outcome: "read", message: readCommitMessage(output(shown)), files: listed.files, more: listed.more || (names.started && names.truncated) };
	}

	async function fileDiff(request: CommitFileDiffRequest): Promise<CommitFileDiffResult> {
		if (typeof request.commit !== "string" || !isCommitHash(request.commit)) return { outcome: "failed", message: "That is not a commit's full hash. The diff was not read." };
		const problem = commitFileProblem(request.file);
		if (problem !== null) return { outcome: "failed", message: `${problem} The diff was not read.` };
		const found = await findListedWorktree(findRepository, request.repository, request.worktree, "The diff was not read.");
		if (!found.ok) return { outcome: "not-listed", message: found.message };
		const answer = await run(request.worktree, commitFileDiffArguments(request.commit, request.file), MAX_DIFF_BYTES);
		const failure = runProblem(answer, { cutIsAnswer: true });
		if (failure !== null) return { outcome: "failed", message: failure };
		return { outcome: "read", file: null, diff: readDiffOutput(output(answer), answer.started && answer.truncated) };
	}

	/**
	 * One side of a picture of a commit. The file must be one the commit
	 * changed, as its list has it: any other file of its tree would otherwise
	 * be readable.
	 */
	async function image(request: CommitImageRequest): Promise<DiffImageResult> {
		const notRead = "The picture was not read.";
		const { commit, file, worktree, side } = request;
		if (typeof commit !== "string" || !isCommitHash(commit)) return { outcome: "failed", message: `That is not a commit's full hash. ${notRead}` };
		const problem = commitFileProblem(file);
		if (problem !== null) return { outcome: "failed", message: `${problem} ${notRead}` };
		const found = await findListedWorktree(findRepository, request.repository, worktree, notRead);
		if (!found.ok) return { outcome: "not-listed", message: found.message };
		// A list cut short answers as a failure: only a file seen in it is read.
		const names = await run(worktree, commitFilesArguments(commit, "--name-status"), MAX_STATUS_BYTES);
		const unlisted = runProblem(names);
		if (unlisted !== null) return { outcome: "failed", message: unlisted };
		const changed = parseNameStatus(output(names)).find(each => each.kind === file.kind && each.path === file.path && each.previousPath === file.previousPath);
		if (changed === undefined) return { outcome: "failed", message: `That is not a file the commit changed. ${notRead}` };
		if (!diffImageSides(changed.kind).includes(side)) return { outcome: "absent" };
		const path = side === "before" ? changed.previousPath ?? changed.path : changed.path;
		return readBlobImage(`${commit}${side === "before" ? "^1" : ""}:${path}`, path, { git, cwd: worktree, timeoutMs });
	}

	/** Runs `work`, turning a throw into a failure. */
	async function guarded<Result>(work: () => Promise<Result>, failed: (message: string) => Result): Promise<Result> {
		try {
			return await work();
		} catch (error) {
			return failed(messageOf(error));
		}
	}
	const failed = (message: string) => ({ outcome: "failed" as const, message });

	return {
		async read(request) {
			// By worktree, so the graphs of two windows' worktrees never stop each other's.
			const key = typeof request.worktree === "string" ? request.worktree : "";
			running.get(key)?.abort();
			const mine = new AbortController();
			running.set(key, mine);
			try {
				return await guarded(() => read(request, mine.signal), failed);
			} finally {
				if (running.get(key) === mine) running.delete(key);
			}
		},
		files: request => guarded(() => files(request), failed),
		fileDiff: request => guarded(() => fileDiff(request), failed),
		image: request => guarded(() => image(request), failed),
	};
}
