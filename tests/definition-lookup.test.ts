import { beforeAll, describe, expect, test } from "bun:test";
import type { Parser } from "@lezer/common";
import { type TreeDefinition, definitionInTree, inCommentOrString, isName, nameAt } from "../src/mainview/definition-lookup";
import { pickLanguage } from "../src/mainview/editor-language";

/**
 * Go to definition in the same file, on trees parsed as the editor parses
 * them. In each text, `¦` marks the cursor and `«...»` the definition it
 * should go to; a text without `«` should find none in the file. Each
 * language's parser is loaded as the editor loads it (`pickLanguage`).
 */

const FILES: Record<string, string> = { TypeScript: "a.ts", JavaScript: "a.js", Python: "a.py", Rust: "a.rs", Go: "a.go", PHP: "a.php" };
const PARSERS: Record<string, Parser> = {};

beforeAll(async () => {
	for (const [language, file] of Object.entries(FILES)) {
		const picked = pickLanguage(file, { lines: 1, length: 1 });
		if (picked.kind !== "colored" || picked.name !== language) throw new Error(`${file} is not ${language}`);
		PARSERS[language] = (await picked.description.load()).language.parser;
	}
});

function lookUp(language: string, marked: string): { answer: TreeDefinition; expected: { from: number; to: number } | null } {
	let text = "";
	let cursor = -1;
	let from = -1;
	let to = -1;
	for (const character of marked) {
		if (character === "¦") cursor = text.length;
		else if (character === "«") from = text.length;
		else if (character === "»") to = text.length;
		else text += character;
	}
	const tree = PARSERS[language]!.parse(text);
	const read = (start: number, end: number) => text.slice(start, end);
	const wanted = nameAt(tree, read, cursor);
	if (wanted === null) throw new Error(`No name at the cursor in: ${marked}`);
	return { answer: definitionInTree(tree, read, wanted, language), expected: from < 0 ? null : { from, to } };
}

function goesTo(language: string, marked: string) {
	const { answer, expected } = lookUp(language, marked);
	expect([marked, answer]).toEqual([marked, expected === null ? { kind: "none" } : { kind: "found", definition: expected }]);
}

