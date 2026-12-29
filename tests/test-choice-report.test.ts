// The times and the report of the test choice measurement (issue 1505).
import { describe, expect, test } from "bun:test";
import { type PlantedResult, type Results, bugName, costsOf, jobMinutes, joined, report } from "../scripts/test-choice/report";

/** The full suite of these tests: 80 minutes of files. */
const FULL = 4_800_000;

describe("job minutes", () => {
	test("are those of as many jobs as keep each as short as one of the full suite's", () => {
		// Eight jobs of 30 s of setup and 150 s of tests, three whole minutes each.
		expect(jobMinutes(FULL, FULL)).toBe(24);
		expect(jobMinutes(FULL / 8, FULL)).toBe(3);
		expect(jobMinutes(1000, FULL)).toBe(1);
		expect(jobMinutes(0, FULL)).toBe(0);
		expect(jobMinutes(FULL * 2, FULL)).toBe(48);
	});

	test("stand beside the sum of the file durations, for each choice and the full suite", () => {
		const weight = (file: string) => (file === "a" ? 1000 : 3000);
		expect(costsOf({ mine: ["a"] }, ["a", "b"], weight)).toEqual({ full: { files: 2, sumMs: 4000, jobMinutes: 8 }, mine: { files: 1, sumMs: 1000, jobMinutes: 2 } });
	});
});

const bug = (over: Partial<PlantedResult>): PlantedResult => ({ id: "src/a.ts:1:1:removed-call", kind: "removed-call", original: "go();", replacement: ";", outcome: "caught", caughtBy: [], failures: [], costs: {}, ...over });

test("names a bug by its place and what it did", () => {
	expect(bugName(bug({}))).toBe("src/a.ts:1:1:removed-call removed `go();`");
	expect(bugName(bug({ id: "s", kind: "dropped-style-rule", original: ".a > b {\n\tcolor: red;\n}" }))).toBe("s dropped `.a > b`");
	expect(bugName(bug({ id: "c", kind: "changed-constant", original: "1", replacement: "2" }))).toBe("c `1` became `2`");
	expect(bugName(bug({ id: "l", original: `say(\`${"x".repeat(80)}\`);` }))).toBe(`l removed \`say('${"x".repeat(52)}...\``);
});

const costs = (ms: number) => ({ full: { files: 9, sumMs: 90_000, jobMinutes: 9 }, changed: { files: 1, sumMs: ms, jobMinutes: ms / 1000 } });

test("reports the median, 90th percentile, and worst time, and everything counted apart", () => {
	const shard = (at: number): Results => ({
		choices: ["changed"],
		planted: [
			bug({ id: `unresolved-${at}`, outcome: "unresolved" }),
			bug({ id: `unfinished-${at}`, outcome: "unfinished" }),
			bug({ id: `error-${at}`, outcome: "error", note: "the choice ended with 1" }),
		],
		past: [{ id: `run-${at}`, branch: "b", outcome: "not reproduced", caughtBy: [], failures: [], leftOut: {}, costs: {} }, { id: `part-${at}`, branch: "b", outcome: "caught", caughtBy: ["changed"], failures: [], leftOut: { changed: ["tests/x.test.ts"] }, costs: {} }],
		merged: Array.from({ length: 5 }, (_, change) => ({ id: `pr-${at}${change}`, outcome: "measured" as const, costs: costs((at * 5 + change + 1) * 1000) })),
		flaky: [{ case: `run-${at}`, file: "tests/f.test.ts", names: ["x"], why: "did not repeat" }],
		broken: at === 1 ? ["Shard 2: no disk"] : [],
	});
	const text = report(joined([shard(0), shard(1)]), { "from a fork": 0, "no Linux test failure": 0, "log gone": 0, "no merge commit in the log": 0, "same as an earlier run": 0 }, { part: "development", shards: 2, reported: 2 });
	// Ten changes of 1 to 10 seconds.
	expect(text).toContain("| changed | 6 s | 9 s | 10 s | 6 | 9 | 10 |");
	expect(text).toContain("| full | 90 s | 90 s | 90 s | 9 | 9 | 9 |");
	expect(text).not.toContain("Incomplete");
	expect(text).toContain("planted bugs 0 escaped, 2 unresolved, 2 unfinished, 2 error; past failed runs 2 not reproduced, 0 not rebuilt, 0 unfinished, 0 error.");
	for (const title of ["Shards that stopped (1)", "Fail only together, neither caught nor escaped (2)", "Planted bugs not finished (2)", "Errors (2)", "Past failed runs not reproduced (2)", "caught with a failing file left out (2)", "Flaky or failing without the change (2)"]) {
		expect(text).toContain(title);
	}
	expect(text).toContain("### Past failed runs\n\nNo change was measured.");
});
