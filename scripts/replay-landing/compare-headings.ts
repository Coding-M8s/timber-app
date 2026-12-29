// A wrong Markdown file that differs only in the heading a side's addition stands under (issue 1537): the answer
// keeps each where its side wrote it, and the landed file has one under another. Told apart, still wrong. Pure.

/** A heading, or a paragraph with the blocks up to the next one. */
export interface Placed {
	text: string;
	/** The headings it stands under, of every level. */
	under: string;
	heading: boolean;
}

export interface Outlines {
	base: Placed[];
	ours: Placed[];
	theirs: Placed[];
	answer: Placed[];
	landed: Placed[];
}

const placeOf = ({ text, under }: Placed): string => `${under}\u0001${text}`;

function times(all: string[]): Map<string, number> {
	const found = new Map<string, number>();
	for (const one of all) found.set(one, (found.get(one) ?? 0) + 1);
	return found;
}

const same = (a: string[], b: string[]): boolean => a.length === b.length && a.every((one, at) => one === b[at]);

/** What the side has more often than the base, by `key`. */
function addedTo(base: Placed[], side: Placed[], key: (one: Placed) => string): Placed[] {
	const [before, now] = [times(base.map(key)), times(side.map(key))];
	return side.filter(one => now.get(key(one))! > (before.get(key(one)) ?? 0));
}

/** Whether the answer has the side's blocks in the side's order, and what it added in one piece still in one. */
function keepsSide(base: Placed[], side: Placed[], answer: Placed[]): boolean {
	const [here, there] = [side.map(placeOf), answer.map(placeOf)];
	const [ofSide, ofAnswer] = [new Set(here), new Set(there)];
	const added = new Set(addedTo(base, side, placeOf));
	if (![...added].every(one => ofAnswer.has(placeOf(one)))) return false;
	if (!same(here.filter(place => ofAnswer.has(place)), there.filter(place => ofSide.has(place)))) return false;
	const next = new Set(there.map((place, at) => `${place}\u0002${there[at + 1]}`));
	return side.every((one, at) => {
		const after = side[at + 1];
		const together = after && !one.heading && !after.heading && one.under === after.under && added.has(one) && added.has(after);
		return !together || next.has(`${placeOf(one)}\u0002${placeOf(after)}`);
	});
}

/** Whether the answer is the landed file but for additions that stand under the heading their own side gave them. */
export function ownHeadings({ base, ours, theirs, answer, landed }: Outlines): boolean {
	const texts = (all: Placed[]) => all.map(({ text }) => text).sort();
	if (!same(texts(answer), texts(landed))) return false;
	const known = new Set([...ours, ...theirs].map(placeOf));
	if (!answer.every(one => known.has(placeOf(one)))) return false;
	if (!keepsSide(base, ours, answer) || !keepsSide(base, theirs, answer)) return false;
	const there = new Set(landed.map(placeOf));
	return [ours, theirs].some(side => addedTo(base, side, one => one.text).some(one => !there.has(placeOf(one))));
}
