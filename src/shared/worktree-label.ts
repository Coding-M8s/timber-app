import type { Worktree } from "./model";

/** The name shown for a worktree: its branch, or a short commit when detached. */
export function worktreeLabel(worktree: Worktree): string {
	if (worktree.branch) return worktree.branch;
	return worktree.head ? `detached at ${worktree.head.slice(0, 7)}` : "detached";
}
