/**
 * A comment a side leaves where it was while putting something new under it:
 * the outline would give it to the new entry on that side and to the old one on
 * the others, and a merge would write it twice. Such a comment is made an entry
 * of its own in every outline. Read from the three texts alone. Pure.
 */

import type { Entry, List, Part, Unit } from "./outline";

/** The sorts of list whose entries end by themselves, so a comment can stand among them. */
const HOLDS = new Set(["statements", "members", "rules"]);

/** Not where a separator stands between entries: the comment would be given one of its own. */
const holds = (list: List) => HOLDS.has(list.what) && list.separator === "";

/** One comment in braces and stars, or a run of lines that start with two strokes. */
const BLOCK = /\/\*[\s\S]*?\*\/|\/\/[^\n]*(?:\n[ \t]*\/\/[^\n]*)*/g;

/** A list of a unit, and whether it is one of the unit's own and not inside an entry. */
interface Found {
	list: List;
	top: boolean;
}

function listsIn(unit: Unit, top = true, found: Found[] = []): Found[] {
	for (const part of unit.parts) {
		if (typeof part === "string") continue;
		found.push({ list: part, top });
		for (const entry of part.entries) listsIn(entry.unit, false, found);
	}
	return found;
}

const commented = (lists: readonly Found[]) => lists.flatMap(({ list }) => holds(list) ? list.entries.filter(entry => entry.comment !== "") : []);

/** The comment's first block, its first two, and so on, the longest first. */
function openings(comment: string): string[] {
	return [...comment.matchAll(BLOCK)].map(block => comment.slice(0, block.index + block[0].length).trimEnd()).reverse();
}

/** Whether a comment starts with all of `opening`, up to the end of a line. */
function opens(comment: string, opening: string): boolean {
	return comment.startsWith(opening) && /^[ \t\r]*(?:\n|$)/.test(comment.slice(opening.length));
}

function once(text: string, part: string): boolean {
	const at = text.indexOf(part);
	return at >= 0 && text.indexOf(part, at + 1) < 0;
}

/** Whether the entry a side has the comment on is another than base had it on, or has more to say. */
function moved(from: Entry, to: Entry): boolean {
	return from.comment.trim() !== to.comment.trim() || from.key !== to.key;
}

/** A comment to set apart: each wording it has, and the key that makes two wordings one entry. */
interface Apart {
	wordings: string[];
	key: string | null;
}

/** The comments to set apart: verbatim and only once in each text, and carried off by a side. */
function carried(texts: readonly [string, string, string], lists: readonly Found[][]): string[] {
	const [base, ours, theirs] = lists.map(commented) as [Entry[], Entry[], Entry[]];
	return base.flatMap(entry => {
		for (const opening of openings(entry.comment)) {
			const now = [ours, theirs].map(side => side.find(found => opens(found.comment, opening)));
			// The texts are searched last and only for what was carried off: they may be large.
			if (now.every(found => found !== undefined) && now.some(found => moved(entry, found!)) && texts.every(text => once(text, opening))) return [opening];
		}
		return [];
	});
}

const nameOf = (entry: Entry) => entry.key === null ? null : `${entry.kind}\0${entry.key}`;
const namesOf = (list: List) => new Set(list.entries.map(nameOf).filter(name => name !== null));
const wordsOf = (text: string) => text.match(/[\p{L}\p{N}_$]+/gu) ?? [];

/** Whether two thirds of the words of `was` stand in `now`, in order. */
function keepsMost(was: string, now: string): boolean {
	const words = wordsOf(was);
	const longest = Array<number>(words.length + 1).fill(0);
	for (const word of wordsOf(now)) {
		let before = 0;
		for (let at = 1; at <= words.length; at++) {
			const above = longest[at]!;
			longest[at] = words[at - 1] === word ? before + 1 : Math.max(above, longest[at - 1]!);
			before = above;
		}
	}
	return words.length > 0 && longest[words.length]! * 3 >= words.length * 2;
}

/** The one list of a side that goes with a list of base: the one with the anchor, or with none, the file's own. */
function counterpart(side: readonly Found[], what: string, anchor: string | null): List | null {
	const found = side.filter(({ list, top }) => list.what === what && (anchor === null ? top : list.entries.some(entry => nameOf(entry) === anchor)));
	return found.length === 1 ? found[0]!.list : null;
}

/** The entries behind the anchor, up to and with the next one that all three have. */
function placeIn(list: List, anchor: string | null, shared: ReadonlySet<string>): Entry[] {
	const from = anchor === null ? 0 : list.entries.findIndex(entry => nameOf(entry) === anchor) + 1;
	const next = list.entries.findIndex((entry, index) => index >= from && shared.has(nameOf(entry)!));
	return list.entries.slice(from, next < 0 ? list.entries.length : next + 1);
}

/** The first block of a comment, when it starts with one. */
function firstBlock(comment: string): string | null {
	const block = openings(comment).at(-1);
	return block !== undefined && opens(comment, block) ? block : null;
}

