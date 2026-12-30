/** What a merge must keep of the lists of a file: each entry, their order, and no name twice. Pure. */

import { matchLines } from "../../mainview/line-match";
import { guarded } from "./check-held";
import { miscount, tallyOf } from "./check-count";
import { followed, refiled } from "./check-moved";
import { squareCloses, within, wordsIn } from "./check-square";
import { printUnit, type Entry, type List, type Unit } from "./outline";

/** Base, ours, theirs, merged. */
export type Four<T> = [T, T, T, T];

/** Every list of a file, under the keys of the entries around it. */
export type Lists = Map<string, List[]>;

/** An element goes by its tag where it has no name of its own. */
const tagOf = (entry: Entry) => entry.kind === "Child" ? /^\s*<([\w.]+)/.exec(printUnit(entry.unit))?.[1] ?? null : null;

export function listsOf(unit: Unit, renames: ReadonlyMap<string, string> = new Map(), path = "", found: Lists = new Map()): Lists {
	for (const part of unit.parts) {
		if (typeof part === "string") continue;
		// By the sort of list, not its place among its neighbours: a change around the lists moves them.
		const at = `${path}/${part.what}`;
		const entries = part.entries.map(entry => entry.key !== null && renames.has(entry.key) ? { ...entry, key: renames.get(entry.key)! } : entry);
		found.set(at, [...found.get(at) ?? [], { ...part, entries }]);
		for (const entry of entries) listsOf(entry.unit, renames, `${at}:${entry.key ?? `${entry.kind}${tagOf(entry) ? `~${tagOf(entry)}` : ""}`}`, found);
	}
	return found;
}

/** Runs of space as one, a space that stands alone left as it is. */
function collapsed(text: string): string {
	return text.replace(/\s{2,}|[^\S ]/g, " ").trim();
}

/** What is made of an entry is made once. */
function once<T>(make: (entry: Entry) => T): (entry: Entry) => T {
	const made = new WeakMap<Entry, T>();
	return entry => {
		let found = made.get(entry);
		if (found === undefined) made.set(entry, found = make(entry));
		return found;
	};
}

/** An entry's own text: its lines and comments, with each list inside it left as a mark. */
function ownText(entry: Entry): string {
	return `${entry.comment}${entry.unit.parts.map(part => typeof part === "string" ? part : "§").join("")}\n${entry.after}`;
}

function at<T>(four: Four<Lists>, path: string, take: (lists: List[]) => T): Four<T> {
	return four.map(lists => take(lists.get(path) ?? [])) as Four<T>;
}

function paths(four: Four<Lists>): Set<string> {
	return new Set(four.flatMap(lists => [...lists.keys()]));
}

function entriesOf(lists: readonly List[]): Entry[] {
	return lists.flatMap(list => list.entries);
}

function quoted(text: string): string {
	const line = collapsed(text.replace(/§/g, "..."));
	return `"${line.length > 60 ? `${line.slice(0, 57)}...` : line}"`;
}

const wholeText = once(entry => collapsed(ownText(entry)));
const linesOf = once(entry => ownText(entry).split("\n").map(collapsed).filter(line => line !== ""));

const lineTally = (found: readonly Entry[]) => tallyOf(found.flatMap(linesOf));

const shared = (one: Set<string>, text: string) => wordsIn(text).filter(word => one.has(word)).length;

/** The entry of a side that a merged entry was made of: the one of its name, else the one most like it. */
function sourceOf(entry: Entry, side: readonly Entry[]): Entry | undefined {
	const named = entry.key === null ? [] : side.filter(one => one.key === entry.key && one.kind === entry.kind);
	if (named.length === 1) return named[0];
	const words = new Set(wordsIn(ownText(entry)));
	const scored = side.filter(one => one.kind === entry.kind).map(one => ({ one, score: shared(words, ownText(one)) / Math.max(words.size, wordsIn(ownText(one)).length, 1) }));
	return scored.sort((a, b) => b.score - a.score)[0]?.one;
}

/**
 * The entries of each file with those taken out that both sides added under one
 * name, one holding every word of the other, when the merge has the larger.
 */
