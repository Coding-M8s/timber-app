/**
 * Every use of time in a part that has timers, so a test can move it by hand (tests/support/manual-clock.ts).
 * `set` and `clear` are a one-shot timer, `every` and `stop` a repeating one; `now` is the time in milliseconds.
 * The real clock is the default.
 */
export interface Clock {
	now: () => number;
	set: (run: () => void, milliseconds: number) => unknown;
	clear: (handle: unknown) => void;
	every: (run: () => void, milliseconds: number) => unknown;
	stop: (handle: unknown) => void;
}

export const realClock: Clock = {
	now: () => Date.now(),
	set: (run, milliseconds) => setTimeout(run, milliseconds),
	clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
	every: (run, milliseconds) => setInterval(run, milliseconds),
	stop: handle => clearInterval(handle as ReturnType<typeof setInterval>),
};
