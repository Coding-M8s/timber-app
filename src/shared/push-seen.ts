/**
 * Whether a read of a repository shows that one of its branches was pushed
 * since the read before, from the app or from anywhere else, such as an
 * agent's terminal. The window then fetches the repository, so the pull
 * request a push often comes with shows on the row without waiting for the
 * next background fetch (issue 495). Pure.
 *
 * `SyncState` holds counts, not the upstream's commit, so a push is told
 * from how a branch stands: a worktree whose branch, under the same name,
 * - went from no upstream (or a gone one) to tracking one: it was published;
 * - kept its commit and went from ahead to level with its upstream: the
 *   upstream moved to it; or
 * - moved to another commit and stayed level, from a state that was not
 *   behind: a commit and its push, seen in one read. A pull of a branch a
 *   read showed behind does not count. A pull or a reset to the upstream
 *   that no read saw behind looks the same as a push and counts: one spare
 *   fetch, spaced as every triggered one is.
 *
 * A sync that was unknown (null) before is a failed read recovering, never a
 * push.
 */
import type { Repository, SyncState, Worktree } from "./model";

type Tracking = Extract<SyncState, { kind: "tracking" }>;

const level = (sync: SyncState | null): sync is Tracking => sync?.kind === "tracking" && sync.ahead === 0 && sync.behind === 0;

/** Whether this one worktree's branch was pushed between the two reads. */
export function worktreePushed(before: Worktree, after: Worktree): boolean {
	if (before.branch === null || before.branch !== after.branch || before.sync === null || !level(after.sync)) return false;
	const was = before.sync;
	if (was.kind === "unpublished" || was.kind === "gone") return true;
	if (before.head === after.head) return was.ahead > 0;
	return was.behind === 0;
}

/** Whether any worktree of the repository, matched by identity, was pushed between the two reads. */
export function pushSeen(before: Repository, after: Repository): boolean {
	return after.worktrees.some(worktree => {
		const earlier = before.worktrees.find(candidate => candidate.id === worktree.id);
		return earlier !== undefined && worktreePushed(earlier, worktree);
	});
}
