/** What each side changed of a sequence of words: runs of base's words, and what stands there instead. Pure. */

import { matchLines } from "../../mainview/line-match";
import type { Mode, Word } from "./merge-words";

export interface Hunk {
	side: "ours" | "theirs";
	/** The base words it replaces, from `from` up to `to`; equal for an insertion. */
	from: number;
	to: number;
	words: Word[];
}

/** The punctuation that sets code apart enough for two changes on either side of it. */
const SEPARATORS = new Set([",", ";", "&&", "||", "?", ":", "(", ")", "[", "]", "{", "}"]);

/** Whether a sentence ends with the word at `index`. */
export function endsSentence(words: readonly Word[], index: number): boolean {
	const next = words[index + 1];
	return words[index]?.prose === true && /^[.!?:]$/.test(words[index]!.word) && (next === undefined || next.space !== "" || next.word === "");
}

/** Whether a sentence, or a line, starts at `index`. */
export function startsSentence(words: readonly Word[], index: number): boolean {
	return index === 0 || endsSentence(words, index - 1) || (words[index]?.space.includes("\n") ?? false);
}

/** Whether the words between two changes are enough to tell that neither was made with the other in mind. */
export function apart(base: readonly Word[], from: number, to: number, mode: Mode): boolean {
	const between = base.slice(from, to);
	if (mode === "code" && !between.every(one => one.prose)) return between.length >= 2 || between.some(one => SEPARATORS.has(one.word));
	const bounded = between.some((one, index) => (/^[,;]$/.test(one.word) && base[from + index + 1]?.space !== "") || endsSentence(base, from + index) || /\n[^\S\n]*(?:\*|\/\/)?[^\S\n]*\n/.test(one.space));
	return bounded || between.filter(one => /[\p{L}\p{N}]/u.test(one.word)).length >= 2;
}

/** How many words earlier a run of new words may be read so that it is whole sentences; 0 when none. */
function back(side: readonly Word[], matched: readonly (number | null)[], start: number, end: number): number {
	const whole = (from: number) => startsSentence(side, from) && endsSentence(side, from + (end - start) - 1);
	let by = 0;
	while (!whole(start - by) && matched[start - by - 1] !== null && start - by > 0 && side[start - by - 1]!.word === side[end - by - 1]!.word) by++;
	return whole(start - by) ? by : 0;
}

/** Reads ", new" behind an item as "new ," behind its comma, where a boundary tells the two sides apart. */
function pastSeparator(side: readonly Word[], matched: (number | null)[], start: number, end: number): boolean {
	const word = side[start]!.word;
	if (!/^[,;]$/.test(word) || matched[end] == null || side[end]!.word !== word) return false;
	matched[start] = matched[end]!;
	matched[end] = null;
	return true;
}

/**
 * A run of new words may be read as starting earlier or later where it repeats
 * what is beside it. It is read as whole sentences where it can be.
 */
function slid(side: readonly Word[], matched: (number | null)[]): void {
	for (let start = 1; start < side.length; start++) {
		if (matched[start] !== null || matched[start - 1] === null) continue;
		let end = start;
		while (end < side.length && matched[end] === null) end++;
		if (pastSeparator(side, matched, start, end)) {
			start = end;
			continue;
		}
		const by = back(side, matched, start, end);
		for (let step = 1; step <= by; step++) {
			matched[end - step] = matched[start - step]!;
			matched[start - step] = null;
		}
		start = end;
	}
}

export interface Changed {
	hunks: Hunk[];
	/** The side's word for each base word it kept. */
	kept: Map<number, Word>;
}

export function changes(base: readonly Word[], side: readonly Word[], which: Hunk["side"]): Changed {
	const matched = matchLines(base.map(one => one.word), side.map(one => one.word));
	slid(side, matched);
	const found: Changed = { hunks: [], kept: new Map() };
	let next = 0;
	let added: Word[] = [];
	const flush = (to: number) => {
		if (to > next || added.length > 0) found.hunks.push({ side: which, from: next, to, words: added });
		added = [];
	};
	matched.forEach((from, index) => {
		if (from === null) {
			added.push(side[index]!);
			return;
		}
		flush(from);
		found.kept.set(from, side[index]!);
		next = from + 1;
	});
	flush(base.length);
	return found;
}
