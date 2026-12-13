import { describe, expect, test } from "bun:test";
import { DEFAULT_CHOICE, DEFAULT_SIZE, MAX_SIZE, MIN_SIZE, STANDARD_SIZE, biggerSize, canBigger, canSmaller, fitSize, nextFit, readTextSize, serializeTextSize, shownSizeText, smallerSize, stepDown } from "../src/phone/text-size";

describe("the Terminal screen's text size (issue 811)", () => {
	test("is 12 by default, from 8 to 24", () => {
		expect([MIN_SIZE, DEFAULT_SIZE, MAX_SIZE, STANDARD_SIZE]).toEqual([8, 12, 24, 12]);
		expect(DEFAULT_CHOICE).toEqual({ kind: "size", px: 12 });
	});

	test("is read back tolerantly: anything missing, malformed or out of range is the default", () => {
		expect(readTextSize(null)).toEqual(DEFAULT_CHOICE);
		expect(readTextSize("")).toEqual(DEFAULT_CHOICE);
		for (const raw of ["abc", "12.5", "7", "25", "0", "-12", "NaN", "Infinity", "1e1", " 12", "12px", "{}", "fit ", "FIT"]) expect([raw, readTextSize(raw)]).toEqual([raw, DEFAULT_CHOICE]);
		expect(readTextSize("8")).toEqual({ kind: "size", px: 8 });
		expect(readTextSize("24")).toEqual({ kind: "size", px: 24 });
		expect(readTextSize("fit")).toEqual({ kind: "fit" });
	});

	test("is written so that it is read back", () => {
		for (const choice of [{ kind: "size", px: 8 }, { kind: "size", px: 17 }, { kind: "size", px: 24 }, { kind: "fit" }] as const) {
			expect(readTextSize(serializeTextSize(choice))).toEqual(choice);
		}
		expect(serializeTextSize({ kind: "size", px: 13 })).toBe("13");
		expect(serializeTextSize({ kind: "fit" })).toBe("fit");
	});

	test("goes up and down by one, and stops at 8 and 24", () => {
		expect([biggerSize(12), smallerSize(12)]).toEqual([13, 11]);
		expect([biggerSize(8), smallerSize(8)]).toEqual([9, 8]);
		expect([biggerSize(24), smallerSize(24)]).toEqual([24, 23]);
		expect([canSmaller(9), canSmaller(8), canSmaller(5.5)]).toEqual([true, false, false]);
		expect([canBigger(23), canBigger(24)]).toEqual([true, false]);
	});

	test("from a fit size goes to the next whole number, within 8 to 24", () => {
		expect([biggerSize(10.4), smallerSize(10.4)]).toEqual([11, 10]);
		expect([biggerSize(10.9), smallerSize(10.1)]).toEqual([11, 10]);
		expect([biggerSize(23.5), smallerSize(23.5)]).toEqual([24, 23]);
		expect([biggerSize(8.3), smallerSize(8.3)]).toEqual([9, 8]);
	});

	test("from a fit size under 8, bigger goes to 8 and smaller has nowhere to go", () => {
		expect(biggerSize(3.1)).toBe(8);
		expect(biggerSize(7.9)).toBe(8);
		expect(smallerSize(3.1)).toBe(8);
	});

	test("fits to the biggest size, up to 24, at which the screen is as wide as the room", () => {
		// 100 columns at 12px are 600 wide; 300 is room for half the size.
		expect(fitSize({ available: 300, screenWidth: 600, size: 12 })).toBe(6);
		// Cut down to one decimal, never up, so it fits.
		expect(fitSize({ available: 374, screenWidth: 720, size: 12 })).toBe(6.2);
		// Smaller and smaller as the columns grow, however small.
		expect(fitSize({ available: 374, screenWidth: 2400, size: 12 })).toBe(1.8);
		// Never bigger than 24.
		expect(fitSize({ available: 800, screenWidth: 100, size: 12 })).toBe(24);
	});

	test("fits again from what is measured, never staying at a size that still overflows", () => {
		// The measured screen is wider than the maths said: a smaller size than the same size was.
		expect(fitSize({ available: 374, screenWidth: 374.4, size: 6.2 })).toBe(6.1);
		// Room to spare: grows.
		expect(fitSize({ available: 374, screenWidth: 300, size: 6 })).toBe(7.4);
		// Exactly the room: stays.
		expect(fitSize({ available: 374, screenWidth: 374, size: 6.2 })).toBe(6.2);
	});

	test("gives an unmeasured screen no fit", () => {
		expect(fitSize({ available: 374, screenWidth: 0, size: 12 })).toBeNull();
		expect(fitSize({ available: 0, screenWidth: 100, size: 12 })).toBeNull();
		expect(fitSize({ available: 374, screenWidth: 100, size: 0 })).toBeNull();
	});

	test("sets the size that fits, then stops, or steps down a tenth when the page still scrolls sideways", () => {
		expect(nextFit({ available: 300, screenWidth: 600, size: 12, overflows: true })).toBe(6);
		expect(nextFit({ available: 374, screenWidth: 300, size: 6, overflows: false })).toBe(7.4);
		// The maths says the size now fits: done, unless the page says otherwise.
		expect(nextFit({ available: 374, screenWidth: 374, size: 6.2, overflows: false })).toBeNull();
		expect(nextFit({ available: 374, screenWidth: 374, size: 6.2, overflows: true })).toBe(6.1);
		expect(nextFit({ available: 374, screenWidth: 300, size: 6, overflows: true })).toBe(5.9);
		// Nothing measured: nothing to set.
		expect(nextFit({ available: 0, screenWidth: 300, size: 6, overflows: true })).toBeNull();
		expect(stepDown(6.3)).toBe(6.2);
	});

	test("says the size now, a fit size to one decimal", () => {
		expect([shownSizeText(12), shownSizeText(6.24), shownSizeText(6.25), shownSizeText(1.8), shownSizeText(10)]).toEqual(["12px", "6.2px", "6.3px", "1.8px", "10px"]);
	});
});
