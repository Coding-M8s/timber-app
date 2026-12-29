// The replay's comparison of a merged file with what landed (issue 1537): what counts as the same, and
// above all the near misses that must not.
import { describe, expect, test } from "bun:test";
import { compareFile } from "../scripts/replay-landing/compare";

/** A row: the file, what each version holds, what the merge said and what landed. */
type Row = [name: string, path: string, base: string | null, ours: string, theirs: string, answer: string, landed: string];

const outcome = ([, path, base, ours, theirs, answer, landed]: Row) => compareFile({ path, base, ours, theirs }, answer, landed);

/** The same versions on every side: formatting alone. */
const plain = (name: string, path: string, answer: string, landed: string): Row => [name, path, answer, answer, landed, answer, landed];

/** Ours added `a`, theirs added `b`: landed has them in the other order. */
const added = (name: string, path: string, wrap: (lines: string[]) => string, keep: string[], a: string, b: string): Row =>
	[name, path, wrap(keep), wrap([...keep, a]), wrap([...keep, b]), wrap([...keep, a, b]), wrap([...keep, b, a])];

const lines = (all: string[]) => `${all.join("\n")}\n`;
const inside = (open: string, close: string, separator = "") => (all: string[]) => `${open}\n${all.map(line => `\t${line}${separator}`).join("\n")}\n${close}\n`;

const formatting: Row[] = [
	plain("indentation and line breaks", "a.ts", "const a = f(1, 2);\n", "const a = f(\n\t1,\n\t2,\n);\n"),
	plain("a trailing comma in an object", "a.ts", "const a = { b: 1 };\n", "const a = {\n\tb: 1,\n};\n"),
	plain("a comment's inner spacing", "a.ts", "// one  two\nf();\n", "//  one two\nf();\n".replace("//  ", "// ")),
	plain("CSS spacing and the last semicolon", "a.css", "a { color: red }\n", "a {\n\tcolor: red;\n}\n"),
	plain("JSON key order", "a.json", '{"a":1,"b":[1,2]}', '{\n  "b": [1, 2],\n  "a": 1\n}'),
	plain("a rewrapped paragraph", "a.md", "one two three\nfour\n", "one two\nthree four\n"),
	plain("table padding", "a.md", "| a | b |\n|---|---|\n| 1 | 2 |\n", "| a  |  b |\n|----|----|\n| 1  |  2 |\n"),
];

const order: Row[] = [
	added("imports", "a.ts", lines, ['import { a } from "a";'], 'import { b } from "b";', 'import { c } from "c";'),
	added("import specifiers", "a.ts", inside("import {", '} from "a";', ","), ["a"], "b", "c"),
	added("export specifiers", "a.ts", inside("export {", "};", ","), ["a"], "b", "c"),
	added("array elements", "a.ts", inside("const x = [", "];", ","), ['"a"'], '"b"', '"c"'),
	added("object properties", "a.ts", inside("const x = {", "};", ","), ["a: 1"], "b: 2", "c: () => f()"),
	added("union members", "a.ts", inside("type X =", ";"), ['| "a"'], '| "b"', '| "c"'),
	added("interface members", "a.ts", inside("interface X {", "}", ";"), ["a: string"], "b(): void", "c?: number"),
	added("class members", "a.ts", inside("class X {", "}"), ["a = 1;"], "b() { return 2; }", "c() {}"),
	added("functions", "a.ts", lines, ["export function a() {}"], "function b() {}\n", "/** Why. */\nexport function c() {}"),
	added("tests", "a.test.ts", inside('describe("x", () => {', "});"), ['test("a", () => {});'], 'test("b", () => { f(); });', 'it.each([1])("c", () => {});'),
	added("CSS rules that set different things", "a.css", lines, ["a { color: red }"], "b { margin: 0 }", "c { display: none }"),
	added("CSS declarations", "a.css", inside("a {", "}", ";"), ["color: red"], "margin: 0", "display: none"),
	added("bullets", "a.md", lines, ["- a"], "- b", "- c"),
	added("table rows", "a.md", lines, ["| h |\n|---|\n| a |"], "| b |", "| c |"),
	added("heading sections", "a.md", lines, ["# T\n", "## A\n\ntext\n"], "## B\n\nmore\n", "## C\n\nother\n"),
	added("JSON array elements", "a.json", all => `{"x": [\n${all.join(",\n")}\n]}`, ['"a"'], '"b"', '"c"'),
];

