/**
 * The rules every caller of src/bun/timber-record.ts relies on, tested once.
 * Each caller's own test file keeps one failure, for its command and answer.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ReadyTimberCheck, type TimberRecordRun, runTimberRecord, withReadyTimber } from "../src/bun/timber-record";
import type { TimberStatus } from "../src/shared/model";
import { REAL_TIMBER_TIMEOUT_MS, readyAt, standIn } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

let root: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-record-")));
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("runTimberRecord", () => {
	const run = (executable: string, more: Partial<TimberRecordRun> = {}) => runTimberRecord({
		executable, arguments: ["__app-thing"], folder: root, environment: process.env, timeoutMs: REAL_TIMBER_TIMEOUT_MS,
		limitBytes: 1024, command: "timber __app-thing", where: "in /work/repo", tooLong: "a thing holds.", ...more,
	});

	test("gives the record, the diagnostic, and the exit code Timber ended with", async () => {
		const timber = standIn(root, "record", { stdout: "{\"a\":1}\n", stderr: "warning: slow\n", exitCode: 1 });
		expect(await run(timber.path)).toStrictEqual({ ok: true, record: "{\"a\":1}\n", diagnostic: "warning: slow\n", exitCode: 1 });
		expect(timber.notes()!.arguments).toEqual(["__app-thing"]);
	});

	test("stops a Timber that takes too long, and says so only to a caller that asks", async () => {
		const timber = standIn(root, "stuck", { stdout: "{}", waitMs: 5_000 });
		const message = "timber __app-thing in /work/repo was stopped before it finished. The app waits 0.3 seconds for it.";
		const started = Date.now();
		expect(await run(timber.path, { timeoutMs: 300 })).toStrictEqual({ ok: false, message });
		expect(Date.now() - started).toBeLessThan(4_000);
		expect(await run(timber.path, { timeoutMs: 300, reportStopped: true })).toStrictEqual({ ok: false, stopped: true, message });
	});

	test("reads a record of exactly the limit, and not one byte more", async () => {
		const timber = standIn(root, "long", { stdout: "x".repeat(100) });
		expect(await run(timber.path, { limitBytes: 100 })).toMatchObject({ ok: true, record: "x".repeat(100) });
		expect(await run(timber.path, { limitBytes: 99 })).toStrictEqual({ ok: false, message: "timber __app-thing printed more than a thing holds." });
	});

	test("says why a Timber could not be started", async () => {
		const answer = await run(join(root, "no such timber"), { reportStopped: true });
		expect(answer).toStrictEqual({ ok: false, message: expect.stringContaining("Could not run timber __app-thing in /work/repo: ") });
	});
});

describe("withReadyTimber", () => {
	const ready = readyAt("0.5.7");
	const check = (more: Partial<ReadyTimberCheck<string>> = {}) => withReadyTimber<string>({
		timber: async () => ready("/opt/timber"), isListed: async path => path === "/work/repo", repository: "/work/repo",
		couldNot: "read the things of /work/repo", fail: message => `failed: ${message}`, run: async executable => `ran ${executable}`, ...more,
	});

	test("runs with the path of the Timber found", async () => {
		expect(await check()).toBe("ran /opt/timber");
	});

	test("refuses a repository not in the list, without looking for Timber or running anything", async () => {
		let asked = 0;
		const answer = await check({
			repository: "/work/elsewhere",
			timber: async () => (asked++, ready("/opt/timber")),
			run: async () => (asked++, "ran"),
		});
		expect(answer).toBe("failed: /work/elsewhere is not a repository in the app's list.");
		expect(asked).toBe(0);
	});

	test.each<[TimberStatus, string]>([
		[{ state: "not-found", source: "path", path: null }, "failed: Timber was not found on PATH."],
		[{ state: "too-old", source: "path", path: "/opt/timber", found: "0.1.0", required: "0.5.7" }, "failed: Timber 0.1.0 at /opt/timber, found on PATH, is older than the required 0.5.7."],
	])("runs nothing while Timber is not ready: %o", async (status, message) => {
		let ran = false;
		expect(await check({ timber: async () => status, run: async () => (ran = true, "ran") })).toBe(message);
		expect(ran).toBe(false);
	});

	test("answers a throw with what could not be done, not a crash", async () => {
		const answer = await check({ isListed: async () => { throw new Error("list unreadable"); } });
		expect(answer).toBe("failed: Could not read the things of /work/repo: list unreadable.");
	});
});
