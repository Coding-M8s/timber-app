import { appendFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { type Timings, median, mergeTimings, readTimings, testFiles, writeTimings } from "./test";

/**
 * `bun scripts/refresh-timings.ts <folder>`: rewrite tests/timings.json from
 * the `timings-*` artifacts of CI runs, downloaded into one folder per run
 * under `<folder>`, when the durations changed enough to matter. It runs
 * weekly (.github/workflows/timings.yml). Each file takes its median over the
 * runs, so one slow runner does not move it.
 */

/**
 * The share drift above which the file is rewritten. It fits the median of the
 * five runs timings.yml takes: such medians differ from each other by up to
 * about 0.2 from the runners alone, one or three runs by up to 0.3, and a file
 * left stale for weeks differs by about 1.
 */
export const DRIFT_LIMIT = 0.25;

/** Each file's median duration over the runs that measured it. */
export function medianTimings(runs: Timings[]): Timings {
	const files = [...new Set(runs.flatMap(run => Object.keys(run)))].sort();
	return Object.fromEntries(files.map(file => [file, median(runs.flatMap(run => Object.hasOwn(run, file) ? [run[file]!] : []))!]));
}

/** The durations to keep for the test files there are: the runs' medians, and the old one of a file no run measured. */
export function refreshedTimings(old: Timings, runs: Timings[], files: string[]): Timings {
	const known = { ...old, ...medianTimings(runs) };
	return Object.fromEntries(files.filter(file => Object.hasOwn(known, file)).map(file => [file, known[file]!]));
}

/**
 * How differently the two split the whole time over the files of `next`: the
 * sum of the differences of each file's share, from 0 for the same to 2. A
 * file `old` lacks counts as the guess the shards give it, the median. Shares,
 * not milliseconds, since faster runners do not change the balance.
 */
export function shareDrift(old: Timings, next: Timings): number {
	const files = Object.keys(next);
	const before = mergeTimings(old, files).timings;
	const total = (timings: Timings) => files.reduce((sum, file) => sum + (timings[file] ?? 0), 0) || 1;
	const beforeTotal = total(before);
	const nextTotal = total(next);
	return files.reduce((sum, file) => sum + Math.abs((before[file] ?? 0) / beforeTotal - next[file]! / nextTotal), 0);
}

/** One run's durations: every shard's timings.json under its folder, joined. */
function runTimings(folder: string): Timings {
	const shards = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(path => basename(path) === "timings.json");
	return Object.assign({}, ...shards.map(path => readTimings(join(folder, path)))) as Timings;
}

/**
 * Rewrite `root`'s tests/timings.json from the runs under `folder` when they
 * drifted from it past the limit, and say what was found. It throws when no
 * run there has a duration.
 */
export function refresh(folder: string, root: string): { changed: boolean; drift: number; runs: number } {
	const runs = readdirSync(folder, { withFileTypes: true })
		.filter(entry => entry.isDirectory())
		.map(entry => runTimings(join(folder, entry.name)))
		.filter(run => Object.keys(run).length > 0);
	if (runs.length === 0) throw new Error(`No timings in ${folder}: no run had a timings artifact left`);
	const path = join(root, "tests/timings.json");
	const old = readTimings(path);
	const next = refreshedTimings(old, runs, testFiles(root));
	const drift = shareDrift(old, next);
	const changed = drift > DRIFT_LIMIT;
	if (changed) writeTimings(path, next);
	return { changed, drift, runs: runs.length };
}

if (import.meta.main) {
	const folder = process.argv[2];
	if (folder === undefined) throw new Error("Usage: bun scripts/refresh-timings.ts <folder of downloaded runs>");
	const { changed, drift, runs } = refresh(folder, process.cwd());
	console.log(`Drift ${drift.toFixed(3)} over ${runs} runs (limit ${DRIFT_LIMIT}): tests/timings.json ${changed ? "rewritten" : "left as it is"}`);
	const output = process.env.GITHUB_OUTPUT;
	if (output !== undefined) appendFileSync(output, `changed=${changed}\n`);
}
