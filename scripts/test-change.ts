// `bun run test:change`: run the tests a change can break (issue 1509; docs/test-change.md). It compares the
// working tree with where the test map was recorded, picks test files by what the map says each uses, and runs
// them, the ones most likely to fail first. A file that passed already on this machine with everything it
// depends on as it is now is not run (issue 1510).
//   bun run test:change            pick and run
//   bun run test:change --list     pick, and say why, running nothing
//   bun run test:change --fresh    run everything picked, reusing no result
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { TestMap } from "./record/format";
import { mergeTimings, readTimings, testFiles } from "./test";
import { changesSince, git, haveCommit, treeOf } from "./test-change/git";
import { fetchMap, keptMap, readMap } from "./test-change/map";
import { type Choice, pick } from "./test-change/pick";
import { Project } from "./test-change/project";
import { type Machine, thisMachine } from "./test-reuse/machine";
import { noReuse, type Plan, planReuse } from "./test-reuse/reuse";
import { type Passed, storeFolder } from "./test-reuse/store";

const OPTIONS = {
	list: { type: "boolean", default: false },
	/** The picked files and nothing else, as scripts/test-choice.ts reads them. */
	paths: { type: "boolean", default: false },
	base: { type: "string", default: "origin/main" },
	map: { type: "string" },
	fetch: { type: "boolean", default: false },
	/** Take the map as describing `--base`, wherever it was recorded: for the measurement of past changes. */
	"as-recorded": { type: "boolean", default: false },
	/** Run every picked file, whatever passed before. */
	fresh: { type: "boolean", default: false },
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>["values"];

/** The options that change what is chosen. */
type Choosing = Omit<Values, "fresh">;

export interface Chosen extends Choice {
	tests: string[];
	weight: (file: string) => number;
	/** What was compared, in a line. */
	compared: string;
	/** The map the choice was made by. */
	map?: TestMap;
}

function weights(root: string, tests: string[]): (file: string) => number {
	const { timings } = mergeTimings(readTimings(join(root, "tests/timings.json")), tests);
	return file => timings[file] ?? 2000;
}

/** The map to choose by, or why there is none. */
function mapFor(root: string, values: Choosing): TestMap | string {
	const named = values.map ?? process.env.TIMBER_TEST_MAP;
	if (named) return readMap(named);
	const kept = keptMap(root);
	const map = readMap(kept);
	if (!values.fetch && typeof map !== "string") return map;
	const failed = fetchMap(root, kept);
	if (failed === null) return readMap(kept);
	return typeof map === "string" ? `${map}; ${failed}` : map;
}

/** Every test file, and why. */
function all(tests: string[], weight: (file: string) => number, reason: string): Chosen {
	const picked = tests.map(file => ({ file, tier: 3 as const, reasons: [reason] })).sort((a, b) => weight(a.file) - weight(b.file));
	return { everything: reason, picked, tests, weight, compared: "" };
}

export function choose(root: string, values: Choosing, platform: string = process.platform): Chosen {
	const tests = testFiles(root);
	const weight = weights(root, tests);
	if (platform !== "linux") return all(tests, weight, "records are made on Linux, and say nothing about another system");
	const map = mapFor(root, values);
	if (typeof map === "string") return all(tests, weight, map);
	if (!haveCommit(root, map.commit)) return all(tests, weight, `the commit the map was recorded at, ${map.commit}, is not here`);
	const from = values["as-recorded"] ? git(root, "rev-parse", "--verify", `${values.base}^{commit}`).trim() : map.commit;
	const changes = changesSince(root, from);
	const project = new Project(treeOf(root, from, map.commit, changes), changes.filter(change => change.status === "removed").map(change => change.path));
	const compared = `Map of ${map.commit.slice(0, 9)}; ${changes.length} files differ from ${values["as-recorded"] ? values.base : "it"}.`;
	return { ...pick({ map, changes, project, tests, weight }), tests, weight, compared, map };
}

const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;
const REASONS = 3;

/** The choice and its reasons, as `--list` prints them. */
export function listing(chosen: Chosen): string {
	const total = chosen.picked.reduce((sum, { file }) => sum + chosen.weight(file), 0);
	const head = [chosen.compared, `${chosen.picked.length} of ${chosen.tests.length} test files, ${seconds(total)} of test time.`].filter(Boolean);
	if (chosen.everything !== null) return [...head, `Every test runs: ${chosen.everything}.`].join("\n");
	const lines = chosen.picked.map(({ file, reasons }) => {
		const more = reasons.length > REASONS ? [`and ${reasons.length - REASONS} more reasons`] : [];
		return [`${file} (${seconds(chosen.weight(file))})`, ...[...reasons.slice(0, REASONS), ...more].map(reason => `    ${reason}`)].join("\n");
	});
	return [...head, ...lines].join("\n");
}

/** The arguments of `scripts/test.ts` that run a choice: `files` in order, or all of them as `bun run test` does. */
export function testArguments(chosen: Chosen, extra: string[], files = chosen.picked.map(({ file }) => file)): string[] {
	const run = ["--parallel=4", "--timeout=30000", ...extra];
	const whole = chosen.everything !== null && files.length === chosen.tests.length;
	// Without --timings, which would start the slowest first: Bun takes the files in the order given.
	return whole ? [...run, "--timings", "tests/timings.json"] : [...run, ...files.map(file => `./${file}`)];
}

/** What is said before the tests run, or in place of them. */
function said(chosen: Chosen, list: boolean): string {
	if (list) return listing(chosen);
	const running = chosen.everything === null ? `Running ${chosen.picked.length} of ${chosen.tests.length} test files.` : `Every test runs: ${chosen.everything}.`;
	return [chosen.compared, running].filter(Boolean).join("\n");
}

/** What a caller of `main` may put in place of this machine's own. */
export interface Around {
	machine?: Machine;
	/** Where passed results are kept. */
	results?: string;
	random?: () => number;
}

/** Why this run neither reuses nor keeps results, or null. */
function withoutReuse(chosen: Chosen, values: Values, extra: string[], machine: Machine): string | null {
	if (!chosen.map) return "there is no map";
	if (chosen.everything !== null) return "every test runs";
	if (values["as-recorded"]) return "--as-recorded is for measuring";
	// An argument for `bun test` may leave tests out, as -t does.
	if (extra.length > 0) return "arguments are passed to bun test";
	return noReuse(machine.env);
}

function reusePlan(root: string, chosen: Chosen, values: Values, extra: string[], around: Around, print: (line: string) => void): Plan | null {
	const machine = around.machine ?? thisMachine();
	if (withoutReuse(chosen, values, extra, machine) !== null) return null;
	const files = chosen.picked.map(({ file }) => file);
	try {
		return planReuse({ root, map: chosen.map!, files, fresh: values.fresh, folder: around.results ?? storeFolder(), machine, random: around.random, warn: print });
	} catch (error) {
		print(`No result is reused: ${String(error)}`);
		return null;
	}
}

const passedAt = ({ test, at, worktree }: Passed): string => `${test}, passed ${at} in ${worktree}`;

/** What is reused and what is checked, before the run. */
function reusing(plan: Plan): string[] {
	if (plan.reused.length + plan.sampled.length === 0) return [];
	return [
		`Not run, passed before with the same files, programs, and settings: ${plan.reused.length}.`,
		...plan.reused.map(passed => `    ${passedAt(passed)}`),
		...(plan.sampled.length > 0 ? [`Run anyway to check the kept result: ${plan.sampled.join(", ")}`] : []),
	];
}

function difference(different: Passed[]): string {
	const bar = "!".repeat(72);
	return [
		bar,
		"A KEPT RESULT WAS WRONG: these failed, though they passed before with the same key.",
		...different.map(passed => `    ${passedAt(passed)} (key ${passed.key.slice(0, 12)})`),
		"Their results are removed. Either the test is flaky, or a key misses something: then run",
		"with --fresh, and file an issue with these lines.",
		bar,
	].join("\n");
}

/** Run the files, and answer the exit code and the JUnit report, or null when there is none. */
async function runTests(root: string, args: string[]): Promise<{ code: number; report: string | null }> {
	const folder = mkdtempSync(join(tmpdir(), "test-change-"));
	const report = join(folder, "junit.xml");
	try {
		const tests = Bun.spawn([process.execPath, join(import.meta.dir, "test.ts"), ...args, "--reporter=junit", `--reporter-outfile=${report}`], { cwd: root, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
		const code = await tests.exited;
		return { code, report: existsSync(report) ? readFileSync(report, "utf8") : null };
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

export async function main(args: string[], cwd = process.cwd(), print: (line: string) => void = console.log, around: Around = {}): Promise<number> {
	const { values, positionals } = parseArgs({ args, options: OPTIONS, allowPositionals: true });
	const root = git(cwd, "rev-parse", "--show-toplevel").trim();
	const chosen = choose(root, values);
	if (values.paths) {
		for (const { file } of chosen.picked) print(file);
		return 0;
	}
	print(said(chosen, values.list));
	if (chosen.picked.length === 0) return 0;
	const plan = reusePlan(root, chosen, values, positionals, around, print);
	for (const line of plan ? reusing(plan) : []) print(line);
	if (values.list) return 0;
	const files = plan?.run ?? chosen.picked.map(({ file }) => file);
	// Given no file, bun test would run every one.
	if (files.length === 0) return 0;
	const { code, report } = await runTests(root, testArguments(chosen, positionals, files));
	const different = plan?.finish(code, report) ?? [];
	if (different.length > 0) print(difference(different));
	return code;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
