// Which tests a change can break (issue 1509; docs/test-change.md), from the map of what each test uses. Pure:
// the change and the map in, tests and reasons out. When in doubt, a test is picked.
import type { TestRecord } from "../record/format";
import { TEST_FILE } from "../test";
import { type Change, Choosing, type Input, type Picked, Tier } from "./choice";
import { compareModules, loadsSomething, reordered, sources, spread } from "./code";
import { apply, followExports, loadersOf } from "./follow";
import { packageChange, lockedChange, wholeSuite } from "./packages";
import { isCode } from "./project";
import { Sheets } from "./sheets";
import { type Module, pragmas } from "./units";

export interface Choice {
	/** Why the whole suite runs, or null. */
	everything: string | null;
	picked: Picked[];
}

/** A test file that reads this many sources whole looks at code as text, comments and all. */
const SWEEPS = 20;

/** Whether two versions of a file differ in no way that running it can tell: in comments and types alone. */
function sameCode(choosing: Choosing, path: string): boolean {
	const { tree } = choosing.project;
	const [before, after] = [tree.before(path), tree.after(path)];
	if (before === null || after === null || !isCode(path) || before === after) return false;
	const [old, next] = [choosing.project.old(path), choosing.project.current(path)];
	return old !== null && next !== null && written(old) === written(next) && pragmas(path, before) === pragmas(path, after);
}

/** A module without its positions, comments, and types, and without what only names a binding. */
function written(module: Module): string {
	const parts = [module.functions.map(unit => `${unit.key}${unit.text}`), module.items.map(item => item.text), [...module.imports], module.effects, module.requests, [...module.exports], module.reexports];
	return JSON.stringify(parts);
}

/** Whether a test reads many sources it does not import: those are read as text. */
function sweeps(choosing: Choosing, test: string): boolean {
	const code = choosing.input.map.tests[test]?.files?.filter(file => isCode(file)) ?? [];
	if (code.length < SWEEPS) return false;
	const imported = choosing.project.loaded([test], file => loadedBy(choosing.project.current(file)));
	return code.filter(file => !imported.has(file)).length >= SWEEPS;
}

/** The folders a path is in, and itself: a new file is looked for, or listed, at any of them. */
function prefixes(path: string): string[] {
	const parts = path.split("/");
	return parts.map((_part, at) => parts.slice(0, at + 1).join("/"));
}

/** The tests of a build, which all depend on what it read. */
function usersOf(choosing: Choosing, builds: string[], reason: string): void {
	for (const build of builds) choosing.add(choosing.records.using(build), Tier.broad, `${reason} (the ${build} build)`);
}

/** A file that was there and is not, or the other way: looking for it or listing its folder answers differently. */
function presence(choosing: Choosing, { path, status }: Change): void {
	const { records } = choosing;
	if (status === "added") {
		for (const at of prefixes(path)) {
			choosing.add(records.naming("absent", at), Tier.direct, `looked for ${at}, which is new`);
			usersOf(choosing, records.builds(build => build.absent.includes(at)), `looks for ${at}, which is new`);
		}
	}
	if (status === "removed") choosing.add(records.naming("checked", path), Tier.direct, `asks whether ${path} is there`);
	for (const folder of [".", ...prefixes(path).slice(0, -1)]) {
		choosing.add(records.naming("listed", folder), Tier.direct, `lists ${folder}, where ${path} was ${status}`);
		usersOf(choosing, records.builds(build => build.listed.includes(folder)), `lists ${folder}, where ${path} was ${status}`);
	}
}

/** The tests that read the file whole, as it was or as text. */
function readers(choosing: Choosing, path: string): void {
	// Every test's Bun reads package.json; what depends on it is picked by what changed in it.
	if (path === "package.json") return;
	const same = !path.startsWith("src/") && sameCode(choosing, path);
	let tests = choosing.records.naming("files", path);
	if (same) tests = tests.filter(test => sweeps(choosing, test));
	choosing.add(tests, Tier.direct, `reads ${path}`);
	if (!same) usersOf(choosing, choosing.records.builds(build => build.files.includes(path)), `reads ${path}`);
}

const loadedBy = (module: Module | null): string[] => (module ? sources(module) : []);
const doesSomething = (module: Module | null): boolean => module !== null && loadsSomething(module);

/** The style sheets that now apply, no longer apply, or apply in another order through a file. */
function restyled(choosing: Choosing, sheets: Sheets, path: string): void {
	const { project } = choosing;
	const before = project.styles(path, file => (project.tree.before(file) === null ? [] : loadedBy(project.old(file))));
	const after = project.styles(path, file => loadedBy(project.current(file)));
	// A sheet that is new or gone is picked for as a change of its own.
	for (const file of after) if (!before.includes(file) && project.tree.before(file) !== null) sheets.loaded(file, path);
	for (const file of before) if (!after.includes(file) && project.tree.after(file) !== null) sheets.unloaded(file, path);
	for (const file of reordered(before, after)) sheets.reordered(file);
}

/** What a file now loads that it did not, and that does something then. */
function firstLoads(choosing: Choosing, path: string, old: Module, next: Module): void {
	const { project } = choosing;
	const before = sources(old);
	const fresh = sources(next).filter(source => !before.includes(source)).flatMap(source => project.resolve(path, source) ?? []);
	if (fresh.length === 0) return;
	const already = project.loaded([path], file => loadedBy(project.tree.before(file) === null ? null : project.old(file)));
	for (const file of project.loaded(fresh, file => loadedBy(project.current(file)))) {
		if (!already.has(file) && !file.endsWith(".css") && doesSomething(project.current(file))) {
			choosing.add(choosing.records.loaders(path), Tier.broad, `loads ${path}: it now loads ${file}, which does something when loaded`);
		}
	}
}

