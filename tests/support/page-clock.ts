import { RUN_GUARD_MS } from "../../src/phone/run-guard";

/*
 * A page's time, moved on by a test instead of slept through (issue 1479). `passClock` moves `performance.now()` alone,
 * for what reads the clock when it is asked. `passTime` also runs the timeouts that come due, in a page that had
 * `PAGE_TIMERS` before its own script. Neither moves `Date.now()` or an interval. ./clock.ts and ./manual-clock.ts
 * are clocks a test hands to code in its own process, which a built page cannot take.
 */

interface ClockedPage {
	evaluate<Value>(expression: string): Promise<Value>;
}

/** One offset over `performance.now`, put in once a page, however often the clock is moved. */
const CLOCK = `window.timberTestClock ??= (() => {
	const now = performance.now.bind(performance);
	let offset = 0;
	performance.now = () => now() + offset;
	return { pass: milliseconds => { offset += milliseconds; } };
})();`;

/** Move the page's `performance.now()` on by `milliseconds`. No timer fires for it. */
export async function passClock(page: ClockedPage, milliseconds: number): Promise<void> {
	await page.evaluate(`(() => { ${CLOCK} window.timberTestClock.pass(${milliseconds}); })()`);
}

/**
 * Move the page's clock on past the run guard (src/phone/run-guard.ts), so the next press on `button` is taken. It
 * first waits until `button` is there and on: what drew after the clock moved would still ignore the press.
 */
export async function passRunGuard(page: ClockedPage & { until(expression: string, what: string): Promise<void> }, button: string): Promise<void> {
	await page.until(`document.querySelector(${JSON.stringify(`:is(${button}):not(:disabled)`)})`, `${button} could be pressed`);
	await passClock(page, RUN_GUARD_MS);
}

/** Run before the page's own script, so `passTime` knows every timeout that waits. A page that never calls it behaves as without this. */
export const PAGE_TIMERS = `(() => {
	${CLOCK}
	const set = window.setTimeout.bind(window);
	const clear = window.clearTimeout.bind(window);
	const waiting = new Map();
	let order = 0;
	window.setTimeout = (run, delay, ...rest) => {
		if (typeof run !== "function") return set(run, delay, ...rest);
		const id = set(() => { waiting.delete(id); run(...rest); }, delay);
		// A floor, so a timeout that sets itself again with no delay cannot keep passTime going for ever.
		waiting.set(id, { at: performance.now() + Math.max(delay || 0, 1), order: order += 1, run: () => run(...rest) });
		return id;
	};
	window.clearTimeout = id => { waiting.delete(id); clear(id); };

	/** A turn of the event loop, in which React draws and runs its effects. */
	const turn = () => new Promise(done => { const channel = new MessageChannel(); channel.port1.onmessage = () => done(); channel.port2.postMessage(null); });
	const frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
	window.timberTestPassTime = async milliseconds => {
		const end = performance.now() + milliseconds;
		const due = () => [...waiting].filter(([, timer]) => timer.at <= end).sort(([, a], [, b]) => a.at - b.at || a.order - b.order)[0];
		for (;;) {
			await turn();
			let next = due();
			if (next === undefined) {
				await frames();
				next = due();
				if (next === undefined) break;
			}
			const [id, timer] = next;
			waiting.delete(id);
			clear(id);
			window.timberTestClock.pass(Math.max(0, timer.at - performance.now()));
			timer.run();
		}
		window.timberTestClock.pass(Math.max(0, end - performance.now()));
	};
})();`;

/**
 * Move the page's clock on by `milliseconds`, and run each timeout that comes due on the way, in the order they are
 * due, those they set themselves included. What a test passes in all must stay under the 15 seconds a request to the
 * desktop may take, or a request still waiting is given up.
 */
export async function passTime(page: ClockedPage, milliseconds: number): Promise<void> {
	await page.evaluate(`window.timberTestPassTime(${milliseconds})`);
}
