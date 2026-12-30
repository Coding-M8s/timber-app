/** The space and separators of a merged list, so that no two entries run together. Pure. */

import type { Entry, List } from "./outline";
import { mergeSpace, mergeText } from "./refusal";

export interface Sides {
	base: List;
	ours: List;
	theirs: List;
}

export interface Placed {
	entry: Entry;
	/** Whether its space is the space of a first entry, which may be none. */
	atStart: boolean;
}

/** An entry between two others, from any of the three, to copy its spacing. */
function innerEntry(placed: readonly Placed[], at: number, sides: Sides): Entry | undefined {
	const near = [placed[at + 1], placed[at - 1]].find((one, index) => one && !one.atStart && (index === 0 || at > 1));
	return near?.entry ?? placed.find((one, index) => index > 0 && !one.atStart)?.entry
		?? [sides.ours, sides.theirs, sides.base].map(list => list.entries[1]).find(entry => entry !== undefined);
}

function fallbackSpace(sides: Sides, first: string): string {
	if (first.includes("\n")) return first;
	const text = [sides.ours, sides.theirs].flatMap(list => list.entries.map(entry => entry.space + entry.comment)).join("");
	if (!text.includes("\n")) return " ";
	return text.includes("\r\n") ? "\r\n" : "\n";
}

function firstSpace(sides: Sides): string {
	const [base, ours, theirs] = [sides.base, sides.ours, sides.theirs].map(list => list.entries[0]?.space);
	return mergeSpace(base ?? "", ours ?? base ?? theirs ?? "", theirs ?? base ?? ours ?? "");
}

/** Entries that stood first and no longer do take the spacing of an inner one; the first takes the first one's. */
function spaced(placed: readonly Placed[], sides: Sides): Entry[] {
	const first = firstSpace(sides);
	return placed.map((one, at) => {
		if (at === 0) return { ...one.entry, space: first };
		if (!one.atStart) return one.entry;
		const donor = innerEntry(placed, at, sides);
		const space = donor?.space ?? fallbackSpace(sides, first);
		const separator = sides.base.leading && donor ? donor.separator : one.entry.separator;
		return { ...one.entry, space, separator };
	});
}

/** Whether a side's list had a separator at its outer end. */
function outer(list: List): boolean | undefined {
	const entry = list.entries[list.leading ? 0 : list.entries.length - 1];
	return entry && entry.separator.trim() !== "";
}

function wantsOuter(sides: Sides): boolean {
	const [base, ours, theirs] = [outer(sides.base), outer(sides.ours), outer(sides.theirs)];
	return (ours === base ? theirs ?? ours : ours) ?? false;
}

/** The list's separator, which a side with one entry only may not show. */
export function separatorOf(sides: Sides): string {
	return sides.base.separator || sides.ours.separator || sides.theirs.separator;
}

/** Whether entries need the separator between them: a ";" may be left out by the file's style. */
function separates(sides: Sides): boolean {
	const [separator, { leading }] = [separatorOf(sides), sides.base];
	if (separator === "") return false;
	if (separator !== ";") return true;
	return [sides.base, sides.ours, sides.theirs].some(list => list.entries.some((entry, index) => index !== (leading ? 0 : list.entries.length - 1) && entry.separator.trim() !== ""));
}

/** The separator as an inner entry of some side writes it. */
function written(sides: Sides): string {
	const [separator, { leading }] = [separatorOf(sides), sides.base];
	if (!leading) return separator;
	const found = [sides.ours, sides.theirs, sides.base].flatMap(list => list.entries.slice(1)).find(entry => entry.separator.trim() !== "");
	return found?.separator ?? `${separator} `;
}

function separated(entries: readonly Entry[], sides: Sides): Entry[] {
	const [separator, { leading }] = [separatorOf(sides), sides.base];
	if (separator === "") return [...entries];
	const [needed, wanted, text] = [separates(sides), wantsOuter(sides), written(sides)];
	const end = leading ? 0 : entries.length - 1;
	return entries.map((entry, at) => {
		const has = entry.separator.trim() !== "";
		if (at !== end) return has || !needed ? entry : { ...entry, separator: text };
		if (has === wanted) return entry;
		return { ...entry, separator: wanted ? text : "" };
	});
}

export function finishEntries(placed: readonly Placed[], sides: Sides): Entry[] {
	return separated(spaced(placed, sides), sides);
}

/** What stands behind the last entry: space, or comments that both sides must agree on. */
export function mergeTail(sides: Sides): string {
	const [base, ours, theirs] = [sides.base.tail, sides.ours.tail, sides.theirs.tail];
	if ((base + ours + theirs).trim() === "") return mergeSpace(base, ours, theirs);
	return mergeText(base, ours, theirs, `the comment at the end of ${sides.base.name}`);
}
