// `bun run test:record <dir> [--shard=i/n] [--jobs=n] [test files...]`: runs each test file on its own under strace,
// with the sources instrumented, and writes what each used to <dir>/map.json (docs/test-records.md). Linux only.
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fetchedChrome } from "../../tests/support/pinned-chrome";
import { filesUnder } from "../../tests/support/build-cache";
import { MAP_VERSION, mergeMaps, summarize, unite, withMissing, type BuildRecord, type TestMap, type TestRecord } from "./format";
import { instrument, isSource } from "./functions";
import { JOURNAL_VARIABLE, readJournal, RECORD_VARIABLE, ROOT_VARIABLE } from "./journal";
import { makeBuildRecord, makeRecord, type Places } from "./record";
import { runEvents, TRACE_ARGS, type TraceEvent } from "./trace";
import type { BuildNotes } from "./vite";

/** How long a test gets while recorded, where strace slows it. */
const TEST_TIMEOUT = 90_000;
/** How long a whole test file gets before it is stopped: strace waits for every process the test left. */
const FILE_TIMEOUT = 15 * 60_000;
const BUILD_NAMES = ["pages", "phone-page"];

const root = resolve(import.meta.dirname, "../..");

/** The project's test files and how long each takes, from scripts/test.ts, which reads them. */
export interface Suite {
	files: string[];
	durations: Record<string, number>;
}

interface Options {
	out: string;
	shard: { index: number; count: number };
	jobs: number;
	files: string[];
}

export function parseOptions(args: string[]): Options {
	const options: Options = { out: "", shard: { index: 1, count: 1 }, jobs: 4, files: [] };
	for (let at = 0; at < args.length; at += 1) {
		const arg = args[at]!;
		const shard = /^--shard=(\d+)\/(\d+)$/.exec(arg);
		const jobs = /^--jobs=([1-9]\d*)$/.exec(arg);
		if (arg === "--record") options.out = args[++at] ?? "";
		else if (arg.startsWith("--record=")) options.out = arg.slice("--record=".length);
		else if (shard) options.shard = { index: Number(shard[1]), count: Number(shard[2]) };
		else if (jobs) options.jobs = Number(jobs[1]);
		else if (arg.startsWith("-")) throw new Error(`A recording takes no option ${arg}.`);
		else options.files.push(relative(root, resolve(arg)));
	}
	if (!options.out) throw new Error("Name the folder to record into: --record <dir>.");
	if (options.shard.index < 1 || options.shard.index > options.shard.count) throw new Error("--shard=i/n takes i from 1 to n.");
	return options;
}

/** This shard's test files, the longest first, each shard given about as much time as the others. */
export function shardOf({ files, durations }: Suite, shard: { index: number; count: number }): string[] {
	const shards = Array.from({ length: shard.count }, () => ({ time: 0, files: [] as string[] }));
	for (const file of [...files].sort((a, b) => (durations[b] ?? 0) - (durations[a] ?? 0) || (a < b ? -1 : 1))) {
		const lightest = shards.reduce((best, each) => (each.time < best.time ? each : best));
		lightest.time += (durations[file] ?? 0) + 1;
		lightest.files.push(file);
	}
	return shards[shard.index - 1]!.files;
}

const firstLine = (command: string[]): string => {
	const run = spawnSync(command[0]!, command.slice(1), { encoding: "utf8" });
	return run.status === 0 ? run.stdout.trim().split("\n")[0]! : "";
};

/** The programs the tests need, and the ones missing: without them a test skips what it would have used. */
function programs(): { versions: Record<string, string>; missing: string[] } {
	const chrome = process.env.CHROME_BIN || ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "chrome"].map(name => Bun.which(name)).find(found => found !== null);
	const pinned = fetchedChrome();
	const found: Record<string, string> = {
		bun: Bun.version,
		git: firstLine(["git", "--version"]),
		timber: Bun.which("timber") ? firstLine(["timber", "--version"]) : "",
		chrome: chrome ? firstLine([chrome, "--version"]) : "",
		"chrome-pinned": pinned ? firstLine([pinned, "--version"]) : "",
	};
	return {
		versions: Object.fromEntries(Object.entries(found).filter(([, version]) => version !== "")),
		missing: Object.keys(found).filter(name => found[name] === ""),
	};
}

/** Instrumented copies of the sources, for Bun to load instead. Returns the files Bun then does not open itself. */
function writeMirror(mirror: string): Set<string> {
	const mirrored = new Set<string>();
	for (const path of filesUnder(join(root, "src"))) {
		const file = relative(root, path);
		// A style sheet needs no copy: the preload answers it.
		if (file.endsWith(".css")) mirrored.add(file);
		const code = isSource(file) ? instrument(readFileSync(path, "utf8"), file)?.code : undefined;
		if (code === undefined) continue;
		mkdirSync(dirname(join(mirror, file)), { recursive: true });
		writeFileSync(join(mirror, file), code);
		mirrored.add(file);
	}
	return mirrored;
}

