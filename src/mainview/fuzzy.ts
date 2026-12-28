/**
 * Finding a few typed letters in a longer text, in order, as the command
 * palette, the chop search, and quick open do. Pure, so it can be tested
 * without a window.
 */

export interface Fuzzy {
	score: number;
	positions: number[];
}

/** Whether a word begins at `index`: nothing, or no letter or digit, is before it. */
export const isWordStart = (text: string, index: number) => index === 0 || !/[\p{L}\p{N}]/u.test(text[index - 1]!);

/**
 * A case-insensitive subsequence match of `query` in `text`, or null. A run
 * of the query as one piece scores best, then letters that begin words, then
 * letters that follow each other. A shorter text beats a longer one.
 * `query` is lower case.
 */
export function fuzzy(text: string, query: string): Fuzzy | null {
	const haystack = text.toLowerCase();
	const whole = haystack.indexOf(query);
	return whole >= 0 ? wholeMatch(text, query, whole) : scatteredMatch(text, haystack, query);
}

/** The score of `query` found as one piece at `whole` in `text`. */
export function wholeMatch(text: string, query: string, whole: number): Fuzzy {
	const positions = Array.from({ length: query.length }, (_, offset) => whole + offset);
	const bonus = (whole === 0 ? 40 : isWordStart(text, whole) ? 25 : 0) + (query.length === text.length ? 20 : 0);
	return { score: 100 + query.length * 3 + bonus - text.length * 0.1, positions };
}

/** The score of the query's letters found in order, apart, in `text` (lower cased as `haystack`), or null when one is missing. */
export function scatteredMatch(text: string, haystack: string, query: string): Fuzzy | null {
	const positions: number[] = [];
	let score = 0;
	let from = 0;
	for (const char of query) {
		const found = haystack.indexOf(char, from);
		if (found < 0) return null;
		score += letterScore(text, found, positions);
		positions.push(found);
		from = found + 1;
	}
	if (positions[0] === 0) score += 10;
	return { score: score - text.length * 0.1, positions };
}

/** What one letter found at `found` adds: more when it begins a word, more again when it follows the last one found. */
function letterScore(text: string, found: number, positions: readonly number[]): number {
	return 1 + (isWordStart(text, found) ? 8 : 0) + (positions.length > 0 && found === positions[positions.length - 1]! + 1 ? 5 : 0);
}
