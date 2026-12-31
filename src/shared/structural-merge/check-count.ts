/** How often a thing may stand in a merge, given how often it stands in base and on each side. Pure. */

export type Tally = Map<string, number>;

export function tallyOf(things: Iterable<string>): Tally {
	const tally: Tally = new Map();
	for (const thing of things) tally.set(thing, (tally.get(thing) ?? 0) + 1);
	return tally;
}

/** How often each text stands among the things wanted, without a list of them first. */
export function tallyTexts<Thing extends { text: string }>(things: readonly Thing[], wanted: (thing: Thing) => boolean): Tally {
	const tally: Tally = new Map();
	for (const thing of things) if (wanted(thing)) tally.set(thing.text, (tally.get(thing.text) ?? 0) + 1);
	return tally;
}

/** The least and the most: one side's change where only one changed it, else both, or at least the larger of two that agree. */
function allowed(b: number, o: number, t: number): [number, number] {
	if (o === b) return [t, t];
	if (t === b) return [o, o];
	const mine = o - b;
	const other = t - b;
	const both = Math.max(0, b + mine + other);
	if (Math.sign(mine) !== Math.sign(other)) return [both, both];
	const larger = b + (mine > 0 ? Math.max(mine, other) : Math.min(mine, other));
	return mine > 0 ? [larger, both] : [both, larger];
}

/** What one side took out of base and put in, by thing. */
export interface Change {
	gone: Tally;
	added: Tally;
}

function add(tally: Tally, thing: string, count: number): void {
	tally.set(thing, (tally.get(thing) ?? 0) + count);
}

/** What the lines put in have less and more of than the lines they stand for. */
function changeIn(was: readonly string[], now: readonly string[], change: Change): void {
	const [before, after] = [tallyOf(was), tallyOf(now)];
	for (const thing of new Set([...before.keys(), ...after.keys()])) {
		const more = (after.get(thing) ?? 0) - (before.get(thing) ?? 0);
		if (more !== 0) add(more > 0 ? change.added : change.gone, thing, Math.abs(more));
	}
}

/**
 * A side's change, run of changed lines by run: `base` and `side` hold the
 * things of each line, and `matched` names the line of base each line of the
 * side is, or null. What a run only moves about inside itself is no change.
 */
export function changeOf(base: readonly (readonly string[])[], side: readonly (readonly string[])[], matched: readonly (number | null)[]): Change {
	const change: Change = { gone: new Map(), added: new Map() };
	let [from, start] = [0, 0];
	const run = (to: number, end: number) => {
		if (to > from || end > start) changeIn(base.slice(from, to).flat(), side.slice(start, end).flat(), change);
	};
	matched.forEach((line, at) => {
		if (line === null) return;
		run(line, at);
		[from, start] = [line + 1, at + 1];
	});
	run(base.length, side.length);
	return change;
}

/** A sign, as a bracket or a slash is: with no letter or digit in it, it names nothing. */
const SIGN = /^[^\p{L}\p{N}]+$/u;

/**
 * The least and the most of a sign by what each side took out and put in. What
 * both took out may be one thing or two, and so may what both put in. Wider
 * than `allowed` only for a sign that a side both took out and put in, as when
 * both removed one function and one of them wrote a comment elsewhere. Not for
 * a name, a number, or a text: of those, one side removing what the other
 * moved and changed must stay a miscount.
 */
function allowedByChange(thing: string, b: number, ours: Change, theirs: Change): [number, number] {
	const [ro, ao, rt, at] = [ours.gone, ours.added, theirs.gone, theirs.added].map(tally => tally.get(thing) ?? 0) as [number, number, number, number];
	return [Math.max(0, b - ro - rt + Math.max(ao, at)), b - Math.max(ro, rt) + ao + at];
}

export interface Miscount {
	thing: string;
	lost: boolean;
}

/**
 * The first thing the merge has too little or too much of, or null when all
 * account. `changes` gives each side's change, asked for only when the counts
 * alone do not account for a sign.
 */
export function miscount(base: Tally, ours: Tally, theirs: Tally, merged: Tally, changes?: () => [Change, Change]): Miscount | null {
	let changed: [Change, Change] | undefined;
	for (const thing of new Set([...merged.keys(), ...ours.keys(), ...theirs.keys(), ...base.keys()])) {
		const b = base.get(thing) ?? 0;
		const [least, most] = allowed(b, ours.get(thing) ?? 0, theirs.get(thing) ?? 0);
		const found = merged.get(thing) ?? 0;
		if (found >= least && found <= most) continue;
		if (!changes || !SIGN.test(thing)) return { thing, lost: found < least };
		changed ??= changes();
		const [fewest, utmost] = allowedByChange(thing, b, ...changed);
		if (found < fewest || found > utmost) return { thing, lost: found < least };
	}
	return null;
}
