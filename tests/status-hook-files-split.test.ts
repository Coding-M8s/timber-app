import { describe, expect, test } from "bun:test";
import { fileState, planByHand, removedMessage, scriptRefusal, withScript } from "../src/bun/status-hook-files";

describe("fileState", () => {
	test("a file that cannot be read is broken for that reason", () => {
		expect(fileState("It is not a file.", { kind: "off" }, "entries", "~/.x")).toEqual({ kind: "broken", reason: "It is not a file." });
		expect(fileState("It is not a file.", { kind: "broken", reason: "other" }, "file", "~/.x")).toEqual({ kind: "broken", reason: "It is not a file." });
	});

	test("a file of the app's own it did not write is named", () => {
		expect(fileState(null, { kind: "broken", reason: "other" }, "file", "~/plugin.js")).toEqual({ kind: "broken", reason: "~/plugin.js is there, but the app did not write it." });
	});

	test("otherwise the plan's state stands", () => {
		expect(fileState(null, { kind: "broken", reason: "bad JSON" }, "entries", "~/.x")).toEqual({ kind: "broken", reason: "bad JSON" });
		expect(fileState(null, { kind: "on" }, "file", "~/.x")).toEqual({ kind: "on" });
	});
});

describe("planByHand", () => {
	test("the reason found reading the file comes first", () => {
		expect(planByHand("linked", { comments: true, unsafe: true }, "~/.x")).toBe("linked");
	});

	test("then comments, then a value that cannot be written back", () => {
		expect(planByHand(null, { comments: true, unsafe: true }, "~/.x")).toBe("~/.x holds comments, which the app would drop if it wrote the file.");
		expect(planByHand(null, { comments: false, unsafe: true }, "~/.x")).toBe("~/.x holds a value the app could not write back exactly.");
		expect(planByHand(null, { comments: false, unsafe: false }, "~/.x")).toBeNull();
	});
});

describe("withScript", () => {
	test("a missing or unusable script breaks the hook, a different one changes it", () => {
		expect(withScript({ kind: "on" }, "missing", "~/s.sh")).toEqual({ kind: "broken", reason: "The script its entries run, ~/s.sh, is missing." });
		expect(withScript({ kind: "on" }, "unusable", "~/s.sh")).toEqual({ kind: "broken", reason: "The script its entries run, ~/s.sh, cannot be read or run." });
		expect(withScript({ kind: "changed", reason: "x" }, "different", "~/s.sh")).toEqual({ kind: "changed", reason: "The script its entries run, ~/s.sh, is not as the app writes it.", script: true });
	});

	test("the same script keeps the state", () => {
		const state = { kind: "changed", reason: "x" } as const;
		expect(withScript(state, "same", "~/s.sh")).toBe(state);
	});
});

describe("scriptRefusal", () => {
	test("a script as written or missing is no reason to refuse", () => {
		expect(scriptRefusal("same", "~/s.sh")).toBeNull();
		expect(scriptRefusal("missing", "~/s.sh")).toBeNull();
	});

	test("a different or unusable script is not replaced", () => {
		expect(scriptRefusal("different", "~/s.sh")).toBe("~/s.sh is there but not as the app writes it, so the app does not replace it. Nothing was written.");
		expect(scriptRefusal("unusable", "~/s.sh")).toBe("~/s.sh is there but cannot be read or run, so the app does not replace it. Nothing was written.");
	});
});

describe("removedMessage", () => {
	test("says what went", () => {
		expect(removedMessage("OpenCode", "~/p.js", true, true)).toBe("The OpenCode status hook is off: the app's plugin, ~/p.js, was deleted.");
		expect(removedMessage("Codex", "~/.codex/hooks.json", false, true)).toBe("The Codex status hook is off, and ~/.codex/hooks.json, left empty, was deleted.");
		expect(removedMessage("Codex", "~/.codex/hooks.json", false, false)).toBe("The Codex status hook is off. The app's entries were taken out of ~/.codex/hooks.json.");
	});
});
