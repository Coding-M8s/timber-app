// Turns the lcov that `bun test --coverage` writes into the Istanbul coverage
// map (coverage-final.json) that Fallow reads for its CRAP scores:
//   bun scripts/lcov-to-istanbul.ts coverage/lcov.info
//   bun scripts/lcov-to-istanbul.ts shard-1/lcov.info shard-2/lcov.info shard-3/lcov.info shard-4/lcov.info shard-5/lcov.info
// Several files, such as one per CI shard, are merged by summing each line's
// hits. Bun's lcov counts hits per line only (DA); it names no functions and
// no branches, so only line hits are merged. Fallow matches an Istanbul
// function to its own by name, so the function entries come from Fallow's
// list of the functions it scores, and a function's hits are the most any of
// its lines has (Fallow scores from the lines; it does not read those hits).
// Paths in the map are relative to the repository root, so it holds on any
// machine.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Hits per line, by file path as the lcov wrote it. */
export type LineHits = Map<string, Map<number, number>>;

/** A function Fallow scores: its file relative to the root, and where it starts and how many lines it has. */
export interface FunctionSpan { path: string; name: string; line: number; col: number; lineCount: number }

interface Position { line: number; column: number }
interface Span { start: Position; end: Position }
interface FileCoverage {
	path: string;
	statementMap: Record<string, Span>;
	s: Record<string, number>;
	fnMap: Record<string, { name: string; decl: Span; loc: Span; line: number }>;
	f: Record<string, number>;
	branchMap: Record<string, never>;
	b: Record<string, never>;
}
export type IstanbulMap = Record<string, FileCoverage>;

/** Reads the line hits of lcov text. A record with no source file is an error, since it cannot be placed. */
export function parseLcov(text: string, into: LineHits = new Map()): LineHits {
	let lines: Map<number, number> | undefined;
	for (const raw of text.split("\n")) {
		const row = raw.trim();
		if (row.startsWith("SF:")) {
			const file = row.slice(3);
			lines = into.get(file) ?? new Map();
			into.set(file, lines);
		} else if (row.startsWith("DA:")) {
			if (lines === undefined) throw new Error(`An lcov line has no source file before it: ${row}`);
			const match = /^DA:(\d+),(\d+)(?:,.*)?$/u.exec(row);
			if (match === null) throw new Error(`An lcov line is not "DA:<line>,<hits>": ${row}`);
			const line = Number(match[1]);
			lines.set(line, (lines.get(line) ?? 0) + Number(match[2]));
		} else if (row === "end_of_record") lines = undefined;
	}
	return into;
}

/** The file's path relative to `root`, with forward slashes, or undefined for a file outside it. */
function underRoot(file: string, root: string): string | undefined {
	const path = relative(root, isAbsolute(file) ? file : resolve(root, file));
	if (path === "" || path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path)) return undefined;
	return path.split(sep).join("/");
}

// Bun counts whole lines, so a span ends past any column on its last line.
// Fallow reads columns as unsigned 32-bit numbers.
const LINE_END = 2 ** 31 - 1;

function lineSpan(start: Position, endLine: number): Span {
	return { start, end: { line: endLine, column: LINE_END } };
}

/** The Istanbul map of `hits`, keyed and pathed relative to `root`, with a function entry for each of `functions` in a covered file. */
export function toIstanbul(hits: LineHits, functions: readonly FunctionSpan[], root: string): IstanbulMap {
	const byFile = new Map<string, Map<number, number>>();
	for (const [file, lines] of hits) {
		const path = underRoot(file, root);
		if (path === undefined) continue;
		const merged = byFile.get(path) ?? new Map<number, number>();
		for (const [line, count] of lines) merged.set(line, (merged.get(line) ?? 0) + count);
		byFile.set(path, merged);
	}
	const map: IstanbulMap = {};
	for (const [path, lines] of [...byFile].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
		const file: FileCoverage = { path, statementMap: {}, s: {}, fnMap: {}, f: {}, branchMap: {}, b: {} };
		const sorted = [...lines].sort(([a], [b]) => a - b);
		sorted.forEach(([line, count], index) => {
			file.statementMap[index] = lineSpan({ line, column: 0 }, line);
			file.s[index] = count;
		});
		functions.filter(fn => fn.path === path).forEach((fn, index) => {
			const last = fn.line + Math.max(fn.lineCount, 1) - 1;
			const loc = lineSpan({ line: fn.line, column: fn.col }, last);
			file.fnMap[index] = { name: fn.name, decl: loc, loc, line: fn.line };
			file.f[index] = Math.max(0, ...sorted.filter(([line]) => line >= fn.line && line <= last).map(([, count]) => count));
		});
		map[path] = file;
	}
	return map;
}

interface FallowFinding { path: string; name: string; line: number; col: number; line_count: number }

/** Every function Fallow scores in the repository at `root`, from its own health report. */
export function fallowFunctions(root: string): FunctionSpan[] {
	// Every function's CRAP score is at least 1, so a limit of 1 reports them all.
	const run = Bun.spawnSync(
		[process.execPath, "x", "--no-install", "fallow", "health", "--complexity", "--max-crap", "1", "--report-only", "--format", "json", "--quiet"],
		{ cwd: root, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
	);
	if (run.exitCode !== 0) throw new Error(`fallow health exited with ${run.exitCode}: ${run.stderr.toString().trim()}`);
	return functionsInReport(JSON.parse(run.stdout.toString()) as unknown);
}

function isFinding(value: unknown): value is FallowFinding {
	const found = value as Partial<FallowFinding> | null;
	return typeof found?.path === "string" && typeof found.name === "string"
		&& [found.line, found.col, found.line_count].every(Number.isInteger);
}

/**
 * The functions of a `fallow health --format json` report. A function with a
 * suppression comment is left out of the report, and so keeps the estimate.
 * Fails on a report of another shape, so a Fallow upgrade that changes it
 * fails here rather than leaving every score estimated.
 */
export function functionsInReport(report: unknown): FunctionSpan[] {
	const findings = (report as { findings?: unknown } | null)?.findings;
	if (!Array.isArray(findings) || findings.length === 0 || !findings.every(isFinding))
		throw new Error("fallow health did not list the functions as expected; check the converter against this Fallow version.");
	return findings.map(found => ({ path: found.path, name: found.name, line: found.line, col: found.col, lineCount: found.line_count }));
}

/** Merges the lcov files at `inputs` into one Istanbul map at `output`. Fails on a missing or empty input. */
export function convert(inputs: readonly string[], output: string, root: string, functions: (root: string) => FunctionSpan[] = fallowFunctions): IstanbulMap {
	if (inputs.length === 0) throw new Error("Name at least one lcov file.");
	const hits: LineHits = new Map();
	for (const input of inputs) {
		const text = readFileSync(input, "utf8");
		if (!text.includes("SF:")) throw new Error(`${input} has no coverage records.`);
		parseLcov(text, hits);
	}
	const map = toIstanbul(hits, functions(root), root);
	if (Object.keys(map).length === 0) throw new Error(`None of the covered files is inside ${root}.`);
	mkdirSync(dirname(output), { recursive: true });
	writeFileSync(output, `${JSON.stringify(map)}\n`);
	return map;
}

if (import.meta.main) {
	const root = fileURLToPath(new URL("..", import.meta.url));
	try {
		const map = convert(process.argv.slice(2), join(root, "coverage", "coverage-final.json"), root);
		console.log(`Wrote coverage/coverage-final.json: ${Object.keys(map).length} files.`);
	} catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(1);
	}
}
