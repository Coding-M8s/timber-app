import { describe, expect, test } from "bun:test";
import { MAX_RELOADS, MISSES_BEFORE_RELOAD, RELOAD_GRACE_MS, WINDOW_PING_MS, createWindowRecovery } from "../src/bun/window-recovery";

/** A clock the test moves by hand. */
function manualClock() {
	const timers: { at: number; run: () => void; cancelled: boolean }[] = [];
	let now = 0;
	return {
		now: () => now,
		schedule(run: () => void, milliseconds: number) {
			const timer = { at: now + milliseconds, run, cancelled: false };
			timers.push(timer);
			return () => {
				timer.cancelled = true;
			};
		},
		async advance(milliseconds: number) {
			now += milliseconds;
			const due = timers.filter(timer => !timer.cancelled && timer.at <= now);
			for (const timer of due) {
				timer.cancelled = true;
				timer.run();
			}
			await Promise.resolve();
			await Promise.resolve();
		},
	};
}

describe("bringing the window's page back", () => {
	test("loads the page again after it stops answering, and leaves it alone while it answers", async () => {
		const clock = manualClock();
		let answers = true;
		let reloads = 0;
		const recovery = createWindowRecovery({
			ping: async () => answers,
			reload: () => void reloads++,
			now: clock.now,
			schedule: clock.schedule,
			log: () => {},
		});
		recovery.start();
		await clock.advance(WINDOW_PING_MS);
		expect(reloads).toBe(0);
		answers = false;
		for (let miss = 0; miss < MISSES_BEFORE_RELOAD; miss++) await recovery.check();
		expect(reloads).toBe(1);
		answers = true;
		await recovery.check();
		expect(reloads).toBe(1);
		recovery.stop();
	});

	test("does not count a miss during the wait after a reload", async () => {
		const clock = manualClock();
		let reloads = 0;
		const recovery = createWindowRecovery({
			ping: async () => false,
			reload: () => void reloads++,
			now: clock.now,
			schedule: clock.schedule,
			log: () => {},
		});
		for (let miss = 0; miss < MISSES_BEFORE_RELOAD; miss++) await recovery.check();
		expect(reloads).toBe(1);
		await recovery.check();
		await recovery.check();
		expect(reloads).toBe(1);
		await clock.advance(RELOAD_GRACE_MS);
		await recovery.check();
		expect(reloads).toBe(1);
		await recovery.check();
		expect(reloads).toBe(2);
		recovery.stop();
	});

	test("stops loading the page again after several reloads, and a stopped watch does not reload", async () => {
		const clock = manualClock();
		let reloads = 0;
		const notes: string[] = [];
		const recovery = createWindowRecovery({
			ping: async () => false,
			reload: () => void reloads++,
			now: clock.now,
			schedule: clock.schedule,
			log: text => void notes.push(text),
		});
		for (let reload = 0; reload < MAX_RELOADS; reload++) {
			await recovery.check();
			await recovery.check();
			await clock.advance(RELOAD_GRACE_MS);
		}
		expect(reloads).toBe(MAX_RELOADS);
		await recovery.check();
		await recovery.check();
		expect(reloads).toBe(MAX_RELOADS);
		expect(notes.at(-1)).toContain("several times");
		recovery.stop();
		await recovery.check();
		expect(reloads).toBe(MAX_RELOADS);
	});

	test("treats a ping that throws as no answer", async () => {
		let reloads = 0;
		const recovery = createWindowRecovery({
			ping: async () => {
				throw new Error("the page is gone");
			},
			reload: () => void reloads++,
			log: () => {},
		});
		await recovery.check();
		await recovery.check();
		expect(reloads).toBe(1);
		recovery.stop();
	});
});
