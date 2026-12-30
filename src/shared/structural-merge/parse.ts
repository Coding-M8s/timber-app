/** The outline of a file, by the grammar its name calls for. Pure. */

import type { SyntaxNode, Tree } from "@lezer/common";
import { sourceOf, unitOf, type ListSpec, type Source } from "./build";
import { codeLists, codeParser } from "./code";
import { withoutGaps } from "./code-gaps";
import { cssLists, cssParser } from "./css";
import { htmlBroken, htmlLists, htmlParser } from "./html";
import { jsonLists, jsonParser } from "./json";
import { markdownLists, markdownParser } from "./markdown";
import type { Unit } from "./outline";
import { errorAt, errorsIn } from "./tree";

export interface Grammar {
	id: "code" | "css" | "html" | "json" | "markdown";
	parse: (text: string) => Tree;
	lists: (source: Source, root: SyntaxNode) => ListSpec[];
	/** Where the text is broken in a way its tree does not call an error. */
	broken?: (tree: Tree) => number | null;
}

/** Blanking what stops the grammar can show it more that it lacks, but not for ever. */
const ROUNDS = 5;

/** The tree of the text, or, where the grammar lacks something in it, of a copy with that blanked. The first tree when even that does not read. */
function parsePastGaps(parser: { parse: (text: string) => Tree }, text: string): Tree {
	const first = parser.parse(text);
	let tree = first;
	let copy = text;
	for (let round = 0; round < ROUNDS && errorAt(tree) !== null; round++) {
		const next = withoutGaps(copy, errorsIn(tree));
		if (next === copy) return first;
		copy = next;
		tree = parser.parse(copy);
	}
	return errorAt(tree) === null ? tree : first;
}

const TYPED = new Set(["ts", "mts", "cts", "tsx"]);
const UNTYPED = new Set(["js", "mjs", "cjs", "jsx"]);

/** TypeScript, or JavaScript, which is read with JSX and without types. */
function codeGrammar(type: string): Grammar | null {
	if (!TYPED.has(type) && !UNTYPED.has(type)) return null;
	const parser = codeParser(type === "tsx", TYPED.has(type));
	return { id: "code", parse: text => parsePastGaps(parser, text), lists: codeLists };
}

const css: Grammar = { id: "css", parse: text => cssParser.parse(text), lists: cssLists };
const json: Grammar = { id: "json", parse: text => jsonParser.parse(text), lists: (source, root) => jsonLists(source, root) };
const html: Grammar = { id: "html", parse: text => htmlParser.parse(text), lists: htmlLists, broken: htmlBroken };
const markdown: Grammar = { id: "markdown", parse: text => markdownParser.parse(text), lists: markdownLists };
const OTHERS: Record<string, Grammar> = { css, json, html, htm: html, md: markdown };

/** The grammar of a file, or null when its kind has none. */
export function grammarOf(path: string): Grammar | null {
	const type = /\.([a-z]+)$/i.exec(path)?.[1]?.toLowerCase();
	if (type === undefined) return null;
	return codeGrammar(type) ?? (Object.hasOwn(OTHERS, type) ? OTHERS[type]! : null);
}

export type Outline = { ok: true; unit: Unit } | { ok: false; line: number };

/** The trees and outlines of the texts of one file, each made once however often it is asked for. */
export interface Reader {
	grammar: Grammar | null;
	/** Null for a kind of file without a grammar, as is the outline. */
	tree: (text: string) => Tree | null;
	outline: (text: string) => Outline | null;
}

function once<Made>(make: (text: string) => Made): (text: string) => Made {
	const made = new Map<string, Made>();
	return text => {
		let found = made.get(text);
		if (found === undefined) made.set(text, found = make(text));
		return found;
	};
}

function outlined(grammar: Grammar, tree: Tree, text: string): Outline {
	const error = errorAt(tree) ?? grammar.broken?.(tree) ?? null;
	if (error !== null) return { ok: false, line: text.slice(0, error).split("\n").length };
	const source = sourceOf(text);
	return { ok: true, unit: unitOf(source, 0, text.length, grammar.lists(source, tree.topNode)) };
}

export function readerOf(path: string): Reader {
	const grammar = grammarOf(path);
	if (!grammar) return { grammar, tree: () => null, outline: () => null };
	const tree = once(grammar.parse);
	return { grammar, tree, outline: once(text => outlined(grammar, tree(text)!, text)) };
}

export function outlineOf(path: string, text: string): Outline | null {
	return readerOf(path).outline(text);
}
