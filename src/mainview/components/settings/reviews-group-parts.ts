import type { RemoteReview, ReviewAuthorshipFailure, ReviewDeleteResult, ReviewList } from "../../../shared/timber-reviews";
import { displayText } from "../../../shared/timber-record";
import type { ReviewRunEnd } from "../../review-run";

/**
 * The words and choices of Settings, Repository, Reviews (issue 688). Pure.
 * Only reviews whose pull request the signed-in login opened are listed,
 * since only their author may delete them; Timber refuses anyone else.
 */

export const REVIEWS_TEXT = {
	title: "Reviews",
	description: "Branch reviews on this repository's review remote. Deleting one removes every reviewer's decisions, for everyone.",
	settingLabel: "Delete my review on Done",
	settingHint: "Where the Done dialog's \"Delete the review for everyone\" switch starts when you opened the branch's pull request. You can still flip it there. Clean up merged and Done for picked worktrees follow it too, with one \"Delete my reviews for everyone\" switch. It never applies to anyone else's review. Kept in the app's settings.",
	merged: "When the PR merged",
	always: "Always",
	listHint: "Listing reads the review remote and its pull requests on GitHub or Bitbucket. Nothing is changed by it.",
	list: "List my reviews",
	readAgain: "Read again",
	listing: "Reading the reviews on the review remote and their pull requests.",
	onlyAuthor: "Only a review's PR author can delete it.",
	none: "None of the reviews on the remote is for a pull request you opened.",
	empty: "There are no reviews on the remote.",
	confirm: "Delete for everyone",
	open: "Delete for everyone…",
	cancel: "Cancel",
	deleting: "Deleting the review.",
	selectAll: "Select all",
	selectNone: "Select none",
	selectLabel: "Select reviews to delete",
	confirmTicked: "Delete all of these for everyone",
} as const;

/** How to sign in for a pull request lookup on either host, as Timber's own diagnostics name it. */
const SIGN_IN_FIX = "with gh auth login or GH_TOKEN for GitHub, or timber setup or BITBUCKET_EMAIL and BITBUCKET_API_TOKEN for Bitbucket";

/** Said for either host: the list does not say which one the review remote is on. */
const AUTHORSHIP_WORDS: Record<ReviewAuthorshipFailure, string> = {
	offline: "GitHub or Bitbucket could not be reached",
	"sign-in-needed": `GitHub or Bitbucket needs a sign-in, ${SIGN_IN_FIX}`,
	"not-github": "the review remote is on neither GitHub nor Bitbucket",
	failed: "the pull request lookup failed",
};

/** The reviews whose pull request the signed-in login opened, the only ones listed. */
export function authoredReviews(list: Extract<ReviewList, { ok: true }>): RemoteReview[] {
	return list.reviews.filter(review => review.viewerIsAuthor === true);
}

/** Why a list that was read shows no review, or null when it shows some. */
export function describeNoAuthoredReviews(list: Extract<ReviewList, { ok: true }>): string | null {
	if (list.authorship !== null) {
		return `Who opened each pull request could not be read (${AUTHORSHIP_WORDS[list.authorship.reason]}: ${list.authorship.diagnostic}), so no review can be deleted here.`;
	}
	if (authoredReviews(list).length > 0) return null;
	return list.reviews.length === 0 ? REVIEWS_TEXT.empty : REVIEWS_TEXT.none;
}

/** One review's line: its pull request, its state, and its rounds. */
export function describeReviewLine(review: RemoteReview): string {
	const rounds = `${review.rounds} ${review.rounds === 1 ? "round" : "rounds"}`;
	return review.pullRequest === null ? rounds : `PR #${review.pullRequest.number} ${review.pullRequest.state} · ${rounds}`;
}

/** What the confirmation says before a deletion. */
export function describeDeleteQuestion(review: RemoteReview, remote: string): string {
	return `Delete the review of ${review.branch} on ${remote}? This deletes every reviewer's decisions for everyone, and cannot be undone.`;
}

/** The listed reviews that are ticked, by the name Timber gave each branch, in the order of the list. */
export function tickedReviews(list: ReviewList | null, ticked: ReadonlySet<string>): RemoteReview[] {
	return list?.ok ? authoredReviews(list).filter(review => ticked.has(review.name)) : [];
}

/** The button that asks about every ticked review. */
export function describeDeleteTicked(count: number): string {
	if (count === 0) return "Delete reviews…";
	return `Delete ${count} ${count === 1 ? "review" : "reviews"}…`;
}

/** What the confirmation says before every ticked review is deleted. */
export function describeTickedQuestion(count: number, remote: string): string {
	return `Delete ${count === 1 ? "this review" : `these ${count} reviews`} on ${remote}? This deletes every reviewer's decisions for everyone, and cannot be undone.`;
}

/** One line of a run's problems, which always names its branch: not all of Timber's words do. */
export function describeRunProblem({ branch, result }: ReviewRunEnd): string {
	return `${displayText(branch)}: ${describeDeleteOutcome(result).text}`;
}

/** How a deletion ended, in words, and whether that is a problem to show as one. */
export function describeDeleteOutcome(result: ReviewDeleteResult): { text: string; problem: boolean } {
	if (!result.ok) return { text: result.message, problem: true };
	const said = result.diagnostic === null ? "" : ` ${result.diagnostic}`;
	switch (result.outcome) {
		case "deleted":
			return { text: `Deleted the review of ${result.branch} for everyone.${said}`, problem: result.diagnostic !== null };
		case "absent":
			return { text: `${result.remote} has no review of ${result.branch} any more, so there was nothing to delete.`, problem: false };
		case "cancelled":
			return { text: "Timber cancelled the deletion. The review was kept.", problem: false };
		case "refused":
			return { text: `Timber did not delete the review of ${result.branch}:${said || " it did not say why."}`, problem: true };
		case "failed":
			return { text: `The review of ${result.branch} was not deleted:${said || " Timber did not say why."}`, problem: true };
	}
}
