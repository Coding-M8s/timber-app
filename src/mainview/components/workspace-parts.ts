import { type PullRequestList, pullRequestOf } from "../../shared/pull-requests";
import { describeOpenPullRequest, describePullRequestMarkers, describeWorktreePullRequestProblem } from "../pull-request-format";
import type { WorkspaceTab } from "../store/state";

/**
 * What the workspace header shows of a worktree's pull request, worked out
 * from the repository's list alone. Pure, so it can be tested without a window.
 */
export function describeWorkspacePull(pullRequests: PullRequestList | undefined, worktreePath: string) {
	const pullRequest = pullRequestOf(pullRequests, worktreePath);
	const host = pullRequests?.ok ? pullRequests.host : undefined;
	const found = pullRequest?.outcome === "found" ? pullRequest.pullRequest : null;
	return {
		markers: describePullRequestMarkers(pullRequest, host),
		/** The link that opens the pull request, or null when there is none. */
		url: found === null ? null : found.url,
		openTitle: found === null ? null : describeOpenPullRequest(found, host),
		problem: describeWorktreePullRequestProblem(pullRequests, pullRequest),
	};
}

export type WorkspacePull = ReturnType<typeof describeWorkspacePull>;

/** The diff and File tabs each have a Close beside them; the others do not. */
export function isClosableTab(tab: WorkspaceTab): boolean {
	return tab === "diff" || tab === "file";
}

/** The class of a pull request marker that is not the link: the failing ones stand out. */
export function pullMarkerClass(kind: string): string {
	return kind === "checks-failing" || kind === "review-changes" ? "pull-marker failing" : "pull-marker";
}
