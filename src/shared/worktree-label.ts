import type { Worktree } from "./model";

/** The name shown for a worktree: its branch, the branch being rebased in it, or else a short commit. */
export function worktreeLabel(worktree: Pick<Worktree, "branch" | "rebasing" | "head">): string {
	const branch = worktree.branch || worktree.rebasing;
	if (branch) return branch;
	return worktree.head ? `detached at ${worktree.head.slice(0, 7)}` : "detached";
}
