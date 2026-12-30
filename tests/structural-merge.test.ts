import { describe, expect, test } from "bun:test";
import { mergeFile, type MergeResult } from "../src/shared/structural-merge";

const run = (path: string, base: string | null, ours: string | null, theirs: string | null) => mergeFile({ path, base, ours, theirs });

/** Lines joined, each with its end. */
const lines = (...all: string[]) => all.map(line => `${line}\n`).join("");

function text(result: MergeResult): string | null {
	if (!result.ok) throw new Error(`refused: ${result.reason}`);
	return result.text;
}

function reason(result: MergeResult): string {
	if (result.ok) throw new Error(`merged: ${result.text}`);
	return result.reason;
}

/** Cases as: name, base, ours, theirs, merged. */
type Case = [string, string, string, string, string];

function merges(path: string, cases: Case[]): void {
	test.each(cases)("%s", (_name, base, ours, theirs, merged) => {
		expect(text(run(path, base, ours, theirs))).toBe(merged);
		const swapped = run(path, base, theirs, ours);
		expect(swapped.ok).toBe(true);
		expect(text(run(path, base, ours, base))).toBe(ours);
		expect(text(run(path, base, base, theirs))).toBe(theirs);
	});
}

/** Cases as: name, base, ours, theirs, part of the reason. Refused either way round. */
function refuses(path: string, cases: Case[]): void {
	test.each(cases)("%s", (_name, base, ours, theirs, why) => {
		expect(reason(run(path, base, ours, theirs))).toContain(why);
		expect(run(path, base, theirs, ours).ok).toBe(false);
	});
}

describe("TypeScript: both sides add", () => {
	merges("src/a.ts", [
		["an import", lines('import { a } from "a";', "", "a();"), lines('import { a } from "a";', 'import { b } from "b";', "", "a();"), lines('import { a } from "a";', 'import { c } from "c";', "", "a();"), lines('import { a } from "a";', 'import { b } from "b";', 'import { c } from "c";', "", "a();")],
		["a name to one import", lines('import { a } from "a";'), lines('import { a, b } from "a";'), lines('import { a, c } from "a";'), lines('import { a, b, c } from "a";')],
		["a name to an import of many lines", lines("import {", "\ta,", '} from "a";'), lines("import {", "\ta,", "\tb,", '} from "a";'), lines("import {", "\ta,", "\tc,", '} from "a";'), lines("import {", "\ta,", "\tb,", "\tc,", '} from "a";')],
		["a member to a union on one long line", lines('type P = Pick<Engine, | "status" | "diff">;'), lines('type P = Pick<Engine, | "status" | "diff" | "rebase">;'), lines('type P = Pick<Engine, | "status" | "diff" | "remove">;'), lines('type P = Pick<Engine, | "status" | "diff" | "rebase" | "remove">;')],
		["a member at the start of a union", lines('type P = "a" | "b";'), lines('type P = "c" | "a" | "b";'), lines('type P = "d" | "a" | "b";'), lines('type P = "c" | "d" | "a" | "b";')],
		["a property on one line", "const o = { a: 1 };\n", "const o = { a: 1, b: 2 };\n", "const o = { c: 3, a: 1 };\n", "const o = { c: 3, a: 1, b: 2 };\n"],
		["a property with trailing commas", lines("const o = {", "\ta: 1,", "};"), lines("const o = {", "\ta: 1,", "\tb: 2,", "};"), lines("const o = {", "\ta: 1,", "\tc: 3,", "};"), lines("const o = {", "\ta: 1,", "\tb: 2,", "\tc: 3,", "};")],
		["a property without trailing commas", lines("const o = {", "\ta: 1", "};"), lines("const o = {", "\ta: 1,", "\tb: 2", "};"), lines("const o = {", "\ta: 1,", "\tc: 3", "};"), lines("const o = {", "\ta: 1,", "\tb: 2,", "\tc: 3", "};")],
		["a property in the middle and at the end", lines("const o = {", "\ta: 1,", "\tz: 9,", "};"), lines("const o = {", "\ta: 1,", "\tm: 5,", "\tz: 9,", "};"), lines("const o = {", "\ta: 1,", "\tz: 9,", "\tn: 6,", "};"), lines("const o = {", "\ta: 1,", "\tm: 5,", "\tz: 9,", "\tn: 6,", "};")],
		["the first property of an empty object", "const o = {};\n", "const o = { a: 1 };\n", "const o = { b: 1 };\n", "const o = { a: 1, b: 1 };\n"],
		["an interface member", lines("interface Row {", "\tpath: string;", "}"), lines("interface Row {", "\tpath: string;", "\tbranch: string;", "}"), lines("interface Row {", "\tpath: string;", "\tdirty?: boolean;", "}"), lines("interface Row {", "\tpath: string;", "\tbranch: string;", "\tdirty?: boolean;", "}")],
		["a member of a type on one line", "interface I { a: string }\n", "interface I { a: string; b: number }\n", "interface I { a: string; c: number }\n", "interface I { a: string; b: number; c: number }\n"],
		["a class method", lines("class Store {", "\tload() {}", "}"), lines("class Store {", "\tload() {}", "", "\tsave() {}", "}"), lines("class Store {", "\tload() {}", "", "\tclear() {}", "}"), lines("class Store {", "\tload() {}", "", "\tsave() {}", "", "\tclear() {}", "}")],
		["a function", lines("function a() {}"), lines("function a() {}", "", "function b() {}"), lines("function a() {}", "", "function c() {}"), lines("function a() {}", "", "function b() {}", "", "function c() {}")],
		["a switch case", lines("switch (v) {", '\tcase "a":', "\t\treturn 1;", "}"), lines("switch (v) {", '\tcase "a":', "\t\treturn 1;", '\tcase "b":', "\t\treturn 2;", "}"), lines("switch (v) {", '\tcase "a":', "\t\treturn 1;", '\tcase "c":', "\t\treturn 3;", "}"), lines("switch (v) {", '\tcase "a":', "\t\treturn 1;", '\tcase "b":', "\t\treturn 2;", '\tcase "c":', "\t\treturn 3;", "}")],
		["an array entry", lines("const l = [", '\t"a",', "];"), lines("const l = [", '\t"a",', '\t"b",', "];"), lines("const l = [", '\t"a",', '\t"c",', "];"), lines("const l = [", '\t"a",', '\t"b",', '\t"c",', "];")],
		["a test in a describe", lines('describe("d", () => {', '\ttest("a", () => {});', "});"), lines('describe("d", () => {', '\ttest("a", () => {});', '\ttest("b", () => {});', "});"), lines('describe("d", () => {', '\ttest("a", () => {});', '\ttest("c", () => {});', "});"), lines('describe("d", () => {', '\ttest("a", () => {});', '\ttest("b", () => {});', '\ttest("c", () => {});', "});")],
		["an enum member with a value", lines("enum E {", "\tA = 1,", "}"), lines("enum E {", "\tA = 1,", "\tB = 2,", "}"), lines("enum E {", "\tA = 1,", "\tC = 3,", "}"), lines("enum E {", "\tA = 1,", "\tB = 2,", "\tC = 3,", "}")],
		["a property in a file with CRLF line ends", "const o = {\r\n\ta: 1,\r\n};\r\n", "const o = {\r\n\ta: 1,\r\n\tb: 2,\r\n};\r\n", "const o = {\r\n\ta: 1,\r\n\tc: 3,\r\n};\r\n", "const o = {\r\n\ta: 1,\r\n\tb: 2,\r\n\tc: 3,\r\n};\r\n"],
		["the same property, which stands once", "const o = { a: 1 };\n", "const o = { a: 1, b: 2, c: 3 };\n", "const o = { a: 1, b: 2, d: 4 };\n", "const o = { a: 1, b: 2, c: 3, d: 4 };\n"],
	]);
});

