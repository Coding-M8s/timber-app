import { normalize } from "node:path";
import {
	type BaseCheckout, type BaseFetchRequest, type BaseFetchResult, type BaseRead, type BaseReadRequest, type BaseStep, type HashFound, type SyncBaseRequest, type SyncBaseResult,
	type UndoSyncBaseRequest, type UndoSyncBaseResult, baseRefArguments, describeBaseStep, hashCandidatesArguments, hashLookupArguments, parseBaseRefs,
	readBaseText, readHashBase, remoteFetchStep, syncBaseSteps, undoSyncBaseSteps,
} from "../shared/base-ref";
import { deleteBackupArguments, isBackupBranchOf } from "../shared/backup-branch";
import { messageOf } from "../shared/error-message";
import { parseBranchSync } from "../shared/git-parse";
import { readFetchFailure, withoutCredentials } from "../shared/git-fetch";
import { isCommitHash } from "../shared/file-changes";
import { branchSyncArguments } from "../shared/repository-facts";
import { FETCH_MILLISECONDS, type GitRun, type RunGit } from "./fetch-git";
import type { RepositoryTurns } from "./repository-turns";

export interface BaseRefsOptions {
	/** Whether a path is the primary checkout of a repository in the app's list. Nothing else is read or changed. */
	includes: (repository: string) => Promise<boolean>;
	/** Runs Git with nothing that can prompt (see ./fetch-git.ts). */
	runGit: RunGit;
	/** The turns shared with every command that changes a repository. */
	turns: Pick<RepositoryTurns, "inTurn">;
	/**
	 * Runs a step that reaches a remote as one fetch of the repository's, in the
	 * fetcher's turn (`Fetcher.fetchWith`). Null when the fetcher does not list
	 * the repository, and nothing ran.
	 */
	fetch: (repository: string, args: readonly string[], cwd: string) => Promise<GitRun | null>;
	now?: () => number;
}

/**
 * The "Start from" base of a new worktree, and Sync base (see
 * ../shared/base-ref.ts), for a repository in the app's list. Git runs as an
 * executable plus arguments, with nothing that can prompt. What it printed is
 * private: it goes back to the window and is never logged.
 */
export interface BaseRefs {
	/** What a typed base names. Read-only. Null for a repository not in the list. */
	read(request: BaseReadRequest): Promise<BaseRead | null>;
	/** Fetch the one remote branch a base names, as a fetch of the repository's, in the fetcher's turn. */
	fetchRemote(request: BaseFetchRequest): Promise<BaseFetchResult>;
	/** Sync base's commands, in the repository's turn, after reading the branch again. */
	sync(request: SyncBaseRequest): Promise<SyncBaseResult>;
	/** Undo of a Sync base that kept a backup, in the repository's turn. */
	undo(request: UndoSyncBaseRequest): Promise<UndoSyncBaseResult>;
}

const notListed = (repository: string) => `${repository} is not a repository in this app's list.`;

/** The request's text fields, each a string that is not empty, or null when one is not. Only text becomes an argument: the request comes over the bridge. */
function textsOf<Key extends string>(request: unknown, keys: readonly Key[]): Record<Key, string> | null {
	const fields = (request ?? {}) as Record<string, unknown>;
	return keys.every(key => typeof fields[key] === "string" && fields[key] !== "") ? fields as Record<Key, string> : null;
}

/** Whether a field is text or null, as a checkout or a backup is. */
const isTextOrNull = (value: unknown): value is string | null => value === null || typeof value === "string";
/** Git's own error line, ending as a sentence, or null. */
function said(run: GitRun): string | null {
	const line = withoutCredentials(run.stderr).trim().split("\n").map(part => part.trim()).find(part => /^(?:fatal|error):/i.test(part));
	return line === undefined ? null : /[.!?]$/.test(line) ? line : `${line}.`;
}

