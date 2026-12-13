import { type ReconnectWish, retryDelay } from "./app-parts";

/**
 * Connecting again by itself (issue 867): the page keeps one live connection, so a lost one is tried again after 1, 2,
 * 4, 8, then every 15 seconds, as `reconnectWish` allows. The decisions are in app-parts.ts; this holds the timer and
 * the count, over timers a test can fake. No React here.
 */

export interface Timers {
	set: (run: () => void, milliseconds: number) => unknown;
	clear: (handle: unknown) => void;
}

export interface ReconnectOptions {
	/** What the page wants of the connection now, asked fresh each time. */
	wish: () => ReconnectWish;
	/** Connect to the saved desktop. Answers when that try has ended, whatever came of it. */
	connect: () => Promise<void>;
	timers?: Timers;
}

export interface Reconnector {
	/** Something the wish depends on changed (the connection, the screen, the page in front or not): plan, or stop, the next try. */
	changed: () => void;
	/** The browser says the phone is online again: try at once, if a try is wanted. */
	online: () => void;
	stop: () => void;
}

const realTimers: Timers = { set: (run, milliseconds) => setTimeout(run, milliseconds), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };

export function createReconnector({ wish, connect, timers = realTimers }: ReconnectOptions): Reconnector {
	let failures = 0;
	let timer: unknown = null;
	/** A try is running: another is never started beside it. */
	let running = false;

	const cancel = () => {
		if (timer !== null) timers.clear(timer);
		timer = null;
	};

	const attempt = () => {
		if (running || wish() !== "wants") return;
		running = true;
		void connect().catch(() => undefined).finally(() => {
			running = false;
			changed();
		});
	};

	function changed() {
		const now = wish();
		if (now === "wants") {
			if (timer === null && !running) {
				timer = timers.set(() => {
					timer = null;
					failures += 1;
					attempt();
				}, retryDelay(failures));
			}
			return;
		}
		cancel();
		// A connection that worked, or a page that went to the back or away, starts the delays again; one being made keeps its count.
		if (now !== "waiting") failures = 0;
	}

	return {
		changed,
		online() {
			if (wish() !== "wants") return;
			cancel();
			attempt();
		},
		stop: cancel,
	};
}
