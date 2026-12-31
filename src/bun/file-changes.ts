import { lstat, readlink } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { COMMIT_ARGUMENTS, COMMIT_COMMAND_LINE, type CommitRequest, type CommitResult, type GitOperation, NOT_COMMITTED, OPERATION_MARKERS, commitBlocker, emptyMessage, operationOf } from "../shared/commit-staged";
import {
	type BaseComparison, type ChangedFileTextResult, type FileChange, type FileChangesRequest, type FileChangesResult, type FileDiffRequest, type FileDiffResult, type LineCounts,
	MAX_DIFF_BYTES, MAX_LISTED_FILES, MAX_STATUS_BYTES, addedLineNumbers, baseContentArguments, baseNamesArguments, commitArguments, committedNamesArguments, countAddedLines, diffArguments, isCommitHash, parseNameStatus, parseNumstat,
	parseStatus, readDiffOutput, savedBaseRef, sinceBase, statusArguments, uncommittedContentArguments, unchangedBinaryCandidate, unstagedOver, withChangedContent, withLineCounts, withUnstagedArguments, withoutUnchangedBinaries,
} from "../shared/file-changes";
import { type IndexAction, type IndexWriteRequest, type IndexWriteResult, describeGitCommand } from "../shared/index-writes";
import { type DiffImageResult, type FileImageRequest, diffImageSides } from "../shared/diff-images";
import { readBlobImage, readDiskImage } from "./diff-images";
import { type ChangeListing, INCOMPLETE_REQUEST, NOT_DISCARDED, NOT_WRITTEN, planDiscard, planIndexWrite, NO_CHANGES_READ, diffTargetProblem, writeRequestReadable } from "../shared/change-writes";
import { type GenerateKind, MAX_GENERATE_LOG_BYTES, type WorktreePart, NO_COMMITS_AHEAD, commitGenerateBlocker, cutDiff } from "../shared/generate-text";
import { type FinishOperationRequest, type FinishOperationResult, NO_EDITOR, NOT_FINISHED, NOT_RESOLVED, type OperationState, type ResolveConflictRequest, type ResolveConflictResult, planFinish, planResolve, resolveRequestReadable, settleFinish } from "../shared/conflicts";
import { type DiscardRequest, type DiscardResult, discardPaths, filesPutBack } from "../shared/discard-files";
import type { GitWritePlan, GitWriteRan, GitWrites } from "./git-writes";
import { putBackProblem } from "./put-back";
import { buildStash } from "./stash-files";
import { runStashAction } from "./stash-actions";
import { NOTHING_CHANGED, type StashActionRequest, type StashActionResult } from "../shared/stash-actions";
import { NOT_STASHED, type StashRequest, type StashResult, decideStash, stashBranch, stashRequestReadable, typedStashMessage } from "../shared/stash-files";
import type { WhyNot } from "./repository-list";
import type { ArenaBase } from "../shared/arenas";
import type { Worktree } from "../shared/model";
import { type FindRepository, type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { createChangedFile } from "./changed-file";
import { messageOf } from "../shared/error-message";
import { readGit } from "./read-git";
import { baseName } from "../shared/base-name";
import { parseRemoteNames } from "../shared/fallback-base";

/** Git is stopped when it takes longer than this, so a stuck read cannot hold the tab forever. */
const GIT_MILLISECONDS = 20_000;

/** Standard error is kept up to this many bytes, for the message when Git fails. */
const STDERR_BYTES = 4096;

/** Putting back many files of a large repository may take longer than a stage does. */
const STASH_MILLISECONDS = 60_000;

/** A commit runs the person's hooks, which may run a whole test suite: Git is stopped only after this long. */
export const COMMIT_MILLISECONDS = 10 * 60_000;

export interface FileChangesDependencies {
	/**
	 * The repository in the app's list, read again (see ./listed-worktree.ts). With `known` and `fresh`, the last listing
	 * is enough for a read, so an edit does not run `timber ls` before the Changes read it caused (issue 867); writes keep
	 * the finder of `writes`.
	 */
	findRepository: FindRepository | LaunchFinders;
	/** The Git executable. Tests may pass another. */
	git?: string;
	/** How long Git may take. Tests shorten it. */
	timeoutMilliseconds?: number;
	/** Runs staging, unstaging, discarding, and committing (see ./git-writes.ts). Without it, all are refused. */
	writes?: GitWrites;
	/** How long a commit may take. Tests shorten it. */
	commitMilliseconds?: number;
	/**
	 * The pinned base of the arena that has an attempt in this folder, or null (see ./arenas.ts, issue 920). Timber saves
	 * no base for an attempt, so this is asked only when the worktree has none saved and is not the primary checkout.
	 * Read-only. Without it, an attempt has no base, as before.
	 */
	attemptBase?: (repository: string, worktree: string) => Promise<ArenaBase | null>;
}

/**
 * The Changes view's side in the main process: the changed files of a
 * worktree and the diff of one, read-only; staging and unstaging files,
 * which write only the index; discarding files' changes, which writes only
 * the files named; and committing what is staged.
 */
export interface FileChanges {
	read(request: FileChangesRequest): Promise<FileChangesResult>;
	diff(request: FileDiffRequest): Promise<FileDiffResult>;
	/** One side of a changed picture of the list (see `readFileImage` in src/shared/engine.ts). Read-only. */
	image(request: FileImageRequest): Promise<DiffImageResult>;
	/** The text of one file of the list, for the unchanged lines of its diff, or why not (see ./changed-file.ts). Read-only. */
	readChangedFile(request: FileDiffRequest): Promise<ChangedFileTextResult>;
	/** One file as Git lists it now, with the files listed for its paths, for deciding what may be read of it (see ./changed-file.ts). Read-only. */
	listedFile(request: FileDiffRequest): Promise<ListedFile>;
	stage(request: IndexWriteRequest): Promise<IndexWriteResult>;
	unstage(request: IndexWriteRequest): Promise<IndexWriteResult>;
	discard(request: DiscardRequest, whyNot?: WhyNot): Promise<DiscardResult>;
	/** Stash some files of the Uncommitted list, staged, unstaged, and untracked (issue 1607). */
	stash(request: StashRequest): Promise<StashResult>;
	/** Pop, Apply, or Drop one stash of the list (issue 1608, ./stash-actions.ts). */
	stashAction(request: StashActionRequest): Promise<StashActionResult>;
	commit(request: CommitRequest): Promise<CommitResult>;
	resolveConflict(request: ResolveConflictRequest): Promise<ResolveConflictResult>;
	finishOperation(request: FinishOperationRequest): Promise<FinishOperationResult>;
	/**
	 * What an agent is given to write text from, read-only, or why there is
	 * nothing to give: the staged diff, or the commit messages and the
	 * committed diff of the branch since it left its base. `base` is the pull
	 * request form's, as a branch on the remote, or null for the saved one.
	 */
	generationInput(kind: GenerateKind, worktree: Worktree, base: string | null): Promise<GenerationInput>;
	/** What an agent must not change, as one text for each part, to compare before and after. A part Git could not read is null. Read-only. */
	worktreeState(worktree: string): Promise<WorktreeState>;
}

/** The file asked for as the status lists it now, null when it is not, and every file listed for its path and previous path. */
type ListedFile =
	| { outcome: "read"; file: FileChange | null; listed: FileChange[]; commit: string | null }
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

export type GenerationInput = { ok: true; data: string; leftOut: number | null } | { ok: false; message: string };

export type WorktreeState = Record<WorktreePart, string | null>;

/** The arguments of the diff to describe, and any text that goes before it, or why there is nothing to describe. */
type DiffInput = { ok: true; args: string[]; log: string } | { ok: false; message: string };

/** Two reads of a worktree that differ, in the order they are told. A part that could not be read in either counts as changed: nothing shows that it is not. */
export function changedParts(before: WorktreeState, after: WorktreeState): WorktreePart[] {
	return (["files", "index", "HEAD", "refs", "stash"] as const).filter(part => before[part] === null || before[part] !== after[part]);
}

/** A whole diff is read up to this many bytes before it is cut: far more than an agent is given. */
const MAX_GENERATE_READ_BYTES = 8 * 1024 * 1024;

/** Git did not print a diff that was asked for; the message is Git's. */
class DiffUnread extends Error {}

/** A whole diff as `diffArguments` gives one file's, with renames found, and nothing of the person's config run: no external diff, no text conversion. */
const WHOLE_DIFF = ["-c", "diff.autoRefreshIndex=false", "-c", "diff.noprefix=false", "-c", "diff.mnemonicPrefix=false", "diff", "--no-color", "--no-ext-diff", "--no-textconv", "-M"];

type GitRun = { ok: true; text: string; truncated: boolean } | { ok: false; message: string };

type FileList = { ok: true; files: FileChange[]; truncated: boolean } | { ok: false; message: string };

/** A commit hash is far shorter than this. */
const HASH_BYTES = 1024;

/** An untracked file larger than this is not read to count its lines: it shows no counts. */
export const MAX_COUNTED_BYTES = 16 * 1024 * 1024;
/** At most this many bytes of untracked files are read to count their lines for one list; the files after show no counts. */
export const MAX_COUNTED_TOTAL_BYTES = 64 * 1024 * 1024;

/** Files looked at on disk at once, for their counts and versions. */
const DISK_BATCH = 32;

const NO_COUNTS: LineCounts = { added: null, removed: null };

/** Each item through `work`, `size` at a time, in order. */
export async function inBatches<T, R>(items: readonly T[], work: (item: T) => Promise<R>, size = DISK_BATCH): Promise<R[]> {
	const done: R[] = [];
	for (let index = 0; index < items.length; index += size) done.push(...await Promise.all(items.slice(index, index + size).map(work)));
	return done;
}

/**
 * The lines of an untracked file, as `git diff --no-index` counts them. A
 * link counts as the one line of its target, as Git shows it, and is never
 * followed. A folder, a file larger than `MAX_COUNTED_BYTES` or than what
 * is left of `budget`, or one that is gone shows none.
 */
async function untrackedCounts(worktree: string, path: string, budget: { bytes: number }): Promise<LineCounts> {
	const full = join(worktree, path);
	try {
		const stats = await lstat(full);
		if (stats.isSymbolicLink()) return { added: (await readlink(full)) === "" ? 0 : 1, removed: 0 };
		if (!stats.isFile() || stats.size > MAX_COUNTED_BYTES || stats.size > budget.bytes) return NO_COUNTS;
		budget.bytes -= stats.size;
		return countAddedLines(await Bun.file(full).bytes());
	} catch {
		return NO_COUNTS;
	}
}

/** The size and modification time of a file on disk, never following a link, or `-` when it is not there. */
async function stamp(worktree: string, path: string): Promise<string> {
	try {
		const stats = await lstat(join(worktree, path));
		return `${stats.size}:${stats.mtimeMs}`;
	} catch {
		return "-";
	}
}

/**
 * Each change's version, from what Git reported for it, the branch point
 * `commit` for the base, and the file on disk for every diff that reads it:
 * all but a staged change and a deletion.
 */
async function withVersions(worktree: string, files: readonly FileChange[], commit: string | null): Promise<FileChange[]> {
	return inBatches(files, async file => {
		const onDisk = file.area !== "staged" && file.kind !== "deleted";
		const parts = [file.area, file.kind, file.previousPath ?? "", file.version, file.area === "base" ? commit ?? "" : "", onDisk ? await stamp(worktree, file.path) : ""];
		return { ...file, version: Bun.hash(parts.join("\0")).toString(36) };
	});
}

/**
 * The changed files of a worktree and the diff of one, from Git.
 *
 * - Only a worktree that Timber lists, in a repository in the app's list, and
 *   whose folder is there (`findListedWorktree`), the same check as "Open in
 *   editor" and terminals.
 * - Git runs in the worktree as an executable plus arguments, never through
 *   a shell, with `GIT_OPTIONAL_LOCKS=0`, so that `git status` does not
 *   write the index as it otherwise does to refresh it, and every diff of
 *   tracked files with `diff.autoRefreshIndex` off, since `git diff` writes
 *   it even then. Paths are literal (`--literal-pathspecs`). Nothing here
 *   changes the repository except the writes below.
 * - Output is read up to a limit, and Git is stopped beyond it or after
 *   `GIT_MILLISECONDS`.
 * - A diff names its file by area and path. The status of that file is read
 *   again and the diff is built from what Git says now, never from what the
 *   interface sent, so a path cannot reach outside the worktree.
 * - Comparing with the base: the ref comes from the base Timber saved for
 *   the listed worktree, never from the window. The branch point is
 *   `git merge-base <base> HEAD`, worked out again for every list and diff.
 *   A base that cannot be used answers with the uncommitted list and the
 *   reason, never a failure.
 * - Staging and unstaging are writes through `writes`, and only to the
 *   index: the paths come from the status read again, never from the
 *   window (see `planIndexWrite` in ../shared/change-writes.ts).
 * - Discarding is a write through `writes` too, and the only one that
 *   changes files on disk: only the files named, as the status read again
 *   lists them in one group (see `planDiscard` in ../shared/change-writes.ts).
 * - Committing is the other write: one commit of what is staged on the
 *   current branch, refused unless Git says now that something is staged,
 *   HEAD is on a branch, and no operation is in progress (see `planCommit`).
 * - Resolving a conflict with one side of it writes that file and the index,
 *   and Continue and Abort run the operation in progress on or back, both
 *   decided by ../shared/conflicts.ts from what Git says now.
 */
export function createFileChanges(dependencies: FileChangesDependencies): FileChanges {
	const { findRepository, git = "git", timeoutMilliseconds = GIT_MILLISECONDS, writes, commitMilliseconds = COMMIT_MILLISECONDS, attemptBase } = dependencies;

	async function run(cwd: string, args: readonly string[], limit: number, okExits: readonly number[]): Promise<GitRun> {
		// No index lock, and Git's own words in English, which `readDiffOutput` reads ("Binary files ... differ").
		const answer = await readGit(args, { git, cwd, timeoutMs: timeoutMilliseconds, limitBytes: limit, stderrBytes: STDERR_BYTES });
		if (!answer.started) return { ok: false, message: `Could not start Git: ${messageOf(answer.error)}` };
		if (answer.timedOut) return { ok: false, message: `Git took longer than ${timeoutMilliseconds / 1000} seconds and was stopped.` };
		if (answer.truncated) return { ok: true, text: answer.stdout, truncated: true };
		if (!okExits.includes(answer.exitCode ?? -1)) {
			const said = answer.stderr.trim();
			return { ok: false, message: said === "" ? `Git ended with exit code ${answer.exitCode ?? "unknown"}.` : said };
		}
		return { ok: true, text: answer.stdout, truncated: false };
	}

	/** A numstat's counts by path. Null when Git failed or was cut short: then no file of it shows counts. */
	async function numstat(worktree: string, args: readonly string[]): Promise<Map<string, LineCounts> | null> {
		const answer = await run(worktree, args, MAX_STATUS_BYTES, [0]);
		return answer.ok && !answer.truncated ? parseNumstat(answer.text) : null;
	}

	/** The counts of the untracked files among `files`, read from disk, by path. */
	async function untrackedLines(worktree: string, files: readonly FileChange[]): Promise<Map<string, LineCounts>> {
		const untracked = files.filter(file => file.kind === "untracked");
		const budget = { bytes: MAX_COUNTED_TOTAL_BYTES };
		const counts = await inBatches(untracked, file => untrackedCounts(worktree, file.path, budget));
		return new Map(untracked.map((file, index) => [file.path, counts[index]!]));
	}

	/** The uncommitted changes, with their counts and versions. */
	async function status(worktree: string, paths: readonly string[] = []): Promise<FileList> {
		const read = await statusOnly(worktree, paths);
		if (!read.ok) return read;
		// Only the files that are listed are counted and looked at on disk.
		const files = read.files.slice(0, MAX_LISTED_FILES);
		const more = read.files.length > MAX_LISTED_FILES;
		const has = (area: FileChange["area"]) => files.some(file => file.area === area && file.kind !== "untracked");
		const [staged, unstaged, untracked] = await Promise.all([
			has("staged") ? numstat(worktree, uncommittedContentArguments(true, paths)) : null,
			has("unstaged") ? numstat(worktree, uncommittedContentArguments(false, paths)) : null,
			untrackedLines(worktree, files),
		]);
		const counted = withLineCounts(files, file => {
			if (file.kind === "untracked") return untracked.get(file.path);
			if (file.area === "staged") return staged?.get(file.path);
			if (file.area === "unstaged") return unstaged?.get(file.path);
			return undefined;
		});
		return { ok: true, files: await withVersions(worktree, counted, null), truncated: read.truncated || more };
	}

	/** The status alone, without counts or versions, for the conflicts and untracked files of the comparison with the base. */
	async function statusOnly(worktree: string, paths: readonly string[] = []): Promise<FileList> {
		const answer = await run(worktree, statusArguments(paths), MAX_STATUS_BYTES, [0]);
		if (!answer.ok) return { ok: false, message: `Git could not read the status of ${worktree}: ${answer.message}` };
		return { ok: true, files: parseStatus(answer.text), truncated: answer.truncated };
	}

	/** The full hash of a commit, null when there is no such commit, or why Git could not say. */
	async function commitOf(worktree: string, revision: string): Promise<{ ok: true; commit: string | null } | { ok: false; message: string }> {
		const answer = await run(worktree, commitArguments(revision), HASH_BYTES, [0, 1]);
		if (!answer.ok) return { ok: false, message: answer.message };
		const commit = answer.text.trim();
		return { ok: true, commit: isCommitHash(commit) ? commit : null };
	}

	/** The merge, rebase, cherry-pick, or revert in progress in a worktree, from the files Git keeps for it there, or why Git could not say. */
	async function operationNow(worktree: string): Promise<{ ok: true; operation: GitOperation | null } | { ok: false; message: string }> {
		// Asked of Git, since a linked worktree keeps these in its own folder, not in the shared one.
		const answer = await run(worktree, ["rev-parse", ...OPERATION_MARKERS.flatMap(marker => ["--git-path", marker])], HASH_BYTES * OPERATION_MARKERS.length * 4, [0]);
		if (!answer.ok) return { ok: false, message: answer.message };
		const paths = answer.text.split("\n").filter(line => line !== "");
		if (paths.length !== OPERATION_MARKERS.length) return { ok: false, message: "Git did not name where it keeps the state of a merge or rebase." };
		const present = await Promise.all(paths.map(path => lstat(isAbsolute(path) ? path : join(worktree, path)).then(() => true, () => false)));
		return { ok: true, operation: operationOf(present) };
	}

	/** Whether HEAD is detached, or why Git could not say. */
	async function detachedNow(worktree: string): Promise<{ ok: true; detached: boolean } | { ok: false; message: string }> {
		const answer = await run(worktree, ["symbolic-ref", "-q", "HEAD"], HASH_BYTES, [0, 1]);
		return answer.ok ? { ok: true, detached: answer.text.trim() === "" } : answer;
	}

	/** Whether anything is staged: the index differs from HEAD, or from nothing before the first commit. Never cut short by a long list. */
	async function stagedNow(worktree: string): Promise<{ ok: true; staged: boolean } | { ok: false; message: string }> {
		const answer = await readGit(["diff", "--cached", "--quiet", "--no-ext-diff"], { git, cwd: worktree, timeoutMs: timeoutMilliseconds, stderrBytes: STDERR_BYTES });
		if (!answer.started) return { ok: false, message: `Could not start Git: ${messageOf(answer.error)}` };
		if (answer.timedOut) return { ok: false, message: `Git took longer than ${timeoutMilliseconds / 1000} seconds and was stopped.` };
		if (answer.exitCode === 0 || answer.exitCode === 1) return { ok: true, staged: answer.exitCode === 1 };
		const said = answer.stderr.trim();
		return { ok: false, message: said === "" ? `Git ended with exit code ${answer.exitCode ?? "unknown"}.` : said };
	}

	/**
	 * The commit command, from what Git says now: refused while an operation
	 * is in progress, on a detached HEAD, with nothing staged, or with an
	 * empty message, the same reasons the window gives (`commitBlocker`).
	 * `before` gets the commit HEAD points at, to tell afterwards whether a
	 * commit was made.
	 */
	async function planCommit(message: string, worktree: string, before: { commit: string | null }): Promise<GitWritePlan> {
		const refuse = (text: string): GitWritePlan => ({ ok: false, message: `${text} ${NOT_COMMITTED}` });
		const [operation, detached, staged, head] = await Promise.all([operationNow(worktree), detachedNow(worktree), stagedNow(worktree), commitOf(worktree, "HEAD")]);
		if (!operation.ok) return refuse(`Git could not say whether a merge or rebase is in progress: ${operation.message}`);
		if (!detached.ok) return refuse(`Git could not read this worktree's branch: ${detached.message}`);
		if (!staged.ok) return refuse(`Git could not say what is staged: ${staged.message}`);
		if (!head.ok) return refuse(`Git could not read this worktree's HEAD: ${head.message}`);
		const blocker = commitBlocker({ operation: operation.operation, detached: detached.detached, staged: staged.staged ? 1 : 0, message });
		if (blocker !== null) return refuse(blocker);
		before.commit = head.commit;
		return { ok: true, command: { args: [...COMMIT_ARGUMENTS], input: message }, line: COMMIT_COMMAND_LINE };
	}

	/** How a commit ended: made when HEAD moved, whatever Git's exit code, since a hook after the commit, or a stop, can follow it. */
	async function settleCommit(ran: GitWriteRan, worktree: string, before: string | null): Promise<CommitResult> {
		const after = await commitOf(worktree, "HEAD");
		if (after.ok && after.commit !== null && after.commit !== before) {
			const short = await run(worktree, ["rev-parse", "--short", after.commit], HASH_BYTES, [0]);
			return { outcome: "committed", command: ran.command, commit: after.commit, short: short.ok && short.text.trim() !== "" ? short.text.trim() : after.commit.slice(0, 7) };
		}
		if (ran.outcome === "failed") return ran;
		return { outcome: "failed", command: ran.command, message: after.ok ? "Git ended without making a commit." : `Git ended, and could not read this worktree's HEAD: ${after.message}` };
	}

	async function commit(request: CommitRequest): Promise<CommitResult> {
		// Only text reaches Git: the request comes over the bridge.
		if (!writeRequestReadable(request) || typeof request.message !== "string") return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${NOT_COMMITTED}` };
		const { repository, worktree, message, shown } = request;
		if (emptyMessage(message)) return { outcome: "refused", message: `Write a commit message first. ${NOT_COMMITTED}` };
		if (!writes) return { outcome: "refused", message: `This app cannot commit. ${NOT_COMMITTED}` };
		const before: { commit: string | null } = { commit: null };
		return writes.writeAndSettle(
			{ repository, worktree, shown, consequence: NOT_COMMITTED, runAs: "terminal", timeoutMilliseconds: commitMilliseconds, plan: listed => planCommit(message, listed.path, before) },
			(ran, listed) => settleCommit(ran, listed.path, before.commit),
		);
	}

	/** The commands that resolve one conflict, decided from the conflict as Git lists it now (`planResolve`). */
	async function resolvePlan(request: ResolveConflictRequest, worktree: string): Promise<GitWritePlan> {
		// The whole status, not one path's: Git would take a bad path for an error before it is refused in plain words.
		const read = await statusOnly(worktree);
		if (!read.ok) return { ok: false, message: `${read.message} ${NOT_RESOLVED}` };
		const found = read.files.filter(file => file.area === "conflicted" && file.path === request.path);
		const planned = planResolve(request, (await withVersions(worktree, found, null))[0]);
		if (!planned.ok) return planned;
		const [command, ...then] = planned.commands;
		return { ok: true, command: command!, then };
	}

	async function resolveConflict(request: ResolveConflictRequest): Promise<ResolveConflictResult> {
		if (!resolveRequestReadable(request)) return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${NOT_RESOLVED}` };
		if (!writes) return { outcome: "refused", message: `This app cannot resolve conflicts. ${NOT_RESOLVED}` };
		const { repository, worktree, shown } = request;
		return writes.write({ repository, worktree, shown: shown[0]!, consequence: NOT_RESOLVED, plan: listed => resolvePlan(request, listed.path) });
	}

	/** The operation in progress and how many files conflict, or why Git could not say. */
	async function operationState(worktree: string): Promise<{ ok: true; state: OperationState } | { ok: false; message: string }> {
		const [operation, read] = await Promise.all([operationNow(worktree), statusOnly(worktree)]);
		if (!operation.ok) return { ok: false, message: `Git could not say whether a merge or rebase is in progress: ${operation.message}` };
		if (!read.ok) return read;
		return { ok: true, state: { operation: operation.operation, conflicts: read.files.filter(file => file.area === "conflicted").length, truncated: read.truncated } };
	}

	/**
	 * Continue or abort the operation in progress. It runs as a commit does,
	 * with the person's hooks and signing and as long as they may take, but
	 * with no editor. How it ended is read from Git after it, since a rebase
	 * that stops at a later commit fails as a hook does.
	 */
	async function finishOperation(request: FinishOperationRequest): Promise<FinishOperationResult> {
		if (!writeRequestReadable(request)) return { outcome: "refused", message: `${INCOMPLETE_REQUEST} Nothing was run.` };
		if (!writes) return { outcome: "refused", message: "This app cannot continue or abort. Nothing was run." };
		const { repository, worktree, shown, action } = request;
		const consequence = NOT_FINISHED[action] ?? "Nothing was run.";
		const plan = async (listed: Worktree): Promise<GitWritePlan> => {
			const now = await operationState(listed.path);
			return now.ok ? planFinish(request, now.state) : { ok: false, message: `${now.message} ${consequence}` };
		};
		return writes.writeAndSettle<FinishOperationResult>(
			{ repository, worktree, shown, consequence, plan, runAs: "terminal", timeoutMilliseconds: commitMilliseconds, environment: NO_EDITOR },
			async (ran, listed) => {
				const after = await operationState(listed.path);
				return after.ok ? settleFinish(action, ran, after.state) : { outcome: "failed", command: ran.command, message: `Git ended, and where the ${request.operation} stands could not be read. ${after.message}` };
			},
		);
	}

	/**
	 * The remotes' names, so a branch base is named as people read it
	 * (`baseName`). Not read for a commit base, which needs no remotes, and
	 * undefined when Git could not say.
	 */
	async function remotesOf(worktree: string, ref: string): Promise<string[] | undefined> {
		if (!ref.startsWith("refs/")) return undefined;
		const answer = await run(worktree, ["remote"], HASH_BYTES * 64, [0]);
		return answer.ok && !answer.truncated ? parseRemoteNames(answer.text) : undefined;
	}

	/**
	 * The commit an attempt of an arena is compared with when it has no saved base: the one its arena pinned, since
	 * Timber before 0.5.3 saved none for it (issue 920). Null for the primary checkout, when Timber saved a base, usable or not, and for any other worktree.
	 */
	async function pinnedBase(repository: string, worktree: Worktree): Promise<string | null> {
		if (attemptBase === undefined || worktree.primary || (worktree.base !== null && worktree.base.kind !== "unassigned")) return null;
		const pinned = await attemptBase(repository, worktree.path).catch(() => null);
		return pinned !== null && isCommitHash(pinned.commit) ? pinned.commit : null;
	}

	/** Whether the worktree can be compared with the base Timber saved for it, and its branch point. With `repository`, an attempt with none saved is compared with its arena's (issue 920). */
	async function baseOf(repository: string | null, worktree: Worktree): Promise<BaseComparison> {
		const own = savedBaseRef(worktree.base);
		const pinned = own.ok || repository === null ? null : await pinnedBase(repository, worktree);
		const saved = pinned === null ? own : { ok: true as const, ref: pinned };
		if (!saved.ok) return { usable: false, reason: saved.reason };
		const name = baseName(saved.ref, await remotesOf(worktree.path, saved.ref));
		const head = await commitOf(worktree.path, "HEAD");
		if (!head.ok) return { usable: false, reason: `Git could not read this worktree's HEAD: ${head.message}` };
		if (head.commit === null) return { usable: false, reason: "This worktree has no commit yet, so there is no branch point to compare with." };
		const base = await commitOf(worktree.path, saved.ref);
		if (!base.ok) return { usable: false, reason: `Git could not read the base ${name}: ${base.message}` };
		const savedCommit = isCommitHash(saved.ref);
		if (base.commit === null) {
			// Missing, or a tree or blob. Timber never fetches a commit base, and a commit no branch contains does not arrive with a fetch.
			if (savedCommit) return { usable: false, reason: `The saved base ${name} is not a commit in this repository. Check the base Timber saved.` };
			return { usable: false, reason: `The saved base ${name} is not in this repository. Fetch, or check the base Timber saved.` };
		}
		// Git peels a tag's hash to the commit it names; Timber saves only a commit, so anything else is refused.
		if (savedCommit && base.commit !== saved.ref) return { usable: false, reason: `The saved base ${name} is not a commit. Check the base Timber saved.` };
		const answer = await run(worktree.path, ["merge-base", base.commit, head.commit], HASH_BYTES, [0, 1]);
		if (!answer.ok) return { usable: false, reason: `Git could not find where this branch left ${name}: ${answer.message}` };
		const commit = answer.text.trim();
		if (!isCommitHash(commit)) return { usable: false, reason: `This branch and ${name} share no history, so there is no branch point to compare with.` };
		return { usable: true, ref: saved.ref, name, commit };
	}

	/**
	 * What the commits since `commit` changed, for `withoutUnchangedBinaries`.
	 * Null keeps every file: when no binary file needs the check, or the status
	 * was cut short and so cannot vouch for a file it does not list.
	 */
	async function committedSince(worktree: string, commit: string, named: readonly FileChange[], counts: ReadonlyMap<string, LineCounts>, statusCut: boolean, paths: readonly string[]): Promise<FileChange[] | null> {
		if (statusCut || !named.some(file => unchangedBinaryCandidate(file, counts))) return null;
		const answer = await run(worktree, committedNamesArguments(commit, paths), MAX_STATUS_BYTES, [0]);
		return answer.ok && !answer.truncated ? parseNameStatus(answer.text) : null;
	}

	/** Every change since the branch point `commit`, with conflicts and untracked files from the status. */
	async function changedSince(worktree: string, commit: string, paths: readonly string[] = []): Promise<FileList> {
		const read = await statusOnly(worktree, paths);
		if (!read.ok) return read;
		const [answer, content] = await Promise.all([
			run(worktree, baseNamesArguments(commit, paths), MAX_STATUS_BYTES, [0]),
			run(worktree, baseContentArguments(commit, paths), MAX_STATUS_BYTES, [0]),
		]);
		if (!answer.ok) return { ok: false, message: `Git could not compare ${worktree} with its base: ${answer.message}` };
		// Counts that failed or were cut short check nothing: every name is kept rather than a real change left out.
		const counts = content.ok && !content.truncated ? parseNumstat(content.text) : null;
		const named = withChangedContent(parseNameStatus(answer.text), counts === null ? null : new Set(counts.keys()));
		const changed = counts === null ? named : withoutUnchangedBinaries(named, counts, read.files, await committedSince(worktree, commit, named, counts, read.truncated, paths));
		const all = sinceBase(read.files, changed);
		const files = all.slice(0, MAX_LISTED_FILES);
		const untracked = await untrackedLines(worktree, files);
		const counted = withLineCounts(files, file => (file.area === "untracked" ? untracked.get(file.path) : file.area === "base" ? counts?.get(file.path) : undefined));
		return { ok: true, files: await withVersions(worktree, counted, commit), truncated: read.truncated || answer.truncated || all.length > MAX_LISTED_FILES };
	}

	/**
	 * The listing a stage, unstage, or discard is decided against
	 * (../shared/change-writes.ts): the status Git reports now and whether
	 * HEAD has a commit. Null with why it could not be read.
	 */
	async function changeListing(worktree: string): Promise<{ ok: true; listing: ChangeListing } | { ok: false; message: string }> {
		const read = await statusOnly(worktree);
		if (!read.ok) return read;
		const head = await commitOf(worktree, "HEAD");
		if (!head.ok) return { ok: false, message: `Git could not read this worktree's HEAD: ${head.message}` };
		return { ok: true, listing: { files: read.files, truncated: read.truncated, hasCommit: head.commit !== null } };
	}

	/** The command that stages or unstages the files the window named, decided from what Git reports now (`planIndexWrite`). */
	async function indexWritePlan(action: IndexAction, request: IndexWriteRequest, worktree: string): Promise<GitWritePlan> {
		const read = await changeListing(worktree);
		if (!read.ok) return { ok: false, message: `${read.message} ${NOT_WRITTEN[action]}` };
		return planIndexWrite(action, request, read.listing);
	}

	/** The command that discards the files the window named, decided from what Git reports now (`planDiscard`), unless something that is not named stands where a file goes back. */
	async function discardPlan(request: DiscardRequest, worktree: string): Promise<GitWritePlan> {
		const read = await changeListing(worktree);
		if (!read.ok) return { ok: false, message: `${read.message} ${NOT_DISCARDED}` };
		const planned = planDiscard(request, read.listing);
		if (!planned.ok) return planned;
		const problem = await putBackProblem(worktree, filesPutBack(planned.files, read.listing.files), new Set(discardPaths(planned.files)));
		return problem === null ? planned : { ok: false, message: problem };
	}

	async function discard(request: DiscardRequest, whyNot?: WhyNot): Promise<DiscardResult> {
		if (!writeRequestReadable(request)) return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${NOT_DISCARDED}` };
		const { repository, worktree, shown } = request;
		if (!writes) return { outcome: "refused", message: `This app cannot discard changes. ${NOT_DISCARDED}` };
		return writes.write({ repository, worktree, shown, consequence: NOT_DISCARDED, whyNot, plan: listed => discardPlan(request, listed.path) });
	}

	/** Whether a stash was saved: looked for in the whole list, as another worktree or a terminal may have stashed since. */
	async function savedStash(worktree: string, commit: string): Promise<boolean | null> {
		const answer = await run(worktree, ["stash", "list", "--no-color", "--no-show-signature", "--format=%H"], MAX_STATUS_BYTES, [0]);
		if (!answer.ok || answer.truncated) return null;
		return answer.text.split("\n").includes(commit);
	}

	/**
	 * Stash files: decided from what Git reports now (`decideStash`), the stash
	 * commit built (./stash-files.ts), saved with `git stash store`, and only
	 * then the files put back.
	 */
	async function stash(request: StashRequest): Promise<StashResult> {
		if (!stashRequestReadable(request)) return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${NOT_STASHED}` };
		if (!writes) return { outcome: "refused", message: `This app cannot stash. ${NOT_STASHED}` };
		const { repository, worktree } = request;
		let made = "";
		const ran: string[] = [];
		const plan = async (listed: Worktree): Promise<GitWritePlan> => {
			const read = await changeListing(listed.path);
			if (!read.ok) return { ok: false, message: `${read.message} ${NOT_STASHED}` };
			const branch = stashBranch(listed);
			const decided = decideStash(request, read.listing, branch);
			if (!decided.ok) return decided;
			const { files, tracked, untracked, commands } = decided.plan;
			const problem = await putBackProblem(listed.path, filesPutBack(files, read.listing.files), new Set([...tracked, ...untracked]), { consequence: NOT_STASHED, kept: true });
			if (problem !== null) return { ok: false, message: problem };
			const built = await buildStash({ git, cwd: listed.path, timeoutMs: timeoutMilliseconds, plan: decided.plan, message: typedStashMessage(request.message), branch });
			made = built.commit;
			const store = { args: ["stash", "store", "-m", built.line, built.commit], input: null };
			const then = commands.slice(1);
			ran.push(...[store, ...then].map(describeGitCommand));
			return { ok: true, command: store, then, checked: true };
		};
		return writes.writeAndSettle<StashResult>(
			{ repository, worktree, shown: request.shown[0] ?? [], consequence: NOT_STASHED, plan, timeoutMilliseconds: STASH_MILLISECONDS },
			async (last, listed) => {
				if (last.outcome === "written") return { outcome: "written", command: ran.join("\n") };
				const saved = await savedStash(listed.path, made);
				if (saved === false) return last;
				const where = saved ? "The changes are saved in a stash, but not every file was put back." : "The changes may be saved in a stash: look at Stashes before you try again.";
				return { outcome: "saved-not-cleared", command: last.command, message: `${where}\n${last.message}` };
			},
		);
	}

	async function writeIndex(action: IndexAction, request: IndexWriteRequest): Promise<IndexWriteResult> {
		if (!writeRequestReadable(request)) return { outcome: "refused", message: `${INCOMPLETE_REQUEST} ${NOT_WRITTEN[action]}` };
		const { repository, worktree, shown } = request;
		if (!writes) return { outcome: "refused", message: `This app cannot write the index. ${NOT_WRITTEN[action]}` };
		return writes.write({ repository, worktree, shown, consequence: NOT_WRITTEN[action], plan: listed => indexWritePlan(action, request, listed.path) });
	}

	/** The branch point to describe a pull request from: the form's base, a branch on the remote, or the saved base. */
	async function pullRequestBase(worktree: Worktree, base: string | null): Promise<{ ok: true; commit: string } | { ok: false; message: string }> {
		if (base === null) {
			// A pull request is described from the base Timber saved, never an attempt's pinned one.
			const saved = await baseOf(null, worktree);
			return saved.usable ? { ok: true, commit: saved.commit } : { ok: false, message: saved.reason };
		}
		const missing = `The base ${base} is not a branch on the remote in this repository. Fetch, or check the Base field.`;
		// Only ever a remote-tracking ref, by its full name, so what is typed cannot be an option or another revision.
		if (base === "" || /[\0\s~^:?*[\\]|\.\.|@\{/.test(base)) return { ok: false, message: missing };
		const found = await commitOf(worktree.path, `refs/remotes/${base}`);
		if (!found.ok) return { ok: false, message: `Git could not read the base ${base}: ${found.message}` };
		if (found.commit === null) return { ok: false, message: missing };
		const answer = await run(worktree.path, ["merge-base", found.commit, "HEAD"], HASH_BYTES, [0, 1]);
		if (!answer.ok) return { ok: false, message: `Git could not find where this branch left ${base}: ${answer.message}` };
		const commit = answer.text.trim();
		return isCommitHash(commit) ? { ok: true, commit } : { ok: false, message: `This branch and ${base} share no history.` };
	}

	/** The diff to describe the staged changes from, or why they cannot be described. */
	async function commitDiffInput(worktree: Worktree, operation: GitOperation | null, detached: boolean): Promise<DiffInput> {
		const staged = await stagedNow(worktree.path);
		if (!staged.ok) return { ok: false, message: `Git could not say what is staged: ${staged.message}` };
		const blocker = commitGenerateBlocker({ operation, detached, staged: staged.staged ? 1 : 0 });
		if (blocker !== null) return { ok: false, message: blocker };
		return { ok: true, args: [...WHOLE_DIFF, "--cached", "--"], log: "" };
	}

	/** The commit messages and diff to describe a pull request from, or why it cannot be described. */
	async function pullRequestDiffInput(worktree: Worktree, detached: boolean, base: string | null): Promise<DiffInput> {
		if (detached) return { ok: false, message: "HEAD is detached, so there is no branch to open a pull request from." };
		const from = await pullRequestBase(worktree, base);
		if (!from.ok) return { ok: false, message: from.message };
		const range = `${from.commit}..HEAD`;
		const commits = await run(worktree.path, ["log", "--no-color", "--no-show-signature", "--no-notes", "--no-decorate", "--no-mailmap", "--format=%B", range, "--"], MAX_GENERATE_LOG_BYTES, [0]);
		if (!commits.ok) return { ok: false, message: `Git could not read this branch's commits: ${commits.message}` };
		const count = await run(worktree.path, ["rev-list", "--count", range, "--"], HASH_BYTES, [0]);
		if (!count.ok) return { ok: false, message: `Git could not count this branch's commits: ${count.message}` };
		if (count.text.trim() === "0") return { ok: false, message: NO_COMMITS_AHEAD };
		return { ok: true, args: [...WHOLE_DIFF, from.commit, "HEAD", "--"], log: `Commit messages, newest first:\n${commits.text}\n\nDiff:\n` };
	}

	async function generationInput(kind: GenerateKind, worktree: Worktree, base: string | null): Promise<GenerationInput> {
		const refuse = (message: string): GenerationInput => ({ ok: false, message });
		const [operation, detached] = await Promise.all([operationNow(worktree.path), detachedNow(worktree.path)]);
		if (!operation.ok) return refuse(`Git could not say whether a merge or rebase is in progress: ${operation.message}`);
		if (!detached.ok) return refuse(`Git could not read this worktree's branch: ${detached.message}`);
		const input = kind === "commit" ? await commitDiffInput(worktree, operation.operation, detached.detached) : await pullRequestDiffInput(worktree, detached.detached, base);
		if (!input.ok) return refuse(input.message);
		const { args, log } = input;
		const diff = await run(worktree.path, args, MAX_GENERATE_READ_BYTES, [0]);
		if (!diff.ok) return refuse(`Git could not read the diff: ${diff.message}`);
		const cut = cutDiff(diff.text, diff.truncated);
		return { ok: true, data: `${log}${cut.text}`, leftOut: diff.truncated ? null : cut.leftOut };
	}

	async function worktreeState(worktree: string): Promise<WorktreeState> {
		const read = async (args: string[]) => {
			const answer = await run(worktree, args, MAX_STATUS_BYTES, [0]);
			return answer.ok && !answer.truncated ? answer.text : null;
		};
		const [status, index, head, branch, refs, stash] = await Promise.all([
			statusOnly(worktree),
			read(["ls-files", "--stage", "-z"]),
			read(["rev-parse", "--verify", "--quiet", "HEAD"]).then(text => text ?? "none"),
			run(worktree, ["symbolic-ref", "-q", "HEAD"], HASH_BYTES, [0, 1]),
			// A branch checked out in another worktree moves by what is done there, and a fetch moves only remote-tracking refs: neither is told.
			read(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(worktreepath)", "refs/heads", "refs/tags"]),
			run(worktree, ["rev-parse", "--verify", "--quiet", "refs/stash"], HASH_BYTES, [0, 1]),
		]);
		const own = branch.ok ? branch.text.trim() : "";
		const told = refs?.split("\n").filter(line => {
			const [name, , elsewhere] = line.split("\0");
			return line !== "" && (name === own || !elsewhere);
		}).join("\n") ?? null;
		const listedFiles = status.ok && !status.truncated ? await inBatches(status.files, async file => `${file.area}\0${file.kind}\0${file.previousPath ?? ""}\0${file.path}\0${await stamp(worktree, file.path)}`) : null;
		return {
			"files": listedFiles === null ? null : listedFiles.join("\n"),
			index,
			"HEAD": branch.ok ? `${own} ${head}` : null,
			"refs": told,
			"stash": stash.ok ? stash.text.trim() : null,
		};
	}

	/** The file of a request as the status lists it now, with the listing it was found in. */
	async function listedFile(request: FileDiffRequest): Promise<ListedFile> {
		const { file } = request;
		const problem = diffTargetProblem(file);
		if (problem !== null) return { outcome: "failed", message: problem };
		const listed = await findListedWorktree(findRepository, request.repository, request.worktree, NO_CHANGES_READ);
		if (!listed.ok) return { outcome: "not-listed", message: listed.message };

		// Both paths, so that a rename is still found as one.
		const paths = file.previousPath === null ? [file.path] : [file.previousPath, file.path];
		const base = request.compare === "base" ? await baseOf(request.repository, listed.worktree) : null;
		const commit = base?.usable ? base.commit : null;
		const read = commit === null ? await status(request.worktree, paths) : await changedSince(request.worktree, commit, paths);
		if (!read.ok) return { outcome: "failed", message: read.message };
		const current = read.files.find(candidate => candidate.area === file.area && candidate.path === file.path) ?? null;
		return { outcome: "read", file: current, listed: read.files, commit };
	}

	const changedFile = createChangedFile({ findRepository: typeof findRepository === "function" ? findRepository : findRepository.fresh, fileChanges: { listedFile } });

	/**
	 * One side of a changed picture: the version the file's diff compares, from
	 * the file as the status lists it now. A staged one is the index's, whatever
	 * is on disk. The disk is read with the finder of the Changes view's reads,
	 * so a picture rewritten again and again does not run `timber ls` each time.
	 */
	async function image(request: FileImageRequest): Promise<DiffImageResult> {
		const found = await listedFile(request);
		if (found.outcome !== "read") return found;
		const { file, commit } = found;
		if (file === null) return { outcome: "failed", message: `${request.file.path} is not changed now. ${NO_CHANGES_READ}` };
		if (!diffImageSides(file.kind).includes(request.side)) return { outcome: "absent" };
		const { repository, worktree } = request;
		const before = request.side === "before";
		if (!before && file.area !== "staged") return readDiskImage(findRepository, { repository, worktree, path: file.path });
		const path = before ? file.previousPath ?? file.path : file.path;
		// The index is `:0:`, the last commit `HEAD:`, and since the base the branch point.
		let revision = before ? "HEAD" : ":0";
		if (before && file.area === "unstaged") revision = ":0";
		if (before && file.area === "base") revision = commit!;
		return readBlobImage(`${revision}:${path}`, path, { git, cwd: worktree, timeoutMs: timeoutMilliseconds });
	}

	return {
		generationInput,
		worktreeState,
		image,

		async read(request) {
			const listed = await findListedWorktree(findRepository, request.repository, request.worktree, NO_CHANGES_READ);
			if (!listed.ok) return { outcome: "not-listed", message: listed.message };
			const [base, head, operation, detached] = await Promise.all([baseOf(request.repository, listed.worktree), commitOf(request.worktree, "HEAD"), operationNow(request.worktree), detachedNow(request.worktree)]);
			const compared = request.compare === "base" && base.usable ? "base" : "uncommitted";
			const read = base.usable && compared === "base" ? await changedSince(request.worktree, base.commit) : await status(request.worktree);
			if (!read.ok) return { outcome: "failed", message: read.message };
			const more = read.truncated || read.files.length > MAX_LISTED_FILES;
			// When HEAD cannot be read, unstaging is offered as `git restore`, and Git's message says why it fails.
			const hasCommit = !head.ok || head.commit !== null;
			// When Git cannot say, Commit is offered, and the main process asks again before it runs.
			return { outcome: "read", files: read.files.slice(0, MAX_LISTED_FILES), more, compared, base, hasCommit, operation: operation.ok ? operation.operation : null, detached: detached.ok && detached.detached };
		},

		stage: request => writeIndex("stage", request),
		unstage: request => writeIndex("unstage", request),
		discard,
		stash,
		stashAction: async request => writes ? runStashAction({ writes, git }, request) : { outcome: "refused", message: `This app cannot act on a stash. ${NOTHING_CHANGED}` },
		commit,
		resolveConflict,
		finishOperation,

		listedFile,
		readChangedFile: request => changedFile.read(request),

		async diff(request) {
			const found = await listedFile(request);
			if (found.outcome !== "read") return found;
			const { file: current, commit } = found;
			if (!current) return { outcome: "read", file: null, diff: { kind: "unchanged" } };

			const read = async ({ args, differencesExit }: ReturnType<typeof diffArguments>) => {
				const answer = await run(request.worktree, args, MAX_DIFF_BYTES, differencesExit ? [0, 1] : [0]);
				if (!answer.ok) throw new DiffUnread(answer.message);
				return readDiffOutput(answer.text, answer.truncated);
			};
			const unstaged = request.withUnstaged === true ? unstagedOver(current, found.listed) : null;
			try {
				if (unstaged === null) return { outcome: "read", file: current, diff: await read(diffArguments(current, commit)) };
				const [diff, over] = await Promise.all([read(withUnstagedArguments(current)), read(diffArguments(unstaged))]);
				return { outcome: "read", file: current, diff, notStaged: addedLineNumbers(over) };
			} catch (error) {
				if (!(error instanceof DiffUnread)) throw error;
				return { outcome: "failed", message: `Git could not show the changes of ${current.path}: ${error.message}` };
			}
		},
	};
}
