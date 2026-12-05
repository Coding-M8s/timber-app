import type { RepositoryRemote } from "../shared/engine";
import { parseRemoteList, remoteListArguments } from "../shared/remotes";
import { readGit } from "./read-git";

/** Listing remotes is local and quick, so anything this slow is stuck. */
const REMOTES_TIMEOUT_MS = 10_000;
/** A repository's remotes fit in far less. */
const REMOTES_LIMIT_BYTES = 64 * 1024;

/**
 * The remotes of a repository in the list, with credentials taken out (see
 * `parseRemoteList`). One read-only `git remote -v`, as an argument array,
 * only for a listed repository; anything else, and Git that fails, is none.
 * The URLs are never logged.
 */
export async function listRemotes(folder: string, isListed: (path: string) => Promise<boolean>, git?: string): Promise<RepositoryRemote[]> {
	if (!(await isListed(folder))) return [];
	const answer = await readGit(remoteListArguments(folder), { ...(git === undefined ? {} : { git }), timeoutMs: REMOTES_TIMEOUT_MS, limitBytes: REMOTES_LIMIT_BYTES });
	return answer.started && answer.exitCode === 0 && !answer.timedOut && !answer.truncated ? parseRemoteList(answer.stdout) : [];
}
