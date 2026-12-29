// Running other programs for the measurement (issue 1505): one test file, and
// a choice of test files. Their output is always captured, never printed: it
// names the cases, which a sealed run must not.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { testFiles } from "../test";
import { WHOLE_FILE } from "./score";

/** The checkout this tool runs from, whatever checkout it tests. */
export const TOOL_ROOT = resolve(import.meta.dir, "../..");

/**
 * The environment for tests and choosers: without the seed, tokens, and what
 * a GitHub Actions step could use to write to the run, since they run code
 * with planted bugs and code of past changes. `CI` stays.
 */
export function cleanEnv(env: Record<string, string | undefined> = process.env): Record<string, string> {
	const kept = Object.entries(env).filter((entry): entry is [string, string] =>
		entry[1] !== undefined && !/^(TEST_CHOICE_|GITHUB_|ACTIONS_|RUNNER_|INPUT_)|TOKEN|SECRET/.test(entry[0]));
	return Object.fromEntries(kept);
}

export interface Ran { code: number | null; stdout: string; stderr: string; timedOut: boolean }

/** Run a command, with its output in files so that a program it leaves behind cannot hold the read open. */
export async function capture(command: string[], options: { cwd: string; env: Record<string, string>; limitMs: number }): Promise<Ran> {
	const folder = mkdtempSync(join(tmpdir(), "test-choice-"));
	const out = join(folder, "out");
	const err = join(folder, "err");
	try {
		const child = Bun.spawn(command, { cwd: options.cwd, env: options.env, stdin: "ignore", stdout: Bun.file(out), stderr: Bun.file(err) });
		let timedOut = false;
		let kill: ReturnType<typeof setTimeout> | undefined;
		const timer = setTimeout(() => {
			timedOut = true;
			// SIGTERM lets scripts/test.ts stop what the tests started.
			child.kill("SIGTERM");
			kill = setTimeout(() => child.kill("SIGKILL"), 15_000);
		}, options.limitMs);
		const code = await child.exited;
		clearTimeout(timer);
		clearTimeout(kill);
		const read = (path: string) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };
		return { code, stdout: read(out), stderr: read(err), timedOut };
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/**
 * The names of what failed in one test file's run. A file that did not load,
 * crashed, or ran out of time names no test, and fails as a whole. So does one
 * that ends its process with 0: Bun then never says how many tests it ran, and
 * in a run of many files it counts the crashed worker as a failure.
 */
export function failuresIn(output: string, code: number | null, timedOut: boolean): string[] {
	const names = new Set<string>();
	const plain = output.replace(/\x1b\[[0-9;]*m/g, "");
	for (const match of plain.matchAll(/^\(fail\) (.*?)(?: \[[\d.]+m?s\])?$/gm)) {
		names.add(match[1] === "(unnamed)" ? WHOLE_FILE : match[1]!);
	}
	const ended = code === 0 && /^Ran \d+ tests? across \d+ files?\./m.test(plain);
	if (timedOut || (!ended && names.size === 0)) names.add(WHOLE_FILE);
	return [...names];
}

/** Run one test file of the checkout at `cwd`, as `bun run test` would: the names of what failed. */
export async function runTestFile(cwd: string, file: string, env: Record<string, string>, limitMs: number): Promise<string[]> {
	const command = [process.execPath, join(TOOL_ROOT, "scripts/test.ts"), "--timeout=30000", `./${file}`];
	const ran = await capture(command, { cwd, env, limitMs });
	return failuresIn(`${ran.stdout}\n${ran.stderr}`, ran.code, ran.timedOut);
}

/**
 * The test files a choice picks for the change in the checkout at `cwd`
 * against `base`: the shell command runs there, with CHOICE_BASE the base
 * commit and CHOICE_TOOLS this tool's checkout, and prints a path a line.
 */
export async function choose(command: string, cwd: string, base: string, env: Record<string, string>, limitMs = 10 * 60_000): Promise<string[]> {
	const ran = await capture(["sh", "-c", command], { cwd, env: { ...env, CHOICE_BASE: base, CHOICE_TOOLS: TOOL_ROOT }, limitMs });
	if (ran.timedOut || ran.code !== 0) throw new Error(`The choice ${ran.timedOut ? "ran out of time" : `ended with ${ran.code}`}: ${ran.stderr.slice(-2000)}`);
	const known = new Set(testFiles(cwd));
	const picked = [...new Set(ran.stdout.split("\n").map(line => line.trim().replace(/^\.\//, "")).filter(Boolean))];
	const unknown = picked.filter(file => !known.has(file));
	if (unknown.length > 0) throw new Error(`The choice named what is no test file: ${unknown.slice(0, 5).join(", ")}`);
	return picked.sort();
}
