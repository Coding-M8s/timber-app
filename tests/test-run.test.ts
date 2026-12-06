import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { alive, measuredTimings, mergeTimings, prepareTimings, processesOf, removeAbandonedRuns, runFolderOwner, testFiles } from "../scripts/test";
import { until } from "./support/runtime";

const script = resolve(import.meta.dir, "../scripts/test.ts");
const fixture = resolve(import.meta.dir, "fixtures/test-run/leaves-things.ts");

let root: string;
beforeEach(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-test-run-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("run folders", () => {
	test("a run folder's name gives the process that made it", () => {
		expect(runFolderOwner("timber-app-test-4242-Ab12Cd")).toBe(4242);
		expect(runFolderOwner("timber-app-test-run-Ab12Cd")).toBeNull();
		expect(runFolderOwner("timber-app-browser-Ab12Cd")).toBeNull();
		expect(runFolderOwner("org.chromium.Chromium.Ab12Cd")).toBeNull();
	});

	test("only the folders of runs whose process is gone are removed", () => {
		for (const name of ["timber-app-test-111-aaaaaa", "timber-app-test-222-bbbbbb", "timber-app-browser-cccccc", "other"]) mkdirSync(join(root, name, "inside"), { recursive: true });
		const removed = removeAbandonedRuns(root, pid => pid === 222);
		expect(removed).toEqual(["timber-app-test-111-aaaaaa"]);
		expect(readdirSync(root).sort()).toEqual(["other", "timber-app-browser-cccccc", "timber-app-test-222-bbbbbb"]);
	});

	test.skipIf(process.platform !== "linux")("a run's processes are those that work in its folder, name it, or have it as TMPDIR, in any session", async () => {
		const run = join(root, "timber-app-test-1-aaaaaa");
		mkdirSync(run);
		const quiet = { stdio: "ignore" as const, detached: true };
		// Detached is a session of its own (setsid), as a terminal's shell is.
		const working = spawn("sleep", ["30"], { ...quiet, cwd: run, env: { PATH: process.env.PATH } });
		const naming = spawn("sh", ["-c", "sleep 30; :", run], { ...quiet, cwd: root });
		const temporary = spawn("sleep", ["30"], { ...quiet, cwd: root, env: { PATH: process.env.PATH, TMPDIR: join(run, "inner") } });
		const other = spawn("sleep", ["30"], { ...quiet, cwd: root, env: { PATH: process.env.PATH, TMPDIR: `${run}x` } });
		const all = [working, naming, temporary, other];
		try {
			const ours = [working.pid!, naming.pid!, temporary.pid!].sort();
			expect(await until(() => JSON.stringify(processesOf(run).sort()) === JSON.stringify(ours))).toBe(true);
			expect(processesOf(run)).not.toContain(other.pid!);
		} finally {
			for (const child of all) process.kill(-child.pid!, "SIGKILL");
		}
	});

	test("this process is running, and a pid no process has is not", () => {
		expect(alive(process.pid)).toBe(true);
		expect(alive(2 ** 22 + 1)).toBe(false);
	});
});

/** Run the fixture through scripts/test.ts with `root` as the temporary folder. */
function runFixture(mode: "pass" | "fail" | "wait") {
	const project = join(root, "project");
	const base = join(root, "tmp");
	mkdirSync(project);
	mkdirSync(base);
	copyFileSync(fixture, join(project, "leaves-things.test.ts"));
	const report = join(root, "pid");
	const run = spawn(process.execPath, [script, "--timeout=70000"], {
		cwd: project,
		env: { ...process.env, TMPDIR: base, TEMP: base, TMP: base, LEAVES_THINGS: mode, LEAVES_THINGS_REPORT: report },
		stdio: "ignore",
		detached: true,
	});
	const ended = new Promise<number | null>(done => run.once("exit", code => done(code)));
	const sleepers = async () => {
		expect(await until(() => existsSync(report) && readFileSync(report, "utf8") !== "", 20_000)).toBe(true);
		return readFileSync(report, "utf8").split(" ").map(Number);
	};
	return { run, ended, sleepers, base };
}

/** Whether these processes are gone, waiting a little for them to be reaped. */
const gone = (pids: number[]) => until(() => pids.every(pid => !alive(pid)), 5000);

describe.skipIf(process.platform !== "linux")("a run through scripts/test.ts leaves nothing behind", () => {
	test("when its tests pass", async () => {
		const { ended, sleepers, base } = runFixture("pass");
		expect(await ended).toBe(0);
		expect(await gone(await sleepers())).toBe(true);
		expect(readdirSync(base)).toEqual([]);
	}, 40_000);

	test("when a test fails", async () => {
		const { ended, sleepers, base } = runFixture("fail");
		expect(await ended).toBe(1);
		expect(await gone(await sleepers())).toBe(true);
		expect(readdirSync(base)).toEqual([]);
	}, 40_000);

	test("when it is stopped with SIGTERM", async () => {
		const { run, ended, sleepers, base } = runFixture("wait");
		const pids = await sleepers();
		run.kill("SIGTERM");
		expect(await ended).toBe(143);
		expect(await gone(pids)).toBe(true);
		expect(readdirSync(base)).toEqual([]);
	}, 40_000);

	test("when Ctrl+C interrupts its whole process group", async () => {
		const { run, ended, sleepers, base } = runFixture("wait");
		const pids = await sleepers();
		process.kill(-run.pid!, "SIGINT");
		expect(await ended).toBe(130);
		expect(await gone(pids)).toBe(true);
		expect(readdirSync(base)).toEqual([]);
	}, 40_000);
});

describe("timings", () => {
	test("a known file keeps its duration, a new file gets the median of the known ones, and a gone file is dropped", () => {
		const known = { "tests/a.test.ts": 300, "tests/b.test.ts": 100, "tests/c.test.ts": 9000, "tests/gone.test.ts": 50 };
		const merged = mergeTimings(known, ["tests/a.test.ts", "tests/b.test.ts", "tests/c.test.ts", "tests/new.test.ts"]);
		expect(merged.timings).toEqual({ "tests/a.test.ts": 300, "tests/b.test.ts": 100, "tests/c.test.ts": 9000, "tests/new.test.ts": 300 });
		expect(merged.guessed).toEqual(["tests/new.test.ts"]);
	});

	test("the median of an even number of durations is the rounded mean of the middle two, and a gone file does not count", () => {
		const known = { "a.test.ts": 100, "b.test.ts": 201, "c.test.ts": 9000, "d.test.ts": 1, "gone.test.ts": 1_000_000 };
		expect(mergeTimings(known, ["a.test.ts", "b.test.ts", "c.test.ts", "d.test.ts", "new.test.ts"]).timings["new.test.ts"]).toBe(151);
	});

	test("with no known duration, a new file gets none", () => {
		expect(mergeTimings({ "gone.test.ts": 50 }, ["new.test.ts"])).toEqual({ timings: {}, guessed: [] });
	});

	test("a guessed duration Bun kept without running the file is not written back; measured ones are", () => {
		const written = { "a.test.ts": 300, "new.test.ts": 300, "other.test.ts": 300 };
		const result = { "a.test.ts": 280, "new.test.ts": 300, "other.test.ts": 450 };
		expect(measuredTimings(written, ["new.test.ts", "other.test.ts"], result)).toEqual({ "a.test.ts": 280, "other.test.ts": 450 });
	});

	test("the test files are those Bun finds by name, outside node_modules and dot folders", () => {
		for (const path of ["tests/a.test.ts", "tests/deep/b_test.tsx", "c.spec.js", "d_spec.mjs", "h.TEST.TS", "tests/helper.ts", "tests/e.test.ts.snap", "node_modules/x/f.test.ts", ".cache/g.test.ts"]) {
			mkdirSync(join(root, path, ".."), { recursive: true });
			writeFileSync(join(root, path), "");
		}
		expect(testFiles(root)).toEqual(["c.spec.js", "d_spec.mjs", "h.TEST.TS", "tests/a.test.ts", "tests/deep/b_test.tsx"]);
	});

	test("a folder that cannot be read finds no test files instead of stopping the run", () => {
		expect(testFiles(join(root, "missing"))).toEqual([]);
	});

	test("--timings=<path> and --timings <path> both name the merged copy in the run's folder, and the other arguments stay", () => {
		mkdirSync(join(root, "tests"));
		writeFileSync(join(root, "tests", "a.test.ts"), "");
		writeFileSync(join(root, "timings.json"), JSON.stringify({ version: 1, files: { "tests/a.test.ts": 10, "tests/gone.test.ts": 20, "tests/odd.test.ts": "slow" } }));
		const run = join(root, "run");
		mkdirSync(run);
		const copy = join(run, "timings.json");
		expect(prepareTimings(["--shard=1/2", `--timings=${join(root, "timings.json")}`, "tests"], run, root).args).toEqual(["--shard=1/2", `--timings=${copy}`, "tests"]);
		expect(prepareTimings(["--timings", join(root, "timings.json"), "--bail"], run, root).args).toEqual(["--timings", copy, "--bail"]);
		expect(JSON.parse(readFileSync(copy, "utf8"))).toEqual({ version: 1, files: { "tests/a.test.ts": 10 } });
	});

	test("without --timings the arguments are given to bun test as they are", () => {
		const args = ["--timeout=30000", "tests/a.test.ts"];
		expect(prepareTimings(args, root, root).args).toEqual(args);
	});

	test("a timings file that cannot be read stops the run with its name", () => {
		writeFileSync(join(root, "timings.json"), "{ not json");
		expect(() => prepareTimings(["--timings", join(root, "timings.json")], root, root)).toThrow(`Could not read the timings in ${join(root, "timings.json")}`);
		writeFileSync(join(root, "timings.json"), JSON.stringify({ version: 1, files: [] }));
		expect(() => prepareTimings(["--timings", join(root, "timings.json")], root, root)).toThrow('it has no "files" object');
	});

	test("tests/timings.json gives a duration in milliseconds for each file it names", () => {
		const timings = JSON.parse(readFileSync(resolve(import.meta.dir, "timings.json"), "utf8")) as { version: number; files: Record<string, unknown> };
		expect(timings.version).toBe(1);
		expect(Object.keys(timings.files).length).toBeGreaterThan(0);
		for (const duration of Object.values(timings.files)) expect(Number.isInteger(duration) && (duration as number) >= 0).toBe(true);
	});
});

/** Run scripts/test.ts in a project of quick test files `a`, `b`, and `new`, with a timings file that knows `a`, `b`, and `gone`. */
async function runTimed(update: boolean, ...args: string[]) {
	const project = join(root, "project");
	mkdirSync(join(project, "tests"), { recursive: true });
	for (const name of ["a", "b", "new"]) writeFileSync(join(project, "tests", `${name}.test.ts`), `import { test } from "bun:test";\ntest("${name}", () => {});\n`);
	const timings = join(project, "timings.json");
	writeFileSync(timings, JSON.stringify({ version: 1, files: { "tests/a.test.ts": 4000, "tests/b.test.ts": 2000, "tests/gone.test.ts": 9000 } }));
	const before = readFileSync(timings, "utf8");
	const run = spawn(process.execPath, [script, "--timings", "timings.json", ...(update ? ["--update-timings"] : []), ...args], { cwd: project, stdio: "ignore" });
	const code = await new Promise<number | null>(done => run.once("exit", done));
	const after = readFileSync(timings, "utf8");
	return { code, unchanged: after === before, files: (JSON.parse(after) as { files: Record<string, number> }).files };
}

// Linux only, as CI measures the durations there; how Bun names a file on Windows is not checked.
describe.skipIf(process.platform !== "linux")("a run through scripts/test.ts with --timings and --update-timings", () => {
	test("writes back the measured durations of every file, the new one's too, and drops the gone one", async () => {
		const { code, files } = await runTimed(true);
		expect(code).toBe(0);
		expect(Object.keys(files).sort()).toEqual(["tests/a.test.ts", "tests/b.test.ts", "tests/new.test.ts"]);
		expect(files["tests/a.test.ts"]).toBeLessThan(4000);
		expect(files["tests/b.test.ts"]).toBeLessThan(2000);
	}, 40_000);

	test("each shard writes back only the durations of the files it ran, and the new file runs in one of them", async () => {
		const first = await runTimed(true, "--shard=1/2");
		const second = await runTimed(true, "--shard=2/2");
		expect([first.code, second.code]).toEqual([0, 0]);
		const shards = [Object.keys(first.files), Object.keys(second.files)];
		// The slowest known file, a, has a shard of its own; b and new, at the median of 3000, share the other.
		expect(shards.map(files => files.sort())).toEqual([["tests/a.test.ts"], ["tests/b.test.ts", "tests/new.test.ts"]]);
		expect([...Object.values(first.files), ...Object.values(second.files)].every(duration => duration < 2000)).toBe(true);
	}, 40_000);

	test("without --update-timings, the timings file is left as it was", async () => {
		const { code, unchanged } = await runTimed(false);
		expect(code).toBe(0);
		expect(unchanged).toBe(true);
	}, 40_000);

	test("running only some files writes back no guessed duration for the others", async () => {
		const { code, files } = await runTimed(true, "tests/a.test.ts");
		expect(code).toBe(0);
		expect(Object.keys(files).sort()).toEqual(["tests/a.test.ts", "tests/b.test.ts"]);
		expect(files["tests/a.test.ts"]).toBeLessThan(4000);
		expect(files["tests/b.test.ts"]).toBe(2000);
	}, 40_000);
});
