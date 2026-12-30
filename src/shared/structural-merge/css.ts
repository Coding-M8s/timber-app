/** The outline of a stylesheet: its rules, and the declarations in each. Pure. */

import type { SyntaxNode } from "@lezer/common";
import { parser } from "@lezer/css";
import { shortened, type Item, type ListSpec, type Source } from "./build";
import { childrenOf, isComment, outermost } from "./tree";

export const cssParser = parser;

/** At-rules whose order says which of two wins, so two added in one place are not kept both. */
const ORDERED = new Set(["ImportStatement", "CharsetStatement"]);

function collapsed(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

/** One entry of a sheet or of a block: a declaration, a rule, or an at-rule, by the nodes it is made of. */
interface Span {
	nodes: SyntaxNode[];
	separatorAt?: number;
}

/** Whether a node is more of the entry before it: in keyframes, the selectors and the block after them are one. */
function joins(last: Span, node: SyntaxNode): boolean {
	if (node.name === "," || last.nodes.at(-1)!.name === ",") return true;
	return node.name === "Block" && last.nodes[0]!.name === "KeyframeSelector";
}

/** The entries among nodes. */
function spansOf(nodes: readonly SyntaxNode[]): Span[] {
	const spans: Span[] = [];
	for (const node of nodes) {
		if (isComment(node)) continue;
		const last = spans.at(-1);
		if (node.name === ";") {
			if (last) last.separatorAt = node.to;
		} else if (last && joins(last, node)) last.nodes.push(node);
		else spans.push({ nodes: [node] });
	}
	return spans;
}

function idOf(source: Source, { nodes }: Span): { key: string | null; kind: string; label: string } {
	const first = nodes[0]!;
	const last = nodes.at(-1)!;
	const block = last.name === "Block" || last.name === "KeyframeList" ? last : first.getChild("Block") ?? first.getChild("KeyframeList");
	const prelude = collapsed(source.text.slice(first.from, block ? block.from : last.to));
	if (first.name === "Declaration") {
		const property = prelude.split(":")[0]!.trim();
		return { key: property, kind: "Declaration", label: property };
	}
	if (ORDERED.has(first.name)) return { key: prelude, kind: "Import", label: shortened(prelude) };
	return { key: prelude, kind: first.name === "RuleSet" || first.name === "KeyframeSelector" ? "Rule" : "At", label: shortened(prelude) };
}

function listOfNodes(source: Source, from: number, to: number, nodes: readonly SyntaxNode[], what: "rules" | "declarations", owner: string): ListSpec {
	const spans = spansOf(nodes);
	const declarations = spans.some(span => span.nodes[0]!.name === "Declaration");
	const items = spans.map((span): Item => {
		const id = idOf(source, span);
		return {
			from: span.nodes[0]!.from,
			to: span.nodes.at(-1)!.to,
			...(span.separatorAt === undefined ? {} : { separatorAt: span.separatorAt }),
			...id,
			lists: () => span.nodes.flatMap(node => cssWalk(source, node, id.label)),
		};
	});
	return { from, to, name: owner ? `the ${what} of ${owner}` : `the ${what}`, what, order: "free", separator: declarations ? ";" : "", leading: false, items };
}

function cssWalk(source: Source, root: SyntaxNode, owner: string): ListSpec[] {
	return outermost(root, ({ name, node }) => {
		if (name !== "Block" && name !== "KeyframeList") return null;
		// The block of a rule or of a keyframe holds declarations, and any other block holds rules.
		const what = node.parent?.name === "RuleSet" || node.parent?.name === "KeyframeList" ? "declarations" : "rules";
		return [listOfNodes(source, node.from + 1, node.to - 1, childrenOf(node).slice(1, -1), what, owner)];
	});
}

export function cssLists(source: Source, root: SyntaxNode): ListSpec[] {
	return [listOfNodes(source, 0, source.text.length, childrenOf(root), "rules", "")];
}
