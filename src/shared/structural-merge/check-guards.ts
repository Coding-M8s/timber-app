/**
 * One side changed a condition and the other what that condition guards: in one
 * expression (`!a ? b : d` with `a ? b : e`, or two parts of one chain of `&&`,
 * whose left side decides whether its right side runs), or one side turned the
 * head of an `if` or a loop round while the other changed its body. Each word is
 * kept by a merge of both, and what runs is what neither side wrote. Pure.
 */

import type { SyntaxNode, Tree } from "@lezer/common";
import { matchLines } from "../../mainview/line-match";

/** A change of base: its place there, and the words put at it. */
interface Edit {
	from: number;
	to: number;
	with: string;
	/** Whether it puts in or takes away one `!` and no more. */
	negates: boolean;
	/** Whether it only puts in whole operands, each with its joining sign. */
	added: boolean;
	/** Whether it turns a condition round. */
	turns: boolean;
}

const JOINER = /^(?:&&|\|\||\?\?)$/;
const TOKENS = /[\p{L}\p{N}_$]+|&&|\|\||\?\?|[!=]==?|<=|>=|=>|\S/gu;

/** Words that say the opposite of each other. */
const OPPOSITES: [string[], string[]][] = [[["==="], ["!=="]], [["=="], ["!="]], [["<", "<="], [">", ">="]], [["&&"], ["||"]], [["true"], ["false"]]];

function turnsRound(gone: readonly string[], come: readonly string[]): boolean {
	const nots = (words: readonly string[]) => words.filter(word => word === "!").length;
	const holds = (words: readonly string[], some: readonly string[]) => words.some(word => some.includes(word));
	return nots(gone) !== nots(come)
		|| OPPOSITES.some(([one, other]) => holds(gone, one) && holds(come, other) || holds(gone, other) && holds(come, one));
}

/** What a change of these words for those is. */
function kindOf(gone: readonly string[], come: readonly string[]): Pick<Edit, "with" | "negates" | "added" | "turns"> {
	const added = gone.length === 0 && (JOINER.test(come[0] ?? "") || JOINER.test(come.at(-1) ?? ""));
	return { with: come.join(" "), negates: [...gone, ...come].join("") === "!", added, turns: turnsRound(gone, come) };
}

interface Word { text: string; from: number; to: number }

const wordsOf = (text: string, at: number): Word[] => [...text.matchAll(TOKENS)].map(found => ({ text: found[0], from: at + found.index, to: at + found.index + found[0].length }));

/** The runs that differ between two sequences, as the ranges of each. */
function runs(from: readonly string[], to: readonly string[]): { a: number; b: number; c: number; d: number }[] {
	const matched = matchLines(from, to);
	const found: { a: number; b: number; c: number; d: number }[] = [];
	let [next, start] = [0, 0];
	const flush = (a: number, c: number) => {
		if (a > next || c > start) found.push({ a: next, b: a, c: start, d: c });
	};
	matched.forEach((at, index) => {
		if (at === null) return;
		flush(at, index);
		[next, start] = [at + 1, index + 1];
	});
	flush(from.length, to.length);
	return found;
}

/** Where each line of a text begins, and its end. */
function startsOf(lines: readonly string[]): number[] {
	const found = [0];
	for (const line of lines) found.push(found.at(-1)! + line.length + 1);
	return found;
}

/** The changes from base to a side, word by word, within the lines that differ. */
function editsOf(base: string, side: string): Edit[] {
	const [was, now] = [base.split("\n"), side.split("\n")];
	const at = startsOf(was);
	return runs(was, now).flatMap(run => {
		const [before, after] = [wordsOf(was.slice(run.a, run.b).join("\n"), at[run.a]!), wordsOf(now.slice(run.c, run.d).join("\n"), 0)];
		return runs(before.map(word => word.text), after.map(word => word.text)).flatMap(one => {
			const gone = before.slice(one.a, one.b);
			const change = kindOf(gone.map(word => word.text), after.slice(one.c, one.d).map(word => word.text));
			if (gone.length > 0) return [{ ...change, from: gone[0]!.from, to: gone.at(-1)!.to }];
			// Words put in belong to what stands before or behind them, and the words alone do not say which.
			const places = [before[one.a - 1]?.to, before[one.a]?.from].filter(place => place !== undefined);
			return (places.length > 0 ? places : [Math.min(at[run.a]!, base.length)]).map(place => ({ ...change, from: place, to: place }));
		});
	});
}

/** A place in an expression where one side's change bears on the other's. */
interface Touch {
	/** The expression. */
	at: string;
	/** Which of its parts: the sign of a chain, what decides, or what that guards. */
	part: "sign" | "condition" | "guarded";
	edit: Edit;
}

