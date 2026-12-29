// What `bun run test:change` sees of a change to a style sheet (issue 1509).
import { describe, expect, test } from "bun:test";
import { compareSheets, neededClasses, variableReads } from "../scripts/test-change/styles";

const none = { changed: [], added: [], variables: [], whole: null };

describe("comparing two sheets", () => {
	test("comments and space change nothing", () => {
		expect(compareSheets(".a { color: red; }\n.b{}", "/* why */\n.a {\n\tcolor:red;\n}\n.b { }")).toEqual(none);
	});

	test("tells a changed, a removed, and an added rule", () => {
		expect(compareSheets(".a { color: red; } .b { top: 0; }", ".a { color: blue; } .c { top: 0; }")).toEqual({ ...none, changed: [".a", ".b"], added: [".c"] });
	});

	test("a changed selector or condition is a rule removed and one added", () => {
		expect(compareSheets("@media (x) { .a { top: 0; } }", "@media (y) { .a { top: 0; } }")).toEqual({ ...none, changed: ["@media (x) | .a"], added: ["@media (y) | .a"] });
	});

	test("keeps a nested rule apart from the one around it", () => {
		expect(compareSheets(".a { top: 0; .b { top: 1px; } }", ".a { top: 0; .b { top: 2px; } }")).toEqual({ ...none, changed: [".a | .b"] });
	});

	test("a rule that moved past another is changed", () => {
		const change = compareSheets(".a { top: 0; } .b { top: 1px; } .c { top: 2px; }", ".c { top: 2px; } .a { top: 0; } .b { top: 1px; }");
		expect(change.changed).toEqual([".c"]);
	});

	test("a rule of a selector written twice that moved past another is changed", () => {
		expect(compareSheets(".a { top: 0; } .b { top: 1px; } .a { left: 0; }", ".a { top: 0; } .a { left: 0; } .b { top: 1px; }").changed.length).toBeGreaterThan(0);
	});

	test.each([["moved to another layer", "@layer y { .a { top: 0; } }"], ["taken out of its layer", ".a { top: 0; }"]])("a rule %s is changed", (_name, after) => {
		expect(compareSheets("@layer x { .a { top: 0; } }", after).changed).toEqual([".a"]);
	});

	test("tells which custom properties alone changed", () => {
		expect(compareSheets(":root { --a: 1; --b: 2; color: red; }", ":root { --a: 3; --b: 2; color: red; }").variables).toEqual([{ key: ":root", names: ["--a"] }]);
		expect(compareSheets(":root { --a: 1; color: red; }", ":root { --a: 3; color: blue; }").changed).toEqual([":root"]);
	});

	test.each([
		["an animation", "@keyframes spin { from { top: 0; } } .a { top: 0; }", "@keyframes spin { from { top: 1px; } } .a { top: 0; }"],
		["a font", ".a {}", "@font-face { font-family: x; } .a {}"],
		["an import", ".a {}", "@import './b.css'; .a {}"],
	])("%s reaches every page with the sheet", (_name, before, after) => {
		expect(compareSheets(before, after).whole).toBe("an at-rule changed");
	});

	test("a new sheet's rules are added, and its own animations are theirs", () => {
		expect(compareSheets(null, "@keyframes a { to { top: 0; } } .b { animation: a 1s; }")).toEqual({ ...none, added: [".b"] });
		expect(compareSheets(null, "@font-face { font-family: x; }").whole).toBe("an at-rule changed");
		expect(compareSheets(".a { top: 0; }", null)).toEqual({ ...none, changed: [".a"] });
	});
});

describe("the classes a selector cannot match without", () => {
	test.each([
		[".a .b:hover", [["a", "b"]]],
		[".a, .b.c", [["a"], ["b", "c"]]],
		[".a:not(.b):has(> .c) [data-x='.d']", [["a"]]],
		["@media (x) | .a | .b &:focus", [["b", "a"]]],
		[".a, .b | .c", [["c"]]],
	])("%s", (key, classes) => {
		expect(neededClasses(key)).toEqual(classes);
	});

	test.each(["button", ".a, button", ":is(.a, .b)", ":root"])("%s needs none", key => {
		expect(neededClasses(key)).toBeNull();
	});
});

test("tells what each custom property reads", () => {
	expect(variableReads(":root { --a: var(--b, var( --c)); --d: 1; }")).toEqual([{ set: "--a", reads: ["--b", "--c"] }, { set: "--d", reads: [] }]);
});
