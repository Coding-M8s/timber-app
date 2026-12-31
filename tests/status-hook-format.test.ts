import { describe, expect, test } from "bun:test";
import { brokenFix, entriesInstallNote, entryCount, folderOf, offLine, onLine, removeButton, selfReportLine } from "../src/mainview/status-hook-format";
import { type HookDetails, STATUS_HOOK_SCRIPT, hookedAgent } from "../src/shared/status-hooks";

const hook = (more: Partial<HookDetails> = {}): HookDetails => ({
	agent: "cursor", agentName: "Cursor CLI", file: "~/.cursor/hooks.json", exists: true, state: { kind: "off" }, byHand: null, token: "t",
	entries: '{"command": "a"}', present: [], script: STATUS_HOOK_SCRIPT, scriptPath: "~/.config/timber-app/status-hook", kind: "entries", checked: "Cursor CLI 1", run: true, ...more,
});
const REMOVE = { action: "remove" as const, label: "Remove…" };

describe("selfReportLine", () => {
	test("names the states an agent reports itself, or says only that it does", () => {
		expect(selfReportLine(["working", "done"]).text).toBe("Reports working and done itself.");
		expect(selfReportLine([]).text).toBe("Reports its status itself.");
	});
});

describe("removeButton", () => {
	test("is Remove unless the hook is taken out by hand, as entries or as a file", () => {
		expect(removeButton(hook())).toEqual(REMOVE);
		expect(removeButton(hook({ byHand: "Read-only." }))).toEqual({ action: "remove-by-hand", label: "Show the entries to remove…" });
		expect(removeButton(hook({ byHand: "Read-only.", kind: "file" }))).toEqual({ action: "remove-by-hand", label: "Show the file to delete…" });
	});
});

describe("offLine", () => {
	test("offers Turn on, saying what sessions show without the hook", () => {
		expect(offLine(hook())).toMatchObject({ text: "Off. Its sessions show only running or exited.", actions: [{ action: "install" }] });
	});

	test("a file of the app's own says its agent's caveat when it has one", () => {
		const caveat = hookedAgent("opencode")?.status.hook.caveat;
		expect(offLine(hook({ agent: "opencode", kind: "file" })).text).toBe(`Off. ${caveat || "Its sessions show only running or exited."}`);
	});

	test("by hand, it says why and offers the entries or the plugin to add", () => {
		expect(offLine(hook({ byHand: "Read-only." }))).toMatchObject({ text: "Off. Read-only.", actions: [{ action: "add-by-hand", label: "Show the entries to add…" }] });
		expect(offLine(hook({ byHand: "Read-only.", kind: "file" })).actions[0]!.label).toBe("Show the plugin to add…");
	});
});

describe("onLine", () => {
	test("says what it reports, that it does not report needs you, and whether it was checked by running", () => {
		expect(onLine(hook(), ["working", "done"], REMOVE).text).toBe("On, in ~/.cursor/hooks.json. Reports working and done; not needs you.");
		expect(onLine(hook({ run: false }), ["working", "blocked"], REMOVE).text).toBe("On, in ~/.cursor/hooks.json. Reports working and needs you. Not yet checked by running Cursor CLI.");
	});
});

describe("brokenFix", () => {
	test("is by hand only with nothing of the app's there, else Remove takes it out", () => {
		expect(brokenFix(hook())).toBe("Fix it by hand");
		expect(brokenFix(hook({ present: ["x"] }))).toBe("Remove takes out the app's entries, or fix it by hand");
		expect(brokenFix(hook({ present: ["x"], kind: "file" }))).toBe("Remove deletes the app's plugin, or fix it by hand");
	});
});

describe("entryCount", () => {
	test("counts the commands of the entries", () => {
		expect(entryCount('{"command": "a"}')).toBe("an entry");
		expect(entryCount('[{"command": "a"}, {"command": "b"}]')).toBe("2 entries");
		expect(entryCount("{}")).toBe("0 entries");
	});
});

describe("entriesInstallNote", () => {
	test("says where the entries go and whether running the agent checked them", () => {
		expect(entriesInstallNote(hook())).toBe("Adds to ~/.cursor/hooks.json. Nothing else in it changes. On Windows, Cursor CLI started from Git Bash takes no prompt while one of your hooks is on, this one too: it runs them in a shell that cannot read them.");
		expect(entriesInstallNote(hook({ exists: false, run: false }))).toBe("Makes ~/.cursor/hooks.json, which is not there yet. On Windows, Cursor CLI started from Git Bash takes no prompt while one of your hooks is on, this one too: it runs them in a shell that cannot read them. Not yet checked by running Cursor CLI.");
	});
});

describe("folderOf", () => {
	test("keeps the folder with its last slash, or the whole path without one", () => {
		expect(folderOf("~/.config/opencode/plugin/timber.js")).toBe("~/.config/opencode/plugin/");
		expect(folderOf("timber.js")).toBe("timber.js");
	});
});
