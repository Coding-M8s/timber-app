import { pullsInsteadOfRebase } from "../../shared/fallback-base";
import type { Repository, Worktree } from "../../shared/model";
import { type AlignRead, ALIGN_BLOCKED, alignTargetOf } from "../../shared/align";
import type { UndoSyncBaseRequest } from "../../shared/base-ref";
import { type ForcePushRead, forcePushTargetOf } from "../../shared/force-push";
import type { ActionTarget, AlignTarget, ForcePushTarget, SyncActionKind, SyncActionResult } from "../../shared/sync-actions";
import type { ToastAction } from "../store/state";
import type { SubmissionOutcome, SubmissionState } from "../store/submission";
import { type SyncDialogCommands, actionTargetOfWorktree, describeSyncCommands, describeSyncRefusalNote, describeSyncTitle } from "../sync-action-format";

/**
 * What a sync action's dialog shows, worked out from its props alone. Pure,
 * so the dialog's choices can be tested without a window.
 */
export interface SyncDialogLook {
	title: string;
	target: ActionTarget | null;
	commands: SyncDialogCommands | null;
	/** The note under Git's or Timber's words, or null. */
	note: string | null;
	/** After a run, something did run: the notes for a worktree or upstream that went say only what is so now. */
	ran: boolean;
	/** The worktree is in the list and has something to sync with, so the action can be submitted. */
	canSubmit: boolean;
}

/** What Align's dialog knows of the branch: still being read, unreadable, or read, with the target its commands name. */
export type Alignment =
	| { state: "reading" }
	| { state: "failed"; message: string }
	| { state: "read"; read: Extract<AlignRead, { outcome: "read" }>; target: AlignTarget };

/** A read as the dialog keeps it, its backup branch named for `at`. */
export const alignmentOf = (read: AlignRead, at: Date): Alignment => read.outcome === "failed" ? { state: "failed", message: read.message } : { state: "read", read, target: alignTargetOf(read, at) };

/** What Force push's dialog knows of the branch, read once: still being read, unreadable, or read, with the target its command names. */
export type Replacement =
	| { state: "reading" }
	| { state: "failed"; message: string }
	| { state: "read"; read: Extract<ForcePushRead, { outcome: "read" }>; target: ForcePushTarget };

export const replacementOf = (read: ForcePushRead): Replacement => read.outcome === "failed" ? { state: "failed", message: read.message } : { state: "read", read, target: forcePushTargetOf(read) };

/** Why Align cannot run on the branch as read, or null. */
export function alignBlocker(alignment: Alignment | null): string | null {
	if (alignment === null || alignment.state === "reading") return null;
	if (alignment.state === "failed") return alignment.message;
	return alignment.read.changed ? ALIGN_BLOCKED : null;
}

/** The Undo of an align that kept a backup branch, or null when there is nothing to put back. */
export function undoOfAlign(repository: string, worktree: string, result: SyncActionResult): UndoSyncBaseRequest | null {
	if (result.outcome !== "done" || !result.aligned?.backup) return null;
	const { branch, commit, backup } = result.aligned;
	return { repository, branch, commit, backup: backup.branch, backupCommit: backup.commit, checkout: worktree };
}

/** What the toast of a run says, with Undo when an align kept a backup branch. */
export function withUndo(presented: SubmissionOutcome, undo: UndoSyncBaseRequest | null, undoAction: (undo: UndoSyncBaseRequest) => ToastAction): SubmissionOutcome {
	return presented.ok && undo !== null ? { ...presented, action: undoAction(undo) } : presented;
}

/** What the action's commands name: for Align and Force push the branch as read, and otherwise the upstream as the list has it. */
export function targetOf(action: SyncActionKind, worktree: Worktree | null, alignment: Alignment | null, replacement: Replacement | null = null): ActionTarget | null {
	const listed = actionTargetOfWorktree(action, worktree);
	if (listed === null || (action !== "align" && action !== "force-push")) return listed;
	const read = action === "align" ? alignment : replacement;
	return read?.state === "read" ? read.target : null;
}

export function describeSyncDialog({ action, worktree, path, result, rebaseOffered, alignment = null, replacement = null }: {
	action: SyncActionKind;
	worktree: Worktree | null;
	path: string;
	result: SyncActionResult | null;
	rebaseOffered: boolean;
	/** For Align: what was read of the branch. */
	alignment?: Alignment | null;
	/** For Force push: what was read of the branch. */
	replacement?: Replacement | null;
}): SyncDialogLook {
	const target = targetOf(action, worktree, alignment, replacement);
	return {
		title: worktree ? describeSyncTitle(action, worktree) : `${path} is no longer in the list`,
		target,
		commands: target && worktree ? describeSyncCommands(action, target, worktree.path) : null,
		note: result ? describeSyncRefusalNote(result, rebaseOffered) : null,
		ran: result !== null && !(result.outcome === "failed" && !result.ran),
		canSubmit: worktree !== null && target !== null && alignBlocker(alignment) === null,
	};
}

/** The worktree with the given id in the given repository, as the list has it now, or null. */
export function findListedWorktree(repositories: readonly Repository[], repository: string, id: string): Worktree | null {
	return repositories.find(candidate => candidate.path === repository)?.worktrees.find(candidate => candidate.id === id) ?? null;
}

/** Rebase is offered, so a refusal may point to it, unless a primary checkout pulls in its place. */
export function syncDialogOffersRebase(repository: Repository | undefined, worktree: Worktree | null): boolean {
	return repository === undefined || worktree === null || !pullsInsteadOfRebase(repository, worktree);
}

/** A pull or push that ran without the dialog and did not work shows its failure until it is submitted again. */
export function syncDialogSubmission(ended: Exclude<SyncActionResult, { outcome: "done" }> | null, submission: SubmissionState): SubmissionState {
	return ended !== null && !submission.running && submission.failure === null ? { running: false, failure: ended.failure } : submission;
}

/** The upstream a tracking worktree follows, or null. */
export function trackedUpstream(worktree: Pick<Worktree, "sync"> | null | undefined): string | null {
	const sync = worktree?.sync;
	return sync?.kind === "tracking" ? sync.upstream : null;
}