describe("go to definition in the same file", () => {
	test("TypeScript and JavaScript: functions, classes, variables, parameters, imports, types, methods", () => {
		goesTo("TypeScript", "function «greet»() {}\ngre¦et();");
		goesTo("TypeScript", "¦greet();\nfunction «greet»() {}");
		goesTo("TypeScript", "class «User» {}\nnew Us¦er();");
		goesTo("TypeScript", "const «limit» = 3;\nconsole.log(¦limit);");
		goesTo("TypeScript", "function f(«a»: number) { return a¦ + 1; }");
		goesTo("TypeScript", "import { «read» } from \"./a\";\nread¦();");
		goesTo("TypeScript", "import «fs» from \"fs\";\nfs¦.read();");
		goesTo("TypeScript", "interface «Shape» {}\nlet s: Sha¦pe;");
		goesTo("TypeScript", "type «Id» = string;\nlet s: I¦d;");
		goesTo("TypeScript", "class A { «run»() {} go() { this.ru¦n(); } }");
		goesTo("JavaScript", "const «f» = (x) => x;\nf¦(1);");
		goesTo("JavaScript", "for (const «k» of list) { use(k¦); }");
	});

	test("an inner definition wins where it is seen, and one in another function is not seen", () => {
		goesTo("TypeScript", "const x = 1;\nfunction f() { const «x» = 2; return x¦; }");
		goesTo("TypeScript", "const «x» = 1;\nfunction f() { const x = 2; }\nfunction g() { return x¦; }");
		goesTo("TypeScript", "function f(x) {}\nfunction g() { return x¦; }");
		goesTo("TypeScript", "let «x» = 1;\nx = 2;\nlet y = x¦;");
	});

	test("an object key is not where a variable is defined, and an unknown name is found nowhere", () => {
		goesTo("TypeScript", "const o = { foo: 1 };\nfoo¦();");
		goesTo("TypeScript", "import { a } from \"./a\";\nb¦();");
	});

	test("on a definition itself, as an import, it says so, so the lookup goes on in other files", () => {
		expect(lookUp("TypeScript", "import { re¦ad } from \"./a\";\nread();").answer).toEqual({ kind: "on-definition" });
		expect(lookUp("Python", "def gr¦eet():\n    pass\n").answer).toEqual({ kind: "on-definition" });
	});

	test("Python: def, class, parameters, assignments, imports, for and with", () => {
		goesTo("Python", "def «greet»():\n    pass\ngre¦et()\n");
		goesTo("Python", "class «User»:\n    pass\nUs¦er()\n");
		goesTo("Python", "def f(«a», b):\n    return a¦\n");
		goesTo("Python", "«limit» = 3\nprint(lim¦it)\n");
		goesTo("Python", "limit = 3\nx = «y» = 4\nprint(y¦)\n");
		goesTo("Python", "import «os»\nos¦.getcwd()\n");
		goesTo("Python", "from a import «b»\nb¦()\n");
		goesTo("Python", "for «i» in r:\n    print(i¦)\n");
		goesTo("Python", "with open(p) as «fh»:\n    fh¦.read()\n");
		goesTo("Python", "x = 1\nprint(x¦ + y)\nx = 2\n".replace("x = 1", "«x» = 1"));
	});

	test("Rust: fn, struct, enum, trait, type, let, parameters, use, macros", () => {
		goesTo("Rust", "fn «greet»() {}\nfn main() { gre¦et(); }");
		goesTo("Rust", "struct «User» { a: i32 }\nfn f(u: Us¦er) {}");
		goesTo("Rust", "enum «Kind» { A }\nfn f(k: Ki¦nd) {}");
		goesTo("Rust", "trait «Shape» {}\nimpl Sha¦pe for X {}");
		goesTo("Rust", "type «Id» = u8;\nfn f(i: I¦d) {}");
		goesTo("Rust", "fn f() { let «n» = 1; n¦ + 1; }");
		goesTo("Rust", "fn f(«n»: i32) -> i32 { n¦ }");
		goesTo("Rust", "use std::«fs»;\nfn f() { fs¦::read(); }");
		goesTo("Rust", "macro_rules! «say» { () => {} }\nfn f() { say¦!(); }");
		goesTo("Rust", "impl User {}\nfn f(u: Us¦er) {}");
	});

	test("Go: func, methods, types, var, const, :=, parameters", () => {
		goesTo("Go", "package p\nfunc «Greet»() {}\nfunc main() { Gre¦et() }");
		goesTo("Go", "package p\ntype «User» struct {}\nfunc f(u Us¦er) {}");
		goesTo("Go", "package p\nfunc (u User) «Name»() string { return \"\" }\nfunc f(u User) { u.Na¦me() }");
		goesTo("Go", "package p\nvar «Limit» = 3\nfunc f() int { return Lim¦it }");
		goesTo("Go", "package p\nconst «Limit» = 3\nfunc f() int { return Lim¦it }");
		goesTo("Go", "package p\nfunc f() int { «n» := 1; return n¦ }");
		goesTo("Go", "package p\nfunc f(«n» int) int { return n¦ }");
	});

	test("PHP: functions, classes, interfaces, $variables, parameters, constants", () => {
		goesTo("PHP", "<?php\nfunction «greet»() {}\ngre¦et();\n");
		goesTo("PHP", "<?php\nclass «User» {}\nnew Us¦er();\n");
		goesTo("PHP", "<?php\ninterface «Shape» {}\nclass A implements Sha¦pe {}\n");
		goesTo("PHP", "<?php\ntrait «Greets» {}\nclass A { use Gree¦ts; }\n");
		goesTo("PHP", "<?php\nfunction f(«$a») { return $¦a; }\n");
		goesTo("PHP", "<?php\n«$limit» = 3;\necho $lim¦it;\n");
		goesTo("PHP", "<?php\nforeach ($list as «$item») { echo $it¦em; }\n");
	});
});

describe("the name at the cursor", () => {
	test("is an identifier, with PHP's $, and not a keyword, a string, or a comment", () => {
		const read = (text: string) => (from: number, to: number) => text.slice(from, to);
		const ts = "const a = \"word\"; // note\n";
		const tree = PARSERS.TypeScript!.parse(ts);
		expect(nameAt(tree, read(ts), 1)).toBeNull();
		expect(nameAt(tree, read(ts), ts.indexOf("a "))?.name).toBe("a");
		expect(nameAt(tree, read(ts), ts.indexOf("word"))).toBeNull();
		expect(nameAt(tree, read(ts), ts.indexOf("note"))).toBeNull();
		const php = "<?php echo $count;";
		expect(nameAt(PARSERS.PHP!.parse(php), read(php), php.indexOf("count"))?.name).toBe("$count");
		expect(isName("$count")).toBe(true);
		expect(inCommentOrString(tree, ts.indexOf("word"))).toBe(true);
		expect(inCommentOrString(tree, ts.indexOf("note"))).toBe(true);
		expect(inCommentOrString(tree, ts.indexOf("a "))).toBe(false);
		expect(isName("a.b")).toBe(false);
	});
});
