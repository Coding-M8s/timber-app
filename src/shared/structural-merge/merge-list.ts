/** Puts two edits of one list together, entry by entry. Pure. */

import { matchEntries, type Matches } from "./match";
import { checkBesideRemoved, checkPlace, checkShorthands, type Touched } from "./merge-conflicts";
import type { Merge, MergeUnits } from "./merge-context";
import { withHeadings } from "./merge-headings";
import { followGrown } from "./merge-grown";
import { guardsFree } from "./merge-guards";
import { larger } from "./merge-held";
import { additions, frameOrder } from "./merge-order";
import { checkReplaced } from "./merge-replaced";
import { finishEntries, mergeTail, separatorOf, type Placed, type Sides } from "./merge-spacing";
import { printList, printUnit, type Entry, type List, type Unit } from "./outline";
import { mergeSpace, mergeText, refuse } from "./refusal";

/** A side of a list and which base entry each of its entries is. */
interface Side {
	list: List;
	matches: Matches;
	/** Where each base entry that the side still has stands in it. */
	at: Map<number, number>;
}

interface Run {
	merge: Merge;
	units: MergeUnits;
	sides: Sides;
	ours: Side;
	theirs: Side;
}

function sideOf(base: List, list: List): Side {
	const matches = matchEntries(base.entries, list.entries);
	const at = new Map<number, number>();
	matches.forEach((match, index) => {
		if (match !== null) at.set(match, index);
	});
	return { list, matches, at };
}

const sameContent = (one: Entry, other: Entry) =>
	printUnit(one.unit) === printUnit(other.unit) && one.comment.trim() === other.comment.trim() && one.after.trim() === other.after.trim();

/** The space of an entry both sides have, and whether only first entries have it. */
function spaceOf(run: Run, index: number): { space: string; atStart: boolean } {
	const [mine, other] = [run.ours.at.get(index)!, run.theirs.at.get(index)!];
	const found = [[index, run.sides.base], [mine, run.sides.ours], [other, run.sides.theirs]] as const;
	const [base, ours, theirs] = found.map(([at, list]) => list.entries[at]!.space);
	const space = mergeSpace(base!, ours!, theirs!);
	return { space, atStart: found.every(([at, list]) => list.entries[at]!.space !== space || at === 0) };
}

/** One entry both sides have, with what each changed in it. */
function mergeEntry(run: Run, index: number): Placed {
	const base = run.sides.base.entries[index]!;
	const ours = run.sides.ours.entries[run.ours.at.get(index)!]!;
	const theirs = run.sides.theirs.entries[run.theirs.at.get(index)!]!;
	if (!sameContent(base, ours) && sameContent(ours, theirs)) run.merge.rules.push(`Both sides made the same change to ${base.label}.`);
	const { space, atStart } = spaceOf(run, index);
	// A test one side renamed goes by its new title.
	const titled = ours.key === base.key ? theirs : ours;
	const entry: Entry = {
		...ours,
		key: titled.key,
		label: titled.label,
		space,
		comment: mergeText(base.comment, ours.comment, theirs.comment, `the comment above ${base.label}`),
		separator: ours.separator.trim() === "" ? theirs.separator : ours.separator,
		unit: run.units(base.unit, ours.unit, theirs.unit, { label: base.label, line: base.line, kind: base.kind }, run.merge),
		after: mergeText(base.after, ours.after, theirs.after, `the comment behind ${base.label}`),
		independent: ours.independent && theirs.independent,
	};
	return { entry, atStart };
}

/** The base entries left after both sides' removals; removing what the other side changed is refused. */
function survivorsOf(run: Run): Map<number, Placed> {
	const left = new Map<number, Placed>();
	run.sides.base.entries.forEach((base, index) => {
		const [mine, other] = [run.ours.at.get(index), run.theirs.at.get(index)];
		if (mine !== undefined && other !== undefined) {
			left.set(index, mergeEntry(run, index));
			return;
		}
		if (mine === undefined && other === undefined) {
			run.merge.rules.push(`Both sides removed ${base.label} from ${run.sides.base.name}.`);
			return;
		}
		const kept = mine === undefined ? run.sides.theirs.entries[other!]! : run.sides.ours.entries[mine]!;
		if (!sameContent(base, kept)) refuse(`One side removed or renamed ${base.label} in ${run.sides.base.name}, which the other side changed.`);
	});
	return left;
}

/** The one list of a unit, when it has exactly one, and the text around it. */
function onlyList(unit: Unit): { list: List; around: string } | null {
	const lists = unit.parts.filter((part): part is List => typeof part !== "string");
	if (lists.length !== 1) return null;
	return { list: lists[0]!, around: unit.parts.map(part => typeof part === "string" ? part : "\0").join("") };
}

