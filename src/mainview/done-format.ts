import type { SyncState } from "../shared/model";
import { DONE_PREVIEW_MINUTES, type DonePreview, type DoneReviewKeptReason, type DoneReviewOutcome } from "../shared/timber-done";

/**
 * The wording of the Done dialog. Pure. It only puts into words what Timber's
 * preview says, plus the upstream state the app already shows in the list.
 * Nothing here decides whether a worktree may be removed: Timber does.
 *
 * One name for the action: "Done" is the entry that opens the dialog, in the
 * command palette and both menus, and "Remove" is its verb everywhere after
 * that: the title, the button, progress, toasts, and tooltips. "Delete" is
 * only said of what stops existing with the folder: its files and its branch.
 */

/** Said in a preview that deletes no review: Timber's cleanup then works on local state only. */
export const DONE_REMOTE_NOTE = "Nothing on a remote is touched. Remote branches and remote-tracking refs stay as they are.";

/** The label of the one switch of Clean up merged and picked worktrees (issue 1183). */
export const CLEAN_UP_REVIEW_SWITCH_LABEL = "Delete my reviews for everyone";

/** What that switch does, under its label. */
export const CLEAN_UP_REVIEW_SWITCH_HINT = "Permanently removes the review of each worktree below that says so, with every reviewer's decisions, for everyone. Off keeps every review.";

/** Said in place of the two notes below once a ticked row deletes a review. */
export const CLEAN_UP_DELETES_REVIEWS_NOTE = "Nothing else on a remote is touched. Only the reviews of ticked worktrees that say so above are deleted.";

/** Said while no ticked row deletes a review. */
export const CLEAN_UP_REVIEWS_NOTE = "Each branch's review stays on the remote. Its pull request's author can delete it from Done, or from Settings, Repository, Reviews.";

/** The label of the author's switch (issue 688). */
export const DONE_REVIEW_SWITCH_LABEL = "Delete the review for everyone";

/** What the author's switch does, under its label. */
export const DONE_REVIEW_SWITCH_HINT = "Removes the branch's review from the review remote, with every reviewer's decisions, for everyone.";

/** Why the author's switch is off while the branch is kept: Timber deletes a review only with its branch. */
export const DONE_REVIEW_KEEP_BRANCH_HINT = "Keeping the local branch keeps its review too.";

/** Said instead of the switch to anyone but the pull request's author, or when the author is not known. */
export const DONE_REVIEW_STAYS = "The review stays on the remote for its author.";

/**
 * What the preview says of remote refs: nothing is touched, or the branch's
 * review is deleted for everyone, always or on the condition Timber checks.
 * `asked` is true when the person turned the author's switch on, so a
 * review that Timber keeps anyway is said to be kept.
 */
export function describeRemoteEffect(preview: DonePreview, asked: boolean): string {
	const effect = describeReviewEffect(preview, asked);
	const rest = preview.review === null ? DONE_REMOTE_NOTE : "Nothing else on a remote is touched.";
	return effect === null ? rest : `${effect} ${rest}`;
}

/** What becomes of the branch's review, from the preview, or null when it is kept and nobody `asked` otherwise. */
export function describeReviewEffect(preview: DonePreview, asked: boolean): string | null {
	const { review } = preview;
	if (review === null) {
		const kept = asked && preview.worktree.branch !== null && !preview.options.keepBranch;
		return kept ? "Timber keeps the branch's review for this repository (its delete_review_after_merge setting, or no review remote)." : null;
	}
	const target = `the review ${review.ref} on ${review.remote}, with every reviewer's decisions,`;
	if (review.when === "always") return `After the branch is deleted, ${target} is deleted for everyone.`;
	return `If your pull request merged this branch's last commit, ${target} is deleted for everyone after the branch is. Otherwise it stays.`;
}

/**
 * Each reason in words that name GitHub or Bitbucket, never GitHub alone
 * (issue 727). The record does not say which host, or whether the review
 * remote itself failed, so the reasons below add Timber's own words, which do.
 */
const KEPT_WORDS: Record<DoneReviewKeptReason, string> = {
	"not-author": "the pull request is someone else's",
	"not-merged": "the pull request has not merged",
	"different-commit": "the pull request merged a different commit than the branch's last one",
	"no-pull-request": "no pull request from the branch was found",
	offline: "the review remote, or GitHub or Bitbucket, could not be reached",
	"sign-in-needed": "the review remote, or GitHub or Bitbucket, needs a sign-in",
	"not-github": "the review remote is on neither GitHub nor Bitbucket",
	"lookup-failed": "the pull request could not be read",
	setting: "Timber's delete_review_after_merge setting keeps it",
};

