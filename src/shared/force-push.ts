import { MOST_OWN_COMMITS, type OwnCommit, type OwnCommits } from "./align";
import type { ForcePushTarget } from "./sync-actions";

/**
 * What the Force push dialog reads once, as it opens: the branch, the
 * upstream's commit then, which is all the push may replace, and the commits
 * that would go (see `ForcePushTarget` in ./sync-actions.ts).
 */
export interface ForcePushReadRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
}

export type ForcePushRead =
	| {
		outcome: "read";
		branch: string;
		/** The branch's commit. */
		commit: string;
		remote: string;
		upstreamRef: string;
		/** The upstream's commit, as of the last fetch. */
		lease: string;
		/** The upstream's commits that the branch does not have now. */
		replaced: OwnCommits;
		/** Those of them that were never in the branch, as far as Git's reflog of it goes back. */
		unseen: OwnCommits;
	}
	| { outcome: "failed"; message: string };

type Read = Extract<ForcePushRead, { outcome: "read" }>;

/** What Force push's command names for a branch as read. */
export function forcePushTargetOf(read: Read): ForcePushTarget {
	const { remote, upstreamRef, branch, commit, lease } = read;
	return { remote, upstreamRef, branch, commit, lease };
}

/** A commit the push replaces, and whether it was never in the branch. */
export interface ReplacedCommit extends OwnCommit {
	unseen: boolean;
}

/** The commits to name, at most `MOST_OWN_COMMITS`: those never in the branch first, so the limit does not hide them. */
export function listReplaced({ replaced, unseen }: Pick<Read, "replaced" | "unseen">): ReplacedCommit[] {
	const never = new Set(unseen.listed.map(each => each.commit));
	return [
		...unseen.listed.map(each => ({ ...each, unseen: true })),
		...replaced.listed.filter(each => !never.has(each.commit)).map(each => ({ ...each, unseen: false })),
	].slice(0, MOST_OWN_COMMITS);
}
