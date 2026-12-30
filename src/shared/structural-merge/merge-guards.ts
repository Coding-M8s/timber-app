/**
 * Guards that all answer the same: `if (condition) return false;`. Whichever
 * of two stands first, the answer is that one, so they can stand in either
 * order, unless they read a same value: then one may protect what the other
 * reads, as a test for null does. Pure.
 */

import type { SyntaxNode } from "@lezer/common";
import { codeParser } from "./code";
import { printUnit, type Entry } from "./outline";

interface Guard {
	answer: string;
	/** The values the condition reads. */
	values: Set<string>;
}

const LITERALS = /^(?:true|false|null|undefined|-?\d[\d_.]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')?$/;
const CHANGES = /^(?:AssignmentExpression|AwaitExpression|PostfixExpression|NewExpression|YieldExpression)$|^(?:\+\+|--|delete\b)/;

/** The literal a `return`, alone or alone in a block, gives, or null when it is more than that. */
function answerOf(text: string, then: SyntaxNode | null): string | null {
	const only = then?.name === "Block" && then.firstChild?.nextSibling === then.lastChild?.prevSibling ? then.firstChild?.nextSibling ?? null : then;
	if (only?.name !== "ReturnStatement") return null;
	const value = text.slice(only.from, only.to).replace(/^return\b/, "").replace(/;\s*$/, "").trim();
	return LITERALS.test(value) ? value : null;
}

/** Names that stand for the same everywhere. */
const CONSTANTS = new Set(["undefined", "NaN", "Infinity"]);

/** Whether a name here is only called, as `isText` in `isText(x)`. */
const isCalled = (node: SyntaxNode) => node.parent?.name === "CallExpression" && node.parent.firstChild?.from === node.from;

const isShorthand = (node: SyntaxNode) => node.name === "PropertyDefinition" && node.parent?.firstChild?.from === node.from && node.parent.lastChild?.to === node.to;

/** The values a condition reads, or null when it changes something. */
function valuesOf(text: string, condition: SyntaxNode): Set<string> | null {
	const values = new Set<string>();
	let changes = false;
	condition.cursor().iterate(node => {
		const said = text.slice(node.from, node.to);
		changes ||= CHANGES.test(node.name) || (node.name === "UnaryExpression" && CHANGES.test(said));
		const read = (node.name === "VariableName" && !isCalled(node.node)) || node.name === "this" || isShorthand(node.node);
		if (read && !CONSTANTS.has(said)) values.add(said);
	});
	return changes ? null : values;
}

function guardOf(entry: Entry): Guard | null {
	const text = printUnit(entry.unit).trim();
	const found = codeParser(true).parse(text).topNode.firstChild;
	if (found?.name !== "IfStatement" || found.to < text.length || found.getChild("else")) return null;
	const condition = found.getChild("ParenthesizedExpression");
	const answer = condition && answerOf(text, condition.nextSibling);
	const values = condition && valuesOf(text, condition);
	return answer === null || !values ? null : { answer, values };
}

const share = (one: Guard, other: Guard) => [...one.values].some(value => other.values.has(value));

/** Whether all of them are guards with one answer, none of one side reading a value that one of the other reads. */
export function guardsFree(ours: readonly Entry[], theirs: readonly Entry[]): boolean {
	const [mine, other] = [ours.map(guardOf), theirs.map(guardOf)];
	return mine.every(one => other.every(two => one !== null && two !== null && one.answer === two.answer && !share(one, two)));
}