/** The reasons whose fix only Timber's words name: which host, which sign-in, or what the lookup lacked. */
const TOLD_REASONS: ReadonlySet<DoneReviewKeptReason> = new Set(["offline", "sign-in-needed", "lookup-failed"]);

/** Why a review was kept, with Timber's words where only they name the fix. */
function describeKept({ reason, diagnostic }: Extract<DoneReviewOutcome, { kind: "kept" }>): string {
	return TOLD_REASONS.has(reason) && diagnostic !== null ? `${KEPT_WORDS[reason]}. Timber says: ${diagnostic}` : KEPT_WORDS[reason];
}

/** What became of the branch's review, as the done record says it (issue 688). */
export function describeReviewOutcome(outcome: DoneReviewOutcome): string {
	switch (outcome.kind) {
		case "deleted":
			return "Review deleted for everyone";
		case "kept":
			return `Review kept: ${describeKept(outcome)}`;
		case "failed":
			return `Couldn't delete the review: ${outcome.ref}`;
	}
}

/** A toast with the review's outcome after it, when there is one. */
export function withReviewOutcome(toast: string, outcome: DoneReviewOutcome | null | undefined): string {
	return outcome ? `${toast}. ${describeReviewOutcome(outcome)}` : toast;
}

/** A removed worktree of a run whose review was not cleaned up as asked. */
export interface ReviewLeft {
	/** The worktree's name in the list. */
	label: string;
	outcome: Extract<DoneReviewOutcome, { kind: "kept" | "failed" }>;
}

/**
 * What the toast of a run adds about reviews (issue 1183), or null for none:
 * each that was to be deleted and was not, with why, and each whose ref in
 * this repository was left behind.
 */
export function describeReviewsLeft(left: readonly ReviewLeft[]): string | null {
	const list = (items: readonly ReviewLeft[]) => items.map(({ label, outcome }) => {
		const why = outcome.kind === "kept" ? describeKept(outcome) : outcome.diagnostic;
		return why === null ? label : `${label} (${why.replace(/\.$/, "")})`;
	}).join(", ");
	const localOnly = left.filter(({ outcome }) => outcome.kind === "failed" && outcome.localOnly);
	const onRemote = left.filter(item => !localOnly.includes(item));
	const parts = [
		...(onRemote.length > 0 ? [`${onRemote.length === 1 ? "Review" : "Reviews"} not deleted: ${list(onRemote)}.`] : []),
		...(localOnly.length > 0 ? [`Local review data left behind: ${list(localOnly)}.`] : []),
		// Only a failure leaves a record in the sidebar.
		...(left.some(({ outcome }) => outcome.kind === "failed") ? ["The sidebar shows what Timber said."] : []),
	];
	return parts.length === 0 ? null : parts.join(" ");
}

export const DONE_EXPIRED_NOTE = `This preview expired. Timber accepts a preview for ${DONE_PREVIEW_MINUTES} minutes, so ask for a new one.`;

/** Why the Done control is not offered for a primary checkout. Timber refuses it as well. */
export const DONE_PRIMARY_NOTE = "The primary checkout is never removed.";

/** What the Done control does, as its tooltip, wherever it is offered. */
export const DONE_CONTROL_TITLE = "Remove this worktree, after a preview of what would be lost";

/** How many modified and untracked files the folder holds, all of which are deleted with it. */
export function filesLost(preview: DonePreview): number {
	const { changes } = preview.worktree;
	return changes.kind === "known" ? changes.modified.length + changes.untracked.length : 0;
}

/** What happens to the local branch. */
export function describeBranchEffect(preview: DonePreview): string {
	const { branch, head } = preview.worktree;
	if (branch === null) return `No local branch is deleted: the worktree is on a detached HEAD${head ? ` at ${head.slice(0, 7)}` : ""}.`;
	return preview.options.keepBranch ? `The local branch ${branch} is kept.` : `The local branch ${branch} is deleted.`;
}

/**
 * A sentence about commits that may exist only on the branch being deleted,
 * or null when the list gives no reason to mention them. `sync` is how the
 * branch stood against its upstream when the list was read: the preview itself
 * says nothing about commits.
 */
