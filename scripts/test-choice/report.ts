// What a measurement found (issue 1505): its records, the time each choice's
// tests take, and the report in Markdown.
import { median } from "../test";
import type { Cases } from "./collect";
import type { Kind, Mutant } from "./plant";
import type { Part } from "./seed";
import type { Failure, Flaky } from "./score";

/** CI's shape, for job minutes: a job's setup, its parallel workers, and the jobs the full suite runs in. */
export const JOB_SETUP_SECONDS = 30;
export const WORKERS = 4;
export const FULL_JOBS = 8;

/**
 * The job minutes of running tests whose durations add up to `sumMs`, as CI
 * would: as many jobs as keep each no longer than one of the full suite's, at
 * most as many as those, each with its setup and rounded up to whole minutes.
 */
export function jobMinutes(sumMs: number, fullMs: number): number {
	if (sumMs <= 0) return 0;
	const jobs = Math.min(FULL_JOBS, Math.max(1, Math.ceil(sumMs / (fullMs / FULL_JOBS))));
	return jobs * Math.ceil((JOB_SETUP_SECONDS + sumMs / 1000 / WORKERS / jobs) / 60);
}

/** The test time of one change with one choice. */
export interface Cost { files: number; sumMs: number; jobMinutes: number }

export type Costs = Record<string, Cost>;

/** What each choice's files, and the full suite's, take. */
export function costsOf(choices: Record<string, string[]>, all: string[], weight: (file: string) => number): Costs {
	const sum = (files: string[]) => files.reduce((total, file) => total + weight(file), 0);
	const fullMs = sum(all);
	const cost = (files: string[]): Cost => ({ files: files.length, sumMs: sum(files), jobMinutes: jobMinutes(sum(files), fullMs) });
	return { full: cost(all), ...Object.fromEntries(Object.entries(choices).map(([name, files]) => [name, cost(files)])) };
}

export interface PlantedResult {
	id: string;
	kind: Kind;
	original: string;
	replacement: string;
	outcome: "caught" | "escaped" | "unresolved" | "unfinished" | "error";
	caughtBy: string[];
	failures: Failure[];
	costs: Costs;
	note?: string;
	/** Why the scored choice gave no files. */
	choiceError?: string;
}

export interface PastResult {
	id: string;
	branch: string;
	outcome: "caught" | "not reproduced" | "not rebuilt" | "unfinished" | "error";
	caughtBy: string[];
	failures: Failure[];
	/** By choice, the files with a real failure that it did not pick. */
	leftOut: Record<string, string[]>;
	costs: Costs;
	note?: string;
	choiceError?: string;
}

export interface MergedResult { id: string; outcome: "measured" | "not rebuilt" | "unfinished" | "error"; costs: Costs; note?: string; choiceError?: string }

/** One shard's records, or all of them joined. */
export interface Results {
	/** The choices scored, not counting the full suite. */
	choices: string[];
	planted: PlantedResult[];
	past: PastResult[];
	merged: MergedResult[];
	flaky: (Flaky & { case: string })[];
	/** What stopped a shard. */
	broken: string[];
}

export function plantedRecord(bug: Mutant): PlantedResult {
	const { id, kind, original, replacement } = bug;
	return { id, kind, original, replacement, outcome: "unfinished", caughtBy: [], failures: [], costs: {} };
}

export function joined(shards: Results[]): Results {
	return {
		choices: [...new Set(shards.flatMap(shard => shard.choices))],
		planted: shards.flatMap(shard => shard.planted),
		past: shards.flatMap(shard => shard.past),
		merged: shards.flatMap(shard => shard.merged),
		flaky: shards.flatMap(shard => shard.flaky),
		broken: shards.flatMap(shard => shard.broken),
	};
}

/** The value nine in ten are at or under. */
function percentile90(sorted: number[]): number {
	return sorted[Math.ceil(sorted.length * 0.9) - 1]!;
}

const table = (head: string[], rows: (string | number)[][]) =>
	[head, head.map(() => "---"), ...rows].map(row => `| ${row.join(" | ")} |`).join("\n");

