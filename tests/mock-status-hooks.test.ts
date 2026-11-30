import { describe, expect, test } from "bun:test";
import { type InspectedHook, hookChange, installStep, removeStep } from "../src/mainview/engine/mock-status-hooks";
import type { HookDetails } from "../src/shared/status-hooks";

const details = (extra: Partial<HookDetails> = {}): HookDetails => ({
	agent: "claude", agentName: "Claude Code", file: "~/.claude/settings.json", exists: true, state: { kind: "off" }, byHand: null, token: "t1",
	entries: "{}", present: [], kind: "entries", script: "#!/bin/sh", scriptPath: "~/.config/timber-app/status-hook", checked: "1.0", run: true, ...extra,
} as HookDetails);
const found = (extra: Partial<HookDetails> = {}, installed: string | null = "on", removed: string | null | undefined = "off"): InspectedHook => ({ details: details(extra), installed, removed });
const unremovable = (extra: Partial<HookDetails>): InspectedHook => ({ details: details(extra), installed: null, removed: undefined });
const file = { text: "old", scriptMissing: true };

describe("the mock status hooks' parts", () => {
	test("a file changed since it was shown is not written", () => {
		expect(hookChange(found(), "t0", "install", file)).toEqual({ outcome: "changed-since", message: "~/.claude/settings.json changed since it was shown. Nothing was written; look at it again." });
	});

	test("entries kept by hand still get the script when turned on, and are refused otherwise", () => {
		const byHand = found({ byHand: "It is a link." });
		expect(hookChange(byHand, "t1", "install", file)).toEqual({ outcome: "done", message: "The script is in place at ~/.config/timber-app/status-hook. Add the entries to ~/.claude/settings.json by hand.", file: { text: "old", scriptMissing: false } });
		expect(hookChange(byHand, "t1", "remove", file)).toEqual({ outcome: "refused", message: "It is a link. Nothing was written." });
		expect(hookChange(found({ byHand: "It is a link.", state: { kind: "on" } } as never), "t1", "install", file).outcome).toBe("refused");
		expect(hookChange(found({ byHand: "It is a link.", kind: "file" }), "t1", "install", file)).toEqual({ outcome: "refused", message: "It is a link. Nothing was written." });
	});

	test("hooks the app writes go on or off", () => {
		expect(hookChange(found(), "t1", "install", file).file).toEqual({ text: "on", scriptMissing: false });
		expect(hookChange(found({ present: ["entry"] }), "t1", "remove", file).file).toEqual({ text: "off", scriptMissing: true });
	});

	test("only a hook that is off is turned on", () => {
		expect(installStep(found({ state: { kind: "on" } } as never), file)).toEqual({ outcome: "refused", message: "The Claude Code status hook is not off. Nothing was written." });
		expect(installStep(found({}, null), file).outcome).toBe("refused");
		expect(installStep(found(), file)).toEqual({ outcome: "done", message: "The Claude Code status hook is on, in ~/.claude/settings.json.", file: { text: "on", scriptMissing: false } });
	});

	test("only entries or a plugin that are there are removed", () => {
		expect(removeStep(found(), file)).toEqual({ outcome: "refused", message: "The app's entries are not in ~/.claude/settings.json. Nothing was written." });
		expect(removeStep(unremovable({ present: ["x"] }), file).outcome).toBe("refused");
		expect(removeStep(unremovable({ kind: "file", present: ["x"] }), file)).toEqual({ outcome: "refused", message: "~/.claude/settings.json is not the app's plugin. Nothing was deleted." });
		expect(removeStep(found({ kind: "file", present: ["x"] }, "on", null), file)).toEqual({ outcome: "done", message: "The Claude Code status hook is off: the app's plugin, ~/.claude/settings.json, was deleted.", file: { text: null, scriptMissing: true } });
		expect(removeStep(found({ present: ["x"] }, "on", null), file).message).toBe("The Claude Code status hook is off, and ~/.claude/settings.json, left empty, was deleted.");
		expect(removeStep(found({ present: ["x"] }), file).message).toBe("The Claude Code status hook is off. The app's entries were taken out of ~/.claude/settings.json.");
	});
});
