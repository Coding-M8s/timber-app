import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync } from "node:fs";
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
function killProcessesOf(run: string): void {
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
	const tests = spawn(process.execPath, ["test", ...args], {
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
		removeFolder(run);
		const ended = stopping ?? signal;
		process.exit(ended === null ? (code ?? 1) : 128 + osSignal(ended));
	});
}

/** A signal's number, for the exit code a shell gives a process it ended. */
function osSignal(signal: NodeJS.Signals): number {
	return { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 }[signal as string] ?? 1;
}

if (import.meta.main) main(process.argv.slice(2));
