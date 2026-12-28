import { describe, expect, test } from "bun:test";
import { DEFAULT_MERGED_NAME_COLOR, MERGED_NAME_COLORS, MERGED_NAME_COLOR_LABELS, type MergedNameColor, mergedNameValue, readMergedNameColor } from "../src/shared/merged-name";
import { applyPreferenceChange, defaultPreferences, readPreferences } from "../src/shared/preferences";
import { DEFAULT_TAGS, writeTags } from "../src/shared/worktree-tags";
import { applyMergedName } from "../src/mainview/merged-name-apply";
import { editTagDraft, tagDraftsOf, tagsSectionChange } from "../src/mainview/tags-settings-format";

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

describe("applying the merged name's color to the page", () => {
	test("sets --merged-name on the root to the choice's theme color", () => {
		const set: [string, string][] = [];
		const root = { style: { setProperty: (name: string, value: string) => void set.push([name, value]) } };
		applyMergedName("green", root);
		applyMergedName("plain", root);
		expect(set).toEqual([["--merged-name", "var(--tag-4)"], ["--merged-name", "currentColor"]]);
		// Without a page it does nothing.
		expect(() => applyMergedName("blue", undefined)).not.toThrow();
	});
});

describe("what a Save of the Tags section saves", () => {
	const saved = writeTags(DEFAULT_TAGS);
	const drafts = tagDraftsOf(saved);
	const choices = (mergedName: MergedNameColor) => ({ mergedName, worktreeColors: "full" as const });
	test("nothing while nothing changed, the color alone, the tags alone, or both", () => {
		expect(tagsSectionChange(drafts, saved, choices("purple"), choices("purple"))).toBeNull();
		expect(tagsSectionChange(drafts, saved, choices("green"), choices("purple"))).toEqual({ mergedName: "green" });
		const renamed = editTagDraft(drafts, "work", { name: "Mine" });
		expect(tagsSectionChange(renamed, saved, choices("purple"), choices("purple"))).toEqual({ tags: [{ ...saved[0]!, name: "Mine" }, ...saved.slice(1)] });
		expect(tagsSectionChange(renamed, saved, choices("blue"), choices("purple"))).toEqual({ tags: [{ ...saved[0]!, name: "Mine" }, ...saved.slice(1)], mergedName: "blue" });
	});

	test("nothing while a tag has a problem, even when the color changed", () => {
		expect(tagsSectionChange(editTagDraft(drafts, "work", { name: "" }), saved, choices("green"), choices("purple"))).toBeNull();
	});
});
