/** Which tests a file has under a new title, so that the check can follow them by the title they had. Pure. */

import { matchLines } from "../../mainview/line-match";
import { squareCloses } from "./check-square";
import { printUnit, type Entry, type Unit } from "./outline";

interface Placed { entry: Entry; list: string; among: readonly Entry[]; at: number }

const listed = new WeakMap<Unit, Placed[]>();

/** The tests of a file, found once. */
function testsOf(unit: Unit): Placed[] {
	const found = listed.get(unit) ?? testsIn(unit);
	listed.set(unit, found);
	return found;
}

function testsIn(unit: Unit, list = "", found: Placed[] = []): Placed[] {
	for (const part of unit.parts) {
		if (typeof part === "string") continue;
		part.entries.forEach((entry, at) => {
			if (entry.kind === "Test" && entry.key !== null) found.push({ entry, list: `${list}/${part.what}`, among: part.entries, at });
			testsIn(entry.unit, `${list}/${entry.kind === "Test" ? "" : entry.key ?? entry.kind}`, found);
		});
	}
	return found;
}

/** Where a test stands: its list, and the last entry before it that both files have. */
function placeOf({ list, among, at }: Placed, other: ReadonlySet<string | null>): string {
	let before = at - 1;
	while (before >= 0 && (among[before]!.key === null || !other.has(among[before]!.key))) before--;
	return `${list}:${among[before]?.key ?? ""}`;
}

/** A test's words but for its title. */
const bodyOf = (entry: Entry) => printUnit(entry.unit).replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/, "").match(/[\p{L}\p{N}_$]+/gu) ?? [];

/** How much two bodies share, when that makes them one test: two thirds of each other, or most of the old one. */
function heldOf(before: readonly string[], now: readonly string[]): number {
	const shared = matchLines(before, now).filter(from => from !== null).length;
	const held = shared / Math.max(before.length, now.length, 1);
	return held >= 2 / 3 || (before.length >= 5 && shared / before.length >= 0.8) ? held : 0;
}

/** The titles of the tests inside an entry. */
const titlesIn = (entry: Entry) => testsOf({ parts: entry.unit.parts }).map(one => one.entry.key!);

/** At each place, the one gone `describe` and the one new that hold a test of the same title: the new title by the old. */
function suitesIn(gone: readonly Placed[], added: readonly Placed[], had: ReadonlySet<string | null>, has: ReadonlySet<string | null>): [string, string][] {
	const suites = (found: readonly Placed[]) => found.map(one => ({ ...one, titles: titlesIn(one.entry) })).filter(one => one.titles.length > 0);
	const [was, now] = [suites(gone), suites(added)];
	return now.flatMap((one): [string, string][] => {
		const place = placeOf(one, had);
		const there = was.filter(old => placeOf(old, has) === place);
		if (there.length !== 1 || now.filter(other => placeOf(other, had) === place).length !== 1) return [];
		return one.titles.some(title => there[0]!.titles.includes(title)) ? [[one.entry.key!, there[0]!.entry.key!]] : [];
	});
}

/** By each new title of `file`, the title base knew that test by: the gone one whose body it mostly has. */
export function renamesIn(base: Unit, file: Unit): Map<string, string> {
	const [before, now] = [testsOf(base), testsOf(file)];
	const had = new Set<string | null>(before.map(one => one.entry.key));
	const has = new Set<string | null>(now.map(one => one.entry.key));
	const [left, come] = [before.filter(one => !has.has(one.entry.key)), now.filter(one => !had.has(one.entry.key))];
	const renames = new Map<string, string>();
	if (left.length === 0 || come.length === 0) return renames;
	const gone = left.map(one => ({ key: one.entry.key!, place: placeOf(one, has), body: bodyOf(one.entry) }));
	const pairs = come.flatMap(added => {
		const [body, place] = [bodyOf(added.entry), placeOf(added, had)];
		return gone.filter(one => one.place === place).map(one => ({ now: added.entry.key!, was: one.key, held: heldOf(one.body, body) }));
	});
	// The most alike first, so that a test less like the gone one does not take its place.
	const taken = new Set<string>();
	for (const pair of pairs.filter(one => one.held > 0).sort((a, b) => b.held - a.held)) {
		if (renames.has(pair.now) || taken.has(pair.was)) continue;
		renames.set(pair.now, pair.was);
		taken.add(pair.was);
	}
	for (const [title, was] of suitesIn(left, come, had, has)) {
		if (!renames.has(title) && !taken.has(was)) renames.set(title, was);
	}
	return renames;
}

