import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DRIFT_LIMIT, medianTimings, refresh, refreshedTimings, shareDrift } from "../scripts/refresh-timings";

test("a file takes its median over the runs that measured it", () => {
	expect(medianTimings([{ a: 10, b: 5 }, { a: 90 }, { a: 20, b: 7 }])).toEqual({ a: 20, b: 6 });
	expect(medianTimings([])).toEqual({});
});

test("the refreshed durations are for the files there are, and a file no run measured keeps its old one", () => {
	const old = { "kept.test.ts": 100, "gone.test.ts": 200, "measured.test.ts": 300 };
	const runs = [{ "measured.test.ts": 400, "new.test.ts": 50, "gone.test.ts": 210 }];
	const files = ["kept.test.ts", "measured.test.ts", "new.test.ts", "unmeasured.test.ts"];
	expect(refreshedTimings(old, runs, files)).toEqual({ "kept.test.ts": 100, "measured.test.ts": 400, "new.test.ts": 50 });
});

test("drift is of each file's share of the time, so faster runners alone are none, and a new file counts from the median", () => {
	expect(shareDrift({ a: 10, b: 30 }, { a: 5, b: 15 })).toBe(0);
	expect(shareDrift({ a: 10, b: 10 }, { a: 30, b: 10 })).toBe(0.5);
	// b is new: guessed as a's 10, it takes three quarters instead of half.
	expect(shareDrift({ a: 10 }, { a: 10, b: 30 })).toBe(0.5);
	expect(shareDrift({}, { a: 10 })).toBe(1);
	expect(shareDrift({ a: 10 }, {})).toBe(0);
});

/** A repository with these durations for these two test files, and runs of two shards each. */
function setUp(old: Record<string, number>, runs: Record<string, number>[]) {
	const root = mkdtempSync(join(tmpdir(), "timber-app-timings-"));
	const write = (path: string, files: Record<string, number>) => writeFileSync(path, JSON.stringify({ version: 1, files }));
	mkdirSync(join(root, "tests"));
	for (const name of ["a", "b"]) writeFileSync(join(root, "tests", `${name}.test.ts`), "");
	write(join(root, "tests/timings.json"), old);
	const folder = join(root, "runs");
	mkdirSync(folder);
	for (const [run, files] of runs.entries()) {
		for (const [shard, [file, duration]] of Object.entries(files).entries()) {
			mkdirSync(join(folder, `${run}`, `timings-${shard + 1}`), { recursive: true });
			write(join(folder, `${run}`, `timings-${shard + 1}`, "timings.json"), { [file]: duration });
		}
	}
	const saved = () => (JSON.parse(readFileSync(join(root, "tests/timings.json"), "utf8")) as { files: Record<string, number> }).files;
	return { root, folder, saved };
}

test("past the limit the file is rewritten from every shard of every run, and under it left as it is", () => {
	const old = { "tests/a.test.ts": 100, "tests/b.test.ts": 100 };
	const far = setUp(old, [{ "tests/a.test.ts": 300, "tests/b.test.ts": 100 }]);
	const near = setUp(old, [{ "tests/a.test.ts": 110, "tests/b.test.ts": 100 }]);
	try {
		expect(refresh(far.folder, far.root)).toEqual({ changed: true, drift: 0.5, runs: 1 });
		expect(far.saved()).toEqual({ "tests/a.test.ts": 300, "tests/b.test.ts": 100 });
		const kept = refresh(near.folder, near.root);
		expect(kept.changed).toBe(false);
		expect(kept.drift).toBeLessThan(DRIFT_LIMIT);
		expect(near.saved()).toEqual(old);
	} finally {
		for (const each of [far, near]) rmSync(each.root, { recursive: true, force: true });
	}
});

test("with no run's timings it fails and leaves the file", () => {
	const old = { "tests/a.test.ts": 100 };
	const none = setUp(old, []);
	try {
		mkdirSync(join(none.folder, "1"));
		expect(() => refresh(none.folder, none.root)).toThrow("No timings");
		expect(none.saved()).toEqual(old);
	} finally {
		rmSync(none.root, { recursive: true, force: true });
	}
});
