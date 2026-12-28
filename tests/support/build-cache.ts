import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { basename, join, relative, resolve } from "node:path";
import { note, RECORD_VARIABLE } from "../../scripts/record/journal";

/**
 * A page built once for a test run and kept, instead of once per test file.
 * The build is kept in a folder named by a hash of everything it is built
 * from, so it is built again only when the sources change. Bun's parallel
 * workers share it: the first to need it builds it while the others wait.
 *
 * NODE_ENV is not hashed (always "test" under `bun test`), nor are packages
 * changed by hand in node_modules. Delete the cache after those.
 */

const projectRoot = resolve(import.meta.dirname, "../..");

/** How long a worker waits for another worker's build before giving up: under the 30 seconds `bun run test` gives a test, so this error is the one shown. */
const BUILD_WAIT = 25_000;

/** The folder a kind of page is kept in. Each kind has its own, so it removes only its own old builds. */
export const cacheFolder = (name: string): string => join(projectRoot, "node_modules/.cache", name);

/** Every file under `folder`, as sorted paths. */
export function filesUnder(folder: string): string[] {
	return readdirSync(folder, { recursive: true, withFileTypes: true })
		.filter(entry => entry.isFile())
		.map(entry => join(entry.parentPath, entry.name))
		.sort();
}

/** What every page of the app is built from: its source, what `src` and the Vite configs read from outside it, and the installed packages. */
export function appSources(): string[] {
	return [
		...filesUnder(join(projectRoot, "src")),
		...["vite.file-icons.ts", "package.json", "bun.lock", "tsconfig.json", "timber-pin.json"].map(file => join(projectRoot, file)),
	];
}

function hashOf(files: string[]): string {
	const hash = createHash("sha256");
	for (const file of files) {
		hash.update(relative(projectRoot, file));
		hash.update(existsSync(file) ? readFileSync(file) : "missing");
	}
	return hash.digest("hex").slice(0, 16);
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

export interface CachedBuild {
	/** Where the builds are kept, one folder for each hash of the inputs. */
	cacheRoot: string;
	/** The files the build reads. */
	inputs: () => string[];
	/** A file every build writes, whose presence in a kept folder says the build is there. */
	marker: string;
	build: (outDir: string) => Promise<unknown>;
}

/** Build into the cache for `key`, while holding its lock. */
async function buildUnderLock({ cacheRoot, marker, build }: CachedBuild, key: string, lock: string): Promise<void> {
	const folder = join(cacheRoot, key);
	const temporary = join(cacheRoot, `${key}.building-${process.pid}`);
	try {
		await pruneOldBuilds(cacheRoot, key);
		await build(temporary);
		if (existsSync(join(folder, marker))) return;
		await rm(folder, { recursive: true, force: true });
		await rename(temporary, folder);
	} finally {
		await rm(temporary, { recursive: true, force: true });
		await releaseLock(lock);
	}
}

/** The folder of the build for the inputs as they are now, building it first when there is none. */
async function keptBuild(options: CachedBuild): Promise<string> {
	const { cacheRoot, inputs, marker } = options;
	const key = hashOf(inputs());
	const folder = join(cacheRoot, key);
	const lock = join(cacheRoot, `${key}.lock`);
	const deadline = performance.now() + BUILD_WAIT;
	await mkdir(cacheRoot, { recursive: true });
	while (!existsSync(join(folder, marker))) {
		if (performance.now() > deadline) throw new Error(`The page was not built in ${BUILD_WAIT / 1000} seconds. Remove ${lock} if no test run is building it.`);
		if (await takeLock(lock)) await buildUnderLock(options, key, lock);
		else await Bun.sleep(100);
	}
	// Used now, so a run with other sources does not prune it as old.
	const now = new Date();
	await utimes(folder, now, now).catch(() => {});
	return folder;
}

/**
 * A function that answers the folder of the built page, which the caller only
 * reads: every test file of every worker shares it. The answer is kept for
 * the life of the process.
 */
export function cachedBuild(options: CachedBuild): () => Promise<string> {
	let built: Promise<string> | null = null;
	return () => built ??= recordedBuild(options) ?? keptBuild(options);
}

/** The test pages' builds, which a recording makes once, apart from the kept ones (scripts/record). */
const RECORDED_BUILDS: Record<string, string> = { "timber-test-pages": "pages", "timber-test-phone-page": "phone-page" };

/**
 * In a recording, the folder of the run's own build, or null otherwise. It is
 * built before the tests are recorded, without hashing the sources, so that a
 * test does not read them all.
 */
function recordedBuild({ cacheRoot, marker, build }: CachedBuild): Promise<string> | null {
	const run = process.env[RECORD_VARIABLE];
	const name = RECORDED_BUILDS[basename(cacheRoot)];
	if (!run || !name) return null;
	note("build", name);
	const folder = join(run, "builds", name);
	return existsSync(join(folder, marker)) ? Promise.resolve(folder) : build(folder).then(() => folder);
}
