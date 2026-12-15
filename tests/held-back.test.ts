import { describe, expect, test } from "bun:test";
import { createHeldBack, type Timers } from "../src/bun/held-back";

/** Timers that run only when the test moves the clock. */
function fakeClock() {
	let time = 0;
	let next = 1;
	const waiting = new Map<number, { at: number; run: () => void }>();
	const timers: Timers = {
		set(run, milliseconds) {
			const handle = next++;
			waiting.set(handle, { at: time + milliseconds, run });
			return handle;
		},
		clear: handle => void waiting.delete(handle as number),
	};
	function advance(milliseconds: number): void {
		const until = time + milliseconds;
		for (;;) {
			const due = [...waiting].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
			if (due === undefined) break;
			waiting.delete(due[0]);
			time = due[1].at;
			due[1].run();
		}
		time = until;
	}
	return { timers, now: () => time, advance, waiting: () => waiting.size };
}

describe("a write held back while things change", () => {
	test("a burst of changes is one write, after the settle time", () => {
		const clock = fakeClock();
		const writes: number[] = [];
		const held = createHeldBack({ write: () => writes.push(clock.now()), interval: 5000, settle: 1000, now: clock.now, timers: clock.timers });
		for (let change = 0; change < 500; change += 1) held.changed();
		expect(clock.waiting()).toBe(1);
		clock.advance(999);
		expect(writes).toEqual([]);
		clock.advance(1);
		expect(writes).toEqual([1000]);
	});

	test("two writes are never closer than the interval", () => {
		const clock = fakeClock();
		const writes: number[] = [];
		const held = createHeldBack({ write: () => writes.push(clock.now()), interval: 5000, settle: 1000, now: clock.now, timers: clock.timers });
		// A change every 100 milliseconds for 20 seconds, as a busy terminal's status could.
		for (let at = 0; at < 20_000; at += 100) {
			held.changed();
			clock.advance(100);
		}
		clock.advance(10_000);
		expect(writes).toEqual([1000, 6000, 11000, 16000, 21000]);
	});

	test("a change after a quiet spell waits only the settle time", () => {
		const clock = fakeClock();
		const writes: number[] = [];
		const held = createHeldBack({ write: () => writes.push(clock.now()), interval: 5000, settle: 1000, now: clock.now, timers: clock.timers });
		held.changed();
		clock.advance(60_000);
		held.changed();
		clock.advance(60_000);
		expect(writes).toEqual([1000, 61000]);
	});

	test("nothing is written without a change, and a cancelled write does not happen", () => {
		const clock = fakeClock();
		const writes: number[] = [];
		const held = createHeldBack({ write: () => writes.push(clock.now()), now: clock.now, timers: clock.timers });
		clock.advance(60_000);
		held.changed();
		expect(held.waiting()).toBe(true);
		held.cancel();
		expect(held.waiting()).toBe(false);
		clock.advance(60_000);
		expect(writes).toEqual([]);
	});
});
