// The shape both sides of a comparison are read into (issue 1537): fixed text and lists of siblings. Pure.
// Two files may differ only in how the siblings the two sides added are interleaved.

export interface Item {
	/** What tells this sibling from the others, the same in every version of the file. */
	name: string;
	node: Node;
	/** What the item sets, for deciding whether two may swap; null when it may never move. */
	touches: readonly string[] | null;
}

export interface List {
	kind: string;
	items: Item[];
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

export function namesOf(node: Node | null, at = "", into: Names = new Map()): Names {
	if (node === null) return into;
	for (const [place, list] of placed(node, at)) {
		into.set(place, into.has(place) ? null : list.items.map(item => item.name));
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

/** Whether `side` added the item to the list and the other did not, and `side` took nothing from the list. */
function addedBy(name: string, place: string, side: Names, other: Names, base: Names): boolean {
	const list = side.get(place);
	const before = base.has(place) ? base.get(place) : [];
	if (!list || !before) return false;
	const once = list.filter(each => each === name).length === 1;
	const elsewhere = before.includes(name) || (other.get(place)?.includes(name) ?? false);
	return once && !elsewhere && before.every(each => list.includes(each));
}

/** Only an addition of ours and an addition of theirs may change places. */
function mayCross(a: Item, b: Item, place: string, sides: Sides): boolean {
	const { base, ours, theirs, independent } = sides;
	if (a.touches === null || b.touches === null || !independent(a.touches, b.touches)) return false;
	const fromOurs = (item: Item) => addedBy(item.name, place, ours, theirs, base);
	const fromTheirs = (item: Item) => addedBy(item.name, place, theirs, ours, base);
	return (fromOurs(a) && fromTheirs(b)) || (fromTheirs(a) && fromOurs(b));
}

/** Where each item of `from` is in `to`: the n-th of a name goes with the n-th. Null when one has no partner. */
function partners(from: Item[], to: Item[]): number[] | null {
	if (from.length !== to.length) return null;
	const free = new Map<string, number[]>();
	to.forEach((item, index) => free.set(item.name, [...(free.get(item.name) ?? []), index]));
	const found = from.map(item => free.get(item.name)?.shift());
	return found.every(index => index !== undefined) ? found : null;
}

function crossingsAllowed(items: Item[], at: number[], place: string, sides: Sides): boolean {
	return items.every((item, i) => items.every((other, j) => j <= i || at[i]! < at[j]! || mayCross(item, other, place, sides)));
}

function sameList(answer: List, landed: List, place: string, sides: Sides): boolean {
	const at = partners(answer.items, landed.items);
	if (at === null || answer.kind !== landed.kind) return false;
	const inside = answer.items.every((item, i) => sameButOrder(item.node, landed.items[at[i]!]!.node, sides, `${place}/${item.name}`));
	return inside && crossingsAllowed(answer.items, at, place, sides);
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
