/**
 * Two edits of a unit whose text around its lists both changed: the text and
 * the lists are merged as one run of words, a list being one word of it. Pure.
 */

import type { Merge, MergeUnits, Place } from "./merge-context";
import { mergeList } from "./merge-list";
import { pairLists } from "./merge-pair";
import { mergeWordRuns } from "./merge-tokens";
import { wordsOf, type Mode, type Word, type Words } from "./merge-words";
import { printList, type List, type Part, type Unit } from "./outline";
import { refuse } from "./refusal";

const listsOf = (unit: Unit) => unit.parts.filter((part): part is List => typeof part !== "string");

/** A unit as words, each list the word `name` gives it. */
function sequence(unit: Unit, mode: Mode, name: (index: number) => string): Words {
	const words: Word[] = [];
	let space = "";
	let list = 0;
	for (const part of unit.parts) {
		if (typeof part !== "string") {
			words.push({ space, word: name(list++) });
			space = "";
			continue;
		}
		const found = wordsOf(part, mode);
		if (found.words.length === 0) space += found.end;
		else {
			words.push({ space: space + found.words[0]!.space, word: found.words[0]!.word }, ...found.words.slice(1));
			space = found.end;
		}
	}
	return { words, end: space };
}

interface Side {
	lists: List[];
	/** For each base list, the side's, if it still has it. */
	of: (number | null)[];
}

function sideOf(base: readonly List[], unit: Unit): Side {
	const lists = listsOf(unit);
	return { lists, of: pairLists(base, lists) };
}

const named = (side: Side, mark: string) => (index: number) => {
	const was = side.of.indexOf(index);
	return was < 0 ? `\0${mark}${index}` : `\0${was}`;
};

interface Sides { base: List[]; ours: Side; theirs: Side }

/** A list one side took away must be one the other side left as it was. */
function checkRemoved({ base, ours, theirs }: Sides): void {
	base.forEach((list, index) => {
		for (const [mine, other] of [[ours, theirs], [theirs, ours]] as const) {
			const kept = other.of[index];
			if (mine.of[index] === null && kept !== null && printList(other.lists[kept!]!) !== printList(list)) refuse(`One side removed ${list.name}, which the other side changed.`);
		}
	});
}

/** The list a word of the merge stands for: base's, merged, or one that one side brought. */
function listOf(word: string, sides: Sides, merge: Merge, units: MergeUnits): List {
	const mark = word[1]!;
	if (mark === "o" || mark === "t") return (mark === "o" ? sides.ours : sides.theirs).lists[Number(word.slice(2))]!;
	const index = Number(word.slice(1));
	const [mine, other] = [sides.ours.of[index], sides.theirs.of[index]];
	const was = sides.base[index]!;
	return mergeList(was, mine === null ? was : sides.ours.lists[mine!]!, other === null ? was : sides.theirs.lists[other!]!, merge, units);
}

/** The merged unit, or null when the words of the two sides touch. */
export function mergeParts(base: Unit, ours: Unit, theirs: Unit, mode: Mode, merge: Merge, units: MergeUnits, place: Place): Unit | null {
	const lists = listsOf(base);
	const sides: Sides = { base: lists, ours: sideOf(lists, ours), theirs: sideOf(lists, theirs) };
	checkRemoved(sides);
	const merged = mergeWordRuns(sequence(base, mode, index => `\0${index}`), sequence(ours, mode, named(sides.ours, "o")), sequence(theirs, mode, named(sides.theirs, "t")), mode);
	if (!merged) return null;
	const marks = merged.words.filter(one => one.word.startsWith("\0")).map(one => one.word);
	if (new Set(marks).size !== marks.length) refuse(`The two changes would put a list twice in "${place.label}" (line ${place.line}).`);
	const parts: Part[] = [];
	let text = "";
	for (const { space, word } of merged.words) {
		if (!word.startsWith("\0")) text += space + word;
		else {
			parts.push(text + space, listOf(word, sides, merge, units));
			text = "";
		}
	}
	parts.push(text + merged.end);
	return { parts: parts.filter(part => part !== "") };
}
