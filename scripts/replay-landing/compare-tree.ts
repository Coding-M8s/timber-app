// The shape both sides of a comparison are read into (issue 1537): fixed text and lists of siblings. Pure.
// Two files may differ only in how the siblings the two sides added are interleaved.
import { matchLines } from "../../src/mainview/line-match";

export interface Item {
	/** What tells this sibling from the others, the same in every version of the file. */
	name: string;
	node: Node;
	/** What the item sets, for deciding whether two may swap; null when it may never move. */
	touches: readonly string[] | null;
	/** The order of this kind of item means nothing in the language, so one that replaced another counts as added. */
	free?: true;
}

export interface List {
	kind: string;
	items: Item[];
	/** When anything crosses in the list, what one side added next to each other stays together. */
	whole?: true;
}

export interface Node {
	parts: (string | List)[];
}

/** May two items that set these swap places? */
export type Independent = (a: readonly string[], b: readonly string[]) => boolean;

export const always: Independent = () => true;

/** The whole node as one string, with every list in its own order. */
export function keyOf(node: Node): string {
	return node.parts.map(part => typeof part === "string" ? part : `\u0002${part.items.map(item => keyOf(item.node)).join("\u0003")}\u0004`).join("\u0000");
}

/** The names in each list of a version, by where the list is; null where two lists share a place. */
type Names = Map<string, string[] | null>;

/** The lists of a node, each with its place under `at`. */
function placed(node: Node, at: string): [string, List][] {
	const lists = node.parts.filter((part): part is List => typeof part !== "string");
	return lists.map((list, index) => [`${at}/${list.kind}${index}`, list]);
}

/** Where the free items of the list at `place` are kept as a whole: the name, then the text. */
const wholeOf = (place: string) => `${place}\u0000whole`;
const whole = (item: Item) => `${item.name}\u0000${keyOf(item.node)}`;

export function namesOf(node: Node | null, at = "", into: Names = new Map()): Names {
	if (node === null) return into;
	for (const [place, list] of placed(node, at)) {
		into.set(place, into.has(place) ? null : list.items.map(item => item.name));
		if (list.items.some(item => item.free)) into.set(wholeOf(place), list.items.map(whole));
		for (const item of list.items) namesOf(item.node, `${place}/${item.name}`, into);
	}
	return into;
}

export interface Sides {
	base: Names;
	ours: Names;
	theirs: Names;
	independent: Independent;
}

function timesEach(names: string[]): Map<string, number> {
	const times = new Map<string, number>();
	for (const name of names) times.set(name, (times.get(name) ?? 0) + 1);
	return times;
}

/** Whether a name of the side's list took the place of one the side removed. */
type Replaced = (name: string) => boolean;

/** When the lists cannot be aligned for certain: any removal at all makes every name a replacement. */
function anyRemoval(before: string[], after: string[]): Replaced {
	const has = timesEach(after);
	const removed = [...timesEach(before)].some(([name, times]) => (has.get(name) ?? 0) < times);
	return () => removed;
}

/** A name is a replacement when it stands between two names both lists have, where a name of the base's is gone. */
function replacements(before: string[], after: string[]): Replaced {
	const matched = matchLines(before, after);
	const kept = new Set(matched);
	const times = timesEach(before);
	// Which of two same names went cannot be told.
	if (before.some((name, at) => !kept.has(at) && times.get(name)! > 1)) return anyRemoval(before, after);
	const names = new Set<string>();
	let last = -1;
	let waiting: string[] = [];
	// The end of both lists closes the last gap.
	[...matched, before.length].forEach((at, index) => {
		if (at === null) return void waiting.push(after[index]!);
		if (at > last + 1) for (const name of waiting) names.add(name);
		last = at;
		waiting = [];
	});
	return name => names.has(name);
}

/** By the side's list, which is one side's at one place. */
const found = new WeakMap<string[], Replaced>();

function replacedIn(before: string[], after: string[]): Replaced {
	const known = found.get(after) ?? replacements(before, after);
	found.set(after, known);
	return known;
}

/** Whether the name is in the side's list once, and neither in the base's nor in the other side's. */
function newIn(name: string, place: string, side: Names, other: Names, base: Names): boolean {
	const list = side.get(place);
	const before = base.has(place) ? base.get(place) : [];
	if (!list || !before) return false;
	const once = list.filter(each => each === name).length === 1;
	return once && !before.includes(name) && !(other.get(place)?.includes(name) ?? false);
}

