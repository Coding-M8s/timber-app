import { isCommitHash, shortCommit } from "./file-changes";

/**
 * How a base is named for people. Pure. The full ref is only for Timber and
 * Git: wherever a base is shown, a local branch is `main` and a remote one
 * `origin/main`, by the same rule Timber's own output follows
 * (`baseRefDisplay` in Coding-M8s/timber).
 */

const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";

/** A name that could be a commit's abbreviated hash. */
const HASH_LIKE = /^[0-9a-f]{7,64}$/;

/** Whether `name` starts with a remote's name and a slash, as a remote-tracking branch does. */
const underRemote = (name: string, remotes: readonly string[]) => remotes.some(remote => name.startsWith(`${remote}/`));

/**
 * Whether a local branch's name, shown without `refs/heads/`, could be read
 * as something else: a remote branch, a ref, or a commit. With the remotes
 * unknown, any name with a slash could be a remote branch.
 */
function misreadable(name: string, remotes: readonly string[] | undefined): boolean {
	if (name.startsWith("refs/") || HASH_LIKE.test(name)) return true;
	return remotes === undefined ? name.includes("/") : underRemote(name, remotes);
}

/**
 * A base ref as people read it: `refs/heads/main` is `main`,
 * `refs/remotes/origin/main` is `origin/main`, and a commit's full hash is
 * `a1b2c3d`. A local branch whose short name could be misread keeps its full
 * ref (see `misreadable`), and so does a remote one whose remote is not among
 * `remotes`. `remotes` is the repository's remote names (`Repository.remotes`),
 * or undefined when they are not known. Anything else is returned as it is.
 */
export function baseName(ref: string, remotes?: readonly string[]): string {
	if (isCommitHash(ref)) return shortCommit(ref);
	if (ref.startsWith(REMOTES) && ref.length > REMOTES.length) {
		const name = ref.slice(REMOTES.length);
		return remotes === undefined || underRemote(name, remotes) ? name : ref;
	}
	if (ref.startsWith(HEADS) && ref.length > HEADS.length) {
		const name = ref.slice(HEADS.length);
		return misreadable(name, remotes) ? ref : name;
	}
	return ref;
}
