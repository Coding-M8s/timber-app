// What `bun run test:change` sees of a change inside one TypeScript file (issue 1509).
import { describe, expect, test } from "bun:test";
import { align, compareModules, loadsSomething, reordered, sources, spread } from "../scripts/test-change/code";
import { parseModule, pragmas } from "../scripts/test-change/units";

const parsed = (source: string) => parseModule("src/a.tsx", source)!;
const compare = (before: string, after: string) => {
	const reach = compareModules(parsed(before), parsed(after));
	return { functions: [...reach.functions].sort(), load: reach.load, exports: [...reach.exports].sort() };
};
const nothing = { functions: [], load: null, exports: [] };

describe("a change that running the file cannot tell", () => {
	test.each([
		["comments", "export function f() { return 1; }", "// why\nexport function f() {\n\t/* one */ return (1);\n}"],
		["types", "export function f(a) { return a; }", "type N = number;\nexport function f(a: N): N { return a as N; }\ninterface B { c: N }"],
		["type imports and exports", "export const n = 1;", "import type { A } from './b';\nimport { type C } from './c';\nexport type { D } from './d';\nexport const n = 1;"],
		["type arguments and declarations", "const m = new Map(); export function f() { return m; }", "declare const x: number;\nconst m = new Map<string, number>(); export function f(): Map<string, number> { return m!; }"],
		["a reflowed JSX text", "export const A = () => <p>one two</p>;", "export const A = () => <p>\n\tone two\n</p>;"],
		["a function that is only new", "export function f() {}", "export function f() {}\nfunction g() {}"],
		["an import of what is not used yet", "export function f() {}", "import { g } from './g';\nexport function f() {}"],
		["a new constant", "export function f() {}", "const limit = 4;\nconst seen = new Set([1].map(n => n));\nexport function f() {}"],
	])("%s", (_name, before, after) => {
		expect(compare(before, after)).toEqual(nothing);
	});
});

describe("a change inside a function", () => {
	test("reaches that function alone, parameters included", () => {
		const before = "export function f(a = 1) { return a; }\nexport function g() { return 2; }";
		expect(compare(before, before.replace("a = 1", "a = 2"))).toEqual({ ...nothing, functions: ["f#0"] });
		expect(compare(before, before.replace("return 2", "return 3"))).toEqual({ ...nothing, functions: ["g#0"] });
	});

	test("in a nested one leaves what is around it alone", () => {
		const before = "export function f() { return [1].map(n => n + 1); }";
		expect(compare(before, before.replace("n + 1", "n + 2"))).toEqual({ ...nothing, functions: ["f/#0"] });
	});

	test("that is made async, or removed, reaches it", () => {
		expect(compare("function f() {} export function g() { f(); }", "async function f() {} export function g() { f(); }").functions).toEqual(["f#0"]);
		expect(compare("export function f() {}\nexport function g() {}", "export function g() {}")).toEqual({ ...nothing, functions: ["f#0"], exports: ["f"] });
	});

	test("an added one among unnamed ones moves no other", () => {
		const before = "export function f(on) { on(() => 1); on(() => 2); }";
		const after = "export function f(on) { on(() => 0); on(() => 1); on(() => 2); }";
		// Only what is around them changed: it passes one more.
		expect(compare(before, after)).toEqual({ ...nothing, functions: ["f#0"] });
		const matched = align(parsed(before).functions, parsed(after).functions);
		expect(matched.get("f/#0")).toEqual({ key: "f/#1", same: true });
		expect(matched.get("f/#1")).toEqual({ key: "f/#2", same: true });
	});

	test("two that changed places are not both taken for the same", () => {
		const before = "export function f(on) { return on ? () => 1 : () => 2; }";
		expect(compare(before, "export function f(on) { return on ? () => 2 : () => 1; }").functions).toEqual(["f/#0", "f/#1"]);
		// One moved up and another came after it: the second place now runs something else.
		expect(compare("export const l = [() => 1, () => 2];", "export const l = [() => 2, () => 3];").functions).toEqual(["#0", "#1"]);
	});
});

