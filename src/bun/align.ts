import { ALIGN_BLOCKED, type AlignRead, type AlignReadRequest } from "../shared/align";
import { deleteBackupArguments, isBackupBranchOf } from "../shared/backup-branch";
import { isCommitHash } from "../shared/file-changes";
import { readFetchFailure } from "../shared/git-fetch";
import type { Worktree } from "../shared/model";
import {
	type AlignTarget, type SyncActionResult, type SyncStep, type SyncStepRun, describeSyncStep, outputOf, readSyncRefusal, syncActionSteps, syncNotRun, syncTargetOf,
} from "../shared/sync-actions";
import { FETCH_MILLISECONDS, type GitRun, type RunGit } from "./fetch-git";
import { type FindRepository, findListedWorktree } from "./listed-worktree";
import { readOwnCommits } from "./upstream-history";

const asSentence = (text: string) => /[.!?]$/.test(text) ? text : `${text}.`;
const asStepRun = (run: GitRun): SyncStepRun => ({ exitCode: run.timedOut ? null : run.exitCode, stdout: run.stdout, stderr: run.stderr });

/** Read-only Git in a worktree's folder: what it printed, or null when it failed. */
export const readerIn = (runGit: RunGit, folder: string) => async (args: readonly string[]): Promise<string | null> => {
	const run = await runGit(args, { network: false, cwd: folder });
	return run.exitCode === 0 ? run.stdout : null;
};

async function headOf(runGit: RunGit, folder: string): Promise<string | null> {
	return (await readerIn(runGit, folder)(["rev-parse", "--verify", "--quiet", "HEAD"]))?.trim() ?? null;
}

/** Whether a worktree has changes to files Git tracks that are not committed, as Sync base asks. One Git cannot read counts as changed. */
async function hasChanges(runGit: RunGit, folder: string): Promise<boolean> {
	const out = await readerIn(runGit, folder)(["status", "--porcelain", "--untracked-files=no"]);
	return out === null || out.trim() !== "";
}

/** What a dialog reads of one worktree's branch before it shows its commands, for a worktree Timber lists. */
export function createBranchReader<Read>({ findRepository, runGit }: { findRepository: FindRepository; runGit: RunGit }, readBranch: (runGit: RunGit, worktree: Worktree) => Promise<Read>) {
	return async (request: AlignReadRequest): Promise<Read | { outcome: "failed"; message: string }> => {
		const { repository, worktree } = (request ?? {}) as Partial<AlignReadRequest>;
		if (typeof repository !== "string" || typeof worktree !== "string") return { outcome: "failed", message: "The request to read the branch is not complete." };
		const found = await findListedWorktree(findRepository, repository, worktree, "Nothing was read.");
		if (!found.ok) return { outcome: "failed", message: found.message };
		return readBranch(runGit, found.worktree);
	};
}

/** What the Align dialog shows before anything runs. Read-only. */
export function createAlignReader(sources: { findRepository: FindRepository; runGit: RunGit }): (request: AlignReadRequest) => Promise<AlignRead> {
	return createBranchReader(sources, readBranch);
}

async function readBranch(runGit: RunGit, { branch, sync, path }: Worktree): Promise<AlignRead> {
	const target = syncTargetOf(sync);
	if (branch === null || target === null) return { outcome: "failed", message: `The branch of ${path} has no upstream on a remote.` };
	const commit = await headOf(runGit, path);
	const own = commit === null ? null : await readOwnCommits(readerIn(runGit, path), commit, target.upstreamRef);
	if (commit === null || own === null) return { outcome: "failed", message: `Git could not say which commits only ${branch} has.` };
	return { outcome: "read", branch, commit, ...target, own, changed: await hasChanges(runGit, path) };
}

export interface AlignOptions {
	runGit: RunGit;
	/** Runs the fetch in the fetcher's turn. Null when the repository is not in the fetcher's list (see `SyncActionsOptions` in ./sync-actions.ts). */
	fetch: (repository: string, args: readonly string[], cwd: string) => Promise<GitRun | null>;
	now: () => number;
}

/** Align's run, checked by the caller to name the branch's upstream as it is now. */
export interface AlignRun {
	repository: string;
	worktree: Worktree;
	target: AlignTarget;
}

/**
 * Runs Align's steps (`syncActionSteps`), in the repository's turn. Nothing
 * runs with uncommitted changes, or when the branch is not at the commit the
 * commands were shown for. Nothing moves when the fetch fails, or when it
 * showed commits to keep that the shown commands do not. A move that fails
 * takes its backup branch away again.
 */
