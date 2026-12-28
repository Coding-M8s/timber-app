import { describe, expect, test } from "bun:test";
import { targetWords, whyCopied } from "../src/mainview/chop-target";

describe("whyCopied", () => {
	test("says why a prompt is copied rather than sent", () => {
		expect(whyCopied(null)).toBe("no agent is saved");
		expect(whyCopied("none-found")).toBe("no agent was found");
		expect(whyCopied({ name: "Codex", state: "unusable" })).toBe("Codex cannot start");
		expect(whyCopied({ name: "Codex", state: "not-saved" })).toBe("Codex is not saved");
		expect(whyCopied({ name: "Codex", state: "not-found" })).toBe("Codex was not found");
	});
});

describe("targetWords", () => {
	const terminals = [{ id: "s1", name: "Codex 2" }];

	test("a prompt for the one agent running goes to it by its session's name", () => {
		expect(targetWords(terminals, { kind: "session", session: "s1" }, "Codex")).toBe("Codex 2");
		expect(targetWords(terminals, { kind: "session", session: "gone" }, "Codex")).toBe("Codex");
		expect(targetWords(terminals, { kind: "session", session: "gone" }, null)).toBe("the agent running");
	});

	test("with none running it starts one, and with several the person picks", () => {
		expect(targetWords(terminals, { kind: "new" }, "Codex")).toBe("a new Codex");
		expect(targetWords(terminals, { kind: "new" }, null)).toBe("a new session of the first agent found");
		expect(targetWords(terminals, { kind: "ask", sessions: [] }, null)).toBe("the agent you pick");
	});
});
