// One shard of a measurement (issue 1505; docs/test-choice.md): its merged
// pull requests, its past failed runs, and its planted bugs, each recorded as
// it is done so that a stopped shard leaves what it found.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { testFiles } from "../test";
import { type Checkout, benchOf, createCheckout, git, mergeInto, setUp, switchTo, weightsOf } from "./checkout";
import type { Cases, FailedRun } from "./collect";
import { type Mutant, PLANTABLE, keepsSyntax, mutantsOf, sample } from "./plant";
import { type Costs, type MergedResult, type PastResult, type PlantedResult, type Results, costsOf, plantedRecord } from "./report";
import { TOOL_ROOT, choose } from "./run";
import { type Part, inPart } from "./seed";
import { type Choices, type Keep, choicesWith, scoreAlone, scorePast, scoreSurvivors } from "./score";

export interface Shard {
	/** The repository whose HEAD bugs are planted in, and whose history the past changes are in. */
	source: string;
	/** An empty folder for the checkouts. */
	work: string;
	part: Part;
	seed: string;
	/** This shard, counted from 1, of how many. */
	index: number;
	count: number;
	/** How many bugs the whole run plants, and the most planted together. */
	bugs: number;
	group: number;
	/** The most merged pull requests the whole run measures, the newest first. */
	merged: number;
	/** The choice to score, a shell command, beside the baselines. */
	choice: string | null;
	/** How long the shard may take: past it, nothing more is started. */
	minutes: number;
}

const BASELINE = `"${process.execPath}" "$CHOICE_TOOLS/scripts/choose-changed-tests.ts"`;

/** Every bug that can be planted in the repository's HEAD. */
export function candidates(source: string): Mutant[] {
	return git(source, "ls-files", "-z", "src").split("\0").filter(path => PLANTABLE.test(path))
		.flatMap(path => mutantsOf(path, readFileSync(join(source, path), "utf8")));
}

/** A part's sample of the repository's bugs, those that add a syntax error left out. */
function sampled(shard: Shard): Mutant[] {
	const keeps = (mutant: Mutant) => keepsSyntax(readFileSync(join(shard.source, mutant.path), "utf8"), mutant);
	return shard.bugs === 0 ? [] : sample(candidates(shard.source), shard.part, shard.seed, shard.bugs, keeps);
}

/** This shard's cases of a list, dealt in turn. */
const mine = <T>(items: T[], shard: Shard): T[] => items.filter((_item, at) => at % shard.count === shard.index - 1);

