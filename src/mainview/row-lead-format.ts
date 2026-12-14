import type { Worktree } from "../shared/model";
import type { PullRequest, PullRequestEntry, PullRequestHost } from "../shared/pull-requests";
import { type RowMarker, describeWorktreeKind } from "./format";
import { describeOpenIssue, issueKeyLabel } from "./issue-format";
import { describeOpenPullRequest } from "./pull-request-format";

/**
 * What leads a worktree row's second line, after its progress mark (issue
 * 477). Pure. A linked worktree shows its pull request, else its issue, as a
 * link to open in the browser; otherwise the kind of checkout, as before.
 */
export type RowLead =
	| { kind: "plain"; text: string }
	| { kind: "pull-request" | "issue"; text: string; url: string; open: string };

/** A pull request as a lead, "PR #447": the rows' and the line under the phone's Worktree header. */
export function pullRequestLead(pull: PullRequest, host: PullRequestHost | undefined): RowLead {
	return { kind: "pull-request", text: `PR #${pull.number}`, url: pull.url, open: describeOpenPullRequest(pull, host) };
}

/**
 * The lead for a row. The primary checkout always reads "Primary checkout",
 * its pull request staying among the flags. A pull request counts only when
 * Timber found one; an issue only when its saved link can be used, whatever
 * the tracker last answered about it.
 */
export function describeRowLead(worktree: Worktree, pullRequest: PullRequestEntry | null, host?: PullRequestHost): RowLead {
	const plain: RowLead = { kind: "plain", text: describeWorktreeKind(worktree) };
	if (worktree.primary) return plain;
	if (pullRequest?.outcome === "found") return pullRequestLead(pullRequest.pullRequest, host);
	const link = worktree.issue;
	if (link?.kind === "linked") {
		return { kind: "issue", text: `Issue ${issueKeyLabel(link.tracker, link.key)}`, url: link.url, open: describeOpenIssue(link.tracker, link.key) };
	}
	return plain;
}

/**
 * The row's markers once the lead is known. When the pull request leads the
 * line its number is not drawn again: its marker keeps only `stateWord`, the
 * word for its state, or goes when there is none, as for an open one under
 * its own progress mark. A kept marker keeps its sentence as its tooltip.
 * The row's description reads the markers before this, so every sentence
 * stays in it.
 */
export function markersBesideLead(markers: readonly RowMarker[], lead: RowLead, stateWord: string | null): RowMarker[] {
	if (lead.kind !== "pull-request") return [...markers];
	return markers.flatMap(marker => {
		if (marker.kind !== "pull-request") return [marker];
		return stateWord === null ? [] : [{ ...marker, text: stateWord }];
	});
}