/** A row from the items of each version's one list. */
function listed(name: string, path: string, wrap: (lines: string[]) => string, base: string[], ours: string[], theirs: string[], answer: string[], landed: string[]): Row {
	return [name, path, wrap(base), wrap(ours), wrap(theirs), wrap(answer), wrap(landed)];
}

/** Ours put `o` where `gone` was, theirs added `t`: landed has the two the other way round. */
const replaced = (name: string, path: string, wrap: (lines: string[]) => string, gone: string, o: string, t: string): Row =>
	listed(name, path, wrap, [gone], [o], [gone, t], [o, t], [t, o]);

const array = inside("const x = [", "];", ",");
const object = inside("const x = {", "};", ",");
const members = inside("class X {", "}");
const switched = inside("switch (x) {", "}");
/** Markdown blocks, a blank line between them, under one heading. */
const prose = (all: string[]) => ["# T", ...all].join("\n\n") + "\n";
const [one, two, three] = ["One.\n\n- a", "Two.\n\n- b", "Three.\n\n```\nc\n```"];

/** Looser than a plain addition on each side, and still the same. */
const freely: Row[] = [
	replaced("an import replaced beside an added one", "a.ts", lines, 'import { a } from "a";', 'import { b } from "b";', 'import { c } from "c";'),
	added("a second import from a module", "a.ts", lines, ['import { a } from "a";'], 'import { b } from "a";', 'import { c } from "c";'),
	replaced("an import specifier replaced", "a.ts", inside("import {", '} from "a";', ","), "a", "b", "c"),
	replaced("an export specifier replaced", "a.ts", inside("export {", "};", ","), "a", "b", "c"),
	replaced("a union member replaced", "a.ts", inside("type X =", ";"), '| "a"', '| "b"', '| "c"'),
	replaced("a property signature replaced", "a.ts", inside("interface X {", "}", ";"), "a: string", "b(): void", "c?: number"),
	listed("an element added far from one removed", "a.ts", array, ["a", "b", "c"], ["b", "c", "o"], ["a", "b", "c", "t"], ["b", "c", "o", "t"], ["b", "c", "t", "o"]),
	added("constants", "a.ts", lines, [], "const b = 1;", "export const c = [2, { d: -1, e: true, f: null, g: `x`, h: /y/ }] as const;"),
	added("constants of arithmetic and functions", "a.ts", lines, [], "const b = (1 + 2) * 3 satisfies number;", "const c = { d: () => e(), f() { return 1; }, g: function () {} };"),
	added("classes that use nothing of each other", "a.ts", lines, [], "class B {}", "class C extends D {}"),
	added("switch cases", "a.ts", switched, [], "case 1: break;", 'case "b": return 2;'),
	added("switch cases with blocks and comments", "a.ts", switched, ["case 0: break;"], "// about one\n\tcase 1: {\n\t\tconst y = 1;\n\t\tbreak;\n\t}", "case 2: // two\n\tcase 3:\n\t\tf();\n\t\t// why\n\t\tthrow e; // gone"),
	// What the grammar cannot read by itself.
	added("functions beside a type predicate, a sure variable and a JSX comment", "a.tsx", lines, ["const a = (b: unknown): b is string => true;", "let c!: number;", "const d = <p>\n{/* it's one */}\n<b/></p>;"], "function e() {}", "function f() {}"),
	added("Markdown paragraphs with what follows them", "a.md", prose, ["Intro."], one, two),
	listed("one side's two paragraphs kept together", "a.md", prose, [], [one, two], [three], [one, two, three], [three, one, two]),
];

