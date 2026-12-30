// Where the test map comes from (issue 1509; docs/test-change.md): a file named by the caller, or one kept
// in the repository's Git folder, which every worktree shares, downloaded from GitHub when there is none,
// and again when a newer one is found by the look made once a day (issue 1559). The kept file's time is when
// that was last looked for.
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MAP_VERSION, type TestMap, mergeMaps } from "../record/format";
import { git, haveCommit, run } from "./git";

export const keptMap = (root: string): string => join(resolve(root, git(root, "rev-parse", "--git-common-dir").trim()), "timber-test-map.json.gz");

const LOOK_EVERY_MS = 24 * 60 * 60 * 1000;
/** A network that answers nothing must not hold up a test run. */
const LIST_MS = 20_000;
const DOWNLOAD_MS = 120_000;

/** Whether a day has passed since the last look. Its time is then now, so that a look that fails waits a day too. */
export function takeLook(kept: string, now = new Date()): boolean {
	try {
		if (now.getTime() - statSync(kept).mtimeMs < LOOK_EVERY_MS) return false;
		utimesSync(kept, now, now);
		return true;
	} catch {
		// Where the time cannot be written, a look would be made on every run.
		return false;
	}
}

/** A run of record.yml that has a map. */
export interface Recording {
	databaseId: number;
	headSha: string;
	createdAt: string;
}

/**
 * The newest recording on main, undefined when there is none, or why they could not be listed. By hand or
 * nightly, one is a workflow_dispatch: a pull request's run is not one, whatever its branch is named.
 */
export function newestRecording(root: string, runner: typeof run = run): Recording | string | undefined {
	const listed = runner(root, ["gh", "run", "list", "--workflow", "record.yml", "--branch", "main", "--event", "workflow_dispatch", "--status", "success", "--limit", "1", "--json", "databaseId,headSha,createdAt"], LIST_MS);
	if (listed.code !== 0) return `gh could not list the recordings: ${listed.stderr.trim()}`;
	return (JSON.parse(listed.stdout || "[]") as Recording[])[0];
}

/** The kept map, or a newer one of main's where a day has passed since the last look. */
export function newerMap(root: string, kept: string, map: TestMap): TestMap | string {
	if (!takeLook(kept)) return map;
	// Apart from what is said, so that --paths stays a list of files.
	console.warn("Looking for a newer test map on main.");
	// What fails, thrown or answered, leaves the kept map in use: it is replaced only by a whole new one.
	try {
		fetchMap(root, kept, map.commit);
	} catch {
		return map;
	}
	return readMap(kept);
}

/** Download the newest map that was recorded on main, unless it is of `have`. Answers why it could not be, or null. */
export function fetchMap(root: string, to: string, have?: string): string | null {
	const newest = newestRecording(root);
	if (typeof newest === "string") return newest;
	if (!newest) return "no recording on main has a map (gh workflow run record.yml --ref main makes one)";
	if (newest.headSha === have) return null;
	const folder = mkdtempSync(join(tmpdir(), "test-map-"));
	try {
		const got = run(root, ["gh", "run", "download", String(newest.databaseId), "--pattern", "test-map-*", "--dir", folder], DOWNLOAD_MS);
		if (got.code !== 0) return `gh could not download the map of run ${newest.databaseId}: ${got.stderr.trim()}`;
		const failed = keepUnited(folder, to, commit => haveCommit(root, commit));
		return failed === null ? null : `run ${newest.databaseId} ${failed}`;
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/**
 * Keep every map under `folder`, one for each attempt of a run, as one: code that runs only sometimes is else missed.
 * A map whose commit is not `here` could choose nothing, and does not take the place of the one kept.
 */
export function keepUnited(folder: string, to: string, here: (commit: string) => boolean): string | null {
	const found = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(path => path.endsWith("map.json.gz"));
	if (found.length === 0) return "has no map";
	const maps = found.map(path => readMap(join(folder, path)));
	const broken = maps.find(map => typeof map === "string");
	if (broken !== undefined) return `has a map that cannot be used: ${broken}`;
	// Its own name: two worktrees may look at once.
	const written = `${to}.${process.pid}.tmp`;
	try {
		const united = mergeMaps(maps as TestMap[]);
		if (!here(united.commit)) return `has a map of a commit that cannot be fetched: ${united.commit}`;
		writeFileSync(written, Bun.gzipSync(JSON.stringify(united)));
		renameSync(written, to);
	} catch (error) {
		rmSync(written, { force: true });
		return `has maps that cannot be united or kept: ${String(error)}`;
	}
	return null;
}

/** The map in a file, or why it cannot be used. */
export function readMap(path: string): TestMap | string {
	if (!existsSync(path)) return `there is no test map at ${path}`;
	let map: TestMap;
	try {
		const bytes = readFileSync(path);
		map = JSON.parse(path.endsWith(".gz") ? new TextDecoder().decode(Bun.gunzipSync(bytes)) : bytes.toString()) as TestMap;
	} catch (error) {
		return `the test map at ${path} cannot be read: ${String(error)}`;
	}
	return unusable(map) ?? map;
}

function unusable(map: TestMap): string | null {
	if (map.version !== MAP_VERSION) return `the test map is of version ${map.version}, not ${MAP_VERSION}`;
	if (!map.tests || !map.source || !map.builds) return "the test map lacks its records";
	if (map.platform !== "linux") return `the test map was recorded on ${map.platform}`;
	return /^[0-9a-f]{40}$/.test(map.commit) ? null : "the test map was recorded on a tree with changes of its own";
}
