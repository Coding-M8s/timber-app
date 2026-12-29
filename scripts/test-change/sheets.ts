// From a change of a style sheet to the tests it reaches (issue 1509; docs/test-change.md): those that used a
// changed rule, and for a rule no record knows, those that could show what its selector matches.
import { Choosing, Tier } from "./choice";
import { align, spread } from "./code";
import { apply, followExports, loadersOf } from "./follow";
import { isCode } from "./project";
import { type SheetChange, compareSheets, neededClasses, variableReads } from "./styles";
import type { Code } from "./units";

/** Classes that packages make, which no source of the app's spells whole. */
const FROM_PACKAGES = /^(cm-|xterm)/;

/** Whether these words spell a class, whole or as a part it is put together from. */
function spells(words: Set<string>, name: string): boolean {
	if (words.has(name)) return true;
	for (const word of words) {
		if (word.length < 3) continue;
		if (word.startsWith("^") && name.startsWith(word.slice(1))) return true;
		if (word.startsWith("$") && name.endsWith(word.slice(1))) return true;
	}
	return false;
}

const usesClass = (rule: string, name: string): boolean => new RegExp(`\\.${name}(?![\\w-])`).test(rule);

export class Sheets {
	private readonly classes = new Map<string, Set<string> | null>();

	constructor(private readonly choosing: Choosing) {}

	/** The tests that could show an element of a class, or null when that cannot be told. */
	private showing(name: string): Set<string> | null {
		let found = this.classes.get(name);
		if (found === undefined) {
			found = FROM_PACKAGES.test(name) ? null : this.spelling(name);
			this.classes.set(name, found);
		}
		return found;
	}

	/** The sources whose strings can name a class: the app's, and what else is followed by function. */
	private sources(): string[] {
		const { tree } = this.choosing.project;
		return tree.files().filter(file => isCode(file) && (file.startsWith("src/") || this.choosing.input.map.source[file] !== undefined));
	}

	/** The tests that run or name what spells `name`, or null when no source does. */
	private spelling(name: string): Set<string> | null {
		const tests = new Set<string>();
		let spelled = false;
		for (const file of this.sources()) spelled = this.inFile(file, name, tests) || spelled;
		if (!spelled) return null;
		for (const [test, record] of this.choosing.records.tests) {
			if (record.rules?.some(rule => usesClass(rule, name)) || (record.sheets && this.choosing.text(test).includes(name))) tests.add(test);
		}
		return tests;
	}

	/** Add the tests that run what spells `name` in a file, and answer whether anything there does. */
	private inFile(file: string, name: string, tests: Set<string>): boolean {
		const module = this.choosing.project.current(file);
		if (!module) return false;
		const has = (code: Code) => spells(code.words, name);
		const units = module.functions.filter(has);
		const items = module.items.filter(has);
		if (units.length === 0 && items.length === 0) return false;
		// What runs a new file changed to import it, and is picked for that.
		if (this.choosing.project.tree.before(file) === null) return true;
		const reach = spread(module, items.flatMap(item => item.names));
		for (const unit of units) reach.functions.add(unit.key);
		// A word in a top-level statement that binds no name may be used by anything that loads the file.
		if (items.some(item => item.names.length === 0)) reach.load ??= `it spells ${name}`;
		// What follows a function knows it by its key before the change. A new one is run by what changed to call it.
		const now = align(this.choosing.project.old(file)?.functions ?? [], module.functions);
		const before = new Map([...now].map(([key, other]) => [other.key, key]));
		reach.functions = new Set([...reach.functions].flatMap(key => before.get(key) ?? []));
		// Followed aside: nothing changed here, and only the tests that could show the class are wanted.
		const aside = new Choosing(this.choosing.input, this.choosing.records);
		apply(aside, file, reach);
		followExports(aside);
		for (const { file: test } of aside.picked()) tests.add(test);
		return true;
	}

	/** Of `users`, those that could show what a rule's selectors match. */
	private matching(key: string, users: string[]): string[] {
		const selectors = neededClasses(key);
		if (selectors === null) return users;
		const found = new Set<string>();
		for (const classes of selectors) {
			const shown = classes.map(name => this.showing(name)).filter(tests => tests !== null);
			if (shown.length === 0) return users;
			// An element must have every class of the selector.
			for (const test of users) if (shown.every(tests => tests.has(test))) found.add(test);
		}
		return [...found];
	}

	/** The tests that used a rule of `sheet`, and of those whose record of rules is short, those that could. */
	private using(key: string, users: string[]): string[] {
		const { tests } = this.choosing.input.map;
		const partial = users.filter(test => tests[test]?.rulesPartial !== undefined);
		const used = users.filter(test => tests[test]?.rules?.includes(key));
		return partial.length === 0 ? used : [...new Set([...used, ...this.matching(key, partial)])];
	}