export function describeUnpublishedCommits(preview: DonePreview, sync: SyncState | null): string | null {
	const { branch } = preview.worktree;
	if (branch === null || preview.options.keepBranch || sync === null) return null;
	const lost = "Commits that are only on this branch are deleted with it.";
	switch (sync.kind) {
		case "unpublished":
			return `${branch} was never published. ${lost}`;
		case "gone":
			return `Its upstream ${sync.upstream} was deleted. ${lost}`;
		case "tracking":
			if (sync.ahead === 0) return null;
			return `${sync.ahead} ${sync.ahead === 1 ? "commit is" : "commits are"} not on ${sync.upstream} as of the last fetch. ${lost}`;
	}
}

/** What happens to ignored files, including the scope Timber's contract asks the app to spell out. */
export function describeIgnoredEffect(preview: DonePreview): string {
	const count = preview.ignored.length;
	if (!preview.options.discardIgnored) {
		return "No ignored files exist. If any appear before the removal, Timber stops and removes nothing.";
	}
	const scope = "Removing covers every ignored file in the folder, including ones that scripts run before the removal create or change.";
	if (count === 0) return `No ignored files were found. ${scope}`;
	return `${count} ignored ${count === 1 ? "path is" : "paths are"} deleted with the folder. ${scope}`;
}

/** The label of the option that makes Timber refuse while ignored files exist (`--keep-ignored`), rather than delete them. */
export const KEEP_IGNORED_LABEL = "Stop if there are ignored files (don't delete them)";

/** The plain sentence the dialog leads with, before the exact folder. */
export const DONE_LEAD = "Removes this worktree's folder from this computer.";

/** The label over the exact Timber commands, which the dialog shows before they run. */
export const DONE_COMMAND_LABEL = "Timber command";

/** The label over the preview command, which runs when the dialog opens, when an option changes, and on Preview again. */
export const DONE_PREVIEW_COMMAND_LABEL = "Timber command for the preview";

/** The dialog's title and the label of the button that keeps the worktree. */
export interface DoneHeading {
	title: string;
	cancelLabel: string;
}

/**
 * The title says what is at risk, from the preview on screen and the
 * upstream state the list has. Modified or untracked files make it "Delete
 * anyway?", with Keep. Without them, commits that may be only on the branch
 * being deleted name the branch and why, with Cancel: the same commits the
 * body's sentence is about (`describeUnpublishedCommits`). Otherwise, and
 * while there is no preview to go by, it is "Remove <label>?". This chooses
 * the words and nothing else: nothing is removed before Remove is pressed,
 * and Timber checks the worktree against the preview again.
 */
export function describeDoneHeading(label: string, preview: DonePreview | null, sync: SyncState | null, gone = false): DoneHeading {
	if (gone) return { title: `${label} is no longer in the list`, cancelLabel: "Close" };
	if (preview === null) return { title: `Remove ${label}?`, cancelLabel: "Cancel" };
	if (filesLost(preview) > 0) return { title: "Delete anyway?", cancelLabel: "Keep" };
	const { branch } = preview.worktree;
	if (branch !== null && sync !== null && describeUnpublishedCommits(preview, sync) !== null) {
		switch (sync.kind) {
			case "unpublished":
				return { title: `${branch} was never published`, cancelLabel: "Cancel" };
			case "gone":
				return { title: `The upstream of ${branch} was deleted`, cancelLabel: "Cancel" };
			case "tracking":
				return { title: `${branch} has ${sync.ahead} ${sync.ahead === 1 ? "commit" : "commits"} not on ${sync.upstream}`, cancelLabel: "Cancel" };
		}
	}
	return { title: `Remove ${label}?`, cancelLabel: "Cancel" };
}

/** The toast after a removal that worked. `label` is the worktree's name in the list. */
export function describeDone(label: string, preview: DonePreview): string {
	const { branch } = preview.worktree;
	return branch !== null && preview.options.keepBranch ? `Removed the worktree of ${branch} and kept the branch` : `Removed ${label}`;
}

/** Why a worktree's actions are off while Timber removes it. */
export const BEING_REMOVED_REASON = "Timber is removing this worktree.";

/**
 * The toast after a removal that ran in the background and failed. It only
 * points at the failure: the details stay in the sidebar, unless the
 * repository left the list meanwhile.
 */
export function describeRemovalFailed(label: string, kept: boolean): string {
	return kept ? `Timber did not finish removing ${label}. The sidebar shows what it said.` : `Timber did not finish removing ${label}.`;
}
