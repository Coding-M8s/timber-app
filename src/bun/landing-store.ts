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

const NO_OBJECTS = { base: null, ours: null, theirs: null, result: null };

/** A landed branch as this version keeps it: an older one kept no objects of the files its merge decided. */
const withObjects = (landed: LandedBranch): LandedBranch =>
	({ ...landed, merged: landed.merged.map(file => ({ ...file, objects: file.objects ?? { ...NO_OBJECTS } })) });

/** A record as this version goes on with it. Nothing is combined or tested when the app has just started. */
function upToDate({ landing, memory }: StoredLanding): StoredLanding {
	const commits = Object.fromEntries(Object.entries(memory.commits ?? {}).map(([key, landed]) => [key, landed === null ? null : withObjects(landed)]));
	return { landing: { ...landing, now: null, landed: (landing.landed ?? []).map(withObjects) }, memory: { ...memory, commits } };
}

/** A record whose shape a restart can go on from. */
function isStored(value: unknown): value is StoredLanding {
	if (!isFields(value) || !isFields(value.landing) || !isFields(value.memory)) return false;
	return typeof value.landing.repository === "string" && typeof value.landing.phase === "string" && Array.isArray(value.landing.steps);
}

function readRecords(file: string): StoredLanding[] {
	try {
		const parsed: unknown = JSON.parse(readPrivateFile(file) ?? "[]");
		return Array.isArray(parsed) ? parsed.filter(isStored).map(upToDate) : [];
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
