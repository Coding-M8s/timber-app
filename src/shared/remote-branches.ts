/**
 * The branches of each remote, for the Changes view's Remotes section
 * (issue 1618), and what Open in worktree does with one. A remote branch is
 * matched to worktrees by the local branches that follow it, never by its
 * name alone. Pure: the main process asks Git (see
 * src/bun/repository-facts.ts), and the mock engine and the tests use these
 * too.
 */

import type { RepositoryRemote } from "./engine";
import type { Worktree } from "./model";
import { type FactsProblem, QUIET } from "./repository-facts";

/** A local branch that follows a remote branch. */
export interface BranchFollower {
	branch: string;
	/**
	 * The folder of the worktree that has it checked out, as Git spells it, or
	 * null for none. Git names none while the branch is being rebased there.
	 */
	worktree: string | null;
}

export interface RemoteBranch {
	/** Without the remote, such as `feat/login`. */
	name: string;
	/** When its commit was committed, in milliseconds since 1970. */
	at: number;
	/** The local branches whose upstream it is. */
	followers: BranchFollower[];
	/**
	 * The local branch to open in its place: a follower, the one of the same
	 * name first, or else a local branch of the same name, which Timber would
	 * not let the remote name be opened beside. Null when there is neither.
	 */
	local: string | null;
	/** What `local` follows when that is another branch, such as `upstream/foo`. Null otherwise. */
	follows: string | null;
}

export interface RemoteWithBranches extends RepositoryRemote {
	/** Whether any local branch follows a branch of this remote. Fetch now fetches only such remotes. */
	followed: boolean;
	/** Newest commit first. */
	branches: RemoteBranch[];
}

export type RemoteBranchesResult =
	/** `fetchedAt` is when anything was last fetched into `FETCH_HEAD`, or null. The app's own fetches write none. */
	| { outcome: "read"; remotes: RemoteWithBranches[]; fetchedAt: number | null }
	| FactsProblem;

const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";

/**
 * The arguments that print every local and remote branch: its full name, its
 * commit's time, its upstream, the worktree that has it checked out, and what
 * it points to when it is symbolic, NUL between them.
 */
export const remoteBranchArguments = (): string[] => [...QUIET, "for-each-ref", "--format=%(refname)%00%(committerdate:unix)%00%(upstream)%00%(worktreepath)%00%(symref)", HEADS.slice(0, -1), REMOTES.slice(0, -1)];

interface LocalRef extends BranchFollower {
	/** The full ref it follows, or "" for none. */
	upstream: string;
}

const shortRef = (ref: string): string => ref.startsWith(REMOTES) ? ref.slice(REMOTES.length) : ref.startsWith(HEADS) ? ref.slice(HEADS.length) : ref;

/** Which local branch stands for a remote branch of `name` whose followers these are. */
function standIn(name: string, ref: string, followers: readonly LocalRef[], locals: ReadonlyMap<string, LocalRef>): Pick<RemoteBranch, "local" | "follows"> {
	const follower = followers.find(local => local.branch === name) ?? followers[0];
	if (follower) return { local: follower.branch, follows: null };
	const namesake = locals.get(name);
	if (!namesake) return { local: null, follows: null };
	return { local: name, follows: namesake.upstream === "" || namesake.upstream === ref ? null : shortRef(namesake.upstream) };
}

/** The local branches by name, and the remote-tracking refs with their times, without the symbolic ones. */
function readRefs(output: string): { locals: Map<string, LocalRef>; tracked: { ref: string; at: number }[] } {
	const locals = new Map<string, LocalRef>();
	const tracked: { ref: string; at: number }[] = [];
	for (const line of output.split("\n")) {
		const fields = line.split("\0");
		if (fields.length !== 5) continue;
		const [ref, seconds, upstream, worktree, symref] = fields as [string, string, string, string, string];
		if (ref.startsWith(HEADS)) locals.set(ref.slice(HEADS.length), { branch: ref.slice(HEADS.length), worktree: worktree === "" ? null : worktree, upstream });
		else if (ref.startsWith(REMOTES) && symref === "" && /^\d+$/.test(seconds)) tracked.push({ ref, at: Number(seconds) * 1000 });
	}
	return { locals, tracked };
}

