import type { ForcePushRead, ForcePushReadRequest } from "../shared/force-push";
import type { Worktree } from "../shared/model";
import { syncTargetOf } from "../shared/sync-actions";
import { createBranchReader, readerIn } from "./align";
import type { RunGit } from "./fetch-git";
import type { FindRepository } from "./listed-worktree";
import { readReplacedCommits } from "./upstream-history";

/** What the Force push dialog shows before anything runs, for a worktree Timber lists. Read-only, and it fetches nothing. */
export function createForcePushReader(sources: { findRepository: FindRepository; runGit: RunGit }): (request: ForcePushReadRequest) => Promise<ForcePushRead> {
	return createBranchReader(sources, readBranch);
}

/** The branch and its upstream are each resolved once: everything after is asked of those two commits, so what is shown agrees with the lease. */
async function readBranch(runGit: RunGit, { branch, sync, path }: Worktree): Promise<ForcePushRead> {
	const target = syncTargetOf(sync);
	if (branch === null || target === null) return { outcome: "failed", message: `The branch of ${path} has no upstream on a remote.` };
	const read = readerIn(runGit, path);
	const commitOf = async (ref: string) => (await read(["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]))?.trim() || null;
	const [commit, lease] = await Promise.all([commitOf("HEAD"), commitOf(target.upstreamRef)]);
	const commits = commit === null || lease === null ? null : await readReplacedCommits(read, lease, commit, branch);
	if (commit === null || lease === null || commits === null) return { outcome: "failed", message: `Git could not say which commits of ${target.upstreamRef} ${branch} would replace.` };
	return { outcome: "read", branch, commit, ...target, lease, ...commits };
}