/** Two new imports of one source as one, with the names of both, or null when they differ in more than names. */
function mergeImports(run: Run, ours: Entry, theirs: Entry): Entry | null {
	if (!ours.key?.startsWith("import ") || ours.comment.trim() !== theirs.comment.trim() || ours.after.trim() !== theirs.after.trim()) return null;
	const [mine, other] = [onlyList(ours.unit), onlyList(theirs.unit)];
	if (!mine || !other || mine.around !== other.around || mine.list.name !== other.list.name) return null;
	const list = mergeList({ ...mine.list, entries: [], tail: "" }, mine.list, { ...other.list, tail: mine.list.tail }, run.merge, run.units);
	return { ...ours, unit: { parts: ours.unit.parts.map(part => typeof part === "string" ? part : list) } };
}

interface Added {
	ours: Map<number, number[]>;
	theirs: Map<number, number[]>;
	/** Entries of ours that now hold what both added, by their index. */
	replaced: Map<number, Entry>;
	/** Entries theirs added that ours added too, with ours' index of each. */
	twice: Map<number, number>;
}

/** Where ours added the entry theirs added: by its name, or for one without a name, by its content. */
function twinOf(run: Run, added: Added, entry: Entry): { index: number; place: number } | null {
	const same = (mine: Entry) => entry.key === null ? sameContent(mine, entry) : mine.key === entry.key && mine.kind === entry.kind;
	const taken = new Set(added.twice.values());
	for (const [place, indexes] of added.ours) {
		const index = indexes.find(at => !taken.has(at) && same(run.sides.ours.entries[at]!));
		if (index !== undefined) return { index, place };
	}
	return null;
}

const wholeOf = (entry: Entry) => `${entry.comment}${printUnit(entry.unit)}${entry.after}`;

/** The one entry for what both added under one name in two ways: both imports' names, or the one that holds the other. */
function bothWays(run: Run, mine: Entry, other: Entry): Entry {
	const imports = mergeImports(run, mine, other);
	if (imports) {
		run.merge.rules.push(`Merged the names both sides added in ${other.label}.`);
		return imports;
	}
	const held = larger(wholeOf(mine), wholeOf(other), 1, !run.merge.prose) ?? refuse(`Both sides added ${other.label} to ${run.sides.base.name} with different content.`);
	run.merge.rules.push(`Both sides added ${other.label}; ${held === "one" ? "ours" : "theirs"} holds all of the other, so it is taken.`);
	return held === "one" ? mine : { ...other, space: mine.space };
}

/** Ours' index of the new entry of theirs, when ours added it too, so that it stands once. */
function addedByBoth(run: Run, added: Added, entry: Entry, behind: number): number | null {
	const twin = twinOf(run, added, entry);
	if (!twin) return null;
	const mine = run.sides.ours.entries[twin.index]!;
	if (!sameContent(mine, entry)) {
		added.replaced.set(twin.index, bothWays(run, mine, entry));
		return twin.index;
	}
	if (entry.key === null && twin.place !== behind) refuse(`Both sides added ${entry.label} to ${run.sides.base.name}, in different places.`);
	run.merge.rules.push(`Both sides added ${entry.label} to ${run.sides.base.name}, so it is there once.`);
	return twin.index;
}

function additionsOf(run: Run, survivors: ReadonlySet<number>): Added {
	const added: Added = { ours: additions(run.ours.matches, survivors), theirs: additions(run.theirs.matches, survivors), replaced: new Map(), twice: new Map() };
	for (const [behind, indexes] of added.theirs) {
		for (const index of indexes) {
			const mine = addedByBoth(run, added, run.sides.theirs.entries[index]!, behind);
			if (mine !== null) added.twice.set(index, mine);
		}
	}
	return added;
}

/**
 * Ours' new entries at a place and then theirs'. One that both added there
 * stands once, behind what either side put in front of it.
 */
function woven(added: Added, ours: readonly number[], theirs: readonly number[]): { side: "ours" | "theirs"; index: number }[] {
	const found: { side: "ours" | "theirs"; index: number }[] = [];
	let done = 0;
	let waiting: typeof found = [];
	const mine = (to: number) => {
		for (; done < to; done++) found.push({ side: "ours", index: ours[done]! });
	};
	for (const index of theirs) {
		const same = added.twice.get(index);
		if (same === undefined) {
			waiting.push({ side: "theirs", index });
			continue;
		}
		const at = ours.indexOf(same);
		if (at < done) continue;
		mine(at);
		found.push(...waiting);
		waiting = [];
		mine(at + 1);
	}
	mine(ours.length);
	return [...found, ...waiting];
}

