// Where landings are kept (issue 1537): a private file beside the settings, or memory for scripts and tests.
import { type Landing, type LandedBranch, type LandingStep, landingRests } from "../shared/landing";
import type { LandingStore, StoredLanding } from "../shared/landing-runner";
import { isFields } from "../shared/timber-record";
import { readPrivateFile, writePrivateFile } from "./private-file";

const NO_OBJECTS = { base: null, ours: null, theirs: null, result: null };

/** A landed branch as this version keeps it: an older one kept no objects of the files its merge decided. */
const withObjects = (landed: LandedBranch): LandedBranch =>
	({ ...landed, merged: landed.merged.map(file => ({ ...file, objects: file.objects ?? { ...NO_OBJECTS } })) });

/** An older record kept no times: nothing runs after the last step of a landing that rests. */
function timed({ phase, steps, ran }: Landing): Pick<Landing, "steps" | "ran"> {
	if (ran !== undefined) return { steps, ran };
	const rested = (step: LandingStep, at: number) => at === steps.length - 1 && landingRests(phase) ? { ...step, took: 0 } : step;
	return { steps: steps.map(rested), ran: 0 };
}

/** A record as this version goes on with it. Nothing is combined or tested when the app has just started. */
function upToDate({ landing, memory }: StoredLanding): StoredLanding {
	const commits = Object.fromEntries(Object.entries(memory.commits ?? {}).map(([key, landed]) => [key, landed === null ? null : withObjects(landed)]));
	return { landing: { ...landing, ...timed(landing), now: null, landed: (landing.landed ?? []).map(withObjects) }, memory: { ...memory, commits, failedOnce: memory.failedOnce ?? {} } };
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
