import { describe, expect, test } from "bun:test";
import { CHOP_TEXT_LIMIT } from "../src/shared/chops";
import { MAX_NAME_LENGTH, MAX_PATH_LENGTH } from "../src/shared/phone/action-params";
import { readChopsParams, readRunChopParams } from "../src/shared/phone/chop-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { MAX_MESSAGE_BYTES } from "../src/shared/phone/protocol";

const reason = (read: (params: unknown) => unknown, params: unknown): string => {
	try {
		read(params);
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error("It was taken.");
};

describe("what a phone sends for chops (issue 916)", () => {
	const run = { repository: "/r", worktree: "/w", chop: "Test", cols: 80, rows: 24, shown: { kind: "command", text: "bun test", agent: null } };

	test("a list takes a repository and nothing else", () => {
		expect(readChopsParams({ repository: "/r" })).toEqual({ repository: "/r" });
		for (const bad of [null, "/r", [], {}, { repository: "" }, { repository: 4 }, { repository: "/".repeat(MAX_PATH_LENGTH + 1) }]) expect(reason(readChopsParams, bad)).not.toBe("");
		expect(reason(readChopsParams, { repository: "/r", worktree: "/w" })).toContain("worktree");
	});

	test("a run carries the chop as shown, at a phone's size, and perhaps a session", () => {
		expect(readRunChopParams(run)).toEqual(run as never);
		expect(readRunChopParams({ ...run, session: "s1", shown: { kind: "prompt", text: "Review", agent: "Codex" } })).toMatchObject({ session: "s1", shown: { kind: "prompt", agent: "Codex" } });
		const told = { ...run, shown: { kind: "prompt", text: "Review", agent: null, newAgent: "Codex" } };
		expect(readRunChopParams(told)).toEqual(told as never);
	});

	test("a run is refused without what was shown, with an edited text or a bare approval, at another size, or with any other key", () => {
		const { shown: _shown, ...unshown } = run;
		expect(reason(readRunChopParams, unshown)).toContain("shown");
		for (const extra of ["text", "approve", "agent", "name"]) expect(reason(readRunChopParams, { ...run, [extra]: "x" })).toContain(extra);
		expect(reason(readRunChopParams, { ...run, cols: 200 })).toContain("80 by 24");
		expect(reason(readRunChopParams, { ...run, chop: " " })).toContain("chop");
		expect(reason(readRunChopParams, { ...run, chop: "x".repeat(MAX_NAME_LENGTH + 1) })).toContain("chop");
		expect(reason(readRunChopParams, { ...run, worktree: "" })).toContain("worktree");
		for (const session of ["", 4, null]) expect(reason(readRunChopParams, { ...run, session })).toContain("session");
		const shown = (change: object) => reason(readRunChopParams, { ...run, shown: { ...run.shown, ...change } });
		expect(shown({ kind: "script" })).toContain("kind");
		expect(shown({ text: "" })).toContain("text");
		expect(shown({ text: "x".repeat(CHOP_TEXT_LIMIT + 1) })).toContain("text");
		expect(shown({ agent: 4 })).toContain("agent");
		expect(shown({ agent: undefined })).toContain("agent");
		for (const newAgent of ["", 4, null, "x".repeat(MAX_NAME_LENGTH + 1)]) expect(shown({ newAgent })).toContain("newAgent");
		expect(shown({ sound: "x" })).toContain("sound");
	});

	test("the longest chop, in three-byte characters, fits one sealed message", () => {
		const text = JSON.stringify(readRunChopParams({ ...run, shown: { ...run.shown, text: "€".repeat(CHOP_TEXT_LIMIT) } }));
		// Sealed as base64, a third longer, with room for the request around it.
		expect(Buffer.byteLength(text) * 4 / 3 + 1024).toBeLessThan(MAX_MESSAGE_BYTES);
	});

	test("the allowlist has two reads and a write, and keeps the reasons", () => {
		expect(PHONE_METHODS.listChops).toMatchObject({ kind: "engine", writes: false });
		expect(PHONE_METHODS.readChopOptions).toMatchObject({ kind: "engine", writes: false });
		expect(PHONE_METHODS.runChop).toMatchObject({ kind: "engine", writes: true });
		expect(PHONE_METHODS.readChopOptions.params("/r")).toEqual({ ok: true, value: "/r" });
		for (const bad of ["", null, { repository: "/r" }, "/".repeat(MAX_PATH_LENGTH + 1)]) expect(PHONE_METHODS.readChopOptions.params(bad)).toMatchObject({ ok: false });
		expect(PHONE_METHODS.listChops.params({})).toMatchObject({ ok: false, reason: expect.stringContaining("repository") });
		expect(PHONE_METHODS.runChop.params({ ...run, text: "rm" })).toMatchObject({ ok: false, reason: expect.stringContaining("text") });
	});
});
