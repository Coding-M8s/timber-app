/** The words and signs of a file, for counting what a merge kept. Pure. */

import type { Tree, TreeCursor } from "@lezer/common";

export interface Token {
	text: string;
	/** A name in the code, not part of a comment or a string. */
	name: boolean;
	/** A name where it is defined. */
	defines: boolean;
}

/** Signs that only part one entry from the next, which a merge adds and takes as lists grow and shrink. */
const PARTING = new Set([",", ";", "|"]);
const WORDS = /[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/gu;
const NAME = /^[\p{L}_$#][\p{L}\p{N}_$]*$/u;

/** One token for each word that is not a name, however often it stands. */
const plain = new Map<string, Token>();

function addWords(tokens: Token[], text: string, from: number, places: number[] | undefined): void {
	for (const found of text.matchAll(WORDS)) {
		const word = found[0];
		if (PARTING.has(word)) continue;
		let token = plain.get(word);
		if (!token) plain.set(word, token = { text: word, name: false, defines: false });
		tokens.push(token);
		places?.push(from + found.index);
	}
}

/** Leaves whose words are counted one by one, as comments and the text of an element are. */
function isProse(name: string): boolean {
	return name === "Comment" || name === "LineComment" || name === "BlockComment" || name === "JSXText";
}

/**
 * The leaves of the tree, and the words of what lies between them. With no
 * tree, the words of the text. `places` takes where in the text each starts.
 */
export function tokensOf(text: string, tree: Tree | null, places?: number[]): Token[] {
	const tokens: Token[] = [];
	if (!tree) {
		addWords(tokens, text, 0, places);
		return tokens;
	}
	let at = 0;
	const cursor = tree.cursor();
	do {
		// Down to the leaf, without making a node of each step.
		while (cursor.firstChild());
		if (cursor.from < at || cursor.to === cursor.from) continue;
		if (cursor.from > at) addWords(tokens, text.slice(at, cursor.from), at, places);
		const name = cursor.name;
		const leaf = text.slice(cursor.from, cursor.to);
		if (isProse(name)) addWords(tokens, leaf, cursor.from, places);
		else if (!PARTING.has(leaf)) {
			tokens.push({ text: leaf, name: NAME.test(leaf), defines: name.endsWith("Definition") });
			places?.push(cursor.from);
		}
		at = cursor.to;
	} while (nextOutside(cursor));
	addWords(tokens, text.slice(at), at, places);
	return tokens;
}

/** On to what comes after the node the cursor is on, outside it; false at the end of the tree. */
function nextOutside(cursor: TreeCursor): boolean {
	while (!cursor.nextSibling()) {
		if (!cursor.parent()) return false;
	}
	return true;
}
