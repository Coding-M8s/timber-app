/** The lists of statements in TypeScript: files, blocks, and switches. Pure. */

import type { SyntaxNode } from "@lezer/common";
import { shortened, type Item, type ListSpec, type Source } from "./build";
import type { Walk } from "./code";
import { statementId } from "./code-keys";
import { jumps } from "./code-exits";
import { childrenOf, isComment } from "./tree";

/** The statements among the children of a node; a lone ";" goes with the statement before it. */
function statementItems(source: Source, nodes: readonly SyntaxNode[], owner: string, walk: Walk): Item[] {
	const spans: { node: SyntaxNode; to: number }[] = [];
	for (const node of nodes) {
		if (isComment(node)) continue;
		const last = spans.at(-1);
		if (node.name === ";" && last) last.to = node.to;
		else spans.push({ node, to: node.to });
	}
	const returns = spans.filter(({ node }) => node.name === "ReturnStatement").length;
	return spans.map(({ node, to }): Item => {
		const id = statementId(source, node);
		return {
			from: node.from,
			to,
			...id,
			// Two returns in one block are told apart by what they say, not by name.
			key: id.key === "return" && returns > 1 ? null : id.key,
			lists: label => walk(node, label || owner),
		};
	});
}

function statements(source: Source, from: number, to: number, nodes: readonly SyntaxNode[], owner: string, walk: Walk): ListSpec {
	return {
		from,
		to,
		name: owner ? `the statements of ${owner}` : "the statements",
		what: "statements",
		order: "statements",
		separator: "",
		leading: false,
		items: statementItems(source, nodes, owner, walk),
	};
}

export function blockList(source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] {
	if (node.name === "Script") return [statements(source, 0, source.text.length, childrenOf(node), owner, walk)];
	return [statements(source, node.from + 1, node.to - 1, childrenOf(node).slice(1, -1), owner, walk)];
}

/** One case, or several where one can run on into the next, and the statements under its labels. */
interface Case {
	labels: SyntaxNode[];
	body: SyntaxNode[];
}

/** Whether the run of statements plainly never goes on to what follows it. */
function ends(body: readonly SyntaxNode[]): boolean {
	const last = body.filter(node => !isComment(node) && node.name !== ";").at(-1);
	if (!last) return false;
	if (last.name === "Block") return ends(childrenOf(last).slice(1, -1));
	return jumps(last);
}

function casesOf(node: SyntaxNode): Case[] {
	const cases: Case[] = [];
	for (const child of childrenOf(node).slice(1, -1)) {
		if (isComment(child)) continue;
		const last = cases.at(-1);
		if (child.name !== "CaseLabel" && child.name !== "DefaultLabel") last?.body.push(child);
		else if (last && !ends(last.body)) last.labels.push(child);
		else cases.push({ labels: [child], body: [] });
	}
	return cases;
}

/**
 * The cases of a switch. Its order counts as that of statements does: a case
 * that ends in a jump may stand anywhere, one that runs on may not.
 */
export function switchList(source: Source, node: SyntaxNode, owner: string, walk: Walk): ListSpec[] {
	const items = casesOf(node).map(({ labels, body }): Item => {
		const all = [...labels, ...body].sort((a, b) => a.from - b.from);
		const key = labels.map(label => source.text.slice(label.from, label.to)).join(" ");
		const lastLabel = labels.at(-1)!;
		const to = all.at(-1)!.to;
		// Statements between two labels of one entry leave no one list to make of them.
		const plain = body.length > 0 && body[0]!.from >= lastLabel.to;
		return {
			from: labels[0]!.from,
			to,
			key,
			kind: "Case",
			label: shortened(key.replace(/:$/, "")),
			independent: ends(body),
			lists: label => plain ? [statements(source, lastLabel.to, to, body, label, walk)] : all.flatMap(child => walk(child, label)),
		};
	});
	return [{ from: node.from + 1, to: node.to - 1, name: owner ? `the cases of ${owner}` : "the cases", what: "cases", order: "statements", separator: "", leading: false, items }];
}
