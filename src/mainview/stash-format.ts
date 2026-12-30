/** The words of the Stash dialog. */

/** How the files leave: said above the commands, one of which holds a hash there is none of yet. */
export const STASH_EFFECT = "The files are first saved as a stash commit, whose hash takes the place of <new stash>, and then put back. Stashes are shared by all worktrees of the repository.";

const some = (paths: readonly string[]) => (paths.length === 1 ? paths[0]! : `${paths.length} files`);

export const describeBothSides = (paths: readonly string[]) => (paths.length === 0 ? null : `${some(paths)}: the staged and the unstaged changes both go.`);

export function describeUnsavedStash(paths: readonly string[]): string | null {
	if (paths.length === 0) return null;
	return `Unsaved edits of ${paths.join(", ")} are not saved to disk, so they are not stashed. They stay in the editor.`;
}
