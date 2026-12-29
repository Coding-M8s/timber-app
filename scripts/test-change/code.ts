// What a change to one TypeScript file reaches inside it (issue 1509; docs/test-change.md): the functions whose
// behavior it can change, whether loading the file does something else, and the exported names others must be
// asked about. Pure: parsed files in, sets out.
import { type Item, type Module, type Unit, chainOf } from "./units";

export interface Reach {
	/** The keys of the functions, as they were before the change. */
	functions: Set<string>;
	/** Why everything that loads the file is reached, or null. */
	load: string | null;
	/** Exported names whose value changed: each file that imports one must be looked at. */
	exports: Set<string>;
}

const nothing = (): Reach => ({ functions: new Set(), load: null, exports: new Set() });

/**
 * What reads these names in a file: its functions, and its top-level declarations, whose own names are then
 * changed too. A top-level statement that does something with one reaches everything that loads the file.
 */
export function spread(module: Module, names: Iterable<string>, reach: Reach = nothing()): Reach {
	// A set grows while it is gone through, and holds each name once.
	const changed = new Set(names);
	for (const name of changed) {
		for (const [exported, local] of module.exports) if (local === name) reach.exports.add(exported);
		for (const unit of module.functions) if (unit.refs.has(name)) reach.functions.add(unit.key);
		for (const declared of throughItems(module, name, reach)) changed.add(declared);
	}
	return reach;
}

/** The names of the top-level values made from a name, noting when a statement that does something reads it. */
function throughItems(module: Module, name: string, reach: Reach): string[] {
	const items = module.items.filter(item => reads(item, name));
	if (items.some(item => item.impure)) reach.load ??= `top-level code uses ${name}, which changed`;
	return items.flatMap(item => item.names);
}

/** Whether a top-level statement makes something else of a name: a function's own statement only names it. */
const reads = (item: Item, name: string): boolean => item.kind !== "function" && item.refs.has(name) && !item.names.includes(name);

const textByName = (module: Module): Map<string, string> => {
	const found = new Map<string, string>();
	for (const item of module.items) for (const name of item.names) found.set(name, `${found.get(name) ?? ""}${item.text}`);
	return found;
};

/** The names whose declaration or import is new, gone, or different. */
function changedNames(before: Module, after: Module): Set<string> {
	const names = new Set<string>();
	const differ = (one: Map<string, string>, two: Map<string, string>) => {
		for (const name of new Set([...one.keys(), ...two.keys()])) if (one.get(name) !== two.get(name)) names.add(name);
	};
	differ(textByName(before), textByName(after));
	const imports = (module: Module) => new Map([...module.imports].map(([local, { from, imported }]) => [local, `${imported} of ${from}`]));
	differ(imports(before), imports(after));
	return names;
}

/** What loading a file does, in order. */
const doings = (module: Module): string => [...module.items.filter((item: Item) => item.impure).map(item => item.text), ...module.effects].join("\n");

/** Which of the modules both versions ask for come before each module imported for what it does. */
function effectOrder(module: Module, other: Module): string {
	const both = [...new Set(module.requests.filter(source => other.requests.includes(source)))];
	return module.effects.filter(effect => both.includes(effect)).map(effect => `${effect}: ${both.slice(0, both.indexOf(effect)).sort().join(" ")}`).join("\n");
}

const reexports = (module: Module): Map<string, string> => new Map(module.reexports.map(entry => [entry.exported === "*" ? `* of ${entry.from}` : entry.exported, `${entry.imported} of ${entry.from}`]));

/** Exported names that are new, gone, or another thing now. */
function changedExports(before: Module, after: Module, reach: Reach): void {
	for (const [exported, local] of before.exports) if (after.exports.get(exported) !== local) reach.exports.add(exported);
	const [old, next] = [reexports(before), reexports(after)];
	for (const [name, source] of old) {
		if (next.get(name) === source) continue;
		if (name.startsWith("* of ")) reach.load ??= "an export * changed";
		else reach.exports.add(name);
	}
	// A name of the file's own takes the place of the same name from an `export *`.
	const star = [...old.keys()].some(name => name.startsWith("* of "));
	if (star && [...after.exports.keys()].some(name => !before.exports.has(name))) reach.load ??= "an export was added beside an export *";
}