/** Not the same, whatever it looks like. */
const near: Row[] = [
	plain("swapped arguments", "a.ts", "f(a, b);\n", "f(b, a);\n"),
	plain("reordered statements", "a.ts", "a();\nb();\n", "b();\na();\n"),
	plain("whitespace in a string", "a.ts", 'f("a b");\n', 'f("a  b");\n'),
	plain("whitespace in a template", "a.ts", "f(`a ${x} b`);\n", "f(`a ${x}  b`);\n"),
	plain("whitespace in JSX text", "a.tsx", "<p>{a} {b}</p>;\n", "<p>{a}{b}</p>;\n"),
	plain("a dropped line", "a.ts", "a();\nb();\n", "a();\n"),
	plain("a duplicated line", "a.ts", "a();\n", "a();\na();\n"),
	plain("a line break after return", "a.ts", "function f() { return x; }\n", "function f() { return\nx; }\n"),
	plain("a line break before ++", "a.ts", "a = b++\nc\n", "a = b\n++c\n"),
	plain("a label after break", "a.ts", "a: for (;;) { break a }\n", "a: for (;;) { break\na }\n"),
	plain("a hole in an array", "a.ts", "const x = [1];\n", "const x = [1, , ];\n"),
	plain("a removed comment", "a.ts", "// why\nf();\n", "f();\n"),
	plain("a comment moved to another line", "a.ts", "// @ts-ignore\nf(); g();\n", "f(); // @ts-ignore\ng();\n"),
	plain("an enum's order", "a.ts", "enum E { A, B }\n", "enum E { B, A }\n"),
	plain("JSON array order", "a.json", '{"a":[1,2]}', '{"a":[2,1]}'),
	plain("lines in a code fence", "a.md", "```\none two\n```\n", "```\none\ntwo\n```\n"),
	plain("a hard line break", "a.md", "one  \ntwo\n", "one\ntwo\n"),
	plain("front matter lines", "a.md", "---\na: 1\nb: 2\n---\n", "---\na: 1 b: 2\n---\n"),
	plain("numbered items", "a.md", "1. a\n2. b\n", "1. b\n2. a\n"),
	plain("another kind of file", "a.sh", "a\n", "a \n"),
	plain("a file that does not parse", "a.ts", "const = ;\n", "const  = ;\n"),
	["base items reordered", "a.ts", "const x = [a, b];\n", "const x = [a, b, c];\n", "const x = [a, b, d];\n", "const x = [a, b, c, d];\n", "const x = [b, a, c, d];\n"],
	["an addition moved past a base item", "a.ts", "const x = [a];\n", "const x = [b, a];\n", "const x = [a, c];\n", "const x = [b, a, c];\n", "const x = [a, b, c];\n"],
	["one side's additions swapped", "a.ts", "const x = [a];\n", "const x = [a, b, c];\n", "const x = [a, d];\n", "const x = [a, b, c, d];\n", "const x = [a, c, b, d];\n"],
	["a changed item is not an addition", "a.ts", "const x = [1, 2];\n", "const x = [1, 3];\n", "const x = [1, 2, 4];\n", "const x = [1, 3, 4];\n", "const x = [1, 4, 3];\n"],
	added("a spread in the object", "a.ts", inside("const x = {", "};", ","), ["...y"], "b: 2", "c: 3"),
	added("elements that call something", "a.ts", inside("const x = [", "];", ","), ["a"], "push()", "pop()"),
	added("statements in a function", "a.ts", inside("function f() {", "}"), ["a();"], "b();", "c();"),
	added("constants", "a.ts", lines, [], "const b = 1;", "const c = b;"),
	added("imports made for what they do", "a.ts", lines, [], 'import "b";', 'import "c";'),
	added("static fields that call", "a.ts", inside("class X {", "}"), [], "static b = f();", "static c = g();"),
	listed("an import that only changed, moved", "a.ts", lines, ['import { a } from "a";'], ['import { a, b } from "a";'], ['import { a } from "a";', 'import { c } from "c";'], ['import { a, b } from "a";', 'import { c } from "c";'], ['import { c } from "c";', 'import { a, b } from "a";']),
	listed("two imports of a module, one added and one changed", "a.ts", lines, ['import { a } from "a";'], ['import { b } from "a";', 'import { d } from "a";'], ['import { a } from "a";', 'import { c } from "c";'], ['import { b } from "a";', 'import { d } from "a";', 'import { c } from "c";'], ['import { b } from "a";', 'import { c } from "c";', 'import { d } from "a";']),
	replaced("an array element replaced beside an added one", "a.ts", array, "a", "b", "c"),
	replaced("a function replaced beside an added one", "a.ts", lines, "function a() {}", "function b() {}", "function c() {}"),
	replaced("a bullet replaced beside an added one", "a.md", lines, "- a", "- b", "- c"),
	replaced("an object property replaced beside an added one", "a.ts", object, "a: 1", "b: 2", "c: 3"),
	listed("one of two same bullets removed", "a.md", lines, ["- x", "- y", "- x"], ["- y", "- x", "- o"], ["- x", "- y", "- x", "- t"], ["- y", "- x", "- o", "- t"], ["- y", "- x", "- t", "- o"]),
	added("a constant that calls", "a.ts", lines, [], "const b = f();", "const c = 1;"),
	added("a constant that reads a member", "a.ts", lines, [], "const b = x.y;", "const c = 1;"),
	added("a let", "a.ts", lines, [], "let b = 1;", "const c = 2;"),
	added("a constant taken apart", "a.ts", lines, [], "const { b } = x;", "const c = 2;"),
	added("an array with a spread", "a.ts", lines, [], "const b = [...x];", "const c = 2;"),
	added("an object with a getter", "a.ts", lines, [], "const b = { get d() { return 1; } };", "const c = 2;"),
	added("a function in a constant that uses the other", "a.ts", lines, [], "const b = () => c;", "const c = 2;"),
	added("a type that uses the other constant", "a.ts", lines, [], "const b = 1 as typeof c;", "const c = 2;"),
	added("a class extending an added class", "a.ts", lines, [], "class B {}", "class C extends B {}"),
	added("a class that uses an added constant", "a.ts", lines, [], "const b = 1;", "class C { d() { return b; } }"),
	added("a test that uses an added constant", "a.test.ts", lines, [], "const b = 1;", 'test("c", () => b);'),
	added("a field that uses a field", "a.ts", members, [], "b = 1;", "c = this.b;"),
	added("a field that passes the object on", "a.ts", members, [], "b = 1;", "c = [this];"),
	added("a field that reads a getter", "a.ts", members, ["get d() { return this.b; }"], "b = 1;", "c = this.d;"),
	plain("a type predicate about another name", "a.ts", "const a = (b: any, c: any): b is string => true;\n", "const a = (b: any, c: any): c is string => true;\n"),
	plain("a type predicate gone", "a.ts", "const a = (b: any): b is true => true;\n", "const a = (b: any): true => true;\n"),
	plain("a sure variable no longer sure", "a.ts", "let a!: number;\n", "let a: number;\n"),
	plain("a JSX comment changed", "a.tsx", "const a = <p>{/* one */}</p>;\n", "const a = <p>{/* two */}</p>;\n"),
	plain("a JSX comment gone", "a.tsx", "const a = <p>{/* one */}<b/></p>;\n", "const a = <p><b/></p>;\n"),
	added("a field named twice, once quoted", "a.ts", members, [], "a = 1;", '"a" = 2;'),
	added("a key and the same key quoted", "a.ts", object, [], "a: 1", '"a": 2'),
	added("a case that falls through", "a.ts", switched, [], "case 1: f();", "case 2: break;"),
	added("a base case that falls through", "a.ts", switched, ["case 0: f();", "case 9: break;"], "case 1: break;", "case 2: break;"),
	added("the default case", "a.ts", switched, [], "default: return;", "case 1: break;"),
	added("cases with a label in common", "a.ts", switched, [], "case 1: case 2: break;", "case 2: return;"),
	added("a constant right in a case", "a.ts", switched, [], "case 1: const a = 1; break;", "case 2: break;"),
	added("a case that is not a literal", "a.ts", switched, [], "case X: break;", "case 2: break;"),
	added("a case ending in a condition", "a.ts", switched, [], "case 1: if (y) break;", "case 2: break;"),
	["a comment moved to the next case", "a.ts", "", "", "", switched(["case 1:", "// about", "break;", "case 2: break;"]), switched(["case 1:", "break;", "case 2:", "// about", "break;"])],
	["a comment after the last case's end", "a.ts", switched([]), switched(["case 1: break;"]), switched(["case 2: break;"]), switched(["case 1: break;", "case 2: break;", "// about"]), switched(["case 2: break;", "case 1: break;", "// about"])],
	listed("lists swapped under their paragraphs", "a.md", prose, [], [one], [two], [one, two], ["Two.\n\n- a", "One.\n\n- b"]),
	listed("one side's paragraphs torn apart", "a.md", prose, [], [one, two], [three], [one, two, three], [one, three, two]),
	listed("one side's paragraphs swapped", "a.md", prose, [], [one, two], [three], [one, two, three], [three, two, one]),
	listed("a paragraph under another heading", "a.md", prose, ["## A", "## B"], ["## A", "One.", "## B"], ["## A", "## B", "Two."], ["## A", "One.", "## B", "Two."], ["## A", "Two.", "## B", "One."]),
	added("added numbered items", "a.md", lines, ["1. a"], "2. b", "3. c"),
	added("overloads", "a.ts", inside("interface X {", "}", ";"), [], "(a: string): 1", "(a: any): 2"),
	added("shorthand and longhand", "a.css", inside("a {", "}", ";"), [], "margin: 0", "margin-top: 1px"),
	added("rules that set the same property", "a.css", lines, [], "a { color: red }", ".b { color: blue }"),
	added("at-rules", "a.css", lines, [], "@media print { a { color: red } }", "b { margin: 0 }"),
];