/** The median, 90th percentile, and worst of each choice's test time over these changes. */
function times(title: string, changes: Costs[], choices: string[]): string {
	const measured = changes.filter(costs => costs.full !== undefined);
	if (measured.length === 0) return `### ${title}\n\nNo change was measured.`;
	const spread = (values: number[], show: (value: number) => string) => {
		const sorted = [...values].sort((a, b) => a - b);
		return [median(sorted)!, percentile90(sorted), sorted.at(-1)!].map(show);
	};
	const rows = ["full", ...choices].map(name => {
		// A change the choice failed on has no time of its own.
		const own = measured.flatMap(costs => costs[name] ?? []);
		if (own.length === 0) return [name, "-", "-", "-", "-", "-", "-"];
		return [
			name,
			...spread(own.map(cost => cost.sumMs / 1000), value => `${Math.round(value)} s`),
			...spread(own.map(cost => cost.jobMinutes), value => `${value}`),
		];
	});
	const head = ["Choice", "Sum of file durations, median", "90th percentile", "worst", "Job minutes, median", "90th percentile", "worst"];
	return `### ${title} (${measured.length})\n\n${table(head, rows)}`;
}

/** A piece of source on one line, short enough for a list. */
function shown(source: string): string {
	const line = source.replace(/\s+/g, " ").trim();
	return `\`${(line.length > 60 ? `${line.slice(0, 57)}...` : line).replaceAll("`", "'")}\``;
}

export function bugName(bug: PlantedResult): string {
	if (bug.kind === "removed-call") return `${bug.id} removed ${shown(bug.original)}`;
	if (bug.kind === "dropped-style-rule") return `${bug.id} dropped ${shown(bug.original.split("{")[0]!)}`;
	return `${bug.id} ${shown(bug.original)} became ${shown(bug.replacement)}`;
}

const failuresText = (failures: Failure[]) => failures.map(failure => `${failure.file} (${failure.names.join("; ")})`).join(", ");

const list = (title: string, items: string[]) => (items.length === 0 ? [] : [`### ${title} (${items.length})\n\n${items.map(item => `- ${item}`).join("\n")}`]);

/** The cases the scored choice failed on, of each sort. */
function choiceFailures(results: Results) {
	const failed = <T extends { choiceError?: string }>(entries: T[]) => entries.filter(entry => entry.choiceError !== undefined);
	return { planted: failed(results.planted), past: failed(results.past), merged: failed(results.merged) };
}

/** An error on one line: how it began, and how it ended. */
function brief(error: string): string {
	const line = error.replace(/\s+/g, " ").trim();
	return line.length > 200 ? `${line.slice(0, 50)}...${line.slice(-150)}` : line;
}

/** Caught by the full run and missed by each choice, for the planted bugs and the past failed runs. */
function scores(results: Results): string {
	const caught = results.planted.filter(bug => bug.outcome === "caught");
	const past = results.past.filter(run => run.outcome === "caught");
	const rows = ["full", ...results.choices].map(name => {
		const missed = (entry: { caughtBy: string[] }) => name !== "full" && !entry.caughtBy.includes(name);
		return [name, caught.length, caught.filter(missed).length, past.length, past.filter(missed).length];
	});
	const head = ["Choice", "Planted bugs caught by the full run", "missed by the choice", "Past failed runs caught by the full run", "missed by the choice"];
	const count = (entries: { outcome: string }[], outcomes: string[]) => outcomes.map(outcome => `${entries.filter(entry => entry.outcome === outcome).length} ${outcome}`).join(", ");
	const others = `Counted neither as caught nor as missed: planted bugs ${count(results.planted, ["escaped", "unresolved", "unfinished", "error"])}; past failed runs ${count(results.past, ["not reproduced", "not rebuilt", "unfinished", "error"])}.`;
	const failed = choiceFailures(results);
	const sorts = `${failed.planted.length} planted bugs, ${failed.past.length} past failed runs, ${failed.merged.length} merged pull requests`;
	const warning = Object.values(failed).every(entries => entries.length === 0) ? "" : `\n\n**\`choice\` failed on ${sorts}:** it picked no file there, and those are left out of its times.`;
	return `${table(head, rows)}${warning}\n\n${others}`;
}

