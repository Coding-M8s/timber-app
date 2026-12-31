/** The second look at a merge: it must refuse hand-made bad merges and take good ones. */

import { describe, expect, test } from "bun:test";
import { checkMerge } from "../src/shared/structural-merge/check";

function check(base: string, ours: string, theirs: string, merged: string, path = "a.ts"): string | null {
	return checkMerge({ path, base, ours, theirs, merged });
}

const A = "const a = 1;\n";
const B = "const b = 2;\n";
const C = "const c = 3;\n";

describe("checkMerge", () => {
	test("accepts independent additions in either order", () => {
		expect(check(A, A + B, A + C, A + B + C)).toBeNull();
		expect(check(A, A + B, A + C, A + C + B)).toBeNull();
	});

	test("accepts additions to one import and the same change made twice", () => {
		const imports = (names: string) => `import { ${names} } from "x";\n`;
		expect(check(imports("a"), imports("a, b"), imports("a, c"), imports("a, b, c"))).toBeNull();
		expect(check(A, A + B, A + B, A + B)).toBeNull();
	});

	test("refuses a lost addition", () => {
		expect(check(A, A + B, A + C, A + B)).toContain("lose");
	});

	test("refuses a doubled entry", () => {
		expect(check(A, A + B, A, A + B + B)).toContain("double");
	});

	test("refuses a lost deletion", () => {
		expect(check(A + B, A, A + B + C, A + B + C)).not.toBeNull();
	});

	test("refuses a swapped order", () => {
		expect(check(A + B, A + B + C, A + B, B + A + C)).toContain("before");
	});

	test("accepts an order one side changed", () => {
		expect(check(A + B, B + A, A + B + C, B + A + C)).toBeNull();
	});

	test("refuses an addition put in the wrong list", () => {
		const objects = (one: string, two: string) => `const x = { ${one} };\nconst y = { ${two} };\n`;
		expect(check(objects("a", "b"), objects("a, c", "b"), objects("a", "b, d"), objects("a, d", "b, c"))).not.toBeNull();
		expect(check(objects("a", "b"), objects("a, c", "b"), objects("a", "b, d"), objects("a, c", "b, d"))).toBeNull();
	});

	test("refuses a removed import the other side now uses", () => {
		const base = "import { a, b } from \"x\";\nuse(a, b);\n";
		const ours = "import { b } from \"x\";\nuse(b);\n";
		const theirs = `${base}more(a);\n`;
		expect(check(base, ours, theirs, `${ours}more(a);\n`)).toContain("\"a\"");
	});

	test("refuses output that does not parse", () => {
		expect(check(A, A + B, A + C, `${A}${B}const = 3;\n`)).toContain("parse");
	});

	test("refuses a changed literal", () => {
		expect(check(A, A + B, A + C, `${A}const b = 20;\n${C}`)).not.toBeNull();
		expect(check("x = \"a b\";\n", "x = \"a b\";\ny();\n", "x = \"a b\";\n", "x = \"a  b\";\ny();\n")).not.toBeNull();
	});

	test("refuses one name added twice", () => {
		const list = (names: string) => `import { ${names} } from "x";\n`;
		expect(check(list("a"), list("a, b"), list("b, a"), list("b, a, b"))).not.toBeNull();
	});

	test("accepts a comment both sides changed on different lines", () => {
		const comment = (first: string, last: string) => `/*\n * ${first}\n * middle\n * ${last}\n */\n${A}`;
		expect(check(comment("one", "three"), comment("uno", "three"), comment("one", "tres"), comment("uno", "tres"))).toBeNull();
	});

	test("accounts for a sign by what each side took out and put in", () => {
		const half = "function half(n) {\n\t// n / 2 is half\n\treturn n / 2;\n}\n";
		const [base, ours, theirs] = [A + half + B, `// a / b, see docs/x\n${A}${B}`, A + B + C];
		// Both removed the function, and ours wrote slashes elsewhere: fewer of them than either side has alone.
		expect(check(base, ours, theirs, `// a / b, see docs/x\n${A}${B}${C}`)).toBeNull();
		expect(check(base, ours, theirs, `// a / b, see docs/x\n${A}${half}${B}${C}`)).toContain("double");
		expect(check(base, ours, theirs, A + B + C)).toContain("lose");
	});

	test("counts the words of Markdown", () => {
		const base = "# T\n\nOne.\n";
		expect(check(base, `${base}\nTwo.\n`, base, `${base}\nTwo.\n`, "a.md")).toBeNull();
		expect(check(base, `${base}\nTwo.\n`, base, base, "a.md")).toContain("lose");
	});

	test("refuses a lost declaration of a stylesheet", () => {
		const rule = (lines: string) => `.a {\n${lines}}\n`;
		expect(check(rule("\ttop: 0;\n"), rule("\ttop: 0;\n\tleft: 0;\n"), rule("\ttop: 0;\n\tright: 0;\n"), rule("\ttop: 0;\n\tleft: 0;\n"), "a.css")).toContain("lose");
	});
});