/** The statements of a test's body, each as its words. */
const statementsOf = (entry: Entry) => entry.unit.parts.flatMap(part => typeof part !== "string" && part.what === "statements" ? part.entries.map(one => wordsOf(one.comment + printUnit(one.unit))) : []);

const wordsOf = (text: string) => (text.match(/[\p{L}\p{N}_$]+|\S/gu) ?? []).join(" ");

/**
 * Renames of a side that rewrote a test far: a new test at the place of the gone
 * one, which keeps half its words and, word for word and once each, the
 * statements the other side changed or removed.
 */
function grownIn(base: Unit, side: Unit, other: Unit): [string, string][] {
	const [before, now] = [testsOf(base), testsOf(side)];
	const had = new Set<string | null>(before.map(one => one.entry.key));
	const has = new Set<string | null>(now.map(one => one.entry.key));
	const gone = before.filter(one => !has.has(one.entry.key));
	if (gone.length === 0 || now.every(one => had.has(one.entry.key))) return [];
	const others = new Map(testsOf(other).map(one => [one.entry.key, one.entry]));
	return gone.filter(one => others.has(one.entry.key)).flatMap((old): [string, string][] => {
		const kept = new Set(statementsOf(others.get(old.entry.key)!));
		const touched = statementsOf(old.entry).filter(statement => !kept.has(statement));
		const [body, place] = [bodyOf(old.entry), placeOf(old, has)];
		const found = touched.length === 0 ? [] : now.filter(one => {
			if (had.has(one.entry.key) || placeOf(one, had) !== place) return false;
			const there = statementsOf(one.entry);
			const shared = matchLines(body, bodyOf(one.entry)).filter(from => from !== null).length;
			return shared * 2 >= body.length && touched.every(statement => there.filter(text => text === statement).length === 1);
		});
		return found.length === 1 ? [[found[0]!.entry.key!, old.entry.key!]] : [];
	});
}

/**
 * The renames of ours, theirs, and the merge. A title both sides have is one
 * both added, unless both renamed the same test to it; the merge goes by what
 * the sides did, and by its own only for a title that neither of them wrote.
 */
export function renamesOfFour([base, ours, theirs, merged]: readonly Unit[]): Map<string, string>[] {
	const titles = [ours, theirs].map(side => new Set(testsOf(side!).map(one => one.entry.key!)));
	const found = [ours, theirs].map((side, at) => new Map([...grownIn(base!, side!, at === 0 ? theirs! : ours!), ...renamesIn(base!, side!)]));
	const [mine, other] = found.map((renames, side) => new Map([...renames].filter(([now, was]) => !titles[1 - side]!.has(now) || found[1 - side]!.get(now) === was)));
	const unwritten = [...renamesIn(base!, merged!)].filter(([now]) => !titles.some(side => side.has(now)));
	const all = new Map([...unwritten, ...mine!, ...other!]);
	return [new Map(), mine!, other!, all];
}

/**
 * The titles of the tests both sides renamed where the merged title holds both
 * renames: a title no side wrote, which a count of strings would take for new.
 */
export function squaredTitles([base, ...files]: readonly Unit[]): Set<string> {
	const [ours, theirs, merged] = files.map(file => new Map([...renamesIn(base!, file)].map(([now, was]) => [was, now])));
	const titles = new Set<string>();
	const title = (key: string) => key.slice(key.indexOf(" ") + 1);
	for (const [was, now] of merged!) {
		const four = [was, ours!.get(was), theirs!.get(was), now];
		if (!four.every(key => key !== undefined)) continue;
		const [b, o, t, m] = four.map(key => title(key!)) as [string, string, string, string];
		if (o !== t && squareCloses(b, o, t, m)) for (const one of [b, o, t, m]) titles.add(one);
	}
	return titles;
}