/** The longest run of the same texts, in order, as pairs of positions. */
function common(one: string[], two: string[]): [number, number][] {
	const lengths = Array.from({ length: one.length + 1 }, () => new Array<number>(two.length + 1).fill(0));
	for (let a = one.length - 1; a >= 0; a -= 1) {
		for (let b = two.length - 1; b >= 0; b -= 1) lengths[a]![b] = one[a] === two[b] ? lengths[a + 1]![b + 1]! + 1 : Math.max(lengths[a + 1]![b]!, lengths[a]![b + 1]!);
	}
	const pairs: [number, number][] = [];
	for (let a = 0, b = 0; a < one.length && b < two.length;) {
		if (one[a] === two[b]) pairs.push([a++, b++]);
		else if (lengths[a + 1]![b]! >= lengths[a]![b + 1]!) a += 1;
		else b += 1;
	}
	return pairs;
}

const byChain = (units: Unit[]): Map<string, Unit[]> => {
	const found = new Map<string, Unit[]>();
	for (const unit of units) found.set(chainOf(unit.key), [...(found.get(chainOf(unit.key)) ?? []), unit]);
	return found;
};

/** Which function of a chain each of them is: by place when as many are left, or by what they say, in order. */
function alignChain(units: Unit[], others: Unit[]): [Unit, { key: string; same: boolean }][] {
	// As many as before: what is around them may not change when two swap or move up, so each place must be compared.
	if (units.length === others.length) return units.map((unit, at) => [unit, { key: others[at]!.key, same: unit.text === others[at]!.text }]);
	const pairs = common(units.map(unit => unit.text), others.map(unit => unit.text));
	const taken = new Set(pairs.map(([, b]) => b));
	const left = others.filter((_unit, at) => !taken.has(at));
	const matched = new Map(pairs.map(([a, b]) => [a, b]));
	// With some left over on both sides, two may have swapped beside the one added or gone: none can be taken for the same.
	const mixed = left.length > 0 && pairs.length < units.length;
	return units.flatMap((unit, at): [Unit, { key: string; same: boolean }][] => {
		const same = matched.get(at);
		if (same !== undefined) return [[unit, { key: others[same]!.key, same: !mixed }]];
		const other = left.shift();
		return other ? [[unit, { key: other.key, same: false }]] : [];
	});
}

/**
 * Which function of `after` each of `before` is, among those of one chain of names, and whether it says the same.
 * One added among them moves no other.
 */
export function align(before: Unit[], after: Unit[]): Map<string, { key: string; same: boolean }> {
	const next = byChain(after);
	const found = new Map<string, { key: string; same: boolean }>();
	for (const [chain, units] of byChain(before)) {
		for (const [unit, other] of alignChain(units, next.get(chain) ?? [])) found.set(unit.key, other);
	}
	return found;
}

/** The functions that are gone or written differently. A function that is only new is reached through what calls it. */
function changedFunctions(before: Module, after: Module): string[] {
	const now = align(before.functions, after.functions);
	return before.functions.filter(unit => now.get(unit.key)?.same !== true).map(unit => unit.key);
}

/** What the change from `before` to `after` reaches in the file. */
export function compareModules(before: Module, after: Module): Reach {
	const reach = nothing();
	for (const key of changedFunctions(before, after)) reach.functions.add(key);
	if (doings(before) !== doings(after)) reach.load = "top-level code that does something changed";
	if (effectOrder(before, after) !== effectOrder(after, before)) reach.load ??= "an import made for what it does moved past another";
	changedExports(before, after, reach);
	return spread(before, changedNames(before, after), reach);
}

/** Every module a file loads when it is loaded, styles included. */
export function sources(module: Module): string[] {
	return module.requests;
}

/** The names of `before` that are still in `after` but not in the same order: those outside a longest run kept in order. */
export function reordered(before: string[], after: string[]): string[] {
	const kept = before.filter(name => after.includes(name));
	const order = after.filter(name => before.includes(name));
	const stayed = new Set(common(kept, order).map(([at]) => kept[at]!));
	return kept.filter(name => !stayed.has(name));
}

/** Whether loading a module does anything others can see, style sheets apart. */
export const loadsSomething = (module: Module): boolean => module.items.some(item => item.impure) || module.effects.length > 0;
