import type { Repository, Worktree } from "../../shared/model";
import { pullRequestOf } from "../../shared/pull-requests";
import { reviewDeleteChoice } from "../../shared/review-delete-setting";
import { DEFAULT_DONE_OPTIONS, type DoneOptions, type DoneReviewOption, doneReviewChoice, doneReviewOption } from "../../shared/timber-done";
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

export function doneDialogTarget(state: Pick<AppState, "repositories" | "removals" | "phoneRemovals">, request: Extract<DialogRequest, { kind: "done-worktree" }>): DoneDialogTarget {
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

/** The author's "Delete the review for everyone" switch: whether it is on, and whether the pull request merged, which decides the flag. */
export interface DoneReviewSwitch {
	on: boolean;
	merged: boolean;
}

/**
 * Where the Done dialog starts about the branch's review (issue 688): the
 * switch, only when the signed-in login opened the worktree's pull request,
 * starting as "Delete my review on Done" says, and the options for the first
 * preview. Anyone else, or an author not known, gets no switch and keeps the
 * review (`--keep-review`).
 */
export function doneReviewStart(state: Pick<AppState, "pullRequests" | "preferences">, repository: string, path: string | null): { reviewSwitch: DoneReviewSwitch | null; options: DoneOptions } {
	const entry = path === null ? null : pullRequestOf(state.pullRequests[repository], path);
	const choice = doneReviewChoice(entry, reviewDeleteChoice(state.preferences.reviewDelete, repository) === "always");
	const reviewSwitch = choice.offered ? { on: choice.on, merged: choice.merged } : null;
	return { reviewSwitch, options: withReviewSwitch(DEFAULT_DONE_OPTIONS, reviewSwitch) };
}

/**
 * What Clean up merged and Done for picked worktrees do with each worktree's
 * review while their switch is on (issue 1183): what its own Done dialog
 * would start with. A pull request read for another branch than the
 * worktree has now says nothing of its review, so that is kept. The state is
 * the one given, as the dialog opens.
 */
export function cleanUpReviewOf(state: Pick<AppState, "pullRequests" | "preferences">, repository: string): (worktree: Pick<Worktree, "path" | "branch">) => DoneReviewOption {
	return ({ path, branch }) => {
		const entry = pullRequestOf(state.pullRequests[repository], path);
		return branch === null || entry?.branch !== branch ? "keep" : doneReviewStart(state, repository, path).options.review;
	};
}

/** The options with the review flag the switch asks for: always kept without a switch, and while the branch is kept. */
export function withReviewSwitch(options: DoneOptions, reviewSwitch: DoneReviewSwitch | null): DoneOptions {
	const review = reviewSwitch === null ? "keep" : doneReviewOption(reviewSwitch.on, reviewSwitch.merged, options.keepBranch);
	return review === options.review ? options : { ...options, review };
}
