import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type ManifestChunk, releaseLock, stylesOf, takeLock } from "./support/test-pages";

/**
 * The stylesheets a prebuilt browser test page links (./support/test-pages.ts),
 * read from Vite's manifest: the page's own and those of the chunks it
 * imports, since a page's CSS usually sits in a chunk shared by every page.
 */
describe("the stylesheets of a built test page", () => {
	test("a page links the stylesheets of the chunks it imports first, then its own", () => {
		const manifest: Record<string, ManifestChunk> = {
			"page.tsx": { file: "assets/page.js", isEntry: true, imports: ["_shared.js"], css: ["assets/page.css"] },
			"_shared.js": { file: "assets/shared.js", css: ["assets/app.css"] },
		};
		expect(stylesOf(manifest, manifest["page.tsx"]!)).toEqual(["assets/app.css", "assets/page.css"]);
	});

	test("a stylesheet two chunks share is linked once, and chunks that import each other end", () => {
		const manifest: Record<string, ManifestChunk> = {
			"page.tsx": { file: "assets/page.js", isEntry: true, imports: ["_a.js", "_b.js"] },
			"_a.js": { file: "assets/a.js", imports: ["_b.js"], css: ["assets/a.css"] },
			"_b.js": { file: "assets/b.js", imports: ["_a.js"], css: ["assets/b.css"] },
		};
		expect(stylesOf(manifest, manifest["page.tsx"]!)).toEqual(["assets/b.css", "assets/a.css"]);
	});

	test("a chunk with no stylesheets, or an import missing from the manifest, adds none", () => {
		const manifest: Record<string, ManifestChunk> = {
			"page.tsx": { file: "assets/page.js", isEntry: true, imports: ["_gone.js", "_plain.js"] },
			"_plain.js": { file: "assets/plain.js" },
		};
		expect(stylesOf(manifest, manifest["page.tsx"]!)).toEqual([]);
	});
});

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
