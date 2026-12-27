import { describe, expect, test } from "bun:test";
import { readOpenTerminalParams } from "../src/shared/phone/action-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import { readSleepingSessionsParams, readWakeSessionParams } from "../src/shared/phone/wake-params";

/* What a phone may send to list and wake sleeping sessions (issue 1164). */

const place = { repository: "/work/sample", worktree: "/work/sample-feat" };
const wake = { ...place, index: 2, key: "0a".repeat(32) };

describe("listing and waking sleeping sessions from a phone", () => {
	test("both are the desktop's own calls, need no permission, and the wake writes and asks that the phone is still paired before it starts", () => {
		expect(PHONE_METHODS.listSleepingSessions).toMatchObject({ kind: "engine", writes: false });
		expect(PHONE_METHODS.wakeSession).toMatchObject({ kind: "engine", writes: true, asksAgain: "paired" });
		expect(["permission" in PHONE_METHODS.listSleepingSessions, "permission" in PHONE_METHODS.wakeSession]).toEqual([false, false]);
	});

	test("each is read as exactly its own shape", () => {
		expect(readSleepingSessionsParams(place)).toEqual(place);
		expect(readWakeSessionParams(wake)).toEqual(wake);
		for (const bad of [null, "x", [], {}, { repository: "/r" }, { ...place, more: 1 }, { ...place, worktree: "" }, { ...place, worktree: 3 }, { ...place, repository: "/a\nb" }, { ...place, worktree: `/${"a".repeat(5000)}` }]) {
			expect(() => readSleepingSessionsParams(bad)).toThrow();
		}
	});

	test("a wake with a bad place, key, or anything that names what runs is refused", () => {
		const bad = [
			null, place, { ...wake, index: -1 }, { ...wake, index: 1.5 }, { ...wake, index: "0" }, { ...wake, index: 1e9 }, { ...wake, key: "" }, { ...wake, key: 7 },
			{ ...wake, key: "G".repeat(64) }, { ...wake, key: `${wake.key}\n` }, { ...wake, command: "rm" }, { ...wake, resume: "x" }, { ...wake, agent: "Claude Code" }, { ...wake, restore: { worktree: "w", index: 0 } },
		];
		for (const params of bad) expect(() => readWakeSessionParams(params)).toThrow();
	});

	test("opening a terminal still takes no conversation and no restore tag", () => {
		const open = { ...place, cols: 80, rows: 24 };
		expect(() => readOpenTerminalParams(open)).not.toThrow();
		for (const more of [{ resume: "11111111-1111-4111-8111-111111111111" }, { restore: { worktree: "w", index: 0 } }]) expect(() => readOpenTerminalParams({ ...open, agent: "Claude Code", ...more })).toThrow();
	});
});