describe("TypeScript: one side adds beside what the other changes", () => {
	merges("src/a.ts", [
		["adds after an edited property", lines("const o = {", "\ta: 1,", "\tb: 2,", "};"), lines("const o = {", "\ta: 1,", "\tx: 9,", "\tb: 2,", "};"), lines("const o = {", "\ta: 5,", "\tb: 2,", "};"), lines("const o = {", "\ta: 5,", "\tx: 9,", "\tb: 2,", "};")],
		["adds before a deleted property", lines("const o = {", "\ta: 1,", "\tb: 2,", "};"), lines("const o = {", "\ta: 1,", "\tx: 9,", "\tb: 2,", "};"), lines("const o = {", "\ta: 1,", "};"), lines("const o = {", "\ta: 1,", "\tx: 9,", "};")],
		["adds to a function the other side added to a different part of", lines("function f() {", "\tg();", "}", "", "function h() {}"), lines("function f() {", "\tg();", "\ti();", "}", "", "function h() {}"), lines("function f() {", "\tg();", "}", "", "function h() {}", "", "function j() {}"), lines("function f() {", "\tg();", "\ti();", "}", "", "function h() {}", "", "function j() {}")],
	]);
});

describe("TypeScript: refusals", () => {
	refuses("src/a.ts", [
		["two calls on one object", lines("function f() {", "\tg();", "}"), lines("function f() {", "\tg();", "\tlog.add(1);", "}"), lines("function f() {", "\tg();", "\tlog.add(2);", "}"), "where the order may matter"],
		["a guard that returns beside a call", "f();\n", "f();\nif (done) return;\n", "f();\nsend();\n", "where the order may matter"],
		["an expectation beside an action on what it names", "open(panel);\n", "open(panel);\nexpect(panel.open).toBe(true);\n", "open(panel);\npanel.close();\n", "where the order may matter"],
		["a declaration that uses the other's name", "f();\n", "f();\nconst t = 1;\n", "f();\nconst u = t + 1;\n", "where the order may matter"],
		["two imports for their effect", 'import "a";\n', 'import "a";\nimport "b";\n', 'import "a";\nimport "c";\n', "where the order may matter"],
		["a spread beside a named property", "const o = { a: 1 };\n", "const o = { a: 1, ...more };\n", "const o = { a: 1, b: 2 };\n", "a spread makes their order matter"],
		["a parameter both sides add", "function f(a: number) {}\n", "function f(a: number, b: number) {}\n", "function f(a: number, c: number) {}\n", 'Both sides changed "f" (line 1) differently.'],
		["one declaration added twice with two values", "const s = 1;\n", "const s = 1;\nexport const q = 2;\n", "const s = 1;\nexport const q = 3;\n", "with different content"],
		["both edit one value", "const o = { a: 1 };\n", "const o = { a: 2 };\n", "const o = { a: 3 };\n", "differently"],
		["one side removes what the other edits", lines("const o = {", "\ta: 1,", "\tb: 2,", "};"), lines("const o = {", "\ta: 1,", "};"), lines("const o = {", "\ta: 1,", "\tb: 3,", "};"), "One side removed or renamed b"],
		["a rename of a function the other side edits", lines("function f() {", "\ta();", "}"), lines("function g() {", "\ta();", "}"), lines("function f() {", "\ta();", "\tb();", "}"), "One side removed or renamed f"],
		["both reorder", lines("const o = {", "\ta: 1,", "\tb: 2,", "\tc: 3,", "};"), lines("const o = {", "\tc: 3,", "\ta: 1,", "\tb: 2,", "};"), lines("const o = {", "\tb: 2,", "\tc: 3,", "\ta: 1,", "};"), "Both sides reordered"],
		["a removed name the other side starts to use", lines("const limit = 1;", "", "export function f() {", "\treturn 0;", "}", "", "export function g() {", "\treturn limit;", "}"), lines("export function f() {", "\treturn 0;", "}", "", "export function g() {", "\treturn 2;", "}"), lines("const limit = 1;", "", "export function f() {", "\treturn limit;", "}", "", "export function g() {", "\treturn limit;", "}"), "limit"],
	]);

	refuses("src/a.tsx", [
		["JSX children both sides add", lines("const v = <ul>", "\t<li>a</li>", "</ul>;"), lines("const v = <ul>", "\t<li>a</li>", "\t<li>b</li>", "</ul>;"), lines("const v = <ul>", "\t<li>a</li>", "\t<li>c</li>", "</ul>;"), "where the order matters"],
	]);
});

describe("CSS", () => {
	merges("src/a.css", [
		["both add a rule", lines(".a {", "\tcolor: red;", "}"), lines(".a {", "\tcolor: red;", "}", "", ".b {", "\tgap: 1px;", "}"), lines(".a {", "\tcolor: red;", "}", "", ".c {", "\tgap: 2px;", "}"), lines(".a {", "\tcolor: red;", "}", "", ".b {", "\tgap: 1px;", "}", "", ".c {", "\tgap: 2px;", "}")],
		["both add a declaration", lines(".a {", "\tcolor: red;", "}"), lines(".a {", "\tcolor: red;", "\tgap: 1px;", "}"), lines(".a {", "\tcolor: red;", "\twidth: 2px;", "}"), lines(".a {", "\tcolor: red;", "\tgap: 1px;", "\twidth: 2px;", "}")],
	]);
	refuses("src/a.css", [
		["a shorthand beside its part", ".a { color: red }\n", ".a { color: red; margin: 0 }\n", ".a { color: red; margin-top: 1px }\n", "their order matters"],
		["rules that style one thing two ways", ".a {}\n", ".a {}\n.x .b { color: red }\n", ".a {}\ndiv .b { color: blue }\n", "style the same thing differently"],
		["two imports in one place", '@import "x";\n.a {}\n', '@import "x";\n@import "y";\n.a {}\n', '@import "x";\n@import "z";\n.a {}\n', "where the order of imports matters"],
	]);
});

describe("JSON", () => {
	merges("package.json", [
		["both add a key", lines("{", '\t"a": 1', "}"), lines("{", '\t"a": 1,', '\t"b": 2', "}"), lines("{", '\t"a": 1,', '\t"c": 3', "}"), lines("{", '\t"a": 1,', '\t"b": 2,', '\t"c": 3', "}")],
		["both add to one nested object", '{ "d": { "a": 1 } }\n', '{ "d": { "a": 1, "b": 2 } }\n', '{ "d": { "a": 1, "c": 3 } }\n', '{ "d": { "a": 1, "b": 2, "c": 3 } }\n'],
	]);
	refuses("package.json", [
		["one key with two values", '{ "a": 1 }\n', '{ "a": 1, "b": 2 }\n', '{ "a": 1, "b": 3 }\n', "with different content"],
	]);
});

