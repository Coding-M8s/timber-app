/**
 * Whether two statements may run in either order without one changing what the
 * other does, as far as their own words say: no name the other declares or
 * assigns, no way out of the block, nothing both work on, no awaited work beside
 * an act, and no expectation about what the other acts on. Two statements
 * that are only there to act, as two calls are, may tell their order in ways
 * their words do not show, so they are never free. A declaration that calls
 * something for its value is, unless the two call or pass on the same. Pure.
 */

import type { SyntaxNode } from "@lezer/common";
import { codeParser } from "./code";
import { leavesBlock } from "./code-exits";
import { printUnit, type Entry } from "./outline";

interface Facts {
	mentions: Set<string>;
	/** Names it declares or assigns. */
	binds: Set<string>;
	/** Objects it calls a method on or assigns into. */
	works: Set<string>;
	/** Objects it assigns into, deletes from, or fills. */
	writes: Set<string>;
	/** Names it hands to a call, each a whole argument. */
	passes: Set<string>;
	/** Functions it calls by their own name. */
	calls: Set<string>;
	/** Whether it may leave the block it stands in. */
	leaves: boolean;
	/** Whether it does more than expect something. */
	acts: boolean;
	/** Whether acting is all it is for: it names no value and expects nothing. */
	bare: boolean;
	awaits: boolean;
	/** Whether it hands a value out of a generator and waits to be asked for more. */
	yields: boolean;
	expects: boolean;
}

const OWN_SCOPE = new Set(["ArrowFunction", "FunctionExpression", "FunctionDeclaration", "MethodDeclaration", "ClassDeclaration", "ClassExpression"]);

interface Read {
	text: string;
	facts: Facts;
}

const said = (read: Read, node: SyntaxNode) => read.text.slice(node.from, node.to);

const CHAIN = new Set(["MemberExpression", "CallExpression", "TaggedTemplateExpression", "InstantiationExpression", "NonNullExpression", "ParenthesizedExpression"]);

/** The object at the start of a chain of members and calls, or null when it is made on the spot. */
function rootOf(read: Read, node: SyntaxNode): string | null {
	let at: SyntaxNode | null = node;
	while (at && CHAIN.has(at.name)) {
		at = at.name === "ParenthesizedExpression" ? at.firstChild?.nextSibling ?? null : at.firstChild;
	}
	return at ? said(read, at) : null;
}

const isName = (node: SyntaxNode) => node.name === "VariableName" || node.name === "this";

/** Calls that change their first argument, not the object they are called on. */
const FILLS = /^(?:Object\.(?:assign|defineProperty|defineProperties|setPrototypeOf|freeze)|Reflect\.(?:set|defineProperty|deleteProperty))$/;

/** What a call is handed: its arguments, or what stands in the placeholders of a tagged template. */
function givenTo(call: SyntaxNode): SyntaxNode[] {
	const holders = [...call.getChildren("ArgList"), ...call.getChild("TemplateString")?.getChildren("Interpolation") ?? []];
	return holders.flatMap(holder => {
		const given: SyntaxNode[] = [];
		for (let child = holder.firstChild; child; child = child.nextSibling) if (!/^(?:[(),]|Interpolation(?:Start|End))$/.test(child.name)) given.push(child);
		return given;
	});
}

function noteArguments(read: Read, call: SyntaxNode, callee: string): void {
	const given = givenTo(call);
	for (const one of given) if (isName(one)) read.facts.passes.add(said(read, one));
	const filled = FILLS.test(callee) && given[0] ? rootOf(read, given[0]) : null;
	if (filled !== null) read.facts.writes.add(filled);
}

function noteCall(read: Read, call: SyntaxNode, inside: boolean): void {
	const first = call.firstChild;
	const callee = first?.name === "InstantiationExpression" ? first.firstChild : first;
	if (!callee) return;
	const root = rootOf(read, callee);
	if (root === "expect") {
		read.facts.expects = true;
		return;
	}
	read.facts.acts = true;
	if (callee.name === "VariableName" && !inside) read.facts.calls.add(said(read, callee));
	if (callee.name === "MemberExpression" && root !== null && root !== "Object" && root !== "Reflect") read.facts.works.add(root);
	if (!inside) noteArguments(read, call, said(read, callee));
}

/** Every name a destructuring assignment writes. */
function namesIn(read: Read, node: SyntaxNode): string[] {
	const found = isName(node) || node.name === "VariableDefinition" ? [said(read, node)] : [];
	for (let child = node.firstChild; child; child = child.nextSibling) found.push(...namesIn(read, child));
	return found;
}

function noteChange(read: Read, target: SyntaxNode | null): void {
	if (!target) return;
	read.facts.acts = true;
	if (/^(?:Array|Object)/.test(target.name)) {
		for (const name of namesIn(read, target)) read.facts.binds.add(name);
		return;
	}
	const root = rootOf(read, target);
	if (root === null) return;
	if (target.name === "VariableName") read.facts.binds.add(root);
	else {
		read.facts.works.add(root);
		read.facts.writes.add(root);
	}
}

