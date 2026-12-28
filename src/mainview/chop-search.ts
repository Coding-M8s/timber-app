import { recentOf } from "../shared/chop-groups";
import type { ArrangedChop } from "../shared/chop-order";
import type { ListedChop } from "../shared/chops";
import { isWordStart } from "./fuzzy";

/**
 * What the chops panel's search box finds, and in which order (issue 1452).
 * Pure, so it can be tested without a window. The chop search dialog ranks
 * by its own rules (`findChops` in ./run-chop-format.ts): it puts the chop
 * last chosen first, and finds letters scattered through a name or a line.
 */

/** Where the text typed was found, best first. */
const TIERS = ["name-start", "word-start", "name", "word-letters", "text", "description"] as const;
export type ChopMatchTier = (typeof TIERS)[number];

/** The part of a chop's text around what was found in it. */
export interface ChopExcerpt {
	text: string;
	/** Indexes into `text`, for highlighting. */
	positions: readonly number[];
}

export interface ChopMatch {
	tier: ChopMatchTier;
	/** Indexes into the chop's name, for highlighting. Empty when the name did not match. */
	namePositions: readonly number[];
	/** Set only when the match is in the text. */
	excerpt: ChopExcerpt | null;
}

export interface FoundPanelChop extends ArrangedChop {
	/** Null while nothing is typed. */
	match: ChopMatch | null;
}

/** How much of the text an excerpt shows before the match and after it. */
const EXCERPT_BEFORE = 14;
const EXCERPT_AFTER = 70;

const run = (start: number, length: number) => Array.from({ length }, (_, offset) => start + offset);

/** Lower case with every letter at its own index: one whose lower case is longer, such as "İ", stays as it is. */
function lowered(text: string): string {
	const lower = text.toLowerCase();
	return lower.length === text.length ? lower : text.replace(/[\s\S]/g, unit => (unit.toLowerCase().length === 1 ? unit.toLowerCase() : unit));
}

/** Where `wanted` first begins a word of `name`, or -1. */
function wordStartWith(name: string, wanted: string): number {
	let at = name.indexOf(wanted);
	while (at > 0 && !isWordStart(name, at)) at = name.indexOf(wanted, at + 1);
	return at;
}

/**
 * Where `letters` are the first letters of words of `name`, in order, or
 * null: "ds" and "dest" find "deploy staging". A word may give several of
 * its first letters, or none. A place that led nowhere is not tried again.
 */
function wordLetters(name: string, letters: string): number[] | null {
	const missed = new Set<string>();
	const find = (at: number, next: number, runsOn: boolean): number[] | null => {
		if (next === letters.length) return [];
		const place = `${at} ${next} ${runsOn}`;
		if (at === name.length || missed.has(place)) return null;
		const taken = name[at] === letters[next] && (runsOn || isWordStart(name, at)) ? find(at + 1, next + 1, true) : null;
		if (taken !== null) return [at, ...taken];
		const later = find(at + 1, next, false);
		if (later === null) missed.add(place);
		return later;
	};
	return find(0, 0, false);
}

/** How the name matches, or null. */
function nameMatch(name: string, wanted: string): ChopMatch | null {
	const found = (tier: ChopMatchTier, namePositions: number[]): ChopMatch => ({ tier, namePositions, excerpt: null });
	const anywhere = name.indexOf(wanted);
	if (anywhere === 0) return found("name-start", run(0, wanted.length));
	const word = wordStartWith(name, wanted);
	if (word > 0) return found("word-start", run(word, wanted.length));
	if (anywhere > 0) return found("name", run(anywhere, wanted.length));
	const letters = wordLetters(name, wanted.replace(/\s+/g, ""));
	return letters === null ? null : found("word-letters", letters);
}

/** The part of `text` around the `length` letters found at `at`, with an ellipsis where it was cut. */
export function chopExcerpt(text: string, at: number, length: number): ChopExcerpt {
	const pair = (index: number) => /[\uDC00-\uDFFF]/.test(text[index] ?? "");
	let from = Math.max(0, at - EXCERPT_BEFORE);
	let to = Math.min(text.length, at + length + EXCERPT_AFTER);
	// Never through the middle of a character of two units, such as an emoji.
	if (pair(from)) from += 1;
	if (pair(to)) to += 1;
	const before = from > 0 ? "…" : "";
	return { text: `${before}${text.slice(from, to)}${to < text.length ? "…" : ""}`, positions: run(before.length + at - from, length) };
}

/** How a chop matches the text typed, or null when it does not: by its name first, then its text, then its description. */
export function chopMatch(chop: Pick<ListedChop, "name" | "text" | "description">, query: string): ChopMatch | null {
	const wanted = lowered(query.trim());
	const byName = nameMatch(lowered(chop.name), wanted);
	if (byName !== null) return byName;
	const inText = lowered(chop.text).indexOf(wanted);
	if (inText >= 0) return { tier: "text", namePositions: [], excerpt: chopExcerpt(chop.text, inText, wanted.length) };
	return lowered(chop.description).includes(wanted) ? { tier: "description", namePositions: [], excerpt: null } : null;
}

/**
 * The chops the text typed finds, best first; all of them, as arranged,
 * with nothing typed. `arranged` has the favorites first, then the person's
 * order, and equal matches keep it, so favorites win ties; after them the
 * chops run last do (`recentOf`, from the names in `recent`), the latest first.
 */
export function searchChops(arranged: readonly ArrangedChop[], query: string, recent: readonly string[] = []): FoundPanelChop[] {
	if (query.trim() === "") return arranged.map(chop => ({ ...chop, match: null }));
	const lately = recentOf(arranged, recent);
	const others = arranged.filter(chop => !chop.favorite && !lately.includes(chop));
	return [...arranged.filter(({ favorite }) => favorite), ...lately, ...others]
		.flatMap(chop => {
			const match = chopMatch(chop.chop, query);
			return match === null ? [] : [{ ...chop, match }];
		})
		.sort((a, b) => TIERS.indexOf(a.match.tier) - TIERS.indexOf(b.match.tier));
}
