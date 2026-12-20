import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * A terminal in a pane that is not focused draws less often (issue 842), in a real browser over the mock engine. What
 * a terminal drew is read from what it told the engine it drew (`drawnUpTo`): the window says a part is drawn only
 * once xterm has it. While a session prints every 40 ms, a pane that is not focused falls behind between its draws,
 * every 250 ms; the focused pane, or a pane that the keyboard goes into, keeps up with every part.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";

describe.skipIf(browserPath === null || process.platform === "win32")("terminals in panes that are not focused", () => {
	let page: BrowserPage;
	let first: string;
	let second: string;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		first = await page.evaluate<string>(`(async () => {
			const store = ${STORE};
			const { repository, worktree } = store.getState().selection;
			const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
			const session = await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
			return session?.id ?? store.getState().terminals.at(-1).id;
		})()`);
		await page.until(`document.querySelector(".terminal-screen .xterm-helper-textarea") === document.activeElement`, "the first terminal has the keyboard");
		await page.press("D", "ctrlShift");
		await page.until(`document.querySelectorAll(".terminal-screen .xterm-screen").length === 2`, "a second pane showed");
		second = await page.evaluate<string>(`${STORE}.getState().terminals.at(-1).id`);
		await page.until(`${STORE}.getState().shownSessions[${STORE}.getState().selection.worktree] === ${JSON.stringify(second)}`, "the second pane is focused");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Prints into a session every 40 ms for two seconds, and samples how many parts its terminal is behind after each. */
	const lagWhilePrinting = (id: string) => page.evaluate<number[]>(`(async () => {
		const engine = ${ENGINE};
		const id = ${JSON.stringify(id)};
		let latest = 0;
		const stop = engine.onTerminalOutput(part => { if (part.id === id) latest = Math.max(latest, part.seq); });
		const lags = [];
		for (let tick = 0; tick < 50; tick++) {
			engine.printInto(id, "line " + tick + "\\r\\n");
			await new Promise(resolve => setTimeout(resolve, 40));
			lags.push(latest - engine.drawnUpTo(id));
		}
		stop?.();
		return lags;
	})()`);

	test("the focused pane keeps up with every part; the other falls behind between its draws, and draws them all", async () => {
		const focused = await lagWhilePrinting(second);
		expect(Math.max(...focused)).toBeLessThanOrEqual(1);
		const unfocused = await lagWhilePrinting(first);
		expect(Math.max(...unfocused)).toBeGreaterThanOrEqual(3);
		// Nothing is lost: once it stops printing, the held parts are drawn at the end of the rest.
		await Bun.sleep(400);
		const behind = await page.evaluate<number>(`(async () => (await ${ENGINE}.readTerminal(${JSON.stringify(first)})).seq - ${ENGINE}.drawnUpTo(${JSON.stringify(first)}))()`);
		expect(behind).toBe(0);
	}, 30_000);

	test("with the keyboard in its terminal, a pane that is not focused keeps up too", async () => {
		await page.evaluate(`document.querySelectorAll(".terminal-screen .xterm-helper-textarea")[0].focus()`);
		// The keyboard moved, but the layout's focused pane did not.
		expect(await page.evaluate<string>(`${STORE}.getState().shownSessions[${STORE}.getState().selection.worktree]`)).toBe(second);
		expect(Math.max(...await lagWhilePrinting(first))).toBeLessThanOrEqual(1);
		// The keyboard leaving it paces it again.
		await page.evaluate(`document.querySelectorAll(".terminal-screen .xterm-helper-textarea")[1].focus()`);
		expect(Math.max(...await lagWhilePrinting(first))).toBeGreaterThanOrEqual(3);
	}, 30_000);

	test("focusing its pane draws at full rate from then on", async () => {
		await page.click(`[data-pane] .terminal-screen`);
		await page.until(`${STORE}.getState().shownSessions[${STORE}.getState().selection.worktree] === ${JSON.stringify(first)}`, "the first pane is focused");
		expect(Math.max(...await lagWhilePrinting(first))).toBeLessThanOrEqual(1);
		// And the pane that lost the focus is paced.
		expect(Math.max(...await lagWhilePrinting(second))).toBeGreaterThanOrEqual(3);
	}, 30_000);
});
