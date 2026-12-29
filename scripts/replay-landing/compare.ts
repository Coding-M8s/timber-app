// Whether a merged file is what landed (issue 1537): byte for byte, but for formatting or the order of
// the two sides' additions to one list, or neither. Pure and strict: in doubt it is wrong.
import type { MergeInput } from "../../src/shared/landing";
import { apart, readStyles } from "./compare-css";
import { independent, readScript } from "./compare-js";
import { readJson, readMarkdown } from "./compare-text";
import { always, type Independent, keyOf, namesOf, type Node, sameButOrder } from "./compare-tree";

export interface Compared {
	outcome: "exact" | "equivalent" | "wrong";
	reason?: string;
}

interface Reader {
	read(source: string, path: string): Node | null;
	independent: Independent;
}

const script: Reader = { read: readScript, independent };
const READERS: Record<string, Reader> = {
	ts: script, tsx: script, js: script, jsx: script, mjs: script,
	css: { read: readStyles, independent: apart },
	json: { read: readJson, independent: always },
	md: { read: readMarkdown, independent: always },
};

/** The lines without what ends them in a list, sorted: the same for two orders of the same lines. */
function lines(text: string): string {
	return text.split("\n").map(line => line.trim().replace(/[,;]$/, "").replace(/^\| /, "")).filter(Boolean).sort().join("\n");
}

function difference(answer: string | null, landed: string | null): string {
	if (answer === null) return "the file is removed, though it landed";
	if (landed === null) return "the file is kept, though it was removed";
	const [mine, theirs] = [answer.split("\n"), landed.split("\n")];
	const at = mine.findIndex((line, index) => line !== theirs[index]);
	return `line ${(at === -1 ? mine.length : at) + 1} differs`;
}

/** What the answer and the landed text have in common when they are not the same bytes; null when too little. */
function likeness(input: MergeInput, answer: string, landed: string): string | null {
	const reader = READERS[input.path.slice(input.path.lastIndexOf(".") + 1)];
	if (!reader) return null;
	// The versions are often the same text, and reading a big one takes a while.
	const seen = new Map<string, Node | null>();
	const read = (text: string | null) => {
		if (text === null) return null;
		if (!seen.has(text)) seen.set(text, reader.read(text, input.path));
		return seen.get(text)!;
	};
	const [mine, theirs] = [read(answer), read(landed)];
	if (!mine || !theirs) return null;
	if (keyOf(mine) === keyOf(theirs)) return "formatting";
	const sides = { base: namesOf(read(input.base)), ours: namesOf(read(input.ours)), theirs: namesOf(read(input.theirs)), independent: reader.independent };
	if (!sameButOrder(mine, theirs, sides)) return null;
	return lines(answer) === lines(landed) ? "order of additions" : "formatting, order of additions";
}

export function compareFile(input: MergeInput, answer: string | null, landed: string | null): Compared {
	if (answer === landed) return { outcome: "exact" };
	const reason = answer === null || landed === null ? null : likeness(input, answer, landed);
	return reason === null ? { outcome: "wrong", reason: difference(answer, landed) } : { outcome: "equivalent", reason };
}