/** What calls something: a tagged template calls its tag. */
const CALLS = new Set(["CallExpression", "NewExpression", "TaggedTemplateExpression"]);

const AWAITING = /^(?:await\b|for\s+await\b)/;

/** What changes something: a call, an assignment, a delete, or a step up or down. */
function noteEffect(read: Read, node: SyntaxNode, inside: boolean): void {
	const { name } = node;
	if (CALLS.has(name)) noteCall(read, node, inside);
	// Loading a module runs it.
	if (name === "DynamicImport") read.facts.acts = true;
	if (name === "AssignmentExpression" || name === "PostfixExpression") noteChange(read, node.firstChild);
	if (name === "UnaryExpression" && /^(delete\b|\+\+|--)/.test(said(read, node))) noteChange(read, node.lastChild);
}

function noteNode(read: Read, node: SyntaxNode, inside: boolean): void {
	const { name } = node;
	if (isName(node)) read.facts.mentions.add(said(read, node));
	if (name === "VariableDefinition" && !inside) read.facts.binds.add(said(read, node));
	noteEffect(read, node, inside);
	if (inside) return;
	if (leavesBlock(read.text, node)) read.facts.leaves = true;
	if (name === "YieldExpression") read.facts.yields = true;
	if (name !== "Script" && name !== "Block" && AWAITING.test(said(read, node))) read.facts.awaits = true;
}

function walk(read: Read, node: SyntaxNode, inside: boolean): void {
	noteNode(read, node, inside);
	const within = inside || OWN_SCOPE.has(node.name);
	for (let child = node.firstChild; child; child = child.nextSibling) walk(read, child, within);
}

const nothing = (): Facts => ({ mentions: new Set(), binds: new Set(), works: new Set(), writes: new Set(), passes: new Set(), calls: new Set(), leaves: false, acts: false, bare: false, awaits: false, yields: false, expects: false });

/** A declaration that runs nothing where it stands. */
const DECLARING = /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function|class|interface|type|enum)\b/;

/** A declaration of values, which may call something to get them. */
const NAMING = /^(?:export\s+)?(?:const|let|var|using|await\s+using)\b/;

function factsOf(entry: Entry): Facts | null {
	// An import runs a module, which its words say nothing of.
	if (entry.kind === "Import" || entry.kind === "Effect") return null;
	// A test is only registered where it stands.
	if (entry.kind === "Test") return nothing();
	const text = printUnit(entry.unit);
	const tree = codeParser(true).parse(text);
	const read: Read = { text, facts: nothing() };
	let broken = false;
	tree.iterate({ enter: node => void (broken ||= node.type.isError) });
	if (broken) return null;
	walk(read, tree.topNode, false);
	if (!DECLARING.test(text.trimStart())) {
		read.facts.bare = read.facts.acts && !read.facts.expects && !NAMING.test(text.trimStart());
		return read.facts;
	}
	return { ...nothing(), mentions: read.facts.mentions, binds: read.facts.binds };
}

const meet = (one: ReadonlySet<string>, other: ReadonlySet<string>) => [...one].some(name => other.has(name));

/** An expectation beside something done to what it is about says how things stand before or after. */
const watches = (one: Facts, other: Facts) => one.expects && !other.expects && other.acts && meet(one.mentions, new Set([...other.works, ...other.binds, ...other.mentions]));

/** Whether what one changes is what the other reads, writes, or is handed. */
const touches = (one: Facts, other: Facts) => meet(one.binds, other.mentions) || meet(one.writes, other.mentions) || meet(one.works, other.passes) || watches(one, other);

/** Two effects that are handed the same thing, or call the same function, may tell their order. */
const ordered = (one: Facts, other: Facts) => !(one.expects && other.expects) && one.acts && other.acts && (meet(one.passes, other.passes) || meet(one.calls, other.calls));

const pauses = (facts: Facts) => facts.awaits || facts.yields;

/** Other code runs while one waits, so what the other does before or after it can be told apart. */
const pausesBeside = (one: Facts, other: Facts) => pauses(one) && (other.acts || pauses(other));

function apart(one: Facts, other: Facts): boolean {
	if (one.leaves || other.leaves) return false;
	if (meet(one.binds, other.binds) || meet(one.works, other.works) || touches(one, other) || touches(other, one)) return false;
	return !pausesBeside(one, other) && !pausesBeside(other, one) && !(one.bare && other.bare) && !ordered(one, other);
}

/** Whether no statement of one list can disturb one of the other. */
export function undisturbed(ours: readonly Entry[], theirs: readonly Entry[]): boolean {
	const [mine, other] = [ours.map(factsOf), theirs.map(factsOf)];
	return mine.every(one => other.every(two => one !== null && two !== null && apart(one, two)));
}

/** Whether both sides await something, so that which runs first may matter even between declarations. */
export function bothAwait(ours: readonly Entry[], theirs: readonly Entry[]): boolean {
	const awaiting = (entries: readonly Entry[]) => entries.some(entry => entry.kind !== "Case" && factsOf(entry)?.awaits === true);
	return awaiting(ours) && awaiting(theirs);
}
