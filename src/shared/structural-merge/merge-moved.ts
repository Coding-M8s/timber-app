/**
 * A list one side moved into a new declaration, such as a function body that
 * became the body of a function the old one now calls. The other side's changes
 * of the list are merged into it where it went. Pure.
 */

import type { SyntaxNode } from "@lezer/common";
import { codeParser } from "./code";
import { matchEntries } from "./match";
import type { Merge, MergeUnits } from "./merge-context";
import { mergeList } from "./merge-list";
import { printList, printUnit, type Entry, type List, type Unit } from "./outline";

export interface Three {
	base: Unit;
	ours: Unit;
	theirs: Unit;
}

/** A list of base, the list it became on the side that moved it, and the same list on the other side. */
interface Move {
	from: List;
	to: List;
	/** The key of the new declaration that holds it. */
	made: string;
	other: List;
	movedBy: "ours" | "theirs";
}

const listsOf = (unit: Unit) => unit.parts.filter((part): part is List => typeof part !== "string");

const listOf = (entry: Entry | undefined, what: string) => entry && listsOf(entry.unit).find(list => list.what === what);

const wordsOf = (text: string) => (text.match(/[\p{L}\p{N}_$]+|\S/gu) ?? []).join(" ");

const textOf = (entry: Entry) => wordsOf(entry.comment + printUnit(entry.unit));

/** Every list in the entries, at any depth. */
function deep(entries: readonly Entry[]): List[] {
	return entries.flatMap(entry => listsOf(entry.unit).flatMap(list => [list, ...deep(list.entries)]));
}

/** How many of the list's entries the other holds word for word. */
function held(list: List, other: List): number {
	const there = new Set(other.entries.map(textOf));
	return list.entries.filter(entry => there.has(textOf(entry))).length;
}

/** The names of the parameters of the functions around a list of an entry. */
function parametersAround(entry: Entry, list: List): string {
	let offset = 0;
	for (const part of entry.unit.parts) {
		if (part === list) break;
		offset += typeof part === "string" ? part.length : printList(part).length;
	}
	const text = printUnit(entry.unit);
	const names = new Set<string>();
	for (let node: SyntaxNode | null = codeParser(true).parse(text).resolveInner(offset, 1); node; node = node.parent) {
		const found = node.getChild("ParamList");
		found?.cursor().iterate(at => {
			if (at.name === "VariableDefinition") names.add(text.slice(at.from, at.to));
		});
	}
	return [...names].sort().join(" ");
}

/** The text of an entry around its lists. */
const frameOf = (entry: Entry) => wordsOf(entry.comment + entry.unit.parts.map(part => typeof part === "string" ? part : " § ").join(""));

/**
 * Whether what the other side changed or removed of a list stands where it went
 * as base had it, so that the change has one place to go.
 */
function stands(from: List, to: List, other: List): boolean {
	const [moved, changed] = [matchEntries(from.entries, to.entries), matchEntries(from.entries, other.entries)];
	return from.entries.every((entry, index) => {
		const [there, now] = [to.entries[moved.indexOf(index)], other.entries[changed.indexOf(index)]];
		if (now && textOf(now) === textOf(entry)) return true;
		if (!there) return false;
		if (textOf(there) === textOf(entry)) return true;
		if (!now || frameOf(there) !== frameOf(entry)) return false;
		const [a, b, c] = [entry, there, now].map(one => listsOf(one.unit)) as [List[], List[], List[]];
		return a.length === b.length && a.length === c.length && a.every((list, at) => stands(list, b[at]!, c[at]!));
	});
}

/** The one new list that holds two thirds of the gone one, when no other list holds a third of it. */
function destination(from: List, side: List, matches: readonly (number | null)[]): { entry: Entry; list: List } | null {
	const found = side.entries.flatMap((entry, at) => {
		const list = matches[at] === null ? listOf(entry, from.what) : undefined;
		return list && held(from, list) * 3 >= from.entries.length * 2 ? [{ entry, list }] : [];
	});
	if (found.length !== 1) return null;
	const own = new Set<List>([found[0]!.list, ...deep(found[0]!.list.entries)]);
	const rival = deep(side.entries.filter((_, at) => matches[at] === null)).some(list => !own.has(list) && list.what === from.what && held(from, list) * 3 >= from.entries.length);
	return rival ? null : found[0]!;
}

