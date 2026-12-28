import { describe, expect, test } from "bun:test";
import type { PersonalChop } from "../src/shared/chops";
import { applyPreferenceChange, defaultPreferences, readPreferences, writePreferences } from "../src/shared/preferences";
import { RECENT_CHOPS_KEPT, readRecentChops, recentAfterChopsSaved, recentChopsOf, sameRecentChops, withRecentChop } from "../src/shared/recent-chops";

const REPO = "/work/timber";
const chop = (name: string, repository: string | null = null): PersonalChop => ({ name, kind: "command", text: "pwd", description: "", agent: null, repository, sound: null });

describe("remembering a run", () => {
	test("the latest goes first, once, ignoring case", () => {
		const recent = [REPO, REPO, REPO].reduce((all, repository, index) => withRecentChop(all, repository, ["Test", "Lint", "test"][index]!), {});
		expect(recentChopsOf(recent, REPO)).toEqual(["test", "Lint"]);
		expect(recentChopsOf(recent, "/work/other")).toEqual([]);
	});

	test("the one run last already changes nothing", () => {
		const recent = { [REPO]: ["Test"] };
		expect(withRecentChop(recent, REPO, "Test")).toBe(recent);
	});

	test("only so many are kept", () => {
		const full = { [REPO]: Array.from({ length: RECENT_CHOPS_KEPT }, (_, index) => `Chop ${index}`) };
		const names = recentChopsOf(withRecentChop(full, REPO, "New"), REPO);
		expect([names.length, names[0], names.at(-1)]).toEqual([RECENT_CHOPS_KEPT, "New", `Chop ${RECENT_CHOPS_KEPT - 2}`]);
	});
});

describe("saving the person's own chops", () => {
	test("a renamed chop stays, in every repository the rename reaches", () => {
		const renames = [{ repository: null, from: "Test", to: "Check", shadowed: ["/work/other"] }];
		const recent = { [REPO]: ["Lint", "Test"], "/work/other": ["Test"] };
		expect(recentAfterChopsSaved(recent, [chop("Test"), chop("Test", "/work/other")], [chop("Check"), chop("Test", "/work/other")], renames)).toEqual({ [REPO]: ["Lint", "Check"], "/work/other": ["Test"] });
	});

	test("a deleted chop leaves, and one of the repository's file is left alone", () => {
		expect(recentAfterChopsSaved({ [REPO]: ["Mine", "From the file"] }, [chop("Mine")], [])).toEqual({ [REPO]: ["From the file"] });
		expect(recentAfterChopsSaved({ [REPO]: ["Mine"] }, [chop("Mine")], [])).toEqual({});
	});

	test("one deleted for every repository stays where one for this repository has its name", () => {
		expect(recentAfterChopsSaved({ [REPO]: ["Mine"] }, [chop("Mine"), chop("Mine", REPO)], [chop("Mine", REPO)])).toEqual({ [REPO]: ["Mine"] });
	});
});

describe("the recentChops preference", () => {
	test("is written and read back", () => {
		const preferences = { ...defaultPreferences(), recentChops: { [REPO]: ["Test"] } };
		expect(readPreferences(writePreferences(preferences)).recentChops).toEqual({ [REPO]: ["Test"] });
	});

	test("a save with a name that cannot be read is refused, and a settings file keeps the rest", () => {
		const damaged = { [REPO]: ["Test", 4, "test", "bad\nname"], "": ["Lint"], "/work/other": "Lint" };
		expect(applyPreferenceChange(defaultPreferences(), { recentChops: damaged }).unreadable).toEqual(["recentChops"]);
		expect(readPreferences({ recentChops: damaged }).recentChops).toEqual({ [REPO]: ["Test"] });
		expect(readRecentChops([])).toBeUndefined();
		expect(readPreferences({ recentChops: 3 }).recentChops).toEqual({});
	});

	test("is the same only with the same names in the same order", () => {
		expect(sameRecentChops({ [REPO]: ["A", "B"] }, { [REPO]: ["A", "B"] })).toBe(true);
		expect(sameRecentChops({ [REPO]: ["A", "B"] }, { [REPO]: ["B", "A"] })).toBe(false);
		expect(sameRecentChops({ [REPO]: ["A"] }, {})).toBe(false);
	});
});
