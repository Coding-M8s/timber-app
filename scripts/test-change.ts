// `bun run test:change`: run the tests a change can break (issue 1509; docs/test-change.md). It compares the
// working tree with where the test map was recorded, picks test files by what the map says each uses, and runs
// them, the ones most likely to fail first.
//   bun run test:change            pick and run
//   bun run test:change --list     pick, and say why, running nothing
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { TestMap } from "./record/format";
import { mergeTimings, readTimings, testFiles } from "./test";
import { changesSince, git, haveCommit, treeOf } from "./test-change/git";
import { fetchMap, keptMap, readMap } from "./test-change/map";
import { type Choice, pick } from "./test-change/pick";
import { Project } from "./test-change/project";

const OPTIONS = {
	list: { type: "boolean", default: false },
	/** The picked files and nothing else, as scripts/test-choice.ts reads them. */
	paths: { type: "boolean", default: false },
	base: { type: "string", default: "origin/main" },
	map: { type: "string" },
	fetch: { type: "boolean", default: false },
	/** Take the map as describing `--base`, wherever it was recorded: for the measurement of past changes. */
	"as-recorded": { type: "boolean", default: false },
} as const;

type Values = ReturnType<typeof parseArgs<{ options: typeof OPTIONS }>>["values"];

export interface Chosen extends Choice {
	tests: string[];
	weight: (file: string) => number;
	/** What was compared, in a line. */
	compared: string;
}

function weights(root: string, tests: string[]): (file: string) => number {
	const { timings } = mergeTimings(readTimings(join(root, "tests/timings.json")), tests);
	return file => timings[file] ?? 2000;
}

/** The map to choose by, or why there is none. */
function mapFor(root: string, values: Values): TestMap | string {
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

export function choose(root: string, values: Values, platform: string = process.platform): Chosen {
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
	return { ...pick({ map, changes, project, tests, weight }), tests, weight, compared };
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

/** The arguments of `scripts/test.ts` that run a choice: the files in order, or all of them as `bun run test` does. */
export function testArguments(chosen: Chosen, extra: string[]): string[] {
	const run = ["--parallel=4", "--timeout=30000", ...extra];
	// Without --timings, which would start the slowest first: Bun takes the files in the order given.
	return chosen.everything !== null ? [...run, "--timings", "tests/timings.json"] : [...run, ...chosen.picked.map(({ file }) => `./${file}`)];
}

/** What is said before the tests run, or in place of them. */
function said(chosen: Chosen, list: boolean): string {
	if (list) return listing(chosen);
	const running = chosen.everything === null ? `Running ${chosen.picked.length} of ${chosen.tests.length} test files.` : `Every test runs: ${chosen.everything}.`;
	return [chosen.compared, running].filter(Boolean).join("\n");
}

export async function main(args: string[], cwd = process.cwd(), print: (line: string) => void = console.log): Promise<number> {
	const { values, positionals } = parseArgs({ args, options: OPTIONS, allowPositionals: true });
	const root = git(cwd, "rev-parse", "--show-toplevel").trim();
	const chosen = choose(root, values);
	if (values.paths) {
		for (const { file } of chosen.picked) print(file);
		return 0;
	}
	print(said(chosen, values.list));
	if (values.list || chosen.picked.length === 0) return 0;
	const tests = Bun.spawn([process.execPath, join(import.meta.dir, "test.ts"), ...testArguments(chosen, positionals)], { cwd: root, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
	return tests.exited;
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
