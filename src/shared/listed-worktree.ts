import type { Repository, Worktree } from "./model";

export type ListedIn = { ok: true; worktree: Worktree } | { ok: false; message: string; unread?: boolean };

/**
 * The worktree a repository read again lists at `worktreePath`, or why
 * nothing may be done there. `consequence` ends every refusal, such as
 * "No editor was started.". `folderThere` is asked of the listed worktree
 * only: the app looks at the disk, and the mock engine at what it pretends.
 * `unread` marks a refusal because something could not be read.
 */
export function listedIn(
	repository: Repository | null,
	repositoryPath: string,
	worktreePath: string,
	consequence: string,
	folderThere: (worktree: Worktree) => boolean,
): ListedIn {
	const refuse = (message: string) => ({ ok: false as const, message });
	if (repository === null) return refuse(`${repositoryPath} is not a repository in this app's list. ${consequence}`);
	if (!repository.available) return { ...refuse(`Git cannot read the repository at ${repositoryPath}. ${consequence}`), unread: true };
	if (repository.failure !== null) {
		const ending = consequence.charAt(0).toLowerCase() + consequence.slice(1).replace(/\.$/, "");
		return { ...refuse(`Timber could not list the worktrees of ${repositoryPath}, so ${ending}: ${repository.failure}`), unread: true };
	}
	const worktree = repository.worktrees.find(candidate => candidate.path === worktreePath);
	if (!worktree) return refuse(`Timber lists no worktree at ${worktreePath} in ${repositoryPath}. ${consequence} Refresh the list.`);
	if (!folderThere(worktree)) return { ...refuse(`The folder ${worktreePath} is missing. ${consequence}`), unread: true };
	return { ok: true, worktree };
}
