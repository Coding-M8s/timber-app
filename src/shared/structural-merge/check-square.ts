/**
 * Whether a text both sides edited holds what each did to it and nothing else:
 * what turned base into ours must be what turned theirs into the merge, and
 * what turned base into theirs what turned ours into it. Pure.
 */

import { matchLines } from "../../mainview/line-match";

/** The words of a text, its layout and the markers that carry a comment on to the next line left out. */
export function wordsIn(text: string): string[] {
	return text.replace(/\n[ \t]*(?:\*(?!\/)|\/\/)(?=\s|$)/g, "\n").match(/[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/gu) ?? [];
}

/** Of the ways round a run that repeats what is beside it may be read, one and the same. */
function turned(words: readonly string[]): string {
	return words.map((_, at) => [...words.slice(at), ...words.slice(0, at)].join(" ")).sort()[0] ?? "";
}

interface Run { gone: string[]; come: string[] }

/** The runs of words removed and put in, in order, on the way from one text to another. */
function runs(from: readonly string[], to: readonly string[]): Run[] {
	const matched = matchLines(from, to);
	const found: Run[] = [];
	let next = 0;
	let come: string[] = [];
	const flush = (end: number) => {
		if (end > next || come.length > 0) found.push({ gone: from.slice(next, end), come });
		come = [];
	};
	matched.forEach((at, index) => {
		if (at === null) {
			come.push(to[index]!);
			return;
		}
		flush(at);
		next = at + 1;
	});
	flush(from.length);
	return found;
}

/** Runs longer than this are compared as they are read. */
const TURNED_WORDS = 60;

const said = (words: readonly string[]) => words.length > TURNED_WORDS ? words.join(" ") : turned(words);
const written = (found: readonly Run[]) => JSON.stringify(found.map(run => [said(run.gone), said(run.come)]));

/** Whether every word of `part` stands in `whole`, in order. */
export function within(part: readonly string[], whole: readonly string[]): boolean {
	let next = 0;
	for (const word of whole) if (word === part[next]) next++;
	return next === part.length;
}

/** The merge is one side's text, which holds all the other wrote and lacks what it removed. */
function covers(base: readonly string[], smaller: readonly string[], larger: readonly string[]): boolean {
	return within(smaller, larger) && runs(base, smaller).every(run => run.gone.length === 0 || runs(base, larger).some(other => within(run.gone, other.gone)));
}

export function squareCloses(base: string, ours: string, theirs: string, merged: string): boolean {
	const [b, o, t, m] = [base, ours, theirs, merged].map(wordsIn) as [string[], string[], string[], string[]];
	const same = (one: string[], other: string[]) => one.join(" ") === other.join(" ");
	if (same(m, t) && covers(b, o, t)) return true;
	if (same(m, o) && covers(b, t, o)) return true;
	return written(runs(b, o)) === written(runs(t, m)) && written(runs(b, t)) === written(runs(o, m));
}