/** What only one side added at each place must not answer what the other side added there. */
function checkPlaces(run: Run, added: Added, left: ReadonlySet<number>): void {
	const twins = new Set(added.twice.values());
	const removals = { base: run.sides.base, ours: run.ours.at, theirs: run.theirs.at, left };
	const put = (indexes: readonly number[], entries: readonly Entry[], twice: (index: number) => boolean) =>
		({ any: indexes.length > 0, own: indexes.filter(index => !twice(index)).map(index => entries[index]!) });
	for (const behind of new Set([...added.ours.keys(), ...added.theirs.keys()])) {
		const mine = put(added.ours.get(behind) ?? [], run.sides.ours.entries, index => twins.has(index));
		const other = put(added.theirs.get(behind) ?? [], run.sides.theirs.entries, index => added.twice.has(index));
		checkReplaced(removals, behind, mine, other);
	}
}

/** Whether a side took out an entry of base that stood at this place. */
function removedAt(run: Run, side: Side, behind: number): boolean {
	const theOther = side === run.ours ? run.theirs : run.ours;
	for (let index = behind + 1; index < run.sides.base.entries.length; index++) {
		if (side.at.has(index) && theOther.at.has(index)) return false;
		if (!side.at.has(index)) return true;
	}
	return false;
}

/**
 * Whether theirs' new entries go first: where one of ours was made to hold a
 * moved list, which may use theirs', and where theirs put guards in place of
 * others and ours only added, so that the addition stands behind them.
 */
function theirsFirst(run: Run, added: Added, behind: number, mine: readonly Entry[], own: readonly Entry[]): boolean {
	if (added.twice.size > 0) return false;
	if (mine.some(entry => entry.key !== null && entry.key === run.merge.made)) return true;
	return !removedAt(run, run.ours, behind) && removedAt(run, run.theirs, behind) && guardsFree(mine, own);
}

/**
 * How many of the keeper's new entries at this place stand in front of what the
 * other side took out there, when the rest stand behind all of it: the other
 * side's new entries stand where it took out, between the two. Null when the
 * keeper took something out there too, or has a new entry amid what was taken.
 */
function aheadOfRemoved(run: Run, keeper: Side, behind: number, added: readonly number[]): number | null {
	const remover = keeper === run.ours ? run.theirs : run.ours;
	const kept: number[] = [];
	for (let index = behind + 1; index < run.sides.base.entries.length && !(keeper.at.has(index) && remover.at.has(index)); index++) {
		const at = keeper.at.get(index);
		if (at === undefined) return null;
		kept.push(at);
	}
	if (kept.length === 0) return null;
	const [first, last] = [Math.min(...kept), Math.max(...kept)];
	if (added.some(index => index > first && index < last)) return null;
	return added.filter(index => index < first).length;
}

type Woven = ReturnType<typeof woven>;

/**
 * The order of both sides' new entries at a place where one side took entries
 * out and the other kept them: the remover's stand where it took out, between
 * what the keeper put in front of those entries and what it put behind them.
 * Null where that does not say more than "ours first".
 */
function aroundRemoved(run: Run, behind: number, found: Woven, ours: readonly number[], theirs: readonly number[]): { order: Woven; said: string } | null {
	const [mine, other] = [found.filter(one => one.side === "ours"), found.filter(one => one.side === "theirs")];
	const oursAhead = aheadOfRemoved(run, run.ours, behind, ours);
	if (oursAhead !== null && oursAhead < mine.length) {
		return { order: [...mine.slice(0, oursAhead), ...other, ...mine.slice(oursAhead)], said: "theirs where it took entries out" };
	}
	const theirsAhead = aheadOfRemoved(run, run.theirs, behind, theirs);
	if (theirsAhead !== null && theirsAhead > 0) {
		return { order: [...other.slice(0, theirsAhead), ...mine, ...other.slice(theirsAhead)], said: "ours where it took entries out" };
	}
	return null;
}

/** The order of what each side added alone at one place, and how the rule names it. */
function orderOf(run: Run, added: Added, behind: number, found: Woven, [ours, theirs]: readonly (readonly number[])[], turned: boolean, [mine, own]: [string, string]): { order: Woven; said: string } {
	if (turned) return { order: [...found.filter(one => one.side === "theirs"), ...found.filter(one => one.side === "ours")], said: `theirs first: ${own}, then ${mine}` };
	const around = added.twice.size > 0 ? null : aroundRemoved(run, behind, found, ours!, theirs!);
	if (around) return { order: around.order, said: `${around.said}: ${mine}, and ${own}` };
	return { order: found, said: `ours first: ${mine}, then ${own}` };
}