export function createBaseRefs(options: BaseRefsOptions): BaseRefs {
	const { includes, runGit, turns, fetch, now = Date.now } = options;
	const read = (args: readonly string[], cwd: string) => runGit(args, { network: false, cwd });

	async function lines(args: readonly string[], cwd: string): Promise<string | null> {
		const run = await read(args, cwd);
		return run.exitCode === 0 ? run.stdout : null;
	}

	/** The commit a full ref names now, or null. */
	async function commitOf(repository: string, ref: string): Promise<string | null> {
		const out = await lines(["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], repository);
		return out === null ? null : out.trim();
	}

	/** The worktree that has the branch checked out, from Git's own list, which every worktree is on. Git on Windows prints it with forward slashes, so it is put in this system's form. */
	async function checkoutOf(repository: string, branch: string): Promise<BaseCheckout | null> {
		const list = await lines(["worktree", "list", "--porcelain"], repository);
		if (list === null) return null;
		for (const block of list.split("\n\n")) {
			const fields = block.split("\n");
			const path = fields.find(line => line.startsWith("worktree "))?.slice("worktree ".length);
			if (path !== undefined && fields.includes(`branch refs/heads/${branch}`)) return { path: normalize(path), changed: await hasChanges(path) };
		}
		return null;
	}

	/** Whether a worktree has changes Git tracks that are not committed. One Git cannot read counts as changed. */
	async function hasChanges(path: string): Promise<boolean> {
		const out = await lines(["status", "--porcelain", "--untracked-files=no"], path);
		return out === null || out.trim() !== "";
	}

	/** Whether a name is one Git takes for a branch. Timber checks a branch name the same way before it fetches one (`refreshRemoteBranch`). */
	async function isBranchName(repository: string, branch: string): Promise<boolean> {
		if (branch.startsWith("-")) return false;
		return (await lines(["check-ref-format", "--branch", branch], repository))?.trim() === branch;
	}

	async function lookUp(repository: string, hash: string): Promise<HashFound> {
		const commit = await lines(hashLookupArguments(hash), repository);
		if (commit !== null && isCommitHash(commit.trim())) return { kind: "commit", commit: commit.trim() };
		if (isCommitHash(hash)) return { kind: "none" };
		const candidates = await lines(hashCandidatesArguments(hash), repository);
		return candidates !== null && candidates.trim().split("\n").length > 1 ? { kind: "ambiguous" } : { kind: "none" };
	}

	async function readBase({ repository, base }: BaseReadRequest): Promise<BaseRead> {
		const text = base.trim();
		const [refs, remotes] = await Promise.all([lines(baseRefArguments(), repository), lines(["remote"], repository)]);
		if (refs === null || remotes === null) return { kind: "unread", message: "Git could not list the branches and tags." };
		const found = readBaseText(text, parseBaseRefs(refs), remotes.split("\n").filter(name => name !== ""));
		if (found.kind === "lookup") return readHashBase(found.hash, await lookUp(repository, found.hash));
		if (found.kind === "remote" && found.commit === null) return await isBranchName(repository, found.branch) ? found : { kind: "unknown", message: `${found.branch} is not a branch name.` };
		if (found.kind !== "local") return found;
		const sync = await lines(branchSyncArguments(), repository);
		return { ...found, sync: sync === null ? null : parseBranchSync(sync).get(found.branch) ?? null, checkout: await checkoutOf(repository, found.branch) };
	}

	/**
	 * Run steps one after another, stopping at the first that fails. A step
	 * that reaches a remote runs as a fetch of the repository's, and its failure
	 * does not stop the rest: they work on the commits of the last fetch, as Pull
	 * does. Answers the failed step, or the fetch's failure.
	 */
	async function runSteps(repository: string, steps: readonly BaseStep[]): Promise<{ failed: { step: BaseStep; run: GitRun; index: number } | null; fetchFailed: GitRun | null }> {
		let fetchFailed: GitRun | null = null;
		for (const [index, step] of steps.entries()) {
			if (step.network) {
				const run = await fetch(repository, step.args, step.folder);
				if (run === null) return { failed: { step, run: { exitCode: null, stdout: "", stderr: notListed(repository), timedOut: false }, index }, fetchFailed };
				if (run.exitCode !== 0) fetchFailed = run;
				continue;
			}
			const run = await runGit(step.args, { network: false, cwd: step.folder, limitMilliseconds: FETCH_MILLISECONDS });
			if (run.exitCode !== 0) return { failed: { step, run, index }, fetchFailed };
		}
		return { failed: null, fetchFailed };
	}

	function failure(repository: string, failed: { step: BaseStep; run: GitRun; index: number }): Extract<SyncBaseResult, { outcome: "failed" }> {
		const command = describeBaseStep(failed.step, repository);
		const why = said(failed.run) ?? (failed.run.timedOut ? "Git took too long and was stopped." : `${command} ended with exit code ${failed.run.exitCode}.`);
		return { outcome: "failed", ran: failed.index > 0, command, message: `${why} Check the branch before trying again.` };
	}

	const refused = (message: string): { outcome: "refused"; message: string } => ({ outcome: "refused", message: `${message} Nothing was changed.` });

	/** Why the branch or its upstream is not what the shown commands named, or null. */
	async function branchMismatch({ repository, branch, commit, upstreamRef, remote }: SyncBaseRequest): Promise<string | null> {
		if (await commitOf(repository, `refs/heads/${branch}`) !== commit) return `${branch} moved since the commands were shown. Look at them again.`;
		const sync = await lines(branchSyncArguments(), repository);
		const state = sync === null ? undefined : parseBranchSync(sync).get(branch);
		const same = state?.kind === "tracking" && state.upstreamRef === upstreamRef && state.remote === remote;
		return same ? null : `The upstream of ${branch} is no longer ${upstreamRef}. Look at the commands again.`;
	}

	/** Why where the branch is checked out is not what was named, or has uncommitted changes, or null. `then` ends the sentence. */
	async function checkoutMismatch(repository: string, branch: string, checkout: string | null, then: string): Promise<string | null> {
		const now = await checkoutOf(repository, branch);
		if ((now?.path ?? null) !== checkout) return `Where ${branch} is checked out changed since the commands were shown. Look at them again.`;
		return now?.changed ? `${now.path}, which has ${branch} checked out, has uncommitted changes. Commit or stash them, then ${then} again.` : null;
	}

	/** Whether the branch has commits its upstream does not. */
	async function hasOwnCommits(repository: string, branch: string, upstreamRef: string): Promise<boolean> {
		const own = await lines(["rev-list", "--count", `${upstreamRef}..refs/heads/${branch}`], repository);
		return own !== null && Number(own.trim()) > 0;
	}

	/** Why the upstream, after the fetch, is not one the shown commands can move the branch to, or null with its commit. */
	async function upstreamAfterFetch({ repository, branch, upstreamRef, backup }: SyncBaseRequest): Promise<{ commit: string } | { refused: string }> {
		const upstream = await commitOf(repository, upstreamRef);
		if (upstream === null) return { refused: `${upstreamRef} does not name a commit.` };
		// A branch with commits of its own needs the backup the shown commands named; one without needs none.
		const diverged = await hasOwnCommits(repository, branch, upstreamRef);
		if (diverged !== (backup !== null)) return { refused: `${branch} ${diverged ? "now has" : "no longer has"} commits ${upstreamRef} does not. Look at the commands again.` };
		return { commit: upstream };
	}

	/**
	 * A Sync base whose move failed after its backup was made: the backup is
	 * deleted again, only while it is still at the branch's commit, so a retry
	 * does not leave one more behind. The failure says what became of it.
	 */
	async function failedMove(request: SyncBaseRequest, failed: { step: BaseStep; run: GitRun; index: number }): Promise<SyncBaseResult> {
		const result = failure(request.repository, { ...failed, index: failed.index + 1 });
		const madeBackup = request.backup !== null && failed.index > 0;
		if (!madeBackup) return result;
		const removed = await runGit(deleteBackupArguments(request.backup!, request.commit), { network: false, cwd: request.repository });
		const backup = removed.exitCode === 0 ? `${request.backup} was deleted again, and ${request.branch} did not move.` : `${request.backup} is still there, at the commit ${request.branch} is at.`;
		return { ...result, message: `${result.message.replace(/ Check the branch before trying again\.$/, "")} ${backup} Check the branch before trying again.` };
	}

	/** Sync base's steps for a request that was checked, in the repository's turn. */
	async function syncChecked(request: SyncBaseRequest): Promise<SyncBaseResult> {
		const { repository, branch, commit, upstreamRef, backup } = request;
		const wrong = await branchMismatch(request) ?? await checkoutMismatch(repository, branch, request.checkout, "sync");
		if (wrong !== null) return refused(wrong);
		const [fetchStep, ...rest] = syncBaseSteps(request);
		const fetched = await runSteps(repository, [fetchStep!]);
		if (fetched.failed !== null) return failure(repository, fetched.failed);
		const upstream = await upstreamAfterFetch(request);
		if ("refused" in upstream) return refused(upstream.refused);
		const ran = await runSteps(repository, rest);
		if (ran.failed !== null) return failedMove(request, ran.failed);
		const fetchFailure = fetched.fetchFailed === null ? null : readFetchFailure(fetched.fetchFailed.stderr, now());
		return { outcome: "synced", branch, upstream: upstreamRef, previous: commit, commit: upstream.commit, backup: backup === null ? null : { branch: backup, commit }, fetchFailure };
	}

	/** Undo's steps for a request that was checked, in the repository's turn. */
	async function undoChecked(request: UndoSyncBaseRequest): Promise<UndoSyncBaseResult> {
		const { repository, branch, commit, backup, backupCommit } = request;
		if (await commitOf(repository, `refs/heads/${branch}`) !== commit) return refused(`${branch} moved since then.`);
		if (await commitOf(repository, `refs/heads/${backup}`) !== backupCommit) return refused(`${backup} moved or is gone.`);
		const wrong = await checkoutMismatch(repository, branch, request.checkout, "undo");
		if (wrong !== null) return refused(wrong);
		const ran = await runSteps(repository, undoSyncBaseSteps(request));
		return ran.failed === null ? { outcome: "undone", branch } : failure(repository, ran.failed);
	}

	/** Run `task` in the repository's turn, answering a failure when it throws. */
	function inTurn<Result>(repository: string, what: string, task: () => Promise<Result>): Promise<Result | Extract<SyncBaseResult, { outcome: "failed" }>> {
		return turns.inTurn(repository, () => task().catch(error => ({ outcome: "failed" as const, ran: true, command: null, message: `${what} stopped: ${messageOf(error)}. Check the branch before trying again.` })));
	}

	async function sync(request: SyncBaseRequest): Promise<SyncBaseResult> {
		const texts = textsOf(request, ["repository", "branch", "commit", "remote", "upstreamRef"] as const);
		if (texts === null || !isTextOrNull(request.checkout) || !isTextOrNull(request.backup)) return refused("The request for Sync base is not complete.");
		const whole: SyncBaseRequest = { ...texts, checkout: request.checkout, backup: request.backup };
		if (!await includes(whole.repository)) return refused(notListed(whole.repository));
		if (whole.branch.startsWith("-")) return refused(`${whole.branch} is not a branch Sync base can move.`);
		if (whole.backup !== null && !isBackupBranchOf(whole.backup, whole.branch)) return refused(`${whole.backup} is not a backup branch name for ${whole.branch}.`);
		return inTurn(whole.repository, "Sync base", () => syncChecked(whole));
	}

	async function undo(request: UndoSyncBaseRequest): Promise<UndoSyncBaseResult> {
		const texts = textsOf(request, ["repository", "branch", "commit", "backup", "backupCommit"] as const);
		if (texts === null || !isTextOrNull(request.checkout)) return refused("The request to undo Sync base is not complete.");
		const whole: UndoSyncBaseRequest = { ...texts, checkout: request.checkout };
		if (!await includes(whole.repository)) return refused(notListed(whole.repository));
		if (whole.branch.startsWith("-") || !isBackupBranchOf(whole.backup, whole.branch) || !isCommitHash(whole.backupCommit)) return refused(`${whole.backup} is not a backup branch of ${whole.branch}.`);
		return inTurn(whole.repository, "Undo", () => undoChecked(whole));
	}

	/** Why a fetch of a remote base cannot run, or null when it can. */
	async function whyNoFetch({ repository, remote, branch }: BaseFetchRequest): Promise<string | null> {
		if (!await includes(repository)) return notListed(repository);
		const remotes = await lines(["remote"], repository);
		if (remote.startsWith("-") || remotes === null || !remotes.split("\n").includes(remote)) return `This repository has no remote ${remote}.`;
		return await isBranchName(repository, branch) ? null : `${branch} is not a branch name.`;
	}

	async function fetchRemote(request: BaseFetchRequest): Promise<BaseFetchResult> {
		const texts = textsOf(request, ["repository", "remote", "branch"] as const);
		if (texts === null) return { outcome: "failed", message: "The request to fetch the base is not complete. Nothing was run." };
		const why = await whyNoFetch(texts);
		if (why !== null) return { outcome: "failed", message: `${why} Nothing was run.` };
		const { repository, remote, branch } = texts;
		const step = remoteFetchStep(repository, remote, branch);
		const run = await fetch(repository, step.args, step.folder);
		if (run === null) return { outcome: "failed", message: `${notListed(repository)} Nothing was run.` };
		if (run.exitCode !== 0) {
			return /couldn't find remote ref/i.test(run.stderr)
				? { outcome: "failed", message: `${remote} has no branch ${branch}.` }
				: { outcome: "failed", message: `Could not fetch ${remote}/${branch}: ${readFetchFailure(run.stderr, now()).message}` };
		}
		const commit = await commitOf(repository, `refs/remotes/${remote}/${branch}`);
		return commit === null ? { outcome: "failed", message: `${remote}/${branch} does not name a commit after the fetch.` } : { outcome: "fetched", commit };
	}

	return {
		async read(request) {
			const { repository, base } = (request ?? {}) as Partial<BaseReadRequest>;
			if (typeof repository !== "string" || typeof base !== "string" || base.trim() === "") return null;
			if (!await includes(repository)) return null;
			try {
				return await readBase({ repository, base });
			} catch (error) {
				return { kind: "unread", message: `Git could not read the base: ${messageOf(error)}.` };
			}
		},
		fetchRemote,
		sync,
		undo,
	};
}