/** The local branches that follow each ref, by that ref's full name. */
function byUpstream(locals: ReadonlyMap<string, LocalRef>): Map<string, LocalRef[]> {
	const following = new Map<string, LocalRef[]>();
	for (const local of locals.values()) {
		const found = following.get(local.upstream);
		if (found) found.push(local);
		else following.set(local.upstream, [local]);
	}
	return following;
}

const newestFirst = (one: RemoteBranch, other: RemoteBranch): number => other.at - one.at || (one.name < other.name ? -1 : 1);

/**
 * Parse `remoteBranchArguments`' output into each of the remotes given, with
 * its branches. A symbolic ref, such as `origin/HEAD`, is left out, as is a
 * ref of no remote that is configured. A ref is of the longest remote that
 * begins it, as a remote's name may hold a slash. A line that does not fit is
 * skipped.
 */
export function parseRemoteBranches(output: string, remotes: readonly RepositoryRemote[]): RemoteWithBranches[] {
	const { locals, tracked } = readRefs(output);
	const following = byUpstream(locals);
	const byLength = [...remotes].sort((one, other) => other.name.length - one.name.length);
	const ownerOf = (ref: string) => byLength.find(remote => ref.startsWith(`${REMOTES}${remote.name}/`));
	const listed = new Map(remotes.map(remote => [remote.name, [] as RemoteBranch[]]));
	for (const { ref, at } of tracked) {
		const owner = ownerOf(ref);
		if (!owner) continue;
		const name = ref.slice(`${REMOTES}${owner.name}/`.length);
		const followers = following.get(ref) ?? [];
		listed.get(owner.name)!.push({ name, at, followers: followers.map(({ branch, worktree }) => ({ branch, worktree })), ...standIn(name, ref, followers, locals) });
	}
	const followed = new Set([...following.keys()].map(ref => ownerOf(ref)?.name));
	return remotes.map(remote => ({ name: remote.name, url: remote.url, followed: followed.has(remote.name), branches: listed.get(remote.name)!.sort(newestFirst) }));
}

export function findRemoteBranch(remotes: readonly RemoteWithBranches[], remote: string, name: string): RemoteBranch | null {
	return remotes.find(candidate => candidate.name === remote)?.branches.find(branch => branch.name === name) ?? null;
}

type Listed = Pick<Worktree, "path" | "branch" | "rebasing">;

/** Whether this listed worktree has this local branch: checked out, or being rebased. */
const holds = (worktree: Listed, follower: BranchFollower): boolean =>
	worktree.branch === follower.branch || worktree.rebasing === follower.branch || (follower.worktree !== null && worktree.path === follower.worktree);

/**
 * The listed worktrees of a remote branch: those that have a local branch
 * that follows it, the primary checkout included. Found by the branch, as
 * Git may spell a folder another way than the list does.
 */
export function worktreesOfBranch<Candidate extends Listed>(branch: Pick<RemoteBranch, "followers">, worktrees: readonly Candidate[]): Candidate[] {
	return worktrees.filter(worktree => branch.followers.some(follower => holds(worktree, follower)));
}

/** The folder of a worktree Git has for the branch that the list does not show yet, or null. */
export function unlistedWorktree(branch: Pick<RemoteBranch, "followers">, worktrees: readonly Listed[]): string | null {
	return branch.followers.find(follower => follower.worktree !== null && !worktrees.some(worktree => holds(worktree, follower)))?.worktree ?? null;
}

/** Whether a remote branch has a worktree, listed or only known to Git. */
export function hasWorktree(branch: Pick<RemoteBranch, "followers">, worktrees: readonly Listed[]): boolean {
	return worktreesOfBranch(branch, worktrees).length > 0 || branch.followers.some(follower => follower.worktree !== null);
}
