import type { AttendedWorktree } from "../shared/attention";
import type { FileChange } from "../shared/file-changes";
import type { WorktreeChanges } from "../shared/model";
import type { ReadLook } from "./worktree-stamp";

/**
 * The first check of a newly selected worktree: its stamp, the baseline for
 * later checks, and whether the listing the window shows of it is out of date
 * (`stale`), so its repository is announced at once (issue 1369). Null when
 * the stamp could not be read.
 */
export type FirstLook = (worktree: AttendedWorktree) => Promise<{ stamp: string; stale: boolean } | null>;

/**
 * Whether a listing's changes of a worktree differ from the files its status
 * lists now: another set of modified paths, or of untracked ones. Timber lists
 * a renamed or copied file by its new path, as `git status` does, and a file
 * changed in the index and on disk once. A listing that could not read the
 * files, or none, never differs: there is nothing shown to correct.
 */
export function listingDiffers(listed: WorktreeChanges | null, files: readonly FileChange[]): boolean {
	if (listed === null || listed.kind !== "known") return false;
	const untracked = new Set<string>();
	const modified = new Set<string>();
	for (const file of files) (file.kind === "untracked" ? untracked : modified).add(file.path);
	return !sameSet(modified, listed.modified) || !sameSet(untracked, listed.untracked);
}

function sameSet(set: ReadonlySet<string>, list: readonly string[]): boolean {
	const other = new Set(list);
	return other.size === set.size && [...other].every(path => set.has(path));
}

export interface FirstLookOptions {
	readLook: ReadLook;
	/** The changes the window shows of a worktree, or null when it shows none (see ./shown-listings.ts). */
	shownChanges: (place: { repository: string; worktree: string }) => Promise<WorktreeChanges | null>;
}

/**
 * Reads a worktree's look, and compares its files with what the window shows
 * of it. A worktree whose files differ from its listing in a way no new
 * listing mends, as when Timber and Git name a file differently, is called
 * stale only once for the same stamp, so selecting it again starts no listing
 * until its files change.
 */
export function createFirstLook({ readLook, shownChanges }: FirstLookOptions): FirstLook {
	/** The stamp each worktree was last called stale with, by its key. */
	const staleAt = new Map<string, string>();
	return async worktree => {
		const [look, listed] = await Promise.all([readLook(worktree), shownChanges(worktree)]);
		if (look === null) return null;
		const key = `${worktree.repository}\0${worktree.worktree}`;
		const differs = listingDiffers(listed, look.files);
		const stale = differs && staleAt.get(key) !== look.stamp;
		if (stale) staleAt.set(key, look.stamp);
		else if (!differs) staleAt.delete(key);
		return { stamp: look.stamp, stale };
	};
}
