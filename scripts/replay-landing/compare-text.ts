// Markdown and JSON for comparing (issue 1537). Pure. Code fences stay byte for byte.
import { marked, type Token, type Tokens } from "marked";
import type { Item, Node } from "./compare-tree";

const item = (name: string, parts: Node["parts"]): Item => ({ name, node: { parts }, touches: [] });

/** A paragraph however it is wrapped. Two spaces at a line's end break the line, and code spans keep theirs. */
function wrapped(text: string): string {
	const pieces = text.trim().split(/(`+[^`]*`+)/);
	return pieces.map((piece, index) => index % 2 === 1
		? piece.replace(/\n/g, " ")
		: piece.replace(/ {2,}\n|\\\n/g, "\u0001").replace(/[ \t]*\n[ \t]*/g, " ").replace(/\u0001/g, "\\\n")).join("");
}

const cells = (row: Tokens.TableCell[]): string => row.map(cell => cell.text.trim()).join(" | ");

function table(token: Tokens.Table, out: Node["parts"]): void {
	out.push(`table ${cells(token.header)} ${token.align.join(",")}`);
	out.push({ kind: "rows", items: token.rows.map(row => item(cells(row), [cells(row)])) });
}

function list(token: Tokens.List, out: Node["parts"]): void {
	const items = token.items.map(each => {
		const parts: Node["parts"] = each.task ? [`task ${each.checked}`] : [];
		for (const inner of each.tokens) block(inner, parts);
		return item(wrapped(each.text.split("\n")[0]!), parts);
	});
	out.push(`list ${token.ordered} ${token.start} ${token.loose}`);
	// The numbers of an ordered list say its order.
	if (token.ordered) for (const each of items) out.push("item", ...each.node.parts);
	else out.push({ kind: "bullets", items });
}

const BLOCKS: Record<string, (token: Token, out: Node["parts"]) => void> = {
	space: () => {},
	paragraph: (token, out) => out.push(`p ${wrapped((token as Tokens.Paragraph).text)}`),
	text: (token, out) => out.push(`p ${wrapped((token as Tokens.Text).text)}`),
	table: (token, out) => table(token as Tokens.Table, out),
	list: (token, out) => list(token as Tokens.List, out),
	blockquote: (token, out) => {
		out.push("<quote");
		for (const inner of (token as Tokens.Blockquote).tokens) block(inner, out);
		out.push(">");
	},
};

function block(token: Token, out: Node["parts"]): void {
	const known = BLOCKS[token.type];
	if (known) known(token, out);
	else out.push(`${token.type} ${token.raw.trimEnd()}`);
}

/**
 * The blocks above a section's first subsection, as a list of units: a paragraph with every block up to the next
 * one, so that its lists, code and tables stay with it.
 */
function units(tokens: Token[], out: Node["parts"]): void {
	const items: Item[] = [];
	for (const token of tokens.filter(token => token.type !== "space")) {
		const paragraph = token.type === "paragraph";
		if (paragraph || items.length === 0) items.push(item(paragraph ? `p ${wrapped((token as Tokens.Paragraph).text)}` : token.type, []));
		block(token, items.at(-1)!.node.parts);
	}
	// Also when empty, so that the lists after it keep their places.
	out.push({ kind: "blocks", items, whole: true });
}

/** Blocks as sections of the highest heading level among them, each with its own sections inside. */
function sections(tokens: Token[], out: Node["parts"]): void {
	const depths = tokens.filter(token => token.type === "heading").map(token => (token as Tokens.Heading).depth);
	const depth = Math.min(...depths);
	const starts = tokens.flatMap((token, index) => token.type === "heading" && (token as Tokens.Heading).depth === depth ? [index] : []);
	units(tokens.slice(0, starts[0] ?? tokens.length), out);
	if (starts.length === 0) return;
	const items = starts.map((start, index) => {
		const heading = tokens[start] as Tokens.Heading;
		const name = `${heading.depth} ${heading.text}`;
		const parts: Node["parts"] = [`heading ${name}`];
		sections(tokens.slice(start + 1, starts[index + 1]), parts);
		return item(name, parts);
	});
	out.push({ kind: "sections", items });
}

export function readMarkdown(source: string): Node {
	// Front matter is YAML, whose line breaks count.
	const front = /^---\n[\s\S]*?\n---(\n|$)/.exec(source)?.[0] ?? "";
	const parts: Node["parts"] = front ? [front] : [];
	sections(marked.lexer(source.slice(front.length)), parts);
	return { parts };
}

function value(data: unknown): Node["parts"] {
	if (Array.isArray(data)) {
		const items = data.map(each => {
			const parts = value(each);
			const first = each !== null && typeof each === "object" ? Object.entries(each)[0] : each;
			return item(JSON.stringify(first) ?? "", parts);
		});
		return ["[", { kind: "array", items }, "]"];
	}
	if (data === null || typeof data !== "object") return [JSON.stringify(data)];
	const keys = Object.keys(data).sort();
	return ["{", ...keys.flatMap(key => [`${JSON.stringify(key)}:`, keyed(key, (data as Record<string, unknown>)[key])]), "}"];
}

/** A value under its key, so that the arrays of two keys are told apart. */
function keyed(key: string, data: unknown): Node["parts"][number] {
	return { kind: "key", items: [item(key, value(data))] };
}

/** Null when it is not strict JSON. */
export function readJson(source: string): Node | null {
	try {
		return { parts: value(JSON.parse(source)) };
	} catch {
		return null;
	}
}
