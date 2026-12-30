/**
 * Two expectations the sides added about one and the same thing that expect
 * two different outcomes: at most one can hold. Pure.
 */

import type { Four, Lists } from "./check-lists";
import type { List } from "./outline";

const EXPECT = /\bexpect(?:\.soft)?\s*\(/g;

/** Where the bracket opened before `from` closes, strings skipped; the end of the text when it does not. */
function closing(text: string, from: number): number {
	let depth = 1;
	const signs = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|[()]/g;
	signs.lastIndex = from;
	for (let found = signs.exec(text); found; found = signs.exec(text)) {
		if (found[0] === "(") depth++;
		else if (found[0] === ")" && --depth === 0) return found.index;
	}
	return text.length;
}

const squeezed = (text: string) => text.replace(/\s+/g, "");

/** Each expectation of a text: what it is about, and what it says of it, layout aside. */
function expectations(text: string): [string, string][] {
	return [...text.matchAll(EXPECT)].map(found => {
		const from = found.index + found[0].length;
		const to = closing(text, from);
		const rest = /^(?:\s*\.\s*[\w$]+(?:\s*\()?)+/.exec(text.slice(to + 1))?.[0] ?? "";
		const end = rest.endsWith("(") ? closing(text, to + 1 + rest.length) + 1 : to + 1 + rest.length;
		return [squeezed(text.slice(from, to)), squeezed(text.slice(to + 1, end))];
	});
}

/** Each entry's own words; what stands in a list inside it is judged in that list. */
const textsOf = (lists: readonly List[]) => lists.flatMap(list => list.entries.map(entry => entry.unit.parts.map(part => typeof part === "string" ? part : "§").join("")));

export function twoOutcomes([base, ours, theirs]: Four<Lists>): string | null {
	for (const path of new Set([...ours.keys()].filter(one => theirs.has(one)))) {
		const had = new Set(textsOf(base.get(path) ?? []));
		const [mine, other] = [ours, theirs].map(side => textsOf(side.get(path)!).filter(text => !had.has(text))) as [string[], string[]];
		const added = [mine.filter(text => !other.includes(text)), other.filter(text => !mine.includes(text))].map(texts => texts.flatMap(expectations));
		const clash = added[0]!.find(([about, says]) => added[1]!.some(([also, else_]) => also === about && else_ !== says));
		if (clash) return `Each side expects something else of "${clash[0].slice(0, 60)}".`;
	}
	return null;
}
