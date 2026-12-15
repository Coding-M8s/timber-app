/**
 * A write held back while things change (issue 903): the first change after a
 * quiet spell writes `settle` milliseconds later, so a burst of changes is one
 * write, and no two writes are closer than `interval`. At most one write waits
 * at a time. The saved sessions write this way while the app runs (see
 * ./session-layout.ts); the pane layout of issue 840 can too.
 */

export interface Timers {
	set: (run: () => void, milliseconds: number) => unknown;
	clear: (handle: unknown) => void;
}

export interface HeldBackOptions {
	/** Writes. Called on the timer, never from `changed`. */
	write: () => void;
	/** The least time between two writes, in milliseconds. */
	interval?: number;
	/** How long the first change after a quiet spell waits, in milliseconds, so the changes that come with it are in the same write. */
	settle?: number;
	now?: () => number;
	timers?: Timers;
}

export interface HeldBack {
	/** Something changed: write within `interval`, unless a write already waits. */
	changed(): void;
	/** Whether a write waits. */
	waiting(): boolean;
	/** Forget the write that waits, if any. A later change schedules another. */
	cancel(): void;
}

export const HELD_BACK_INTERVAL = 5000;
export const HELD_BACK_SETTLE = 1000;

const SYSTEM_TIMERS: Timers = {
	set: (run, milliseconds) => setTimeout(run, milliseconds),
	clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export function createHeldBack(options: HeldBackOptions): HeldBack {
	const { write, interval = HELD_BACK_INTERVAL, settle = HELD_BACK_SETTLE, now = Date.now, timers = SYSTEM_TIMERS } = options;
	let handle: unknown = null;
	let last = Number.NEGATIVE_INFINITY;

	function run(): void {
		handle = null;
		last = now();
		write();
	}

	return {
		changed() {
			if (handle !== null) return;
			handle = timers.set(run, Math.max(settle, last + interval - now()));
		},
		waiting: () => handle !== null,
		cancel() {
			if (handle === null) return;
			timers.clear(handle);
			handle = null;
		},
	};
}