	/** The custom properties that read any of `names`, through however many others, `names` included. */
	private reading(names: string[]): Set<string> {
		const { tree } = this.choosing.project;
		const declared = tree.files().filter(file => file.endsWith(".css")).flatMap(file => variableReads(tree.after(file) ?? ""));
		const found = new Set(names);
		for (let size = 0; size !== found.size;) {
			size = found.size;
			for (const { set, reads } of declared) if (reads.some(name => found.has(name))) found.add(set);
		}
		return found;
	}

	/** The tests that can tell when these custom properties change. */
	private consumers(names: string[], users: string[]): string[] {
		const all = [...this.reading(names)];
		const { rules, sheets } = this.rulesReading(all);
		const spelled = new Set<string>();
		for (const file of this.sources()) for (const name of all) this.inFile(file, name, spelled);
		const found = new Set(users.filter(test => spelled.has(test) || all.some(name => this.choosing.text(test).includes(name))));
		for (const rule of rules) for (const test of this.using(rule, users)) found.add(test);
		for (const sheet of sheets) for (const test of this.choosing.records.naming("sheets", sheet)) found.add(test);
		return [...found];
	}

	/** The rules that read one of these properties, and the sheets that read one outside a rule, as in an animation. */
	private rulesReading(names: string[]): { rules: Set<string>; sheets: string[] } {
		const { tree } = this.choosing.project;
		const rules = new Set<string>();
		const sheets: string[] = [];
		const uses = new RegExp(`var\\(\\s*(${names.join("|")})(?![\\w-])`);
		for (const file of tree.files().filter(path => path.endsWith(".css"))) {
			const source = tree.after(file) ?? "";
			if (!uses.test(source)) continue;
			// What reads one of them is what changes when those reads are taken away.
			const change = compareSheets(source, source.replace(new RegExp(uses.source, "g"), "var(--none"));
			for (const key of change.changed) rules.add(key);
			if (change.whole !== null) sheets.push(file);
		}
		return { rules, sheets };
	}

	/** The tests whose pages can load a sheet: those that loaded it, or for a new one what brings it in. */
	private users(path: string, added: boolean): string[] {
		const known = this.choosing.records.naming("sheets", path);
		return added ? [...new Set([...known, ...loadersOf(this.choosing, path), ...this.broughtInBy(path)])] : known;
	}

	/** A sheet that another sheet brings in is on that one's pages. */
	private broughtInBy(path: string): string[] {
		const { project, records } = this.choosing;
		const name = path.slice(path.lastIndexOf("/") + 1);
		const around = project.tree.files().filter(file => file.endsWith(".css") && file !== path && project.tree.after(file)?.includes(name));
		return around.flatMap(sheet => records.naming("sheets", sheet));
	}

	/** Pick what a change between two versions of a sheet reaches. */
	private apply(path: string, change: SheetChange, users: string[]): void {
		if (change.whole !== null) return this.choosing.add(users, Tier.broad, `loads ${path}: ${change.whole}`);
		for (const key of change.changed) this.choosing.add(this.using(key, users), Tier.direct, `uses the rule ${key} of ${path}`);
		for (const key of change.added) this.choosing.add(this.matching(key, users), Tier.broad, `could show ${key}, new in ${path}`);
		const names = [...new Set(change.variables.flatMap(entry => entry.names))];
		if (names.length > 0) this.choosing.add(this.consumers(names, users), Tier.direct, `reads ${names.join(", ")} of ${path}`);
	}

	/** A sheet that differs between the two versions of the tree. */
	change(path: string): void {
		const { tree } = this.choosing.project;
		const before = tree.before(path);
		this.apply(path, compareSheets(before, tree.after(path)), this.users(path, before === null));
	}

	/** A sheet that pages did not load before and now do, through `importer`. */
	loaded(path: string, importer: string): void {
		const { tests } = this.choosing.input.map;
		const pages = loadersOf(this.choosing, importer).filter(test => tests[test]?.sheets?.length || tests[test]?.builds?.length);
		this.apply(path, compareSheets(null, this.choosing.project.tree.after(path)), pages);
	}

	/** A sheet that pages loaded through `importer` and now do not. */
	unloaded(path: string, importer: string): void {
		const { tests } = this.choosing.input.map;
		const had = loadersOf(this.choosing, importer).filter(test => tests[test]?.sheets?.includes(path));
		this.apply(path, compareSheets(this.choosing.project.tree.after(path), null), had);
	}

	/** A sheet that now applies before one it applied after, or the other way. */
	reordered(path: string): void {
		this.choosing.add(this.choosing.records.naming("sheets", path), Tier.broad, `loads ${path}: the order of its imports changed`);
	}
}
