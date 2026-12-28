import { describe, expect, test } from "bun:test";
import { matchLines } from "../src/mainview/line-match";

const match = (before: string, after: string) => matchLines([...before], [...after]);

/** The longest run of lines two texts share in order, by the plain table. */
function shared(before: string, after: string): number {
	const table = Array.from({ length: before.length + 1 }, () => new Array<number>(after.length + 1).fill(0));
	for (let x = 1; x <= before.length; x++) {
		for (let y = 1; y <= after.length; y++) table[x]![y] = before[x - 1] === after[y - 1] ? table[x - 1]![y - 1]! + 1 : Math.max(table[x - 1]![y]!, table[x]![y - 1]!);
	}
	return table[before.length]![after.length]!;
}

describe("matchLines", () => {
	test("the same text is itself", () => expect(match("abc", "abc")).toEqual([0, 1, 2]));
	test("an empty side matches nothing", () => {
		expect(match("", "ab")).toEqual([null, null]);
		expect(match("ab", "")).toEqual([]);
	});
	test("a new line, a line gone, and a line changed", () => {
		expect(match("abc", "abXc")).toEqual([0, 1, null, 2]);
		expect(match("abc", "ac")).toEqual([0, 2]);
		expect(match("abc", "aXc")).toEqual([0, null, 2]);
	});
	test("edits far apart leave the lines between them alone", () => expect(match("abcdefg", "XbcdefY")).toEqual([null, 1, 2, 3, 4, 5, null]));
	test("matches as many lines as any order-keeping match can, and only equal ones", () => {
		let seed = 7;
		const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below;
		for (let round = 0; round < 400; round++) {
			const text = () => Array.from({ length: next(12) }, () => "abcd"[next(4)]).join("");
			const [before, after] = [text(), text()];
			const found = match(before, after);
			const pairs = found.flatMap((line, index) => line === null ? [] : [[line, index] as const]);
			for (const [line, index] of pairs) expect(before[line]).toBe(after[index]!);
			expect(pairs.every(([line], at) => at === 0 || line > pairs[at - 1]![0])).toBe(true);
			expect([before, after, pairs.length]).toEqual([before, after, shared(before, after)]);
		}
	});
	test("two long texts with nothing alike end at once", () => {
		const started = performance.now();
		expect(matchLines(Array.from({ length: 20_000 }, (_, i) => `a${i}`), Array.from({ length: 20_000 }, (_, i) => `b${i}`)).every(line => line === null)).toBe(true);
		expect(performance.now() - started).toBeLessThan(2000);
	});
});
