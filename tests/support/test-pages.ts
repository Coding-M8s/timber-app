import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { build } from "vite";

/**
 * The browser tests' pages, built once and kept, instead of each test file
 * starting a Vite dev server that builds the app from source on its first
 * load. The build is kept in node_modules/.cache/timber-test-pages under a
 * hash of everything it is built from, so it is built again only when the
 * sources change. Bun's parallel workers share it: the first to need it
 * builds it while the others wait.
 */

const projectRoot = resolve(import.meta.dirname, "../..");
const cacheRoot = join(projectRoot, "node_modules/.cache/timber-test-pages");

/** The pages a browser test can open: each `*-page.tsx` in this folder. */
const PAGES = readdirSync(import.meta.dirname).filter(name => name.endsWith("-page.tsx")).sort();

/** How long a worker waits for another worker's build before giving up: under the 30 seconds `bun run test` gives a test, so this error is the one shown. */
const BUILD_WAIT = 25_000;

/** Every file under `folder`, as sorted paths. */
function filesUnder(folder: string): string[] {
	return readdirSync(folder, { recursive: true, withFileTypes: true })
		.filter(entry => entry.isFile())
		.map(entry => join(entry.parentPath, entry.name))
		.sort();
}

/**
 * A hash of what the build reads: the app's source, the pages, this file,
 * Vite's config, and the installed packages. Left out: the devkit's files
 * other than its package.json, packages changed by hand in node_modules, and
 * NODE_ENV (always "test" under `bun test`). Delete the cache after those.
 */
function sourceHash(): string {
	const hash = createHash("sha256");
	const inputs = [
		...filesUnder(join(projectRoot, "src")),
		...PAGES.map(page => join(import.meta.dirname, page)),
		import.meta.filename,
		...["vite.config.ts", "package.json", "bun.lock", "tsconfig.json", ".hutch/devkit/package.json"].map(file => join(projectRoot, file)),
	];
	for (const file of inputs) {
		hash.update(relative(projectRoot, file));
		hash.update(existsSync(file) ? readFileSync(file) : "missing");
	}
	return hash.digest("hex").slice(0, 16);
}

/** The scripts and stylesheets each page loads, from Vite's manifest, by page file name. */
export type PageAssets = Record<string, { script: string; styles: string[] }>;

export interface ManifestChunk { file: string; css?: string[]; imports?: string[]; isEntry?: boolean; src?: string }

/** The stylesheets a chunk needs, its own and those of the chunks it imports, each once, in the order Vite would link them. */
export function stylesOf(manifest: Record<string, ManifestChunk>, chunk: ManifestChunk, seen = new Set<ManifestChunk>()): string[] {
	if (seen.has(chunk)) return [];
	seen.add(chunk);
	const imported = (chunk.imports ?? []).flatMap(key => manifest[key] ? stylesOf(manifest, manifest[key], seen) : []);
	return [...new Set([...imported, ...(chunk.css ?? [])])];
}

async function buildPages(outDir: string): Promise<void> {
	await build({
		configFile: join(projectRoot, "vite.config.ts"),
		logLevel: "silent",
		// React's development build, as the dev server served, so StrictMode and React's checks still run.
		mode: "development",
		// The phone's pages (phone-demo-page.tsx, phone-keep-page.tsx) are the demo, as `bun run dev:phone` defines it; no other page reads these.
		define: { "process.env.NODE_ENV": JSON.stringify("development"), __PHONE_DEMO__: "true", __PHONE_BUILD__: JSON.stringify("test") },
		build: {
			outDir,
			emptyOutDir: true,
			manifest: "manifest.json",
			minify: false,
			sourcemap: false,
			reportCompressedSize: false,
			rollupOptions: { input: Object.fromEntries(PAGES.map(page => [page.replace(/\.tsx$/, ""), join(import.meta.dirname, page)])) },
		},
	});
	const manifest = JSON.parse(await readFile(join(outDir, "manifest.json"), "utf8")) as Record<string, ManifestChunk>;
	const assets: PageAssets = {};
	for (const chunk of Object.values(manifest)) {
		const page = PAGES.find(name => chunk.isEntry && chunk.src?.endsWith(`tests/support/${name}`));
		if (page) assets[page] = { script: `/${chunk.file}`, styles: stylesOf(manifest, chunk).map(file => `/${file}`) };
	}
	if (Object.keys(assets).length !== PAGES.length) throw new Error(`The test page build is missing a page: ${PAGES.filter(page => !assets[page]).join(", ")}`);
	await writeFile(join(outDir, "pages.json"), JSON.stringify(assets));
}

