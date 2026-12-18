/**
 * What the Changes view's trial sections show (issue 836): the branches no
 * worktree has checked out, the stashes, and a few counts of the repository.
 * The remotes come from `Engine.listRemotes`. Pure: the main process asks Git
 * (see src/bun/trial-sections.ts), and the mock engine and the tests use
 * these too.
 */

import { BRANCH_SYNC_FORMAT } from "./git-parse";
import type { SyncState } from "./model";

/** The four sections the setting turns on, in the order they show under the graph. */
export type TrialSection = "branches" | "stashes" | "remotes" | "repository";

export const TRIAL_SECTIONS: readonly TrialSection[] = ["branches", "stashes", "remotes", "repository"];

export const TRIAL_SECTION_TITLES: Record<TrialSection, string> = {
	branches: "Branches",
	stashes: "Stashes",
	remotes: "Remotes",
	repository: "Repository",
};

export interface TrialSectionsRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
}

/** A local branch: how it stands against its upstream, and when its last commit was made. */
export interface TrialBranch {
	name: string;
	/** Null when Git did not say. */
	sync: SyncState | null;
	/** When its commit was committed, in milliseconds since 1970. */
	at: number;
}

export interface Stash {
	/** Its place in the list, as in `stash@{0}`. */
	index: number;
	/** Git's line for it, such as "On main: try lanes". */
	message: string;
	at: number;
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

export type TrialSectionsResult =
	/** Every local branch, by name; the window leaves out the ones a worktree has checked out. */
	| { outcome: "read"; branches: TrialBranch[]; stashes: Stash[]; counts: RepositoryCounts }
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

/** At most this many stashes and branches are listed. */
export const MAX_TRIAL_ROWS = 500;

// `git stash list` is a log: no signatures checked, so gpg never runs nor adds lines.
const QUIET = ["-c", "core.fsmonitor=false", "-c", "log.showSignature=false"];

/** The arguments that print each local branch's sync, as `parseBranchSync` reads it. */
export const branchSyncArguments = (): string[] => [...QUIET, "for-each-ref", `--format=${BRANCH_SYNC_FORMAT}`, "refs/heads"];

/** The arguments that print every branch, remote branch, and tag, with its commit's time, NUL between them. */
export const refDatesArguments = (): string[] => [...QUIET, "for-each-ref", "--format=%(refname)%00%(committerdate:unix)", "refs/heads", "refs/remotes", "refs/tags"];

/** The arguments that list the stashes: index, time, and Git's line, NUL between them. */
export const stashArguments = (): string[] => [...QUIET, "stash", "list", "--no-color", "--encoding=UTF-8", "--format=%gd%x00%ct%x00%gs"];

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

/** The local branches, newest commit first, at most `MAX_TRIAL_ROWS`. */
export function trialBranches(dates: ReadonlyMap<string, number>, syncs: ReadonlyMap<string, SyncState>): TrialBranch[] {
	return [...dates].map(([name, at]) => ({ name, sync: syncs.get(name) ?? null, at })).sort((one, other) => other.at - one.at).slice(0, MAX_TRIAL_ROWS);
}

/** The stashes of `stashArguments`' output, at most `MAX_TRIAL_ROWS`. A line that does not fit is left out. */
export function parseStashes(output: string): Stash[] {
	return output.split("\n").flatMap(line => {
		const [name, seconds, ...message] = line.split("\0");
		const index = /^stash@\{(\d+)\}$/.exec(name ?? "")?.[1];
		if (index === undefined || seconds === undefined || !/^\d+$/.test(seconds)) return [];
		return [{ index: Number(index), message: message.join(" "), at: Number(seconds) * 1000 }];
	}).slice(0, MAX_TRIAL_ROWS);
}

/** The size of the repository's objects in kibibytes, loose and packed, from `git count-objects -v`. Null when neither is there. */
export function parseObjectSize(output: string): number | null {
	const values = new Map(output.split("\n").map(line => line.split(": ") as [string, string]));
	const loose = values.get("size");
	const packed = values.get("size-pack");
	if (loose === undefined && packed === undefined) return null;
	return Number(loose ?? 0) + Number(packed ?? 0);
}