describe("Markdown", () => {
	const words = lines("# Words", "", "- **arena**: a place", "  to compare.");
	merges("GLOSSARY.md", [
		["both add a term", words, `${words}- **chop**: a task,\n  wrapped.\n`, `${words}- **find**: a search.\n`, `${words}- **chop**: a task,\n  wrapped.\n- **find**: a search.\n`],
		["both add a section", lines("# D", "", "## A", "", "text a"), lines("# D", "", "## A", "", "text a", "", "## B", "", "text b"), lines("# D", "", "## A", "", "text a", "", "## C", "", "text c"), lines("# D", "", "## A", "", "text a", "", "## B", "", "text b", "", "## C", "", "text c")],
		["both add a table row", lines("| k | v |", "| - | - |", "| a | 1 |"), lines("| k | v |", "| - | - |", "| a | 1 |", "| b | 2 |"), lines("| k | v |", "| - | - |", "| a | 1 |", "| c | 3 |"), lines("| k | v |", "| - | - |", "| a | 1 |", "| b | 2 |", "| c | 3 |")],
		["both add a paragraph, with CRLF", "# D\r\n\r\npara\r\n", "# D\r\n\r\npara\r\n\r\nmine\r\n", "# D\r\n\r\npara\r\n\r\nyours\r\n", "# D\r\n\r\npara\r\n\r\nmine\r\n\r\nyours\r\n"],
	]);
	refuses("docs/a.md", [
		["items of an ordered list", "1. a\n", "1. a\n2. b\n", "1. a\n2. c\n", "where the order matters"],
	]);
});

describe("files as a whole", () => {
	test("sides that agree, or that one side alone changed, need no look inside", () => {
		expect(text(run("a.ts", "a", "b", "b"))).toBe("b");
		expect(text(run("a.ts", "a", "a", "}{"))).toBe("}{");
		expect(text(run("a.ts", "a", null, "a"))).toBeNull();
		expect(text(run("a.ts", null, null, "new"))).toBe("new");
		expect(text(run("a.ts", "a", null, null))).toBeNull();
	});

	test.each([
		["deleted and changed", "a", null, "b", "ours deleted the file, which theirs changed."],
		["changed and deleted", "a", "b", null, "theirs deleted the file, which ours changed."],
		["added two ways", null, "a", "b", "Both sides added this file with different content."],
	])("%s is refused", (_name, base, ours, theirs, why) => {
		expect(reason(run("a.ts", base, ours, theirs))).toBe(why);
	});

	test("a kind of file without a grammar merges by lines only", () => {
		expect(text(run("a.txt", "a\nb\nc\n", "A\nb\nc\n", "a\nb\nC\n"))).toBe("A\nb\nC\n");
		expect(reason(run("a.txt", "a\n", "b\n", "c\n"))).toBe("Git's line rules find a conflict, and this kind of file is not merged by structure.");
	});

	test("a side that does not parse merges by lines only, and says so when they conflict", () => {
		const base = "const a = 1;\n\n\nconst b = 2;\n";
		expect(text(run("a.ts", base, base.replace("1", "(("), base.replace("2", "3")))).toBe("const a = ((;\n\n\nconst b = 3;\n");
		expect(reason(run("a.ts", "const a = 1;\n", "const a = ((;\n", "const a = 3;\n"))).toBe("ours does not parse at line 1, and Git's line rules find a conflict.");
	});

	test("never throws, whatever the text", () => {
		const garbage = ["", "}{", "((((", "\u0000\ufffd", "<<<<<<< a\n=======\n>>>>>>> b\n", "{\"a\":", "# h\n- **", "a {", "`${", "[".repeat(5000), "\r\r\n\t"];
		for (const path of ["a.ts", "a.tsx", "a.css", "a.json", "a.md", "a"]) {
			garbage.forEach((base, index) => {
				const result = run(path, base, garbage[(index + 1) % garbage.length]!, garbage[(index + 4) % garbage.length]!);
				expect(typeof result.ok).toBe("boolean");
			});
		}
	});
});

describe("both sides replace", () => {
	const replaced = "Both sides replaced";
	refuses("src/a.ts", [
		["one array entry", "const p = [1, 2, 3];\n", "const p = [1, 5, 3];\n", "const p = [1, 6, 3];\n", "Both sides replaced 2 in the items of p differently."],
		["the last array entry", "const p = [1, 2];\n", "const p = [1, 5];\n", "const p = [1, 6];\n", replaced],
		["neighbouring array entries, one each", "const p = [1, 2, 3, 4];\n", "const p = [1, 5, 3, 4];\n", "const p = [1, 2, 6, 4];\n", "differently"],
		["a property, by renaming it two ways", "const o = { a: 1 };\n", "const o = { b: 1 };\n", "const o = { c: 1 };\n", "Both sides replaced a in the properties of o differently."],
		["a statement", lines("function f() {", "\tstart();", "}"), lines("function f() {", "\topen(1);", "}"), lines("function f() {", "\tlaunch(2);", "}"), "differently"],
		["an entry one side only removes", "const p = [1, 2, 3];\n", "const p = [1, 3];\n", "const p = [1, 6, 3];\n", "removed"],
	]);
	refuses("docs/a.md", [
		["a bullet without a name", lines("- keep", "- old words", "- last"), lines("- keep", "- apples", "- last"), lines("- keep", "- pears", "- last"), "differently"],
		["a paragraph", lines("# D", "", "old words"), lines("# D", "", "apples"), lines("# D", "", "pears"), "differently"],
		["a bullet one side only removes", lines("- keep", "- old words", "- last"), lines("- keep", "- last"), lines("- keep", "- pears", "- last"), "removed"],
	]);
	merges("src/a.ts", [
		["the same way, which stands once", "const p = [1, 2, 3];\n", "const p = [1, 5, 3];\n", "const p = [1, 5, 3, 4];\n", "const p = [1, 5, 3, 4];\n"],
		["one side only, beside the other's addition elsewhere", "const p = [1, 2, 3];\n", "const p = [1, 5, 3];\n", "const p = [1, 2, 3, 4];\n", "const p = [1, 5, 3, 4];\n"],
	]);
});

describe("lists inside what has no name", () => {
	merges("src/a.ts", [
		["items in a call's argument", 'run("git", ["add", "-A"]);\n', 'run("git", ["add", "-A", "-f"]);\n', 'run("git", ["add", "-A", "-n"]);\n', 'run("git", ["add", "-A", "-f", "-n"]);\n'],
		["properties of an unnamed item", "const l = [{ a: 1 }];\n", "const l = [{ a: 1, b: 2 }];\n", "const l = [{ a: 1, c: 3 }];\n", "const l = [{ a: 1, b: 2, c: 3 }];\n"],
	]);
});