/** The traces strace left in `folder`, by process or thread id. */
function readTraces(folder: string): Map<number, string> {
	const names = readdirSync(folder).filter(name => name.startsWith("trace."));
	return new Map(names.map(name => [Number(name.slice("trace.".length)), readFileSync(join(folder, name), "utf8")]));
}

interface Traced {
	status: number | null;
	ended: boolean;
}

/** Run a command of Bun's under strace, its output into `folder`, and say how it ended. */
function traced(args: string[], folder: string, env: Record<string, string>): Promise<Traced> {
	mkdirSync(folder, { recursive: true });
	const log = Bun.file(join(folder, "output.log")).writer();
	const child = spawn("strace", [...TRACE_ARGS, "-o", join(folder, "trace"), process.execPath, ...args], {
		cwd: root, env: { ...process.env, ...env }, detached: true, stdio: ["ignore", "pipe", "pipe"],
	});
	child.stdout.on("data", chunk => log.write(chunk));
	child.stderr.on("data", chunk => log.write(chunk));
	return new Promise(done => {
		let ended = true;
		const timer = setTimeout(() => {
			ended = false;
			try {
				process.kill(-child.pid!, "SIGKILL");
			} catch {
				// Already gone.
			}
		}, FILE_TIMEOUT);
		child.once("close", status => {
			clearTimeout(timer);
			void Promise.resolve(log.end()).then(() => done({ status, ended }));
		});
	});
}

interface Run {
	work: string;
	places: Places;
	missing: string[];
}

const toldBy = (journal: ReturnType<typeof readJournal>): Set<number> => new Set(journal.flatMap(entry => (entry[0] === "told" ? [entry[1]] : [])));

const recordEnvironment = (work: string): Record<string, string> => ({
	BUN_INSPECT_PRELOAD: join(root, "scripts/record/preload.ts"),
	[RECORD_VARIABLE]: work,
	[ROOT_VARIABLE]: root,
});

/** Build one of the test pages' builds, and record what it read. */
async function recordBuild(run: Run, name: string): Promise<BuildRecord> {
	const folder = join(run.work, "trace", name);
	// With a journal, so that the build tells its own listings, as a test does.
	const journal = join(folder, "journal");
	const result = await traced(["scripts/record/prebuild.ts", name], folder, { ...recordEnvironment(run.work), [JOURNAL_VARIABLE]: journal });
	if (result.status !== 0) throw new Error(`The ${name} build failed:\n${readFileSync(join(folder, "output.log"), "utf8").slice(-3000)}`);
	const notes = JSON.parse(readFileSync(join(run.work, "builds", `${name}.json`), "utf8")) as BuildNotes;
	const entries = readJournal(journal);
	const events: TraceEvent[] = runEvents(readTraces(folder), root, toldBy(entries));
	return makeBuildRecord(events, entries, new Set(notes.instrumented), run.places);
}

/** The names of the tests a JUnit report says were skipped. */
export function skippedTests(report: string): string[] {
	const named = { quot: "\"", apos: "'", lt: "<", gt: ">", amp: "&" };
	return [...report.matchAll(/<testcase name="([^"]*)"[^>]*?(?<!\/)>\s*<skipped/g)]
		.map(match => match[1]!.replace(/&(quot|apos|lt|gt|amp);/g, (_, name: keyof typeof named) => named[name]));
}

/** One run of a test file: what it used, and whether it passed. */
async function runOnce(run: Run, test: string, folder: string): Promise<{ record: TestRecord; failure: string | null }> {
	const journal = join(folder, "journal");
	const report = join(folder, "junit.xml");
	const args = ["scripts/test.ts", `./${test}`, `--timeout=${TEST_TIMEOUT}`, "--reporter=junit", `--reporter-outfile=${report}`];
	const result = await traced(args, folder, { ...recordEnvironment(run.work), [JOURNAL_VARIABLE]: journal });
	const entries = readJournal(journal);
	const record = makeRecord(runEvents(readTraces(folder), root, toldBy(entries)), entries, run.places);
	const skipped = existsSync(report) ? skippedTests(readFileSync(report, "utf8")) : [];
	if (skipped.length > 0) record.skipped = [...new Set(skipped)].sort();
	if (skipped.length > 0 && run.missing.length > 0) record.unknown = [...record.unknown ?? [], `tests were skipped where ${run.missing.join(", ")} is missing`];
	const failure = !result.ended ? "did not end" : result.status !== 0 ? "did not pass while recorded" : null;
	return { record, failure };
}

