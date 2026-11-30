import { pullsInsteadOfRebase } from "../../shared/fallback-base";
import type { Repository, Worktree } from "../../shared/model";
import type { ActionTarget, SyncActionKind, SyncActionResult } from "../../shared/sync-actions";
import type { SubmissionState } from "../store/submission";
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

export function describeSyncDialog({ action, worktree, path, result, rebaseOffered }: {
	action: SyncActionKind;
	worktree: Worktree | null;
	path: string;
	result: SyncActionResult | null;
	rebaseOffered: boolean;
}): SyncDialogLook {
	const target = actionTargetOfWorktree(action, worktree);
	return {
		title: worktree ? describeSyncTitle(action, worktree) : `${path} is no longer in the list`,
		target,
		commands: target && worktree ? describeSyncCommands(action, target, worktree.path) : null,
		note: result ? describeSyncRefusalNote(result, rebaseOffered) : null,
		ran: result !== null && !(result.outcome === "failed" && !result.ran),
		canSubmit: worktree !== null && target !== null,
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

/** A pull that ran without the dialog and did not work shows its failure until Pull is submitted again. */
export function syncDialogSubmission(ended: Exclude<SyncActionResult, { outcome: "done" }> | null, submission: SubmissionState): SubmissionState {
	return ended !== null && !submission.running && submission.failure === null ? { running: false, failure: ended.failure } : submission;
}

/** The upstream a tracking worktree follows, or null. */
export function trackedUpstream(worktree: Pick<Worktree, "sync"> | null | undefined): string | null {
	const sync = worktree?.sync;
	return sync?.kind === "tracking" ? sync.upstream : null;
}