describe("the same addition at two places", () => {
	const base = lines('import { a } from "a";', "", "export function f() {", "\treturn a;", "}", "", "export function g() {", "\treturn a;", "}");
	const top = (added: string) => base.replace('from "a";\n', `from "a";\n${added}\n`);
	const low = (added: string) => base.replace("}\n\nexport function g", `}\n\n${added}\n\nexport function g`);
	test.each([
		["an import", 'import { b } from "b";', 'import { b } from "b";', 'import { b } from "b";'],
		["a declaration", "const limit = 3;", "const limit = 3;", "const limit = 3;"],
		["two imports of one source", 'import { b } from "b";', 'import { c } from "b";', 'import { b, c } from "b";'],
	])("%s stands once, at ours' place", (_name, mine, other, once) => {
		expect(text(run("a.ts", base, top(mine), low(other)))).toBe(top(once));
		const swapped = text(run("a.ts", base, low(other), top(mine)))!;
		expect(swapped.split("\n").filter(line => line.endsWith('from "b";') || line.startsWith("const limit")).length).toBe(1);
	});
});

describe("the reason names the innermost place", () => {
	test("an entry both changed, inside a unit whose lines conflict", () => {
		const base = "export const o = make({ limit: 1 }, first);\n";
		const why = reason(run("a.ts", base, "export const o = make({ limit: 2 }, first);\n", "export const o = make({ limit: 3 }, second);\n"));
		expect(why).toStartWith('Both sides changed "limit" (line 1) differently.');
	});
});

describe("the reason names the trouble inside a unit both sides reshaped", () => {
	const unit = (a: string, b: string, limit: number) => lines("function f(", `\ta: ${a},`, "\tkeep: number,", `\tb: ${b},`, ") {", `\tconst o = { limit: ${limit} };`, "\treturn o;", "}");

	test("not the whole function", () => {
		const why = reason(run("a.ts", unit("number", "number", 1), unit("string", "number", 2), unit("number", "string", 3)));
		expect(why).toStartWith('Both sides changed "limit" (line 6) differently.');
	});
});

describe("one side adds what the other adds, and more", () => {
	merges("src/a.ts", [
		["statements, of which one is shared", "run();\n", "one();\ntwo();\nrun();\n", "one();\nrun();\n", "one();\ntwo();\nrun();\n"],
	]);
});

describe("parts of one text both sides changed", () => {
	const note = (text: string) => lines(`/** ${text} */`, "const a = 1;");
	merges("src/a.ts", [
		["two sentences of a comment", note("Holds the rows. The caller sorts them."), note("Holds the open rows. The caller sorts them."), note("Holds the rows. The caller keeps their order."), note("Holds the open rows. The caller keeps their order.")],
		["two arguments of a call", "const open = show(ready, count, closed);\n", "const open = show(isReady, count, closed);\n", "const open = show(ready, count, hidden);\n", "const open = show(isReady, count, hidden);\n"],
		["a title and a property around a list", 'open({ title: "old", names: [first], wide: false });\n', 'open({ title: "old", names: [first, second], wide: false });\n', 'open({ title: "old", names: [first], wide: true });\n', 'open({ title: "old", names: [first, second], wide: true });\n'],
	]);
	merges("docs/a.md", [
		["two sentences of a paragraph", "The panel lists files. It sorts them by name.\n", "The panel lists changed files. It sorts them by name.\n", "The panel lists files. It sorts them by date.\n", "The panel lists changed files. It sorts them by date.\n"],
	]);

	test("sentences both add at one place stand with ours first", () => {
		const base = "The panel lists files.\n";
		const [ours, theirs] = [`${base.trimEnd()} A click opens one.\n`, `${base.trimEnd()} Escape closes it.\n`];
		expect(text(run("docs/a.md", base, ours, theirs))).toBe("The panel lists files. A click opens one. Escape closes it.\n");
		expect(text(run("docs/a.md", base, theirs, ours))).toBe("The panel lists files. Escape closes it. A click opens one.\n");
	});

	refuses("src/a.ts", [
		["one number two ways", "const limit = 5;\n", "const limit = 6;\n", "const limit = 7;\n", "differently"],
		["two neighbouring words of a condition", "const ok = a > 5;\n", "const ok = b > 5;\n", "const ok = a > 6;\n", "differently"],
		["a parameter both sides add", "function f(a: number) {}\n", "function f(a: number, b: number) {}\n", "function f(a: number, c: number) {}\n", ""],
	]);
	refuses("docs/a.md", [
		["one word two ways", "The switch is on by default.\n", "The switch is off by default.\n", "The switch is not on by default.\n", "differently"],
	]);
});

describe("a test one side renamed", () => {
	const spec = (title: string, limit: number, more = "") => lines(`test("${title}", () => {`, "\tconst rows = load(source);", `\texpect(rows.length).toBe(${limit});`, "\texpect(rows[0]).toBeDefined();", ...more ? [`\t${more}`] : [], "});");
	merges("tests/a.test.ts", [
		["is one test with what the other added to it", spec("loads rows", 2), spec("loads every row", 2), spec("loads rows", 2, "expect(source.closed).toBe(true);"), spec("loads every row", 2, "expect(source.closed).toBe(true);")],
	]);
});

describe("statements that cannot disturb each other", () => {
	test("two declarations stay, ours first, though each calls something", () => {
		const [base, ours, theirs] = [["start();"], ["start();", "const rows = load();"], ["start();", "const title = name();"]].map(body => lines("function f() {", ...body.map(one => `\t${one}`), "}")) as [string, string, string];
		expect(text(run("a.ts", base, ours, theirs))).toBe(lines("function f() {", "\tstart();", "\tconst rows = load();", "\tconst title = name();", "}"));
	});

	test("an expectation added beside one the other side removed stays", () => {
		const base = "test(\"states\", () => {\n\texpect(states(gemini)).toBe(3);\n});\n";
		const ours = base.replace("\texpect", "\texpect(states(copilot)).toBe(3);\n\texpect");
		const theirs = "test(\"states\", () => {\n});\n";
		expect(text(run("a.test.ts", base, ours, theirs))).toBe("test(\"states\", () => {\n\texpect(states(copilot)).toBe(3);\n});\n");
	});
});

describe("commands of a shell block", () => {
	const block = (language: string, ...commands: string[]) => lines(`\`\`\`${language}`, ...commands, "```");
	merges("docs/a.md", [
		["both sides add", block("bash", "bun run check"), block("bash", "bun run check", "bun run one"), block("bash", "bun run check", "bun run two"), block("bash", "bun run check", "bun run one", "bun run two")],
	]);
	refuses("docs/a.md", [
		["of another language", block("python", "a()"), block("python", "a()", "b()"), block("python", "a()", "c()"), ""],
	]);
});

describe("one new text holds the other", () => {
	const settings = (...names: string[]) => lines(`export const SECTIONS = [${names.map(name => `"${name}"`).join(", ")}] as const;`);
	merges("src/a.ts", [
		["and more is taken", "run();\n", `run();\n${settings("layout", "theme", "agents")}`, `run();\n${settings("layout", "theme", "agents", "editor", "shell")}`, `run();\n${settings("layout", "theme", "agents", "editor", "shell")}`],
	]);
	test("a file both added", () => {
		const small = lines("export function sections() {", '\treturn ["layout", "theme"];', "}");
		const large = small.replace('"theme"', '"theme", "editor", "shell"');
		expect(text(run("a.ts", null, small, large))).toBe(large);
		expect(text(run("a.ts", null, large, small))).toBe(large);
	});
	refuses("src/a.ts", [
		["but one word apart", "run();\n", "run();\nconst ready = isOpen(panel, rows, false);\n", "run();\nconst ready = !isOpen(panel, rows, false);\n", "different content"],
	]);
});

