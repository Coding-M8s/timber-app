// What a pull request's landed file did with the conflicts Git marked (issue 1537). Pure.
import { linesOf } from "./text";

/** The commits of the three sides, which are the labels Git puts on its conflict markers. */
export interface Labels {
	base: string;
	ours: string;
	theirs: string;
}

export interface Marked {
	/** The text outside the conflicts, in order: one more than there are conflicts. */
	segments: string[];
	/** Everything the conflicts hold: ours, the base and theirs. */
	blocks: string;
	/** What they hold of ours and of theirs alone, without the base's part. */
	ours: string;
	theirs: string;
}

/** A marker line with exactly this label, or the label and the path of a renamed file. */
const isMarker = (line: string, marker: string, label: string): boolean => {
	const text = line.replace(/\r?\n$/, "");
	return text === `${marker} ${label}` || text.startsWith(`${marker} ${label}:`);
};

/** Splits a merged file at its markers. A file may hold text like a marker: only these labels count. */
export function parseMarked(merged: string, labels: Labels): Marked {
	const segments = [""];
	const held = { ours: "", base: "", theirs: "" };
	let blocks = "";
	let inside: keyof typeof held | null = null;
	for (const line of linesOf(merged)) {
		if (inside === null && isMarker(line, "<<<<<<<", labels.ours)) inside = "ours";
		else if (inside === null) segments[segments.length - 1] += line;
		else if (isMarker(line, ">>>>>>>", labels.theirs)) {
			inside = null;
			segments.push("");
		} else if (isMarker(line, "|||||||", labels.base)) inside = "base";
		else if (line.trimEnd() === "=======") inside = "theirs";
		else {
			held[inside] += line;
			blocks += line;
		}
	}
	return { segments, blocks, ours: held.ours, theirs: held.theirs };
}

/** What the landed file holds between the segments, or null when they do not all appear in it in order. */
export function resolutionsOf(landed: string, segments: string[]): string[] | null {
	const [first, ...rest] = segments as [string, ...string[]];
	if (rest.length === 0) return [landed];
	const last = rest.pop()!;
	if (!landed.startsWith(first) || !landed.endsWith(last)) return null;
	const end = landed.length - last.length;
	const gaps: string[] = [];
	let at = first.length;
	for (const segment of rest) {
		const found = landed.indexOf(segment, at);
		if (found < 0) return null;
		gaps.push(landed.slice(at, found));
		at = found + segment.length;
	}
	return at <= end ? [...gaps, landed.slice(at, end)] : null;
}

const words = (text: string): string[] => text.match(/[\p{L}\p{N}_$]+/gu) ?? [];

function countWords(texts: string[]): Map<string, number> {
	const times = new Map<string, number>();
	for (const word of texts.flatMap(words)) times.set(word, (times.get(word) ?? 0) + 1);
	return times;
}

interface Versions {
	base: string;
	ours: string;
	theirs: string;
}

/**
 * Whether the text has a word more often than any merge could give it. A merge has what is outside the conflicts
 * and all of both sides' parts, or what the base has and all that each side added: a line both sides added may
 * stand once outside the conflicts, and still belong in the result twice.
 */
function hasMoreWords(text: string, parts: string[], versions: Versions): boolean {
	const held = countWords(parts);
	const [base, ours, theirs] = [versions.base, versions.ours, versions.theirs].map(version => countWords([version]));
	const added = (word: string) => (ours!.get(word) ?? 0) + (theirs!.get(word) ?? 0) - (base!.get(word) ?? 0);
	return [...countWords([text])].some(([word, times]) => times > Math.max(held.get(word) ?? 0, added(word)));
}

/**
 * Why the landed file is more than a way out of the conflicts, or null. With no markers, as when one side
 * removed the file, the whole file is in question. Only the base, the two sides and what landed are looked at.
 */
export function beyondConflict(landed: string | null, merged: string | null, labels: Labels, sides: (string | null)[]): string | null {
	if (landed === null) return null;
	const marked = parseMarked(merged ?? "", labels);
	const whole = marked.segments.length === 1;
	if (!whole && !resolutionsOf(landed, marked.segments)) return "the push also changed lines outside the conflict";
	const [base, ours, theirs] = sides.map(side => side ?? "") as [string, string, string];
	const parts = whole ? [ours, theirs] : [...marked.segments, marked.ours, marked.theirs];
	return hasMoreWords(landed, parts, { base, ours, theirs }) ? "the landed text has words neither side has" : null;
}
