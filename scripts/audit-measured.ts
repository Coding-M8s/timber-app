// `bun run check:audit`: Fallow's audit of the change against origin/main with
// measured coverage, as CI runs it, instead of the estimate (issue 1269).
// Runs the test files that import what the change touched (`bun test
// --changed`), turns their lcov into the map Fallow reads, and audits with it.
// Browser tests are left out: Fallow cannot see the page code they run in
// Chrome, and they are the slowest. The coverage goes to a temporary folder,
// so an old one is never read and none is left in the working tree.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { convert, type FunctionSpan } from "./lcov-to-istanbul";

export interface Steps {
	/** Runs a command in the repository and returns its exit code, or null when a signal stopped the run. */
	run: (command: string[]) => Promise<number | null>;
	/** The functions Fallow scores, for the converter. Fallow is asked when left out. */
	functions?: (root: string) => FunctionSpan[];
	log: (line: string) => void;
}

/** The files whose functions Fallow scores. A change to none of them needs no tests. */
const SOURCE = /\.[cm]?[jt]sx?$/u;

function git(root: string, ...args: string[]): string {
	const result = Bun.spawnSync(["git", ...args], { cwd: root, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString().trim()}`);
	return result.stdout.toString();
}

/** Where the branch left origin/main. */
function mergeBase(root: string): string {
	try {
		return git(root, "merge-base", "origin/main", "HEAD").trim();
	} catch (error) {
		throw new Error(`Found no commit shared with origin/main to compare the change with; fetch origin main first. ${(error as Error).message}`);
	}
}

/** The files that differ from `base`, committed or not, and the untracked ones. */
function changedFiles(root: string, base: string): string[] {
	const tracked = git(root, "diff", "--name-only", "--no-renames", "-z", base, "--");
	const untracked = git(root, "ls-files", "--others", "--exclude-standard", "-z");
	return `${tracked}${untracked}`.split("\0").filter(Boolean);
}

/** Runs the test files related to the change and writes their coverage to `map`. Returns the tests' exit code. */
async function measure(root: string, base: string, folder: string, map: string, steps: Steps): Promise<number | null> {
	const code = await steps.run([
		process.execPath, "run", "test", `--changed=${base}`, "--path-ignore-patterns=**/*-browser.test.ts",
		"--coverage", "--coverage-reporter=lcov", `--coverage-dir=${folder}`,
	]);
	if (code === null) return null;
	const lcov = join(folder, "lcov.info");
	if (existsSync(lcov) && readFileSync(lcov, "utf8").includes("SF:")) convert([lcov], map, root, steps.functions);
	else steps.log("check:audit: the related tests wrote no coverage, so Fallow estimates it and can pass where CI fails.");
	return code;
}

/** What to say after a failure, so that a finding the tests here could not clear has a way out. */
function explain(tests: number, audit: number, log: Steps["log"]): void {
	if (tests !== 0) log("check:audit: the related tests failed (above). Coverage from a failed run can be short, so a CRAP finding may be a result of it.");
	else if (audit === 1) {
		log("check:audit: coverage came only from the test files related to the change, browser tests left out,");
		log("check:audit: so a function that only other tests run may be reported. To check with every test:");
		log("check:audit: bun run coverage, then bun run check:fallow. If that passes, git push --no-verify.");
	}
}

/**
 * Audits the change in the repository at `root` with the coverage its related
 * tests measure. Returns the exit code: the audit's, or 1 when only the tests
 * failed or the run was stopped.
 */
export async function auditMeasured(root: string, steps: Steps): Promise<number> {
	const base = mergeBase(root);
	const source = changedFiles(root, base).some(file => SOURCE.test(file));
	const folder = mkdtempSync(join(tmpdir(), "timber-app-audit-"));
	try {
		// Named even when empty, so that Fallow never reads an old coverage/ instead.
		const map = join(folder, "coverage-final.json");
		writeFileSync(map, "{}\n");
		const tests = source ? await measure(root, base, folder, map, steps) : 0;
		if (tests === null) return 1;
		const audit = await steps.run([process.execPath, "x", "--no-install", "fallow", "audit", "--base", "origin/main", "--coverage", map]);
		if (audit === null) return 1;
		explain(tests, audit, steps.log);
		return audit !== 0 ? audit : Math.min(tests, 1);
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/**
 * Runs the audit of this checkout. Ctrl+C, SIGTERM, or SIGHUP stops the
 * running command and lets the temporary folder be removed.
 */
async function main(): Promise<void> {
	const root = fileURLToPath(new URL("..", import.meta.url));
	let stopped: NodeJS.Signals | null = null;
	let child: Bun.Subprocess | null = null;
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
		process.on(signal, () => {
			stopped = signal;
			child?.kill(signal);
		});
	}
	const run = async (command: string[]) => {
		if (stopped !== null) return null;
		child = Bun.spawn(command, { cwd: root, stdin: "ignore", stdout: "inherit", stderr: "inherit" });
		const code = await child.exited;
		return stopped === null ? code : null;
	};
	const code = await auditMeasured(root, { run, log: line => console.error(line) });
	process.exit(stopped === null ? code : 128 + constants.signals[stopped as NodeJS.Signals]);
}

if (import.meta.main) {
	main().catch((error: unknown) => {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	});
}
