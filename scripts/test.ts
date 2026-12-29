import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * `bun run test`: `bun test` with these arguments, in a temporary folder of
 * its own that is removed afterwards, with whatever the tests left in it.
 *
 * TMPDIR, TEMP, and TMP name the run's folder, so every `tmpdir()` of the
 * tests, and every process they start (Git, Chrome, stand-ins, shells), makes
 * its files there. `bun test` runs in a process group of its own, so the
 * processes it leaves running are stopped with it, and on Linux so are those
 * in another session that work in the folder, name it, or have it as TMPDIR. A run stopped by Ctrl+C,
 * SIGTERM, or SIGHUP is cleaned up at once. A run killed outright (SIGKILL)
 * cannot be, so each run first removes the folders of runs whose process is gone.
 *
 * The test workers of `bun test --parallel` are stopped without running any
 * exit handler, so this cannot be done from inside the tests.
 *
 * Given `--timings <file>`, `bun test` reads a copy in the run's folder
 * instead (issue 704): the durations of the file for the test files that
 * still exist, and for each test file it does not list, the median of those.
 * Bun balances only the files it has a duration for, so a new file is placed
 * in a shard like any other, and nobody edits the file by hand. With
 * `--update-timings`, the durations Bun measured are written back to the file.
 *
 * Given `--record <dir>`, the test files are not run as above: each is run on
 * its own and what it uses is recorded (scripts/record, docs/test-records.md).
 */

const PREFIX = "timber-app-test-";
const windows = process.platform === "win32";
/** How long the tests get to stop after a signal before they are killed. */
const STOP_WAIT = 5000;

/** The process that made a run folder, from its name `timber-app-test-<pid>-<random>`, or null for another name. */
export function runFolderOwner(name: string): number | null {
	const match = /^timber-app-test-(\d+)-[^-]+$/.exec(name);
	return match ? Number(match[1]) : null;
}

/** Whether a process with this pid is running. */
export function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
}

/** Remove a folder, and say so instead of throwing when it cannot be: a cleanup must not change the run's result. */
function removeFolder(folder: string): boolean {
	try {
		rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
		return true;
	} catch (error) {
		console.warn(`Could not remove ${folder}: ${String(error)}`);
		return false;
	}
}

/** Remove the run folders in `base` of runs whose process is gone, with the processes still in them. Anything else in `base` is left alone. */
export function removeAbandonedRuns(base: string, isAlive: (pid: number) => boolean = alive): string[] {
	const removed: string[] = [];
	for (const name of readdirSync(base)) {
		const owner = runFolderOwner(name);
		if (owner === null || isAlive(owner)) continue;
		killProcessesOf(join(base, name));
		if (removeFolder(join(base, name))) removed.push(name);
	}
	return removed;
}

/** Whether `path` is `folder` or inside it. */
const within = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

/** Whether a process belongs to the run with this folder: it works in it, names it in its arguments, or has it as TMPDIR. */
function belongsTo(pid: string, run: string, proc: string): boolean {
	try {
		if (within(readlinkSync(join(proc, pid, "cwd")), run)) return true;
		if (readFileSync(join(proc, pid, "cmdline"), "utf8").split("\0").some(part => part.includes(run))) return true;
		return readFileSync(join(proc, pid, "environ"), "utf8").split("\0").some(entry => entry.startsWith("TMPDIR=") && within(entry.slice(7), run));
	} catch {
		// Gone, or another user's.
		return false;
	}
}

/**
 * The processes of the run with this folder, found in /proc on Linux, where
 * no process group reaches them: a terminal's shell leads a session of its
 * own, and what it starts stays in that session. Empty elsewhere.
 */
export function processesOf(run: string, proc = "/proc"): number[] {
	if (process.platform !== "linux") return [];
	return readdirSync(proc)
		.filter(entry => /^\d+$/.test(entry) && Number(entry) !== process.pid && belongsTo(entry, run, proc))
		.map(Number);
}

