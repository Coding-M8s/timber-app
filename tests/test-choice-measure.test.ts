// The test choice measurement on a small real repository (issue 1505): a
// choice that leaves out a needed test is reported as a miss, also for a bug
// found inside a group. Linux only, as the tool is: it runs choices with `sh`.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { testChoice } from "../scripts/test-choice";
import { git, retried } from "../scripts/test-choice/checkout";
import type { Cases } from "../scripts/test-choice/collect";
import { type Shard, keptIn, measureShard } from "../scripts/test-choice/measure";
import type { Kind, Mutant } from "../scripts/test-choice/plant";
import { type Results, plantedRecord, report } from "../scripts/test-choice/report";
import { capture, choose, cleanEnv, failuresIn, runTestFile } from "../scripts/test-choice/run";
import { type Bench, WHOLE_FILE, scoreSurvivors } from "../scripts/test-choice/score";
import { DEVELOPMENT_SEED, inPart } from "../scripts/test-choice/seed";

let root = "";
beforeAll(() => { root = mkdtempSync(join(tmpdir(), "test-choice-fixture-")); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

const write = (repository: string, path: string, text: string) => {
	mkdirSync(dirname(join(repository, path)), { recursive: true });
	writeFileSync(join(repository, path), text);
};

function commit(repository: string, message: string): string {
	git(repository, "add", "-A");
	git(repository, "-c", "user.name=t", "-c", "user.email=t@localhost", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", message);
	return git(repository, "rev-parse", "HEAD");
}

/** `code` on a line where the bug planted at its `column` is one of the development part's. */
function developed(path: string, code: string, column: number, kind: Kind): { source: string; id: string } {
	for (let line = 1; ; line += 1) {
		const id = `${path}:${line}:${column}:${kind}`;
		if (inPart(id, "development", DEVELOPMENT_SEED)) return { source: `${"\n".repeat(line - 1)}${code}\n`, id };
	}
}

// `label.ts` is read as text, so no import leads a choice to its test.
const label = developed("src/label.ts", "export const shown = true;", 22, "changed-constant");
const size = developed("src/size.ts", "export const isBig = (n: number) => n > 10;", 39, "flipped-condition");
const spare = developed("src/spare.ts", "export const spare = false;", 22, "changed-constant");

const testOf = (name: string, imports: string, body: string) => `import { expect, test } from "bun:test";\n${imports}\ntest("${name}", () => { ${body} });\n`;

/** A repository with three bugs to plant: one a choice catches, one it misses, and one no test sees. */
function fixture(name: string): string {
	const repository = join(root, name);
	mkdirSync(repository, { recursive: true });
	git(repository, "init", "--quiet");
	write(repository, "src/label.ts", label.source);
	write(repository, "src/size.ts", size.source);
	write(repository, "src/spare.ts", spare.source);
	write(repository, "tests/size.test.ts", testOf("is big", 'import { isBig } from "../src/size";', "expect(isBig(20)).toBe(true); expect(isBig(1)).toBe(false);"));
	write(repository, "tests/label.test.ts", testOf("is shown", 'import { readFileSync } from "node:fs";', 'expect(readFileSync("src/label.ts", "utf8")).toContain("shown = true");'));
	write(repository, "tests/other.test.ts", testOf("adds", "", "expect(1 + 1).toBe(2);"));
	commit(repository, "start");
	return repository;
}

const shard = (source: string, work: string): Shard => ({
	source, work: join(root, work), part: "development", seed: DEVELOPMENT_SEED, index: 1, count: 1,
	bugs: 100, group: 12, merged: 10, choice: "echo tests/other.test.ts", minutes: 10,
});

/** An id of the development part. */
const developmentId = (prefix: string, after = 0) => {
	for (let at = after + 1; ; at += 1) if (inPart(`${prefix}-${at}`, "development", DEVELOPMENT_SEED)) return { id: `${prefix}-${at}`, at };
};

const linux = process.platform === "linux";
const excluded: Cases["excluded"] = { "from a fork": 1, "no Linux test failure": 2, "log gone": 3, "no merge commit in the log": 0, "same as an earlier run": 4 };

describe.skipIf(!linux)("a measurement", () => {
	let results: Results;
	let saved = 0;
	const said: string[] = [];
	const first = developmentId("run");
	const second = developmentId("run", first.at);
	const merged = developmentId("pr");

	beforeAll(async () => {
		const repository = fixture("measured");
		const base = git(repository, "rev-parse", "HEAD");
		write(repository, "src/size.ts", size.source.replace("10", "9"));
		const change = commit(repository, "smaller");
		git(repository, "checkout", "--quiet", base);
		write(repository, "src/label.ts", label.source.replace("true", "false"));
		const head = commit(repository, "hide");
		git(repository, "checkout", "--quiet", change);
		const cases: Cases = {
			merged: [{ id: merged.id, sha: change }],
			failed: [
				{ id: first.id, branch: "hide-label", head, base, files: ["tests/label.test.ts", "tests/gone.test.ts"] },
				{ id: second.id, branch: "lost", head: "0".repeat(40), base, files: ["tests/label.test.ts"] },
			],
			excluded,
		};
		results = await measureShard(cases, shard(repository, "work-measured"), () => { saved += 1; }, line => said.push(line));
	}, 120_000);

	const planted = (id: string) => results.planted.find(bug => bug.id === id)!;

	test("reports a needed test a choice leaves out as a miss, found among bugs planted together", () => {
		expect(planted(label.id)).toMatchObject({ outcome: "caught", caughtBy: [], failures: [{ file: "tests/label.test.ts", names: ["is shown"] }] });
	});

	test("counts a bug a choice catches, and one that escapes apart from the misses", () => {
		expect(planted(size.id)).toMatchObject({ outcome: "caught", caughtBy: ["changed", "changed-without-browser"] });
		expect(planted(spare.id)).toMatchObject({ outcome: "escaped", caughtBy: [] });
	});

	test("rebuilds a failed run and says which choices missed it", () => {
		expect(results.past[0]).toMatchObject({ outcome: "caught", caughtBy: [], leftOut: { choice: ["tests/label.test.ts"] }, failures: [{ file: "tests/label.test.ts", names: ["is shown"] }] });
		expect(results.past[1]!.outcome).toBe("not rebuilt");
	});

	test("times a merged pull request without running it", () => {
		expect(results.merged[0]!.outcome).toBe("measured");
		expect(results.merged[0]!.costs).toMatchObject({ full: { files: 3 }, changed: { files: 1 }, choice: { files: 1 } });
	});

	test("saves as it goes, and says only counts", () => {
		expect(saved).toBeGreaterThan(5);
		expect(said.join("\n")).not.toMatch(/src\/|tests\/|run-|pr-/);
	});

	test("writes the report", () => {
		const text = report(results, excluded, { part: "development", shards: 2, reported: 1 });
		expect(text).toContain("1 of 2 shards left no results");
		expect(text).toContain("| full | 2 | 0 | 1 | 0 |");
		expect(text).toContain("| changed | 2 | 1 | 1 | 1 |");
		expect(text).toContain(`${label.id} \`true\` became \`false\``);
		expect(text).toContain("Escaped both runs (1)");
		expect(text).toContain("3 log gone");
		expect(text).toContain("could not be rebuilt (1)");
	});

	test("counts a choice that fails as picking nothing, and scores the baselines as ever", async () => {
		const repository = fixture("failing-choice");
		const failing = await measureShard({ merged: [], failed: [], excluded }, { ...shard(repository, "work-failing-choice"), choice: "exit 2" }, () => {}, () => {});
		const outcomes = (of: Results) => of.planted.map(({ id, outcome, caughtBy, costs }) => ({ id, outcome, caughtBy, changed: costs.changed, full: costs.full }));
		expect(outcomes(failing)).toEqual(outcomes({ ...results, planted: results.planted.map(bug => ({ ...bug, caughtBy: bug.caughtBy.filter(name => name !== "choice") })) }));
		expect(failing.planted.every(bug => bug.choiceError?.startsWith("The choice ended with 2"))).toBe(true);
		expect(failing.planted.some(bug => "choice" in bug.costs)).toBe(false);
		const text = report(failing, excluded, { part: "development", shards: 1, reported: 1 });
		expect(text).toContain("| changed | 2 | 1 | 0 | 0 |");
		expect(text).toContain("| choice | 2 | 2 | 0 | 0 |");
		expect(text).toContain("`choice` failed on 3 planted bugs, 0 past failed runs, 0 merged pull requests");
		expect(text).toContain("| choice | - | - | - | - | - | - |");
	}, 60_000);

	test("leaves what it had no time for unfinished", async () => {
		const repository = fixture("hurried");
		const stopped = await measureShard({ merged: [], failed: [], excluded }, { ...shard(repository, "work-hurried"), minutes: 0 }, () => {}, () => {});
		expect(stopped.planted.map(bug => bug.outcome)).toEqual(["unfinished", "unfinished", "unfinished"]);
	}, 60_000);
});

describe("a shard that stops among the groups", () => {
	test("has saved the misses of the groups before", async () => {
		const bugs = ["a", "b"].map((id): Mutant => ({ id, path: `src/${id}.ts`, line: 1, column: 1, kind: "removed-call", from: 0, to: 1, original: "x", replacement: "" }));
		let planted: string[] = [];
		const bench: Bench = {
			plant: async live => { planted = live.map(bug => bug.id); },
			run: async () => {
				if (planted.includes("b")) throw new Error("the runner broke");
				return planted.includes("a") ? ["test"] : [];
			},
			runClean: async () => [],
		};
		const results: Results = { choices: ["changed"], planted: bugs.map(plantedRecord), past: [], merged: [], flaky: [], broken: [] };
		let saved: Results["planted"] = [];
		const keep = keptIn(results, results.planted, new Map(bugs.map(bug => [bug.id, { changed: [] }])), () => { saved = structuredClone(results.planted); });
		await expect(scoreSurvivors(bench, bugs, ["a.test.ts"], 1, () => false, keep)).rejects.toThrow("the runner broke");
		expect(saved).toMatchObject([{ id: "a", outcome: "caught", caughtBy: [] }, { id: "b", outcome: "unfinished" }]);
	});
});

describe.skipIf(!linux)("a bug whose test fails only the second time", () => {
	test("is not a miss for the choices that picked that test", async () => {
		const repository = join(root, "flapping");
		mkdirSync(repository, { recursive: true });
		git(repository, "init", "--quiet");
		const flap = developed("src/flap.ts", "export const steady = true;", 23, "changed-constant");
		write(repository, "src/flap.ts", flap.source);
		// With the bug it passes the first time and fails from then on.
		const count = JSON.stringify(join(root, "flaps"));
		write(repository, "tests/flap.test.ts", testOf("is steady", 'import { appendFileSync, readFileSync } from "node:fs";\nimport { steady } from "../src/flap";',
			`if (steady) return; appendFileSync(${count}, "x"); expect(readFileSync(${count}, "utf8")).toBe("x");`));
		commit(repository, "start");
		const found = await measureShard({ merged: [], failed: [], excluded }, { ...shard(repository, "work-flapping"), choice: null }, () => {}, () => {});
		expect(found.planted).toHaveLength(1);
		expect(found.planted[0]).toMatchObject({ outcome: "caught", caughtBy: ["changed", "changed-without-browser"] });
	}, 60_000);
});

describe("failures a run names", () => {
	test("are the failed tests, once each, without their time", () => {
		const output = "\u001b[31m(fail)\u001b[0m a > b [12.50ms]\n(pass) c\n\n1 tests failed:\n(fail) a > b [12.50ms]\n";
		expect(failuresIn(output, 1, false)).toEqual(["a > b"]);
		expect(failuresIn("(pass) c\nRan 1 test across 1 file. [8.00ms]\n", 0, false)).toEqual([]);
	});

	test("are the whole file when it names no test", () => {
		expect(failuresIn("# Unhandled error between tests", 1, false)).toEqual([WHOLE_FILE]);
		expect(failuresIn("bun test v1.4.4\n", 0, false)).toEqual([WHOLE_FILE]);
		expect(failuresIn("(fail) (unnamed)\n", 1, false)).toEqual([WHOLE_FILE]);
		expect(failuresIn("(fail) a\n", null, true)).toEqual(["a", WHOLE_FILE]);
	});

	test.skipIf(!linux)("also when a file does not load, exits, or hangs", async () => {
		const folder = join(root, "broken");
		write(folder, "tests/load.test.ts", 'import "./missing";\n');
		write(folder, "tests/exit.test.ts", testOf("exits", "", "process.exit(3);"));
		write(folder, "tests/setup.test.ts", 'import { beforeAll, test } from "bun:test";\nbeforeAll(() => { throw new Error("no"); });\ntest("never", () => {});\n');
		write(folder, "tests/hang.test.ts", testOf("hangs", "", "for (;;) {}"));
		write(folder, "tests/quits.test.ts", testOf("quits", "", "process.exit(0);"));
		write(folder, "tests/quits-at-once.test.ts", "process.exit(0);\n");
		for (const file of ["load", "exit", "setup", "quits", "quits-at-once"]) expect(await runTestFile(folder, `tests/${file}.test.ts`, cleanEnv(), 60_000)).toContain(WHOLE_FILE);
		expect(await runTestFile(folder, "tests/hang.test.ts", cleanEnv(), 3000)).toContain(WHOLE_FILE);
	}, 60_000);
});

describe("what tests and choices are given", () => {
	test("a step that downloads is tried three times", async () => {
		let tries = 0;
		const failing = (times: number) => () => {
			tries += 1;
			if (tries <= times) throw new Error("refused");
			return tries;
		};
		expect(await retried(failing(2), 1)).toBe(3);
		tries = 0;
		await expect(retried(failing(3), 1)).rejects.toThrow("refused");
		expect(tries).toBe(3);
	});

	test("has no seed, token, or way to write to the workflow run", () => {
		const kept = cleanEnv({ CI: "true", PATH: "/bin", TEST_CHOICE_SEED: "s", GITHUB_ENV: "f", GITHUB_TOKEN: "t", ACTIONS_RUNTIME_TOKEN: "t", RUNNER_TEMP: "r", NPM_TOKEN: "t", GONE: undefined });
		expect(kept).toEqual({ CI: "true", PATH: "/bin" });
	});

	test.skipIf(!linux)("a choice that fails or names no test file is an error", async () => {
		const folder = fixture("choices");
		const env = cleanEnv();
		expect(await choose('echo "./tests/size.test.ts"; echo "$CHOICE_BASE" >&2', folder, "HEAD", env)).toEqual(["tests/size.test.ts"]);
		await expect(choose("exit 2", folder, "HEAD", env)).rejects.toThrow("ended with 2");
		await expect(choose("sleep 5", folder, "HEAD", env, 100)).rejects.toThrow("ran out of time");
		await expect(choose("echo src/size.ts", folder, "HEAD", env)).rejects.toThrow("no test file");
	});

	test.skipIf(!linux)("a command's output is kept, never printed", async () => {
		const ran = await capture(["sh", "-c", "echo out; echo err >&2"], { cwd: root, env: cleanEnv(), limitMs: 10_000 });
		expect(ran).toEqual({ code: 0, stdout: "out\n", stderr: "err\n", timedOut: false });
	});
});

describe.skipIf(!linux)("the command line", () => {
	const SEED = "0123456789abcdef".repeat(2);
	const casesFile = () => {
		const path = join(root, "cases.json");
		writeFileSync(path, JSON.stringify({ merged: [], failed: [], excluded: { "from a fork": 0 } }));
		return path;
	};

	test("seals a sealed run's results and reports them with the seed", async () => {
		const out = join(root, "out/1.json");
		const summary = join(root, "summary.md");
		const before = { ...process.env };
		Object.assign(process.env, { TEST_CHOICE_SEED: SEED, GITHUB_STEP_SUMMARY: summary });
		try {
			expect(await testChoice(["score", "--cases", casesFile(), "--part", "sealed", "--bugs", "0", "--merged", "0", "--work", join(root, "work-cli"), "--out", out])).toBe(0);
			expect(readFileSync(out, "utf8")).toStartWith("sealed:");
			expect(await testChoice(["report", "--cases", casesFile(), "--part", "sealed", "--shards", "1", "--out", join(root, "report.md"), out])).toBe(0);
			expect(readFileSync(summary, "utf8")).toContain("sealed part");
			expect(existsSync(join(root, "report.md"))).toBe(true);
		} finally {
			for (const name of ["TEST_CHOICE_SEED", "GITHUB_STEP_SUMMARY"]) {
				if (before[name] === undefined) delete process.env[name];
				else process.env[name] = before[name];
			}
		}
	}, 60_000);

	test("reports the shards whose results it can read", async () => {
		const good = join(root, "partial/1.json");
		const cut = join(root, "partial/2.json");
		write(root, "partial/1.json", JSON.stringify({ choices: [], planted: [], past: [], merged: [], flaky: [], broken: [] }));
		write(root, "partial/2.json", '{"choices":[');
		const out = join(root, "partial/report.md");
		expect(await testChoice(["report", "--cases", casesFile(), "--shards", "2", "--out", out, good, cut])).toBe(0);
		expect(readFileSync(out, "utf8")).toContain("1 of 2 shards left no results");
		await expect(testChoice(["report", "--cases", casesFile(), "--shards", "1", "--out", out, cut])).rejects.toThrow();
	});

	test("refuses what it cannot measure", async () => {
		await expect(testChoice(["score", "--part", "other"])).rejects.toThrow("development or sealed");
		await expect(testChoice(["score", "--shard", "3/2"])).rejects.toThrow("--shard takes");
		await expect(testChoice(["score", "--out", "x", "--cases", casesFile(), "--work", "w", "--bugs", "many"])).rejects.toThrow("whole number");
		await expect(testChoice(["report", "--part", "development", "--cases"])).rejects.toThrow();
		await expect(testChoice(["nothing"])).rejects.toThrow("Usage");
	});
});
