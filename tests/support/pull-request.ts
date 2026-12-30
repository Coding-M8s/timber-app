import type { PullRequest, PullRequestState } from "../../src/shared/pull-requests";

/** A pull request with nothing on it but its number and state, for tests of Finish merged branches (issue 1552). */
export function barePullRequest(number: number, state: PullRequestState): PullRequest {
	return {
		number, state, url: `https://github.com/example/app/pull/${number}`, title: "Landing", baseBranch: "main",
		checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] },
		review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: true,
	};
}
