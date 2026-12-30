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

export interface Miscount {
	thing: string;
	lost: boolean;
}

/** The first thing the merge has too little or too much of, or null when all account. */
export function miscount(base: Tally, ours: Tally, theirs: Tally, merged: Tally): Miscount | null {
	for (const thing of new Set([...merged.keys(), ...ours.keys(), ...theirs.keys(), ...base.keys()])) {
		const [least, most] = allowed(base.get(thing) ?? 0, ours.get(thing) ?? 0, theirs.get(thing) ?? 0);
		const found = merged.get(thing) ?? 0;
		if (found < least || found > most) return { thing, lost: found < least };
	}
	return null;
}
