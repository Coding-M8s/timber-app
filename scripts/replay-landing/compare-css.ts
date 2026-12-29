// CSS for comparing (issue 1537): rules and declarations may swap only when what they set cannot meet. Pure.
import type { SyntaxNode } from "@lezer/common";
import { parser } from "@lezer/css";
import { childrenOf, type Language, read } from "./compare-syntax";
import type { Independent, Item, Node } from "./compare-tree";

/** Properties that set each other though their names start differently. */
const FAMILIES = [["top", "right", "bottom", "left", "inset"], ["gap", "row", "column", "columns", "grid"], ["place", "align", "justify"], ["font", "line"], ["width", "inline"], ["height", "block"]];

/** A shorthand and its longhands share the first word of their names, or a family. */
function family(property: string): string {
	if (property.startsWith("--")) return property;
	const word = property.replace(/^-\w+-/, "").split("-")[0]!;
	return FAMILIES.find(words => words.includes(word))?.[0] ?? word;
}

export const apart: Independent = (a, b) => {
	const taken = new Set(a.map(family));
	const all = [...a, ...b].includes("all");
	return !all && b.every(property => !taken.has(family(property)));
};

function properties(node: SyntaxNode, source: string): string[] {
	if (node.name === "PropertyName") return [source.slice(node.from, node.to)];
	return childrenOf(node).flatMap(child => properties(child, source));
}

function describe(nodes: SyntaxNode[], source: string): Omit<Item, "node"> {
	const node = nodes[0]!;
	const block = node.getChild("Block");
	const head = source.slice(node.from, block?.from ?? node.to).replace(/\s+/g, " ").trim();
	if (node.name === "Declaration") {
		const [name] = properties(node, source);
		return { name: name ?? head, touches: name ? [name] : null };
	}
	// An at-rule may hold anything, so it stays.
	return { name: head, touches: node.name === "RuleSet" ? properties(node, source) : null };
}

const LANGUAGE: Language = {
	comments: new Set(["Comment"]),
	verbatim: () => false,
	separator: () => null,
	isList: node => node.name === "StyleSheet" || node.name === "Block",
	describe: (nodes, _list, source) => describe(nodes, source),
};

export function readStyles(source: string): Node | null {
	return read(parser.parse(source), source, LANGUAGE);
}
