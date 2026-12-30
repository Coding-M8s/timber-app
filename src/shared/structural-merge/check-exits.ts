/**
 * A way out of a block, added by one side where the other added something too,
 * would skip or be skipped by it, whichever stands first. Pure.
 */

import { codeParser } from "./code";
import { leavesBlock } from "./code-exits";
import type { Four, Lists } from "./check-lists";
import { printUnit, type Entry, type List } from "./outline";

const OWN_SCOPE = new Set(["ArrowFunction", "FunctionExpression", "FunctionDeclaration", "MethodDeclaration", "ClassDeclaration", "ClassExpression"]);

function leaves(text: string): boolean {
	let found = false;
	codeParser(true).parse(text).iterate({
		enter: node => {
			if (OWN_SCOPE.has(node.name)) return false;
			found ||= leavesBlock(text, node.node);
			return !found;
		},
	});
	return found;
}

const textsOf = (lists: readonly List[]) => new Set(lists.flatMap(list => list.entries.map(entry => printUnit(entry.unit))));

/** The runs of entries of a list that base did not have. */
function newRuns(list: List, base: ReadonlySet<string>): Entry[][] {
	const runs: Entry[][] = [[]];
	for (const entry of list.entries) {
		if (base.has(printUnit(entry.unit))) runs.push([]);
		else runs.at(-1)!.push(entry);
	}
	return runs.filter(run => run.length > 1);
}

const entriesOf = (lists: readonly List[]) => lists.flatMap(list => list.entries);

/** A case that ends by itself, and a declaration, stand anywhere. */
const exits = (entry: Entry) => !entry.independent && leaves(printUnit(entry.unit));

const sameExit = (entry: Entry) => `${entry.independent ? 1 : 0}${printUnit(entry.unit)}`;

/** The entries of one that the other has not, one for one: what both have adds as much to either count. */
function beyond(one: readonly Entry[], other: readonly Entry[]): Entry[] {
	const left = new Map<string, number>();
	for (const entry of other) left.set(sameExit(entry), (left.get(sameExit(entry)) ?? 0) + 1);
	return one.filter(entry => {
		const count = left.get(sameExit(entry)) ?? 0;
		if (count > 0) left.set(sameExit(entry), count - 1);
		return count === 0;
	});
}

/** Whether a side has more ways out than base, parsing only what differs. */
function moreExits(side: readonly Entry[], base: readonly Entry[]): boolean {
	const added = beyond(side, base).filter(exits).length;
	return added > 0 && added > beyond(base, side).filter(exits).length;
}

const GUARD = /^if\s*\([\s\S]*\)\s*\{?\s*return\b\s*(true|false|null|undefined|-?\d[\d_.]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')?\s*;?\s*\}?$/;

/** What a guard reads: every name it says as a value, not one it only calls. */
function readBy(text: string): string[] {
	const found: string[] = [];
	codeParser(true).parse(text).iterate({
		enter: ({ name, from, node }) => {
			const called = node.parent?.name === "CallExpression" && node.parent.firstChild?.from === from;
			const shorthand = name === "PropertyDefinition" && node.parent?.firstChild?.from === from && node.parent.lastChild?.to === node.to;
			const said = text.slice(from, node.to);
			if ((name === "this" || shorthand || (name === "VariableName" && !called)) && !/^(?:undefined|NaN|Infinity)$/.test(said)) found.push(said);
		},
	});
	return found;
}

/**
 * Guards that give one and the same answer: whichever stands first, that is what
 * comes out, unless one of a side reads what one of the other reads, and so may
 * be what keeps it from failing.
 */
function sameGuards(run: readonly Entry[], [mine, other]: readonly ReadonlySet<string>[]): boolean {
	const found = run.map(entry => GUARD.exec(printUnit(entry.unit).trim()));
	if (!found.every(one => one !== null && one[1] === found[0]![1] && !/\belse\b/.test(one[0]))) return false;
	const read = (own: ReadonlySet<string>, not: ReadonlySet<string>) => run.map(entry => printUnit(entry.unit)).filter(text => own.has(text) && !not.has(text)).flatMap(readBy);
	const theirs = new Set(read(other!, mine!));
	return !read(mine!, other!).some(name => theirs.has(name));
}

/** An exit one side added, not merely rewrote, in a run with what only the other side added. */
function mixed(run: readonly Entry[], sides: readonly (readonly List[])[], texts: readonly ReadonlySet<string>[]): Entry | null {
	const [base, ...changed] = sides.map(entriesOf);
	for (const [at, side] of changed.entries()) {
		const [own, other] = [texts[at]!, texts[1 - at]!];
		if (changed[1 - at]!.length <= base!.length) continue;
		if (!run.some(entry => other.has(printUnit(entry.unit)) && !own.has(printUnit(entry.unit)))) continue;
		const found = run.find(entry => own.has(printUnit(entry.unit)) && !other.has(printUnit(entry.unit)) && exits(entry));
		if (found && moreExits(side, base!)) return found;
	}
	return null;
}

/** The first run in the lists with an exit beside what the other side added, guards of one answer apart. */
function exitIn(lists: readonly List[], sides: readonly (readonly List[])[]): { list: List; entry: Entry } | null {
	const statements = lists.filter(one => one.order === "statements");
	if (statements.length === 0) return null;
	const was = textsOf(sides[0]!);
	const runs = statements.flatMap(list => newRuns(list, was).map(run => ({ list, run })));
	if (runs.length === 0) return null;
	const texts = [textsOf(sides[1]!), textsOf(sides[2]!)];
	for (const { list, run } of runs) {
		const entry = mixed(run, sides, texts);
		if (entry && !sameGuards(run, texts)) return { list, entry };
	}
	return null;
}

export function exitBesideAddition([base, ours, theirs, merged]: Four<Lists>): string | null {
	for (const [path, lists] of merged) {
		const exit = exitIn(lists, [base, ours, theirs].map(file => file.get(path) ?? []));
		if (exit) return `The merge would put a way out of ${exit.list.name} beside what the other side added: ${exit.entry.label}.`;
	}
	return null;
}
