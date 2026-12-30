/**
 * A three-way merge of words, for the parts of one line, sentence, or
 * statement that Git's line rules cannot keep apart. Changes that stand apart
 * are both kept; changes that touch are refused, but for the cases where
 * keeping both needs no guess. Pure.
 */

import { matchLines } from "../../mainview/line-match";
import { apart, changes, endsSentence, startsSentence, type Hunk } from "./merge-hunks";
import { textOf, wordsOf, type Mode, type Word, type Words } from "./merge-words";
import { mergeSpace } from "./space";

const same = (one: readonly Word[], other: readonly Word[]) => one.length === other.length && one.every((word, index) => word.word === other[index]!.word);

/** Whether every word of `part` stands in `whole`, in order. */
export function held(part: readonly Word[], whole: readonly Word[]): boolean {
	let next = 0;
	for (const one of whole) if (one.word === part[next]?.word) next++;
	return next === part.length;
}

const named = (words: readonly Word[]) => words.filter(one => /[\p{L}\p{N}]/u.test(one.word)).length;

/** What a side has in place of base's words from `from` up to `to`. */
function version(base: readonly Word[], hunks: readonly Hunk[], from: number, to: number): Word[] {
	const found: Word[] = [];
	let at = from;
	for (const hunk of hunks) {
		found.push(...base.slice(at, hunk.from), ...hunk.words);
		at = hunk.to;
	}
	found.push(...base.slice(at, to));
	return found;
}

const sentences = (words: readonly Word[]) => words.length > 0 && endsSentence(words, words.length - 1);

/** Two runs that share most of their words, in order, are two ways of saying one thing, not two things to say. */
function alike(one: readonly Word[], other: readonly Word[]): boolean {
	const [a, b] = [one, other].map(run => run.filter(word => /[\p{L}\p{N}]/u.test(word.word)).map(word => word.word)) as [string[], string[]];
	const shared = matchLines(a, b).filter(at => at !== null).length;
	return shared > 0.6 * Math.min(a.length, b.length);
}

/** Two new runs of whole sentences at one place, or one behind a rewrite that ends a sentence: both, in that order. */
function following(base: readonly Word[], ours: Hunk, theirs: Hunk): Word[] | null {
	const inserts = (hunk: Hunk) => hunk.from === hunk.to && sentences(hunk.words);
	if (inserts(ours) && inserts(theirs) && ours.from === theirs.from && startsSentence(base, ours.from) && !alike(ours.words, theirs.words)) return [...ours.words, ...theirs.words];
	for (const [rewrite, added] of [[ours, theirs], [theirs, ours]] as const) {
		if (rewrite.from < rewrite.to && inserts(added) && added.from === rewrite.to && sentences(rewrite.words)) return [...rewrite.words, ...added.words];
	}
	return null;
}

/** The larger of two changes of one place, when it holds all of the smaller and that says enough to be no chance. */
function holding(ours: readonly Hunk[], theirs: readonly Hunk[], mine: Word[], other: Word[]): Word[] | null {
	const [a, b] = [ours.flatMap(hunk => hunk.words), theirs.flatMap(hunk => hunk.words)];
	if (Math.min(named(a), named(b)) < 3) return null;
	if (held(a, b) && held(mine, other)) return other;
	return held(b, a) && held(other, mine) ? mine : null;
}

/** What one cluster of touching changes becomes, or null when the sides disagree there. */
function resolved(base: readonly Word[], cluster: readonly Hunk[], from: number, to: number): Word[] | null {
	const [ours, theirs] = (["ours", "theirs"] as const).map(side => cluster.filter(hunk => hunk.side === side)) as [Hunk[], Hunk[]];
	if (theirs.length === 0) return version(base, ours, from, to);
	if (ours.length === 0) return version(base, theirs, from, to);
	const [mine, other] = [version(base, ours, from, to), version(base, theirs, from, to)];
	if (same(mine, other)) return mine;
	const larger = holding(ours, theirs, mine, other);
	if (larger) return larger;
	const both = ours.length === 1 && theirs.length === 1 ? following(base, ours[0]!, theirs[0]!) : null;
	return both && [...version(base, [], from, Math.min(ours[0]!.from, theirs[0]!.from)), ...both];
}

/** Changes that do not stand apart from one of the other side, gathered. */
function clusters(base: readonly Word[], hunks: readonly Hunk[], mode: Mode): Hunk[][] {
	const found: Hunk[][] = [];
	for (const hunk of hunks) {
		const last = found.at(-1);
		const end = last && Math.max(...last.map(one => one.to));
		const near = last && (hunk.from < end! || (!apart(base, end!, hunk.from, mode) && last.some(one => one.side !== hunk.side)));
		if (near) last.push(hunk);
		else found.push([hunk]);
	}
	return found;
}

/** The merge of two edits of a run of words, or null when they touch in a way that would need a guess. */
export function mergeWordRuns(base: Words, ours: Words, theirs: Words, mode: Mode): Words | null {
	const [mine, other] = [changes(base.words, ours.words, "ours"), changes(base.words, theirs.words, "theirs")];
	const hunks = [...mine.hunks, ...other.hunks].sort((a, b) => a.from - b.from || a.to - b.to || (a.side === "ours" ? -1 : 1));
	const kept = (index: number): Word => {
		const one = base.words[index]!;
		return { ...one, space: mergeSpace(one.space, mine.kept.get(index)?.space ?? one.space, other.kept.get(index)?.space ?? one.space) };
	};
	const words: Word[] = [];
	let done = 0;
	for (const cluster of clusters(base.words, hunks, mode)) {
		const [from, to] = [cluster[0]!.from, Math.max(...cluster.map(hunk => hunk.to))];
		const taken = resolved(base.words, cluster, from, to);
		if (taken === null) return null;
		for (; done < from; done++) words.push(kept(done));
		words.push(...taken);
		done = to;
	}
	for (; done < base.words.length; done++) words.push(kept(done));
	return { words, end: mergeSpace(base.end, ours.end, theirs.end) };
}

export function mergeTokens(base: string, ours: string, theirs: string, mode: Mode): string | null {
	const merged = mergeWordRuns(wordsOf(base, mode), wordsOf(ours, mode), wordsOf(theirs, mode), mode);
	return merged && textOf(merged);
}
