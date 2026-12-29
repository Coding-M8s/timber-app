// Which chosen test files need not run, and what to keep once they ran (issue 1510; docs/test-change.md).
// Only a passed result is kept, and only from a run that passed as a whole. A share of what would be reused
// runs anyway, and a file that fails where a passed result was kept is said loudly.
import type { TestMap } from "../record/format";
import { fileResults } from "../record/junit";
import { keys } from "./key";
import type { Machine } from "./machine";
import { type Passed, prune, readResult, removeResult, writeResult } from "./store";

/** The share of reusable results that runs anyway, and at least one. */
const SHARE_RUN_ANYWAY = 0.05;

/** Variables with which a test run writes files or does more than test. */
const WRITING = ["TIMBER_UPDATE_SCREENS", "TIMBER_SHOT", "SHOTS", "TIMBER_914_SHOTS", "PHONE_PICTURES", "LEAVES_THINGS", "LEAVES_THINGS_REPORT"];

/** Why a run in this environment neither reuses nor keeps results, or null. */
export function noReuse(env: Record<string, string | undefined>): string | null {
	if (env.TIMBER_APP_TEST_BROWSER === "webkit") return "the records say nothing of WebKit";
	const writing = WRITING.find(name => env[name]);
	return writing ? `${writing} is set` : null;
}

export interface ReuseOptions {
	root: string;
	map: TestMap;
	/** The chosen test files. */
	files: string[];
	/** Run everything chosen. */
	fresh: boolean;
	folder: string;
	machine: Machine;
	random?: (() => number) | undefined;
	now?: () => number;
	/** Told when the store cannot be used: that costs the reuse, never the run. */
	warn?: (line: string) => void;
}

export interface Plan {
	/** The files to run. */
	run: string[];
	/** The results taken for files that are not run. */
	reused: Passed[];
	/** Files with a kept result that run anyway, to check it. */
	sampled: string[];
	/**
	 * Keep what passed, once the run ended with `code` and wrote `report`, or null when it wrote none.
	 * Returns the files that failed although a result said they passed.
	 */
	finish(code: number, report: string | null): Passed[];
}

/** `count` of the items, picked by `random`. */
function sample<Item>(items: Item[], count: number, random: () => number): Item[] {
	const left = [...items];
	return Array.from({ length: Math.min(count, left.length) }, () => left.splice(Math.floor(random() * left.length), 1)[0]!);
}

export function planReuse({ root, map, files, fresh, folder, machine, random = Math.random, now = Date.now, warn = console.warn }: ReuseOptions): Plan {
	const keyOf = keys(root, map, machine);
	const before = new Map<string, string>();
	const kept = new Map<string, Passed>();
	for (const test of files) {
		const found = keyOf(test);
		if (!("key" in found)) continue;
		before.set(test, found.key);
		const passed = readResult(folder, found.key, test, now());
		if (passed) kept.set(test, passed);
	}
	const usable = fresh ? [] : [...kept.keys()];
	const sampled = sample(usable, Math.ceil(usable.length * SHARE_RUN_ANYWAY), random);
	const reused = usable.filter(test => !sampled.includes(test)).map(test => kept.get(test)!);
	const skip = new Set(reused.map(passed => passed.test));
	const run = files.filter(file => !skip.has(file));

	/** Do what may fail for the store's sake, and say so when it does. */
	function attempt(what: string, work: () => void): void {
		try {
			work();
		} catch (error) {
			warn(`Could not ${what}: ${String(error)}`);
		}
	}

	return {
		run, reused, sampled,
		finish(code, report) {
			// No report is written when no file of the run could load.
			const results = fileResults(report ?? "");
			// A run that ended by itself and left a file out could not load it; a stopped one left it unrun.
			const failed = (test: string) => (results.get(test) ? results.get(test)!.failures > 0 : code === 1);
			const different = run.filter(test => kept.has(test) && failed(test)).map(test => kept.get(test)!);
			for (const passed of different) attempt(`remove the kept result of ${passed.test}`, () => removeResult(folder, passed.key));
			if (code === 0) attempt("keep the results", () => keep(results));
			attempt("remove old results", () => prune(folder, now()));
			return different;
		},
	};

	function keep(results: ReturnType<typeof fileResults>): void {
		const after = keys(root, map, machine);
		for (const test of run) {
			const key = before.get(test);
			const result = results.get(test);
			if (key === undefined || !result || result.failures > 0) continue;
			// Skipped where the record ran it: something is missing here.
			const recorded = new Set(map.tests[test]?.skipped);
			if (!result.skipped.every(name => recorded.has(name))) continue;
			// A file edited while the tests ran: what passed may not be what the key holds.
			const again = after(test);
			if (!("key" in again) || again.key !== key) continue;
			writeResult(folder, { key, test, at: new Date(now()).toISOString(), worktree: root, duration: result.duration });
		}
	}
}
