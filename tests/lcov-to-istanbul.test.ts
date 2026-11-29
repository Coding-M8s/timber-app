import { afterEach, beforeEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { convert, fallowFunctions, functionsInReport, parseLcov, toIstanbul, type FunctionSpan } from "../scripts/lcov-to-istanbul";

const repository = fileURLToPath(new URL("..", import.meta.url));
let folder: string;

beforeEach(() => {
	folder = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-lcov-")));
});
afterEach(() => {
	rmSync(folder, { recursive: true, force: true });
});

/** lcov as `bun test --coverage --coverage-reporter=lcov` writes it: lines only. */
function lcov(file: string, lines: Record<number, number>): string {
	const rows = Object.entries(lines).map(([line, hits]) => `DA:${line},${hits}`);
	const hit = Object.values(lines).filter(hits => hits > 0).length;
	return ["TN:", `SF:${file}`, "FNF:0", "FNH:0", ...rows, `LF:${rows.length}`, `LH:${hit}`, "end_of_record", ""].join("\n");
}

function write(name: string, text: string): string {
	const path = join(folder, name);
	writeFileSync(path, text);
	return path;
}

const none = (): FunctionSpan[] => [];

test("two shards that cover the same file are merged by summing each line's hits", () => {
	const first = write("shard-1.info", lcov("src/shared/a.ts", { 1: 1, 2: 0, 3: 4 }));
	const second = write("shard-2.info", lcov("src/shared/a.ts", { 2: 3, 3: 1, 9: 0 }) + lcov("src/shared/b.ts", { 5: 2 }));
	const map = convert([first, second], join(folder, "out", "coverage-final.json"), folder, none);

	expect(Object.keys(map)).toEqual(["src/shared/a.ts", "src/shared/b.ts"]);
	const a = map["src/shared/a.ts"]!;
	expect(Object.values(a.statementMap).map(span => span.start.line)).toEqual([1, 2, 3, 9]);
	expect(a.s).toEqual({ 0: 1, 1: 3, 2: 5, 3: 0 });
	expect(map["src/shared/b.ts"]!.s).toEqual({ 0: 2 });
	// What was written is what was returned.
	expect(JSON.parse(readFileSync(join(folder, "out", "coverage-final.json"), "utf8"))).toEqual(map);
});

test("paths are relative to the repository root, however the lcov spelled them, and a file outside it is left out", () => {
	const hits = parseLcov(
		lcov("..notes/x.ts", { 1: 1 })
		+ lcov("src/bun/git.ts", { 1: 1 })
		+ lcov(join(folder, "src", "bun", "git.ts"), { 1: 2, 2: 1 })
		+ lcov("./scripts/x.ts", { 4: 1 })
		+ lcov(join(tmpdir(), "elsewhere.ts"), { 1: 1 })
		+ lcov("../outside.ts", { 1: 1 }),
	);
	const map = toIstanbul(hits, [], folder);
	expect(Object.keys(map)).toEqual(["..notes/x.ts", "scripts/x.ts", "src/bun/git.ts"]);
	expect(map["src/bun/git.ts"]!.path).toBe("src/bun/git.ts");
	expect(map["src/bun/git.ts"]!.s).toEqual({ 0: 3, 1: 1 });
});

test("each function in a covered file gets an entry with Fallow's name and lines, hit as often as its busiest line", () => {
	const hits = parseLcov(lcov("src/a.ts", { 2: 5, 3: 2, 4: 0, 8: 0, 9: 0 }));
	const functions: FunctionSpan[] = [
		{ path: "src/a.ts", name: "parse", line: 2, col: 7, lineCount: 3 },
		{ path: "src/a.ts", name: "<arrow>", line: 8, col: 20, lineCount: 1 },
		{ path: "src/a.ts", name: "empty", line: 12, col: 0, lineCount: 2 },
		{ path: "src/untested.ts", name: "never", line: 1, col: 0, lineCount: 5 },
	];
	const map = toIstanbul(hits, functions, folder);
	expect(Object.keys(map)).toEqual(["src/a.ts"]);
	const file = map["src/a.ts"]!;
	expect(Object.values(file.fnMap).map(fn => [fn.name, fn.loc.start, fn.loc.end.line])).toEqual([
		["parse", { line: 2, column: 7 }, 4],
		["<arrow>", { line: 8, column: 20 }, 8],
		["empty", { line: 12, column: 0 }, 13],
	]);
	expect(file.f).toEqual({ 0: 5, 1: 0, 2: 0 });
	// A statement covers its whole line, and every column fits Fallow's unsigned 32-bit reader.
	for (const span of [...Object.values(file.statementMap), ...Object.values(file.fnMap).map(fn => fn.loc)]) {
		expect(span.end.column).toBeGreaterThan(1000);
		expect(span.end.column).toBeLessThan(2 ** 32);
	}
});

test("lcov with Windows line endings, repeated files, and the records Bun does not write still parses", () => {
	const text = "TN:\r\nSF:src/a.ts\r\nFN:1,parse\r\nFNDA:1,parse\r\nDA:1,2\r\nBRDA:1,0,0,1\r\nend_of_record\r\nSF:src/a.ts\r\nDA:1,1\r\nend_of_record\r\n";
	expect(parseLcov(text)).toEqual(new Map([["src/a.ts", new Map([[1, 3]])]]));
});

test("lcov that cannot be read fails rather than giving a partial map", () => {
	expect(() => parseLcov("DA:1,1\n")).toThrow("no source file");
	for (const row of ["DA:one,1", "DA:,1", "DA:5,", "DA:5,-1", "DA:5"])
		expect(() => parseLcov(`SF:a.ts\n${row}\n`)).toThrow("DA:<line>,<hits>");
	const output = join(folder, "coverage-final.json");
	expect(() => convert([], output, folder, none)).toThrow("at least one lcov file");
	expect(() => convert([join(folder, "missing.info")], output, folder, none)).toThrow();
	expect(() => convert([write("empty.info", "")], output, folder, none)).toThrow("no coverage records");
	expect(() => convert([write("outside.info", lcov("../x.ts", { 1: 1 }))], output, folder, none)).toThrow("None of the covered files");
	// A shard that uploaded nothing fails the merge too, even when the others are fine.
	expect(() => convert([write("good.info", lcov("a.ts", { 1: 1 })), write("blank.info", "TN:\n")], output, folder, none)).toThrow("blank.info has no coverage records");
});

test("Fallow's report gives each function's file, name, and lines, and a report of another shape fails", () => {
	const found = { path: "src/a.ts", name: "<arrow>", line: 3, col: 9, line_count: 2, cyclomatic: 1, crap: 1 };
	expect(functionsInReport({ findings: [found], summary: { functions_analyzed: 2, functions_above_threshold: 1 } }))
		.toEqual([{ path: "src/a.ts", name: "<arrow>", line: 3, col: 9, lineCount: 2 }]);
	for (const report of [null, {}, { findings: [] }, { findings: [{ ...found, line_count: undefined }] }, { findings: [{ ...found, name: 7 }] }])
		expect(() => functionsInReport(report)).toThrow("did not list the functions");
});

test("the command exits with 1 and names the shard when one is missing, and writes nothing", () => {
	const script = join(repository, "scripts", "lcov-to-istanbul.ts");
	const run = Bun.spawnSync([process.execPath, script, join(folder, "lcov-2", "lcov.info")], { cwd: folder, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	expect(run.exitCode).toBe(1);
	expect(run.stderr.toString()).toContain(join(folder, "lcov-2", "lcov.info"));
	expect(run.stdout.toString()).toBe("");
});

// Fallow's paths and names on Windows have not been checked; the conversion
// itself is tested above on every system.
test.skipIf(process.platform === "win32")("Fallow scores a converted function from the measured coverage, not its estimate", () => {
	const functions = fallowFunctions(repository);
	const checked = functions.find(fn => fn.path === "scripts/check-release-tag.ts" && fn.name === "releaseTagProblem");
	expect(checked!.lineCount).toBeGreaterThan(1);

	// The lines before the function ran; none of its own did.
	const lines: Record<number, number> = { 1: 1 };
	for (let line = checked!.line; line < checked!.line + checked!.lineCount; line++) lines[line] = 0;
	const input = write("lcov.info", lcov("scripts/check-release-tag.ts", lines));
	const output = join(folder, "coverage-final.json");
	writeFileSync(output, JSON.stringify(toIstanbul(parseLcov(readFileSync(input, "utf8")), functions, repository)));
	const run = Bun.spawnSync(
		[process.execPath, "x", "--no-install", "fallow", "health", "--max-crap", "1", "--report-only", "--format", "json", "--quiet", "--coverage", output],
		{ cwd: repository, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
	);
	expect(run.exitCode).toBe(0);
	const report = JSON.parse(run.stdout.toString()) as {
		summary: { coverage_model: string };
		findings: { path: string; name: string; coverage_source: string; coverage_tier: string; crap: number; cyclomatic: number }[];
	};
	expect(report.summary.coverage_model).toBe("istanbul");
	const scored = report.findings.find(found => found.path === "scripts/check-release-tag.ts" && found.name === "releaseTagProblem")!;
	expect(scored.coverage_source).toBe("istanbul");
	expect(scored.coverage_tier).toBe("none");
	// No coverage: CC^2 + CC.
	expect(scored.crap).toBe(scored.cyclomatic ** 2 + scored.cyclomatic);
	// A file the lcov does not name keeps the estimate.
	expect(report.findings.find(found => found.path === "scripts/fetch-timber.ts")!.coverage_source).toBe("estimated");
}, 60_000);
