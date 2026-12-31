import { describe, expect, test } from "bun:test";
import { type CronTimes, nextRun } from "../src/shared/watch-schedule";

const range = (from: number, to: number, step = 1) => Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, index) => from + index * step);
const every: CronTimes = { minutes: range(0, 59), hours: range(0, 23), days: range(1, 31), months: range(1, 12), weekdays: range(0, 6) };
const times = (change: Partial<CronTimes>): CronTimes => ({ ...every, ...change });
const NEW_YORK = "America/New_York";

/** The first `count` runs after `after`, as ISO times. */
function runs(job: CronTimes, after: string, count: number, timezone = NEW_YORK): string[] {
	const found: string[] = [];
	let at = Date.parse(after);
	while (found.length < count) {
		const next = nextRun(job, timezone, at);
		if (next === null) break;
		at = next;
		found.push(new Date(next).toISOString().replace(":00.000Z", "Z"));
	}
	return found;
}

describe("nextRun", () => {
	test("steps and weekdays, in the bot's time zone", () => {
		// */15 8-19 * * 1-5. 2026-07-03 is a Friday, and New York is UTC-4 then.
		const job = times({ minutes: range(0, 45, 15), hours: range(8, 19), weekdays: range(1, 5) });
		expect(runs(job, "2026-07-03T23:30:00Z", 3)).toEqual(["2026-07-03T23:45Z", "2026-07-06T12:00Z", "2026-07-06T12:15Z"]);
	});

	test("is after the given time, not at it", () => {
		expect(runs(times({ minutes: [0] }), "2026-07-03T10:00:00Z", 1)).toEqual(["2026-07-03T11:00Z"]);
		expect(runs(times({ minutes: [0] }), "2026-07-03T10:59:59Z", 1)).toEqual(["2026-07-03T11:00Z"]);
	});

	test("a local time the spring clock change skips does not run that day", () => {
		// New York goes from 2:00 to 3:00 on 2027-03-14.
		const daily = times({ minutes: [30], hours: [2] });
		expect(runs(daily, "2027-03-13T00:00:00Z", 2)).toEqual(["2027-03-13T07:30Z", "2027-03-15T06:30Z"]);
		expect(runs(times({ minutes: [0] }), "2027-03-14T06:00:00Z", 2)).toEqual(["2027-03-14T07:00Z", "2027-03-14T08:00Z"]);
	});

	test("a local time the autumn clock change repeats matches both times", () => {
		// New York goes from 2:00 back to 1:00 on 2026-11-01.
		expect(runs(times({ minutes: [30], hours: [1] }), "2026-10-31T12:00:00Z", 3)).toEqual(["2026-11-01T05:30Z", "2026-11-01T06:30Z", "2026-11-02T06:30Z"]);
		expect(runs(times({ minutes: [0, 30] }), "2026-11-01T04:45:00Z", 5)).toEqual(["2026-11-01T05:00Z", "2026-11-01T05:30Z", "2026-11-01T06:00Z", "2026-11-01T06:30Z", "2026-11-01T07:00Z"]);
	});

	test("day of month and month, across years, and a job that never matches", () => {
		expect(runs(times({ minutes: [0], hours: [0], days: [29], months: [2] }), "2026-03-01T00:00:00Z", 1, "UTC")).toEqual(["2028-02-29T00:00Z"]);
		expect(nextRun(times({ days: [31], months: [2] }), "UTC", 0)).toBeNull();
	});

	test("a zone ahead of UTC by a part of an hour", () => {
		expect(runs(times({ minutes: [0], hours: [9] }), "2026-07-03T00:00:00Z", 2, "Asia/Kolkata")).toEqual(["2026-07-03T03:30Z", "2026-07-04T03:30Z"]);
	});

	test("an unknown time zone throws", () => {
		expect(() => nextRun(every, "Mars/Olympus", 0)).toThrow();
	});
});
