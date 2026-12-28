import type { OwnCommits } from "../shared/align";
import { MOST_OWN_COMMITS } from "../shared/align";
import { isCommitHash } from "../shared/file-changes";

/**
 * What Git's reflogs say about a branch and its upstream: who rewrote the
 * branch, and which of its commits were never on the upstream. Read-only. A
 * reflog that is missing, expired, or cut short only ever makes the answer
 * more careful: nobody is named, and more commits count as the branch's own.
 */

/** Runs a read-only Git query in the repository, and gives what it printed, or null when it failed. */
export type ReadHistory = (args: readonly string[]) => Promise<string | null>;

/** At most this many entries of a reflog are read, newest first, so their commits fit on one command line on every system. */
const MOST_ENTRIES = 500;

const commitsIn = (output: string | null): string[] => (output ?? "").split("\n").filter(isCommitHash);

/**
 * The commits a ref was at, newest first, as its reflog has them. The first
 * entry's old commit is read on its own, since no entry of the log shows it:
 * after a clone, which writes no reflog for remote branches, it is the only
 * record of the commit the first fetch replaced.
 */
async function wereAt(read: ReadHistory, ref: string): Promise<string[]> {
	const entries = commitsIn(await read(["log", "--walk-reflogs", "--no-show-signature", "--format=%H", `--max-count=${MOST_ENTRIES}`, ref, "--"]));
	if (entries.length === 0 || entries.length === MOST_ENTRIES) return entries;
	const first = commitsIn(await read(["rev-parse", "--verify", "--quiet", `${ref}@{${entries.length}}`]));
	return [...entries, ...first];
}

/** A branch that is not level with its upstream, as the list read it. */
export interface ApartBranch {
	branch: string;
	/** The branch's commit. */
	head: string;
	upstreamRef: string;
	behind: number;
}

/**
 * Who rewrote a branch that has commits its upstream does not:
 * - "them": the upstream was at the branch's commit once, and is not now.
 * - "you": the branch was at the upstream's commit once, and then moved to a
 *   commit it had not been at before, as a rebase or an amend does. One put
 *   back where it was, as Undo does, was not rewritten.
 * Both or neither is null. A branch that is only ahead was never rewritten by
 * "you", since nothing of the upstream is gone from it.
 */
export async function readRewrittenBy(read: ReadHistory, { branch, head, upstreamRef, behind }: ApartBranch): Promise<"them" | "you" | null> {
	const theirs = (await wereAt(read, upstreamRef)).includes(head);
	if (behind === 0) return theirs ? "them" : null;
	const upstream = commitsIn(await read(["rev-parse", "--verify", "--quiet", upstreamRef]))[0];
	if (upstream === undefined) return null;
	const mine = await wereAt(read, `refs/heads/${branch}`);
	const at = mine.indexOf(upstream);
	const yours = at !== -1 && !mine.slice(at + 1).includes(head);
	if (theirs === yours) return null;
	return theirs ? "them" : "you";
}

/**
 * The commits of a branch that were never on its upstream: reachable from
 * `commit`, and from nothing the upstream is at now or was at before. Null
 * when Git could not say.
 */
export async function readOwnCommits(read: ReadHistory, commit: string, upstreamRef: string): Promise<OwnCommits | null> {
	return readCommits(read, [commit, "--not", upstreamRef, ...new Set(await wereAt(read, upstreamRef))]);
}

/**
 * The commits of `lease`, a branch's upstream, that its branch, at `head`,
 * does not have now (`replaced`), and those of them it never had (`unseen`):
 * reachable from nothing its reflog was at either. Null when Git could not say.
 */
export async function readReplacedCommits(read: ReadHistory, lease: string, head: string, branch: string): Promise<{ replaced: OwnCommits; unseen: OwnCommits } | null> {
	const [replaced, unseen] = await Promise.all([
		readCommits(read, [lease, "--not", head]),
		wereAt(read, `refs/heads/${branch}`).then(were => readCommits(read, [lease, "--not", head, ...new Set(were)])),
	]);
	return replaced === null || unseen === null ? null : { replaced, unseen };
}

/** The commits of a range of revisions, counted, with the newest named. */
async function readCommits(read: ReadHistory, revisions: readonly string[]): Promise<OwnCommits | null> {
	const range = [...revisions, "--"];
	// A commit the reflog names may be gone from the repository: it is skipped then.
	const [count, listed] = await Promise.all([
		read(["rev-list", "--ignore-missing", "--count", ...range]),
		read(["log", "--ignore-missing", "--no-show-signature", `--max-count=${MOST_OWN_COMMITS}`, "--format=%H%x00%s", ...range]),
	]);
	if (count === null || listed === null || !/^\d+\s*$/.test(count)) return null;
	const commits = listed.split("\n").flatMap(line => {
		const [hash, subject = ""] = line.split("\0");
		return hash !== undefined && isCommitHash(hash) ? [{ commit: hash, subject }] : [];
	});
	return { count: Number(count), listed: commits };
}
