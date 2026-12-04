import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * `bun run test`: `bun test` with these arguments, in a temporary folder of
 * its own that is removed afterwards, with whatever the tests left in it.
 *
 * TMPDIR, TEMP, and TMP name the run's folder, so every `tmpdir()` of the
 * tests, and every process they start (Git, Chrome, stand-ins, shells), makes
 * its files there. `bun test` runs in a process group of its own, so the
 * processes it leaves running are stopped with it. A run stopped by Ctrl+C,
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

/** Remove the run folders in `base` of runs whose process is gone. Anything else in `base` is left alone. */
export function removeAbandonedRuns(base: string, isAlive: (pid: number) => boolean = alive): string[] {
	const removed: string[] = [];
	for (const name of readdirSync(base)) {
		const owner = runFolderOwner(name);
		if (owner === null || isAlive(owner)) continue;
		rmSync(join(base, name), { recursive: true, force: true, maxRetries: 3 });
		removed.push(name);
	}
	return removed;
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
		rmSync(run, { recursive: true, force: true, maxRetries: 3 });
		const ended = stopping ?? signal;
		process.exit(ended === null ? (code ?? 1) : 128 + osSignal(ended));
	});
}

/** A signal's number, for the exit code a shell gives a process it ended. */
function osSignal(signal: NodeJS.Signals): number {
	return { SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 }[signal as string] ?? 1;
}

if (import.meta.main) main(process.argv.slice(2));
