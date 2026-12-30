/** Which entries of one side's list are which entries of the list it was edited from. Pure. */

import { matchLines } from "../../mainview/line-match";
import { printUnit, type Entry } from "./outline";

/** For each entry of a side, the index of the base entry it is, or null when the side added it. */
export type Matches = (number | null)[];

/** Matches by name first, then by equal content, then by words most entries share. */
export function matchEntries(base: readonly Entry[], side: readonly Entry[]): Matches {
	const matches: Matches = side.map(() => null);
	matchNames(base, side, matches);
	matchDestructured(base, side, matches);
	matchInOrder(base, side, matches);
	matchMoved(base, side, matches);
	matchAlike(base, side, matches);
	matchRenamed(base, side, matches);
	matchSuites(base, side, matches);
	return matches;
}

const nameOf = (entry: Entry) => entry.key === null ? null : `${entry.kind}\0${entry.key}`;
const contentOf = (entry: Entry) => `${entry.kind}\0${entry.key ?? ""}\0${printUnit(entry.unit)}`;

/** The index of each value that occurs exactly once. */
function uniques(values: readonly (string | null)[]): Map<string, number> {
	const found = new Map<string, number>();
	const twice = new Set<string>();
	values.forEach((value, index) => {
		if (value === null) return;
		if (found.has(value)) twice.add(value);
		found.set(value, index);
	});
	for (const value of twice) found.delete(value);
	return found;
}

/** A name that stands once on each side is the same entry, wherever it moved. */
function matchNames(base: readonly Entry[], side: readonly Entry[], matches: Matches): void {
	const before = uniques(base.map(nameOf));
	for (const [name, index] of uniques(side.map(nameOf))) matches[index] = before.get(name) ?? null;
}

