import type { Repository, Worktree } from "../../shared/model";
import type { DoneOptions } from "../../shared/timber-done";
import { type AppState, type DialogRequest, type Removal, removalAt } from "../store/state";
import type { SubmissionState } from "../store/submission";

/** The base as the options hold it: no surrounding space, and null when empty. */
export const baseOf = (draft: string): string | null => draft.trim() || null;

/** What the Done dialog is about: the repository and worktree as the list has them now, and any removal on record. */
export interface DoneDialogTarget {
	repository: Repository | undefined;
	listed: Worktree | null;
	removal: Removal | null;
}

export function doneDialogTarget(state: Pick<AppState, "repositories" | "removals">, request: Extract<DialogRequest, { kind: "done-worktree" }>): DoneDialogTarget {
	const repository = state.repositories.find(candidate => candidate.path === request.repository);
	const listed = repository?.worktrees.find(candidate => candidate.id === request.worktree) ?? null;
	// The removal is named by the registered path, which stays while the worktree's identity can change.
	const removal = listed
		? removalAt(state, request.repository, listed.path)
		: state.removals.find(candidate => candidate.repository === request.repository && candidate.worktree.id === request.worktree) ?? null;
	return { repository, listed, removal };
}

/** Whether the removal runs, and the submission the dialog shows for it: its failure, when it failed. */
export function doneSubmission(removal: Removal | null): { running: boolean; submission: SubmissionState } {
	const running = removal?.status.kind === "running";
	return { running, submission: { running, failure: removal?.status.kind === "failed" ? removal.status.failure : null } };
}

/** The options a committed base draft asks for, or null when the base on screen is already the one previewed. */
export function committedBase(baseDraft: string, options: DoneOptions): DoneOptions | null {
	const base = baseOf(baseDraft);
	return base === options.base ? null : { ...options, base };
}
