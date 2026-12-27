import type { PullRequest, PullRequestFailureReason, PullRequestList } from "./pull-requests";

/*
 * The last known pull request of each worktree (issue 1398): every read of a
 * repository is taken here, and the Orchestration runners ask here instead of
 * keeping a copy. Read order and failed lookups are decided here only. Held
 * in memory: a restart knows nothing until the next read.
 */

/** What is known of one worktree's pull request. */
export interface KnownPull {
	/** The pull request, null where the worktree has none, undefined where it is not known. A lookup that failed leaves what was known before. */
	pull: PullRequest | null | undefined;
	/** Why the newest read could not look it up, or null when it did, or listed no such worktree. */
	failed: PullRequestFailureReason | null;
}

/** What a runner asks. */
export interface KnownPullsRead {
	of(repository: string, worktree: string): KnownPull;
	/** Every worktree known to have a pull request, in the order the newest read listed them. */
	found(repository: string): [worktree: string, pull: PullRequest][];
	/** When the newest read taken of the repository began, or undefined with none. */
	readAt(repository: string): number | undefined;
}

export interface KnownPulls extends KnownPullsRead {
	/**
	 * Take a read that began at `startedAt`. Answers false, changing nothing,
	 * for one that failed as a whole, and for one older than what is known: an
	 * older read that answers late never replaces a newer one.
	 */
	take(repository: string, list: PullRequestList, startedAt: number): boolean;
	/** A worktree was made at this path: what was known of one there before is another's. */
	drop(repository: string, worktree: string): void;
	/** The repository was removed at `now`. A read of it that began before is not taken. */
	forget(repository: string, now: number): void;
}

const UNKNOWN: KnownPull = { pull: undefined, failed: null };

export function createKnownPulls(): KnownPulls {
	const repositories = new Map<string, { startedAt: number; worktrees: Map<string, KnownPull> }>();
	/** When each removed repository was removed. */
	const removed = new Map<string, number>();
	const of = (repository: string, worktree: string) => repositories.get(repository)?.worktrees.get(worktree) ?? UNKNOWN;

	return {
		of,
		found: repository => [...repositories.get(repository)?.worktrees ?? []].flatMap(([worktree, { pull }]) => pull ? [[worktree, pull]] : []),
		readAt: repository => repositories.get(repository)?.startedAt,
		take(repository, list, startedAt) {
			if (!list.ok || startedAt < (repositories.get(repository)?.startedAt ?? removed.get(repository) ?? -Infinity)) return false;
			const worktrees = new Map<string, KnownPull>(list.worktrees.map(entry => {
				if (entry.outcome === "failed") return [entry.path, { pull: of(repository, entry.path).pull, failed: entry.reason }];
				return [entry.path, { pull: entry.outcome === "found" ? entry.pullRequest : null, failed: null }];
			}));
			repositories.set(repository, { startedAt, worktrees });
			return true;
		},
		drop(repository, worktree) {
			repositories.get(repository)?.worktrees.delete(worktree);
		},
		forget(repository, now) {
			repositories.delete(repository);
			removed.set(repository, now);
		},
	};
}
