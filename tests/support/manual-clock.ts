import type { Clock } from "../../src/shared/clock";

/*
 * A clock that moves only when a test calls `advance`, so no real time limit can pass while a test waits on real
 * sockets and crypto. It is the `Clock` of the page's Engine (src/phone/socket-engine.ts).
 */

interface Entry {
	seq: number;
	due: number;
	run: () => void;
	/** The repeat period of an interval; null for a one-shot timer. */
	every: number | null;
}

export class ManualClock implements Clock {
	private time = 0;
	private seq = 0;
	private entries = new Map<number, Entry>();

	/** How many times the time was read: a test can wait for the code under test to read it again. */
	reads = 0;

	now = (): number => {
		this.reads += 1;
		return this.time;
	};

	set = (run: () => void, milliseconds: number): unknown => this.add(run, milliseconds, null);

	clear = (handle: unknown): void => void this.entries.delete(handle as number);

	every = (run: () => void, milliseconds: number): unknown => this.add(run, milliseconds, milliseconds);

	stop = (handle: unknown): void => void this.entries.delete(handle as number);

	/** The time left of each one-shot timer that is set, soonest first: what each waiting call was given. */
	waits(): number[] {
		return [...this.entries.values()].filter(entry => entry.every === null).map(entry => entry.due - this.time).sort((a, b) => a - b);
	}

	/** The period of each repeating timer that is set. */
	intervals(): number[] {
		return [...this.entries.values()].flatMap(entry => (entry.every === null ? [] : [entry.every]));
	}

	/** Move the time on, running each timer that falls due on the way, in order of time and then of being set. */
	advance(milliseconds: number): void {
		const target = this.time + milliseconds;
		for (;;) {
			let next: Entry | null = null;
			for (const entry of this.entries.values()) if (entry.due <= target && (next === null || entry.due < next.due || (entry.due === next.due && entry.seq < next.seq))) next = entry;
			if (next === null) break;
			this.time = next.due;
			if (next.every === null) this.entries.delete(next.seq);
			else next.due += next.every;
			next.run();
		}
		this.time = target;
	}

	private add(run: () => void, milliseconds: number, every: number | null): number {
		this.seq += 1;
		this.entries.set(this.seq, { seq: this.seq, due: this.time + milliseconds, run, every });
		return this.seq;
	}
}
