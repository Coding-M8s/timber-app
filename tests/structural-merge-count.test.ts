/** How often a thing may stand in a merge, by counts alone and by each side's change (issue 1550). */

import { describe, expect, test } from "bun:test";
import { changeOf, miscount, tallyOf, type Change } from "../src/shared/structural-merge/check-count";

const tally = (text: string) => tallyOf(text.split(" ").filter(Boolean));
const change = (gone: string, added: string): Change => ({ gone: tally(gone), added: tally(added) });

describe("changeOf", () => {
	test("says what each run of changed lines has less and more of", () => {
		const base = [["a", "/"], ["b"], ["c", "/"], ["d"]];
		const side = [["a", "/"], ["b", "x"], ["d"], ["/", "/"]];
		const found = changeOf(base, side, [0, null, 3, null]);
		// "b" stays in its run of lines, so it is neither gone nor added.
		expect([...found.gone]).toEqual([["c", 1], ["/", 1]]);
		expect([...found.added]).toEqual([["x", 1], ["/", 2]]);
	});

	test("counts what a run only moves about inside itself as no change", () => {
		const found = changeOf([["a", "b"], ["c"]], [["c"], ["b", "a"]], [null, null]);
		expect([found.gone.size, found.added.size]).toEqual([0, 0]);
	});
});

describe("miscount", () => {
	const sides = (): [Change, Change] => [change("/ / x", "/"), change("/ / x", "")];

	test("takes a sign both sides took out as one thing or two", () => {
		// Four in base; both took two out, the same two, and ours put one in elsewhere.
		const [base, ours, theirs] = [tally("/ / / / x"), tally("/ / /"), tally("/ /")];
		expect(miscount(base, ours, theirs, tally("/ / /"), sides)).toBeNull();
		expect(miscount(base, ours, theirs, tally("/ / /"))).toEqual({ thing: "/", lost: false });
		expect(miscount(base, ours, theirs, tally("/ / / /"), sides)).toEqual({ thing: "/", lost: false });
	});

	test("never asks for the changes when the counts account for all", () => {
		const asked = () => {
			throw new Error("asked");
		};
		expect(miscount(tally("a /"), tally("a / b"), tally("a /"), tally("a / b"), asked)).toBeNull();
	});

	test("holds a name, a number, and a text to the counts alone", () => {
		const moved = (): [Change, Change] => [change("n1 7 \"t\"", ""), change("n1 7 \"t\"", "n1 7 \"t\"")];
		for (const thing of ["n1", "7", "\"t\""]) {
			expect(miscount(tally(thing), tally(""), tally(thing), tally(thing), moved)).toEqual({ thing, lost: false });
		}
	});
});