const isChain = (node: SyntaxNode) => node.name === "BinaryExpression" && node.getChildren("LogicOp").length > 0;

/** Where in a chain an edit stands: its left side decides whether its right side runs. */
function inChain(node: SyntaxNode, edit: Edit): Touch["part"] {
	const [left, right] = [node.firstChild!, node.lastChild!];
	if (edit.to <= left.to) return "condition";
	return edit.from >= right.from ? "guarded" : "sign";
}

/** What one expression around an edit says of it. */
function touch(node: SyntaxNode, edit: Edit): Touch["part"] | null {
	if (node.name === "ConditionalExpression") return edit.to <= node.firstChild!.to ? "condition" : "guarded";
	return isChain(node) ? inChain(node, edit) : null;
}

/** The nodes around an edit, seen from before it and from behind it, each once. */
function around(tree: Tree, edit: Edit): SyntaxNode[] {
	const found = new Map<string, SyntaxNode>();
	for (const side of [1, -1] as const) {
		for (let node: SyntaxNode | null = tree.resolveInner(side === 1 ? edit.from : edit.to, side); node; node = node.parent) found.set(`${node.name} ${node.from}`, node);
	}
	return [...found.values()];
}

function touches(tree: Tree, edit: Edit): Touch[] {
	const holds = (node: SyntaxNode) => node.from < edit.from && edit.to < node.to || edit.from < edit.to && node.from <= edit.from && edit.to <= node.to;
	return around(tree, edit).filter(holds).flatMap(node => {
		const part = touch(node, edit);
		return part === null ? [] : [{ at: `${node.name} ${node.from}`, part, edit }];
	});
}

/** Whether `other` changes something inside what `edit` negates, or takes a negation from. */
function negated(tree: Tree, edit: Edit, other: Edit): boolean {
	if (!edit.negates) return false;
	let node: SyntaxNode | null = tree.resolveInner(edit.to, 1);
	const { from } = node;
	while (node.parent && node.parent.from === from && node.parent.name !== "Script" && !node.parent.name.endsWith("Statement")) node = node.parent;
	return other.from >= node.from && other.to <= node.to;
}

/** Whether two changes of one expression bear on each other; two sides adding operands do not. */
const clash = (one: Touch, other: Touch) => one.part !== other.part && !(one.edit.added && other.edit.added);

const HEADS: Record<string, readonly string[]> = {
	IfStatement: ["ParenthesizedExpression"],
	WhileStatement: ["ParenthesizedExpression"],
	DoStatement: ["ParenthesizedExpression"],
	ForStatement: ["ForSpec", "ForInSpec", "ForOfSpec"],
};

/** Whether `other` changes what stands under the head of `node` that `edit` turned: its body or its `else`. */
function underTurned(node: SyntaxNode, edit: Edit, other: Edit): boolean {
	let head = node.firstChild;
	while (head && !HEADS[node.name]?.includes(head.name)) head = head.nextSibling;
	if (!head || edit.from < head.from || edit.to > head.to) return false;
	if (other.to > head.from && other.from < head.to) return false;
	const inside = other.from > node.from && other.to < node.to || other.from < other.to && other.from >= node.from && other.to <= node.to;
	return inside || other.from === node.to && other.with.startsWith("else");
}

const turnedOver = (tree: Tree, edit: Edit, others: readonly Edit[]) =>
	edit.turns ? others.find(other => around(tree, edit).some(node => underTurned(node, edit, other))) : undefined;

/** The first change of one side that stands under a head the other turned. */
const underHead = (tree: Tree, one: readonly Edit[], other: readonly Edit[]) => one.map(edit => turnedOver(tree, edit, other)).find(found => found);

const same = (one: Edit, other: Edit) => one.from === other.from && one.to === other.to && one.with === other.with;

export function changedAroundGuard(base: string, ours: string, theirs: string, tree: Tree): string | null {
	if (ours === base || theirs === base || ours === theirs) return null;
	const [mine, other] = [editsOf(base, ours), editsOf(base, theirs)];
	const [a, b] = [mine.filter(edit => !other.some(one => same(one, edit))), other.filter(edit => !mine.some(one => same(one, edit)))];
	const found = new Map<string, Touch[]>();
	for (const one of a.flatMap(edit => touches(tree, edit))) found.set(one.at, [...found.get(one.at) ?? [], one]);
	const guarded = b.flatMap(edit => touches(tree, edit)).find(one => found.get(one.at)?.some(first => clash(first, one)))?.edit
		?? b.find(edit => a.some(first => negated(tree, first, edit) || negated(tree, edit, first)))
		?? underHead(tree, a, b) ?? underHead(tree, b, a);
	if (!guarded) return null;
	const line = base.slice(0, guarded.from).split("\n").length;
	return `One side changed a condition and the other what goes with it (line ${line}).`;
}
