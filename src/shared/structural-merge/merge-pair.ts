/** Which list of a side's unit is which list of the unit it was edited from. Pure. */

import { printList, printUnit, type List } from "./outline";
import { refuse } from "./refusal";

const words = (list: List) => list.entries.flatMap(entry => printUnit(entry.unit).match(/[\p{L}\p{N}_$]+/gu) ?? []);

export function likeness(one: List, other: List): number {
	const [a, b] = [words(one), new Set(words(other))];
	return a.length === 0 ? 0 : a.filter(word => b.has(word)).length / Math.max(a.length, b.size);
}

/** The one list left that is most like `list`, or null when none is; two equally like it are no answer. */
function closest(list: List, lists: readonly List[], free: readonly number[], name: string): number | null {
	const scored = free.map(index => ({ index, score: likeness(list, lists[index]!) })).sort((a, b) => b.score - a.score);
	if (scored.length === 0 || scored[0]!.score === 0) return null;
	if (scored[1]?.score === scored[0]!.score) refuse(`It is not clear which of ${name} is which after one side's change.`);
	return scored[0]!.index;
}

/** For each list of the base unit, the index of the side's list it became, or null when the side has it no longer. */
export function pairLists(base: readonly List[], side: readonly List[]): (number | null)[] {
	const found: (number | null)[] = base.map(() => null);
	const free = (what: string) => side.flatMap((list, index) => list.what === what && !found.includes(index) ? [index] : []);
	const texts = side.map(printList);
	base.forEach((list, index) => {
		const equal = free(list.what).filter(at => texts[at] === printList(list));
		if (equal.length === 1) found[index] = equal[0]!;
	});
	for (const what of new Set(base.map(list => list.what))) {
		const left = base.flatMap((list, index) => list.what === what && found[index] === null ? [index] : []);
		// As many of a sort as there were are the same ones, in the same order.
		const byPlace = base.filter(list => list.what === what).length === side.filter(list => list.what === what).length;
		const open = free(what);
		left.forEach((index, at) => {
			// A list that shares no word with the one in its place is another list, moved there.
			const there = byPlace ? open[at] : undefined;
			const kept = there !== undefined && (base[index]!.entries.length === 0 || side[there]!.entries.length === 0 || likeness(base[index]!, side[there]!) > 0);
			found[index] = kept ? there : closest(base[index]!, side, free(what), base[index]!.name);
		});
	}
	return found;
}