describe("one property written two ways", () => {
	const object = (...more: string[]) => lines("export const o = {", "\ta: 1,", ...more.map(one => `\t${one},`), "};");
	const both = (name: string, one: string, other: string, why = "with different content"): [string, string, string, string, string] => [name, object(), object(one), object(other), why];
	refuses("src/a.ts", [
		both("with and without quotes", "b: 2", '"b": 3'),
		both("in two sorts of quotes", "'b-c': 2", '"b-c": 3'),
		both("in brackets", "b: 2", '["b"]: 3'),
		both("as a template in brackets", "b: 2", "[`b`]: 3"),
		both("as a template and in quotes", "'b-$c': 2", "[`b-$c`]: 3"),
		both("with an escape", "b: 2", '"\\x62": 3'),
		both("as a number and as its text", "16: 2", '"16": 3'),
		both("as one number in two bases", "16: 2", "0x10: 3"),
		both("as a value and as a getter", "b: 2", "get b() { return 3; }", "both as a property and as a getter"),
		["in an interface", "interface I {\n\ta: 1;\n}\n", "interface I {\n\ta: 1;\n\tb: 2;\n}\n", 'interface I {\n\ta: 1;\n\t"b": 3;\n}\n', "with different content"],
	]);
	merges("src/a.ts", [
		["a name in quotes that only looks like a getter", object(), object('"get b": 2'), object("get b() { return 3; }"), object('"get b": 2', "get b() { return 3; }")],
		["a template with a placeholder, whose name is not known", object(), object("b: 2"), object("[`${b}`]: 3"), object("b: 2", "[`${b}`]: 3")],
		["a getter and a setter", object(), object("get b() { return 3; }"), object("set b(to) { keep(to); }"), object("get b() { return 3; }", "set b(to) { keep(to); }")],
		["quotes one side added and a value the other changed", object("b: 2"), object('"b": 2'), object("b: 3"), object('"b": 3')],
	]);
});

describe("statements whose order may tell", () => {
	const inBody = (...added: string[]) => lines("export function f() {", "\tstart();", ...added.map(one => `\t${one}`), "}");
	const pair = (name: string, one: string, other: string): [string, string, string, string, string] => [name, inBody(), inBody(one), inBody(other), "where the order may matter"];

	refuses("src/a.ts", [
		pair("two effects on one path", 'writeFileSync(path, "a");', "rmSync(path);"),
		pair("one function called twice", 'push("a");', 'push("b");'),
		pair("two awaited effects", "await save();", "await load();"),
		pair("two awaited declarations", "const a = await read();", "const b = await other();"),
		pair("a delete beside a use", "delete cache.rows;", "send(cache);"),
		pair("an assignment into a passed object", "Object.assign(options, patch);", "send(options);"),
		pair("a step beside a read", "state.count++;", "log(state.count);"),
		pair("a step before a read", "++state.count;", "log(state.count);"),
		pair("a method on a passed object", "rows.push(1);", "send(rows);"),
		pair("a destructuring assignment", "[left, right] = [right, left];", "send(left);"),
		pair("an effect inside an initializer", "const first = take(queue);", "const count = size(queue);"),
		pair("an expectation that acts beside the same action", "expect(next()).toBe(1);", "next();"),
	]);
	refuses("src/a.ts", [
		["awaited effects at file level", "start();\n", "start();\nawait save();\n", "start();\nawait load();\n", "where the order may matter"],
		["two effects on one path in a test", 'test("t", () => {\n\tstart();\n});\n', 'test("t", () => {\n\tstart();\n\ttouch(path);\n});\n', 'test("t", () => {\n\tstart();\n\tdrop(path);\n});\n', "where the order may matter"],
	]);

	refuses("src/a.ts", [
		pair("a throw beside a call", 'throw new Error("no");', "cleanup();"),
		pair("a guard that throws", 'if (x < 0) throw new Error("no");', "save(x);"),
		pair("a guard that throws beside a declaration", 'if (x < 0) throw new Error("no");', "const y = half(z);"),
		pair("the end of the program", "process.exit(0);", "const code = 1;"),
		pair("two tagged templates", "sql`a`;", "sql`b`;"),
		pair("a tagged template beside a call", "sql`delete`;", "render();"),
		pair("tagged templates of two tags, one a method and one with a type", "db.run`a`;", "sql<Row>`b`;"),
		pair("declarations that hand one name to a tag and to a call", "const a = sql`${rows}`;", "const b = size(rows);"),
		pair("two modules loaded for what they do", 'import("./one");', 'import("./two");'),
		pair("two calls that share no name", "closeAll();", "flushQueue();"),
		pair("two calls of which one is handed a part of the other's", "follow(speech, after);", "recorder.turn(after.on);"),
		pair("an awaited call beside another", "await load();", "render();"),
		pair("an awaited declaration beside one that calls", "const a = await load();", "const b = render();"),
		["two yields", "function* f() {\n\tstart();\n}\n", "function* f() {\n\tstart();\n\tyield 2;\n}\n", "function* f() {\n\tstart();\n\tyield 3;\n}\n", "where the order may matter"],
		["one function called twice at file level", "start();\n", 'start();\nregister("b");\n', 'start();\nregister("c");\n', "where the order may matter"],
		["two calls at file level", "start();\n", "start();\nqueue.resume();\n", "start();\nrecorder.turn(on);\n", "where the order may matter"],
	]);
});

describe("a list one side wrapped in something new", () => {
	const view = (...inner: string[]) => lines("const view = (", "\t<main>", "\t\t<Title />", ...inner, "\t</main>", ");");
	merges("src/a.tsx", [
		["takes the other side's change to it", view("\t\t<Keys disabled={off} send={send} drawing={drawing} />"), view("\t\t<Foot selection={picked}>", "\t\t\t<Keys disabled={off} send={send} drawing={drawing} />", "\t\t</Foot>"), view("\t\t<Keys disabled={off} send={send} files={files} drawing={drawing} />"), view("\t\t<Foot selection={picked}>", "\t\t\t<Keys disabled={off} send={send} files={files} drawing={drawing} />", "\t\t</Foot>")],
	]);
});

describe("small shapes both sides edit", () => {
	merges("docs/a.md", [
		["a name added on each side of one that stays", "The sections Chops, Layout, Rendering follow them.\n", "The sections Chops, Editor, Layout, Rendering follow them.\n", "The sections Chops, Layout, Notifications, Rendering follow them.\n", "The sections Chops, Editor, Layout, Notifications, Rendering follow them.\n"],
	]);
	merges("src/a.tsx", [
		["two parts of a sentence with expressions", "const note = <p>{name} shows its limits only here. The key is kept in a file, and is sent to {label}.</p>;\n", "const note = <p>{name} has no command for its limits. The key is kept in a file, and is sent to {label}.</p>;\n", "const note = <p>{name} shows its limits only here. The key is kept in the keyring, and is sent to {label}.</p>;\n", "const note = <p>{name} has no command for its limits. The key is kept in the keyring, and is sent to {label}.</p>;\n"],
	]);
	merges("src/a.ts", [
		["a destructured declaration both widened", lines("const { files, phone } = makeParts(options);"), lines("const { files, phone, search } = makeParts(options);"), lines("const { history, files, phone } = makeParts(options);"), lines("const { history, files, phone, search } = makeParts(options);")],
		["a list of one more name", "run();\n", 'run();\nexport const SECTIONS = ["layout"] as const;\n', 'run();\nexport const SECTIONS = ["layout", "editor"] as const;\n', 'run();\nexport const SECTIONS = ["layout", "editor"] as const;\n'],
	]);
});