interface Context {
	shard: Shard;
	results: Results;
	work: Checkout;
	clean: Checkout;
	save: () => void;
	log: (line: string) => void;
	/** Whether to start no more cases, keeping time for the planted bugs' groups. */
	stopped: () => boolean;
	/** Whether the shard's time is up. */
	late: () => boolean;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Ask each choice what it picks for the change in the work checkout, and put
 * what those files take in the record. `full` is not among them: it picks
 * every file. A scored choice that fails picks no file, so that the case
 * still counts, for it too, and has no time of its own.
 */
async function choicesFor(context: Context, base: string, record: { costs: Costs; choiceError?: string }, all: string[], weight: (file: string) => number): Promise<Choices> {
	const { work, shard } = context;
	const changed = await choose(BASELINE, work.dir, base, work.env);
	const choices: Choices = { changed, "changed-without-browser": changed.filter(file => !/-browser\.test\.tsx?$/.test(file)) };
	if (shard.choice !== null) {
		try {
			choices.choice = await choose(shard.choice, work.dir, base, work.env);
		} catch (error) {
			choices.choice = [];
			record.choiceError = message(error);
		}
	}
	record.costs = costsOf(choices, all, weight);
	if (record.choiceError !== undefined) delete record.costs.choice;
	return choices;
}

/** Run each case unless the time is up, saving after each. Only counts are said: a case's name may be sealed. */
async function each<T>(context: Context, what: string, cases: T[], one: (item: T, at: number) => Promise<void>): Promise<void> {
	for (const [at, item] of cases.entries()) {
		if (context.stopped()) return;
		await one(item, at);
		context.save();
		context.log(`${what} ${at + 1} of ${cases.length}`);
	}
}

async function measureMerged(context: Context, sha: string, record: MergedResult): Promise<void> {
	const { work } = context;
	try {
		await switchTo(work, sha);
		await setUp(work);
	} catch (error) {
		record.outcome = "not rebuilt";
		record.note = message(error);
		return;
	}
	try {
		const weights = weightsOf(work.dir, TOOL_ROOT);
		await choicesFor(context, `${sha}^`, record, testFiles(work.dir), file => weights.get(file) ?? 0);
		record.outcome = "measured";
	} catch (error) {
		record.outcome = "error";
		record.note = message(error);
	}
}

/** Rebuild what CI tested, and the commit it was compared with. */
async function rebuild(context: Context, run: FailedRun, record: PastResult): Promise<boolean> {
	const { work, clean } = context;
	try {
		await mergeInto(work, run.base, run.head);
		await switchTo(clean, run.base);
		await setUp(work);
		await setUp(clean);
	} catch (error) {
		record.outcome = "not rebuilt";
		record.note = message(error);
		return false;
	}
	const pinned = Bun.file(join(work.dir, ".bun-version"));
	const version = await pinned.exists() ? (await pinned.text()).trim() : Bun.version;
	if (version !== Bun.version) record.note = `ran on Bun ${Bun.version}; the commit pins ${version}`;
	return true;
}

async function measurePast(context: Context, run: FailedRun, record: PastResult): Promise<void> {
	if (!await rebuild(context, run, record)) return;
	const { work, clean, results } = context;
	try {
		const weights = weightsOf(work.dir, TOOL_ROOT);
		const weight = (file: string) => weights.get(file) ?? 0;
		const all = testFiles(work.dir);
		const choices = await choicesFor(context, run.base, record, all, weight);
		const past = await scorePast(benchOf(work, clean, weight), run.files.filter(file => all.includes(file)));
		results.flaky.push(...past.flaky.map(entry => ({ ...entry, case: record.id })));
		record.failures = past.failures;
		record.outcome = past.failures.length > 0 ? "caught" : "not reproduced";
		const failed = past.failures.map(failure => failure.file);
		for (const [name, files] of Object.entries(choices)) {
			const left = failed.filter(file => !files.includes(file));
			if (left.length < failed.length) record.caughtBy.push(name);
			if (left.length > 0) record.leftOut[name] = left;
		}
	} catch (error) {
		record.outcome = "error";
		record.note = message(error);
	}
}

/** The planted bugs: each alone under what the choices pick, then those none caught, in groups under every test. */
async function measurePlanted(context: Context, bugs: Mutant[], records: PlantedResult[]): Promise<void> {
	const { work, clean, shard, results, save, log, late } = context;
	if (bugs.length === 0) return;
	const head = git(shard.source, "rev-parse", "HEAD");
	for (const checkout of [work, clean]) {
		await switchTo(checkout, head);
		await setUp(checkout);
	}
	const weights = weightsOf(work.dir, TOOL_ROOT);
	const weight = (file: string) => weights.get(file) ?? 0;
	const all = testFiles(work.dir).sort((a, b) => weight(a) - weight(b));
	const bench = benchOf(work, clean, weight);
	const survivors: Mutant[] = [];
	const picked = new Map<string, Choices>();
	await each(context, "Planted bug", bugs, async (bug, at) => {
		const record = records[at]!;
		try {
			await bench.plant([bug]);
			const choices = await choicesFor(context, head, record, all, weight);
			const alone = await scoreAlone(bench, choices, weight);
			results.flaky.push(...alone.flaky.map(entry => ({ ...entry, case: record.id })));
			record.caughtBy = alone.caughtBy;
			record.failures = alone.failures;
			if (alone.failures.length > 0) record.outcome = "caught";
			else {
				survivors.push(bug);
				picked.set(bug.id, choices);
			}
		} catch (error) {
			record.outcome = "error";
			record.note = message(error);
		} finally {
			await bench.plant([]);
		}
	});
	log(`Planted bugs past every choice: ${survivors.length}`);
	await scoreSurvivors(bench, survivors, all, shard.group, late, keptIn(results, records, picked, save));
}

/** Put what the groups settle into the planted bugs' records, saving each time. */
export function keptIn(results: Results, records: PlantedResult[], picked: Map<string, Choices>, save: () => void): Keep {
	const byId = new Map(records.map(record => [record.id, record]));
	return news => {
		// A choice may have picked the file, whose failure did not repeat when the bug was alone.
		for (const { bug, failure } of news.found ?? []) Object.assign(byId.get(bug.id)!, { outcome: "caught", failures: [failure], caughtBy: choicesWith(picked.get(bug.id)!, failure.file) });
		for (const key of ["escaped", "unresolved", "unfinished"] as const) for (const bug of news[key] ?? []) byId.get(bug.id)!.outcome = key;
		results.flaky.push(...(news.flaky ?? []).map(entry => ({ ...entry, case: "planted together" })));
		save();
	};
}

/**
 * Measure one shard. `save` is given the records after every case: all of
 * the shard's cases are in them from the start, as not finished.
 */
export async function measureShard(cases: Cases, shard: Shard, save: (results: Results) => void, log: (line: string) => void): Promise<Results> {
	const ours = <T extends { id: string }>(items: T[]) => items.filter(item => inPart(item.id, shard.part, shard.seed));
	const merged = mine(ours(cases.merged).slice(0, shard.merged), shard);
	const failed = mine(ours(cases.failed), shard);
	const bugs = mine(sampled(shard), shard);
	const choices = ["changed", "changed-without-browser", ...(shard.choice === null ? [] : ["choice"])];
	const results: Results = {
		choices,
		planted: bugs.map(plantedRecord),
		past: failed.map(run => ({ id: run.id, branch: run.branch, outcome: "unfinished", caughtBy: [], failures: [], leftOut: {}, costs: {} })),
		merged: merged.map(change => ({ id: change.id, outcome: "unfinished", costs: {} })),
		flaky: [],
		broken: [],
	};
	const store = () => save(results);
	store();
	const end = Date.now() + shard.minutes * 60_000;
	// A third of the time, at most an hour and a half, is for the groups.
	const reserve = Math.min(90, shard.minutes / 3) * 60_000;
	const context: Context = {
		shard,
		results,
		work: createCheckout(shard.source, join(shard.work, "work")),
		clean: createCheckout(shard.source, join(shard.work, "clean")),
		save: store,
		log,
		stopped: () => Date.now() > end - reserve,
		late: () => Date.now() > end,
	};
	await each(context, "Merged pull request", merged, (change, at) => measureMerged(context, change.sha, results.merged[at]!));
	await each(context, "Past failed run", failed, (run, at) => measurePast(context, run, results.past[at]!));
	await measurePlanted(context, bugs, results.planted);
	return results;
}