describe("checkMerge and a name bound twice", () => {
	const base = "run();\n";
	const both = (ours: string, theirs: string) => check(base, ours + base, theirs + base, ours + theirs + base);
	const from = (path: string) => `import { foo } from "${path}";\n`;

	test.each([
		["two imports", from("a"), from("b")],
		["an import and a const", from("a"), "const foo = 1;\n"],
		["an import and a pattern", from("a"), "const { foo } = x();\n"],
		["an import and a type", from("a"), "type foo = 1;\n"],
		["a function and a class", "function foo() {}\n", "class foo {}\n"],
	])("refuses %s", (_name, ours, theirs) => {
		expect(both(ours, theirs)).toContain("bind \"foo\" twice");
	});

	test("takes a value and a type of one name, and the same name in two scopes", () => {
		expect(both("const foo = 1;\n", "type foo = 1;\n")).toBeNull();
		expect(both("function a() { const foo = 1; }\n", "function b() { const foo = 2; }\n")).toBeNull();
	});

	test("takes overloads that one side had", () => {
		const overloads = "function f(a: 1): void;\nfunction f(a: any) {}\n";
		expect(check(base, overloads + base, `${base}go();\n`, `${overloads}${base}go();\n`)).toBeNull();
	});
});

describe("checkMerge and one entry both sides replaced", () => {
	test("refuses both new items of an array", () => {
		const list = (items: string) => `const x = [${items}];\n`;
		expect(check(list("1, 2, 3"), list("1, 5, 3"), list("1, 6, 3"), list("1, 5, 6, 3"))).toContain("replaced");
	});

	test.each([
		["bullets", "a.md", (item: string) => `- one\n- ${item}\n- three\n`, (a: string, b: string) => `- one\n- ${a}\n- ${b}\n- three\n`],
		["paragraphs", "a.md", (item: string) => `one\n\n${item}\n\nthree\n`, (a: string, b: string) => `one\n\n${a}\n\n${b}\n\nthree\n`],
		["statements", "a.ts", (item: string) => `one();\n${item}();\nthree();\n`, (a: string, b: string) => `one();\n${a}();\n${b}();\nthree();\n`],
	])("refuses both new %s", (_name, path, text, merged) => {
		expect(check(text("two"), text("five"), text("six"), merged("five", "six"), path)).toContain("replaced");
	});

	test("refuses an unnamed entry one side removed and the other replaced", () => {
		const list = (items: string) => `const x = [${items}];\n`;
		expect(check(list("1, 2, 3"), list("1, 3"), list("1, 6, 3"), list("1, 6, 3"))).toContain("replaced");
	});

	test("takes changes to two different entries", () => {
		const list = (items: string) => `const x = [${items}];\n`;
		expect(check(list("1, 2, 3"), list("5, 2, 3"), list("1, 2, 6"), list("5, 2, 6"))).toBeNull();
	});
});

