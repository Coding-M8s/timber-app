import { describe, expect, test } from "bun:test";
import { copiedWords, targetWords } from "../src/mainview/run-chop-format";

describe("copiedWords", () => {
	test("says why a prompt is copied rather than sent", () => {
		expect(copiedWords(null)).toBe("copied: no agent is saved");
		expect(copiedWords("none-found")).toBe("copied: no agent was found");
		expect(copiedWords({ name: "Codex", state: "unusable" })).toBe("copied: Codex cannot start");
		expect(copiedWords({ name: "Codex", state: "not-saved" })).toBe("copied: Codex is not saved");
		expect(copiedWords({ name: "Codex", state: "not-found" })).toBe("copied: Codex was not found");
	});
});

describe("targetWords", () => {
	const terminals = [{ id: "s1", name: "Codex 2" }];

	test("a prompt for the one agent running goes to it by its session's name", () => {
		expect(targetWords(terminals, { kind: "session", session: "s1" }, "Codex")).toBe("to Codex 2");
		expect(targetWords(terminals, { kind: "session", session: "gone" }, "Codex")).toBe("to Codex");
		expect(targetWords(terminals, { kind: "session", session: "gone" }, null)).toBe("to the agent running");
	});

	test("with none running it starts one, and with several the person picks", () => {
		expect(targetWords(terminals, { kind: "new" }, "Codex")).toBe("to a new Codex");
		expect(targetWords(terminals, { kind: "new" }, null)).toBe("to a new session of the first agent found");
		expect(targetWords(terminals, { kind: "ask", sessions: [] }, null)).toBe("to the agent you pick");
	});
});