function withoutHeld(entries: Four<Entry[]>): Four<Entry[]> {
	const left = entries.map(found => [...found]) as Four<Entry[]>;
	const had = new Set(left[0].map(entry => entry.key));
	for (const mine of entries[1].filter(entry => entry.key !== null && !had.has(entry.key))) {
		const other = left[2].find(entry => entry.key === mine.key && entry.kind === mine.kind);
		if (!other || ownText(other) === ownText(mine)) continue;
		const [small, large] = [mine, other].sort((a, b) => wordsIn(ownText(a)).length - wordsIn(ownText(b)).length) as [Entry, Entry];
		const kept = left[3].find(entry => ownText(entry) === ownText(large));
		if (!kept || !within(wordsIn(ownText(small)), wordsIn(ownText(large))) || guarded(printUnit(small.unit), printUnit(large.unit))) continue;
		for (const [side, found] of [[1, mine], [2, other], [3, kept]] as const) left[side].splice(left[side].indexOf(found), 1);
	}
	return left;
}

/**
 * The entries of each file with those taken out that both sides edited in their
 * own text and the merge holds both edits of, which no count of lines shows.
 */
function withoutSquared(entries: Four<Entry[]>): Four<Entry[]> {
	const left = entries.map(found => [...found]) as Four<Entry[]>;
	const texts = new Set(entries.slice(0, 3).flatMap(found => found!.map(ownText)));
	for (const entry of entries[3].filter(found => !texts.has(ownText(found)))) {
		const sources = [0, 1, 2].map(side => sourceOf(entry, left[side]!));
		if (!sources.every(found => found !== undefined)) continue;
		const [base, ours, theirs] = sources.map(found => ownText(found!)) as [string, string, string];
		if (!squareCloses(base, ours, theirs, ownText(entry))) continue;
		[...sources, entry].forEach((found, side) => left[side]!.splice(left[side]!.indexOf(found!), 1));
	}
	return left;
}

const refiledBy = (lists: Lists, name: (path: string) => string): Lists => {
	const found: Lists = new Map();
	for (const [path, list] of lists) found.set(name(path), [...found.get(name(path)) ?? [], ...list]);
	return found;
};

/** The lists by the sorts of list and names around them, without the tags of elements. */
export const untagged = (lists: Lists) => refiledBy(lists, path => path.replace(/~[^/:]*/g, ""));

/**
 * How deep an element stands in others is no part of which it is: one side may
 * wrap or unwrap it. So of the elements a list stands in, only the nearest is
 * kept, by its tag.
 */
const anyDepth = (lists: Lists) => refiledBy(lists, path => path.replace(/(?:\/(?:children:[^/]*|statements:return))*(\/children:[^/]*)(?:\/statements:return)*/g, "$1"));

function lostAt(four: Four<Lists>): string | null {
	for (const path of paths(four)) {
		const entries = at(four, path, entriesOf);
		const whole = miscount(...entries.map(found => tallyOf(found.map(wholeText))) as Four<ReturnType<typeof tallyOf>>);
		if (!whole) continue;
		if (!miscount(...entries.map(lineTally) as Four<ReturnType<typeof tallyOf>>)) continue;
		const line = miscount(...withoutSquared(withoutHeld(entries)).map(lineTally) as Four<ReturnType<typeof tallyOf>>);
		if (line) return `The merge would ${line.lost ? "lose" : "add or double"} ${quoted(whole.thing || line.thing)}.`;
	}
	return null;
}

/** Each entry stands as often as the sides' changes say; one both sides edited must account line by line, or close the square. */
export function lostEntry(followed: Four<Lists>): string | null {
	const found = lostAt(followed.map(untagged) as Four<Lists>);
	return found && lostAt(followed.map(anyDepth) as Four<Lists>) ? found : null;
}

/** Each element's attributes, by its tag, wherever it stands. */
function attributesByTag(lists: Lists): Set<string> {
	return new Set([...lists].flatMap(([path, found]) => {
		const tag = /~([^/:]+)\/attributes$/.exec(path)?.[1];
		return tag ? entriesOf(found).flatMap(entry => entry.key === null ? [] : [`${tag} ${entry.key}`]) : [];
	}));
}

