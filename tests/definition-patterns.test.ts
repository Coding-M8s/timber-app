import { describe, expect, test } from "bun:test";
import { definesName, definitionMatches, definitionPatterns, hasDefinitionPatterns } from "../src/mainview/definition-patterns";
import type { TextMatch } from "../src/shared/worktree-text-search";

/** Lines that must read as defining the name, and lines that must not: a use, a comment, a string, a longer name. */
function check(language: string, name: string, defines: string[], doesNot: string[]) {
	for (const line of defines) expect([line, definesName(language, name, line)]).toEqual([line, true]);
	for (const line of doesNot) expect([line, definesName(language, name, line)]).toEqual([line, false]);
}

describe("lines that define a name", () => {
	test("TypeScript and JavaScript", () => {
		for (const language of ["TypeScript", "JavaScript", "TSX", "JSX"]) {
			check(language, "foo", [
				"function foo() {",
				"export default async function foo(a: number): Promise<void> {",
				"function* foo() {",
				"export class foo extends Bar {",
				"export abstract class foo {",
				"const foo = 1;",
				"  let foo: number;",
				"export var foo",
				"export interface foo {",
				"type foo = string;",
				"export const enum foo {",
				"declare namespace foo {",
				"\tprivate async foo(a: string): Promise<void> {",
				"  foo(a, b) {",
			], [
				"foo();",
				"const bar = foo(1);",
				"// function foo() {}",
				" * class foo",
				"const text = \"function foo() {}\";",
				"function fooBar() {",
				"function foo$() {",
				"const foo2 = 1;",
				"functionfoo()",
				"export { foo } from \"./a\";",
				"import { foo } from \"./a\";",
				"describe(\"foo\", () => {",
				"foo(a, () => {",
			]);
		}
		check("TypeScript", "$el", ["const $el = document.body;"], ["const $element = 1;"]);
	});

	test("Python", () => {
		check("Python", "foo", [
			"def foo(a, b):",
			"    async def foo(self):",
			"class foo(Base):",
			"class foo:",
			"foo = 1",
			"foo: int = 1",
		], [
			"foo(1)",
			"    foo = 1",
			"foo == 1",
			"# def foo():",
			"x = \"def foo()\"",
			"def foobar():",
			"from a import foo",
		]);
	});

	test("Rust", () => {
		check("Rust", "foo", [
			"fn foo() {",
			"pub fn foo<T>(x: T) -> T {",
			"    pub(crate) async unsafe fn foo() {",
			"pub extern \"C\" fn foo() {",
			"pub struct foo {",
			"enum foo {",
			"pub trait foo {",
			"type foo = u8;",
			"mod foo;",
			"const foo: u8 = 1;",
			"static mut foo: u8 = 1;",
			"macro_rules! foo {",
		], [
			"foo();",
			"let x = foo(1);",
			"// fn foo() {}",
			"let s = \"fn foo()\";",
			"fn foo_bar() {",
			"use crate::foo;",
			"impl foo {",
		]);
	});

	test("Go", () => {
		check("Go", "Foo", [
			"func Foo() {",
			"func (s *Server) Foo(ctx context.Context) error {",
			"func Foo[T any](x T) T {",
			"type Foo struct {",
			"const Foo = 1",
			"var Foo int",
			"\tFoo struct {",
		], [
			"\tFoo()",
			"x := Foo(1)",
			"// func Foo() {}",
			"s := \"func Foo()\"",
			"func FooBar() {",
			"\tFoo int",
		]);
	});

	test("PHP", () => {
		check("PHP", "foo", [
			"function foo($a) {",
			"    public static function foo(): void {",
			"function &foo() {",
			"final class foo extends Bar {",
			"interface foo {",
			"trait foo {",
			"enum foo: string {",
			"    const foo = 1;",
			"    public const int foo = 1;",
		], [
			"foo();",
			"$x = foo(1);",
			"// function foo() {}",
			"$s = 'function foo()';",
			"function foobar() {",
		]);
		check("PHP", "$foo", ["    private ?int $foo;", "    public $foo = 1;", "$foo = 1;"], ["echo $foo;", "$foobar = 1;", "$foo == 1;"]);
	});

	test("a language without patterns has none", () => {
		expect(hasDefinitionPatterns("Markdown")).toBe(false);
		expect(hasDefinitionPatterns(null)).toBe(false);
		expect(hasDefinitionPatterns("Python")).toBe(true);
		expect(definitionPatterns("Markdown", "foo")).toBeNull();
		expect(definesName("Markdown", "foo", "function foo() {")).toBe(false);
	});

	test("a name holding pattern characters is read as text", () => {
		check("JavaScript", "a.b", [], ["function aXb() {"]);
	});
});

describe("the matches that look like a definition", () => {
	const match = (path: string, line: number, text: string, cutBefore = false): TextMatch => ({ path, line, column: 1, text, cutBefore, cutAfter: false });

	test("keeps definition lines, case counting, and leaves out a cut line and the place the lookup started from", () => {
		const matches = [
			match("src/a.ts", 3, "export function foo() {"),
			match("src/b.ts", 9, "foo();"),
			match("src/c.ts", 1, "export class Foo {"),
			match("src/d.ts", 4, "const foo = 1;", true),
			match("src/e.ts", 2, "const foo = 2;"),
		];
		expect(definitionMatches("TypeScript", "foo", matches, { path: "src/e.ts", line: 2 }).map(found => found.path)).toEqual(["src/a.ts"]);
		expect(definitionMatches("TypeScript", "foo", matches, null).map(found => found.path)).toEqual(["src/a.ts", "src/e.ts"]);
	});
});
