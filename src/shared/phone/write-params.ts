import type { CommitRequest } from "../commit-staged";
import { CONFLICT_SIDES, type ConflictSide, FINISH_ACTIONS, type FinishAction, type FinishOperationRequest, type ResolveConflictRequest, isGitOperation } from "../conflicts";
import type { IndexWriteRequest } from "../index-writes";
import { type ActionTarget, type SyncActionRequest, NO_UPSTREAM, isPhoneSyncAction } from "../sync-actions";
import { isRecord, readFileTarget, text } from "./changes-params";

/**
 * Reads what a phone sent for the writes of issue 454: stageFiles,
 * unstageFiles, commitStaged, and runSyncAction. Each must be exactly the
 * request the window sends, with `shown` or `target` as the phone showed
 * them; the main process then checks it again as it does for the window
 * (the worktree is listed, each file is listed now, the command is the one
 * shown, the upstream is the one shown). Pure; a bad shape throws an Error,
 * which the bridge answers as an error without calling the handler.
 */

/** The arguments the phone showed: a list of words, at least one. */
function shown(record: Record<string, unknown>): string[] {
	return shownWords(record.shown);
}

function shownWords(words: unknown): string[] {
	if (!Array.isArray(words) || words.length === 0 || !words.every(word => typeof word === "string")) throw new Error("The request needs shown as the command's words.");
	return [...words] as string[];
}

/** Where a write runs: the repository's primary checkout and the worktree's registered path. */
function place(params: unknown): { record: Record<string, unknown>; repository: string; worktree: string } {
	if (!isRecord(params)) throw new Error("The request needs repository and worktree.");
	return { record: params, repository: text(params, "repository"), worktree: text(params, "worktree") };
}

/** A stage or unstage of files of the Uncommitted list. Throws when it is not exactly that. */
export function readIndexWriteParams(params: unknown): IndexWriteRequest {
	const { record, repository, worktree } = place(params);
	const files = record.files;
	if (!Array.isArray(files) || files.length === 0) throw new Error("The request needs files, at least one.");
	return { repository, worktree, files: files.map(file => readFileTarget(file)), shown: shown(record) };
}

/** A commit of what is staged. Throws when it is not exactly that. */
export function readCommitParams(params: unknown): CommitRequest {
	const { record, repository, worktree } = place(params);
	return { repository, worktree, message: text(record, "message"), shown: shown(record) };
}

/** One conflict resolved with one side (issue 817), with every command as it was shown. Throws when it is not exactly that. */
export function readResolveParams(params: unknown): ResolveConflictRequest {
	const { record, repository, worktree } = place(params);
	if (!(CONFLICT_SIDES as readonly unknown[]).includes(record.side)) throw new Error("The request needs side as ours or theirs.");
	if (!Array.isArray(record.shown) || record.shown.length === 0) throw new Error("The request needs shown as a list of commands.");
	return { repository, worktree, path: text(record, "path"), side: record.side as ConflictSide, version: text(record, "version"), shown: record.shown.map(shownWords) };
}

/** A Continue or an Abort of the operation that was shown (issue 817). Throws when it is not exactly that. */
export function readFinishParams(params: unknown): FinishOperationRequest {
	const { record, repository, worktree } = place(params);
	if (!isGitOperation(record.operation)) throw new Error("The request needs operation as merge, rebase, cherry-pick, or revert.");
	if (!(FINISH_ACTIONS as readonly unknown[]).includes(record.action)) throw new Error("The request needs action as continue or abort.");
	return { repository, worktree, operation: record.operation, action: record.action as FinishAction, shown: shown(record) };
}

/** What the shown commands named: an upstream on a remote, or no upstream yet. */
function readTarget(target: unknown): ActionTarget {
	if (!isRecord(target)) throw new Error("The request needs target.");
	if (target.kind === "no-upstream" && Object.keys(target).length === 1) return NO_UPSTREAM;
	if (Object.keys(target).length !== 2) throw new Error("The request needs target as remote and upstreamRef, or no upstream.");
	return { remote: text(target, "remote"), upstreamRef: text(target, "upstreamRef") };
}

/** A Pull or a Push of one worktree; Align is the desktop's alone. Throws when it is not exactly that. */
export function readSyncParams(params: unknown): SyncActionRequest {
	const { record, repository, worktree } = place(params);
	if (!isPhoneSyncAction(record.action)) throw new Error("The request needs action as pull or push.");
	return { action: record.action, repository, worktree, target: readTarget(record.target) };
}