/**
 * Whether the side added one more free item of a name the list already had, such as a second import from one
 * module: the name is there once more than in the base, and this text is the only new one of that name.
 */
function oneMore(item: Item, place: string, side: Names, other: Names, base: Names): boolean {
	const count = (names: Names) => names.get(place)?.filter(name => name === item.name).length ?? 0;
	if (count(side) !== count(base) + 1 || count(other) !== count(base)) return false;
	const known = new Set([...base.get(wholeOf(place)) ?? [], ...other.get(wholeOf(place)) ?? []]);
	const fresh = (side.get(wholeOf(place)) ?? []).filter(text => text.startsWith(`${item.name}\u0000`) && !known.has(text));
	return fresh.length === 1 && fresh[0] === whole(item);
}

/** Whether `side` added the item to the list and the other did not, and it replaced nothing there. */
function addedBy(item: Item, place: string, side: Names, other: Names, base: Names): boolean {
	if (!newIn(item.name, place, side, other, base)) return item.free === true && oneMore(item, place, side, other, base);
	return item.free === true || !replacedIn(base.get(place) ?? [], side.get(place)!)(item.name);
}

/** Only an addition of ours and an addition of theirs may change places. */
function mayCross(a: Item, b: Item, place: string, sides: Sides): boolean {
	const { base, ours, theirs, independent } = sides;
	if (a.touches === null || b.touches === null || !independent(a.touches, b.touches)) return false;
	const fromOurs = (item: Item) => addedBy(item, place, ours, theirs, base);
	const fromTheirs = (item: Item) => addedBy(item, place, theirs, ours, base);
	return (fromOurs(a) && fromTheirs(b)) || (fromTheirs(a) && fromOurs(b));
}

/** Whether what each side added next to each other stands next to each other, in that order, among `items`. */
function runsKept(items: Item[], place: string, sides: Sides): boolean {
	const { base, ours, theirs } = sides;
	const at = new Map(items.map((item, index) => [item.name, index]));
	return [[ours, theirs], [theirs, ours]].every(([side, other]) => {
		const list = side!.get(place) ?? [];
		const isNew = (name: string) => newIn(name, place, side!, other!, base);
		return list.every((name, index) => {
			const next = list[index + 1];
			if (next === undefined || !at.has(name) || !at.has(next) || !isNew(name) || !isNew(next)) return true;
			return at.get(next) === at.get(name)! + 1;
		});
	});
}

/** Where each item of `from` is in `to`: the n-th of a name goes with the n-th. Null when one has no partner. */
function partners(from: Item[], to: Item[]): number[] | null {
	if (from.length !== to.length) return null;
	const free = new Map<string, number[]>();
	to.forEach((item, index) => free.set(item.name, [...(free.get(item.name) ?? []), index]));
	const found = from.map(item => free.get(item.name)?.shift());
	return found.every(index => index !== undefined) ? found : null;
}

/** A pair that changed places must be allowed to, as the answer has its two items and as the landed list does. */
function crossingsAllowed(answer: List, landed: List, at: number[], place: string, sides: Sides): boolean {
	let crossed = false;
	const allowed = answer.items.every((item, i) => answer.items.every((other, j) => {
		if (j <= i || at[i]! < at[j]!) return true;
		crossed = true;
		return mayCross(item, other, place, sides) && mayCross(landed.items[at[i]!]!, landed.items[at[j]!]!, place, sides);
	}));
	if (!allowed) return false;
	return !crossed || !answer.whole || (runsKept(answer.items, place, sides) && runsKept(landed.items, place, sides));
}

function sameList(answer: List, landed: List, place: string, sides: Sides): boolean {
	const at = partners(answer.items, landed.items);
	if (at === null || answer.kind !== landed.kind) return false;
	const inside = answer.items.every((item, i) => sameButOrder(item.node, landed.items[at[i]!]!.node, sides, `${place}/${item.name}`));
	return inside && crossingsAllowed(answer, landed, at, place, sides);
}

/** Whether the two differ only in the order of the two sides' additions. */
export function sameButOrder(answer: Node, landed: Node, sides: Sides, at = ""): boolean {
	if (answer.parts.length !== landed.parts.length) return false;
	const places = placed(answer, at);
	let next = 0;
	return answer.parts.every((part, index) => {
		const other = landed.parts[index]!;
		if (typeof part === "string" || typeof other === "string") return part === other;
		return sameList(part, other, places[next++]![0], sides);
	});
}
