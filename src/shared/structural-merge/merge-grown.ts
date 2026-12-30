/**
 * A test one side renamed and rewrote so far that it no longer looks like
 * itself. What the other side changed in it shows which new test it became:
 * the one that holds those statements as base had them. Pure.
 */

import { matchLines } from "../../mainview/line-match";
import type { Matches } from "./match";
import { printUnit, type Entry, type List } from "./outline";

export interface Following {
	list: List;
	matches: Matches;
	at: Map<number, number>;
}

const wordsOf = (text: string) => text.match(/[\p{L}\p{N}_$]+|\S/gu) ?? [];

const textOf = (entry: Entry) => wordsOf(entry.comment + printUnit(entry.unit)).join(" ");

/** A test's words but for its title, punctuation left out, which any two tests share. */
const bodyOf = (entry: Entry) => printUnit(entry.unit).replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/, "").match(/[\p{L}\p{N}_$]+/gu) ?? [];

const statementsOf = (entry: Entry) => entry.unit.parts.flatMap(part => typeof part !== "string" && part.what === "statements" ? part.entries : []);

/** Whether each of the statements stands in the test exactly once, word for word. */
function holdsOnce(test: Entry, statements: readonly Entry[]): boolean {
	const there = statementsOf(test).map(textOf);
	return statements.every(statement => there.filter(text => text === textOf(statement)).length === 1);
}

/** Whether the new test keeps half of the old one's words, in order. */
function keepsHalf(old: Entry, test: Entry): boolean {
	const [was, now] = [bodyOf(old), bodyOf(test)];
	return matchLines(was, now).filter(from => from !== null).length * 2 >= was.length;
}

/** The new entries of a side that stand between the same entries of base as the gone one did. */
function newAt(side: Following, gone: number): number[] {
	const before = side.matches.findLastIndex(match => match !== null && match < gone);
	const after = side.matches.findIndex(match => match !== null && match > gone);
	return side.matches.flatMap((match, index) => match === null && index > before && (after < 0 || index < after) ? [index] : []);
}

/** Which new test of `side` the test of base became, going by what `other` changed in it. */
function grownFrom(base: Entry, gone: number, side: Following, other: Entry): number | null {
	const theirs = new Set(statementsOf(other).map(textOf));
	const touched = statementsOf(base).filter(statement => !theirs.has(textOf(statement)));
	if (touched.length === 0) return null;
	const found = newAt(side, gone).filter(index => {
		const test = side.list.entries[index]!;
		return test.kind === "Test" && keepsHalf(base, test) && holdsOnce(test, touched);
	});
	return found.length === 1 ? found[0]! : null;
}

/** Matches, on the side that lost a test the other changed, the new test it grew into. */
export function followGrown(base: List, ours: Following, theirs: Following): void {
	for (const [side, other] of [[ours, theirs], [theirs, ours]] as const) {
		base.entries.forEach((entry, gone) => {
			const changed = other.at.get(gone);
			if (entry.kind !== "Test" || side.at.has(gone) || changed === undefined) return;
			const found = grownFrom(entry, gone, side, other.list.entries[changed]!);
			if (found === null) return;
			side.matches[found] = gone;
			side.at.set(gone, found);
		});
	}
}
