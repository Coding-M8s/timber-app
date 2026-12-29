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
	added("switch cases", "a.ts", inside("switch (x) {", "}"), [], "case 1: break;", "case 2: break;"),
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

	test("says where the first difference is, without the code", () => {
		const input = { path: "a.sh", base: "", ours: "", theirs: "" };
		expect(compareFile(input, "a\nb\n", "a\nc\n").reason).toBe("line 2 differs");
		expect(compareFile(input, null, "a").reason).toBe("the file is removed, though it landed");
		expect(compareFile(input, "a", null).reason).toBe("the file is kept, though it was removed");
	});
});
