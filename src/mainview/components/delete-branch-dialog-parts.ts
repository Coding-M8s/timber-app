import type { BranchDeletePreview, BranchDeleteResult } from "../../shared/timber-branch-delete";
import type { SubmissionOutcome } from "../store/submission";

/** The words of the Delete branch dialog (issue 1614). Pure, so it is tested without a window. */

export const DELETE_BRANCH_LEAD = "Deletes the local branch. The remote branch stays, and so does a review on the remote.";

export const short = (commit: string) => commit.slice(0, 12);

/** Said above the commits that would be lost. */
export const describeLost = (count: number) => `${count} ${count === 1 ? "commit" : "commits"} would be lost`;

/** Why no commit is lost, from where Timber found them kept. */
export function describeKept({ preservation, keptIn }: Pick<BranchDeletePreview, "preservation" | "keptIn">): string {
	const where = keptIn ?? "other local branches and tags";
	if (preservation === "integrated") return `No commits would be lost: its work is in ${keptIn ?? "the base branch"}.`;
	if (preservation === "published") return `No commits would be lost: its commits are on ${where}.`;
	return `No commits would be lost: its commits are also in ${where}.`;
}

/** Said of commits Timber counted and did not list, or null. */
export const describeUnlisted = ({ lost, lostCount }: Pick<BranchDeletePreview, "lost" | "lostCount">): string | null =>
	lostCount > lost.length ? `And ${lostCount - lost.length} more, not listed.` : null;

/**
 * How the dialog takes the delete's end. Either way the preview is used up, so
 * a failure stays on screen and Delete is not offered again.
 */
export function deleteBranchOutcome(branch: string, result: BranchDeleteResult): SubmissionOutcome {
	return result.outcome === "deleted" ? { ok: true, toast: `Deleted branch ${branch}` } : { ok: false, failure: result.failure };
}

/** Above why a delete did not go as asked. */
export function deleteBranchFailureTitle(branch: string, result: BranchDeleteResult | null): string {
	if (result?.outcome !== "failed") return `Timber did not finish deleting ${branch}`;
	if (!result.ran) return `${branch} was not deleted`;
	return result.gone ? `${branch} was deleted, and Timber then failed` : `Timber did not finish deleting ${branch}`;
}

