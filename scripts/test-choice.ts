// What a short test run misses (issue 1505; docs/test-choice.md). Run by
// .github/workflows/test-choice.yml:
//   bun scripts/test-choice.ts collect --since 2026-11-16 --out cases.json
//   bun scripts/test-choice.ts score --cases cases.json --shard 1/16 --work <folder> --out results/1.json
//   bun scripts/test-choice.ts report --cases cases.json --shards 16 --out report.md results/*.json
// `collect` reads GITHUB_TOKEN and GITHUB_REPOSITORY. The seed of a sealed run
// is read from TEST_CHOICE_SEED.
import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { type Cases, collect } from "./test-choice/collect";
import { measureShard } from "./test-choice/measure";
import { type Results, joined, report } from "./test-choice/report";
import { TOOL_ROOT } from "./test-choice/run";
import { type Part, seal, seedFor, unseal } from "./test-choice/seed";

/** Write a file whole or not at all: a job can be stopped in the middle of saving its results. */
function write(path: string, text: string): void {
	mkdirSync(dirname(path), { recursive: true });
	writeFileSync(`${path}.tmp`, text);
	renameSync(`${path}.tmp`, path);
}

function need(value: string | undefined, name: string): string {
	if (!value) throw new Error(`Give ${name}.`);
	return value;
}

/** A whole number of at least `least`, so that a mistyped one does not quietly measure nothing. */
function count(value: string, name: string, least = 0): number {
	const number = Number(value);
	if (!Number.isInteger(number) || number < least) throw new Error(`${name} takes a whole number of at least ${least}, not ${value}.`);
	return number;
}

function partOf(value: string): Part {
	if (value !== "development" && value !== "sealed") throw new Error(`The part is development or sealed, not ${value}.`);
	return value;
}

const OPTIONS = {
	since: { type: "string", default: "2026-11-16" },
	out: { type: "string" },
	cases: { type: "string" },
	part: { type: "string", default: "development" },
	shard: { type: "string", default: "1/1" },
	shards: { type: "string", default: "1" },
	bugs: { type: "string", default: "200" },
	group: { type: "string", default: "12" },
	merged: { type: "string", default: "100" },
	minutes: { type: "string", default: "300" },
	choice: { type: "string", default: "" },
	work: { type: "string" },
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>["values"];

const readCases = (values: Values) => JSON.parse(readFileSync(need(values.cases, "--cases"), "utf8")) as Cases;

async function collectCases(values: Values): Promise<number> {
	const source = { repository: need(process.env.GITHUB_REPOSITORY, "GITHUB_REPOSITORY"), token: need(process.env.GITHUB_TOKEN, "GITHUB_TOKEN"), log: console.log };
	const cases = await collect(source, values.since);
	write(need(values.out, "--out"), JSON.stringify(cases));
	console.log(`${cases.merged.length} merged pull requests and ${cases.failed.length} failed runs. Left out: ${JSON.stringify(cases.excluded)}`);
	return 0;
}

async function score(values: Values): Promise<number> {
	const part = partOf(values.part);
	const seed = seedFor(part, process.env.TEST_CHOICE_SEED);
	const [index = 0, of = 0] = values.shard.split("/").map(Number);
	if (!(index >= 1 && index <= of)) throw new Error(`--shard takes <n>/<of>, not ${values.shard}.`);
	const out = need(values.out, "--out");
	const cases = readCases(values);
	const stored = (results: Results) => write(out, part === "sealed" ? seal(JSON.stringify(results), seed) : JSON.stringify(results));
	let last: Results = { choices: [], planted: [], past: [], merged: [], flaky: [], broken: [] };
	const shard = {
		source: TOOL_ROOT, work: need(values.work, "--work"), part, seed, index, count: of,
		bugs: count(values.bugs, "--bugs"), group: count(values.group, "--group", 1), merged: count(values.merged, "--merged"),
		choice: values.choice.trim() || null, minutes: count(values.minutes, "--minutes", 1),
	};
	try {
		await measureShard(cases, shard, results => { last = results; stored(results); }, console.log);
		return 0;
	} catch (error) {
		last.broken.push(`Shard ${index}: ${error instanceof Error ? error.message : String(error)}`);
		stored(last);
		// The message can name a case, which a sealed run keeps to its report.
		console.error(part === "sealed" ? "The shard stopped. Its sealed result file says why." : last.broken.at(-1));
		return 1;
	}
}

/**
 * The shards' results. One that cannot be read counts as a shard that left
 * none; when none can be, the reason is thrown, such as another seed.
 */
function readResults(files: string[], seed: string): Results[] {
	const read: Results[] = [];
	const failed: unknown[] = [];
	for (const file of files) {
		try {
			read.push(JSON.parse(unseal(readFileSync(file, "utf8"), seed)) as Results);
		} catch (error) {
			failed.push(error);
		}
	}
	if (read.length === 0 && failed.length > 0) throw failed[0];
	return read;
}

function writeReport(values: Values, files: string[]): number {
	const part = partOf(values.part);
	const seed = seedFor(part, process.env.TEST_CHOICE_SEED);
	const shards = readResults(files, seed);
	const text = report(joined(shards), readCases(values).excluded, { part, shards: count(values.shards, "--shards", 1), reported: shards.length });
	write(need(values.out, "--out"), text);
	const summary = process.env.GITHUB_STEP_SUMMARY;
	// GitHub takes at most a megabyte of one step.
	if (summary) appendFileSync(summary, Buffer.from(text).subarray(0, 1_000_000).toString());
	else console.log(text);
	return 0;
}

/** Run one command and answer its exit code. */
export async function testChoice(args: string[]): Promise<number> {
	const { values, positionals } = parseArgs({ args, options: OPTIONS, allowPositionals: true });
	const [command, ...rest] = positionals;
	if (command === "collect") return collectCases(values);
	if (command === "score") return score(values);
	if (command === "report") return writeReport(values, rest);
	throw new Error("Usage: bun scripts/test-choice.ts collect | score | report (docs/test-choice.md)");
}

if (import.meta.main) {
	process.exitCode = await testChoice(process.argv.slice(2)).catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : String(error));
		return 1;
	});
}
