/**
 * What the Changes view's Branches, Stashes, and Repository sections show
 * (issues 836 and 1215): the local branches, the stashes, and a few counts of
 * the repository. Each is read by itself. The remotes and their branches
 * are in ./remote-branches.ts. Pure: the main process asks Git (see
 * src/bun/repository-facts.ts), and the mock engine and the tests use these too.
 */

import { BRANCH_SYNC_FORMAT } from "./git-parse";
import type { SyncState } from "./model";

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

export interface RepositoryCounts {
	localBranches: number;
	/** Remote branches, without each remote's HEAD. */
	remoteBranches: number;
	tags: number;
	/** What the repository's objects take on disk, in kibibytes. Null when Git did not say. */
	sizeKib: number | null;
	/** When anything was last fetched (the newest `FETCH_HEAD` of the repository and its worktrees), in milliseconds since 1970. Null before the first fetch. */
	fetchedAt: number | null;
}

/** Every local branch, newest commit first; the window leaves out the ones a worktree has checked out. */
export type LocalBranchesResult = { outcome: "read"; branches: LocalBranch[] } | FactsProblem;
export type StashesResult = { outcome: "read"; stashes: Stash[] } | FactsProblem;
export type RepositoryCountsResult = { outcome: "read"; counts: RepositoryCounts } | FactsProblem;

/** At most this many stashes and branches are listed. */
export const MAX_LISTED_ROWS = 500;

// `git stash list` is a log: no signatures checked, so gpg never runs nor adds lines.
export const QUIET = ["-c", "core.fsmonitor=false", "-c", "log.showSignature=false"];

/** The arguments that print each local branch's sync, as `parseBranchSync` reads it. */
export const branchSyncArguments = (): string[] => [...QUIET, "for-each-ref", `--format=${BRANCH_SYNC_FORMAT}`, "refs/heads"];

/** The arguments that print every branch, remote branch, and tag, with its commit's time, NUL between them. */
export const refDatesArguments = (): string[] => [...QUIET, "for-each-ref", "--format=%(refname)%00%(committerdate:unix)", "refs/heads", "refs/remotes", "refs/tags"];

/** The arguments that list the stashes: index, time, hash, parents, and Git's line, NUL between them. */
export const stashArguments = (): string[] => [...QUIET, "stash", "list", "--no-color", "--encoding=UTF-8", "--format=%gd%x00%ct%x00%H%x00%P%x00%gs"];

/** The arguments that count the repository's objects and their size. */
export const sizeArguments = (): string[] => [...QUIET, "count-objects", "-v"];

/** Every branch's commit time, and the counts of branches, remote branches, and tags, from `refDatesArguments`' output. */
export function parseRefDates(output: string): { dates: Map<string, number>; localBranches: number; remoteBranches: number; tags: number } {
	const dates = new Map<string, number>();
	let localBranches = 0;
	let remoteBranches = 0;
	let tags = 0;
	for (const line of output.split("\n")) {
		const [ref, seconds] = line.split("\0");
		if (ref === undefined || seconds === undefined) continue;
		if (ref.startsWith("refs/heads/")) {
			localBranches++;
			if (/^\d+$/.test(seconds)) dates.set(ref.slice("refs/heads/".length), Number(seconds) * 1000);
		} else if (ref.startsWith("refs/remotes/") && !ref.endsWith("/HEAD")) remoteBranches++;
		else if (ref.startsWith("refs/tags/")) tags++;
	}
	return { dates, localBranches, remoteBranches, tags };
}

/** The local branches, newest commit first, at most `MAX_LISTED_ROWS`. */
export function localBranches(dates: ReadonlyMap<string, number>, syncs: ReadonlyMap<string, SyncState>): LocalBranch[] {
	return [...dates].map(([name, at]) => ({ name, sync: syncs.get(name) ?? null, at })).sort((one, other) => other.at - one.at).slice(0, MAX_LISTED_ROWS);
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

/** The size of the repository's objects in kibibytes, loose and packed, from `git count-objects -v`. Null when neither is there. */
export function parseObjectSize(output: string): number | null {
	const values = new Map(output.split("\n").map(line => line.split(": ") as [string, string]));
	const loose = values.get("size");
	const packed = values.get("size-pack");
	if (loose === undefined && packed === undefined) return null;
	return Number(loose ?? 0) + Number(packed ?? 0);
}
