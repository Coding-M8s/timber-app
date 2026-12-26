import type { Clock } from "../shared/clock";
import { messageOf } from "../shared/error-message";
import { PAGE_READS_AT_ONCE, READS_BUSY } from "../shared/phone/protocol";

/** How often a read the bridge was too busy for is sent in all, and how much longer each wait before the next one is. */
const TRIES = 6;
const WAIT_MS = 400;

/**
 * The page's turns for its reads (issue 1287), so no screen paces itself or asks again: at most
 * `PAGE_READS_AT_ONCE` run and the rest wait in order. One the bridge is still too busy for, since it counts every
 * phone's reads, is sent again a little later and keeps its turn. `send` is called only when the turn has come, so a
 * time limit it sets starts then.
 */
export function createReadTurns(clock: Clock) {
	let running = 0;
	/** The reads that wait for a turn, in order. */
	const queued: { start: () => void; fail: (error: Error) => void }[] = [];
	/** The reads that wait to be sent again, by their timer. */
	const pausing = new Map<unknown, (error: Error) => void>();

	/** A turn ended: the next read takes it at once, so one asked for now cannot get ahead. */
	function leave(): void {
		const next = queued.shift();
		if (next === undefined) running -= 1;
		else next.start();
	}

	function read<T>(send: () => Promise<T>): Promise<T> {
		return new Promise((done, failed) => {
			const end = (error: unknown) => {
				leave();
				failed(error);
			};
			const ask = (attempt: number) => void send().then(
				answer => {
					leave();
					done(answer);
				},
				(error: unknown) => {
					if (messageOf(error) !== READS_BUSY || attempt === TRIES) return end(error);
					const timer = clock.set(() => {
						pausing.delete(timer);
						ask(attempt + 1);
					}, WAIT_MS * attempt);
					pausing.set(timer, end);
				},
			);
			if (running >= PAGE_READS_AT_ONCE) return void queued.push({ start: () => ask(1), fail: failed });
			running += 1;
			ask(1);
		});
	}

	/** Fail at once every read that waits for a turn or to be sent again. One that was sent is its sender's to fail. */
	function fail(message: string): void {
		for (const waiting of queued.splice(0)) waiting.fail(new Error(message));
		for (const [timer, end] of pausing) {
			clock.clear(timer);
			end(new Error(message));
		}
		pausing.clear();
	}

	return { read, fail };
}