/** How long a build may hold its lock. A build takes seconds, so a lock this old is left by a process that died or whose pid was reused. */
const LOCK_LIFE = 2 * 60 * 1000;

/** Whether a lock will never be let go: its process is gone, or it is older than any build takes. */
async function lockIsStale(lock: string): Promise<boolean> {
	const made = (await stat(lock).catch(() => null))?.mtimeMs;
	if (made === undefined) return false;
	if (Date.now() - made > LOCK_LIFE) return true;
	const pid = Number(await readFile(join(lock, "pid"), "utf8").catch(() => ""));
	if (!pid) return false;
	try {
		process.kill(pid, 0);
		return false;
	} catch {
		return true;
	}
}

/** How long since its last use a build for other sources is kept: another run may still be serving it. */
const KEEP_OLD_BUILDS = 24 * 60 * 60 * 1000;

/** Remove the builds for other sources, and leftovers, that no run has used for a day. */
async function pruneOldBuilds(cacheRoot: string, key: string): Promise<void> {
	for (const entry of readdirSync(cacheRoot)) {
		if (entry.startsWith(key)) continue;
		const path = join(cacheRoot, entry);
		const used = (await stat(path).catch(() => null))?.mtimeMs;
		if (used !== undefined && Date.now() - used > KEEP_OLD_BUILDS) await rm(path, { recursive: true, force: true });
	}
}

/**
 * Take the build lock, or answer false while another process holds it. A
 * stale lock is renamed away and removed, and taken on a later try. Two
 * waiters that both find it stale can still both build in a rare race, so
 * each builds into a folder of its own and only the first one stays.
 */
export async function takeLock(lock: string): Promise<boolean> {
	if (await mkdir(lock).then(() => true, () => false)) {
		await writeFile(join(lock, "pid"), String(process.pid));
		return true;
	}
	if (!await lockIsStale(lock)) return false;
	const away = `${lock}.stale-${process.pid}`;
	if (await rename(lock, away).then(() => true, () => false)) await rm(away, { recursive: true, force: true });
	return false;
}

/** Let go of the lock, when it is still this process's own. */
export async function releaseLock(lock: string): Promise<void> {
	if (await readFile(join(lock, "pid"), "utf8").catch(() => "") === String(process.pid)) await rm(lock, { recursive: true, force: true });
}

/** Build the pages for `key` into the cache, while holding its lock. */
async function buildUnderLock(cacheRoot: string, key: string, lock: string): Promise<void> {
	const folder = join(cacheRoot, key);
	const temporary = join(cacheRoot, `${key}.building-${process.pid}`);
	try {
		await pruneOldBuilds(cacheRoot, key);
		await buildPages(temporary);
		if (existsSync(join(folder, "pages.json"))) return;
		await rm(folder, { recursive: true, force: true });
		await rename(temporary, folder);
	} finally {
		await rm(temporary, { recursive: true, force: true });
		await releaseLock(lock);
	}
}

let built: Promise<{ folder: string; assets: PageAssets }> | null = null;

/**
 * The folder of the built pages and what each loads, building them first when
 * the sources changed since the last build. Delete
 * node_modules/.cache/timber-test-pages to build them again regardless.
 */
export function testPages(): Promise<{ folder: string; assets: PageAssets }> {
	built ??= (async () => {
		const key = sourceHash();
		const folder = join(cacheRoot, key);
		const lock = join(cacheRoot, `${key}.lock`);
		const ready = join(folder, "pages.json");
		const deadline = performance.now() + BUILD_WAIT;
		await mkdir(cacheRoot, { recursive: true });
		while (!existsSync(ready)) {
			if (performance.now() > deadline) throw new Error(`The test pages were not built in ${BUILD_WAIT / 1000} seconds. Remove ${lock} if no test run is building them.`);
			if (await takeLock(lock)) await buildUnderLock(cacheRoot, key, lock);
			else await Bun.sleep(100);
		}
		// Used now, so a run with other sources does not prune it as old.
		const now = new Date();
		await utimes(folder, now, now).catch(() => {});
		return { folder, assets: JSON.parse(await readFile(ready, "utf8")) as PageAssets };
	})();
	return built;
}