/** Both sides' new entries at one place, ours first unless theirs have to be. */
function runAt(run: Run, added: Added, behind: number): Placed[] {
	const [ours, theirs] = [added.ours.get(behind) ?? [], added.theirs.get(behind) ?? []];
	// What both added is not in question; only what each added alone must stand together.
	const shared = new Set(added.twice.values());
	const own = theirs.filter(index => !added.twice.has(index)).map(index => run.sides.theirs.entries[index]!);
	const mine = ours.filter(index => !shared.has(index)).map(index => run.sides.ours.entries[index]!);
	let found = woven(added, ours, theirs);
	if (mine.length > 0 && own.length > 0) {
		checkPlace(run.sides.base, mine, own, run.merge.body, run.merge.made);
		const said = [mine, own].map(entries => entries.map(entry => entry.label).join(", ")) as [string, string];
		const ordered = orderOf(run, added, behind, found, [ours, theirs], theirsFirst(run, added, behind, mine, own), said);
		found = ordered.order;
		run.merge.rules.push(`Kept both additions to ${run.sides.base.name}, ${ordered.said}.`);
	}
	return found.map((one, at) => placedAt(run, added, one, found[at - 1], behind));
}

/**
 * A new entry where the merge puts it. One that stood right under a comment
 * carried to it, and now stands behind something else, takes the space that was
 * behind what its side added there, or else the usual space of the list.
 */
function placedAt(run: Run, added: Added, { side, index }: Source, before: Source | undefined, behind: number): Placed {
	const own = run[side];
	const entry = (side === "ours" ? added.replaced.get(index) : undefined) ?? run.sides[side].entries[index]!;
	const under = run.sides[side].entries[index - 1]?.kind === "Comment";
	const stays = before ? before.side === side && before.index === index - 1 : own.matches[index - 1] === behind;
	if (!under || stays) return { entry, atStart: index === 0 };
	const next = own.matches.findIndex((match, place) => place > index && match !== null);
	return next < 0 ? { entry, atStart: true } : { entry: { ...entry, space: run.sides[side].entries[next]!.space }, atStart: false };
}

type Source = ReturnType<typeof woven>[number];

function touchedBy(run: Run, side: Side): Touched[] {
	return side.list.entries.flatMap((entry, index): Touched[] => {
		const match = side.matches[index]!;
		if (match === null) return [{ entry, added: true }];
		return sameContent(run.sides.base.entries[match]!, entry) ? [] : [{ entry, added: false }];
	});
}

/** Everything that makes keeping both sides' changes unsafe for this list as a whole. */
function checkList(run: Run, added: Added, reordered: boolean): void {
	const list = run.sides.base;
	checkShorthands(list, touchedBy(run, run.ours), touchedBy(run, run.theirs));
	checkBesideRemoved(list, run.ours.list.entries, run.ours.matches, new Set(run.theirs.at.keys()), list.entries);
	checkBesideRemoved(list, run.theirs.list.entries, run.theirs.matches, new Set(run.ours.at.keys()), list.entries);
	if (!reordered || list.order === "free") return;
	const sides = [[added.ours, run.sides.ours], [added.theirs, run.sides.theirs]] as const;
	const dependent = sides.some(([places, side]) => [...places.values()].flat().some(index => !side.entries[index]!.independent));
	if (dependent) refuse(`One side reordered ${list.name} and there are new entries whose place may matter.`);
}

export function mergeList(baseList: List, oursList: List, theirsList: List, merge: Merge, units: MergeUnits): List {
	const [before, mine, other] = [printList(baseList), printList(oursList), printList(theirsList)];
	if (mine === before) return theirsList;
	if (other === before || mine === other) return oursList;
	const [base, ours, theirs] = [withHeadings(baseList), withHeadings(oursList), withHeadings(theirsList)];
	merge.touched.push(base.name);
	const run: Run = { merge, units, sides: { base, ours, theirs }, ours: sideOf(base, ours), theirs: sideOf(base, theirs) };
	followGrown(base, run.ours, run.theirs);
	const survivors = survivorsOf(run);
	const left = new Set(survivors.keys());
	const frame = frameOrder(run.ours.matches, run.theirs.matches, left, base.name);
	const added = additionsOf(run, left);
	checkPlaces(run, added, left);
	checkList(run, added, frame.reordered);
	const placed = [...runAt(run, added, -1), ...frame.order.flatMap(index => [survivors.get(index)!, ...runAt(run, added, index)])];
	return { ...base, separator: separatorOf(run.sides), entries: finishEntries(placed, run.sides), tail: mergeTail(run.sides) };
}
