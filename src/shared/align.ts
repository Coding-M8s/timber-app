import { backupBranchName } from "./backup-branch";
import type { AlignTarget } from "./sync-actions";

/**
 * What the Align dialog reads before it shows its commands: the branch as it
 * is now, and the commits that were never on its upstream, which Align keeps
 * on a backup branch first (see `AlignTarget` in ./sync-actions.ts).
 */
export interface AlignReadRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
}

/** A commit that was never on the upstream. */
export interface OwnCommit {
	commit: string;
	subject: string;
}

/** At most this many of the commits are named. `count` counts them all. */
export const MOST_OWN_COMMITS = 50;

/** The commits of a branch that were never on its upstream, newest first, as far as Git's reflog of the upstream goes back. */
export interface OwnCommits {
	count: number;
	listed: OwnCommit[];
}

export type AlignRead =
	| {
		outcome: "read";
		branch: string;
		/** The branch's commit. */
		commit: string;
		remote: string;
		upstreamRef: string;
		own: OwnCommits;
		/** Whether the worktree has changes to files Git tracks that are not committed: Align does not run then. */
		changed: boolean;
	}
	| { outcome: "failed"; message: string };

/** Why Align does not run in a worktree with uncommitted changes. */
export const ALIGN_BLOCKED = "Align does not run while the worktree has uncommitted changes. Commit or stash them first.";

/** What Align's commands name for a branch as read: a backup named for `at` when it has commits of its own. */
export function alignTargetOf(read: Extract<AlignRead, { outcome: "read" }>, at: Date): AlignTarget {
	const { remote, upstreamRef, branch, commit, own } = read;
	return { remote, upstreamRef, branch, commit, backup: own.count === 0 ? null : backupBranchName(branch, at) };
}
