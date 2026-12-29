// Where landings are kept (issue 1537): a private file beside the settings, or memory for scripts and tests.
import type { Landing, LandingBranch, LandedBranch } from "../shared/landing";
import { isFields } from "../shared/timber-record";
import { readPrivateFile, writePrivateFile } from "./private-file";

/** What a landing keeps beside what it shows, so that it can go on after a restart. */
export interface LandingMemory {
	/** The chosen branches, at the commits the person saw. */
	branches: LandingBranch[];
	/** For each branch, the chosen branches it is built on. */
	deps: Record<string, string[]>;
	/** The branches set aside while combining, which holds only for that stack: the next one decides them anew. */
	forNow: string[];
	/** Commits made so far, by `<parent> <branch>`. Null: it changes nothing on that parent. */
	commits: Record<string, LandedBranch | null>;
	/** How the check went, by tree. */
	results: Record<string, boolean>;
	/** Timber's setup scripts ran in the worktree. */
	setUp: boolean;
}

export interface StoredLanding {
	landing: Landing;
	memory: LandingMemory;
}

export interface LandingStore {
	load(): StoredLanding[];
	save(records: readonly StoredLanding[]): void;
}

/** A record whose shape a restart can go on from. */
function isStored(value: unknown): value is StoredLanding {
	if (!isFields(value) || !isFields(value.landing) || !isFields(value.memory)) return false;
	return typeof value.landing.repository === "string" && typeof value.landing.phase === "string" && Array.isArray(value.landing.steps);
}

function readRecords(file: string): StoredLanding[] {
	try {
		const parsed: unknown = JSON.parse(readPrivateFile(file) ?? "[]");
		return Array.isArray(parsed) ? parsed.filter(isStored) : [];
	} catch {
		return [];
	}
}

/** The landings in `file`, which only this user can read; without a file, in memory. */
export function createLandingStore(file?: string): LandingStore {
	let kept: StoredLanding[] = [];
	if (file === undefined) {
		return { load: () => structuredClone(kept), save: records => void (kept = structuredClone([...records])) };
	}
	return {
		load: () => readRecords(file),
		save: records => void writePrivateFile(file, JSON.stringify(records)),
	};
}