describe("checkMerge and the order of what both sides added", () => {
	const lines = (...names: string[]) => names.map(name => `const ${name} = "${name}";\n`).join("");

	test("lets it stand where either side put it", () => {
		expect(check(lines("a"), lines("a", "n", "o"), lines("n", "a"), lines("n", "a", "o"))).toBeNull();
		expect(check(lines("a"), lines("a", "n", "o"), lines("n", "a"), lines("a", "o", "n"))).toBeNull();
	});

	test("refuses a turn back of what both sides turned", () => {
		expect(check(lines("a", "b"), lines("b", "a", "c"), lines("b", "a"), lines("a", "b", "c"))).toContain("before");
	});

	test("keeps the order of a list whose order matters", () => {
		const page = (...items: string[]) => `const e = <p>\n${items.map(item => `\t<${item} />\n`).join("")}</p>;\n`;
		expect(check(page("a"), page("a", "n"), page("n", "a"), page("n", "a"), "a.tsx")).toBeNull();
		expect(check(page("a"), page("a", "n", "o"), page("n", "a"), page("a", "o", "n"), "a.tsx")).toContain("before");
	});
});

describe("checkMerge and a name one side removed", () => {
	test("does not mind a use of a property the file never defined", () => {
		const base = "a(x.size);\nb();\n";
		expect(check(base, "a(x);\nb();\n", `${base}c(y.size);\n`, "a(x);\nb();\nc(y.size);\n")).toBeNull();
	});
});

describe("checkMerge, texts both sides changed", () => {
	const said = (one: string, two: string) => `// ${one}\n// ${two}\nconst a = 1;\n`;
	const base = said("The rows are read once.", "The caller sorts them.");
	const ours = said("The open rows are read once.", "The caller sorts them.");
	const theirs = said("The rows are read once.", "The caller keeps their order.");

	test("accepts both changes", () => {
		expect(check(base, ours, theirs, said("The open rows are read once.", "The caller keeps their order."))).toBeNull();
	});

	test("refuses one side's words lost", () => {
		expect(check(base, ours, theirs, ours)).not.toBeNull();
	});

	test("refuses a word moved to another sentence", () => {
		expect(check(base, ours, theirs, said("The rows are read once.", "The open caller keeps their order."))).not.toBeNull();
	});

	test("refuses a list's new entry put into another list", () => {
		const lists = (a: string, b: string) => `open([${a}], [${b}]);\n`;
		expect(check(lists("one", "two"), lists("one, three", "two"), lists("one", "two, four"), lists("one", "two, three, four"))).not.toBeNull();
	});

	test("refuses what was added to a renamed test put into another test", () => {
		const spec = (title: string, ...body: string[]) => `test("${title}", () => {\n${body.map(line => `\t${line}\n`).join("")}});\n`;
		const rows = ["const rows = load(source);", "expect(rows.length).toBe(2);", "expect(rows[0]).toBeDefined();"];
		const other = spec("closes", "close(source);");
		const added = "expect(source.closed).toBe(true);";
		const at = spec("loads rows", ...rows) + other;
		const renamed = spec("loads every row", ...rows) + other;
		const grown = spec("loads rows", ...rows, added) + other;
		expect(check(at, renamed, grown, spec("loads every row", ...rows, added) + other, "a.test.ts")).toBeNull();
		expect(check(at, renamed, grown, spec("loads every row", ...rows) + spec("closes", "close(source);", added), "a.test.ts")).not.toBeNull();
	});
});

