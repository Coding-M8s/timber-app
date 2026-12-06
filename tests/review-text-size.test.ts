import { describe, expect, test } from "bun:test";
import { applyPreferenceChange, defaultPreferences, readPreferences, writePreferences } from "../src/shared/preferences";
import { REVIEW_TEXT_SIZES, readReviewTextSize, reviewTextSizeChoices } from "../src/shared/review-text-size";

/** The Review text size setting (issue 663): how its value is read and offered, and how it is saved. */

describe("readReviewTextSize", () => {
	test("reads a number from 80% to 150%, to two decimals", () => {
		expect(readReviewTextSize(1)).toBe(1);
		expect(readReviewTextSize(0.8)).toBe(0.8);
		expect(readReviewTextSize(1.5)).toBe(1.5);
		expect(readReviewTextSize(1.25)).toBe(1.25);
		expect(readReviewTextSize(1.333)).toBe(1.33);
	});

	test("refuses anything else", () => {
		for (const value of [undefined, null, "1.25", "125%", true, [], {}, Number.NaN, Number.POSITIVE_INFINITY, 0, -1, 0.79, 1.51, 2, 3]) {
			expect(readReviewTextSize(value)).toBeUndefined();
		}
	});
});

describe("reviewTextSizeChoices", () => {
	test("offer 80% to 150% in order, 100% among them", () => {
		expect(reviewTextSizeChoices(1)).toEqual([0.8, 0.9, 1, 1.1, 1.25, 1.5]);
		expect(REVIEW_TEXT_SIZES).toContain(1);
	});

	test("also offer a saved size that is not one of them, in its place", () => {
		const choices = reviewTextSizeChoices(1.33);
		expect(choices).toHaveLength(REVIEW_TEXT_SIZES.length + 1);
		expect(choices.indexOf(1.33)).toBe(choices.indexOf(1.25) + 1);
	});
});

describe("the reviewTextSize preference", () => {
	test("is 100% until one is saved, and in a file from before the app had it", () => {
		expect(defaultPreferences().reviewTextSize).toBe(1);
		expect(readPreferences({ sidebarSide: "right" }).reviewTextSize).toBe(1);
	});

	test("a saved size is kept across a write and a read, as across a restart", () => {
		const saved = { ...defaultPreferences(), reviewTextSize: 1.25 };
		expect(readPreferences(writePreferences(saved)).reviewTextSize).toBe(1.25);
	});

	test("a saved size out of range, or not a number, reads as 100% and costs nothing else", () => {
		for (const value of [0.5, 0.79, 1.51, 2, "125%", null]) {
			expect(readPreferences({ sidebarSide: "right", reviewTextSize: value })).toEqual({ ...defaultPreferences(), sidebarSide: "right" });
		}
	});

	test("a change out of range is refused, not saved as something else", () => {
		const saved = { ...defaultPreferences(), reviewTextSize: 1.1 };
		expect(applyPreferenceChange(saved, { reviewTextSize: 1.5 })).toEqual({ preferences: { ...saved, reviewTextSize: 1.5 }, unreadable: [] });
		expect(applyPreferenceChange(saved, { reviewTextSize: 3 })).toEqual({ preferences: saved, unreadable: ["reviewTextSize"] });
	});
});
