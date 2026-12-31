import { describe, expect, test } from "bun:test";
import { tagDraftsOf, tagsSectionChange } from "../src/mainview/tags-settings-format";
import { WORKTREE_COLORS_NOTE } from "../src/phone/screens/ColorsRow";
import { applyPreferenceChange, defaultPreferences, readPreferences, writePreferences } from "../src/shared/preferences";
import { DEFAULT_WORKTREE_COLORS, WORKTREE_COLORS, WORKTREE_COLORS_LABELS, WORKTREE_COLORS_TITLE, readWorktreeColors } from "../src/shared/worktree-colors";
import { DEFAULT_TAGS, writeTags } from "../src/shared/worktree-tags";

describe("Worktree colors (issues 912 and 1414)", () => {
	test("is Full color by default, and a value that is not a choice is not read", () => {
		expect(DEFAULT_WORKTREE_COLORS).toBe("full");
		for (const value of [null, undefined, "", "Full", "sepia", "EDGE", 1, {}, []]) expect(readWorktreeColors(value)).toBeUndefined();
	});

	test("reads each choice it offers back", () => {
		expect(WORKTREE_COLORS).toEqual(["full", "edge"]);
		for (const colors of WORKTREE_COLORS) expect(readWorktreeColors(colors)).toBe(colors);
	});

	test("names its choices, and the phone says what a press does and where its choice stays", () => {
		expect(WORKTREE_COLORS_TITLE).toBe("Worktree colors");
		expect(WORKTREE_COLORS.map(colors => WORKTREE_COLORS_LABELS[colors])).toEqual(["Full color", "Left edge only"]);
		expect(WORKTREE_COLORS_NOTE).toContain("press and hold");
		expect(WORKTREE_COLORS_NOTE).toContain("Tap More (⋯)");
		expect(WORKTREE_COLORS_NOTE).toContain("stays on this phone");
	});

	test("is a preference of the desktop, kept in the settings file", () => {
		expect(defaultPreferences().worktreeColors).toBe("full");
		const { preferences } = applyPreferenceChange(defaultPreferences(), { worktreeColors: "edge" });
		expect(readPreferences(JSON.parse(JSON.stringify(writePreferences(preferences)))).worktreeColors).toBe("edge");
		expect(readPreferences({ worktreeColors: "sepia" }).worktreeColors).toBe("full");
		expect(applyPreferenceChange(preferences, { worktreeColors: "sepia" as never })).toEqual({ preferences, unreadable: ["worktreeColors"] });
	});

	test("is saved by the Tags section only when it changed", () => {
		const saved = writeTags(DEFAULT_TAGS);
		const choices = { mergedName: "purple", worktreeColors: "full" } as const;
		expect(tagsSectionChange(tagDraftsOf(saved), saved, choices, choices)).toBeNull();
		expect(tagsSectionChange(tagDraftsOf(saved), saved, { ...choices, worktreeColors: "edge" }, choices)).toEqual({ worktreeColors: "edge" });
	});
});
