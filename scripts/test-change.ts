// `bun run test:change`: run the tests a change can break (issue 1509; docs/test-change.md). It compares the
// working tree with where the test map was recorded, picks test files by what the map says each uses, and runs
// them, the ones most likely to fail first. A file that passed already on this machine with everything it
// depends on as it is now is not run (issue 1510).
//   bun run test:change            pick and run
//   bun run test:change --quick    run the top of the list, 2 minutes of it (issue 1542)
//   bun run test:change --list     pick, and say why, running nothing
//   bun run test:change --fresh    run everything picked, reusing no result
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { TestMap } from "./record/format";
import { mergeTimings, readTimings, testFiles } from "./test";
import { changesSince, git, haveCommit, treeOf } from "./test-change/git";
import { fetchMap, keptMap, newerMap, readMap } from "./test-change/map";
import { type Choice, pick } from "./test-change/pick";
import { Project } from "./test-change/project";
import { branchTests, count, type Cut, quickCut, quickHead, quickTail, seconds, usual, withBranchTests } from "./test-change/quick";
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
	/** Stop at 2 minutes of usual test time. The branch's new and changed tests, counted from `--base`, all run. */
	quick: { type: "boolean", default: false },
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>["values"];

/** The options that change what is chosen. */
type Choosing = Omit<Values, "fresh" | "quick">;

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
	if (!values.fetch && typeof map !== "string") return newerMap(root, kept, map);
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

const REASONS = 3;

/** The choice and its reasons, as `--list` prints them; with `--quick`, in what it runs and what it leaves out. */
export function listing(chosen: Chosen, quick: Cut | null = null): string {
	const { everything, weight } = chosen;
	const head = [chosen.compared, `${chosen.picked.length} of ${chosen.tests.length} test files, ${seconds(usual(chosen.picked, weight))} of test time.`].filter(Boolean);
	if (everything !== null) head.push(`Every test ${quick ? "is picked" : "runs"}: ${everything}.`);
	const line = ({ file, reasons }: Choice["picked"][number]) => {
		const named = `${file} (${seconds(weight(file))})`;
		// The one reason every file has is said above.
		if (everything !== null) return named;
		const more = reasons.length > REASONS ? [`and ${reasons.length - REASONS} more reasons`] : [];
		return [named, ...[...reasons.slice(0, REASONS), ...more].map(reason => `    ${reason}`)].join("\n");
	};
	if (!quick) return [...head, ...(everything === null ? chosen.picked.map(line) : [])].join("\n");
	const group = (title: string, picked: Choice["picked"]) => [`${title}: ${count(picked)}, ${seconds(usual(picked, weight))}.`, ...picked.map(line)];
	return [...head, ...group("Run with --quick", quick.run), ...group("Left out by --quick", quick.left)].join("\n");
}

/** The arguments of `scripts/test.ts` that run a choice: `files` in order, or all of them as `bun run test` does. */
export function testArguments(chosen: Chosen, extra: string[], files = chosen.picked.map(({ file }) => file)): string[] {
	const run = ["--parallel=4", "--timeout=30000", ...extra];
	const whole = chosen.everything !== null && files.length === chosen.tests.length;
	// Without --timings, which would start the slowest first: Bun takes the files in the order given.
	return whole ? [...run, "--timings", "tests/timings.json"] : [...run, ...files.map(file => `./${file}`)];
}

/** A quick run: the list with every test of the branch in it, how it is cut, and a warning about the cut. */
function quickly(root: string, chosen: Chosen, base: string): { chosen: Chosen; cut: Cut; warning: string | null } {
	const { files, warning } = branchTests(root, base);
	const picked = withBranchTests(chosen.picked, files, chosen.tests);
	return { chosen: { ...chosen, picked }, cut: quickCut(picked, files, chosen.weight, warning === null), warning };
}

/** What is said before the tests run, or in place of them. */
function said(chosen: Chosen, list: boolean, quick: Cut | null): string {
	if (list) return listing(chosen, quick);
	const { everything } = chosen;
	if (quick) return [chosen.compared, everything === null ? "" : `Every test is picked: ${everything}.`, ...quickHead(quick, chosen.weight)].filter(Boolean).join("\n");
	const running = everything === null ? `Running ${chosen.picked.length} of ${chosen.tests.length} test files.` : `Every test runs: ${everything}.`;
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

/** Run what was chosen, but for what passed before, and answer the exit code. */
async function runChosen(root: string, chosen: Chosen, values: Values, extra: string[], around: Around, print: (line: string) => void): Promise<number> {
	if (chosen.picked.length === 0) return 0;
	const plan = reusePlan(root, chosen, values, extra, around, print);
	for (const line of plan ? reusing(plan) : []) print(line);
	if (values.list) return 0;
	const files = plan?.run ?? chosen.picked.map(({ file }) => file);
	// Given no file, bun test would run every one.
	return files.length === 0 ? 0 : runFiles(root, chosen, files, extra, plan, print);
}

/** Run the files, keep what passed, and say where a kept result was wrong. */
async function runFiles(root: string, chosen: Chosen, files: string[], extra: string[], plan: Plan | null, print: (line: string) => void): Promise<number> {
	const { code, report } = await runTests(root, testArguments(chosen, extra, files));
	const different = plan?.finish(code, report) ?? [];
	if (different.length > 0) print(difference(different));
	return code;
}

export async function main(args: string[], cwd = process.cwd(), print: (line: string) => void = console.log, around: Around = {}): Promise<number> {
	const { values, positionals } = parseArgs({ args, options: OPTIONS, allowPositionals: true });
	const root = git(cwd, "rev-parse", "--show-toplevel").trim();
	const whole = choose(root, values);
	const quick = values.quick ? quickly(root, whole, values.base) : null;
	const chosen = quick?.chosen ?? whole;
	const cut = quick?.cut ?? null;
	// What a quick run leaves out is neither run, nor taken as passed before, nor kept.
	const taken = cut ? { ...chosen, picked: cut.run } : chosen;
	// Apart from what is said, so that --paths stays a list of files.
	if (quick?.warning) console.warn(quick.warning);
	if (values.paths) {
		for (const { file } of taken.picked) print(file);
		return 0;
	}
	print(said(chosen, values.list, cut));
	const code = await runChosen(root, taken, values, positionals, around, print);
	if (cut && cut.left.length > 0 && !values.list) print(quickTail(cut.left, chosen.weight));
	return code;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
