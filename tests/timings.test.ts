import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * tests/timings.json balances CI's test shards by each file's duration
 * (issue 580). Bun cannot place a file it has no duration for, so the shards
 * drift apart as files are added; these fail instead. CONTRIBUTING.md,
 * "Running tests", says how to add a file's duration.
 */

const root = join(import.meta.dir, "..");
const timed = Object.keys((JSON.parse(readFileSync(join(root, "tests", "timings.json"), "utf8")) as { files: Record<string, number> }).files);
const files = readdirSync(join(root, "tests"), { recursive: true, encoding: "utf8" })
	.map(path => `tests/${path.replaceAll("\\", "/")}`)
	.filter(path => /\.test\.tsx?$/.test(path));

test("tests/timings.json has a duration for every test file", () => {
	expect(files.length).toBeGreaterThan(0);
	const missing = files.filter(path => !timed.includes(path)).sort();
	// Run each alone: bun test --timeout=30000 --timings tests/timings.json --update-timings <file>
	expect(missing).toEqual([]);
});

test("tests/timings.json names no test file that is gone", () => {
	const gone = timed.filter(path => !files.includes(path)).sort();
	expect(gone).toEqual([]);
});
