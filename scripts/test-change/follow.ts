// From a change inside one TypeScript file to the tests it reaches (issue 1509; docs/test-change.md): the
// functions they ran, the file they loaded, and on through every file that imports a changed value.
import { TEST_FILE } from "../test";
import { Choosing, Tier } from "./choice";
import { type Reach, align, spread } from "./code";
import { type Module, chainOf } from "./units";

/** A name for a person to read, from a function's key. */
const readable = (key: string): string => {
	const name = chainOf(key).split("/").filter(Boolean).at(-1);
	return name ? `${name}()` : "a function";
};

/** The number the map knows each function of the file by, under the key it has before the change. */
function numbers(old: Module | null, recorded: Module | null): Map<string, number> {
	const at = new Map((recorded?.functions ?? []).map((unit, index) => [unit.key, index + 1]));
	const matched = align(old?.functions ?? [], recorded?.functions ?? []);
	return new Map([...matched].map(([key, other]) => [key, at.get(other.key)!]));
}

/** The functions that call one by name, keeping its exported names to follow. Null when loading the file uses it. */
function callers(choosing: Choosing, file: string, module: Module, name: string): { keys: string[]; exported: boolean } | null {
	const reach = spread(module, [name]);
	if (reach.load !== null) return null;
	for (const exported of reach.exports) choosing.exported.push([file, exported]);
	return { keys: [...reach.functions], exported: reach.exports.size > 0 };
}

/**
 * The tests that ran a function the map does not have, as far as it can be told: those that ran what calls it by
 * name, and what it is inside. Null when the map lacks one of those, or neither is known. Only a map recorded at
 * another commit lacks a function.
 */
function around(choosing: Choosing, file: string, key: string, recorded: Map<string, number>): string[] | null {
	const module = choosing.project.old(file);
	const names = chainOf(key).split("/");
	const name = names.pop()!;
	const by = module && name ? callers(choosing, file, module, name) : { keys: [], exported: false };
	if (by === null) return null;
	// A top-level function is inside none: the other unnamed ones beside it say nothing about it.
	const outer = names.length === 0 ? [] : (module?.functions.filter(unit => chainOf(unit.key) === names.join("/")).map(unit => unit.key) ?? []);
	const others = [...by.keys, ...outer].filter(other => other !== key);
	if (others.some(other => !recorded.has(other)) || (others.length === 0 && !by.exported)) return null;
	return others.flatMap(other => choosing.records.runners(file, recorded.get(other)!));
}

/** The tests that load a file, and for each way to it that no record has, those that load what imports it. */
export function loadersOf(choosing: Choosing, path: string): string[] {
	const found = new Set<string>();
	const files = new Set([path]);
	for (const file of files) {
		const loaders = choosing.records.loaders(file);
		for (const test of loaders) found.add(test);
		if (loaders.length === 0) for (const importer of choosing.project.importers(file)) files.add(importer);
	}
	return [...found];
}

/** Pick what a change inside `file` reaches, and keep its exported names to follow. */
export function apply(choosing: Choosing, file: string, reach: Reach): void {
	const recorded = numbers(choosing.project.old(file), choosing.project.recorded(file));
	let load = reach.load;
	for (const key of reach.functions) {
		const number = recorded.get(key);
		const tests = number === undefined ? around(choosing, file, key, recorded) : choosing.records.runners(file, number);
		if (tests === null) load ??= `${readable(key)} changed, which the map does not have`;
		else choosing.add(tests, Tier.direct, `runs ${readable(key)} in ${file}`);
	}
	if (load !== null) choosing.add(loadersOf(choosing, file), Tier.broad, `loads ${file}: ${load}`);
	for (const name of reach.exports) choosing.exported.push([file, name]);
}

interface Importer {
	/** The local names that carry the changed value. */
	names: string[];
	/** Where `import()` of the file stands. */
	loads: { functions: string[]; top: boolean };
}

/** How one file takes the name `name` of `file`, and what it passes on. */
function taking(choosing: Choosing, importer: string, module: Module, file: string, name: string): Importer {
	const is = (specifier: string) => choosing.project.resolve(importer, specifier) === file;
	const wanted = (imported: string) => name === "*" || imported === "*" || imported === name;
	const names = [...module.imports].filter(([, binding]) => wanted(binding.imported) && is(binding.from)).map(([local]) => local);
	for (const entry of module.reexports) {
		if (wanted(entry.imported) && is(entry.from)) choosing.exported.push([importer, entry.exported === "*" ? name : entry.exported]);
	}
	const functions = module.functions.filter(unit => [...unit.loads].some(is)).map(unit => unit.key);
	return { names, loads: { functions, top: module.items.some(item => [...item.loads].some(is)) } };
}

/** One file that imports the changed name. */
function followInto(choosing: Choosing, importer: string, file: string, name: string): void {
	const module = choosing.project.old(importer);
	if (!module) return;
	const { names, loads } = taking(choosing, importer, module, file, name);
	if (names.length === 0 && loads.functions.length === 0 && !loads.top) return;
	const reason = `imports ${name === "*" ? "from" : `${name} of`} ${file}, which changed`;
	if (TEST_FILE.test(importer)) return choosing.add(importer, Tier.direct, reason);
	const reach = spread(module, names);
	for (const key of loads.functions) reach.functions.add(key);
	if (loads.top) reach.load ??= reason;
	// A support file or script that is not followed by function is read whole.
	if (!choosing.input.map.source[importer]) choosing.add(choosing.records.naming("files", importer), Tier.direct, `reads ${importer}, which ${reason}`);
	apply(choosing, importer, reach);
}

/** Follow every exported name whose value changed to the files that take it. */
export function followExports(choosing: Choosing): void {
	const seen = new Set<string>();
	for (let at = 0; at < choosing.exported.length; at += 1) {
		const [file, name] = choosing.exported[at]!;
		if (seen.has(`${file}\n${name}`)) continue;
		seen.add(`${file}\n${name}`);
		for (const importer of choosing.project.importers(file)) {
			// A value of package.json is followed into the app; the builds and tests that read it are picked apart.
			if (file !== "package.json" || importer.startsWith("src/")) followInto(choosing, importer, file, name);
		}
	}
}
