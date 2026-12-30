/** A text as words, each with the space in front of it, which is only layout. Pure. */

export interface Word {
	space: string;
	word: string;
	/** Whether it is a word of a sentence: of Markdown, a comment, or a title. */
	prose?: boolean;
}

export interface Words {
	words: Word[];
	/** The space after the last word. */
	end: string;
}

/** "prose" for sentences: Markdown, comments, the text of JSX and the title of a test; "code" for the rest. */
export type Mode = "prose" | "code";

/** Space in prose, the marker that carries a comment on to its next line included. */
const PROSE_SPACE = /(?:[ \t\r\n]|(?<=\n[ \t]*)(?:\*(?!\/)|\/\/)(?=[ \t\r\n]|$))*/y;
const CODE_SPACE = /[ \t\r\n]*/y;
const PROSE_WORD = /[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/uy;
const COMMENT = /\/\/[^\n]*(?:\n[ \t]*\/\/[^\n]*)*|\/\*[\s\S]*?\*\//y;
const CODE_WORD = /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|[\p{L}\p{N}_$]+|===|!==|=>|==|!=|<=|>=|&&|\|\||\?\?|\?\.|\+\+|--|\+=|-=|\.\.\.|\S/uy;

const at = (pattern: RegExp, text: string, from: number) => {
	pattern.lastIndex = from;
	return pattern.exec(text)?.[0] ?? "";
};

function prose(text: string, into: Word[]): string {
	let from = 0;
	for (;;) {
		const space = at(PROSE_SPACE, text, from);
		const word = at(PROSE_WORD, text, from + space.length);
		if (word === "") return space;
		into.push({ space, word, prose: true });
		from += space.length + word.length;
	}
}

/** Whether the words so far end where a test's title comes: `test(`, `describe(`, or `it(`. */
function beforeTitle(words: readonly Word[]): boolean {
	return words.at(-1)?.word === "(" && ["test", "describe", "it"].includes(words.at(-2)?.word ?? "");
}

/** The words of a comment or a test's title, the space in front given to the first of them. */
function sentences(text: string, space: string, into: Word[]): void {
	const found: Word[] = [];
	const end = prose(text, found);
	found.forEach((one, index) => into.push(index === 0 ? { ...one, space: space + one.space } : one));
	if (end !== "" && found.length > 0) into.push({ space: end, word: "" });
}

function code(text: string, into: Word[]): string {
	let from = 0;
	for (;;) {
		const space = at(CODE_SPACE, text, from);
		const start = from + space.length;
		const comment = at(COMMENT, text, start);
		const word = comment || at(CODE_WORD, text, start);
		if (word === "") return space;
		if (comment || (/^["']/.test(word) && beforeTitle(into))) sentences(word, space, into);
		else into.push({ space, word });
		from = start + word.length;
	}
}

export function wordsOf(text: string, mode: Mode): Words {
	const words: Word[] = [];
	const end = mode === "prose" ? prose(text, words) : code(text, words);
	return { words, end };
}

export function textOf({ words, end }: Words): string {
	return words.map(one => one.space + one.word).join("") + end;
}