describe("a change of a top-level value", () => {
	const before = "const limit = 4;\nconst twice = limit * 2;\nexport const most = twice;\nexport function f() { return twice; }\nexport function g() { return 1; }";

	test("reaches what reads it, through other values, and its exports", () => {
		expect(compare(before, before.replace("limit = 4", "limit = 5"))).toEqual({ functions: ["f#0"], load: null, exports: ["most"] });
	});

	test("reaches everything that loads the file when code that does something reads it", () => {
		const effect = "const name = 'a';\nwindow.addEventListener(name, () => {});";
		expect(compare(effect, effect.replace("'a'", "'b'")).load).toBe("top-level code uses name, which changed");
	});

	test("reaches everything when it starts something, before or after", () => {
		const changed = "top-level code that does something changed";
		expect(compare("const stop = subscribe(a);", "const stop = subscribe(b);").load).toBe(changed);
		expect(compare("const x = 1;", "const x = 1;\nconst stop = subscribe(x);").load).toBe(changed);
		expect(compare("start();\nstop();", "stop();\nstart();").load).toBe(changed);
		expect(compare("const x = 1;", "const x = 1;\nimport './polyfill';").load).toBe(changed);
	});

	test.each(["await load()", "new Server()", "tag`x`", "(seen += 1)", "class { static at = go(); }"])("%s counts as doing something", value => {
		expect(loadsSomething(parsed(`const x = ${value};`))).toBe(true);
	});

	test.each(["new Set([1])", "new RegExp('a')", "Object.freeze({ a: [] })", "createContext(null)", "[1].map(n => n)", "{ a: () => go() }", "class { at = go(); }"])("%s only makes a value", value => {
		expect(loadsSomething(parsed(`const x = ${value};`))).toBe(false);
	});

	test("an import that now comes from elsewhere reaches what uses it", () => {
		const one = "import { g } from './one';\nexport function f() { return g(); }";
		expect(compare(one, one.replace("./one", "./two")).functions).toEqual(["f#0"]);
	});

	test("a new name takes the place of the one a function already read", () => {
		expect(compare("export function f() { return fetch(); }", "const fetch = null;\nexport function f() { return fetch(); }").functions).toEqual(["f#0"]);
	});

	test("an export that is another thing now is asked about", () => {
		expect(compare("const a = 1, b = 1; export { a as c };", "const a = 1, b = 1; export { b as c };").exports).toEqual(["c"]);
		expect(compare("export { a } from './a';", "export { a } from './b';").exports).toEqual(["a"]);
		expect(compare("export default 1;", "export default 2;").exports).toEqual(["default"]);
		expect(compare("export * from './a';", "export * from './b';").load).toBe("an export * changed");
		expect(compare("export * from './a';", "export * from './a';\nexport const b = 1;").load).toBe("an export was added beside an export *");
	});

	test("an enum and a namespace are code", () => {
		expect(compare("export enum A { b = 1 }", "export enum A { b = 2 }").exports).toEqual(["A"]);
		expect(compare("export namespace N { export const n = 1; }", "export namespace N { export const n = 2; }").exports).toEqual(["N"]);
	});

	test("spreading a name finds the functions that read it", () => {
		expect([...spread(parsed("const a = 1; export function f() { return a; }"), ["a"]).functions]).toEqual(["f#0"]);
	});
});

describe("what a file loads", () => {
	const module = parsed("import a, * as b from './a';\nimport './c';\nimport './d.css';\nimport './e.css';\nexport * as f from './f';\nconst g = () => import('./g');");

	test("is its imports, style sheets and re-exports, in the order they are asked for", () => {
		expect(sources(module)).toEqual(["./a", "./c", "./d.css", "./e.css", "./f"]);
		expect([...module.functions[0]!.loads]).toEqual(["./g"]);
	});

	test("what changed places among those that stayed is told", () => {
		expect(reordered(["a", "b", "c"], ["c", "a", "b"])).toEqual(["c"]);
		expect(reordered(["a", "b"], ["a", "x", "b"])).toEqual([]);
		expect(reordered(["a", "b", "c"], ["a", "c"])).toEqual([]);
	});
});

test("a comment a tool reads counts", () => {
	expect(pragmas("a.tsx", "/** @jsxImportSource x */\n// plain")).toBe("* @jsxImportSource x");
	expect(pragmas("a.ts", "// plain")).toBe("");
});

test("a file that does not parse is told", () => {
	expect(parseModule("src/a.ts", "const = ;")).toBeNull();
});

test("the words of strings, and the parts class names are put together from, are kept", () => {
	const [unit] = parsed("export function f(on, kind) { return [`is-${kind} row`, `${kind}-end`, 'a b', 'x-' + kind, { active: on }, <i className=\"tag\">two</i>]; }").functions;
	expect([...unit!.words]).toEqual(expect.arrayContaining(["^is-", "row", "$-end", "a", "b", "^x-", "active", "tag", "two"]));
});
