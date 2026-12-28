// The map of what each test file uses (docs/test-records.md): its form, how several recordings become one, and how
// two are compared. Reading it needs nothing else of the recorder but `functions.ts` for a changed file.
import type { FunctionRange } from "./functions";

export const MAP_VERSION = 1;

/** The fields of a record that are lists. */
export const LISTS = ["files", "checked", "absent", "listed", "outside", "packages", "programs", "builds", "sheets", "rules", "skipped", "unknown"] as const;

export type ListField = (typeof LISTS)[number];

/** What one test file uses. An empty field is left out. */
export type TestRecord = Partial<Record<ListField, string[]>> & {
	/** Each file whose load-time code ran, with the numbers of its function bodies that ran. */
	ran?: Record<string, number[]>;
	/** Why the list of used CSS rules may be short. */
	rulesPartial?: string;
};

/** What a page build read besides the files it instrumented. */
export interface BuildRecord {
	files: string[];
	packages: string[];
	/** Paths it looked for and did not find, and folders it listed. */
	absent: string[];
	listed: string[];
}

export interface TestMap {
	version: number;
	commit: string;
	platform: string;
	versions: Record<string, string>;
	source: Record<string, FunctionRange[]>;
	builds: Record<string, BuildRecord>;
	tests: Record<string, TestRecord>;
}

const union = <Value>(...lists: (Value[] | undefined)[]): Value[] => [...new Set(lists.flatMap(list => list ?? []))].sort();

const sortedKeys = <Value>(record: Record<string, Value>): Record<string, Value> => Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)));

/** Everything either record holds. */
export function unite(a: TestRecord, b: TestRecord): TestRecord {
	const result: TestRecord = {};
	const files = union(Object.keys(a.ran ?? {}), Object.keys(b.ran ?? {}));
	if (files.length > 0) result.ran = Object.fromEntries(files.map(file => [file, union(a.ran?.[file], b.ran?.[file]).sort((x, y) => x - y)]));
	for (const field of LISTS) {
		const values = union(a[field], b[field]);
		if (values.length > 0) result[field] = values;
	}
	const partial = a.rulesPartial ?? b.rulesPartial;
	if (partial !== undefined) result.rulesPartial = partial;
	return result;
}

function mergeInto(map: TestMap, next: TestMap): void {
	Object.assign(map.source, next.source);
	for (const [name, build] of Object.entries(next.builds)) {
		const known = map.builds[name];
		map.builds[name] = {
			files: union(known?.files, build.files), packages: union(known?.packages, build.packages),
			absent: union(known?.absent, build.absent), listed: union(known?.listed, build.listed),
		};
	}
	for (const [test, record] of Object.entries(next.tests)) map.tests[test] = unite(map.tests[test] ?? {}, record);
}

/** The parts of one map, such as CI's shards or two recordings, in one. Fails on parts that cannot be one. */
export function mergeMaps(parts: TestMap[]): TestMap {
	const [first] = parts;
	if (!first) throw new Error("No maps to merge.");
	const map: TestMap = { ...first, source: {}, builds: {}, tests: {} };
	for (const part of parts) {
		for (const field of ["version", "commit", "platform"] as const) {
			if (part[field] !== first[field]) throw new Error(`The maps have different ${field}: ${first[field]} and ${part[field]}.`);
		}
		if (JSON.stringify(part.versions) !== JSON.stringify(first.versions)) {
			throw new Error(`The maps were made with different programs: ${JSON.stringify(first.versions)} and ${JSON.stringify(part.versions)}.`);
		}
		mergeInto(map, part);
	}
	return { ...map, source: sortedKeys(map.source), tests: sortedKeys(map.tests) };
}

/** Give each test file of `tests` that has no record one that says so. */
export function withMissing(map: TestMap, tests: string[]): TestMap {
	const added = tests.filter(test => !Object.hasOwn(map.tests, test)).map((test): [string, TestRecord] => [test, { unknown: ["was not recorded"] }]);
	return { ...map, tests: sortedKeys({ ...map.tests, ...Object.fromEntries(added) }) };
}

/** A record as lines, one for each thing it holds. */
function lines(record: TestRecord): string[] {
	return [
		...Object.entries(record.ran ?? {}).flatMap(([file, numbers]) => numbers.map(number => `ran ${file} ${number}`)),
		...LISTS.flatMap(field => (record[field] ?? []).map(value => `${field} ${value}`)),
		...(record.rulesPartial === undefined ? [] : [`rulesPartial ${record.rulesPartial}`]),
	];
}

export interface Difference {
	test: string;
	/** What only the first map holds, and what only the second. */
	first: string[];
	second: string[];
}

/** A build's record as a test's, to be compared like one. */
const asRecords = (map: TestMap): Record<string, TestRecord> => ({ ...map.tests, ...Object.fromEntries(Object.entries(map.builds).map(([name, build]) => [`build ${name}`, build])) });

/** The test files and builds whose records differ between two maps. */
export function compareMaps(a: TestMap, b: TestMap): Difference[] {
	const only = (from: string[], other: string[]) => {
		const known = new Set(other);
		return from.filter(line => !known.has(line));
	};
	const [first, second] = [asRecords(a), asRecords(b)];
	return union(Object.keys(first), Object.keys(second)).flatMap(test => {
		const [one, two] = [lines(first[test] ?? {}), lines(second[test] ?? {})];
		const difference = { test, first: only(one, two), second: only(two, one) };
		return difference.first.length + difference.second.length > 0 ? [difference] : [];
	});
}

const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** What a map holds, in figures: enough to see at a glance that it is not useless. */
export function summarize(map: TestMap): { tests: number; unknown: Record<string, number>; rulesPartial: number; medianFiles: number; medianFunctions: number } {
	const records = Object.values(map.tests);
	const unknown: Record<string, number> = {};
	for (const record of records) for (const reason of record.unknown ?? []) unknown[reason] = (unknown[reason] ?? 0) + 1;
	return {
		tests: records.length,
		unknown,
		rulesPartial: records.filter(record => record.rulesPartial !== undefined).length,
		medianFiles: median(records.map(record => Object.keys(record.ran ?? {}).length)),
		medianFunctions: median(records.map(record => Object.values(record.ran ?? {}).reduce((sum, numbers) => sum + numbers.filter(number => number > 0).length, 0))),
	};
}