/** Kill the processes of the run with this folder, a few rounds in case one started another meanwhile. */
export function killProcessesOf(run: string): void {
	for (let round = 0; round < 3; round += 1) {
		const left = processesOf(run);
		if (left.length === 0) return;
		for (const pid of left) {
			try {
				process.kill(pid, "SIGKILL");
			} catch {
				// Already gone.
			}
		}
		Bun.sleepSync(100);
	}
}

/** Bun's default test file names: `.test`, `_test`, `.spec`, or `_spec` before a JavaScript or TypeScript extension. */
export const TEST_FILE = /[._](test|spec)\.[cm]?[jt]sx?$/i;

/**
 * The test files under `root`, as forward-slash paths relative to it,
 * skipping node_modules, dot folders, links, and folders that cannot be read.
 * A file Bun runs that this misses only runs without a duration, as before.
 */
export function testFiles(root: string, folder = ""): string[] {
	const found: string[] = [];
	let entries;
	try {
		entries = readdirSync(join(root, folder), { withFileTypes: true });
	} catch {
		// Unreadable, or gone since it was listed.
		return found;
	}
	for (const entry of entries) {
		const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
		if (entry.isDirectory()) {
			if (entry.name !== "node_modules" && !entry.name.startsWith(".")) found.push(...testFiles(root, path));
		} else if (entry.isFile() && TEST_FILE.test(entry.name)) found.push(path);
	}
	return found.sort();
}

/** Each test file's duration in milliseconds, keyed by its path. */
export type Timings = Record<string, number>;

/** The middle of these durations, rounded, or null for none. */
export function median(durations: number[]): number | null {
	if (durations.length === 0) return null;
	const sorted = [...durations].sort((a, b) => a - b);
	const middle = Math.floor(sorted.length / 2);
	return sorted.length % 2 === 1 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/**
 * The durations `bun test` balances by: the known ones of these files as they
 * are, the median of those for a file with none, and none for a file that is
 * gone. `guessed` names the files given the median.
 */
export function mergeTimings(known: Timings, files: string[]): { timings: Timings; guessed: string[] } {
	const kept = files.filter(file => Object.hasOwn(known, file));
	const guess = median(kept.map(file => known[file]!));
	const guessed = guess === null ? [] : files.filter(file => !Object.hasOwn(known, file));
	const timings: Timings = {};
	for (const file of kept) timings[file] = known[file]!;
	for (const file of guessed) timings[file] = guess!;
	return { timings, guessed };
}

/**
 * The durations to keep from what `bun test --update-timings` wrote: all but
 * a guessed file's that still holds the guess, which Bun did not run but kept
 * from what it read. A measured duration equal to the guess is dropped too;
 * the file gets the median again on the next run.
 */
export function measuredTimings(written: Timings, guessed: string[], result: Timings): Timings {
	const measured: Timings = {};
	for (const [file, duration] of Object.entries(result)) {
		if (!(guessed.includes(file) && written[file] === duration)) measured[file] = duration;
	}
	return measured;
}

/** Read a timings file's durations, skipping any that is not a number: none when it does not exist, and an error naming it when it cannot be read. */
export function readTimings(path: string): Timings {
	if (!existsSync(path)) return {};
	let files: unknown;
	try {
		files = (JSON.parse(readFileSync(path, "utf8")) as { files?: unknown }).files;
	} catch (error) {
		throw new Error(`Could not read the timings in ${path}: ${String(error)}`);
	}
	if (typeof files !== "object" || files === null || Array.isArray(files)) throw new Error(`Could not read the timings in ${path}: it has no "files" object`);
	return Object.fromEntries(Object.entries(files).filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1])));
}

/** Write durations in the form `bun test` writes them. */
export function writeTimings(path: string, timings: Timings): void {
	writeFileSync(path, `${JSON.stringify({ version: 1, files: timings }, null, 2)}\n`);
}

/** Where the arguments name the first timings file: the argument holding its path and whether it is `--timings=<path>`. */
function timingsArgument(args: string[]): { index: number; inline: boolean } | null {
	for (const [index, arg] of args.entries()) {
		if (arg === "--timings" && index + 1 < args.length) return { index: index + 1, inline: false };
		if (arg.startsWith("--timings=")) return { index, inline: true };
	}
	return null;
}

