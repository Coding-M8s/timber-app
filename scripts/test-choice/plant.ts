// The planted bugs (issue 1505): small edits of the app's TypeScript and CSS,
// found in their syntax trees so that nothing in a string, a comment, or a
// type is changed. Pure: sources in, sources out.
import type { Parser, SyntaxNode } from "@lezer/common";
import { parser as css } from "@lezer/css";
import { parser as javascript } from "@lezer/javascript";
import { positions } from "../source-positions";
import { type Part, inPart, seededOrder } from "./seed";

export type Kind = "flipped-condition" | "removed-call" | "changed-constant" | "dropped-style-rule";

export interface Mutant {
	/** The path, place, and kind: the case's name in the split and the report. */
	id: string;
	path: string;
	line: number;
	column: number;
	kind: Kind;
	from: number;
	to: number;
	original: string;
	replacement: string;
}

/** The paths a bug may be planted in. */
export const PLANTABLE = /^src\/.*(?<!\.d)\.(ts|tsx|css)$/;

const FLIPPED: Record<string, string> = {
	"===": "!==", "!==": "===", "==": "!=", "!=": "==", "<": ">=", ">=": "<", ">": "<=", "<=": ">", "&&": "||", "||": "&&",
};

type Edit = Pick<Mutant, "kind" | "from" | "to" | "replacement">;

const edit = (kind: Kind, node: { from: number; to: number }, replacement: string): Edit => ({ kind, from: node.from, to: node.to, replacement });

/** `a === b` becomes `a !== b`, and `!a` becomes `a`. */
function flippedOperator(node: SyntaxNode, text: string): Edit | null {
	const parent = node.parent?.name;
	if (parent === "BinaryExpression" && Object.hasOwn(FLIPPED, text)) return edit("flipped-condition", node, FLIPPED[text]!);
	return parent === "UnaryExpression" && text === "!" ? edit("flipped-condition", node, "") : null;
}

/** Whether a condition has an operator of its own that is flipped already. */
function hasFlippable(condition: SyntaxNode, source: string): boolean {
	return ["CompareOp", "LogicOp"].some(name => {
		const operator = condition.getChild(name);
		if (operator === null) return false;
		const text = source.slice(operator.from, operator.to);
		return text === "!" || Object.hasOwn(FLIPPED, text);
	});
}

/** `if (ready)` becomes `if (!(ready))`. */
function negatedCondition(node: SyntaxNode, source: string): Edit | null {
	const condition = node.getChild("ParenthesizedExpression");
	const inner = condition?.firstChild?.nextSibling;
	if (!condition || !inner || hasFlippable(inner, source)) return null;
	return edit("flipped-condition", condition, `(!${source.slice(condition.from, condition.to)})`);
}

/** A statement that only calls something is removed. */
function removedCall(node: SyntaxNode): Edit | null {
	let expression = node.firstChild;
	if (expression?.name === "AwaitExpression") expression = expression.getChild("CallExpression");
	return expression?.name === "CallExpression" ? edit("removed-call", node, ";") : null;
}

/** A number goes up by one. One in a type is left alone: it changes nothing that runs. */
function changedNumber(node: SyntaxNode, text: string): Edit | null {
	const value = Number(text.replaceAll("_", ""));
	return node.parent?.name !== "LiteralType" && Number.isFinite(value) ? edit("changed-constant", node, String(value + 1)) : null;
}

function changedBoolean(node: SyntaxNode, text: string): Edit | null {
	return node.parent?.name === "LiteralType" ? null : edit("changed-constant", node, text === "true" ? "false" : "true");
}

const SCRIPT_EDITS: Record<string, (node: SyntaxNode, text: string, source: string) => Edit | null> = {
	CompareOp: flippedOperator,
	LogicOp: flippedOperator,
	IfStatement: (node, _text, source) => negatedCondition(node, source),
	ExpressionStatement: removedCall,
	Number: changedNumber,
	BooleanLiteral: changedBoolean,
};

const STYLE_EDITS: typeof SCRIPT_EDITS = {
	RuleSet: node => edit("dropped-style-rule", node, ""),
};

