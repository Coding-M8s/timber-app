/**
 * What the Changes view's Branches and Stashes sections show (issues 836 and
 * 1215): the local branches and the stashes. Each is read by itself. The
 * remotes and their branches are in ./remote-branches.ts. Pure: the main
 * process asks Git (see src/bun/repository-facts.ts), and the mock engine and
 * the tests use these too.
 */

import { BRANCH_SYNC_FORMAT } from "./git-parse";
import type { SyncState, Worktree } from "./model";

/** The worktree a section asks from. */
export interface RepositoryFactsRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
}

/** Why a section has nothing to show. */
export type FactsProblem = { outcome: "not-listed"; message: string } | { outcome: "failed"; message: string };

/** A local branch: how it stands against its upstream, and when its last commit was made. */
export interface LocalBranch {
	name: string;
	/** Null when Git did not say. */
	sync: SyncState | null;
	/** When its commit was committed, in milliseconds since 1970. */
	at: number;
}

export interface Stash {
	/** Its place in the list, as in `stash@{0}`. */
	index: number;
	/** Its commit, which stays with it when the list moves. */
	hash: string;
	/** Git's line for it, such as "On main: try lanes". */
	message: string;
	at: number;
	/** The commit that holds its untracked files, or null when it was made without any. */
	untracked: string | null;
}

/** Every local branch, newest commit first; the window leaves out the ones a worktree has checked out. `more` says the list was cut short. */
export type LocalBranchesResult = { outcome: "read"; branches: LocalBranch[]; more: boolean } | FactsProblem;
export type StashesResult = { outcome: "read"; stashes: Stash[] } | FactsProblem;

/** At most this many stashes and branches are listed. */
export const MAX_LISTED_ROWS = 500;

// `git stash list` is a log: no signatures checked, so gpg never runs nor adds lines.
export const QUIET = ["-c", "core.fsmonitor=false", "-c", "log.showSignature=false"];

/** The arguments that print each local branch's sync, as `parseBranchSync` reads it. */
export const branchSyncArguments = (): string[] => [...QUIET, "for-each-ref", `--format=${BRANCH_SYNC_FORMAT}`, "refs/heads"];

/** The arguments that print every local branch with its commit's time, NUL between them. */
export const refDatesArguments = (): string[] => [...QUIET, "for-each-ref", "--format=%(refname)%00%(committerdate:unix)", "refs/heads"];

/** The arguments that list the stashes: index, time, hash, parents, and Git's line, NUL between them. */
export const stashArguments = (): string[] => [...QUIET, "stash", "list", "--no-color", "--encoding=UTF-8", "--format=%gd%x00%ct%x00%H%x00%P%x00%gs"];

/** Every local branch's commit time, from `refDatesArguments`' output. */
export function parseRefDates(output: string): Map<string, number> {
	const dates = new Map<string, number>();
	for (const line of output.split("\n")) {
		const [ref, seconds] = line.split("\0");
		if (ref?.startsWith("refs/heads/") && seconds !== undefined && /^\d+$/.test(seconds)) dates.set(ref.slice("refs/heads/".length), Number(seconds) * 1000);
	}
	return dates;
}

/** The local branches, newest commit first, at most `MAX_LISTED_ROWS`, and whether there are more. */
export function localBranches(dates: ReadonlyMap<string, number>, syncs: ReadonlyMap<string, SyncState>): { branches: LocalBranch[]; more: boolean } {
	const every = [...dates].map(([name, at]) => ({ name, sync: syncs.get(name) ?? null, at })).sort((one, other) => other.at - one.at);
	return { branches: every.slice(0, MAX_LISTED_ROWS), more: every.length > MAX_LISTED_ROWS };
}

/** The branches no worktree has checked out, which are the ones Branches lists. */
export function branchesWithoutWorktree(branches: readonly LocalBranch[], worktrees: readonly Pick<Worktree, "branch">[]): LocalBranch[] {
	const checkedOut = new Set(worktrees.map(worktree => worktree.branch));
	return branches.filter(branch => !checkedOut.has(branch.name));
}

/** The stashes of `stashArguments`' output, at most `MAX_LISTED_ROWS`. A line that does not fit is left out. */
export function parseStashes(output: string): Stash[] {
	return output.split("\n").flatMap(line => {
		const [name, seconds, hash, parents, ...message] = line.split("\0");
		const index = /^stash@\{(\d+)\}$/.exec(name ?? "")?.[1];
		if (index === undefined || seconds === undefined || !/^\d+$/.test(seconds) || !hash) return [];
		// A stash made with its untracked files holds them in a third parent.
		return [{ index: Number(index), hash, message: message.join(" "), at: Number(seconds) * 1000, untracked: parents?.split(" ")[2] ?? null }];
	}).slice(0, MAX_LISTED_ROWS);
}
