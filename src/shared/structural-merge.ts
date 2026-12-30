/**
 * A three-way merge that knows the structure of code, CSS, JSON and Markdown:
 * what two sides add to one list is kept, and everything that is not safe to
 * put together is refused with a reason. Pure; it never throws.
 */

import type { MergeInput } from "./landing";
import { carriedComments } from "./structural-merge/carried";
import { checkMerge } from "./structural-merge/check";
import { htmlTrouble } from "./structural-merge/html";
import { larger } from "./structural-merge/merge-held";
import { mergeLines } from "./structural-merge/lines";
import type { Merge } from "./structural-merge/merge-context";
import { mergeUnits } from "./structural-merge/merge-unit";
import { printUnit, type Unit } from "./structural-merge/outline";
import { readerOf, type Outline, type Reader } from "./structural-merge/parse";
import { Refusal } from "./structural-merge/refusal";

export type MergeResult =
	| { ok: true; text: string | null; rules: string[] }
	| { ok: false; reason: string };

interface Texts { path: string; base: string; ours: string; theirs: string }

const taken = (text: string | null, rule: string): MergeResult => ({ ok: true, text, rules: [rule] });
const refused = (reason: string): MergeResult => ({ ok: false, reason });

/** The merges that need no look inside the file, or null when both sides changed it. */
function trivial({ base, ours, theirs }: MergeInput): MergeResult | null {
	if (ours === theirs) return taken(ours, "Both sides made the same change to the file.");
	if (ours === base) return taken(theirs, "Only theirs changed the file.");
	if (theirs === base) return taken(ours, "Only ours changed the file.");
	return null;
}

function missing({ base, ours }: MergeInput): string {
	if (base === null) return "Both sides added this file with different content.";
	const [gone, kept] = ours === null ? ["ours", "theirs"] : ["theirs", "ours"];
	return `${gone} deleted the file, which ${kept} changed.`;
}

/** The lines Git puts around the two sides of a conflict. */
const LEFT_OPEN = /^<{7} [^\n]*\n[\s\S]*^>{7} /m;

/** A file both added is taken from the side whose text holds all of the other's. */
function addedTwice(input: MergeInput, ours: string, theirs: string): MergeResult {
	const held = larger(ours, theirs, 2, /\.[mc]?[jt]sx?$/i.test(input.path));
	if (held === null) return refused(missing(input));
	// A file with a merge left open in it holds all of both sides, and is no answer.
	if (LEFT_OPEN.test(held === "one" ? ours : theirs)) return refused("Both sides added this file, and one has the marks of a merge left open in it.");
	return taken(held === "one" ? ours : theirs, `Both sides added this file; ${held === "one" ? "ours" : "theirs"} holds all of the other, so it is taken.`);
}

/** Without structure to go by, only Git's line rules merge. */
function plain(lines: string | null, why: string): MergeResult {
	return lines === null ? refused(why) : taken(lines, "Git's line rules merge this file without a conflict.");
}

interface Parsed { base: Unit; ours: Unit; theirs: Unit }

/** The three outlines, or what keeps them from being made. */
function outlines({ base, ours, theirs }: Texts, reader: Reader): Parsed | string | null {
	const sides = [["base", base], ["ours", ours], ["theirs", theirs]] as const;
	const found: Outline[] = [];
	for (const [name, text] of sides) {
		const outline = reader.outline(text);
		if (outline === null) return null;
		if (!outline.ok) return `${name} does not parse at line ${outline.line}`;
		found.push(outline);
	}
	const [a, b, c] = found.map(outline => (outline as Outline & { ok: true }).unit);
	return { base: a!, ours: b!, theirs: c! };
}

function byStructure(texts: Texts, parsed: Parsed, reader: Reader): MergeResult {
	const trouble = reader.grammar?.id === "html" ? htmlTrouble(parsed.base, parsed.ours, parsed.theirs) : null;
	if (trouble !== null) return refused(trouble);
	const merge: Merge = { rules: [], touched: [], prose: /\.md$/i.test(texts.path) };
	const sides = [parsed.base, parsed.ours, parsed.theirs] as const;
	const { cut } = carriedComments([texts.base, texts.ours, texts.theirs], sides);
	const [base, ours, theirs] = sides.map(cut) as [Unit, Unit, Unit];
	const text = printUnit(mergeUnits(base, ours, theirs, { label: "the file", line: 0 }, merge));
	const reason = checkMerge({ ...texts, merged: text }, reader);
	if (reason !== null) return refused(reason);
	if (merge.rules.length === 0) merge.rules.push(`Took each side's changes to different entries of ${merge.touched[0] ?? "the file"}.`);
	return { ok: true, text, rules: merge.rules };
}

function changedByBoth(texts: Texts): MergeResult {
	const lines = mergeLines(texts.base, texts.ours, texts.theirs);
	const reader = readerOf(texts.path);
	const parsed = outlines(texts, reader);
	if (parsed === null) return plain(lines, "Git's line rules find a conflict, and this kind of file is not merged by structure.");
	if (typeof parsed === "string") return plain(lines, `${parsed}, and Git's line rules find a conflict.`);
	if (lines !== null && checkMerge({ ...texts, merged: lines }, reader) === null) return plain(lines, "");
	return byStructure(texts, parsed, reader);
}

export function mergeFile(input: MergeInput): MergeResult {
	try {
		const done = trivial(input);
		if (done) return done;
		const { path, base, ours, theirs } = input;
		if (base === null && ours !== null && theirs !== null) return addedTwice(input, ours, theirs);
		if (base === null || ours === null || theirs === null) return refused(missing(input));
		return changedByBoth({ path, base, ours, theirs });
	} catch (error) {
		if (error instanceof Refusal) return refused(error.message);
		return refused(`The file could not be merged by structure: ${error instanceof Error ? error.message : String(error)}`);
	}
}
