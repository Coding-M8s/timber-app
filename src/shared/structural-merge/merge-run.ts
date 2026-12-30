/**
 * The children of an element that are only text and `{expressions}` are one
 * sentence with holes in it, so it is merged as words, each expression one.
 * Pure.
 */

import { mergeWordRuns } from "./merge-tokens";
import { textOf, wordsOf, type Word, type Words } from "./merge-words";
import { printList, printUnit, type List } from "./outline";

/** Where the expression that opens at `from` ends, braces inside it counted; -1 when it does not. */
function closing(text: string, from: number): number {
	let depth = 0;
	for (let at = from; at < text.length; at++) {
		if (text[at] === "{") depth++;
		else if (text[at] === "}" && --depth === 0) return at + 1;
	}
	return -1;
}

function sentence(text: string): Words | null {
	const words: Word[] = [];
	let done = 0;
	let space = "";
	const take = (to: number) => {
		const found = wordsOf(text.slice(done, to), "prose");
		const [first, ...rest] = found.words;
		if (!first) space += found.end;
		else {
			words.push({ ...first, space: space + first.space }, ...rest);
			space = found.end;
		}
	};
	for (let at = text.indexOf("{"); at >= 0; at = text.indexOf("{", done)) {
		const end = closing(text, at);
		if (end < 0) return null;
		take(at);
		words.push({ space, word: text.slice(at, end) });
		space = "";
		done = end;
	}
	take(text.length);
	return { words, end: space };
}

const plain = (list: List) => list.what === "children" && list.entries.every(entry => !printUnit(entry.unit).includes("<"));

/** The merged text of three runs of children, or null when they are more than a sentence or their words touch. */
export function mergeRun(base: List, ours: List, theirs: List): string | null {
	const lists = [base, ours, theirs];
	if (!lists.every(plain)) return null;
	const [b, o, t] = lists.map(list => sentence(printList(list)));
	const merged = b && o && t ? mergeWordRuns(b, o, t, "prose") : null;
	return merged && textOf(merged);
}
