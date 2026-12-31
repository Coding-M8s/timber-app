/** The outlines of files: every byte kept, and the lists and names each kind of file has. */

import { describe, expect, test } from "bun:test";
import { Glob } from "bun";
import { join } from "node:path";
import { mergeFile } from "../src/shared/structural-merge";
import { checkMerge } from "../src/shared/structural-merge/check";
import { carriedComments } from "../src/shared/structural-merge/carried";
import { printUnit, type Entry, type List, type Unit } from "../src/shared/structural-merge/outline";
import { outlineOf, readerOf } from "../src/shared/structural-merge/parse";

const root = join(import.meta.dir, "..");

function unitOf(path: string, text: string): Unit {
	const outline = outlineOf(path, text);
	if (!outline?.ok) throw new Error(`${path} does not parse`);
	expect(printUnit(structuredClone(outline.unit))).toBe(text);
	return outline.unit;
}

/** Every list, in the order they start. */
function listsOf(unit: Unit): List[] {
	return unit.parts.flatMap(part => typeof part === "string" ? [] : [part, ...part.entries.flatMap(entry => listsOf(entry.unit))]);
}

function keys(list: List): (string | null)[] {
	return list.entries.map(entry => entry.key);
}

function named(unit: Unit, name: string): List {
	const list = listsOf(unit).find(found => found.name === name);
	if (!list) throw new Error(`no list ${name} among ${listsOf(unit).map(found => found.name).join(", ")}`);
	return list;
}

function entries(list: List): Pick<Entry, "key" | "kind" | "independent">[] {
	return list.entries.map(({ key, kind, independent }) => ({ key, kind, independent }));
}

describe("outlines of this repository's files", () => {
	test.each(["src/shared/*.ts", "src/mainview/components/[A-C]*.tsx", "src/mainview/**/*.css", "docs/decision-*.md", "tests/engine-contract/*.ts", "{GLOSSARY.md,AGENTS.md,package.json}"])("print %s back byte for byte", async pattern => {
		let read = 0;
		for await (const file of new Glob(pattern).scan(root)) {
			const text = await Bun.file(join(root, file)).text();
			const outline = outlineOf(file, text);
			if (!outline?.ok) continue;
			expect(printUnit(structuredClone(outline.unit)) === text ? "" : file).toBe("");
			read++;
		}
		expect(read).toBeGreaterThan(0);
	});
});

