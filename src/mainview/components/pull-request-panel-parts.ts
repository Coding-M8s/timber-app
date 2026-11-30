import type { ReviewerFailuresView } from "../pull-request-create-format";
import type { PullRequestForm } from "../store/state";

/**
 * What the last `timber pr` run left to say above the pull request the tab
 * shows: the note that it was already open, and the reviewers it could not
 * request. Each only for that same pull request, else null. Pure, so it can
 * be tested without a window.
 */
export function foundPullRequestNotes(form: Pick<PullRequestForm, "reported" | "reviewerFailures"> | undefined, number: number): { existed: string | null; reviewerFailures: ReviewerFailuresView | null } {
	const existed = form?.reported?.outcome === "exists" && form.reported.number === number ? form.reported.note : null;
	const reviewerFailures = form?.reviewerFailures?.number === number ? form.reviewerFailures : null;
	return { existed, reviewerFailures };
}