describe("a renamed test that grew", () => {
	const spec = (title: string, ...more: string[]) => lines(`test("${title}", () => {`, "\tconst rows = load(source);", "\texpect(rows.length).toBe(2);", ...more.map(one => `\t${one}`), "});");
	const grown = ["expect(rows[0]).toBeDefined();", "expect(rows[1]).toBeDefined();", "expect(source.closed).toBe(true);"];
	merges("tests/a.test.ts", [
		["is still the one the other side edited", spec("loads rows"), spec("loads every row", ...grown), spec("loads rows").replace("toBe(2)", "toBe(3)"), spec("loads every row", ...grown).replace("toBe(2)", "toBe(3)")],
	]);
});

describe("a condition and what it guards", () => {
	const refused = "changed a condition";
	refuses("src/a.ts", [
		["a negation and a branch", "const x = a ? b : d;\n", "const x = !a ? b : d;\n", "const x = a ? b : e;\n", refused],
		["two operands of a chain", "const x = ready && count && open;\n", "const x = isReady && count && open;\n", "const x = ready && count && shown;\n", refused],
		["a negation and an operand of one condition", "if (has(a, b)) go();\n", "if (!has(a, b)) go();\n", "if (has(a, c)) go();\n", refused],
	]);
	merges("src/a.ts", [
		["two arguments in one operand", "const x = ready && show(first, second, third);\n", "const x = ready && show(one, second, third);\n", "const x = ready && show(first, second, three);\n", "const x = ready && show(one, second, three);\n"],
		["a condition and the body under it", "if (a) {\n\tone();\n\tkeep();\n}\n", "if (b) {\n\tone();\n\tkeep();\n}\n", "if (a) {\n\ttwo();\n\tkeep();\n}\n", "if (b) {\n\ttwo();\n\tkeep();\n}\n"],
		["the two branches", "const x = a ? b(first, 1) : d(second, 2);\n", "const x = a ? b(one, 1) : d(second, 2);\n", "const x = a ? b(first, 1) : d(second, 3);\n", "const x = a ? b(one, 1) : d(second, 3);\n"],
	]);
});

describe("one addition holds the other and guards it", () => {
	const g = (...body: string[]) => lines("run();", "function g(x: X) {", ...body.map(one => `\t${one}`), "}");
	const plain = g("return one(x, 2, 3);");
	refuses("src/a.ts", [
		["with a way out", "run();\n", plain, g("if (x.bad) return null;", "return one(x, 2, 3);"), "different content"],
		["with a condition around it", "run();\n", g("save(x, 2, 3);"), g("if (x.ok) save(x, 2, 3);"), "different content"],
		["with an operator over it", "run();\n", g("save(x, two, three);"), g("x.ok && save(x, two, three);"), "different content"],
	]);
	merges("src/a.ts", [
		["with a plain statement", "run();\n", plain, g("note(x.name);", "return one(x, 2, 3);"), g("note(x.name);", "return one(x, 2, 3);")],
	]);
});

describe("two expectations of one thing", () => {
	const spec = (...body: string[]) => lines('test("t", () => {', "\tgo();", ...body.map(one => `\t${one}`), "});");
	refuses("src/a.test.ts", [
		["with two values", spec(), spec("expect(next()).toBe(1);"), spec("expect(next()).toBe(2);"), "something else"],
		["with two matchers", spec(), spec("expect(rows).toEqual([]);"), spec("expect(rows).toBeNull();"), "something else"],
	]);
	merges("src/a.test.ts", [
		["of two things", spec(), spec("expect(f(1)).toBe(1);"), spec("expect(f(2)).toBe(2);"), spec("expect(f(1)).toBe(1);", "expect(f(2)).toBe(2);")],
	]);
});

describe("a statement left outside its block", () => {
	const file = (inside: string[], after: string[] = []) => lines("function f() {", "\tconst tab = open();", ...inside.map(one => `\t${one}`), "}", "f();", ...after);
	refuses("src/a.ts", [
		["using a name of that block", file([]), file([], ["await tab.done();"]), file(["tab.show();"]), "not in scope"],
	]);
	refuses("src/a.tsx", [
		["that is an element alone", file([]), file([], ["<Gear />;"]), file(["tab.show();"]), "standing alone"],
	]);
	merges("src/a.tsx", [
		["using only names in reach, or of no file", file([]), file(["tab.show(<Gear />);"]), file([], ["document.close();", "f();"]), file(["tab.show(<Gear />);"], ["document.close();", "f();"])],
	]);
});

describe("a head turned round and its body", () => {
	const refused = "changed a condition";
	const block = (head: string, ...body: string[]) => lines("function f() {", `\t${head} {`, ...body.map(one => `\t\t${one}`), "\t}", "}");
	const base = block("if (a)", "go();");
	refuses("src/a.ts", [
		["a `!` and the body", "if (a) go();\n", "if (!a) go();\n", "if (a) stop();\n", refused],
		["a `!` and a statement added to the block", base, block("if (!a)", "go();"), block("if (a)", "go();", "stop();"), refused],
		["a `!` and an else", base, block("if (!a)", "go();"), lines("function f() {", "\tif (a) {", "\t\tgo();", "\t} else {", "\t\tstop();", "\t}", "}"), refused],
		["a comparison and a loop's body", "while (n < 5) step(n);\n", "while (n > 5) step(n);\n", "while (n < 5) leap(n);\n", refused],
		["an equality and a statement removed", block("while (a === b)", "go();", "stop();"), block("while (a !== b)", "go();", "stop();"), block("while (a === b)", "go();"), refused],
		["a sign and the body of a for", block("for (; a && b;)", "go();"), block("for (; a || b;)", "go();"), block("for (; a && b;)", "stop();"), refused],
		["a truth and the body of a do", "do go(); while (true);\n", "do go(); while (false);\n", "do stop(); while (true);\n", refused],
	]);
	merges("src/a.ts", [
		["a wider bound and the body", block("while (n < 5)", "step(n);"), block("while (n < 9)", "step(n);"), block("while (n < 5)", "leap(n);"), block("while (n < 9)", "leap(n);")],
		["a turned head and a statement after the block", base, block("if (!a)", "go();"), lines("function f() {", "\tif (a) {", "\t\tgo();", "\t}", "\tstop();", "}"), lines("function f() {", "\tif (!a) {", "\t\tgo();", "\t}", "\tstop();", "}")],
		["a head both turned alike", base, block("if (!a)", "go();"), block("if (!a)", "stop();"), block("if (!a)", "stop();")],
	]);
});

/** A function of the given head and body. */
const fn = (head: string, ...body: string[]) => lines(`${head} {`, ...body.map(one => `\t${one}`), "}");