/** Record a test file, once more when it fails: strace slows it, and a second try often passes. */
async function recordTest(run: Run, test: string, index: number, out: string): Promise<TestRecord> {
	const folder = join(run.work, "tests", String(index));
	let { record, failure } = await runOnce(run, test, join(folder, "first"));
	if (failure !== null) {
		const second = await runOnce(run, test, join(folder, "second"));
		record = unite(record, second.record);
		failure = second.failure;
		if (failure !== null) cpSync(join(folder, "second", "output.log"), join(out, "logs", `${test.replace(/\//g, "_")}.log`));
	}
	rmSync(folder, { recursive: true, force: true });
	if (failure !== null) record.unknown = [...new Set([...record.unknown ?? [], failure])].sort();
	return record;
}

/** The function ranges of each file a record names, each file parsed once. */
function sourceTables(): (tests: Record<string, TestRecord>) => TestMap["source"] {
	const known = new Map<string, TestMap["source"][string]>();
	const functionsOf = (file: string) => {
		let functions = known.get(file);
		if (!functions) known.set(file, functions = instrument(readFileSync(join(root, file), "utf8"), file)!.functions);
		return functions;
	};
	return tests => {
		const files = new Set(Object.values(tests).flatMap(record => Object.keys(record.ran ?? {})));
		return Object.fromEntries([...files].sort().map(file => [file, functionsOf(file)]));
	};
}

function commit(): string {
	const head = firstLine(["git", "-C", root, "rev-parse", "HEAD"]);
	const changed = spawnSync("git", ["-C", root, "status", "--porcelain"], { encoding: "utf8" }).stdout.trim() !== "";
	return changed ? `${head}-changed` : head;
}

function placesOf(work: string, mirrored: Set<string>): Places {
	const gitFolder = firstLine(["git", "-C", root, "rev-parse", "--path-format=absolute", "--git-common-dir"]);
	return {
		root,
		home: realpathSync(homedir()),
		temporary: [...new Set([work, realpathSync(tmpdir()), "/tmp", "/dev/shm"])],
		gitFolders: gitFolder ? [gitFolder] : [],
		mirrored,
		isFolder: path => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true,
		pinnedChrome: fetchedChrome(),
	};
}

function preflight(): void {
	if (process.platform !== "linux") throw new Error("A recording needs strace, so it runs on Linux only.");
	if (!Bun.which("strace")) throw new Error("A recording needs strace: install it (apt-get install strace).");
	if (process.env.TIMBER_APP_TEST_BROWSER === "webkit") throw new Error("A recording follows Chrome, not WebKit.");
}

/** Run `count` of `work` at a time over `items`. */
async function inTurns<Item>(items: Item[], count: number, work: (item: Item, index: number) => Promise<void>): Promise<void> {
	let next = 0;
	await Promise.all(Array.from({ length: Math.min(count, items.length) }, async () => {
		for (let at = next++; at < items.length; at = next++) await work(items[at]!, at);
	}));
}

/** Record the test files `args` name, or all of this shard, and write the map. */
export async function record(args: string[], suite: Suite): Promise<void> {
	preflight();
	const options = parseOptions(args);
	const out = resolve(options.out);
	const work = realpathSync(mkdtempSync(join(tmpdir(), "timber-record-")));
	try {
		mkdirSync(join(out, "logs"), { recursive: true });
		const files = options.files.length > 0 ? options.files : shardOf(suite, options.shard);
		const { versions, missing } = programs();
		if (missing.length > 0) console.warn(`Missing: ${missing.join(", ")}. Test files that skip tests are recorded as unknown.`);
		const run: Run = { work, missing, places: placesOf(work, writeMirror(join(work, "mirror"))) };
		const builds: Record<string, BuildRecord> = {};
		for (const name of BUILD_NAMES) builds[name] = await recordBuild(run, name);
		const tests: Record<string, TestRecord> = {};
		const times: Record<string, number> = {};
		const table = sourceTables();
		const made = { version: MAP_VERSION, commit: commit(), platform: process.platform, versions, builds };
		// Written as the files finish, so that a shard that is stopped keeps what it recorded.
		const write = (): TestMap => {
			const map = withMissing(mergeMaps([{ ...made, source: table(tests), tests }]), files);
			writeFileSync(join(out, "map.json"), JSON.stringify(map));
			writeFileSync(join(out, "times.json"), JSON.stringify(times, null, 1));
			return map;
		};
		await inTurns(files, options.jobs, async (test, index) => {
			const started = performance.now();
			tests[test] = await recordTest(run, test, index, out);
			times[test] = Math.round(performance.now() - started);
			console.log(`${Object.keys(times).length}/${files.length} ${test} ${times[test]}ms ${tests[test]!.unknown?.join("; ") ?? ""}`);
			write();
		});
		console.log(JSON.stringify(summarize(write()), null, 2));
	} finally {
		rmSync(work, { recursive: true, force: true });
	}
}