export function createAlign({ runGit, fetch, now }: AlignOptions): (run: AlignRun) => Promise<SyncActionResult> {
	const failed = (step: SyncStep, run: GitRun, diagnostic: string): SyncActionResult => ({
		outcome: "failed", action: "align", ran: true, failure: { command: describeSyncStep(step), diagnostic, output: outputOf(asStepRun(run)) },
	});
	/** Git's own error line, or that it stopped. */
	const saidBy = (run: GitRun): string =>
		asSentence(run.stderr.split("\n").map(line => line.trim()).find(line => /^(?:fatal|error):/i.test(line)) ?? (run.exitCode === null ? "Git did not finish" : `Git stopped with exit code ${run.exitCode}`));

	/** Why the shown commands cannot run on the branch as it is, or null. */
	async function mismatch({ worktree, target }: AlignRun): Promise<SyncActionResult | null> {
		if (target.branch !== worktree.branch) return syncNotRun("align", `${worktree.path} is not on ${target.branch} now. Look at the commands again.`);
		if (target.backup !== null && !isBackupBranchOf(target.backup, target.branch)) return syncNotRun("align", `${target.backup} is not a backup branch name for ${target.branch}.`);
		if (!isCommitHash(target.commit) || await headOf(runGit, worktree.path) !== target.commit) return syncNotRun("align", `${target.branch} moved since the commands were shown. Look at them again.`);
		if (!await hasChanges(runGit, worktree.path)) return null;
		return { outcome: "refused", action: "align", reason: "local-changes", fetchFailure: null, failure: { command: null, diagnostic: `${ALIGN_BLOCKED} Nothing was run.`, output: null } };
	}

	/** The upstream's commit after the fetch, or why the branch cannot be moved there with the commands that were shown. */
	async function upstreamNow({ worktree, target }: AlignRun): Promise<{ commit: string } | { problem: string }> {
		const read = readerIn(runGit, worktree.path);
		const commit = (await read(["rev-parse", "--verify", "--quiet", target.upstreamRef]))?.trim() ?? null;
		if (commit === null) return { problem: `${target.upstreamRef} does not name a commit after the fetch.` };
		if (await headOf(runGit, worktree.path) !== target.commit) return { problem: `${target.branch} moved while the remote was fetched.` };
		if (target.backup !== null) return { commit };
		const own = await readOwnCommits(read, target.commit, target.upstreamRef);
		if (own === null) return { problem: `Git could not say which commits only ${target.branch} has.` };
		return own.count === 0 ? { commit } : { problem: `${target.branch} has commits that were never on ${target.upstreamRef}, and the commands shown do not keep them. Look at them again.` };
	}

	/** Deletes the backup of a move that failed, only while the branch is still where it was, and says what became of it. */
	async function dropBackup({ repository, worktree, target }: AlignRun): Promise<string> {
		const unmoved = await headOf(runGit, worktree.path) === target.commit;
		if (target.backup === null) return unmoved ? `${target.branch} did not move.` : "Check the worktree before trying again.";
		const deleted = unmoved && (await runGit(deleteBackupArguments(target.backup, target.commit), { network: false, cwd: repository })).exitCode === 0;
		if (deleted) return `${target.branch} did not move, and ${target.backup} was deleted again.`;
		return `${target.backup} is still there, at the commit ${target.branch} was at. Check the worktree before trying again.`;
	}

	async function move(run: AlignRun, steps: readonly SyncStep[], upstream: string): Promise<SyncActionResult> {
		const { repository, worktree, target } = run;
		const moveStep = steps.at(-1)!;
		if (target.backup !== null) {
			const kept = await runGit(steps[0]!.args, { network: false, cwd: repository });
			if (kept.exitCode !== 0) return failed(steps[0]!, kept, `${saidBy(kept)} ${target.branch} did not move.`);
		}
		// It updates files and may run hooks: it gets as long as a fetch, as Pull's fast-forward does.
		const moved = await runGit(moveStep.args, { network: false, cwd: worktree.path, limitMilliseconds: FETCH_MILLISECONDS });
		if (moved.exitCode !== 0) {
			const diagnostic = `${saidBy(moved)} ${await dropBackup(run)}`;
			const refusal = moved.timedOut ? null : readSyncRefusal(moved.stderr);
			if (refusal === null) return failed(moveStep, moved, diagnostic);
			return { outcome: "refused", action: "align", reason: refusal, fetchFailure: null, failure: { command: describeSyncStep(moveStep), diagnostic, output: outputOf(asStepRun(moved)) } };
		}
		const backup = target.backup === null ? null : { branch: target.backup, commit: target.commit };
		return { outcome: "done", action: "align", moved: true, fetchFailure: null, aligned: { branch: target.branch, commit: upstream, backup } };
	}

	return async run => {
		const { repository, worktree, target } = run;
		const wrong = await mismatch(run);
		if (wrong !== null) return wrong;
		const [fetchStep, ...rest] = syncActionSteps("align", target, worktree.path);
		// In the primary checkout, as Pull's fetch is, so a remote given as a relative path is found.
		const fetched = await fetch(repository, fetchStep!.args, repository);
		if (fetched === null) return syncNotRun("align", `${repository} is not a repository in this app's list.`);
		if (fetched.exitCode !== 0) return failed(fetchStep!, fetched, `${asSentence(readFetchFailure(fetched.stderr, now()).message)} ${target.branch} did not move.`);
		const upstream = await upstreamNow(run);
		if ("problem" in upstream) return { outcome: "failed", action: "align", ran: true, failure: { command: null, diagnostic: `${upstream.problem} ${target.branch} was not aligned.`, output: null } };
		if (upstream.commit === target.commit) return { outcome: "done", action: "align", moved: false, fetchFailure: null, aligned: { branch: target.branch, commit: upstream.commit, backup: null } };
		return move(run, rest, upstream.commit);
	};
}
