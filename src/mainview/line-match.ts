/**
 * Which lines of a text are which lines of the text it was edited from.
 * Pure, so it can be tested without a window.
 */

/** Past this many lines gone or added, the lines between the first and last difference are paired in order instead, so one huge paste costs little. */
const MAX_DIFFERENCES = 400;

/**
 * For each line of `after`, the index of the line of `before` it is, or null
 * for a line that is new. Lines keep their order, each is used once, and as
 * few as can be are gone or new.
 */
export function matchLines(before: readonly string[], after: readonly string[]): (number | null)[] {
	let start = 0;
	while (start < before.length && start < after.length && before[start] === after[start]) start++;
	let end = 0;
	while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
	const matched: (number | null)[] = after.map((_, index) => index < start ? index : index >= after.length - end ? index - after.length + before.length : null);
	const inner = shortestEdit(before.slice(start, before.length - end), after.slice(start, after.length - end));
	inner.forEach((line, index) => {
		matched[start + index] = line === null ? null : start + line;
	});
	return matched;
}

/** Myers' greedy search for the fewest lines gone and new. All null when it takes more than `MAX_DIFFERENCES`. */
function shortestEdit(before: readonly string[], after: readonly string[]): (number | null)[] {
	const matched: (number | null)[] = after.map(() => null);
	if (before.length === 0 || after.length === 0) return matched;
	// The furthest line of `before` reached on each diagonal, one copy a step, to walk back through.
	const steps: Map<number, number>[] = [];
	let reached = new Map<number, number>([[1, 0]]);
	for (let gone = 0; gone <= Math.min(before.length + after.length, MAX_DIFFERENCES); gone++) {
		const next = new Map<number, number>();
		for (let diagonal = -gone; diagonal <= gone; diagonal += 2) {
			let x = stepStart(reached, diagonal, gone);
			while (x < before.length && x - diagonal < after.length && before[x] === after[x - diagonal]) x++;
			next.set(diagonal, x);
			if (x >= before.length && x - diagonal >= after.length) return walkBack([...steps, reached], gone, before.length, after.length, matched);
		}
		steps.push(reached);
		reached = next;
	}
	return matched;
}

/** Where a step onto a diagonal starts: down from the one above, a new line, or right from the one below, a line gone, whichever got further. */
function stepStart(reached: ReadonlyMap<number, number>, diagonal: number, gone: number): number {
	const down = reached.get(diagonal + 1) ?? -1;
	const right = reached.get(diagonal - 1) ?? -1;
	return diagonal === -gone || (diagonal !== gone && right < down) ? down : right + 1;
}

/** Fill in the lines both texts share, from the end of the path found to its start. */
function walkBack(steps: readonly ReadonlyMap<number, number>[], found: number, beforeEnd: number, afterEnd: number, matched: (number | null)[]): (number | null)[] {
	let x = beforeEnd;
	let y = afterEnd;
	for (let gone = found; gone >= 0; gone--) {
		const start = Math.max(0, stepStart(steps[gone]!, x - y, gone));
		const diagonal = x - y;
		while (x > start && y > 0) matched[--y] = --x;
		const from = steps[gone]!;
		const fromAbove = diagonal === -gone || (diagonal !== gone && (from.get(diagonal - 1) ?? -1) < (from.get(diagonal + 1) ?? -1));
		x = start - (fromAbove ? 0 : 1);
		y = x - (fromAbove ? diagonal + 1 : diagonal - 1);
	}
	return matched;
}