describe("outlineOf", () => {
	test("has no outline for a kind of file without a grammar", () => {
		expect(outlineOf("a.rs", "fn main() {}\n")).toBeNull();
	});

	test("says where a file does not parse", () => {
		expect(outlineOf("a.ts", "const a = 1;\nconst = ;\n")).toEqual({ ok: false, line: 2 });
		expect(outlineOf("a.json", "{\"a\": 1,}\n")).toEqual({ ok: false, line: 1 });
	});

	test("reads past what the TypeScript grammar lacks", () => {
		const text = "const is = (v: unknown): v is string => true;\nlet give!: () => void;\nexport { type A, b } from \"./c\";\n";
		expect(keys(named(unitOf("a.ts", text), "the statements"))).toEqual(["value is", "value give", "export from ./c"]);
		unitOf("a.tsx", "const a = <p>\n\t{/* note */}\n</p>;\n");
	});

	test("names statements, and tells which may stand in any order", () => {
		const text = `// Head.

import { a } from "./a";
import type { B } from "./b";
import "./c.css";
export * from "./d";
export const e = 1, f = 2;
declare function g(): void;
interface H {}
const [i] = j;
describe("k", () => {});
test.each([1])("l", () => {});
run();
export default run;
`;
		const [statements] = listsOf(unitOf("a.ts", text));
		expect(entries(statements!)).toEqual([
			{ key: "import ./a", kind: "Import", independent: true },
			{ key: "import type ./b", kind: "Import", independent: true },
			{ key: "import for effect ./c.css", kind: "Effect", independent: false },
			{ key: "export * from ./d", kind: "Export", independent: true },
			{ key: "value e, f", kind: "Value", independent: true },
			{ key: "value g", kind: "Value", independent: true },
			{ key: "type H", kind: "Type", independent: true },
			{ key: null, kind: "Value", independent: true },
			{ key: "test k", kind: "Test", independent: true },
			{ key: "test l", kind: "Test", independent: true },
			{ key: null, kind: "Statement", independent: false },
			{ key: "export default", kind: "Export", independent: true },
		]);
		expect(statements!.entries[0]!.space).toBe("\n\n");
	});

	test("keeps comments with their entry", () => {
		const [statements] = listsOf(unitOf("a.ts", "const a = 1; // one\n// about b\nconst b = 2;\n"));
		expect(statements!.entries[0]!.after).toBe(" // one");
		expect(statements!.entries[1]!.comment).toBe("// about b\n");
	});

	test("names what is in imports, objects, members, and arrays", () => {
		const text = `import d, { a, type b as c } from "x";
const o = { a, "b": 1, [c]: 2, get d() { return [1, ...e]; }, ...f };
class K {
	static x = 1;
	m() {}
}
interface I {
	a: string;
	b(): void;
}
const { g, h: i, ...rest } = o;
`;
		const unit = unitOf("a.ts", text);
		expect(keys(named(unit, "the imports of \"x\""))).toEqual(["a", "b"]);
		expect(keys(named(unit, "the properties of o"))).toEqual(["a", "b", "[c]", "get d", null]);
		expect(entries(named(unit, "the items of return [1, ...e];")).map(entry => entry.kind)).toEqual(["Item", "Spread"]);
		expect(named(unit, "the members of K")).toMatchObject({ separator: "" });
		expect(keys(named(unit, "the members of K"))).toEqual(["static x", "m"]);
		expect(named(unit, "the members of I")).toMatchObject({ separator: ";", order: "free" });
		expect(listsOf(unit).at(-1)!.entries.map(entry => entry.kind)).toEqual(["Property", "Property", "Spread"]);
	});

	test("reads an enum without all its values as kept in order", () => {
		expect(listsOf(unitOf("a.ts", "enum A { B, C = 2 }\n"))[1]!.order).toBe("kept");
		expect(listsOf(unitOf("a.ts", "enum A { B = 1, C = 2 }\n"))[1]!.order).toBe("free");
	});

	test("reads a union's members with the bar before each", () => {
		const choices = named(unitOf("a.ts", "type U =\n\t| \"a\"\n\t| B\n\t| { c: 1 };\n"), "the choices of U");
		expect(choices).toMatchObject({ separator: "|", leading: true });
		expect(keys(choices)).toEqual(["\"a\"", "B", null]);
		expect(choices.entries[0]!.space).toBe("\n\t");
	});

	test("takes cases that run on into the next as one", () => {
		const text = "switch (k) {\n\tcase 1:\n\tcase 2:\n\t\treturn;\n\tcase 3:\n\t\tgo();\n\tdefault:\n\t\tbreak;\n}\n";
		const cases = named(unitOf("a.ts", text), "the cases of switch (k)");
		expect(keys(cases)).toEqual(["case 1: case 2:", "case 3: default:"]);
		expect(cases.entries.map(entry => entry.independent)).toEqual([true, true]);
	});

	test("reads an element's attributes and children", () => {
		const unit = unitOf("a.tsx", "const e = <Foo a={1} {...p} b>\n\thi {x}\n\t<i />\n</Foo>;\n");
		expect(keys(named(unit, "the attributes of <Foo>"))).toEqual(["a", null, "b"]);
		const children = named(unit, "the children of <Foo>");
		expect(children.order).toBe("kept");
		expect(children.entries.map(entry => printUnit(entry.unit))).toEqual(["hi ", "{x}", "<i />"]);
	});

	test("reads the rules and declarations of a stylesheet", () => {
		const unit = unitOf("a.css", "@import \"a.css\";\n.a,\n.b > c {\n\tcolor: red;\n\tmargin: 0\n}\n@media (min-width: 1px) {\n\t.x { top: 0; }\n}\n@keyframes k { from { top: 0 } 50%, to { top: 1px } }\n");
		const [rules] = listsOf(unit);
		expect(keys(rules!)).toEqual(["@import \"a.css\";", ".a, .b > c", "@media (min-width: 1px)", "@keyframes k"]);
		expect(rules!.entries[0]!.kind).toBe("Import");
		expect(keys(named(unit, "the declarations of .a, .b > c"))).toEqual(["color", "margin"]);
		expect(keys(named(unit, "the rules of @media (min-width: 1px)"))).toEqual([".x"]);
		expect(keys(named(unit, "the rules of @keyframes k"))).toEqual(["from", "50%, to"]);
	});

	test("reads the objects and arrays of JSON", () => {
		const unit = unitOf("a.json", "{\n  \"a\": [1, {\"b\": null}],\n  \"c\": \"d\"\n}\n");
		expect(keys(named(unit, "the keys"))).toEqual(["a", "c"]);
		expect(keys(named(unit, "the items of a"))).toEqual([null, null]);
	});

	test("reads sections, list items, and table rows of Markdown", () => {
		const unit = unitOf("a.md", "# T\n\npara\n\n## S\n\n- **Foo.** text\n  - nested\n- two\n\n1. x\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n\n## R\n");
		expect(keys(named(unit, "the blocks"))).toEqual(["1 T"]);
		expect(keys(named(unit, "the blocks of \"T\""))).toEqual([null, "2 S", "2 R"]);
		const [bullets, ordered] = listsOf(unit).filter(list => list.name === "the list in \"S\"");
		expect(keys(bullets!)).toEqual(["Foo.", null]);
		expect(ordered!.order).toBe("kept");
		expect(named(unit, "the list in Foo.").entries[0]!.space).toBe("\n  ");
		expect(keys(named(unit, "the table in \"S\""))).toEqual(["1", "3"]);
	});
});