/** An attribute on an element that no file had it on has strayed from the element it was written for. */
export function strayAttribute(four: Four<Lists>): string | null {
	const [base, ours, theirs, merged] = four.map(attributesByTag) as Four<Set<string>>;
	const stray = [...merged].find(one => !base.has(one) && !ours.has(one) && !theirs.has(one));
	if (!stray) return null;
	const [tag, name] = stray.split(" ");
	return `The merge would put ${name} on <${tag}>, which no side did.`;
}

/** What tells an entry from the others of its list: its key, or all of its text. */
const idOf = once((entry: Entry): string => {
	// A destructuring declaration goes by the names it takes, which grow; where it takes them from stays.
	const from = /^(?:export\s+)?(?:const|let|var)\s+[{[][^=]*[}\]]\s*(?::[^=]*)?=\s*([^(;]+[(]?)/.exec(printUnit(entry.unit))?.[1];
	if (from) return `${entry.kind}:from ${from.trim()}`;
	return entry.key === null ? `${entry.kind} ${collapsed(entry.comment + printUnit(entry.unit))}` : `${entry.kind}:${entry.key}`;
});

/** Where each entry that stands once is. */
function placesOf(lists: readonly List[]): Map<string, number> {
	const ids = entriesOf(lists).map(idOf);
	const tally = tallyOf(ids);
	return new Map(ids.flatMap((id, index) => tally.get(id) === 1 ? [[id, index] as const] : []));
}

function before(places: Map<string, number>, first: string, second: string): boolean | null {
	const a = places.get(first);
	const b = places.get(second);
	return a === undefined || b === undefined ? null : a < b;
}

/** The entries of base that a side has, but elsewhere among the others. */
function movedBy(base: Map<string, number>, side: Map<string, number>): Set<string> {
	const ordered = (places: Map<string, number>, other: Map<string, number>) => [...places.keys()].filter(id => other.has(id)).sort((a, b) => places.get(a)! - places.get(b)!);
	const [was, now] = [ordered(base, side), ordered(side, base)];
	const stayed = new Set(matchLines(was, now).flatMap((from, index) => from === null ? [] : [now[index]!]));
	return new Set(now.filter(id => !stayed.has(id)));
}

interface Turning {
	base: Map<string, number>;
	other: Map<string, number>;
	/** What the other side moved, which is no place to keep anything new beside. */
	gone: ReadonlySet<string>;
}

/** Whether a turned pair is the other side's doing, or of entries whose order says nothing. */
function excused([first, second]: [string, string], { base, other, gone }: Turning, anywhere: boolean): boolean {
	if (before(other, first, second) === false && before(base, first, second) !== false) return true;
	const added = (id: string) => !base.has(id) && other.has(id);
	return anywhere && (added(first) || added(second) || (!base.has(first) && gone.has(second)));
}

/**
 * A pair a side has one way round and the merge the other. That is fine where
 * the other side turned it, or, unless order matters, for what both sides added,
 * which may stand where either put it.
 */
function turned(base: Map<string, number>, side: Map<string, number>, other: Map<string, number>, merged: Map<string, number>, anywhere: boolean): [string, string] | null {
	const kept = [...side.keys()].filter(id => merged.has(id)).sort((a, b) => side.get(a)! - side.get(b)!);
	const places = kept.map(id => merged.get(id)!);
	const files = { base, other, gone: movedBy(base, other) };
	let last = -1;
	for (let index = 0; index < kept.length; index++) {
		const place = places[index]!;
		// Only what the merge has behind something the side has in front can be turned, so most need no look.
		if (place > last) {
			last = place;
			continue;
		}
		for (let earlier = 0; earlier < index; earlier++) {
			if (places[earlier]! <= place) continue;
			const [first, second] = [kept[earlier]!, kept[index]!];
			if (excused([first, second], files, anywhere)) continue;
			return [first, second];
		}
	}
	return null;
}

export function lostOrder(four: Four<Lists>): string | null {
	for (const path of paths(four)) {
		const [base, ours, theirs, merged] = at(four, path, placesOf);
		const anywhere = !four.some(lists => lists.get(path)?.some(list => list.order === "kept"));
		const pair = turned(base, ours, theirs, merged, anywhere) ?? turned(base, theirs, ours, merged, anywhere);
		if (pair) {
			const [first, second] = pair.map(id => quoted(id.slice(id.search(/[: ]/) + 1)));
			return `The merge would put ${second} before ${first}, which no side did.`;
		}
	}
	return null;
}

function mostOfAKey(lists: readonly List[], key: string): number {
	return Math.max(0, ...lists.map(list => list.entries.filter(entry => entry.key === key).length));
}

/** The name a getter or setter gives, as a plain property of that name has it for its key, or null. */
function accessorOf({ key, kind }: Entry): string | null {
	const found = kind === "Property" || kind === "Member" ? /^(static )?(?:get|set) ([\s\S]+)$/.exec(key ?? "") : null;
	return found && `${found[1] ?? ""}${found[2]!}`;
}

/** The names that a list has both as a property and as a getter or setter, which take each other's place. */
function namesBothWays(lists: readonly List[]): Set<string> {
	return new Set(lists.flatMap(({ entries }) => {
		const plain = new Set(entries.map(entry => entry.key));
		return entries.map(accessorOf).filter((name): name is string => name !== null && plain.has(name));
	}));
}

export function hiddenName(four: Four<Lists>): string | null {
	for (const path of paths(four)) {
		const [base, ours, theirs, merged] = at(four, path, namesBothWays);
		const name = [...merged].find(one => ![base, ours, theirs].some(side => side.has(one)));
		if (name !== undefined) return `The merge would have ${name} both as a property and as a getter or setter.`;
	}
	return null;
}

export function doubledKey(four: Four<Lists>): string | null {
	const [base, ours, theirs, merged] = four;
	for (const [path, lists] of merged) {
		for (const list of lists) {
			const keys = tallyOf(list.entries.flatMap(entry => entry.key === null ? [] : [entry.key]));
			for (const [key, count] of keys) {
				if (count > 1 && [base, ours, theirs].every(side => mostOfAKey(side.get(path) ?? [], key) < count)) return `The merge would have "${key}" twice in ${list.name}.`;
			}
		}
	}
	return null;
}

/**
 * An element a list holds more often than any of the three did. Where twice can
 * never be meant, as of a tag in an HTML head, both sides added it apart.
 */
export function addedTwice([base, ours, theirs, merged]: Four<Lists>): string | null {
	for (const [path, lists] of merged) {
		const before = [base, ours, theirs].map(file => tallyOf(entriesOf(file.get(path) ?? []).map(wholeText)));
		for (const [text, count] of tallyOf(entriesOf(lists).map(wholeText))) {
			if (count > 1 && before.every(tally => (tally.get(text) ?? 0) < count)) return `The merge would add or double ${quoted(text)}.`;
		}
	}
	return null;
}

/** The lists at one path, one by one where each file has as many of them, else as one. */
function aligned(four: Four<Lists>, path: string): Four<Entry[]>[] {
	const lists = at(four, path, found => found);
	if (lists.every(found => found.length === lists[0].length)) {
		return lists[0].map((_list, index) => lists.map(found => found[index]!.entries) as Four<Entry[]>);
	}
	return [lists.map(entriesOf) as Four<Entry[]>];
}

/** What a side has in place of base's entry: the entries new to base behind the nearest one before it that both sides kept. */
function inPlaceOf(base: readonly string[], gone: number, side: readonly string[], other: ReadonlySet<string>): string[] {
	const anchor = base.slice(0, gone).findLast(id => side.includes(id) && other.has(id));
	const run: string[] = [];
	for (let index = anchor === undefined ? 0 : side.indexOf(anchor) + 1; index < side.length && !base.includes(side[index]!); index++) run.push(side[index]!);
	return run;
}

/** Why an entry neither side has any more was not merged rightly, or null. */
function replacedEntry(ids: Four<string[]>, gone: number, entry: Entry): string | null {
	const [base, ours, theirs, merged] = ids;
	const [mine, other] = [new Set(ours), new Set(theirs)];
	const first = inPlaceOf(base, gone, ours, other);
	const second = inPlaceOf(base, gone, theirs, mine);
	const what = quoted(entry.label);
	const lopsided = (first.length === 0) !== (second.length === 0);
	if (entry.key === null && lopsided) return `One side removed ${what}, which the other side replaced.`;
	const holds = (run: string[], not: Set<string>) => run.some(id => !not.has(id) && merged.includes(id));
	return holds(first, other) && holds(second, mine) ? `Both sides replaced ${what} differently.` : null;
}

interface Deep { path: string; entry: Entry }

const everyEntry = (lists: Lists): Deep[] => [...lists].flatMap(([path, found]) => entriesOf(found).map(entry => ({ path, entry })));

/**
 * Where an entry of base's list at `path` stands further in, inside something
 * put around it, with what each side did to it: its path in ours, theirs, and
 * the merge. Null when that is not what became of it.
 */
function wrappedAway(four: Four<Lists>, path: string, gone: Entry): [string, string, string] | null {
	const whole = printUnit(gone.unit);
	const words = new Set(wordsIn(whole));
	const likest = (lists: Lists) => everyEntry(lists).filter(one => one.entry.kind === gone.kind && tagOf(one.entry) === tagOf(gone))
		.map(one => ({ one, score: shared(words, printUnit(one.entry.unit)) / Math.max(words.size, wordsIn(printUnit(one.entry.unit)).length, 1) }))
		.sort((a, b) => b.score - a.score)[0]?.one;
	const [ours, theirs, merged] = [likest(four[1]), likest(four[2]), likest(four[3])];
	// Only further in under the same list, among lists of the same sort.
	const what = path.slice(path.lastIndexOf("/"));
	const within = (one: Deep) => one.path === path || (one.path.startsWith(`${path}:`) && one.path.endsWith(what));
	if (!ours || !theirs || !merged || merged.path === path || ![ours, theirs, merged].every(within)) return null;
	return squareCloses(whole, printUnit(ours.entry.unit), printUnit(theirs.entry.unit), printUnit(merged.entry.unit)) ? [ours.path, theirs.path, merged.path] : null;
}

/** The four with what was wrapped counted where base had it, so that its entries are still followed. */
export function unwrapped(four: Four<Lists>): Four<Lists> {
	let found = followed(four);
	for (const [path, lists] of found[0]) {
		const kept = new Set(entriesOf(found[3].get(path) ?? []).map(idOf));
		// Only an element is wrapped.
		for (const entry of entriesOf(lists).filter(one => one.kind === "Child" && tagOf(one) !== null && !kept.has(idOf(one)))) {
			const moved = wrappedAway(found, path, entry);
			if (!moved) continue;
			const [ours, theirs, merged] = moved;
			found = [found[0], ours !== path ? refiled(found[1], ours, path) : found[1], theirs !== path ? refiled(found[2], theirs, path) : found[2], refiled(found[3], merged, path)];
		}
	}
	return found;
}

/** Why an entry of one list that neither side kept was not merged rightly, or null. */
function replacedIn(four: Four<Lists>, path: string, entries: Four<Entry[]>): string | null {
	const ids = entries.map(found => found.map(idOf)) as Four<string[]>;
	for (const [gone, id] of ids[0].entries()) {
		if (ids[1].includes(id) || ids[2].includes(id)) continue;
		const reason = replacedEntry(ids, gone, entries[0][gone]!);
		if (reason && !(entries[0][gone]!.kind === "Child" && wrappedAway(four, path, entries[0][gone]!))) return reason;
	}
	return null;
}

export function replaced(four: Four<Lists>): string | null {
	for (const path of paths(four)) {
		for (const entries of aligned(four, path)) {
			const reason = replacedIn(four, path, entries);
			if (reason) return reason;
		}
	}
	return null;
}