/** What a destructuring declaration takes its names from, up to the arguments of a call. */
const DESTRUCTURED = /^(?:export\s+)?(?:const|let|var)\s+[{[][^=]*[}\]]\s*(?::[^=]*)?=\s*([^(;]+[(]?)/;

const takenFrom = (entry: Entry) => DESTRUCTURED.exec(printUnit(entry.unit))?.[1]?.trim() ?? null;

/** A destructuring declaration goes by many names; one that takes from the same place, once on each side, is the same one. */
function matchDestructured(base: readonly Entry[], side: readonly Entry[], matches: Matches): void {
	const taken = new Set(matches);
	const before = uniques(base.map(takenFrom));
	for (const [from, index] of uniques(side.map(takenFrom))) {
		const was = before.get(from);
		if (was !== undefined && matches[index] === null && !taken.has(was)) matches[index] = was;
	}
}

interface Gap { base: number[]; side: number[] }

/** The entries not matched yet, grouped by the matched base entry they stand behind. */
function gaps(base: readonly Entry[], side: readonly Entry[], matches: Matches): Gap[] {
	const taken = new Set(matches);
	const found = new Map<number, Gap>();
	const gap = (behind: number) => {
		let one = found.get(behind);
		if (!one) found.set(behind, one = { base: [], side: [] });
		return one;
	};
	let behind = -1;
	base.forEach((_, index) => {
		if (taken.has(index)) behind = index;
		else gap(behind).base.push(index);
	});
	behind = -1;
	side.forEach((_, index) => {
		const match = matches[index]!;
		if (match === null) gap(behind).side.push(index);
		else behind = match;
	});
	return [...found.values()];
}

/** Between matched neighbours, entries with equal content, in order. */
function matchInOrder(base: readonly Entry[], side: readonly Entry[], matches: Matches): void {
	for (const gap of gaps(base, side, matches)) {
		const pairs = matchLines(gap.base.map(index => contentOf(base[index]!)), gap.side.map(index => contentOf(side[index]!)));
		pairs.forEach((from, at) => {
			if (from !== null) matches[gap.side[at]!] = gap.base[from]!;
		});
	}
}

/** Content that stands once among what is left on each side is an entry that moved. */
function matchMoved(base: readonly Entry[], side: readonly Entry[], matches: Matches): void {
	const taken = new Set(matches);
	const before = uniques(base.map((entry, index) => taken.has(index) ? null : contentOf(entry)));
	const now = uniques(side.map((entry, index) => matches[index] === null ? contentOf(entry) : null));
	for (const [content, index] of now) matches[index] = before.get(content) ?? null;
}

const wordsOf = (entry: Entry) => printUnit(entry.unit).match(/[\p{L}\p{N}_$]+/gu) ?? [];

/** The share of the longer entry's words that the other has too. */
function overlap(one: readonly string[], other: readonly string[]): number {
	const left = new Map<string, number>();
	for (const word of one) left.set(word, (left.get(word) ?? 0) + 1);
	let common = 0;
	for (const word of other) {
		const count = left.get(word) ?? 0;
		if (count > 0) {
			common++;
			left.set(word, count - 1);
		}
	}
	return common === 0 ? 0 : common / Math.max(one.length, other.length);
}

/** Below this many words, an entry is too short to be known again inside a longer one. */
const GROWN_WORDS = 5;

/** How alike two entries are: by the words they share, or by how much of the base one the other still holds in order. */
function likeness(base: readonly string[], side: readonly string[]): number {
	const shared = overlap(base, side);
	if (shared >= 0.5 || base.length < GROWN_WORDS || side.length <= base.length) return shared;
	const held = matchLines(base, side).filter(from => from !== null).length / base.length;
	return held >= 0.8 ? held / 2 + shared : shared;
}

interface Pair { base: number; side: number; score: number }

/** The pairs in one gap that could be one entry edited, the most alike first. */
function alikePairs(base: readonly Entry[], side: readonly Entry[], gap: Gap): Pair[] {
	const pairs: Pair[] = [];
	for (const from of gap.base) {
		for (const at of gap.side) {
			const [one, other] = [base[from]!, side[at]!];
			if (one.kind !== other.kind || one.key !== other.key) continue;
			const score = likeness(wordsOf(one), wordsOf(other));
			if (score >= 0.5) pairs.push({ base: from, side: at, score });
		}
	}
	return pairs.sort((a, b) => b.score - a.score || Math.abs(a.base - a.side) - Math.abs(b.base - b.side));
}

/** Entries of one kind and name, between the same neighbours, that share half their words or more. */
function matchAlike(base: readonly Entry[], side: readonly Entry[], matches: Matches): void {
	for (const gap of gaps(base, side, matches)) {
		const taken = new Set<number>();
		for (const pair of alikePairs(base, side, gap)) {
			if (taken.has(pair.base) || matches[pair.side] !== null) continue;
			matches[pair.side] = pair.base;
			taken.add(pair.base);
		}
	}
}

/** A test's words without its title, which only describes it. */
const bodyOf = (entry: Entry) => printUnit(entry.unit).replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/, "").match(/[\p{L}\p{N}_$]+/gu) ?? [];

/**
 * Whether two bodies hold two thirds of each other in order, or the new one most
 * of the old however much was added, so that the tests are one, renamed.
 */
function sameBody(one: readonly string[], other: readonly string[]): number {
	const shared = matchLines(one, other).filter(from => from !== null).length;
	const held = shared / Math.max(one.length, other.length, 1);
	if (held >= 2 / 3) return held;
	return one.length >= GROWN_WORDS && shared / one.length >= 0.8 ? held : 0;
}

const isTest = (entry: Entry) => entry.kind === "Test";

/** The titles of the tests inside an entry, as inside a `describe`. */
function titlesIn(entry: Entry): string[] {
	return entry.unit.parts.flatMap(part => typeof part === "string" ? [] : part.entries.flatMap(one => [...(isTest(one) && one.key !== null ? [one.key] : []), ...titlesIn(one)]));
}

/** The one gone and the one new `describe` of a gap that hold a test of the same title are one `describe`. */
function matchSuites(base: readonly Entry[], side: readonly Entry[], matches: Matches): void {
	for (const gap of gaps(base, side, matches)) {
		const [gone, come] = [gap.base.map(index => ({ index, titles: titlesIn(base[index]!) })), gap.side.map(index => ({ index, titles: titlesIn(side[index]!) }))]
			.map(found => found.filter(one => one.titles.length > 0)) as [{ index: number; titles: string[] }[], { index: number; titles: string[] }[]];
		if (gone.length !== 1 || come.length !== 1) continue;
		const titles = new Set(gone[0]!.titles);
		if (come[0]!.titles.some(title => titles.has(title))) matches[come[0]!.index] = gone[0]!.index;
	}
}

/** A test gone and a test new at one place, with alike bodies, are one test under another title. */
function matchRenamed(base: readonly Entry[], side: readonly Entry[], matches: Matches): void {
	for (const gap of gaps(base, side, matches)) {
		const pairs = gap.base.filter(from => base[from]!.kind === "Test").flatMap(from => gap.side.filter(at => side[at]!.kind === "Test")
			.map(at => ({ base: from, side: at, score: sameBody(bodyOf(base[from]!), bodyOf(side[at]!)) })));
		const taken = new Set<number>();
		for (const pair of pairs.filter(one => one.score > 0).sort((a, b) => b.score - a.score)) {
			if (taken.has(pair.base) || matches[pair.side] !== null) continue;
			matches[pair.side] = pair.base;
			taken.add(pair.base);
		}
	}
}