/** The new wording one side gave a comment of base that the other left as it was. */
function rewording(texts: readonly [string, string, string], lists: readonly Found[][], home: Found, at: number): string | null {
	const entry = home.list.entries[at]!;
	const was = entry.comment.trimEnd();
	if (openings(was).length !== 1 || firstBlock(was) !== was || !once(texts[0], was)) return null;
	// Which side left it as it was, and which has its words nowhere.
	const kept = [1, 2].find(side => once(texts[side]!, was));
	const edited = kept === undefined ? undefined : 3 - kept;
	if (kept === undefined || edited === undefined || texts[edited]!.includes(was)) return null;
	const before = home.list.entries.slice(0, at).map(nameOf);
	const others = [1, 2].map(side => new Set(lists[side]!.flatMap(({ list }) => [...namesOf(list)])));
	const anchor = before.findLast(name => name !== null && others.every(names => names.has(name))) ?? null;
	if (anchor === null && !home.top) return null;
	const [mine, theirs] = [kept, edited].map(side => counterpart(lists[side]!, home.list.what, anchor));
	if (!mine || !theirs) return null;
	const own = namesOf(home.list);
	const shared = new Set([...own].filter(name => namesOf(mine).has(name) && namesOf(theirs).has(name)));
	const keeper = placeIn(mine, anchor, shared).find(found => opens(found.comment, was));
	const alike = placeIn(theirs, anchor, shared).flatMap(found => [...found.comment.matchAll(BLOCK)]
		.map(block => ({ found, block: block[0].trimEnd() }))
		.filter(({ block }) => !texts[0].includes(block) && keepsMost(was, block)));
	const [only] = alike;
	if (!keeper || alike.length !== 1 || !only || firstBlock(only.found.comment) !== only.block || !once(texts[edited]!, only.block)) return null;
	const added = [keeper, only.found].some(found => found.key !== entry.key && !own.has(nameOf(found)!));
	return added ? only.block : null;
}

/** The comments of base that one side reworded where the other put something under them. */
function reworded(texts: readonly [string, string, string], lists: readonly Found[][]): { was: string; now: string }[] {
	// Only a text that changed the comment's words can need this, and the comments are few that did.
	const found = lists[0]!.flatMap(home => !holds(home.list) ? [] : home.list.entries.flatMap((entry, at) => {
		if (entry.comment === "" || texts.slice(1).every(text => text.includes(entry.comment.trimEnd()))) return [];
		const now = rewording(texts, lists, home, at);
		return now === null ? [] : [{ was: entry.comment.trimEnd(), now }];
	}));
	// One wording cannot be what became of two comments.
	return found.filter(one => found.filter(other => other.now === one.now).length === 1);
}

/** An entry in two: the comment alone, and the entry with what is left of it. */
function apart(entry: Entry, wording: string, key: string | null): Entry[] {
	const rest = entry.comment.slice(wording.length);
	const gap = /^\s*/.exec(rest)![0];
	const comment: Entry = { key, kind: "Comment", label: wording.split("\n")[0]!.slice(0, 40), line: entry.line, space: entry.space, comment: "", separator: "", unit: { parts: [wording] }, after: "", independent: true };
	return [comment, { ...entry, space: gap, comment: rest.slice(gap.length) }];
}

function cutList(list: List, found: readonly Apart[]): List {
	let changed = false;
	const entries = list.entries.flatMap(entry => {
		const unit = cutUnit(entry.unit, found);
		let cut: { wording: string; key: string | null } | undefined;
		for (const { wordings, key } of holds(list) ? found : []) {
			const wording = wordings.find(one => opens(entry.comment, one));
			if (wording !== undefined) cut ??= { wording, key };
		}
		changed ||= unit !== entry.unit || cut !== undefined;
		const inside = unit === entry.unit ? entry : { ...entry, unit };
		return cut ? apart(inside, cut.wording, cut.key) : [inside];
	});
	return changed ? { ...list, entries } : list;
}

function cutUnit(unit: Unit, found: readonly Apart[]): Unit {
	const parts: Part[] = unit.parts.map(part => typeof part === "string" ? part : cutList(part, found));
	return parts.some((part, index) => part !== unit.parts[index]) ? { parts } : unit;
}

export interface Carried {
	/** Cuts an outline of one of these texts, or of a merge of them. A unit with nothing to cut comes back as it is. */
	cut: (unit: Unit) => Unit;
	/** The comments a side reworded: a merge holds the new wording once and the old one nowhere. */
	reworded: { was: string; now: string }[];
}

export function carriedComments(texts: readonly [string, string, string], units: readonly [Unit, Unit, Unit]): Carried {
	const lists = units.map(unit => listsIn(unit));
	const edits = reworded(texts, lists);
	const found: Apart[] = [
		...carried(texts, lists).map(wording => ({ wordings: [wording], key: null })),
		...edits.map(({ was, now }, index) => ({ wordings: [was, now], key: `comment ${index}` })),
	];
	return { cut: found.length === 0 ? unit => unit : unit => cutUnit(unit, found), reworded: edits };
}
