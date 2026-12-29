// What the JavaScript and CSS readers share (issue 1537): a syntax tree as fixed text and lists. Pure.
import type { SyntaxNode, Tree } from "@lezer/common";
import type { Item, Node } from "./compare-tree";

export function childrenOf(node: SyntaxNode): SyntaxNode[] {
	const children: SyntaxNode[] = [];
	for (let child = node.firstChild; child; child = child.nextSibling) children.push(child);
	return children;
}

export interface Language {
	comments: ReadonlySet<string>;
	/** Nodes whose text between the children is content, kept byte for byte. */
	verbatim: (name: string) => boolean;
	/** Tokens that only separate the items of a list node. */
	separator(list: string): string | null;
	/** Whether the node's children are a list that may be compared as one. */
	isList(node: SyntaxNode, source: string): boolean;
	describe(item: SyntaxNode[], list: SyntaxNode, source: string): Omit<Item, "node">;
	/** For a list whose items have no separator, as a switch's clauses: the children that open one. */
	opens?(list: string): ReadonlySet<string> | null;
}

export interface Reading {
	source: string;
	language: Language;
}

export function textOf(nodes: SyntaxNode[], source: string): string {
	return nodes.length === 0 ? "" : source.slice(nodes[0]!.from, nodes.at(-1)!.to);
}

function comment(node: SyntaxNode, source: string): string {
	const lines = source.slice(node.from, node.to).split("\n").map(line => line.trim().replace(/\s+/g, " "));
	const ownLine = /(^|\n)[ \t]*$/.test(source.slice(0, node.from)) ? "own line " : "";
	return ownLine + lines.join("\n");
}

/** Text the grammar gives no node, such as a template's own characters. */
function gap(from: number, to: number, verbatim: boolean, reading: Reading, out: Node["parts"]): void {
	const text = reading.source.slice(from, to);
	if (verbatim) out.push(`text ${text}`);
	else if (text.trim() !== "") out.push(text.trim());
}

/** A comma that only ends a list, as a formatter adds or drops. A second one before it makes a hole. */
function trailingComma(children: SyntaxNode[], index: number): boolean {
	const closing = children[index + 1]?.name;
	return children[index]!.name === "," && (closing === "]" || closing === ")" || closing === "}") && children[index - 1]?.name !== ",";
}

export function write(node: SyntaxNode, reading: Reading, out: Node["parts"]): void {
	const { source, language } = reading;
	if (language.comments.has(node.name)) return void out.push(comment(node, source));
	const children = childrenOf(node);
	if (children.length === 0) return void out.push(`${node.name} ${source.slice(node.from, node.to)}`);
	out.push(`<${node.name}`);
	if (language.isList(node, source)) writeList(node, children, reading, out);
	else writeChildren(node, children, reading, out);
	out.push(">");
}

function writeChildren(node: SyntaxNode, children: SyntaxNode[], reading: Reading, out: Node["parts"]): void {
	const verbatim = reading.language.verbatim(node.name);
	let from = node.from;
	children.forEach((child, index) => {
		gap(from, child.from, verbatim, reading, out);
		if (!trailingComma(children, index)) write(child, reading, out);
		from = child.to;
	});
	gap(from, node.to, verbatim, reading, out);
}

interface Segment {
	nodes: SyntaxNode[];
	/** Comments above the item, and after it on its line. */
	before: string[];
	after: string[];
}

const BRACKETS = new Set(["{", "}", "[", "]", ";"]);

/** A comment after an item on its line is the item's; any other waits for the next one. */
function keep(node: SyntaxNode, found: Segment[], before: string[], source: string): void {
	const last = found.at(-1);
	const sameLine = last && !source.slice(last.nodes.at(-1)!.to, node.from).includes("\n");
	(sameLine ? last.after : before).push(comment(node, source));
}

const sameLine = (from: SyntaxNode, to: SyntaxNode, source: string) => !source.slice(from.to, to.from).includes("\n");

/**
 * The segments of a list whose items run from what opens them to what opens the next. A comment stays where it
 * stands: after a statement on its line or between statements in that item, above an opening in the next.
 */
function opened(children: SyntaxNode[], opens: ReadonlySet<string>, reading: Reading): { found: Segment[]; rest: string[] } {
	const { source, language } = reading;
	const found: Segment[] = [];
	let waiting: SyntaxNode[] = [];
	for (const child of children) {
		const last = found.at(-1);
		const isComment = language.comments.has(child.name);
		if (isComment && last && sameLine(last.nodes.at(-1)!, child, source)) last.nodes.push(child);
		else if (isComment) waiting.push(child);
		else if (BRACKETS.has(child.name)) continue;
		else if (!last || (opens.has(child.name) && !opens.has(last.nodes.findLast(node => !language.comments.has(node.name))!.name))) {
			found.push({ nodes: [child], before: waiting.map(node => comment(node, source)), after: [] });
			waiting = [];
		} else {
			last.nodes.push(...waiting, child);
			waiting = [];
		}
	}
	found.at(-1)?.nodes.push(...waiting);
	return { found, rest: found.length > 0 ? [] : waiting.map(node => comment(node, source)) };
}

/** The list's children in segments, one for each item, and the comments left at the end. */
function segments(list: SyntaxNode, children: SyntaxNode[], reading: Reading): { found: Segment[]; rest: string[] } {
	const { source, language } = reading;
	const separator = language.separator(list.name);
	const found: Segment[] = [];
	let before: string[] = [];
	let open: Segment | null = null;
	for (const child of children) {
		if (language.comments.has(child.name)) {
			keep(child, found, before, source);
		} else if (BRACKETS.has(child.name) || child.name === separator) {
			open = null;
		} else if (open && separator !== null) {
			open.nodes.push(child);
		} else {
			open = { nodes: [child], before, after: [] };
			before = [];
			found.push(open);
		}
	}
	return { found, rest: before };
}

function writeList(list: SyntaxNode, children: SyntaxNode[], reading: Reading, out: Node["parts"]): void {
	const opens = reading.language.opens?.(list.name);
	const { found, rest } = opens ? opened(children, opens, reading) : segments(list, children, reading);
	const items = found.map(({ nodes, before, after }) => {
		const parts: Node["parts"] = [...before];
		for (const node of nodes) write(node, reading, parts);
		parts.push(...after);
		return { ...reading.language.describe(nodes, list, reading.source), node: { parts } };
	});
	out.push({ kind: list.name, items }, ...rest);
}

export function isBroken(tree: Tree): boolean {
	let broken = false;
	tree.iterate({ enter: node => { broken ||= node.type.isError; } });
	return broken;
}

/** The whole file as a node; null when the parser could not read all of it. */
export function read(tree: Tree, source: string, language: Language): Node | null {
	if (isBroken(tree)) return null;
	const parts: Node["parts"] = [];
	write(tree.topNode, { source, language }, parts);
	return { parts };
}