describe("the sort of a list", () => {
	const sorts = (path: string, text: string) => listsOf(unitOf(path, text)).map(list => list.what);

	test("has no owner in it", () => {
		expect(sorts("a.ts", "import { a } from \"b\";\nconst o = { c: [1] };\n")).toEqual(["statements", "imports", "properties", "items"]);
		expect(sorts("a.tsx", "const e = <Foo a>x</Foo>;\n")).toEqual(["statements", "attributes", "children"]);
		expect(sorts("a.md", "# T\n\n- **A.** b\n")).toEqual(["blocks", "blocks", "list"]);
	});

	test("is the same for a block of declarations, empty or not", () => {
		expect(sorts("a.css", ".a {}\n@media print {}\n")).toEqual(["rules", "declarations", "rules"]);
	});
});

describe("readerOf", () => {
	test("makes each outline once", () => {
		const reader = readerOf("a.ts");
		expect(reader.outline("const a = 1;\n")).toBe(reader.outline("const a = 1;\n"));
		expect(readerOf("a.rs").outline("fn a() {}\n")).toBeNull();
	});

});

describe("what the TypeScript grammar lacks", () => {
	const reads = (text: string) => expect(unitOf("a.tsx", text).parts.length).toBeGreaterThan(0);

	test.each([
		["type arguments of an element", "const a = <Menu<Id>\n\tx={1}\n/>;\n"],
		["a predicate in a function type", "const or = <T,>(check: (value: unknown) => value is T) => (value: unknown): value is T | null => check(value);\n"],
		["a generic arrow in TSX beside another gap", "const keep = <E,>(map: Map<string, E>) => map;\nlet give!: () => void;\n"],
		["many gaps", "const a = (v: unknown): v is A => true;\nconst b = (v: unknown): v is B => true;\nexport { type C } from \"./c\";\n"],
		["a decorated class that is exported", "@Injectable()\n@Scope({ a: [1, (2)] })\nexport default abstract class A extends B<C> {\n\t@Input() a = 1;\n}\n"],
		["a member of a tuple that may be missing", "function f(...args: [A, Map<string, B>?, C[]?]): void {}\n"],
		["the type of what a catch takes", "try {\n\ta();\n} catch (error: unknown) {\n\tb(error);\n}\n"],
		["the type parameters of an async arrow", "const f = async <T extends Record<string, unknown>, R>(a: T): Promise<R> => g(a);\n"],
		["a value given another type where it is assigned to", "(this.pipes as null) = null;\n"],
		["the type parameters of a call signature", "export interface I {\n\t<T>(options: O<T>): V<T>;\n\tname: string;\n}\n"],
		["a module declared by its path", "declare module '@scope/name' {\n\texport interface A { a: 1 }\n}\n"],
		["an export of all types", "export type * from \"./c\";\n"],
		["a class without a name that implements", "const C = class implements M {\n\ta = 1;\n};\n"],
		["what an import is to be read as", "import data from \"./a.json\" with { type: \"json\" };\n"],
	])("reads %s", (_name, text) => reads(text));

	test("keeps a decorated class under its name, with its decorators in it", () => {
		const text = "const a = 1;\n\n@Injectable()\nexport class A {\n\tb = 2;\n}\n";
		const list = unitOf("a.ts", text).parts.find(part => typeof part !== "string")!;
		expect(typeof list !== "string" && list.entries.map(entry => [entry.key, printUnit(entry.unit).split("\n")[0]])).toEqual([["value a", "const a = 1;"], ["value A", "@Injectable()"]]);
	});

	test.each([
		["a missing brace", "interface A {\n\ta: string;\nexport const b = (v: unknown): v is A => true;\n"],
		["a statement left open", "test(\"a\", () => {});\n});\n\texpect(1).toBe(1);\n\t});\n"],
		["a broken line beside a gap", "const is = (v: unknown): v is string => true;\nconst = ;\n"],
		["a decorator on what is no class", "@Injectable()\nexport const a = 1;\n"],
		["a question mark that ends no tuple member", "const a = [b ?, c];\n"],
	])("still cannot read %s", (_name, text) => {
		expect(outlineOf("a.tsx", text)).toMatchObject({ ok: false });
	});
});

