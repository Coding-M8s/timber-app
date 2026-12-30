/** Where the entries both sides leave of a list, and the ones they add, come to stand. Pure. */

import type { Matches } from "./match";
import { refuse } from "./refusal";

/** The base entries of a side that are left, in its order. */
function left(matches: Matches, survivors: ReadonlySet<number>): number[] {
	return matches.filter((match): match is number => match !== null && survivors.has(match));
}

const ascending = (order: readonly number[]) => order.every((value, index) => index === 0 || order[index - 1]! < value);

export interface Frame {
	/** The base entries that are left, in the order they end up in. */
	order: number[];
	reordered: boolean;
}

/** The order of the side that reordered them, or base's when neither did. */
export function frameOrder(ours: Matches, theirs: Matches, survivors: ReadonlySet<number>, name: string): Frame {
	const [mine, other] = [left(ours, survivors), left(theirs, survivors)];
	if (ascending(mine)) return { order: other, reordered: !ascending(other) };
	if (!ascending(other) && mine.join() !== other.join()) refuse(`Both sides reordered ${name} differently.`);
	return { order: mine, reordered: true };
}

/** The entries a side added, by the base entry left in front of them, or -1 for the start. */
export function additions(matches: Matches, survivors: ReadonlySet<number>): Map<number, number[]> {
	const found = new Map<number, number[]>();
	let behind = -1;
	matches.forEach((match, index) => {
		if (match !== null) {
			if (survivors.has(match)) behind = match;
			return;
		}
		const run = found.get(behind);
		if (run) run.push(index);
		else found.set(behind, [index]);
	});
	return found;
}