function byKind(results: Results): string {
	const kinds = [...new Set(results.planted.map(bug => bug.kind))].sort();
	const rows = kinds.map(kind => {
		const bugs = results.planted.filter(bug => bug.kind === kind);
		const caught = bugs.filter(bug => bug.outcome === "caught");
		return [kind, bugs.length, caught.length, ...results.choices.map(name => caught.filter(bug => !bug.caughtBy.includes(name)).length), bugs.filter(bug => bug.outcome === "escaped").length];
	});
	return `### Planted bugs by kind\n\n${table(["Kind", "Planted", "Caught by the full run", ...results.choices.map(name => `missed by ${name}`), "Escaped both"], rows)}`;
}

function misses(results: Results): string[] {
	return results.choices.flatMap(name => [
		...list(`Planted bugs ${name} missed`, results.planted.filter(bug => bug.outcome === "caught" && !bug.caughtBy.includes(name)).map(bug => `${bugName(bug)}: ${failuresText(bug.failures)}`)),
		...list(`Past failed runs ${name} missed`, results.past.filter(run => run.outcome === "caught" && !run.caughtBy.includes(name)).map(run => `${run.id} on ${run.branch}: ${failuresText(run.failures)}`)),
		...list(`Past failed runs ${name} caught with a failing file left out`, results.past.filter(run => run.caughtBy.includes(name) && run.leftOut[name] !== undefined).map(run => `${run.id} on ${run.branch}: ${run.leftOut[name]!.join(", ")}`)),
	]);
}

/** Everything that is neither a catch nor a miss, so that none of it is counted as one. */
function apart(results: Results): string[] {
	const planted = (outcome: PlantedResult["outcome"]) => results.planted.filter(bug => bug.outcome === outcome);
	const past = (outcome: PastResult["outcome"]) => results.past.filter(run => run.outcome === outcome);
	const noted = (entry: { id: string; note?: string }) => `${entry.id}: ${entry.note ?? ""}`;
	return [
		...list("Escaped both runs", planted("escaped").map(bugName)),
		...list("Fail only together, neither caught nor escaped", planted("unresolved").map(bugName)),
		...list("Planted bugs not finished", planted("unfinished").map(bug => bug.id)),
		...list("Past failed runs not reproduced", past("not reproduced").map(run => `${run.id} on ${run.branch}`)),
		...list("Past failed runs that could not be rebuilt", past("not rebuilt").map(noted)),
		...list("Past failed runs not finished", past("unfinished").map(run => run.id)),
		...list("Merged pull requests not measured", results.merged.filter(change => change.outcome !== "measured").map(noted)),
		...list("Errors", [...planted("error"), ...past("error")].map(noted)),
		...list("Cases `choice` failed on", Object.values(choiceFailures(results)).flat().map(entry => `${entry.id}: ${brief(entry.choiceError!)}`)),
		...list("Flaky or failing without the change", results.flaky.map(entry => `${entry.case}: ${entry.file} (${entry.names.join("; ")}) ${entry.why}`)),
	];
}

export interface Run {
	part: Part;
	/** How many shards there were to be, and how many left results. */
	shards: number;
	reported: number;
}

export function report(results: Results, excluded: Cases["excluded"], run: Run): string {
	const measured = results.merged.filter(change => change.outcome === "measured");
	return [
		`## Test choice measurement, ${run.part} part`,
		"The full run is what `bun run test` runs on Linux: the desktop, WebKit, and Windows jobs are left out.",
		...(run.reported < run.shards ? [`**Incomplete: ${run.shards - run.reported} of ${run.shards} shards left no results.**`] : []),
		...list("Shards that stopped", results.broken),
		scores(results),
		byKind(results),
		`Past failed runs left out before the split: ${Object.entries(excluded).map(([why, count]) => `${count} ${why}`).join(", ")}.`,
		"## Test time per change",
		times("Merged pull requests", measured.map(change => change.costs), results.choices),
		times("Past failed runs", results.past.map(entry => entry.costs), results.choices),
		times("Planted bugs", results.planted.map(bug => bug.costs), results.choices),
		"## Misses",
		...misses(results),
		"## Counted apart",
		...apart(results),
	].join("\n\n") + "\n";
}
