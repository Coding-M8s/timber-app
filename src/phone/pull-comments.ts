import type { Worktree } from "../shared/model";
import type { PullRequestComments } from "../shared/pull-request-comments";
import { type PullRequestList, knownWithoutPullRequest, pullRequestOf } from "../shared/pull-requests";
import { type CommentThread, type CommentsState, commentThreads, describeAllCommentsState, generalFirst } from "../mainview/review-comments-format";
import type { Read } from "./use-read";

/**
 * What the Pull request tab of the Worktree screen (issue 819) shows of a pull
 * request's comments, and which sections are folded. Pure, and kept out of the
 * components so it is tested without a browser.
 */

/** The sections of the tab that fold: the pull request's own, then the worktree's issue. */
export type PullSection = "checks" | "review" | "comments" | "description" | "issue" | "issue-comments";

/** The folded sections after a press on `section`: a folded one opens, an open one folds. */
export function toggledFold(folded: ReadonlySet<PullSection>, section: PullSection): ReadonlySet<PullSection> {
	const next = new Set(folded);
	if (!next.delete(section)) next.add(section);
	return next;
}

/** A section's heading with its count, "Checks · 4", or alone where there is none to say. */
export const headingWithCount = (heading: string, count: number | null): string => count === null ? heading : `${heading} · ${count}`;

/**
 * What asking about a worktree's comments does: nothing, when it has no pull request found (the tab says why, and
 * Timber has nothing to add); answer that there is none, when the list says it is merged or closed or the branch is
 * detached; or ask Timber.
 */
export function plannedPullRead(list: PullRequestList | undefined, worktree: Pick<Worktree, "path" | "branch">): "skip" | "none" | "ask" {
	if (pullRequestOf(list, worktree.path)?.outcome !== "found") return "skip";
	if (worktree.branch === null || knownWithoutPullRequest(list, worktree)) return "none";
	return "ask";
}

/** The answer for a pull request that is not open: there are no comments to ask for. */
export const noCommentsAnswer = (branch: string | null): PullRequestComments => ({ ok: true, outcome: "none", branch });

/** What the comments section shows. */
export interface PullComments {
	/** The line that says how the read went, with Timber's words as detail; null while nothing is known. */
	state: CommentsState | null;
	/** The threads of the last good answer, those on no file first. They stay listed under a failure's line. */
	threads: CommentThread[];
	/** How many comments the heading counts; null before the first answer and under a failure. */
	count: number | null;
}

/** The answer if it is about this branch's pull request, else null: another pull request's comments never show. */
function aboutThis(answer: PullRequestComments | null, branch: string | null, number: number): PullRequestComments | null {
	if (answer === null || !answer.ok) return answer;
	if (answer.branch !== branch) return null;
	return answer.outcome === "found" && answer.pullRequest.number !== number ? null : answer;
}

/**
 * The comments section for pull request `number` of `branch`, from a read: the latest answer is kept while a newer
 * read runs, and a read that was refused (its promise rejected) is a failure under which the last good threads stay.
 */
export function describePullComments(read: Pick<Read<PullRequestComments>, "result" | "problem" | "reading">, branch: string | null, number: number): PullComments {
	const kept = aboutThis(read.result, branch, number);
	const answer: PullRequestComments | null = read.problem === null ? kept : { ok: false, message: read.problem };
	const state = describeAllCommentsState({ branch, reading: read.reading, answer });
	const found = kept?.ok && kept.outcome === "found" ? kept : null;
	const count = read.problem !== null || found === null ? null : found.comments.filter(comment => !comment.deleted).length;
	return { state, threads: found === null ? [] : generalFirst(commentThreads(found.comments)), count };
}
