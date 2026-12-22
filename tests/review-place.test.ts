import { describe, expect, test } from "bun:test";
import { type HeldPart, holdPart, personScrolled, reviewPlaceIn, shiftOfPart } from "../src/mainview/review-place";

/** The place in a review (issue 1175), as plain decisions. The panel itself is in tests/review-place-browser.test.ts. */

const EDGE = 100;
const parts = [{ key: "heading", top: -50, height: 20 }, { key: "long", top: 40, height: 200 }, { key: "next", top: 250, height: 20 }];
const held = (offset: number): HeldPart => ({ part: { kind: "row", row: "long", offset }, height: 200, wrap: "800 13px" });

describe("the place in a review", () => {
	test("is kept for a branch's round, and another round or branch starts at the top, closed", () => {
		const place = reviewPlaceIn(undefined, "feat/a", 2);
		expect(place).toEqual({ branch: "feat/a", round: 2, held: { part: { kind: "top" }, height: 0, wrap: "" }, open: new Set() });
		place.held = held(-60);
		place.open.add("score");
		expect(reviewPlaceIn(place, "feat/a", 2)).toBe(place);
		for (const other of [reviewPlaceIn(place, "feat/a", 3), reviewPlaceIn(place, "feat/b", 2)]) {
			expect(other.held.part).toEqual({ kind: "top" });
			expect(other.open.size).toBe(0);
		}
	});

	test("is the first part that reaches into the view, or the top", () => {
		expect(holdPart(300, parts, EDGE, "800 13px")).toEqual(held(-60));
		expect(holdPart(0, parts, EDGE, "800 13px").part).toEqual({ kind: "top" });
		expect(holdPart(300, [], EDGE, "800 13px").part).toEqual({ kind: "top" });
	});

	test("is put back by pixels while the text wraps the same, though the part grew", () => {
		expect(shiftOfPart(held(-60), 300, { key: "long", top: 70, height: 260 }, EDGE, "800 13px")).toBe(30);
		expect(shiftOfPart(held(-60), 300, { key: "long", top: 40, height: 200 }, EDGE, "800 13px")).toBeNull();
	});

	test("is put back at the same share of a part cut by the top edge, once its text wrapped again", () => {
		// 60 of 200 pixels were above the edge, so 120 of 400 are.
		expect(shiftOfPart(held(-60), 300, { key: "long", top: 40, height: 400 }, EDGE, "400 13px")).toBe(60);
		// A part wholly in view keeps its distance from the top.
		expect(shiftOfPart(held(30), 300, { key: "long", top: 200, height: 400 }, EDGE, "400 13px")).toBe(70);
	});

	test("changes with the person's scrolls, not with the panel moved up to its new end", () => {
		expect(personScrolled(300, 300, 900)).toBe(false);
		expect(personScrolled(300, 280, 900)).toBe(true);
		expect(personScrolled(300, 900, 900)).toBe(true);
		expect(personScrolled(300, 220, 220)).toBe(false);
	});
});