/**
 * With `--timings <file>` in `args`, write the merged durations into the
 * run's folder and give `bun test` that copy instead. Returns the arguments
 * for `bun test` and what to do once it ends: with `--update-timings`, write
 * the durations it measured back to the file.
 */
export function prepareTimings(args: string[], run: string, root = process.cwd()): { args: string[]; finish: () => void } {
	const at = timingsArgument(args);
	if (at === null) return { args, finish: () => {} };
	const source = at.inline ? args[at.index]!.slice("--timings=".length) : args[at.index]!;
	const { timings, guessed } = mergeTimings(readTimings(source), testFiles(root));
	const copy = join(run, "timings.json");
	writeTimings(copy, timings);
	const written = readFileSync(copy, "utf8");
	const given = [...args];
	given[at.index] = at.inline ? `--timings=${copy}` : copy;
	const finish = () => {
		if (!args.includes("--update-timings") || !existsSync(copy)) return;
		const result = readFileSync(copy, "utf8");
		if (result !== written) writeTimings(source, measuredTimings(timings, guessed, readTimings(copy)));
	};
	return { args: given, finish };
}

/** Stop the tests and everything they started: their process group, or on Windows their process tree. */
function stopAll(tests: ChildProcess, signal: NodeJS.Signals): void {
	if (tests.pid === undefined) return;
	if (windows) {
		spawnSync("taskkill", ["/T", "/F", "/PID", String(tests.pid)], { stdio: "ignore" });
		return;
	}
	try {
		process.kill(-tests.pid, signal);
	} catch {
		// Nothing of the group is left.
	}
}

/** Run `bun test` with `args`, clean up, and exit as it did. */
function main(args: string[]): void {
	const base = tmpdir();
	removeAbandonedRuns(base);
	const run = mkdtempSync(join(base, `${PREFIX}${process.pid}-`));
	let timings: ReturnType<typeof prepareTimings>;
	try {
		timings = prepareTimings(args, run);
	} catch (error) {
		console.error((error as Error).message);
		removeFolder(run);
		process.exit(1);
	}
	const tests = spawn(process.execPath, ["test", ...timings.args], {
		stdio: "inherit",
		env: { ...process.env, TMPDIR: run, TEMP: run, TMP: run },
		detached: !windows,
	});
	let stopping: NodeJS.Signals | null = null;
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
		process.on(signal, () => {
			if (stopping !== null) return;
			stopping = signal;
			stopAll(tests, signal);
			setTimeout(() => stopAll(tests, "SIGKILL"), STOP_WAIT).unref();
		});
	}
	tests.once("exit", (code, signal) => {
		stopAll(tests, "SIGKILL");
		killProcessesOf(run);
		const ended = stopping ?? signal;
		if (ended === null) finishTimings(timings.finish);
		removeFolder(run);
		process.exit(ended === null ? (code ?? 1) : 128 + osSignal(ended));
	});
}

/** Write the measured durations back, and say so instead of throwing when that fails: it must not change the run's result. */
function finishTimings(finish: () => void): void {
	try {
		finish();
	} catch (error) {
		console.warn(`Could not write the measured timings: ${String(error)}`);
	}
}

/** A signal's number, for the exit code a shell gives a process it ended. */
function osSignal(signal: NodeJS.Signals): number {
	return { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 }[signal as string] ?? 1;
}

/** Hand a recording this project's test files and how long each takes. */
async function recordTests(args: string[]): Promise<void> {
	const { record } = await import("./record/run");
	const files = testFiles(process.cwd());
	await record(args, { files, durations: mergeTimings(readTimings("tests/timings.json"), files).timings });
}

if (import.meta.main) {
	const args = process.argv.slice(2);
	// Loaded only for a recording: a normal run reads no more than before.
	if (args.some(arg => arg === "--record" || arg.startsWith("--record="))) await recordTests(args);
	else main(args);
}
