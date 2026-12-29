// The places of a file worth showing on the page (issue 1537): where the two sides meet, with a few lines
// around, in every version. A file may be a megabyte, so never all of it.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MergeInput } from "../../src/shared/landing";

const AROUND = 3;
const MOST_LINES = 120;
const MOST_LINE = 300;
const MOST_PLACES = 4;

/** Lines `from` to `to` of one version stand where lines `start` to `end` of another did. */
interface Hunk {
	start: number;
	end: number;
	from: number;
	to: number;
}

type Range = [number, number];

export interface Block {
	title: string;
	/** Null: there is no file in that version. */
	lines: string[] | null;
	/** How many more lines the place has. */
	more: number;
}

function hunks(a: string, b: string, folder: string): Hunk[] {
	writeFileSync(join(folder, "a"), a);
	writeFileSync(join(folder, "b"), b);
	const ran = Bun.spawnSync(["git", "diff", "--no-index", "--no-ext-diff", "--no-color", "--text", "--diff-algorithm=histogram", "-U0", "a", "b"], { cwd: folder, stdin: "ignore", stdout: "pipe", stderr: "ignore" });
	const found = ran.stdout.toString().matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm);
	// A count of 0 names the line before the place, and any other count its first line.
	const range = (line: string, count = "1"): Range => {
		const at = Number(line) - (count === "0" ? 0 : 1);
		return [at, at + Number(count)];
	};
	return [...found].map(([, a1, a2, b1, b2]) => {
		const [start, end] = range(a1!, a2);
		const [from, to] = range(b1!, b2);
		return { start, end, from, to };
	});
}

const touches = (hunk: Hunk, [start, end]: Range) => hunk.start <= end && hunk.end >= start;

/** The places of the first version that changes of both of the others touch. */
function meetings(ours: Hunk[], theirs: Hunk[]): Range[] {
	const found: { range: Range; sides: Set<number> }[] = [];
	const all = [...ours.map(hunk => ({ hunk, side: 0 })), ...theirs.map(hunk => ({ hunk, side: 1 }))].sort((a, b) => a.hunk.start - b.hunk.start);
	for (const { hunk, side } of all) {
		const last = found.at(-1);
		if (last && touches(hunk, last.range)) {
			last.range[1] = Math.max(last.range[1], hunk.end);
			last.sides.add(side);
		} else found.push({ range: [hunk.start, hunk.end], sides: new Set([side]) });
	}
	return found.filter(each => each.sides.size === 2).map(each => each.range);
}

/** Where the place of the first version is in another. */
function mapped(range: Range, changes: Hunk[]): Range {
	const [start, end] = changes.filter(hunk => touches(hunk, range)).reduce<Range>(([s, e], hunk) => [Math.min(s, hunk.start), Math.max(e, hunk.end)], range);
	const shift = (before: (hunk: Hunk) => boolean) => changes.filter(before).reduce((sum, hunk) => sum + (hunk.to - hunk.from) - (hunk.end - hunk.start), 0);
	return [start + shift(hunk => hunk.end <= start && hunk.start < start), end + shift(hunk => hunk.start <= end)];
}

const linesOf = (text: string) => text.replace(/\n$/, "").split("\n");

function block(title: string, text: string | null, [start, end]: Range): Block {
	if (text === null) return { title, lines: null, more: 0 };
	const all = linesOf(text).slice(Math.max(0, start - AROUND), end + AROUND);
	const lines = all.slice(0, MOST_LINES).map(line => line.length > MOST_LINE ? `${line.slice(0, MOST_LINE)} ...` : line);
	return { title, lines, more: all.length - lines.length };
}

export interface Versions extends MergeInput {
	/** Undefined: the merge refused. */
	answer: string | null | undefined;
	landed: string | null;
}

export interface Excerpt {
	/** One group of blocks for each place shown. */
	places: Block[][];
	/** How many more places there are. */
	more: number;
}

export function excerpt({ base, ours, theirs, answer, landed }: Versions): Excerpt {
	const folder = mkdtempSync(join(tmpdir(), "replay-excerpt-"));
	try {
		const from = base ?? "";
		const versions: [string, string | null][] = [["base", base], ["ours", ours], ["theirs", theirs], ["landed", landed]];
		if (answer !== undefined) versions.push(["the merge's answer", answer]);
		const changes = versions.map(([, text]) => text === from ? [] : hunks(from, text ?? "", folder));
		const met = meetings(changes[1]!, changes[2]!);
		const whole: Range = [0, linesOf(from).length];
		// Where the sides never meet in the base, one of them has no file, or neither had one: show it all.
		const found = met.length > 0 ? met : [whole];
		const places = found.slice(0, MOST_PLACES).map(range =>
			versions.map(([title, text], index) => block(title, text, met.length > 0 ? mapped(range, changes[index]!) : [0, Number.MAX_SAFE_INTEGER])));
		return { places: [...places, ...difference(answer, landed, folder)], more: found.length - Math.min(found.length, MOST_PLACES) };
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/** The first place the merge's answer is not what landed, wherever it is. */
function difference(answer: string | null | undefined, landed: string | null, folder: string): Block[][] {
	if (typeof answer !== "string" || landed === null || answer === landed) return [];
	const [first] = hunks(landed, answer, folder);
	if (!first) return [];
	return [[block("landed, where the answer first differs", landed, [first.start, first.end]), block("the merge's answer there", answer, [first.from, first.to])]];
}
