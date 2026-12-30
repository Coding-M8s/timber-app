import { describe, expect, test } from "bun:test";
import { mergeFile, type MergeResult } from "../src/shared/structural-merge";
import { outlineOf } from "../src/shared/structural-merge/parse";

/** A fixed pseudo-random sequence (mulberry32), so every run makes the same files. */
function random(seed: number): (below: number) => number {
	let state = seed;
	return below => {
		state = (state + 0x6d2b79f5) | 0;
		let value = Math.imul(state ^ (state >>> 15), 1 | state);
		value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
		return (((value ^ (value >>> 14)) >>> 0) / 4294967296) * below | 0;
	};
}

type Next = ReturnType<typeof random>;

/** One entry the generator knows: its name, and its value, which only an entry both sides add shares. */
interface Item { name: string; value: number; was?: Item }

/** A named thing that holds entries: an object, a describe, a function, a section. */
interface Group {
	name: string;
	items: Item[];
	/** Of a documented function: the version its comment names, what was put under the comment, and whether its body moved. */
	doc?: number;
	above?: number[];
	moved?: boolean;
}

interface Shape {
	name: string;
	path: string;
	render: (groups: readonly Group[]) => string;
	/** Matches the start of a group (`g`), or an entry (`n` and `v`, or `v` alone). */
	find: RegExp;
	/** Groups beside the first, so that entries stand in more than one place. */
	nested?: boolean;
	/** Whether an entry has no name of its own, only its value. */
	unnamed?: boolean;
	/** An entry is told from the others by a title that only describes it, as a test is. */
	titled?: boolean;
	/** Whether each group is a function with a doc comment, which the sides also put things under, reword, and move. */
	documented?: boolean;
	/** An entry beside the generated ones that there can be one of only. */
	single?: string;
	/** What else is wrong with a merge of the trial, beside its entries. */
	also?: (trial: Trial, merged: string) => string | null;
}

const lines = (...all: string[]) => all.map(line => `${line}\n`).join("");
const each = (groups: readonly Group[], one: (group: Group) => string, between = "\n") => groups.map(one).join(between);
const items = (group: Group, one: (item: Item) => string, between = "") => group.items.map(one).join(between);

const NAMED = /(?<n>\bn\d+): (?<v>\d+)/.source;

/** One tag of a head; which sort it is goes by its name. */
function tag({ name, value }: Item): string {
	const marks = `data-n="${name}" data-v="${value}"`;
	if (name === "title") return `<title ${marks}>Page ${value}</title>`;
	const sort = Number(name.slice(1)) % 4;
	if (sort === 0) return `<meta name="${name}" content="${value}" ${marks}>`;
	if (sort === 1) return `<link rel="${name}" href="/${value}" ${marks}>`;
	if (sort === 2) return `<link rel="stylesheet" href="${value}.css" ${marks}>`;
	return `<script src="${value}.js" ${marks}></script>`;
}

const head = ([group]: readonly Group[]) => lines("<!doctype html>", "<html>", "<head>", ...group!.items.map(item => `\t${tag(item)}`), "</head>", "<body>", "</body>", "</html>");

/** Where the order of two tags tells: stylesheets and scripts. */
const isOrdered = (name: string) => name !== "title" && Number(name.slice(1)) % 4 > 1;

/** A stylesheet or script each side alone brought, standing next to one another. */
function joined({ base, ours, theirs }: Trial, merged: string): string | null {
	const brought = (side: readonly Group[]) => {
		const had = new Set(base[0]!.items.map(tag));
		return new Set(side[0]!.items.filter(item => isOrdered(item.name) && !had.has(tag(item))).map(tag));
	};
	const [mine, other] = [brought(ours.groups), brought(theirs.groups)];
	const tags = merged.split("\n").map(line => line.trim());
	const together = tags.some((one, at) => {
		const two = tags[at + 1] ?? "";
		const only = (a: string, b: string) => mine.has(a) && !other.has(a) && other.has(b) && !mine.has(b);
		return only(one, two) || only(two, one);
	});
	return together ? "both sides' scripts or stylesheets were joined at one place" : null;
}

const docLine = (group: string, version: number) => `/** Reads what ${group} keeps and hands it on, as version ${version} of the plan says. */`;

