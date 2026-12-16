import { type WorktreeTree, readingListing, shownFolders } from "../mainview/file-tree";
import type { WorktreeFolderResult } from "../shared/worktree-folders";

/**
 * The Files tab's tree as it changes with each read (issue 822), on the
 * desktop's own tree model (src/mainview/file-tree.ts): its folders, which
 * are open, and the rows. Pure. A read that fails keeps the entries already
 * listed and says why.
 */

export const emptyTree = (repository: string, worktree: string): WorktreeTree => ({ repository, worktree, expanded: [], listings: {} });

/** The tree with `folder` marked as being read, its entries, if it had any, still shown. */
export function startReading(tree: WorktreeTree, folder: string): WorktreeTree {
	return { ...tree, listings: { ...tree.listings, [folder]: readingListing(tree.listings[folder]) } };
}

/** The message a read that listed nothing says, or null when it listed. */
function failureOf(answer: WorktreeFolderResult): string | null {
	return answer.outcome === "listed" ? null : answer.message;
}

/**
 * The tree with the answer to a read of `folder`. An answer for a folder
 * that is not shown any more, because it was closed or a folder above it
 * was, changes nothing, so a late answer never brings a folder back.
 */
export function withAnswer(tree: WorktreeTree, folder: string, answer: WorktreeFolderResult): WorktreeTree {
	if (!shownFolders(tree).includes(folder)) return tree;
	const before = tree.listings[folder];
	const failure = failureOf(answer);
	if (answer.outcome === "listed") return { ...tree, listings: { ...tree.listings, [folder]: { entries: answer.entries, more: answer.more, reading: false, failure: null } } };
	return { ...tree, listings: { ...tree.listings, [folder]: { entries: before?.entries ?? null, more: before?.more ?? 0, reading: false, failure } } };
}

/** Whether every folder that shows has answered at least once, with its entries or why not. */
export const foldersRead = (tree: WorktreeTree): boolean => shownFolders(tree).every(folder => {
	const listing = tree.listings[folder];
	return listing !== undefined && (listing.entries !== null || listing.failure !== null);
});
