/**
 * Whether what a larger text has over a smaller one changes when the smaller's
 * part runs: a way out, a condition, or a loop around it. Pure.
 */

import type { SyntaxNode } from "@lezer/common";
import { matchLines } from "../../mainview/line-match";
import { codeParser } from "./code";

const CONTROL = new Set(["ReturnStatement", "ThrowStatement", "BreakStatement", "ContinueStatement", "IfStatement", "SwitchStatement", "WhileStatement", "DoStatement", "ForStatement", "ConditionalExpression"]);
const FUNCTIONS = new Set(["ArrowFunction", "FunctionExpression", "FunctionDeclaration", "MethodDeclaration", "ClassDeclaration"]);

const WORDS = /[\p{L}\p{N}_$]+|\S/gu;

/** The places of the words of `large` that the smaller text has too. */
function shared(small: string, large: string): number[] {
	const words = [...large.matchAll(WORDS)];
	const matched = matchLines(small.match(WORDS) ?? [], words.map(word => word[0]));
	return words.flatMap((word, index) => matched[index] === null ? [] : [word.index]);
}

const has = (places: readonly number[], node: SyntaxNode) => places.some(at => at >= node.from && at < node.to);

/** Whether the node stands in a function all of which is new, where it leaves or guards nothing of the smaller. */
function inNewFunction(node: SyntaxNode, kept: readonly number[]): boolean {
	for (let at: SyntaxNode | null = node; at; at = at.parent) if (FUNCTIONS.has(at.name)) return !has(kept, at);
	return false;
}

/** A `&&`, `||`, or `??` that the smaller lacks, over something it has. */
const joins = (node: SyntaxNode, kept: readonly number[]) => node.name === "BinaryExpression" && node.getChildren("LogicOp").some(sign => !kept.includes(sign.from)) && has(kept, node);

export function guarded(small: string, large: string): boolean {
	const kept = shared(small, large);
	let found = false;
	codeParser(true).parse(large).iterate({
		enter: reference => {
			const node = reference.node;
			// A keyword the smaller has too is its own, not something put around it.
			if (CONTROL.has(node.name)) found ||= !kept.includes(node.from) && !inNewFunction(node, kept);
			else found ||= joins(node, kept) && !inNewFunction(node, kept);
			return !found;
		},
	});
	return found;
}
