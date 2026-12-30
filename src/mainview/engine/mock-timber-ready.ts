import type { Repository, TimberStatus } from "../../shared/model";

/** Why the main process would not run Timber now, in its words, or null when Timber is ready. */
export function timberNotReady(status: TimberStatus): string | null {
	if (status.state === "not-found") return "Timber was not found on PATH.";
	if (status.state === "too-old") return `Timber ${status.found} at ${status.path} is older than the required ${status.required}.`;
	return null;
}

/**
 * A read about one worktree, checked in the main process's order: the
 * request's shape, the list, then Timber. The repository it may read, or the
 * main process's words for why not. `what` names the read, as "an issue".
 * Only a read that reaches Timber counts in `reads`, by worktree.
 */
export function worktreeReadRefusal(request: { repository: string; worktree: string }, what: string, listed: (path: string) => Repository | undefined, timber: () => TimberStatus, reads: Map<string, number>): { repository: Repository } | { message: string } {
	const { repository, worktree } = request;
	// A full path on either system: the browser has no path module, and the contract suites run this on Windows.
	if (typeof worktree !== "string" || !/^(\/|[A-Za-z]:[\\/])/.test(worktree)) return { message: `The request for ${what} names no full worktree path.` };
	const found = listed(repository);
	if (!found) return { message: `${repository} is not a repository in the app's list.` };
	const notReady = timberNotReady(timber());
	if (notReady !== null) return { message: notReady };
	reads.set(worktree, (reads.get(worktree) ?? 0) + 1);
	return { repository: found };
}