describe("compareFile", () => {
	test("the same bytes are exact, and so is the same removal", () => {
		expect(compareFile({ path: "a.ts", base: "a", ours: null, theirs: "a" }, null, null)).toEqual({ outcome: "exact" });
		expect(compareFile({ path: "a.sh", base: null, ours: "a", theirs: "b" }, "ab", "ab")).toEqual({ outcome: "exact" });
	});

	test.each(formatting)("formatting: %s", (...row: Row) => {
		expect(outcome(row)).toEqual({ outcome: "equivalent", reason: "formatting" });
	});

	test.each(order)("order of additions: %s", (...row: Row) => {
		expect(outcome(row)).toEqual({ outcome: "equivalent", reason: "order of additions" });
	});

	test("both at once are both named", () => {
		const row = added("both", "a.ts", inside("const x = [", "];", ","), ['"a"'], '"b"', '"c"');
		row[6] = 'const x = ["a", "c", "b"];\n';
		expect(outcome(row)).toEqual({ outcome: "equivalent", reason: "formatting, order of additions" });
	});

	test.each(near)("wrong: %s", (...row: Row) => {
		expect(outcome(row).outcome).toBe("wrong");
	});

	test.each(freely)("order of additions, freely: %s", (...row: Row) => {
		expect(outcome(row)).toEqual({ outcome: "equivalent", reason: expect.stringContaining("order of additions") });
	});

	test("a line lost, doubled or changed is wrong, in every pair that is the same", () => {
		const passed: string[] = [];
		for (const [name, path, base, ours, theirs, answer, landed] of [...formatting, ...order, ...freely]) {
			const all = answer.split("\n");
			const broken = all.flatMap((line, at) => {
				if (line.trim() === "") return [];
				const changed = [...line.matchAll(/[\p{L}\p{N}_]+/gu)].map(word => [`${line.slice(0, word.index)}zz${line.slice(word.index + word[0].length)}`]);
				// A `;` alone on its line, doubled, is an empty statement, which counts as formatting.
				const doubled = line.trim() === ";" ? [] : [[line, line]];
				return [[], ...doubled, ...changed].map(now => all.toSpliced(at, 1, ...now).join("\n"));
			});
			for (const text of broken) if (compareFile({ path, base, ours, theirs }, text, landed).outcome !== "wrong") passed.push(`${name}: ${JSON.stringify(text)}`);
		}
		expect(passed).toEqual([]);
	});

	test("says where the first difference is, without the code", () => {
		const input = { path: "a.sh", base: "", ours: "", theirs: "" };
		expect(compareFile(input, "a\nb\n", "a\nc\n").reason).toBe("line 2 differs");
		expect(compareFile(input, null, "a").reason).toBe("the file is removed, though it landed");
		expect(compareFile(input, "a", null).reason).toBe("the file is kept, though it was removed");
	});
});