describe("a long list of shorthand properties", () => {
	const names = Array.from({ length: 40 }, (_, index) => `n${index}`);

	test.each([
		["returned", `function f() {\n\treturn { ${names.join(", ")} };\n}\nf();\n`],
		["passed", `f({ ${names.join(", ")} });\n`],
	])("reads one that is %s", (_name, text) => {
		const properties = listsOf(unitOf("a.ts", text)).find(list => list.what === "properties")!;
		expect(keys(properties)).toEqual(names);
	});

	test.each([
		["a default in it", `x = { ${names.join(", ")}, z = 1 };\n`],
		["a brace missing after it", `function f() {\n\treturn { ${names.join(", ")} ;\n}\n`],
	])("still cannot read one with %s", (_name, text) => {
		expect(outlineOf("a.ts", text)).toMatchObject({ ok: false });
	});
});

describe("what names a Markdown list item", () => {
	test.each([
		["bold words", "- **A b.** c\n", "A b."],
		["bold underscores", "- __A__ c\n", "A"],
		["a task", "- [x] **A** c\n", "A"],
		["bold with code holding its marks", "- **a `**` b** c\n", "a `**` b"],
		["bold over two lines", "- **a\n  b** c\n", "a\n  b"],
		["bold further on", "- c **A**\n", null],
		["marks left open", "- **A c\n", null],
		["marks in code", "- `**A**` c\n", null],
	])("is %s", (_name, text, key) => {
		expect(keys(listsOf(unitOf("a.md", text)).find(list => list.what === "list")!)).toEqual([key]);
	});
});

describe("a comment a side puts a new declaration under", () => {
	const comment = "// Where the queue is kept.\n";
	const base = `const a = 1;\n${comment}const queue = 2;\n`;
	const under = (name: string) => `const a = 1;\n${comment}const ${name} = "${name}";\nconst queue = 2;\n`;
	const merge = (ours: string, theirs: string, from = base) => mergeFile({ path: "a.ts", base: from, ours, theirs });
	const count = (text: string) => text.split(comment).length - 1;

	test("stands once when both sides add under it", () => {
		const result = merge(under("x"), under("y"));
		expect(result).toMatchObject({ ok: true, text: `const a = 1;\n${comment}const x = "x";\nconst y = "y";\nconst queue = 2;\n` });
	});

	test("stands once when one side adds under it and the other changes what it stood on", () => {
		const theirs = `const a = 1;\n${comment}// And why.\nconst y = "y";\nconst queue = 2;\n`;
		const result = merge(base.replace("queue = 2", "queue = 3"), theirs);
		if (!result.ok) throw new Error(result.reason);
		expect(count(result.text!)).toBe(1);
		expect(result.text).toContain("const queue = 3;");
	});

	test("is left as it is when it stands twice in the file", () => {
		const twice = `${comment}const b = 0;\n${base}`;
		const result = merge(twice.replace("const a = 1;\n", `const a = 1;\n${comment}const x = 1;\n`), twice.replace("queue = 2", "queue = 3"), twice);
		if (!result.ok) throw new Error(result.reason);
		expect(count(result.text!)).toBe(3);
	});
});

