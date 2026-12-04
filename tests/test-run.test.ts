import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { alive, removeAbandonedRuns, runFolderOwner } from "../scripts/test";
import { until, windows } from "./support/runtime";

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
	const sleeper = async () => {
		expect(await until(() => existsSync(report) && readFileSync(report, "utf8") !== "", 20_000)).toBe(true);
		return Number(readFileSync(report, "utf8"));
	};
	return { run, ended, sleeper, base };
}

/** Whether a process is gone, waiting a little for it to be reaped. */
const gone = (pid: number) => until(() => !alive(pid), 5000);

describe.skipIf(windows)("a run through scripts/test.ts leaves nothing behind", () => {
	test("when its tests pass", async () => {
		const { ended, sleeper, base } = runFixture("pass");
		expect(await ended).toBe(0);
		expect(await gone(await sleeper())).toBe(true);
		expect(readdirSync(base)).toEqual([]);
	}, 40_000);

	test("when a test fails", async () => {
		const { ended, sleeper, base } = runFixture("fail");
		expect(await ended).toBe(1);
		expect(await gone(await sleeper())).toBe(true);
		expect(readdirSync(base)).toEqual([]);
	}, 40_000);

	test("when it is stopped with SIGTERM", async () => {
		const { run, ended, sleeper, base } = runFixture("wait");
		const pid = await sleeper();
		run.kill("SIGTERM");
		expect(await ended).toBe(143);
		expect(await gone(pid)).toBe(true);
		expect(readdirSync(base)).toEqual([]);
	}, 40_000);

	test("when Ctrl+C interrupts its whole process group", async () => {
		const { run, ended, sleeper, base } = runFixture("wait");
		const pid = await sleeper();
		process.kill(-run.pid!, "SIGINT");
		expect(await ended).toBe(130);
		expect(await gone(pid)).toBe(true);
		expect(readdirSync(base)).toEqual([]);
	}, 40_000);
});
