import type { RepositoryFetch } from "../shared/git-fetch";
import type { Repository } from "../shared/model";
import type { PullRequestList } from "../shared/pull-requests";
import { type FetchMarker, describeFetchAction, describeFetchMarker, fetchUnavailable } from "./fetch-format";
import { type PullRequestProblem, describeRepositoryPullRequestProblem } from "./pull-request-format";

/**
 * What a repository's header says about fetching and pull requests, from what
 * the sidebar and the phone's Workspace list both know: its fetch status and its
 * pull requests. Pure, so both headers call one function (issue 464).
 */
export interface RepositoryHeadWords {
	/** A fetch runs, or one was just asked for. */
	fetching: boolean;
	/** The quiet word of a failed fetch, or null. Nothing for a repository that is unavailable. */
	fetchMarker: FetchMarker | null;
	/** The quiet word of pull requests that could not be read, or null. Nothing for a repository that is unavailable. */
	pullProblem: PullRequestProblem | null;
	/** Why there is nothing to fetch, or null. */
	nothingToFetch: string | null;
	/** What the Fetch control says it does. */
	fetchLabel: string;
	/** What the New worktree control says it does. */
	newWorktreeLabel: string;
}

export interface RepositoryHeadInput {
	repository: Pick<Repository, "path" | "name" | "available" | "nothingToFetch">;
	fetch: RepositoryFetch | undefined;
	pullRequests: PullRequestList | undefined;
	now: number;
	/** Fetch was pressed and its answer has not come. */
	fetchAsked: boolean;
}

export function describeRepositoryHead({ repository, fetch, pullRequests, now, fetchAsked }: RepositoryHeadInput): RepositoryHeadWords {
	const fetching = fetch?.fetching === true || fetchAsked;
	const problems = repository.available
		? { fetchMarker: describeFetchMarker(fetch, now), pullProblem: describeRepositoryPullRequestProblem(pullRequests) }
		: { fetchMarker: null, pullProblem: null };
	// A fetch that runs still shows as one; otherwise a repository whose branches track no remote says why there is nothing to fetch.
	const newWorktreeLabel = `New worktree in ${repository.name}`;
	if (fetching) {
		return { fetching, ...problems, nothingToFetch: null, newWorktreeLabel, fetchLabel: describeFetchAction(repository.name, { repository: repository.path, fetching: true, lastFetched: null, failure: null }, now) };
	}
	const nothingToFetch = fetchUnavailable(repository);
	return { fetching, ...problems, nothingToFetch, newWorktreeLabel, fetchLabel: nothingToFetch ?? describeFetchAction(repository.name, fetch, now) };
}