describe("checkMerge, what both sides added", () => {
	test.each(['throw new Error("no");', 'if (x < 0) throw new Error("no");', "process.exit(0);"])("refuses %s beside what the other side added, whichever stands first", exit => {
		const body = (...added: string[]) => `function f(x) {\n${["main();", ...added].map(one => `\t${one}\n`).join("")}}\n`;
		expect(check(body(), body(exit), body("save(x);"), body(exit, "save(x);"))).toContain("way out");
		expect(check(body(), body("save(x);"), body(exit), body("save(x);", exit))).toContain("way out");
	});

	test("refuses one property added in two ways of writing it", () => {
		const object = (...more: string[]) => `const o = { ${["a: 1", ...more].join(", ")} };\n`;
		expect(check(object(), object("b: 2"), object('"b": 3'), object("b: 2", '"b": 3'))).toContain('"b" twice');
		expect(check(object(), object("b: 2"), object("get b() { return 3; }"), object("b: 2", "get b() { return 3; }"))).toContain("getter");
	});

	test("refuses a way out put before what the other side added", () => {
		const base = "f();\n";
		const [ours, theirs] = [`${base}if (done) return;\n`, `${base}send();\n`];
		expect(check(base, ours, theirs, `${base}if (done) return;\nsend();\n`)).toContain("way out");
	});
});

describe("checkMerge, one addition holding the other", () => {
	const base = "run();\n";
	const small = `${base}export const SECTIONS = ["layout", "theme", "agents"];\n`;
	const large = `${base}export const SECTIONS = ["layout", "theme", "agents", "editor", "shell"];\n`;

	test("accepts the larger and refuses the smaller", () => {
		expect(check(base, small, large, large)).toBeNull();
		expect(check(base, small, large, small)).not.toBeNull();
	});
});

describe("checkMerge, an element one side wrapped", () => {
	const view = (...inner: string[]) => `const view = (\n\t<main>\n\t\t<Title />\n${inner.map(line => `${line}\n`).join("")}\t</main>\n);\n`;
	const keys = (more: string) => `<Keys disabled={off} send={send}${more} drawing={drawing} />`;
	const wrapped = (more: string) => view("\t\t<Foot selection={picked}>", `\t\t\t${keys(more)}`, "\t\t</Foot>");
	const [base, ours, theirs] = [view(`\t\t${keys("")}`), wrapped(""), view(`\t\t${keys(" files={files}")}`)];

	test("accepts the change followed into the wrapper", () => {
		expect(check(base, ours, theirs, wrapped(" files={files}"), "a.tsx")).toBeNull();
	});

	test("refuses the change lost on the way", () => {
		expect(check(base, ours, theirs, wrapped(""), "a.tsx")).not.toBeNull();
	});

	test("refuses the change given to the wrapper", () => {
		expect(check(base, ours, theirs, wrapped("").replace("selection={picked}", "selection={picked} files={files}"), "a.tsx")).not.toBeNull();
	});
});

describe("checkMerge, names out of reach", () => {
	const base = "function f(tab: Tab) {\n\ttab.show();\n}\n";
	const check4 = (added: string, path = "a.ts") => check(base, base + added, base, base + added, path);

	test("refuses a name that only a block has", () => {
		expect(check4("tab.close();\n")).toContain('"tab"');
	});

	test("takes hoisted, destructured, caught, typed, keyed, and global names", () => {
		const added = [
			"later(); function later() {}",
			"const { a: tab2, ...rest } = window; rest.x(tab2);",
			"try {} catch (tab) { log(tab); }",
			"const t: typeof tab = null as never;",
			"const o = { tab: 1, f(tab: number) { return tab; } }; o.tab;",
			"class C { tab = 1; g() { return this.tab; } }",
			"for (const tab of rows) use(tab);",
			"export { later as tab };",
		].join("\n");
		expect(check4(`${added}\n`)).toBeNull();
	});

	test("knows the globals of every runtime by name, whatever runs it", () => {
		const hidden = "function g(window: W, process: P) {\n\tuse(window, process);\n}\n";
		expect(check(hidden, `${hidden}window.close(); process.exit();\n`, hidden, `${hidden}window.close(); process.exit();\n`)).toBeNull();
	});

	test("leaves what base had already", () => {
		const odd = `${base}tab.close();\n`;
		expect(check(odd, `${odd}go();\n`, odd, `${odd}go();\n`)).toBeNull();
	});
});

