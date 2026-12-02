import { describe, expect, test } from "bun:test";
import { customColorNotes, describeSv, hexToHsv, hsvToHex, pointToSv, readHexInput, stepSv } from "../src/mainview/color-picker-format";
import { BUILT_IN_THEMES, DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME } from "../src/shared/builtin-themes";

describe("the color picker's colors", () => {
	test("hue, saturation, and brightness turn into lowercase #rrggbb and back", () => {
		expect(hsvToHex({ h: 0, s: 1, v: 1 })).toBe("#ff0000");
		expect(hsvToHex({ h: 120, s: 1, v: 1 })).toBe("#00ff00");
		expect(hsvToHex({ h: 240, s: 1, v: 0.5 })).toBe("#000080");
		expect(hsvToHex({ h: 360, s: 0, v: 1 })).toBe("#ffffff");
		for (const hex of ["#00ee55", "#2f7dff", "#808080", "#000000", "#c79bf2"] as const) expect(hsvToHex(hexToHsv(hex))).toBe(hex);
		// A gray keeps the hue it was given, so the strip does not jump when saturation reaches 0.
		expect(hexToHsv("#808080", 200).h).toBe(200);
	});

	test("the hex field takes three or six digits, with or without #, in any case", () => {
		expect(readHexInput("#00EE55")).toBe("#00ee55");
		expect(readHexInput(" 0e5 ")).toBe("#00ee55");
		for (const bad of ["", "#", "#0e", "#00ee5", "#00ee5500", "green", "#ggg"]) expect(readHexInput(bad)).toBeNull();
	});

	test("the square gives saturation to the right and brightness to the top, held inside it", () => {
		const box = { left: 10, top: 20, width: 200, height: 100 };
		expect(pointToSv(110, 70, box)).toEqual({ s: 0.5, v: 0.5 });
		expect(pointToSv(-50, 500, box)).toEqual({ s: 0, v: 0 });
		expect(pointToSv(500, -50, box)).toEqual({ s: 1, v: 1 });
	});

	test("the arrows move the square by 1%, or 10% with Shift, and say where it is", () => {
		const hsv = { h: 140, s: 0.5, v: 0.5 };
		expect(stepSv(hsv, "ArrowRight", false)).toEqual({ h: 140, s: 0.51, v: 0.5 });
		expect(stepSv(hsv, "ArrowDown", true)).toEqual({ h: 140, s: 0.5, v: 0.4 });
		expect(stepSv({ ...hsv, v: 0.95 }, "ArrowUp", true)).toEqual({ h: 140, s: 0.5, v: 1 });
		expect(stepSv(hsv, "End", false)).toEqual({ h: 140, s: 1, v: 0.5 });
		expect(stepSv(hsv, "a", false)).toBeNull();
		expect(describeSv(hsv)).toBe("Saturation 50%, brightness 50%");
	});
});

describe("the notes on a custom color", () => {
	test("name the themes where the stripe is faint and where the tint is lighter", () => {
		expect(customColorNotes("#00ee55", [DEFAULT_DARK_THEME])).toEqual([]);
		expect(customColorNotes("#00ee55", [DEFAULT_DARK_THEME, DEFAULT_LIGHT_THEME])[0]).toBe("The stripe is faint on the sidebar in Timber Light.");
		expect(customColorNotes("#ffffff", BUILT_IN_THEMES)).toEqual([
			"The stripe is faint on the sidebar in Timber Light and Solarized Light.",
			"The tint is lighter in Timber Dark, Gruvbox Dark, Nord and Solarized Dark, so the words on it stay clear.",
		]);
		expect(customColorNotes("not a color", BUILT_IN_THEMES)).toEqual([]);
	});
});
