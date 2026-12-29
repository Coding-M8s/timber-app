// Where the test map comes from (issue 1509; docs/test-change.md): a file named by the caller, or one kept
// in the repository's Git folder, which every worktree shares, downloaded from GitHub when there is none.
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { MAP_VERSION, type TestMap, mergeMaps } from "../record/format";
import { git, run } from "./git";

export const keptMap = (root: string): string => join(resolve(root, git(root, "rev-parse", "--git-common-dir").trim()), "timber-test-map.json.gz");

/** Download the newest map that was recorded on main. Answers why it could not be, or null. */
export function fetchMap(root: string, to: string): string | null {
	const listed = run(root, ["gh", "run", "list", "--workflow", "record.yml", "--branch", "main", "--status", "success", "--limit", "1", "--json", "databaseId"]);
	if (listed.code !== 0) return `gh could not list the recordings: ${listed.stderr.trim()}`;
	const [newest] = JSON.parse(listed.stdout || "[]") as { databaseId: number }[];
	if (!newest) return "no recording on main has a map (gh workflow run record.yml --ref main makes one)";
	const folder = mkdtempSync(join(tmpdir(), "test-map-"));
	try {
		const got = run(root, ["gh", "run", "download", String(newest.databaseId), "--pattern", "test-map-*", "--dir", folder]);
		if (got.code !== 0) return `gh could not download the map of run ${newest.databaseId}: ${got.stderr.trim()}`;
		const failed = keepUnited(folder, to);
		return failed === null ? null : `run ${newest.databaseId} ${failed}`;
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** Keep every map under `folder`, one for each attempt of a run, as one: code that runs only sometimes is else missed. */
export function keepUnited(folder: string, to: string): string | null {
	const found = readdirSync(folder, { recursive: true, encoding: "utf8" }).filter(path => path.endsWith("map.json.gz"));
	if (found.length === 0) return "has no map";
	const maps = found.map(path => readMap(join(folder, path)));
	const broken = maps.find(map => typeof map === "string");
	if (broken !== undefined) return `has a map that cannot be used: ${broken}`;
	try {
		writeFileSync(`${to}.tmp`, Bun.gzipSync(JSON.stringify(mergeMaps(maps as TestMap[]))));
	} catch (error) {
		return `has maps that cannot be united: ${String(error)}`;
	}
	renameSync(`${to}.tmp`, to);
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