/** A function, under its comment and what was put there, with its body moved into another when it was. */
function documented({ name, items: entries, doc, above = [], moved }: Group): string {
	const body = entries.map(i => `\tconst ${i.name} = ${i.value};\n`).join("");
	const comment = doc === undefined ? "" : `${docLine(name, doc)}\n`;
	const under = above.map(id => `export const d${id} = ${id};\n`).join("");
	const head = `${comment}${under}export function ${name}() {\n`;
	return moved ? `${head}\treturn ${name}Now();\n}\n\nfunction ${name}Now() {\n${body}}\n` : `${head}${body}}\n`;
}

const times = (text: string, part: string) => text.split(part).length - 1;

/** The comment the merge must have, or null when the two sides reworded it differently. */
function wantedDoc(was: Group, mine: Group, other: Group): number | null {
	if (mine.doc !== was.doc && other.doc !== was.doc && mine.doc !== other.doc) return null;
	return (mine.doc === was.doc ? other : mine).doc!;
}

const once = (merged: string, part: string) => times(merged, part) === 1;
const putAbove = (group: Group) => group.above ?? [];

function movedOnce(merged: string, name: string, moved: boolean): boolean {
	return [`function ${name}Now()`, `return ${name}Now();`].every(part => times(merged, part) === (moved ? 1 : 0));
}

/** What is wrong with a function's comment, what was put under it, or its moved body. */
function wrongAround(was: Group, mine: Group, other: Group, merged: string): string | null {
	const { name } = was;
	const doc = wantedDoc(was, mine, other);
	if (doc === null) return "merged two rewordings of one comment";
	if (!once(merged, `what ${name} keeps`) || !once(merged, docLine(name, doc))) return "a comment is lost, doubled, or changed";
	if (![...new Set([...putAbove(mine), ...putAbove(other)])].every(id => once(merged, `export const d${id} = ${id};`))) return "a declaration is lost or doubled";
	return movedOnce(merged, name, Boolean(mine.moved || other.moved)) ? null : "a moved body is lost or doubled";
}

function around({ base, ours, theirs }: Trial, merged: string): string | null {
	const named = (groups: readonly Group[], name: string) => groups.find(group => group.name === name)!;
	return base.map(was => wrongAround(was, named(ours.groups, was.name), named(theirs.groups, was.name), merged)).find(found => found !== null) ?? null;
}

