/** Which of two new texts of one name says all the other says, and more. Pure. */

import { guarded } from "./check-held";

const tokensIn = (text: string) => text.match(/[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]/gu) ?? [];
const named = (tokens: readonly string[]) => tokens.filter(token => /[\p{L}\p{N}]/u.test(token)).length;

/** A smaller text of fewer words than this is too little to be known again in a larger one. */
const SMALL_WORDS = 5;

/** Words and signs that turn a sentence or a condition round. */
const NEGATIONS = new Set(["!", "not", "no", "never", "without"]);

const negations = (tokens: readonly string[]) => tokens.filter(token => NEGATIONS.has(token)).length;

/**
 * The one that holds every token of the other in order, or null when neither
 * does. `extra` is how many words more it must say: two for a whole file,
 * one for an entry that both added under one name.
 */
export function larger(one: string, other: string, extra = 2, code = true): "one" | "other" | null {
	const [a, b] = [tokensIn(one), tokensIn(other)];
	const [small, large] = a.length <= b.length ? [a, b] : [b, a];
	if (named(small) < SMALL_WORDS || named(large) - named(small) < extra || negations(large) !== negations(small)) return null;
	let next = 0;
	for (const token of large) if (token === small[next]) next++;
	if (next < small.length) return null;
	const [short, long] = large === a ? [other, one] : [one, other];
	if (code && guarded(short, long)) return null;
	return large === a ? "one" : "other";
}
