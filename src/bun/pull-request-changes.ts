import type { SyncActionRequest, SyncActionResult } from "../shared/sync-actions";
import type { CreatePullRequestResult } from "../shared/timber-pr";
import type { EventHub } from "./event-hub";

/**
 * When a pull request was created or a Push worked, a repository's pull
 * requests changed (issue 867), whichever side did it. The phones always
 * hear it. The window hears it only for what a phone did, since it reads them
 * itself after its own.
 */
export interface PullRequestChanges {
	/** After a pull request was asked for: told when `timber pr` created one, or found the open one it publishes to. */
	created(request: { repository: string }, result: CreatePullRequestResult, byPhone: boolean): void;
	/** After a sync action: told when a Push worked. A Pull changes no pull request. */
	synced(request: SyncActionRequest, result: SyncActionResult, byPhone: boolean): void;
}

export function createPullRequestChanges(events: Pick<EventHub, "tell" | "tellPhone">): PullRequestChanges {
	const told = (repository: string, byPhone: boolean) => {
		if (byPhone) events.tell("pullRequestsChanged", { repository });
		else events.tellPhone("pullRequestsChanged", { repository });
	};
	return {
		created(request, result, byPhone) {
			if (result.outcome === "created" || result.outcome === "exists") told(request.repository, byPhone);
		},
		synced(request, result, byPhone) {
			if (request.action === "push" && result.outcome === "done") told(request.repository, byPhone);
		},
	};
}

/** `run`, and then `after` with what it answered. What `after` throws never changes the answer. */
export function afterAnswer<Request, Result>(run: (request: Request) => Promise<Result>, after: (request: Request, result: Result) => void): (request: Request) => Promise<Result> {
	return async request => {
		const result = await run(request);
		try {
			after(request, result);
		} catch (error) {
			console.warn(`Could not pass a change of pull requests on: ${error instanceof Error ? error.message : String(error)}`);
		}
		return result;
	};
}
