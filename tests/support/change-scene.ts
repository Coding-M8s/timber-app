// A project, a change to it, and its test map, all made up, for the rules `bun run test:change` picks by
// (issue 1509).
import type { BuildRecord, TestMap, TestRecord } from "../../scripts/record/format";
import type { Change } from "../../scripts/test-change/choice";
import { type Choice, pick } from "../../scripts/test-change/pick";
import { Project } from "../../scripts/test-change/project";
import { chainOf, parseModule } from "../../scripts/test-change/units";

export type Files = Record<string, string>;

/** A record, its functions named rather than numbered: "" is the file's load-time code. */
export type Uses = Omit<TestRecord, "ran"> & { ran?: Record<string, string[]> };

export interface Scene {
	/** The files the map was recorded on, and where the change starts. */
	before: Files;
	/** What the change writes: null removes a file. */
	change: Record<string, string | null>;
	tests: Record<string, Uses>;
	builds?: Record<string, Partial<BuildRecord>>;
	/** Files whose functions the map follows without one of its tests having run them. */
	recorded?: Files;
	/** Milliseconds by test: 1 where none is given. */
	weights?: Record<string, number>;
}

const code = /\.[cm]?[jt]sx?$/;

function record(before: Files, { ran, ...uses }: Uses): TestRecord {
	if (!ran) return uses;
	const numbers = Object.entries(ran).map(([file, names]) => {
		const functions = parseModule(file, before[file]!)!.functions;
		const numbered = names.flatMap(name => {
			const found = functions.flatMap((unit, at) => (chainOf(unit.key) === name || unit.key === name ? [at + 1] : []));
			if (found.length === 0) throw new Error(`No function ${name} in ${file}: ${functions.map(unit => unit.key).join(", ")}`);
			return found;
		});
		return [file, [0, ...numbered]];
	});
	return { ...uses, ran: Object.fromEntries(numbers) };
}

export function mapOf(scene: Scene): TestMap {
	const source = Object.fromEntries(Object.keys(scene.before).filter(path => code.test(path) && /^(src\/|tests\/support\/.*-page\.)/.test(path)).map(path => [path, []]));
	const builds = Object.fromEntries(Object.entries(scene.builds ?? {}).map(([name, build]) => [name, { files: [], packages: [], absent: [], listed: [], ...build }]));
	const tests = Object.fromEntries(Object.entries(scene.tests).map(([name, uses]) => [name, record(scene.before, uses)]));
	return { version: 1, commit: "0".repeat(40), platform: "linux", versions: {}, source, builds, tests };
}

/**
 * What the scene's change picks. `tests` adds test files there are beside those of the map and the change, and
 * `elsewhere` are files as the map was recorded, where that was not where the change starts.
 */
export function choose(scene: Scene, tests: string[] = [], elsewhere: Files = {}): Choice {
	const before: Files = { ...scene.before, ...scene.recorded };
	const after = new Map(Object.entries(before));
	const changes: Change[] = [];
	for (const [path, text] of Object.entries(scene.change)) {
		if (text === null) after.delete(path);
		else after.set(path, text);
		changes.push({ path, status: text === null ? "removed" : before[path] === undefined ? "added" : "changed" });
	}
	const tree = { before: (path: string) => before[path] ?? null, after: (path: string) => after.get(path) ?? null, recorded: (path: string) => elsewhere[path] ?? before[path] ?? null, files: () => [...after.keys()] };
	const map = mapOf({ ...scene, before: { ...scene.before, ...elsewhere } });
	const project = new Project(tree, changes.filter(change => change.status === "removed").map(change => change.path));
	const named = [...new Set([...Object.keys(scene.tests), ...tests, ...[...after.keys()].filter(path => /\.test\.tsx?$/.test(path))])];
	return pick({ map, changes, project, tests: named, weight: test => scene.weights?.[test] ?? 1 });
}

/** The picked test files, in name order. */
export const picked = (scene: Scene, tests?: string[], elsewhere?: Files): string[] => choose(scene, tests, elsewhere).picked.map(pick => pick.file).sort();