describe("checkMerge, what moved or was renamed", () => {
	const file = (...all: string[]) => all.map(line => `${line}\n`).join("");
	const body = (...all: string[]) => all.map(line => `\t\t${line}`);
	const old = body("one(path);", "two(path);", "three(path);");
	const wrap = (...all: string[]) => file("export function store() {", ...all, "}");
	const base = wrap("\tconst load = (path: string) => {", ...old, "\t};");
	const moved = (...all: string[]) => wrap("\tconst loadNow = (path: string) => {", ...all, "\t};", "\tconst load = (path: string) => loadNow(path);");
	const changed = wrap("\tconst load = (path: string) => {", old[0]!, "\t\tseen(path);", old[1]!, old[2]!, "\t};");

	test("takes a moved list with the other side's change in it, and refuses one that lost an entry or the change", () => {
		expect(check(base, moved(...old), changed, moved(old[0]!, "\t\tseen(path);", old[1]!, old[2]!))).toBeNull();
		expect(check(base, moved(...old), changed, moved(old[0]!, "\t\tseen(path);", old[1]!))).not.toBeNull();
		expect(check(base, moved(...old), changed, moved(...old))).not.toBeNull();
	});

	test("refuses a change dropped from a renamed test", () => {
		const one = (title: string, ...all: string[]) => file(`test("${title}", () => {`, ...all.map(line => `\t${line}`), "});");
		const was = one("off", "const row = draw();", "expect(row.busy).toBe(true);", "expect(menu()[0]).toBe(off);");
		const grown = ["const button = pull();", "expect(button).toContain(busy);", "expect(button).toContain(mark);", "expect(button).toEndWith(count);", "const row = draw();"];
		const ours = one("off", "const row = draw();", "expect(row.busy).toBe(true);", "expect(menu()[1]).toBe(off);");
		const theirs = one("busy", ...grown, "expect(menu()[0]).toBe(off);");
		expect(check(was, ours, theirs, one("busy", ...grown, "expect(menu()[1]).toBe(off);"), "a.test.ts")).toBeNull();
		expect(check(was, ours, theirs, theirs, "a.test.ts")).not.toBeNull();
	});

	test("refuses a test lost under a renamed describe", () => {
		const one = (title: string) => `\ttest("${title}", () => {\n\t\texpect(${title}()).toBe(1);\n\t});\n`;
		const suite = (title: string, ...tests: string[]) => `describe("${title}", () => {\n${tests.join("")}});\n`;
		const [a, b, c, d] = [one("a"), one("b"), one("c"), one("d")];
		const sides = [suite("old", a, b), suite("new", c, b), suite("old", a, b, d)] as const;
		expect(check(...sides, suite("new", c, b, d), "a.test.ts")).toBeNull();
		expect(check(...sides, suite("new", c, b), "a.test.ts")).not.toBeNull();
	});

	test("takes guards with one answer in either order, and refuses other ways out beside an addition", () => {
		const fn = (...body: string[]) => file("function f(v: V, w: W) {", ...body.map(line => `\t${line}`), "}");
		const [a, b] = ["if (!x(v)) return false;", "if (!y(w)) return false;"];
		expect(check(fn(), fn(a), fn(b), fn(b, a))).toBeNull();
		const [nothing, large] = ["if (v === null) return false;", "if (v.size > 3) return false;"];
		expect(check(fn(), fn(nothing), fn(large), fn(large, nothing))).toContain("way out");
		const other = "if (!y(w)) return true;";
		expect(check(fn(), fn(a), fn(other), fn(a, other))).toContain("way out");
	});
});