describe("carriedComments", () => {
	test("cuts a comment into an entry of its own without losing a byte", () => {
		const texts = ["// c\nconst e = 1;\n", "// c\nconst f = 2;\nconst e = 1;\n", "// c\nconst e = 3;\n"] as const;
		const units = texts.map(text => unitOf("a.ts", text));
		const { cut } = carriedComments(texts, units as [Unit, Unit, Unit]);
		units.forEach((unit, index) => expect(printUnit(cut(unit))).toBe(texts[index]!));
		expect(listsOf(cut(units[1]!))[0]!.entries.map(entry => entry.kind)).toEqual(["Comment", "Value", "Value"]);
	});
});

describe("a comment one side edited and left above a new declaration", () => {
	const was = "// The queue of jobs that wait for a free worker.";
	const now = "// The queue of jobs that wait for an idle worker.";
	const text = (...lines: string[]) => `${lines.join("\n")}\n`;
	const base = text("const a = 1;", was, "const queue = 2;");
	const keeps = text("const a = 1;", was, "const x = 3;", "", "const queue = 2;");
	const edits = text("const a = 1;", now, "const y = 4;", "", "const queue = 2;");
	const merge = (ours: string, theirs: string) => mergeFile({ path: "a.ts", base, ours, theirs });
	const check = (merged: string) => checkMerge({ path: "a.ts", base, ours: keeps, theirs: edits, merged });

	test.each([["ours", edits, keeps], ["theirs", keeps, edits]])("takes the wording %s gave it", (_side, ours, theirs) => {
		const result = merge(ours, theirs);
		if (!result.ok) throw new Error(result.reason);
		expect(result.text!.split(now)).toHaveLength(2);
		expect(result.text).not.toContain(was);
		for (const line of ["const x = 3;", "const y = 4;", "const queue = 2;"]) expect(result.text).toContain(line);
	});

	test.each([
		["both sides edited it", keeps.replace(was, was.replace("jobs", "tasks")), edits],
		["a side deleted it", text("const a = 1;", "const x = 3;", "const queue = 2;"), edits],
		["two comments are alike it", keeps, text("const a = 1;", now, "const y = 4;", now.replace("idle", "spare"), "const z = 5;", "const queue = 2;")],
	])("refuses when %s", (_name, one, other) => {
		expect(merge(one, other).ok).toBe(false);
		expect(merge(other, one).ok).toBe(false);
	});

	test("is checked to stand once, as edited", () => {
		const good = text("const a = 1;", now, "const x = 3;", "const y = 4;", "const queue = 2;");
		expect(check(good)).toBeNull();
		expect(check(good.replace("const y", `${was}\nconst y`))).not.toBeNull();
		expect(check(good.replace(now, was))).not.toBeNull();
	});
});

test("a reworded comment among members that end in a semicolon is given none of its own", () => {
	const was = "\t/** Read the open file of a worktree again, as it is on disk now. */";
	const now = "\t/** Read the open file of a worktree again, as the disk has it now. */";
	const face = (...lines: string[]) => `interface Store {\n${lines.join("\n")}\n}\n`;
	const [open, load, close] = ["\topen(id: string): void;", "\tload(id: string): void;", "\tclose(id: string): void;"];
	const base = face(open, was, load, close);
	const result = mergeFile({ path: "a.ts", base, ours: face(open, was, load, close.replace("string", "number")), theirs: face(open, now, "\treload(id: string): void;", load, close) });
	expect(result).toMatchObject({ ok: true, text: face(open, now, "\treload(id: string): void;", load, close.replace("string", "number")) });
});
