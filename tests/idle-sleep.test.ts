import { describe, expect, test } from "bun:test";
import { IDLE_SLEEP_CHOICES, type IdleCandidate, canSleepIdle, idleSleepLabel, readIdleSleep } from "../src/shared/idle-sleep";
import type { ProgramStatus } from "../src/shared/program-status";
import { defaultPreferences, readPreferences } from "../src/shared/preferences";

/** Putting idle agents to sleep (issue 533): the setting and the rule the timer follows. */

const status = (state: ProgramStatus["state"]): ProgramStatus => ({ state, kind: state === "blocked" ? "question" : null, progress: null, app: "claude", title: null, message: null });
const MINUTE = 60_000;
const resting: IdleCandidate = { id: "a", running: true, status: status("done"), children: [], lastActive: 0, onScreen: false };

describe("the idle sleep setting", () => {
	test("is Never by default, and reads only its choices", () => {
		expect(defaultPreferences().idleSleep).toBe(0);
		expect(readPreferences({ idleSleep: 30 }).idleSleep).toBe(30);
		for (const value of [5, -1, "30", null, 30.5]) expect(readIdleSleep(value)).toBeUndefined();
		expect(readPreferences({ idleSleep: 45 }).idleSleep).toBe(0);
	});

	test("reads as Settings shows it", () => {
		expect(IDLE_SLEEP_CHOICES.map(idleSleepLabel)).toEqual(["Never", "After 15 minutes idle", "After 30 minutes idle", "After 1 hour idle", "After 2 hours idle"]);
	});
});

describe("which sessions the timer puts to sleep", () => {
	test("one that finished its turn or waits for nothing, after the time without output or typing", () => {
		expect(canSleepIdle(resting, 15, 15 * MINUTE)).toBe(true);
		expect(canSleepIdle({ ...resting, status: status("idle") }, 15, 15 * MINUTE)).toBe(true);
		expect(canSleepIdle(resting, 15, 15 * MINUTE - 1)).toBe(false);
	});

	test("never one that is busy, waits for the person, reported an error, or whose status is not known", () => {
		for (const state of ["working", "blocked", "error"] as const) expect(canSleepIdle({ ...resting, status: status(state) }, 15, 99 * MINUTE)).toBe(false);
		expect(canSleepIdle({ ...resting, status: null }, 15, 99 * MINUTE)).toBe(false);
	});

	test("never one whose subagent or background task is busy or waiting", () => {
		for (const state of ["working", "blocked", "error"] as const) {
			expect(canSleepIdle({ ...resting, children: [{ id: "sub/1", ...status(state) }] }, 15, 99 * MINUTE)).toBe(false);
		}
		expect(canSleepIdle({ ...resting, children: [{ id: "sub/1", ...status("done") }] }, 15, 99 * MINUTE)).toBe(true);
	});

	test("never with the setting at Never, on screen, or once it ended", () => {
		expect(canSleepIdle(resting, 0, 99 * MINUTE)).toBe(false);
		expect(canSleepIdle({ ...resting, onScreen: true }, 15, 99 * MINUTE)).toBe(false);
		expect(canSleepIdle({ ...resting, running: false }, 15, 99 * MINUTE)).toBe(false);
	});
});