/** Whether the map follows this file by function, or one like it. */
const followed = (choosing: Choosing, path: string): boolean => Boolean(choosing.input.map.source[path]) || /^(src|tests\/support)\//.test(path);

/** A file that was removed: everything that ran a function of it, and what took a name from it. */
function removed(choosing: Choosing, path: string, old: Module): void {
	const reach = spread(old, []);
	for (const unit of old.functions) reach.functions.add(unit.key);
	for (const name of old.exports.keys()) reach.exports.add(name);
	if (loadsSomething(old)) reach.load = "it was removed";
	apply(choosing, path, reach);
}

/** A file of code that is there before and after. */
function changed(choosing: Choosing, sheets: Sheets, path: string): void {
	const { project } = choosing;
	const [old, next] = [project.old(path), project.current(path)];
	if (!old || !next) return apply(choosing, path, { functions: new Set(), load: "it does not parse", exports: new Set() });
	const reach = compareModules(old, next);
	if (pragmas(path, project.tree.before(path)!) !== pragmas(path, project.tree.after(path)!)) reach.load ??= "a comment a tool reads changed";
	apply(choosing, path, reach);
	if (sources(old).join("\n") === sources(next).join("\n")) return;
	restyled(choosing, sheets, path);
	firstLoads(choosing, path, old, next);
}

function code(choosing: Choosing, sheets: Sheets, { path, status }: Change): void {
	if (!isCode(path) || !followed(choosing, path)) return;
	// A new file is reached through the changes of what imports it.
	if (status === "added") choosing.runtime.add(path);
	else if (!sameCode(choosing, path)) {
		if (status === "removed") {
			const old = choosing.project.old(path);
			if (old) removed(choosing, path, old);
		} else {
			choosing.runtime.add(path);
			changed(choosing, sheets, path);
		}
	}
}

/** One test that loads each changed source, and one of each build it is in: a file or page that no longer loads fails. */
function smoke(choosing: Choosing): void {
	const builds = new Map<string, string[]>();
	for (const path of choosing.runtime) {
		const loaders = loadersOf(choosing, path);
		const first = choosing.cheapest(loaders);
		if (first !== undefined) choosing.add(first, Tier.smoke, `loads ${path}: the quickest test that does`);
		for (const test of loaders) {
			for (const build of choosing.input.map.tests[test]?.builds ?? []) builds.set(build, [...(builds.get(build) ?? []), test]);
		}
	}
	for (const [build, tests] of builds) {
		const first = choosing.cheapest(tests);
		if (first !== undefined) choosing.add(first, Tier.smoke, `the quickest test of the ${build} build, which the change is in`);
	}
}

/** Why a record may miss what a test depends on: one that followed all but a page's window, or a browser's last words. */
const NARROW = /^(a page opened a window|a browser was gone)/;

/** Every file a test's record names, with those of its builds and of the tests that share them. */
function touched(choosing: Choosing, record: TestRecord): Set<string> {
	const { map } = choosing.input;
	const found = new Set([...Object.keys(record.ran ?? {}), ...(record.files ?? []), ...(record.sheets ?? [])]);
	for (const name of record.builds ?? []) {
		for (const file of map.builds[name]?.files ?? []) found.add(file);
		for (const test of choosing.records.using(name)) for (const file of [...Object.keys(map.tests[test]?.ran ?? {}), ...(map.tests[test]?.sheets ?? [])]) found.add(file);
	}
	return found;
}

/** The tests whose record says too little: unknown ones, and those the map does not have. */
function unknowns(choosing: Choosing, changes: Change[]): void {
	if (changes.length === 0) return;
	const { map, tests } = choosing.input;
	for (const test of tests) {
		const record = map.tests[test];
		if (!record) {
			choosing.add(test, Tier.broad, "not in the map");
			continue;
		}
		if (!record.unknown) continue;
		const narrow = record.unknown.every(reason => NARROW.test(reason));
		const files = narrow ? touched(choosing, record) : null;
		const reached = files === null || changes.some(change => files.has(change.path) || (change.status === "added" && /^src\//.test(change.path)));
		if (reached) choosing.add(test, Tier.broad, `its record is unknown: ${record.unknown.join("; ")}`);
	}
}

/** What one changed path reaches. */
function reaching(choosing: Choosing, sheets: Sheets, change: Change): void {
	const { path, status } = change;
	if (TEST_FILE.test(path) && status !== "removed") choosing.add(path, Tier.changed, status === "added" ? "new test" : "changed test");
	if (status !== "changed") presence(choosing, change);
	readers(choosing, path);
	code(choosing, sheets, change);
	if (path.endsWith(".css")) sheets.change(path);
	if (path === "package.json") packageChange(choosing);
	if (path === "bun.lock") lockedChange(choosing);
	// A data file the app imports, such as a JSON file.
	if (path.endsWith(".json") && path !== "package.json") choosing.exported.push([path, "*"]);
}

/** Which of the tests there are now this change can break. */
export function pick(input: Input): Choice {
	const choosing = new Choosing(input);
	const everything = wholeSuite(choosing);
	if (everything !== null) {
		for (const test of input.tests) choosing.add(test, Tier.broad, everything);
		return { everything, picked: choosing.picked() };
	}
	const sheets = new Sheets(choosing);
	for (const change of input.changes) {
		choosing.following = change.path;
		reaching(choosing, sheets, change);
	}
	choosing.following = "";
	followExports(choosing);
	smoke(choosing);
	unknowns(choosing, input.changes);
	return { everything: null, picked: choosing.picked() };
}