describe("a list moved into a new declaration", () => {
	const load = ["const ticket = next(path);", "const stale = () => ticket < last;", "show(path, stale);"];
	const call = "const load = (path: string) => track(() => loadNow(path));";
	const wrap = (...all: string[]) => fn("export function store()", ...all.flatMap(one => one.trimEnd().split("\n")), "return load;");
	const base = wrap(fn("const load = async (path: string) =>", ...load));
	const moved = (head: string, ...body: string[]) => wrap(fn(head, ...body), call);
	const now = "const loadNow = async (path: string) =>";
	const changed = wrap(fn("const load = async (path: string) =>", load[0]!, "seen(path);", load[1]!, load[2]!));
	const both = moved(now, load[0]!, "seen(path);", load[1]!, load[2]!);
	merges("src/a.ts", [
		["the other side's new statement goes with the body", base, moved(now, ...load), changed, both],
		["whichever side moved it", base, changed, moved(now, ...load), both],
	]);
	refuses("src/a.ts", [
		["a statement both changed", base, moved(now, load[0]!, load[1]!, "show(path, stale, true);"), wrap(fn("const load = async (path: string) =>", load[0]!, load[1]!, "show(path, stale, false);")), "removed"],
		["a statement the other changed that did not move", base, moved(now, load[0]!, load[1]!), wrap(fn("const load = async (path: string) =>", load[0]!, load[1]!, "show(path, stale, false);")), "removed"],
		["a parameter under another name", base, moved("const loadNow = async (file: string) =>", ...load), changed, "removed"],
		["a new declaration the old one does not call", base, wrap(fn(now, ...load), "const load = (path: string) => track(() => other(path));"), wrap(fn("const load = async (path: string) =>", "const ticket = next(path, 1);", load[1]!, load[2]!)), "removed"],
	]);
});

describe("a renamed test that grew", () => {
	const suite = (...tests: string[]) => `describe("rows", () => {\n${tests.join("")}});\n`;
	const one = (title: string, ...body: string[]) => `\ttest("${title}", () => {\n${body.map(line => `\t\t${line}\n`).join("")}\t});\n`;
	const old = ["const row = draw(behind);", "expect(row.busy).toBe(true);", "expect(menu(behind)[0]).toBe(off);"];
	const grown = ["const button = pull(row(behind));", "expect(button).toContain(busy);", "expect(button).toContain(mark);", "expect(button).toEndWith(count);", old[0]!, old[2]!];
	const fixed = ["const row = draw(behind, at);", old[1]!, "expect(menu(behind)[1]).toBe(off);"];
	const base = suite(one("off while one runs", ...old));
	const theirs = suite(one("busy with a mark while one runs", ...grown));
	merges("src/a.test.ts", [
		["the change goes into the renamed test", base, suite(one("off while one runs", ...fixed)), theirs, suite(one("busy with a mark while one runs", ...grown.slice(0, 4), fixed[0]!, fixed[2]!))],
	]);
	refuses("src/a.test.ts", [
		["the changed statement is not in the new test", base, suite(one("off while one runs", ...fixed)), suite(one("busy with a mark while one runs", ...grown.slice(0, 5))), "removed or renamed"],
		["it stands there twice", base, suite(one("off while one runs", old[0]!, old[1]!, fixed[2]!)), suite(one("busy with a mark while one runs", old[2]!, ...grown.slice(0, 4), old[2]!, "settle();")), "removed or renamed"],
		["the new test keeps too little", base, suite(one("off while one runs", old[0]!, old[1]!, fixed[2]!)), suite(one("another thing", old[2]!, "const a = make(one, two, three);", "expect(a.first).toEqual([four, five, six]);", "expect(a.second).toEqual({ seven, eight });", "done();")), "removed or renamed"],
	]);
});

describe("a renamed describe", () => {
	const one = (title: string, body: string) => `\ttest("${title}", () => {\n\t\t${body}\n\t});\n`;
	const suite = (title: string, ...tests: string[]) => `describe("${title}", () => {\n${tests.join("")}});\n`;
	const kept = one("off without the folder", "expect(row(none)).toBe(off);");
	const base = suite("the session rows", one("open and setup", "expect(rows(a)).toEqual([open, setup]);"), kept);
	const renamed = suite("the start sheet", one("terminal and setup apart", "expect(sheet(b)).toMatchObject({ terminal, apart });"), kept);
	const added = one("a base named by its branch", "expect(label(main)).toBe(short);");
	merges("src/a.test.ts", [
		["a test added to it goes under the new title", base, renamed, suite("the session rows", one("open and setup", "expect(rows(a)).toEqual([open, setup]);"), kept, added), suite("the start sheet", one("terminal and setup apart", "expect(sheet(b)).toMatchObject({ terminal, apart });"), kept, added)],
	]);
	refuses("src/a.test.ts", [
		["no test of the same title inside", base, suite("the start sheet", one("terminal and setup apart", "expect(sheet(b)).toMatchObject({ terminal, apart });")), suite("the session rows", one("open and setup", "expect(rows(a)).toEqual([open, setup]);"), kept, added), "removed or renamed"],
		["a test one rewrote away and the other changed", base, renamed, suite("the session rows", one("open and setup", "expect(rows(a)).toEqual([open, setup, more]);"), kept), "removed or renamed"],
	]);
});

describe("guards with one answer", () => {
	const check = (...body: string[]) => fn("function is(value: unknown)", ...body, "return true;");
	const [a, b, c] = ["if (!known(value)) return false;", "if (!isText(name)) return false;", "if (!isShort(size)) return false;"];
	const one = "if (!known(value) || !isText(name)) return false;";
	const added = "if (!safe(path)) return false;";
	merges("src/a.ts", [
		["added behind a run the other replaced", check(a, b, c), check(one, c), check(a, b, c, added), check(one, c, added)],
		["added behind, whichever side replaced", check(a, b), check(a, b, added), check(one), check(one, added)],
		["one added by each side", check(a), check(a, b), check(a, c), check(a, b, c)],
		["sharing only the function they call", check(a), check(a, "if (!isText(name)) return false;"), check(a, "if (!isText(path)) return false;"), check(a, "if (!isText(name)) return false;", "if (!isText(path)) return false;")],
	]);
	refuses("src/a.ts", [
		["another answer", check(a), check(a, "if (!text(value)) return 1;"), check(a, "if (!short(value)) return 2;"), "order may matter"],
		["a condition that assigns", check(a), check(a, "if ((seen = value)) return false;"), check(a, c), "order may matter"],
		["a condition that steps a counter", check(a), check(a, "if (count++ > 2) return false;"), check(a, c), "order may matter"],
		["a method on what the other names", check(a), check(a, "if (seen.has(value)) return false;"), check(a, "if (!seen) return false;"), "order may matter"],
		["a test for null and what it protects", check(a), check(a, "if (b === null) return false;"), check(a, "if (b.size > 3) return false;"), "order may matter"],
		["a type test and what it protects", check(a), check(a, "if (!isFields(v)) return false;"), check(a, "if (v.x > 1) return false;"), "order may matter"],
		["two members of one object", check(a), check(a, "if (!this.a) return false;"), check(a, "if (!this.b) return false;"), "order may matter"],
		["more than a return", check(a), check(a, "if (!text(value)) { log(); return false; }"), check(a, c), "order may matter"],
	]);
});

