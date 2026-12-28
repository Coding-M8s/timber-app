import { statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { Repository, Worktree } from "../shared/model";
import { messageOf } from "../shared/error-message";
import { type ListedIn, listedIn } from "../shared/listed-worktree";

/**
 * The repository in the app's list whose primary checkout is `path`. Null when
 * the list has no such repository. `RepositoryList.find` reads it again, so its
 * worktrees are the ones Timber lists right now; `RepositoryList.findKnown` may
 * answer with the last listing.
 */
export type FindRepository = (path: string) => Promise<Repository | null>;

/**
 * How a launch finds the repository: `known` answers with the last listing,
 * or null for none, reading nothing (see `RepositoryList.findKnown`), and
 * `fresh` reads it again.
 */
export interface LaunchFinders {
	known: FindRepository;
	fresh: FindRepository;
}

export function isFolder(path: string): boolean {
	try {
		return statSync(path).isDirectory();
	} catch {
		return false;
	}
}

/**
 * The worktree to act on, or why nothing may be done there: the path must be
 * absolute, the repository must be in the app's list, Timber must list the
 * worktree's registered path for it right now, and its folder must be there.
 * `consequence` ends every refusal, such as "No editor was started."
 *
 * With `listedOnly`, the path is only looked for in Timber's list, as Done
 * needs: Timber also removes a worktree whose folder is gone.
 *
 * With `LaunchFinders`, the last listing is enough when it lists the worktree.
 * Anything else, such as a worktree made in the app a moment ago and not heard
 * yet, is decided by `fresh`, so a refusal is the same as with `fresh` alone,
 * and so is every message. A worktree removed since the listing is refused all
 * the same: the watcher's report of its removal forgets that listing, and until
 * it comes, its folder is missing. With `listedOnly`, though, the folder is
 * not looked at, so until that report comes such a worktree is still found.
 * Only a Done preview asks that way: it changes nothing, and Timber refuses the
 * path.
 */
export async function findListedWorktree(
	findRepository: FindRepository | LaunchFinders,
	repositoryPath: string,
	worktreePath: string,
	consequence: string,
	{ listedOnly = false }: { listedOnly?: boolean } = {},
): Promise<ListedIn> {
	const refuse = (message: string) => ({ ok: false as const, message });
	if (!listedOnly && !isAbsolute(worktreePath)) return refuse(`${worktreePath} is not a full path, so it cannot be a worktree Timber lists. ${consequence}`);
	let fresh: FindRepository;
	if (typeof findRepository === "function") fresh = findRepository;
	else {
		fresh = findRepository.fresh;
		const worktree = await knownWorktree(findRepository.known, repositoryPath, worktreePath, listedOnly);
		if (worktree) return { ok: true, worktree };
	}
	let repository: Repository | null;
	try {
		repository = await fresh(repositoryPath);
	} catch (error) {
		return { ...refuse(`Could not read the repository at ${repositoryPath}: ${messageOf(error)}. ${consequence}`), unread: true };
	}
	return listedIn(repository, repositoryPath, worktreePath, consequence, () => listedOnly || isFolder(worktreePath));
}

/** The worktree the last listing has at `worktreePath`, when it is enough: listed, and its folder there unless `listedOnly`. */
async function knownWorktree(known: FindRepository, repositoryPath: string, worktreePath: string, listedOnly: boolean): Promise<Worktree | undefined> {
	const repository = await known(repositoryPath).catch(() => null);
	const worktree = repository?.available && repository.failure === null ? repository.worktrees.find(candidate => candidate.path === worktreePath) : undefined;
	return worktree && (listedOnly || isFolder(worktreePath)) ? worktree : undefined;
}