function grammarOf(path: string): { parser: Parser; edits: typeof SCRIPT_EDITS } {
	if (path.endsWith(".css")) return { parser: css, edits: STYLE_EDITS };
	return { parser: javascript.configure({ dialect: path.endsWith(".tsx") ? "ts jsx" : "ts" }), edits: SCRIPT_EDITS };
}

function errorsIn(parser: Parser, source: string): number {
	let errors = 0;
	parser.parse(source).iterate({ enter: node => { if (node.type.isError) errors += 1; } });
	return errors;
}

/** Whether planting this bug adds no syntax error to its file. Checked for the bugs sampled only: a parse for every candidate takes minutes. */
export function keepsSyntax(source: string, mutant: Mutant): boolean {
	const { parser } = grammarOf(mutant.path);
	return errorsIn(parser, planted(source, [mutant])) <= errorsIn(parser, source);
}

function mutantOf(path: string, source: string, place: [number, number], change: Edit): Mutant {
	const [line, column] = place;
	return { ...change, line, column, id: `${path}:${line}:${column}:${change.kind}`, path, original: source.slice(change.from, change.to) };
}

/** Every bug that can be planted in one file. */
export function mutantsOf(path: string, source: string): Mutant[] {
	const { parser, edits } = grammarOf(path);
	const found: Edit[] = [];
	parser.parse(source).iterate({
		enter: reference => {
			if (!Object.hasOwn(edits, reference.name)) return;
			const change = edits[reference.name]!(reference.node, source.slice(reference.from, reference.to), source);
			if (change !== null) found.push(change);
		},
	});
	const placeOf = positions(source);
	return found.map(change => mutantOf(path, source, placeOf(change.from), change));
}

/** The source with these bugs of its file in it. Bugs that overlap cannot be planted together. */
export function planted(source: string, mutants: Mutant[]): string {
	let result = source;
	let end = source.length;
	for (const mutant of [...mutants].sort((a, b) => b.from - a.from)) {
		if (mutant.to > end) throw new Error(`Two planted bugs overlap in ${mutant.path}`);
		result = result.slice(0, mutant.from) + mutant.replacement + result.slice(mutant.to);
		end = mutant.from;
	}
	return result;
}

/** A part's sample of `count` bugs that `keeps` accepts, taking the kinds in turn so that no kind crowds out the others. */
export function sample(mutants: Mutant[], part: Part, seed: string, count: number, keeps: (mutant: Mutant) => boolean = () => true): Mutant[] {
	const kinds = new Map<Kind, Mutant[]>();
	const mine = mutants.filter(mutant => inPart(mutant.id, part, seed));
	const keyed = mine.map(mutant => [seededOrder(seed, mutant.id), mutant] as const).sort((a, b) => a[0].localeCompare(b[0]));
	for (const [, mutant] of keyed) {
		if (!kinds.has(mutant.kind)) kinds.set(mutant.kind, []);
		kinds.get(mutant.kind)!.push(mutant);
	}
	const queues = [...kinds.keys()].sort().map(kind => kinds.get(kind)!.reverse());
	const next = (queue: Mutant[]) => {
		let mutant = queue.pop();
		while (mutant !== undefined && !keeps(mutant)) mutant = queue.pop();
		return mutant;
	};
	const taken: Mutant[] = [];
	while (taken.length < count && queues.some(queue => queue.length > 0)) {
		for (const queue of queues) {
			const mutant = taken.length < count ? next(queue) : undefined;
			if (mutant !== undefined) taken.push(mutant);
		}
	}
	return taken;
}

/** Bugs to plant together: at most `size` in a group, and in a group no two in one file. */
export function groupsOf(mutants: Mutant[], size: number): Mutant[][] {
	const groups: Mutant[][] = [];
	for (const mutant of mutants) {
		const group = groups.find(group => group.length < size && group.every(other => other.path !== mutant.path));
		if (group) group.push(mutant);
		else groups.push([mutant]);
	}
	return groups;
}
