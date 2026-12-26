import type { BrowserPage } from "./browser";

/**
 * A change of an issue that takes a while, for the browser tests of the
 * chips that make one. The mock engine answers at once, while a real
 * `timber` update runs far longer than a frame, which is when a browser
 * takes the keyboard off a disabled button (issue 1013).
 */

const ENGINE = "window.timberTestEngine";
const HELD = "window.heldUpdate";

/**
 * Run `steps` with the mock's `updateIssue` held until they call `release`.
 * `asked` counts the calls made meanwhile. The update is let go of and the
 * mock put back however the steps end, since a file's tests share the page.
 */
export async function withHeldUpdate(page: BrowserPage, steps: (held: { asked: () => Promise<number>; release: () => Promise<void> }) => Promise<void>): Promise<void> {
	await page.evaluate(`(() => {
		const engine = ${ENGINE};
		const update = engine.updateIssue;
		const held = ${HELD} = { asked: 0 };
		const gate = new Promise(resolve => { held.release = () => { engine.updateIssue = update; resolve(); }; });
		engine.updateIssue = (...given) => { held.asked += 1; return gate.then(() => update.apply(engine, given)); };
	})()`);
	const release = () => page.evaluate<void>(`${HELD}.release()`);
	try {
		await steps({ asked: () => page.evaluate<number>(`${HELD}.asked`), release });
	} finally {
		await release();
	}
}

/** Whether `element`, an expression in the page, has the keyboard two frames on: some browsers take it away only with a frame. */
export const hasKeyboardAfterFrames = (page: BrowserPage, element: string): Promise<boolean> =>
	page.evaluate<boolean>(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(document.activeElement === ${element}))))`);