const SHAPES: Shape[] = [
	{ name: "object properties", path: "a.ts", render: ([g]) => `export const g0 = {\n${items(g!, i => `\t${i.name}: ${i.value},\n`)}};\n`, find: new RegExp(NAMED, "g") },
	{ name: "object without a trailing comma", path: "a.ts", render: ([g]) => `export const g0 = {\n${items(g!, i => `\t${i.name}: ${i.value}`, ",\n")}\n};\n`, find: new RegExp(NAMED, "g") },
	{ name: "object on one line", path: "a.ts", render: ([g]) => `export const g0 = { ${items(g!, i => `${i.name}: ${i.value}`, ", ")} };\n`, find: new RegExp(NAMED, "g") },
	{ name: "interface members with CRLF", path: "a.ts", render: ([g]) => lines("export interface I {", ...g!.items.map(i => `\t${i.name}: ${i.value};`), "}").replaceAll("\n", "\r\n"), find: new RegExp(NAMED, "g") },
	{ name: "union on one line", path: "a.ts", unnamed: true, render: ([g]) => `export type U = Pick<Engine, ${items(g!, i => `| "v${i.value}"`, " ")}>;\n`, find: /"v(?<v>\d+)"/g },
	{ name: "array on one line", path: "a.ts", unnamed: true, render: ([g]) => `export const g0 = [${items(g!, i => `${i.value}`, ", ")}];\n`, find: /(?<=[[ ])(?<v>\d+)(?=[,\]])/g },
	{ name: "CSS rules", path: "a.css", render: ([g]) => items(g!, i => `.${i.name} {\n\twidth: ${i.value}px;\n}\n`, "\n"), find: /\.(?<n>n\d+) \{\s+width: (?<v>\d+)px/g },
	{ name: "nested objects", path: "a.ts", nested: true, render: groups => `export const o = {\n${each(groups, g => `\t${g.name}: {\n${items(g, i => `\t\t${i.name}: ${i.value},\n`)}\t},\n`, "")}};\n`, find: new RegExp(`(?<g>g\\d+): \\{|${NAMED}`, "g") },
	{ name: "nested JSON", path: "a.json", nested: true, render: groups => `{\n${each(groups, g => `\t"${g.name}": {\n${items(g, i => `\t\t"${i.name}": ${i.value}`, ",\n")}\n\t}`, ",\n")}\n}\n`, find: /"(?<g>g\d+)": \{|"(?<n>n\d+)": (?<v>\d+)/g },
	{ name: "describes with test bodies", path: "a.ts", nested: true, titled: true, render: groups => each(groups, g => `describe("${g.name}", () => {\n${items(g, i => `\ttest("${i.name}", () => {\n\t\texpect(run(${i.value})).toBe(true);\n\t});\n`, "\n")}});\n`), find: /describe\("(?<g>g\d+)"|test\("(?<n>n\d+)", \(\) => \{\s+expect\(run\((?<v>\d+)\)/g },
	{ name: "functions with statements", path: "a.ts", nested: true, render: groups => each(groups, g => `export function ${g.name}() {\n${items(g, i => `\tconst ${i.name} = ${i.value};\n`)}}\n`), find: /function (?<g>g\d+)|const (?<n>n\d+) = (?<v>\d+)/g },
	{ name: "CSS declarations in rules", path: "a.css", nested: true, render: groups => each(groups, g => `.${g.name} {\n${items(g, i => `\t--${i.name}: ${i.value};\n`)}}\n`), find: /\.(?<g>g\d+) \{|--(?<n>n\d+): (?<v>\d+)/g },
	{ name: "calls with arrays", path: "a.ts", nested: true, unnamed: true, render: groups => each(groups, g => `${g.name}("git", [${items(g, i => `${i.value}`, ", ")}]);\n`, ""), find: /(?<g>g\d+)\(|(?<=[[ ])(?<v>\d+)(?=[,\]])/g },
	{ name: "Markdown sections with wrapped bullets", path: "a.md", nested: true, render: groups => `# Top\n\n${each(groups, g => `## ${g.name}\n\n${items(g, i => `- **${i.name}**: means ${i.value},\n  wrapped.\n`)}`)}`, find: /## (?<g>g\d+)|\*\*(?<n>n\d+)\*\*: means (?<v>\d+)/g },
	{ name: "Markdown subsections", path: "a.md", nested: true, render: groups => `# Top\n\n${each(groups, g => `## ${g.name}\n\n${items(g, i => `### ${i.name}\n\nText ${i.value}.\n`, "\n")}`)}`, find: /^## (?<g>g\d+)|^### (?<n>n\d+)\n\nText (?<v>\d+)/gm },
	{ name: "Markdown nested lists", path: "a.md", nested: true, render: groups => each(groups, g => `- **${g.name}**: a group\n${items(g, i => `  - **${i.name}**: ${i.value}\n`)}`, ""), find: /\*\*(?<g>g\d+)\*\*|\*\*(?<n>n\d+)\*\*: (?<v>\d+)/g },
	{ name: "Markdown tables", path: "a.md", nested: true, render: groups => each(groups, g => `## ${g.name}\n\n${lines("| name | value |", "| --- | --- |", ...g.items.map(i => `| ${i.name} | ${i.value} |`))}`), find: /## (?<g>g\d+)|\| (?<n>n\d+) \| (?<v>\d+) \|/g },
	{ name: "Markdown bullets without names", path: "a.md", nested: true, unnamed: true, render: groups => each(groups, g => `## ${g.name}\n\n${items(g, i => `- item ${i.value}\n`)}`), find: /## (?<g>g\d+)|- item (?<v>\d+)/g },
	{ name: "Markdown paragraphs", path: "a.md", nested: true, unnamed: true, render: groups => each(groups, g => `## ${g.name}\n\n${items(g, i => `Paragraph ${i.value}.\n`, "\n")}`), find: /## (?<g>g\d+)|Paragraph (?<v>\d+)\./g },
	{ name: "HTML head", path: "a.html", single: "title", render: head, find: /data-n="(?<n>\w+)" data-v="(?<v>\d+)"/g, also: joined },
	{ name: "documented functions", path: "a.ts", nested: true, documented: true, render: groups => each(groups, documented), find: /function (?<g>g\d+)|const (?<n>n\d+) = (?<v>\d+)/g, also: around },
];

interface Side { groups: Group[]; moved: boolean }

/** One edit of the entries of a group: added, removed, replaced, renamed, given a new value, or moved. */
function edit(group: Group, next: Next, fresh: () => number): boolean {
	const entries = group.items;
	const at = next(entries.length);
	const kind = next(10);
	const added = () => {
		// From a small pool, with a value of its name, so both sides often add the very same entry.
		const pooled = 100 + next(6);
		return next(2) === 0 ? { name: `n${pooled}`, value: pooled } : { name: `n${fresh()}`, value: fresh() };
	};
	const origin = () => entries[at]!.was ?? entries[at]!;
	const put = (to: number, item: Item, gone: number) => {
		if (!entries.some(other => other.name === item.name || other.value === item.value)) entries.splice(to, gone, item);
	};
	if (kind < 3) put(next(entries.length + 1), added(), 0);
	else if (kind === 3 && entries.length > 1) entries.splice(at, 1);
	else if (kind === 4) put(at, { ...added(), was: origin() }, 1);
	else if (kind === 5) entries[at] = { name: `n${fresh()}`, value: entries[at]!.value, was: origin() };
	else if (kind < 9) entries[at] = { name: entries[at]!.name, value: fresh(), was: origin() };
	else if (entries.length > 2) {
		const [item] = entries.splice(at, 1);
		const to = next(entries.length + 1);
		// A replacement that moved away no longer stands in the place of what it replaced.
		entries.splice(to, 0, { name: item!.name, value: item!.value });
		return to !== at;
	}
	return false;
}

/** Puts a declaration under a function's comment, rewords the comment, or moves its body, each now and then. */
function editAround(group: Group, next: Next, fresh: () => number): void {
	// From a small pool of the function's own, so both sides often add the very same one.
	if (next(8) === 0) group.above = [...new Set([...group.above ?? [], next(2) === 0 ? Number(group.name.slice(1)) * 10 + next(3) : fresh()])];
	if (next(8) === 0) group.doc = fresh();
	if (next(8) === 0) group.moved = true;
}

function edited(base: readonly Group[], shape: Shape, next: Next, fresh: () => number): Side {
	const groups: Group[] = base.map(group => ({ ...group, items: [...group.items] }));
	let moved = false;
	for (let edits = 1 + next(3); edits > 0; edits--) {
		if (shape.nested && next(12) === 0) {
			const name = `g${50 + next(3)}`;
			if (!groups.some(group => group.name === name)) groups.splice(next(groups.length + 1), 0, { name, items: [{ name: "n100", value: 100 }] });
		} else moved = edit(groups[next(groups.length)]!, next, fresh) || moved;
	}
	if (shape.documented) for (const group of groups.filter(one => one.doc !== undefined)) editAround(group, next, fresh);
	return { groups, moved };
}

/** Each entry as the merge tells it apart, by the group it stands in. */
function entriesOf(groups: readonly Group[], shape: Shape): Map<string, number> {
	return new Map(groups.flatMap(group => group.items.map(item => [`${group.name}/${shape.unnamed ? item.value : item.name}`, item.value] as const)));
}

function found(text: string, shape: Shape): [string, number][] {
	let group = "g0";
	return [...text.matchAll(shape.find)].flatMap(match => {
		const { g, n, v } = match.groups!;
		if (g !== undefined) {
			group = g;
			return [];
		}
		return [[`${group}/${shape.unnamed ? Number(v) : n}`, Number(v)] as [string, number]];
	});
}

/** What must be in a merge of the two sides, worked out from the entries alone; null when it must be refused. */
function expected(base: Map<string, number>, ours: Map<string, number>, theirs: Map<string, number>): Map<string, number> | null {
	const result = new Map<string, number>();
	for (const name of new Set([...base.keys(), ...ours.keys(), ...theirs.keys()])) {
		const [was, mine, other] = [base.get(name), ours.get(name), theirs.get(name)];
		if (mine !== other && mine !== was && other !== was) return null;
		const value = mine === was ? other : mine;
		if (value !== undefined) result.set(name, value);
	}
	return result;
}

/** The two things the sides put in the place of one base entry, for each entry both replaced, renamed, or rewrote. */
function replacedByBoth(ours: readonly Group[], theirs: readonly Group[], shape: Shape): [string, string][] {
	const replacements = (groups: readonly Group[]) => new Map(groups.flatMap(group => group.items.flatMap(item => item.was ? [[item.was, `${group.name}/${shape.unnamed ? item.value : item.name}`] as const] : [])));
	const other = replacements(theirs);
	return [...replacements(ours)].flatMap(([was, mine]) => {
		const theirsNow = other.get(was);
		// Where one side put in what the other put there too, the rest it added is simply new.
		if (theirsNow === undefined || theirsNow === mine || entriesOf(theirs, shape).has(mine) || entriesOf(ours, shape).has(theirsNow)) return [];
		return [[mine, theirsNow] as [string, string]];
	});
}

interface Trial { base: Group[]; ours: Side; theirs: Side }

function trial(shape: Shape, seed: number): Trial {
	const next = random(seed);
	let value = 1000;
	const fresh = () => value++;
	const base = Array.from({ length: shape.nested ? 1 + next(3) : 1 }, (_, group) => ({ name: `g${group}`, items: Array.from({ length: 2 + next(4) }, () => ({ name: `n${fresh()}`, value: fresh() })) }));
	if (shape.single) base[0]!.items.unshift({ name: shape.single, value: fresh() });
	const documentedBase = shape.documented ? base.map(group => ({ ...group, doc: fresh() })) : base;
	return { base: documentedBase, ours: edited(documentedBase, shape, next, fresh), theirs: edited(documentedBase, shape, next, fresh) };
}

/** Where a title only describes its entry, one side's new title for an entry, by the name base gave it. */
function renamed(base: readonly Group[], sides: readonly Side[], shape: Shape): (entries: [string, number][]) => [string, number][] {
	// An entry a side added and then renamed was never base's.
	const had = new Set(base.flatMap(group => group.items));
	const titles = new Map<string, string>(shape.titled ? sides.flatMap(side => side.groups.flatMap(group => group.items.flatMap(item => item.was && had.has(item.was) && item.was.value === item.value && item.was.name !== item.name ? [[`${group.name}/${item.name}`, `${group.name}/${item.was.name}`] as const] : []))) : []);
	return entries => entries.map(([name, value]) => [titles.get(name) ?? name, value]);
}

type Entries = [string, number][];
type Named = Map<string, number>;

const sorted = (entries: Iterable<[string, number]>) => JSON.stringify([...entries].sort());

/** Whether a name stands twice, apart from what both sides added where two of it can be meant, as Git's line rules keep them. */
function doubled(entries: Entries, meant: (name: string) => boolean): boolean {
	const names = entries.map(([name]) => name);
	return names.some((name, index) => names.indexOf(name) !== index && !meant(name));
}

/** Whether what both sides have of base stands in another order than in base. */
function turnedRound(entries: Entries, was: Named, mine: Named, other: Named): boolean {
	const lasting = [...was.keys()].filter(name => mine.has(name) && other.has(name));
	return entries.map(([name]) => name).filter(name => lasting.includes(name)).join() !== lasting.join();
}

/** What is wrong with the places of the entries, which mean nothing any more once a side moved some. */
function wrongPlaces(shape: Shape, { ours, theirs }: Trial, entries: Entries, [was, mine, other]: [Named, Named, Named]): string | null {
	if (ours.moved || theirs.moved) return null;
	const has = new Map(entries);
	if (replacedByBoth(ours.groups, theirs.groups, shape).some(([one, two]) => has.has(one) && has.has(two))) return "what both sides replaced is there twice";
	return turnedRound(entries, was, mine, other) ? "entries changed places" : null;
}

/** What is wrong with a merge of the trial, or null. */
function wrongIn(shape: Shape, one: Trial, merged: string): string | null {
	const { base, ours, theirs } = one;
	const byBase = renamed(base, [ours, theirs], shape);
	const sides = [base, ours.groups, theirs.groups].map(groups => new Map(byBase([...entriesOf(groups, shape)]))) as [Named, Named, Named];
	const [was, mine, other] = sides;
	const want = expected(was, mine, other);
	if (!want) return "merged what must be refused";
	const entries = byBase(found(merged, shape)) as Entries;
	if (doubled(entries, name => shape.unnamed === true && !was.has(name) && mine.has(name) && other.has(name))) return "an entry is there twice";
	if (sorted(new Map(entries)) !== sorted(want)) return "entries lost, kept, or changed";
	return wrongPlaces(shape, one, entries, sides) ?? (outlineOf(shape.path, merged)?.ok === true ? null : "does not parse");
}

/** The lines of a text, in any order and with no separators. */
const linesOf = (text: string) => text.replace(/[,;|]/g, " ").split(/\r?\n/).map(line => line.trim()).filter(line => line !== "").map(line => line.split(/\s+/).sort().join(" ")).sort();

interface Texts {
	base: string;
	ours: string;
	theirs: string;
}

const mergeOf = (shape: Shape, base: string, ours: string, theirs: string) => mergeFile({ path: shape.path, base, ours, theirs });

/** What is wrong when only one side changed the file: its text must come through. */
function wrongAlone(shape: Shape, { base, ours, theirs }: Texts): string | null {
	const through = (result: MergeResult, text: string) => result.ok && result.text === text;
	const name = !through(mergeOf(shape, base, ours, base), ours) ? "ours" : !through(mergeOf(shape, base, base, theirs), theirs) ? "theirs" : null;
	return name && `only ${name} changed, and it did not come through`;
}

/** What is wrong between the merge and the merge with the sides swapped: only the order of additions may differ. */
function wrongSwapped(shape: Shape, merged: string, swapped: string): string | null {
	if (/one line|calls/.test(shape.name) || JSON.stringify(linesOf(merged)) === JSON.stringify(linesOf(swapped))) return null;
	return "the two ways round differ in more than order";
}

function wrongMerged(shape: Shape, one: Trial, merged: string, swapped: string): string | null {
	return wrongIn(shape, one, merged) ?? wrongIn(shape, { base: one.base, ours: one.theirs, theirs: one.ours }, swapped)
		?? shape.also?.(one, merged) ?? shape.also?.(one, swapped) ?? wrongSwapped(shape, merged, swapped);
}

const shown = (result: MergeResult) => result.ok ? result.text : result.reason;

/** Runs one trial both ways round; says what went wrong, and whether it merged. */
function tried(shape: Shape, seed: number): { merged: boolean; wrong: string | null } {
	const one = trial(shape, seed);
	const texts: Texts = { base: shape.render(one.base), ours: shape.render(one.ours.groups), theirs: shape.render(one.theirs.groups) };
	const context = `seed ${seed}\n${texts.base}--- ours\n${texts.ours}--- theirs\n${texts.theirs}`;
	const alone = wrongAlone(shape, texts);
	if (alone) return { merged: false, wrong: `${alone}\n${context}` };
	const [result, swapped] = [mergeOf(shape, texts.base, texts.ours, texts.theirs), mergeOf(shape, texts.base, texts.theirs, texts.ours)];
	const both = result.ok && swapped.ok;
	const why = both ? wrongMerged(shape, one, result.text!, swapped.text!) : result.ok === swapped.ok ? null : "one way round merges, the other is refused";
	return { merged: both, wrong: why && `${why}\n${context}--- merged\n${shown(result)}\n--- swapped\n${shown(swapped)}` };
}

/** MERGE_SEEDS=20000 looks much further than a run of the tests does. */
const TRIALS = Number(process.env["MERGE_SEEDS"] ?? 200);

describe("random edits to generated files", () => {
	test.each(SHAPES.map(shape => [shape.name, shape] as const))("%s", (_name, shape) => {
		let merged = 0;
		const wrong: string[] = [];
		for (let seed = 1; seed <= TRIALS; seed++) {
			const one = tried(shape, seed);
			if (one.wrong) wrong.push(one.wrong);
			else if (one.merged) merged++;
		}
		console.log(`${shape.name}: ${merged} merged, ${TRIALS - merged - wrong.length} refused, ${wrong.length} wrong of ${TRIALS}`);
		expect({ count: wrong.length, first: wrong.sort((a, b) => a.length - b.length)[0] }).toEqual({ count: 0, first: undefined });
		// Refusing everything would pass the check above.
		expect(merged).toBeGreaterThan(TRIALS / 3);
	});
});
