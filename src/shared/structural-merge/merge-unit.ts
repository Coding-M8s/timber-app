/** Puts two edits of one unit together: the text around its lists, and the lists. Pure. */

import { mergeLines } from "./lines";
import type { Merge, Place } from "./merge-context";
import { mergeList } from "./merge-list";
import { movedLists } from "./merge-moved";
import { mergeParts } from "./merge-parts";
import { troubleIn } from "./merge-trouble";
import { mergeWrapped } from "./merge-wrapped";
import type { Mode } from "./merge-words";
import { printUnit, type List, type Unit } from "./outline";
import { mergeRun } from "./merge-run";
import { Refusal, refuse } from "./refusal";

const listsOf = (unit: Unit) => unit.parts.filter((part): part is List => typeof part !== "string");

/** The unit's text with a mark for each list. */
const skeleton = (unit: Unit) => unit.parts.map(part => typeof part === "string" ? part : "\0").join("");

/** `frame` with its lists replaced, in order. */
function withLists(frame: Unit, lists: readonly (List | string)[]): Unit {
	let next = 0;
	return { parts: frame.parts.map(part => typeof part === "string" ? part : lists[next++]!) };
}

/** Markdown and the text of JSX are sentences; a unit with a block of code in it is code. */
function modeOf(text: string, place: Place, merge: Merge): Mode {
	const code = /^(?: {4}|\t)|```|~~~/.test(text);
	if (merge.prose) return code ? "code" : "prose";
	return place.kind === "Child" && !/[<{]/.test(text) ? "prose" : "code";
}

function byLines(base: Unit, ours: Unit, theirs: Unit): Unit | null {
	const text = mergeLines(printUnit(base), printUnit(ours), printUnit(theirs));
	return text === null ? null : { parts: [text] };
}

/** Whether the lists of the three can be paired one by one, by the sort of list each is. */
function pairable(base: readonly List[], ours: readonly List[], theirs: readonly List[]): boolean {
	return base.length === ours.length && base.length === theirs.length
		&& base.every((list, index) => list.what === ours[index]!.what && list.what === theirs[index]!.what);
}

/** A list merged entry by entry, or, for a sentence in an element that cannot be, word by word. */
function mergeChildren(base: List, ours: List, theirs: List, merge: Merge): List | string {
	try {
		return mergeList(base, ours, theirs, merge, mergeUnits);
	} catch (error) {
		const run = error instanceof Refusal ? mergeRun(base, ours, theirs) : null;
		if (run === null) throw error;
		return run;
	}
}

/** The text that opens the body of a function, method, or callback, ending where a list in it starts. */
const OPENS_BODY = /(?:=>\s*\{|\bfunction\b[^{}]*\([\s\S]*\{|\b(?!(?:if|for|while|switch|catch)\b)[\p{L}_$][\p{L}\p{N}_$]*\s*(?:<[^<>()]*>)?\([^{}]*\)\s*(?::[^{}=;]*)?\{)\s*$/u;

/** A header is short, and only the end of a long text is one. */
const opensBody = (unit: Unit) => unit.parts.some(part => typeof part === "string" && OPENS_BODY.test(part.slice(-300)));

/** Git's lines keep apart what both wrote around the lists; failing that, words do, list by list. */
function acrossLists(base: Unit, ours: Unit, theirs: Unit, agreed: boolean, place: Place, merge: Merge): Unit | null {
	return (agreed ? null : byLines(base, ours, theirs))
		?? mergeParts(base, ours, theirs, modeOf(printUnit(base), place, merge), merge, mergeUnits, place)
		?? (agreed ? byLines(base, ours, theirs) : null);
}

function structured(base: Unit, ours: Unit, theirs: Unit, place: Place, outer: Merge): Unit {
	const merge = !outer.body && opensBody(base) ? { ...outer, body: true } : outer;
	const [was, mine, other] = [skeleton(base), skeleton(ours), skeleton(theirs)];
	const agreed = mine === was || other === was || mine === other;
	const [a, b, c] = [listsOf(base), listsOf(ours), listsOf(theirs)];
	if (agreed && pairable(a, b, c)) return withLists(mine === was ? theirs : ours, a.map((list, index) => mergeChildren(list, b[index]!, c[index]!, merge)));
	const merged = mergeWrapped(base, ours, theirs, merge, mergeUnits) ?? acrossLists(base, ours, theirs, agreed, place, merge);
	if (merged) return merged;
	const at = troubleIn(base, ours, theirs, place);
	refuse(`Both sides changed "${at.label}" (line ${at.line}) differently.`);
}

/** The merge of the file as a whole, tried again with moved lists followed when the parts as they stand refuse. */
function followingMoves(base: Unit, ours: Unit, theirs: Unit, place: Place, merge: Merge): Unit {
	const said = [...merge.rules];
	try {
		return structured(base, ours, theirs, place, merge);
	} catch (error) {
		merge.rules.splice(0, merge.rules.length, ...said);
		const moved = error instanceof Refusal && !merge.prose ? movedLists({ base, ours, theirs }, merge, mergeUnits) : null;
		if (!moved) throw error;
		return mergeUnits(moved.base, moved.ours, moved.theirs, { ...place, label: "" }, merge);
	}
}

export function mergeUnits(base: Unit, ours: Unit, theirs: Unit, place: Place, merge: Merge): Unit {
	const [was, mine, other] = [printUnit(base), printUnit(ours), printUnit(theirs)];
	if (mine === was) return theirs;
	if (other === was || mine === other) return ours;
	const said = merge.rules.length;
	const merged = (place.line === 0 && place.label !== "" ? followingMoves : structured)(base, ours, theirs, place, merge);
	if (merge.rules.length === said && place.line > 0) merge.rules.push(`Took each side's change to a different part of ${place.label}.`);
	return merged;
}