describe("an addition beside what the other side replaced", () => {
	const hook = "export const use = () => kept<Kept>();";
	const base = lines("interface Kept {", "\ta: A;", "}", "", hook);
	merges("src/a.ts", [
		["is no second replacement", base, lines("interface Saved {", "\ta: A;", "}", "", "export const use = () => kept<Saved>();"), lines("interface View {", "\tb: B;", "}", "", "interface Kept {", "\ta: A;", "}", "", hook), lines("interface View {", "\tb: B;", "}", "", "interface Saved {", "\ta: A;", "}", "", "export const use = () => kept<Saved>();")],
	]);
});

describe("what one side put in place of an entry, beside the other side's additions (issue 1550)", () => {
	const file = (...imports: string[]) => lines('import { z } from "z";', ...imports, 'import { t } from "./terminal";', "", "z(t);");
	const [old, changed, one, two] = ['import type { W } from "./handoff";', 'import { H, type W } from "./handoff";', 'import { P } from "./program";', 'import { S } from "./status";'];
	merges("src/a.ts", [
		["stands where the entry was, in front of what the other added behind it", file(old), file(old, one), file(changed), file(changed, one)],
		["the same with the sides swapped", file(old), file(changed), file(old, one), file(changed, one)],
		["stands behind what the other added in front of the entry", file(old), file(one, old), file(changed), file(one, changed)],
		["stands between what the other added in front and behind", file(old), file(one, old, two), file(changed), file(one, changed, two)],
		["and so does each of two it put there", file(old), file(one, old), file(changed, two), file(one, changed, two)],
	]);

	const pair = 'import { b } from "./b";';
	test("is ours first, as before, where the other side added amid two entries it took out", () => {
		const merged = text(run("src/a.ts", file(old, pair), file(old, one, pair), file(changed)));
		expect(merged).toBe(file(one, changed));
	});

	test("is refused, as before, where each side took an entry out there", () => {
		expect(reason(run("src/a.ts", file(old, pair), file(one, pair), file(old, two)))).toContain("replaced");
	});
});

describe("a moved list whose new declaration uses what the other side added beside it", () => {
	const suite = (...body: string[]) => fn('describe("x", () =>', ...body).replace(/\}\n$/, "});\n");
	const call = "const made = handlers({", list = ["\tlist: () => [],", "\tread: () => null,"];
	const base = suite(call, ...list, "});", "use(made);");
	const moved = suite("const asked: string[] = [];", "const sources = {", ...list, "};", "const made = handlers(sources);", "use(made);");
	const changed = suite("const seen: string[] = [];", call, ...list, "\tnote: () => seen,", "});", "use(made);");
	const both = suite("const seen: string[] = [];", "const asked: string[] = [];", "const sources = {", ...list, "\tnote: () => seen,", "};", "const made = handlers(sources);", "use(made);");
	merges("src/a.ts", [
		["stands behind it, whichever side moved", base, changed, moved, both],
	]);
	test("the same way round when ours moved it", () => {
		const out = text(run("src/a.ts", base, moved, changed))!;
		expect(out.indexOf("const seen")).toBeLessThan(out.indexOf("const sources"));
	});
});

describe("an addition moved off the comment it stood under", () => {
	const doc = "/** The shape of a status. */";
	const [a, o, t] = ["a", "o", "t"].map(name => lines(`export function ${name}() {`, "}"));
	const head = 'import x from "x";\n\n';
	merges("src/a.ts", [
		["takes the space its side had behind it", `${head}${doc}\n${a}`, `${head}${doc}\n${o}\n${a}`, `${head}${doc}\n${t}\n${a}`, `${head}${doc}\n${o}\n${t}\n${a}`],
	]);
});

describe("what other projects taught (issue 1550)", () => {
	const decorated = (name: string, ...members: string[]) => lines(`@Component({ selector: "${name}" })`, "export class A {", ...members, "}");
	const global = (imports: string[], members: string[], vars: string[] = []) => lines('import { A } from "./a";', ...imports, "", "declare global {", "\tinterface Window {", "\t\ta: A;", ...members, "\t}", ...vars, "}");
	const half = lines("/** Half of it. */", "function half(n) {", "\t// n / 2 is half", "\treturn n / 2;", "}");

	merges("src/a.ts", [
		["members to a class that is decorated and exported", decorated("a", "\tload() {}"), decorated("a", "\tload() {}", "", "\tsave() {}"), decorated("a", "\tload() {}", "", "\tclear() {}"), decorated("a", "\tload() {}", "", "\tsave() {}", "", "\tclear() {}")],
		["what both removed, beside a comment one of them wrote elsewhere", lines("const a = 1;", "", half, "const b = 2;"), lines("// a / b / c, see docs/x", "const a = 1;", "", "const b = 2;"), lines("const a = 1;", "", "const b = 2;", "const c = 4;"), lines("// a / b / c, see docs/x", "const a = 1;", "", "const b = 2;", "const c = 4;")],
	]);
	refuses("src/a.ts", [
		["two changes to one decorator", decorated("a", "\tload() {}"), decorated("b", "\tload() {}"), decorated("c", "\tload() {}"), "differently"],
		["a property one side removed and the other moved and changed", lines("export const g = {", "\ta: 1,", "\tb: 2,", "\tc: 3,", "\td: 4,", "};"), lines("export const g = {", "\ta: 1,", "\tb: 2,", "\td: 4,", "};"), lines("export const g = {", "\ta: 1,", "\tc: 30,", "\tb: 2,", "\td: 4,", "};"), "removed"],
	]);

	merges("src/global.d.ts", [
		["changes to different parts of one declare global, beside two imports", global([], []), global(['import { B } from "./b";'], [], ["", "\tvar b: B;"]), global(['import { C } from "./c";'], ["\t\tc?: C;"]), global(['import { B } from "./b";', 'import { C } from "./c";'], ["\t\tc?: C;"], ["", "\tvar b: B;"])],
	]);
	refuses("src/global.d.ts", [
		["one name added to the global scope as two things", global([], []), global([], ["\t\tb: A;"]), global([], ["\t\tb: string;"]), "different content"],
	]);

	merges("src/a.js", [
		["imports in a JavaScript file", lines('import { a } from "a";', "", "a();"), lines('import { a } from "a";', 'import { b } from "b";', "", "a();"), lines('import { a } from "a";', 'import { c } from "c";', "", "a();"), lines('import { a } from "a";', 'import { b } from "b";', 'import { c } from "c";', "", "a();")],
	]);
	refuses("src/a.js", [
		["two bare calls in a JavaScript file", lines("start();"), lines("start();", "one();"), lines("start();", "two();"), "order may matter"],
	]);

	test("a file both added is not taken from the side with a merge left open in it", () => {
		const closed = '<svg><path d="M1 1 2 2 3 3 4 4"/></svg>\n';
		const open = lines("<<<<<<< HEAD", closed.trim(), "=======", '<svg><g><path d="M1 1 2 2 3 3 4 4 5 5"/></g></svg>', ">>>>>>> other");
		expect(reason(run("a.svg", null, open, closed))).toContain("left open");
		expect(reason(run("a.svg", null, closed, open))).toContain("left open");
		// Without the marks, the larger one is still taken.
		expect(text(run("a.txt", null, "one two three four five six\n", "one two three four five six seven eight\n"))).toBe("one two three four five six seven eight\n");
	});
});
