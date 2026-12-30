/**
 * Git's line rules, without Git: the three-way merge of lines `git merge-file`
 * makes, when it makes one without a conflict. Pure.
 */

import { matchLines } from "../../mainview/line-match";

/** Lines of base from `from` up to `to`, replaced by `lines` on one side. */
interface Hunk {
	side: 0 | 1;
	from: number;
	to: number;
	lines: string[];
}

/**
 * The merge of `ours` and `theirs`, both edited from `base`, or null when their
 * changes touch or overlap and are not the same. Line ends are part of a line.
 */
export function mergeLines(base: string, ours: string, theirs: string): string | null {
	const lines = linesOf(base);
	const hunks = [...hunksOf(lines, linesOf(ours), 0), ...hunksOf(lines, linesOf(theirs), 1)].sort((a, b) => a.from - b.from || a.to - b.to);
	const merged: string[] = [];
	let done = 0;
	for (const group of groupsOf(hunks)) {
		const from = group[0]!.from;
		const to = Math.max(...group.map(hunk => hunk.to));
		const taken = resolve(lines, group, from, to);
		if (taken === null) return null;
		merged.push(...lines.slice(done, from), ...taken);
		done = to;
	}
	merged.push(...lines.slice(done));
	return merged.join("");
}

export function linesOf(text: string): string[] {
	return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/** What a group of touching hunks becomes, or null when the two sides made it two different things. */
function resolve(base: readonly string[], group: readonly Hunk[], from: number, to: number): string[] | null {
	const [ours, theirs] = [0, 1].map(side => group.filter(hunk => hunk.side === side));
	if (theirs!.length === 0) return apply(base, ours!, from, to);
	if (ours!.length === 0) return apply(base, theirs!, from, to);
	const mine = apply(base, ours!, from, to);
	const other = apply(base, theirs!, from, to);
	return mine.length === other.length && mine.every((line, index) => line === other[index]) ? mine : null;
}

function apply(base: readonly string[], hunks: readonly Hunk[], from: number, to: number): string[] {
	const result: string[] = [];
	let at = from;
	for (const hunk of hunks) {
		result.push(...base.slice(at, hunk.from), ...hunk.lines);
		at = hunk.to;
	}
	result.push(...base.slice(at, to));
	return result;
}

/** Hunks that touch or overlap, one after the other. */
function groupsOf(hunks: readonly Hunk[]): Hunk[][] {
	const groups: Hunk[][] = [];
	let end = -1;
	for (const hunk of hunks) {
		if (hunk.from <= end) groups[groups.length - 1]!.push(hunk);
		else groups.push([hunk]);
		end = Math.max(end, hunk.to);
	}
	return groups;
}

function hunksOf(base: readonly string[], side: readonly string[], which: 0 | 1): Hunk[] {
	const matched = matchLines(base, side);
	const hunks: Hunk[] = [];
	let next = 0;
	let added: string[] = [];
	const flush = (to: number) => {
		if (to > next || added.length > 0) hunks.push({ side: which, from: next, to, lines: added });
		added = [];
	};
	matched.forEach((line, index) => {
		if (line === null) {
			added.push(side[index]!);
			return;
		}
		flush(line);
		next = line + 1;
	});
	flush(base.length);
	return settled(base, hunks);
}

/**
 * Where lines repeat, a run of added or gone lines can stand in more than one
 * place. Git puts it where it meets another change of its side, joining the
 * two, and otherwise as far down as it goes, so the same is done here.
 */
function settled(base: readonly string[], hunks: readonly Hunk[]): Hunk[] {
	const placed: Hunk[] = [];
	for (let index = 0; index < hunks.length; index++) {
		const before = placed.at(-1);
		const hunk = placeOf(base, hunks[index]!, before?.to ?? 0, hunks[index + 1]?.from ?? base.length);
		if (before && hunk.from === before.to) placed[placed.length - 1] = { side: hunk.side, from: before.from, to: hunk.to, lines: [...before.lines, ...hunk.lines] };
		else placed.push(hunk);
	}
	return placed;
}

function placeOf(base: readonly string[], hunk: Hunk, low: number, high: number): Hunk {
	const added = hunk.from === hunk.to;
	if (!added && hunk.lines.length > 0) return hunk;
	const slide = added ? slideAdded : slideGone;
	let top = hunk;
	for (let up = slide(base, top, -1); up && up.from >= low; up = slide(base, top, -1)) top = up;
	let place = top;
	// Only a change on this side is met: `low` and `high` are where its neighbours are, or the ends of the file.
	while (!(low > 0 && place.from === low) && !(high < base.length && place.to === high)) {
		const down = slide(base, place, 1);
		if (!down || down.to > high) break;
		place = down;
	}
	return place;
}

/** A run of added lines one line up or down, or null when the lines there do not allow it. */
function slideAdded(base: readonly string[], hunk: Hunk, step: 1 | -1): Hunk | null {
	const lines = [...hunk.lines];
	if (step === 1) {
		if (hunk.from >= base.length || lines[0] !== base[hunk.from]) return null;
		lines.push(lines.shift()!);
	} else {
		if (hunk.from === 0 || lines.at(-1) !== base[hunk.from - 1]) return null;
		lines.unshift(lines.pop()!);
	}
	return { side: hunk.side, from: hunk.from + step, to: hunk.to + step, lines };
}

/** A run of gone lines one line up or down, or null when the lines there do not allow it. */
function slideGone(base: readonly string[], hunk: Hunk, step: 1 | -1): Hunk | null {
	const { from, to } = hunk;
	const same = step === 1 ? to < base.length && base[from] === base[to] : from > 0 && base[from - 1] === base[to - 1];
	return same ? { side: hunk.side, from: from + step, to: to + step, lines: hunk.lines } : null;
}
