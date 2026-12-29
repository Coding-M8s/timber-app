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
}

/** A marker line with exactly this label, or the label and the path of a renamed file. */
const isMarker = (line: string, marker: string, label: string): boolean => {
	const text = line.replace(/\r?\n$/, "");
	return text === `${marker} ${label}` || text.startsWith(`${marker} ${label}:`);
};

/** Splits a merged file at its markers. A file may hold text like a marker: only these labels count. */
export function parseMarked(merged: string, labels: Labels): Marked {
	const segments = [""];
	let blocks = "";
	let inside = false;
	for (const line of linesOf(merged)) {
		if (!inside && isMarker(line, "<<<<<<<", labels.ours)) inside = true;
		else if (inside && isMarker(line, ">>>>>>>", labels.theirs)) {
			inside = false;
			segments.push("");
		} else if (!inside) segments[segments.length - 1] += line;
		else if (!isMarker(line, "|||||||", labels.base) && line.trimEnd() !== "=======") blocks += line;
	}
	return { segments, blocks };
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

/** Whether the text has a word none of the others has, which no merge could know. */
export function hasNewWord(text: string, known: string[]): boolean {
	const seen = new Set(known.flatMap(words));
	return words(text).some(word => !seen.has(word));
}

/**
 * Why the landed file is more than a way out of the conflicts, or null. With no markers, as when one side
 * removed the file, the whole file is in question.
 */
export function beyondConflict(landed: string | null, merged: string | null, labels: Labels, sides: (string | null)[]): string | null {
	if (landed === null) return null;
	const marked = parseMarked(merged ?? "", labels);
	const whole = marked.segments.length === 1;
	const gaps = whole ? [landed] : resolutionsOf(landed, marked.segments);
	if (!gaps) return "the push also changed lines outside the conflict";
	// Text outside the conflicts that fell into a gap is known too.
	const known = whole ? sides.map(side => side ?? "") : [marked.blocks, ...marked.segments];
	return hasNewWord(gaps.join("\n"), known) ? "the landed text has words neither side has" : null;
}
