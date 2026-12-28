import { describe, expect, test } from "bun:test";
import { applyPreferenceChange, defaultPreferences, readPreferences, writePreferences } from "../src/shared/preferences";
import {
	SKIP_LIMIT, confirmsSync, defaultSyncConfirmSetting, forgetSkippedRepository, readSyncConfirmSetting,
	sameSyncConfirmSetting, skipsConfirmation, withSkipped, writeSyncConfirmSetting,
} from "../src/shared/sync-confirm-setting";

describe("the setting of whether Pull, or Push, asks", () => {
	test("asks before pulling in every repository by default", () => {
		expect(defaultSyncConfirmSetting()).toEqual({ ask: true, skip: [] });
		expect(defaultPreferences().pull).toEqual({ ask: true, skip: [] });
		expect(confirmsSync(defaultSyncConfirmSetting(), "/work/app")).toBe(true);
	});

	test("asks only while Ask before pulling is on and the repository's own switch is off", () => {
		const skipped = { ask: true, skip: ["/work/app"] };
		expect(confirmsSync(skipped, "/work/app")).toBe(false);
		expect(confirmsSync(skipped, "/work/other")).toBe(true);
		expect(confirmsSync({ ask: false, skip: [] }, "/work/app")).toBe(false);
		expect(confirmsSync({ ask: false, skip: ["/work/app"] }, "/work/other")).toBe(false);
		expect(skipsConfirmation({ ask: false, skip: [] }, "/work/app")).toBe(false);
		expect(skipsConfirmation(skipped, "/work/app")).toBe(true);
	});

	test("reads a whole setting, with the paths sorted and each once", () => {
		expect(readSyncConfirmSetting({ ask: false, skip: ["/b", "/a", "/b"] })).toEqual({ ask: false, skip: ["/a", "/b"] });
		expect(readSyncConfirmSetting({ ask: true, skip: [] })).toEqual({ ask: true, skip: [] });
	});

	test("refuses a setting any part of which cannot be read", () => {
		for (const value of [null, undefined, "on", [], { ask: "yes", skip: [] }, { skip: [] }, { ask: true }, { ask: true, skip: "/a" }, { ask: true, skip: [""] }, { ask: true, skip: [3] }, { ask: true, skip: ["/a\n/b"] }]) {
			expect(readSyncConfirmSetting(value)).toBeUndefined();
		}
		const many = Array.from({ length: SKIP_LIMIT + 1 }, (_, index) => `/work/repo-${index}`);
		expect(readSyncConfirmSetting({ ask: true, skip: many })).toBeUndefined();
	});

	test("a saved value that cannot be read asks, never skips", () => {
		expect(readPreferences({ pull: "skip everything" }).pull).toEqual({ ask: true, skip: [] });
		// Any part that cannot be read: the whole setting asks, even what could be read of it.
		expect(readPreferences({ pull: { ask: 0, skip: ["/work/app"] } }).pull).toEqual({ ask: true, skip: [] });
		expect(readPreferences({ pull: { ask: false, skip: "everything" } }).pull).toEqual({ ask: true, skip: [] });
		expect(readPreferences({ pull: { ask: false, skip: ["/work/app", 4] } }).pull).toEqual({ ask: true, skip: [] });
		expect(confirmsSync(readPreferences({ pull: { ask: false } }).pull, "/work/app")).toBe(true);
	});

	test("Push has a setting of its own: a file from before it keeps Pull's and asks for Push, and each reads and falls back alone", () => {
		const before = readPreferences({ pull: { ask: false, skip: ["/work/app"] } });
		expect(before.pull).toEqual({ ask: false, skip: ["/work/app"] });
		expect(before.push).toEqual({ ask: true, skip: [] });
		const pull = { ask: true, skip: ["/work/pull"] };
		expect(readPreferences({ pull, push: { ask: false, skip: "everything" } })).toMatchObject({ pull, push: { ask: true, skip: [] } });
		expect(readPreferences({ pull: 3, push: { ask: false, skip: [] } })).toMatchObject({ pull: { ask: true, skip: [] }, push: { ask: false, skip: [] } });
		expect(applyPreferenceChange({ ...defaultPreferences(), pull }, { push: { ask: false, skip: ["/work/push"] } }).preferences).toMatchObject({ pull, push: { ask: false, skip: ["/work/push"] } });
	});

	test("compares and writes every part, and survives a write and a read", () => {
		const setting = { ask: false, skip: ["/work/app"] };
		expect(sameSyncConfirmSetting(setting, { ask: false, skip: ["/work/app"] })).toBe(true);
		expect(sameSyncConfirmSetting(setting, { ask: true, skip: ["/work/app"] })).toBe(false);
		expect(sameSyncConfirmSetting(setting, { ask: false, skip: [] })).toBe(false);
		expect(sameSyncConfirmSetting(setting, { ask: false, skip: ["/work/other"] })).toBe(false);
		expect(writeSyncConfirmSetting(setting)).toEqual({ ask: false, skip: ["/work/app"] });
		expect(readPreferences(writePreferences({ ...defaultPreferences(), pull: setting })).pull).toEqual(setting);
	});

	test("turns one repository's switch on and off, and forgets a repository that left", () => {
		const one = withSkipped(defaultSyncConfirmSetting(), "/work/b", true);
		const two = withSkipped(one, "/work/a", true);
		expect(two).toEqual({ ask: true, skip: ["/work/a", "/work/b"] });
		expect(withSkipped(two, "/work/a", true)).toEqual(two);
		expect(withSkipped(two, "/work/a", false)).toEqual({ ask: true, skip: ["/work/b"] });
		expect(forgetSkippedRepository(two, "/work/b")).toEqual({ ask: true, skip: ["/work/a"] });
		expect(forgetSkippedRepository({ ask: false, skip: [] }, "/work/b")).toEqual({ ask: false, skip: [] });
	});
});
