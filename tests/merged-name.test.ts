import { describe, expect, test } from "bun:test";
import { DEFAULT_MERGED_NAME_COLOR, MERGED_NAME_COLORS, MERGED_NAME_COLOR_LABELS, mergedNameValue, readMergedNameColor } from "../src/shared/merged-name";
import { applyPreferenceChange, defaultPreferences, readPreferences } from "../src/shared/preferences";

describe("the merged worktree's name color", () => {
	test("is the theme's merged purple by default, and each choice is a theme color", () => {
		expect(DEFAULT_MERGED_NAME_COLOR).toBe("purple");
		expect(defaultPreferences().mergedName).toBe("purple");
		expect(MERGED_NAME_COLORS.map(mergedNameValue)).toEqual(["var(--merged)", "var(--tag-1)", "var(--tag-2)", "var(--tag-3)", "var(--tag-4)", "currentColor"]);
		for (const color of MERGED_NAME_COLORS) expect(MERGED_NAME_COLOR_LABELS[color].length).toBeGreaterThan(0);
	});

	test("reads only a choice it knows, and a saved value it cannot read takes the default", () => {
		for (const color of MERGED_NAME_COLORS) expect(readMergedNameColor(color)).toBe(color);
		for (const value of ["Purple", "orange", "", 3, null, undefined, {}]) expect(readMergedNameColor(value)).toBeUndefined();
		expect(readPreferences({ mergedName: "blue" }).mergedName).toBe("blue");
		expect(readPreferences({ mergedName: "red" }).mergedName).toBe("purple");
	});

	test("a change it cannot read is refused, and the rest stays", () => {
		const saved = defaultPreferences();
		expect(applyPreferenceChange(saved, { mergedName: "yellow" }).preferences.mergedName).toBe("yellow");
		expect(applyPreferenceChange(saved, { mergedName: "red" as never })).toEqual({ preferences: saved, unreadable: ["mergedName"] });
	});
});
