// The checkouts the measurement tests in (issue 1505): a clone of this
// repository with bugs planted in it or a past change checked out, and a clean
// one without them.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeTimings, readTimings, testFiles } from "../test";
import { type Mutant, planted } from "./plant";
import { capture, cleanEnv, runTestFile } from "./run";
import type { Bench } from "./score";

export interface Checkout {
	dir: string;
	/** The environment tests and choosers run in, with the checkout's own programs on PATH. */
	env: Record<string, string>;
	/** The bun.lock the packages were installed for. */
	installed: string | null;
}

export function git(cwd: string, ...args: string[]): string {
	// A fetch that hangs would hold the script past its own deadline.
	const result = Bun.spawnSync(["git", ...args], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: cleanEnv(), timeout: 5 * 60_000 });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`);
	return result.stdout.toString().trim();
}

/** How often a step that downloads is tried, and the wait before the next try: a runner's network now and then refuses. */
const TRIES = 3;
const RETRY_MS = 2_000;

/** Do a step that downloads, again when it fails. */
export async function retried<T>(step: () => T | Promise<T>, waitMs = RETRY_MS, tries = TRIES): Promise<T> {
	try {
		return await step();
	} catch (error) {
		if (tries === 1) throw error;
	}
	await Bun.sleep(waitMs);
	return retried(step, waitMs, tries - 1);
}

/** A clone of the repository at `source`, fetching from where it does. */
export function createCheckout(source: string, dir: string): Checkout {
	git(source, "clone", "--quiet", "--no-checkout", source, dir);
	const origin = Bun.spawnSync(["git", "remote", "get-url", "origin"], { cwd: source, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	if (origin.exitCode === 0) git(dir, "remote", "set-url", "origin", origin.stdout.toString().trim());
	return { dir, env: cleanEnv(), installed: null };
}

/** Fetch a commit the clone lacks, such as one of a branch rebased since. */
async function fetchCommit(dir: string, sha: string): Promise<void> {
	const has = Bun.spawnSync(["git", "cat-file", "-e", `${sha}^{commit}`], { cwd: dir, stdin: "ignore", stdout: "ignore", stderr: "ignore" });
	if (has.exitCode !== 0) await retried(() => git(dir, "fetch", "--quiet", "origin", sha));
}

function restore(dir: string): void {
	git(dir, "reset", "--quiet", "--hard");
	git(dir, "clean", "--quiet", "-fd");
}

export async function switchTo(checkout: Checkout, sha: string): Promise<void> {
	await fetchCommit(checkout.dir, sha);
	restore(checkout.dir);
	git(checkout.dir, "checkout", "--quiet", "--force", "--detach", sha);
}

/** Check out `head` merged into `base`, as CI tests a pull request. */
export async function mergeInto(checkout: Checkout, base: string, head: string): Promise<void> {
	await switchTo(checkout, base);
	await fetchCommit(checkout.dir, head);
	git(checkout.dir, "-c", "user.name=test-choice", "-c", "user.email=test-choice@localhost", "-c", "commit.gpgsign=false", "merge", "--quiet", "--no-edit", "--no-verify", head);
}

/** Run a step of CI in the checkout, which must succeed. Each of them downloads. */
async function must(checkout: Checkout, command: string[], env = checkout.env): Promise<void> {
	await retried(async () => {
		const ran = await capture(command, { cwd: checkout.dir, env, limitMs: 10 * 60_000 });
		if (ran.code !== 0) throw new Error(`${command.slice(1).join(" ")} failed: ${ran.stderr.slice(-2000)}`);
	});
}

/**
 * What CI does before the tests, as far as the commit checked out has it:
 * its packages, its pinned Timber on PATH, and its pinned Chrome.
 */
export async function setUp(checkout: Checkout): Promise<void> {
	const { dir } = checkout;
	const lockFile = join(dir, "bun.lock");
	const lock = existsSync(lockFile) ? readFileSync(lockFile, "utf8") : null;
	if (lock !== checkout.installed) {
		// A failed install leaves the packages half changed, fit for no lock file.
		checkout.installed = null;
		await must(checkout, [process.execPath, "install", "--frozen-lockfile"]);
		checkout.installed = lock;
	}
	checkout.env = cleanEnv();
	const folder = mkdtempSync(join(tmpdir(), "test-choice-path-"));
	try {
		const path = join(folder, "path");
		writeFileSync(path, "");
		if (existsSync(join(dir, "scripts/fetch-timber.ts"))) await must(checkout, [process.execPath, "scripts/fetch-timber.ts", "--add-to-path"], { ...checkout.env, GITHUB_PATH: path });
		const added = readFileSync(path, "utf8").split("\n").filter(Boolean);
		if (added.length > 0) checkout.env.PATH = [...added, checkout.env.PATH].join(":");
		if (existsSync(join(dir, "scripts/fetch-chrome.ts"))) await must(checkout, [process.execPath, "scripts/fetch-chrome.ts"]);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** Plant exactly these bugs in the checkout; none restores it. */
export function plantIn(dir: string, bugs: Mutant[]): void {
	restore(dir);
	for (const path of new Set(bugs.map(bug => bug.path))) {
		const file = join(dir, path);
		writeFileSync(file, planted(readFileSync(file, "utf8"), bugs.filter(bug => bug.path === path)));
	}
}

/**
 * Each test file's usual duration in the checkout: what the checkout's own
 * tests/timings.json says, then the tool's, then the median.
 */
export function weightsOf(dir: string, toolRoot: string): Map<string, number> {
	const known = { ...readTimings(join(toolRoot, "tests/timings.json")), ...readTimings(join(dir, "tests/timings.json")) };
	return new Map(Object.entries(mergeTimings(known, testFiles(dir)).timings));
}

/** The time limit of one file's run: far over its usual time, so only a hang reaches it. */
const limitFor = (weight: number) => Math.max(120_000, weight * 5);

/** Tests run in `work`, and without the change in `clean`, once for each file. */
export function benchOf(work: Checkout, clean: Checkout, weight: (file: string) => number): Bench {
	const cleanRuns = new Map<string, Promise<string[]>>();
	const runIn = (checkout: Checkout, file: string) => runTestFile(checkout.dir, file, checkout.env, limitFor(weight(file)));
	return {
		plant: async bugs => plantIn(work.dir, bugs),
		run: file => runIn(work, file),
		runClean: file => {
			// A file the change adds has nothing to pass without it.
			if (!cleanRuns.has(file)) cleanRuns.set(file, existsSync(join(clean.dir, file)) ? runIn(clean, file) : Promise.resolve([]));
			return cleanRuns.get(file)!;
		},
	};
}
