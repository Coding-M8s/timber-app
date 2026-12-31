/** What makes a statement of TypeScript the same one on each side. Pure. */

import type { SyntaxNode } from "@lezer/common";
import type { Source } from "./build";
import { childrenOf } from "./tree";

/** What an escape in a string stands for. */
const ESCAPES: Record<string, string> = { b: "\b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", 0: "\0", "\n": "" };

const unescaped = (text: string) => text.replace(/\\(?:x([\da-f]{2})|u([\da-f]{4})|u\{([\da-f]+)\}|([\s\S]))/gi,
	(_whole, short?: string, long?: string, braced?: string, one?: string) => one === undefined ? String.fromCodePoint(parseInt((short ?? long ?? braced)!, 16)) : ESCAPES[one] ?? one);

/** The name a property has however it is written: `b`, `"b"`, `["b"]`, and a template without placeholders in brackets are one, and so are `1` and `0x1`. */
export function propertyName(written: string): string {
	const inside = /^\[\s*("(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\$]|\$(?!\{))*`|\d[\w.]*)\s*\]$/.exec(written)?.[1] ?? written;
	if (/^\.?\d/.test(inside)) return String(Number(inside.replace(/_|n$/g, "")));
	if (!/^["'`]/.test(inside)) return inside;
	const name = unescaped(inside.slice(1, -1));
	// Any other name keeps its quotes, so that "get b" is not the getter of b.
	return /^(?:[\p{L}_$][\p{L}\p{N}_$]*|0|[1-9]\d*)$/u.test(name) ? name : JSON.stringify(name);
}

export interface StatementId {
	key: string | null;
	kind: string;
	label?: string;
	/** It only declares, imports by name, or is a named test. */
	independent?: boolean;
}

const OTHER: StatementId = { key: null, kind: "Statement" };

export function textOf(source: Source, node: SyntaxNode): string {
	return source.text.slice(node.from, node.to);
}

/** A string's text without its quotes. */
export function unquoted(source: Source, node: SyntaxNode): string {
	return textOf(source, node).slice(1, -1);
}

export function statementId(source: Source, node: SyntaxNode): StatementId {
	switch (node.name) {
		case "ImportDeclaration": return importId(source, node);
		case "ExportDeclaration": return exportId(source, node);
		case "AmbientDeclaration": return node.lastChild ? statementId(source, node.lastChild) : OTHER;
		// A block has one way out of its own, so it is the same one however it was rewritten.
		// What a file adds to the global scope: one block of it is the same one however it was rewritten.
		case "GlobalDeclaration": return { key: "declare global", kind: "Value", independent: true };
		case "ReturnStatement": return { key: "return", kind: "Statement", label: textOf(source, node).split("\n")[0]!.slice(0, 40) };
		case "ExpressionStatement": return testId(source, node.firstChild) ?? OTHER;
		default: return declarationId(source, node) ?? OTHER;
	}
}

function importId(source: Source, node: SyntaxNode): StatementId {
	const from = node.getChild("String");
	if (!from) return OTHER;
	const path = unquoted(source, from);
	const named = node.getChild("from") !== null;
	if (!named) return { key: `import for effect ${path}`, kind: "Effect", label: `import "${path}"` };
	const type = node.getChild("type") !== null;
	return { key: `import${type ? " type" : ""} ${path}`, kind: "Import", label: `import "${path}"`, independent: true };
}

const DECLARATIONS = ["VariableDeclaration", "FunctionDeclaration", "ClassDeclaration", "TypeAliasDeclaration", "InterfaceDeclaration", "EnumDeclaration", "NamespaceDeclaration", "AmbientDeclaration", "AmbientFunctionDeclaration"];

function exportId(source: Source, node: SyntaxNode): StatementId {
	const declaration = childrenOf(node).find(child => DECLARATIONS.includes(child.name));
	if (declaration) return { ...statementId(source, declaration), independent: true };
	const from = node.getChild("from") && node.getChild("String");
	if (from) {
		const path = unquoted(source, from);
		const what = node.getChild("Star") ? "export * from" : node.getChild("type") ? "export type from" : "export from";
		return { key: `${what} ${path}`, kind: "Export", label: `export from "${path}"`, independent: true };
	}
	if (node.getChild("default")) return { key: "export default", kind: "Export", independent: true };
	return { key: null, kind: "Export", independent: true };
}

function declarationId(source: Source, node: SyntaxNode): StatementId | null {
	if (!DECLARATIONS.includes(node.name)) return null;
	const type = node.name === "TypeAliasDeclaration" || node.name === "InterfaceDeclaration";
	const kind = type ? "Type" : "Value";
	const names = childrenOf(node).filter(child => child.name === "VariableDefinition" || child.name === "TypeDefinition").map(child => textOf(source, child));
	const pattern = node.getChild("ArrayPattern") ?? node.getChild("ObjectPattern");
	if (pattern || names.length === 0) return { key: null, kind, independent: true };
	const label = names.join(", ");
	return { key: `${type ? "type" : "value"} ${label}`, kind, label, independent: true };
}

/** `test`, `describe`, and `it`, with what hangs off them, called with a name. */
function testId(source: Source, call: SyntaxNode | null): StatementId | null {
	if (call?.name !== "CallExpression") return null;
	let callee = call.firstChild;
	while (callee && (callee.name === "CallExpression" || callee.name === "MemberExpression" || callee.name === "TaggedTemplateExpression")) callee = callee.firstChild;
	if (!callee || !["test", "describe", "it"].includes(textOf(source, callee))) return null;
	const first = call.getChild("ArgList")?.firstChild?.nextSibling;
	if (!first || (first.name !== "String" && first.name !== "TemplateString") || first.firstChild) return null;
	const name = unquoted(source, first);
	return { key: `test ${name}`, kind: "Test", label: `test "${name}"`, independent: true };
}
