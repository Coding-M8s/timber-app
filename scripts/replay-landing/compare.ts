// Whether a merged file is what landed (issue 1537): byte for byte, but for formatting or the order of
// the two sides' additions to one list, or neither. Pure and strict: in doubt it is wrong.
import type { MergeInput } from "../../src/shared/landing";
import { apart, readStyles } from "./compare-css";
import { ownHeadings } from "./compare-headings";
import { independent, readScript } from "./compare-js";
import { type Markdown, readJson, readMarkdown } from "./compare-text";
import { always, type Independent, keyOf, namesOf, type Node, sameButOrder } from "./compare-tree";

export interface Compared {
	outcome: "exact" | "equivalent" | "wrong";
	reason?: string;
	/** A class of wrong told apart, for a person to judge. It changes nothing in the score. */
	mark?: "own headings";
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

interface Reading {
	reader: Reader;
	read(text: string | null): Node | null;
}

/** Reads the versions of a file, each text once: they are often the same, and a big one takes a while. */
function readingOf(input: MergeInput): Reading | null {
	const reader = READERS[input.path.slice(input.path.lastIndexOf(".") + 1)];
	if (!reader) return null;
	const seen = new Map<string, Node | null>();
	const read = (text: string | null) => {
		if (text === null) return null;
		if (!seen.has(text)) seen.set(text, reader.read(text, input.path));
		return seen.get(text)!;
	};
	return { reader, read };
}

/** What the answer and the landed text have in common when they are not the same bytes; null when too little. */
function likeness(input: MergeInput, { reader, read }: Reading, answer: string, landed: string): string | null {
	const [mine, theirs] = [read(answer), read(landed)];
	if (!mine || !theirs) return null;
	if (keyOf(mine) === keyOf(theirs)) return "formatting";
	const sides = { base: namesOf(read(input.base)), ours: namesOf(read(input.ours)), theirs: namesOf(read(input.theirs)), independent: reader.independent };
	if (!sameButOrder(mine, theirs, sides)) return null;
	return lines(answer) === lines(landed) ? "order of additions" : "formatting, order of additions";
}

function onlyHeadings(input: MergeInput, { reader, read }: Reading, answer: string, landed: string): boolean {
	if (reader.read !== readMarkdown || input.ours === null || input.theirs === null) return false;
	const outline = (text: string | null) => (read(text) as Markdown | null)?.outline ?? [];
	return ownHeadings({ base: outline(input.base), ours: outline(input.ours), theirs: outline(input.theirs), answer: outline(answer), landed: outline(landed) });
}

export function compareFile(input: MergeInput, answer: string | null, landed: string | null): Compared {
	if (answer === landed) return { outcome: "exact" };
	const wrong: Compared = { outcome: "wrong", reason: difference(answer, landed) };
	const reading = readingOf(input);
	if (reading === null || answer === null || landed === null) return wrong;
	const reason = likeness(input, reading, answer, landed);
	if (reason !== null) return { outcome: "equivalent", reason };
	return onlyHeadings(input, reading, answer, landed) ? { ...wrong, mark: "own headings" } : wrong;
}
