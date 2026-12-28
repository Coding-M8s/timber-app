import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { cachedBuild, filesUnder, releaseLock, takeLock } from "./support/build-cache";
import { phonePageInputs } from "./support/phone-page-build";

/** A page built once for the run and kept (./support/build-cache.ts). */

/** The lock that lets one of Bun's workers build the pages while the others wait. */
describe("the build lock", () => {
	let folder: string;
	let lock: string;
	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "timber-app-test-pages-"));
		lock = join(folder, "key.lock");
	});
	afterEach(() => rmSync(folder, { recursive: true, force: true }));

	/** A lock as another process left it. */
	function planted(pid: number, minutesOld = 0): void {
		mkdirSync(lock);
		writeFileSync(join(lock, "pid"), String(pid));
		const then = new Date(Date.now() - minutesOld * 60_000);
		utimesSync(lock, then, then);
	}

	/** A pid no process has: one that ran and ended. */
	function endedPid(): number {
		const ended = Bun.spawnSync([process.execPath, "--version"]);
		return ended.pid;
	}

	test("a free lock is taken with this process's pid, and let go", async () => {
		expect(await takeLock(lock)).toBe(true);
		expect(readFileSync(join(lock, "pid"), "utf8")).toBe(String(process.pid));
		expect(await takeLock(lock)).toBe(false);
		await releaseLock(lock);
		expect(existsSync(lock)).toBe(false);
	});

	test("a lock a live process holds is waited for, and never let go by another", async () => {
		planted(process.ppid);
		expect(await takeLock(lock)).toBe(false);
		await releaseLock(lock);
		expect(readFileSync(join(lock, "pid"), "utf8")).toBe(String(process.ppid));
	});

	test("a lock whose process is gone is removed, and taken on the next try", async () => {
		planted(endedPid());
		expect(await takeLock(lock)).toBe(false);
		expect(existsSync(lock)).toBe(false);
		expect(await takeLock(lock)).toBe(true);
	});

	test("a lock older than any build is taken over, even when its pid is alive again", async () => {
		planted(process.ppid, 10);
		expect(await takeLock(lock)).toBe(false);
		expect(await takeLock(lock)).toBe(true);
	});
});

describe("a kept build", () => {
	let folder: string;
	let sources: string;
	let builds = 0;
	beforeEach(() => {
		folder = mkdtempSync(join(tmpdir(), "timber-app-build-cache-"));
		sources = join(folder, "src");
		mkdirSync(sources);
		writeFileSync(join(sources, "page.ts"), "one");
		builds = 0;
	});
	afterEach(() => rmSync(folder, { recursive: true, force: true }));

	/** A kept build as a new process sees it, whose builder only writes its marker. */
	const page = (fails = false) => cachedBuild({
		cacheRoot: join(folder, "cache"),
		inputs: () => filesUnder(sources),
		marker: "done",
		build: async outDir => {
			builds += 1;
			await Bun.sleep(20);
			if (fails) throw new Error("the build failed");
			mkdirSync(outDir, { recursive: true });
			writeFileSync(join(outDir, "done"), "");
		},
	});

	test("is built once, for callers at the same time and for those that come later", async () => {
		const [first, second] = await Promise.all([page()(), page()()]);
		expect(second).toBe(first!);
		expect(await page()()).toBe(first!);
		expect(builds).toBe(1);
		expect(existsSync(join(first!, "done"))).toBe(true);
	});

	test("is built again after a source changes or a file is added", async () => {
		const first = await page()();
		writeFileSync(join(sources, "page.ts"), "two");
		const changed = await page()();
		writeFileSync(join(sources, "more.ts"), "three");
		const added = await page()();
		expect(new Set([first, changed, added]).size).toBe(3);
		expect(builds).toBe(3);
	});

	test("that failed lets go of its lock, so the next one builds", async () => {
		await expect(page(true)()).rejects.toThrow("the build failed");
		expect(readdirSync(join(folder, "cache"))).toEqual([]);
		expect(existsSync(join(await page()(), "done"))).toBe(true);
		expect(builds).toBe(2);
	});
});

describe("the phone page's kept build", () => {
	const root = join(import.meta.dirname, "..");

	test("is built again when the source, the phone's Vite config and what it reads, or the packages change", () => {
		const inputs = phonePageInputs().map(file => relative(root, file).replaceAll("\\", "/"));
		for (const file of ["src/phone/main.tsx", "vite.phone.config.ts", "vite.file-icons.ts", "package.json", "bun.lock", "timber-pin.json"]) {
			expect(inputs).toContain(file);
		}
	});

	test("is the one the tests serve: no other test file builds the phone page, but the tests of the build itself", () => {
		const naming = filesUnder(import.meta.dirname)
			.filter(file => /\.tsx?$/.test(file) && file !== import.meta.filename && readFileSync(file, "utf8").includes("vite.phone.config.ts"))
			.map(file => relative(import.meta.dirname, file).replaceAll("\\", "/"));
		// file-icons.test.ts only reads the config's text.
		expect(naming).toEqual(["file-icons.test.ts", "phone-first-load.test.ts", "phone-sw-build.test.ts", "support/phone-page-build.ts"]);
	});
});
