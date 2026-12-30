/**
 * Entries both sides took out of a list, and what each put in their place. Two
 * different things in one place are two answers to one question, so keeping
 * both would be a guess. Pure.
 */

import type { Entry, List } from "./outline";
import { refuse } from "./refusal";

/** The base entry that is left in front of each entry that is not, or -1 for the start. */
function behindOf(entries: readonly Entry[], left: ReadonlySet<number>): number[] {
	let behind = -1;
	return entries.map((_, index) => {
		const found = behind;
		if (left.has(index)) behind = index;
		return found;
	});
}

export interface Removals {
	base: List;
	/** The base entries each side still has. */
	ours: { has: (index: number) => boolean };
	theirs: { has: (index: number) => boolean };
	/** The base entries both still have. */
	left: ReadonlySet<number>;
}

/** What a side added at one place: all of it, and what of it the other side did not add too. */
export interface Put {
	any: boolean;
	own: readonly Entry[];
}

/**
 * Refuses a place where each side removed something and put something else,
 * not the very same, and one where both removed an entry without a name and
 * one side put something there: that side changed what the other removed.
 */
export function checkReplaced({ base, ours: mine, theirs: other, left }: Removals, behind: number, ours: Put, theirs: Put): void {
	if (ours.own.length === 0 && theirs.own.length === 0) return;
	const places = behindOf(base.entries, left);
	const here = base.entries.map((entry, index) => ({ entry, index })).filter(({ index }) => places[index] === behind && !left.has(index));
	if (ours.any && theirs.any) {
		const [gone, too] = [here.find(({ index }) => !mine.has(index)), here.find(({ index }) => !other.has(index))];
		if (gone && too) refuse(`Both sides replaced ${gone.entry.label} in ${base.name} differently.`);
		return;
	}
	const both = here.find(({ entry, index }) => entry.key === null && !mine.has(index) && !other.has(index));
	if (both) refuse(`Both sides removed ${both.entry.label} from ${base.name}, and one side put something else in its place.`);
}