interface Level { list: List; matches: (number | null)[] }

/** Whether the entry that lost its list names the declaration the list went to. */
const calls = (entry: Entry, made: Entry) => {
	const name = made.key?.split(" ")[1];
	return name !== undefined && new Set<string>(printUnit(entry.unit).match(/[\p{L}\p{N}_$]+/gu)).has(name);
};

/** Whether base's list of an entry went from one side's entry into a new one of that side. */
function moveOf(from: List, base: Entry, side: Level, now: Entry, other: Entry): { to: List; made: string } | null {
	if (from.entries.length < 2 || listOf(now, from.what)) return null;
	const there = listOf(other, from.what);
	const made = there && printList(there) !== printList(from) ? destination(from, side.list, side.matches) : null;
	if (!made || !calls(now, made.entry) || parametersAround(base, from) !== parametersAround(made.entry, made.list)) return null;
	return stands(from, made.list, there!) ? { to: made.list, made: made.entry.key! } : null;
}

function movesOfEntry(entry: Entry, sides: readonly [Level, Level], found: readonly [Entry, Entry]): Move[] {
	return listsOf(entry.unit).flatMap((from): Move[] => (["ours", "theirs"] as const).flatMap((movedBy, at) => {
		const made = moveOf(from, entry, sides[at]!, found[at]!, found[1 - at]!);
		return made ? [{ from, ...made, other: listOf(found[1 - at], from.what)!, movedBy }] : [];
	}));
}

function movesIn(base: Unit, ours: Unit, theirs: Unit): Move[] {
	const [a, b, c] = [base, ours, theirs].map(listsOf) as [List[], List[], List[]];
	if (a.length !== b.length || a.length !== c.length) return [];
	return a.flatMap((list, index) => {
		const sides = [b[index]!, c[index]!].map(side => ({ list: side, matches: matchEntries(list.entries, side.entries) })) as [Level, Level];
		return list.entries.flatMap((entry, at) => {
			const found = sides.map(side => side.list.entries[side.matches.indexOf(at)]);
			if (!found[0] || !found[1]) return [];
			const here = movesOfEntry(entry, sides, found as [Entry, Entry]);
			return here.length > 0 ? here : movesIn(entry.unit, found[0].unit, found[1].unit);
		});
	});
}

/** The unit with one list in it, at any depth, replaced. */
function replaced(unit: Unit, target: List, by: List): Unit {
	let changed = false;
	const parts = unit.parts.map(part => {
		if (typeof part === "string") return part;
		const list = part === target ? by : replacedIn(part, target, by);
		changed ||= list !== part;
		return list;
	});
	return changed ? { parts } : unit;
}

function replacedIn(list: List, target: List, by: List): List {
	const entries = list.entries.map(entry => {
		const unit = replaced(entry.unit, target, by);
		return unit === entry.unit ? entry : { ...entry, unit };
	});
	return entries.some((entry, index) => entry !== list.entries[index]) ? { ...list, entries } : list;
}

/**
 * The three units with each moved list merged where it went, and the other
 * side's copy of it put back as base had it; null when no list moved.
 */
export function movedLists({ base, ours, theirs }: Three, merge: Merge, units: MergeUnits): Three | null {
	const moves = movesIn(base, ours, theirs);
	const sides = { ours, theirs };
	for (const { from, to, other, movedBy } of moves) {
		const [mine, their] = movedBy === "ours" ? [to, other] : [other, to];
		const within = from.what === "statements" ? { ...merge, body: true } : merge;
		const merged = { ...mergeList(from, mine, their, within, units), name: to.name };
		const stayed = movedBy === "ours" ? "theirs" : "ours";
		sides[movedBy] = replaced(sides[movedBy], to, merged);
		sides[stayed] = replaced(sides[stayed], other, from);
		merge.rules.push(`${movedBy === "ours" ? "Ours" : "Theirs"} moved ${from.name} to ${to.name}, so the other side's changes of them are made there.`);
	}
	if (moves.length === 0) return null;
	// The new declaration now uses what the other side added to the list, so that may need to stand before it.
	for (const { made } of moves) merge.made = made;
	return { base, ...sides };
}
