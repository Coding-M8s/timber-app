import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * A terminal a phone turned sideways lends columns (issue 862), in a real browser over the mock engine: the window
 * draws the session as wide as the phone asks, the pane scrolls sideways inside itself, the page stays the window's
 * size (docs/decision-window-never-scrolls.md), no row is added, and the size the window sends the session is still
 * the pane's own, never the lent width.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";

interface Measure {
	/** How many rows xterm draws, and the pane's own size as the session was last given it. */
	rows: number;
	asked: { cols: number; rows: number };
	lent: boolean;
	xtermWidth: number;
	screenWidth: number;
	screenScrollWidth: number;
	screenScrollLeft: number;
	hostWidth: number;
	pageScrollsX: boolean;
	pageScrollsY: boolean;
}

describe.skipIf(browserPath === null || process.platform === "win32")("a terminal lent columns by a phone", () => {
	let page: BrowserPage;
	let session: string;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		session = await page.evaluate<string>(`(async () => {
			const store = ${STORE};
			const { repository, worktree } = store.getState().selection;
			const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
			const session = await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
			return session?.id ?? store.getState().terminals.at(-1).id;
		})()`);
		await page.until(`document.querySelector(".terminal-screen .xterm-screen") !== null`, "the session's terminal showed");
		await page.until(`${ENGINE}.windowSize(${JSON.stringify(session)}) !== null && document.querySelector(".terminal-host").clientWidth > 0`, "the terminal was fitted");
		// It is fitted twice as it shows: at once, and again after its pane's size rested, by the narrower cells WebGL draws
		// (issue 1129). Until then many columns of the pane are empty; after it, less than the scroll bar's room and one cell.
		await page.until(`(() => {
			const width = document.querySelector(".terminal-screen .xterm-screen").getBoundingClientRect().width;
			const { cols } = ${ENGINE}.windowSize(${JSON.stringify(session)});
			return document.querySelector(".terminal-screen .xterm").getBoundingClientRect().width - width < 14 + width / cols;
		})()`, "the terminal filled its pane");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	const measure = () => page.evaluate<Measure>(`(() => {
		const screen = document.querySelector(".terminal-screen");
		const host = document.querySelector(".terminal-host");
		const root = document.scrollingElement;
		const xterm = host.querySelector(".xterm");
		return {
			rows: host.querySelectorAll(".xterm-rows > div").length,
			asked: ${ENGINE}.windowSize(${JSON.stringify(session)}),
			lent: host.classList.contains("lent"),
			xtermWidth: xterm.getBoundingClientRect().width,
			screenWidth: screen.clientWidth,
			screenScrollWidth: screen.scrollWidth,
			screenScrollLeft: screen.scrollLeft,
			hostWidth: host.getBoundingClientRect().width,
			pageScrollsX: root.scrollWidth > root.clientWidth,
			pageScrollsY: root.scrollHeight > root.clientHeight,
		};
	})()`);

	const lend = (cols: number | null) => page.evaluate(`${ENGINE}.widenTerminal(${JSON.stringify(session)}, ${cols})`);

	test("lent columns draw wide, the pane scrolls sideways inside itself, and the page stays the window's size", async () => {
		const before = await measure();
		expect(before.lent).toBe(false);
		expect(before.xtermWidth).toBeLessThanOrEqual(before.screenWidth);
		await lend(300);
		await page.until(`document.querySelector(".terminal-host").classList.contains("lent")`, "the terminal drew the lent columns");
		const wide = await measure();
		// Nothing is added below or beside: rows are the pane's, the host is still the pane's width, and only the pane scrolls.
		expect(wide.rows).toBe(before.rows);
		expect(wide.hostWidth).toBe(before.hostWidth);
		expect(wide.xtermWidth).toBeGreaterThan(wide.screenWidth * 1.5);
		expect(wide.screenScrollWidth).toBeGreaterThan(wide.screenWidth);
		expect(wide.pageScrollsX).toBe(false);
		expect(wide.pageScrollsY).toBe(false);
		// The session was given the pane's own size, and the pseudo terminal is as wide as was lent.
		expect(wide.asked).toEqual(before.asked);
		expect(await page.evaluate(`${ENGINE}.terminalSize(${JSON.stringify(session)})`)).toEqual({ cols: 300, rows: before.asked.rows });
		// It scrolls sideways within the pane, with no window scroll.
		await page.evaluate(`document.querySelector(".terminal-screen").scrollLeft = 200`);
		const scrolled = await measure();
		expect(scrolled.screenScrollLeft).toBeGreaterThan(0);
		expect(scrolled.pageScrollsX).toBe(false);
	});

	test("resizing the window while lent changes the pane's own size, not the lent width, and the lent columns hold", async () => {
		const own = (await measure()).asked;
		await page.resize(1100, 700);
		await page.until(`${ENGINE}.windowSize(${JSON.stringify(session)}).cols !== ${own.cols}`, "the session was given the pane's new size");
		const resized = await measure();
		expect(resized.asked.cols).toBeLessThan(300);
		expect(resized.asked.cols).not.toBe(own.cols);
		expect(resized.lent).toBe(true);
		expect(await page.evaluate(`${ENGINE}.terminalSize(${JSON.stringify(session)})`)).toEqual({ cols: 300, rows: resized.asked.rows });
		expect(resized.pageScrollsX).toBe(false);
		expect(resized.pageScrollsY).toBe(false);
	});

	test("at a phone's own width it draws narrow in its pane and says why, and a click gives the pane's width back (issue 1161)", async () => {
		const own = (await measure()).asked;
		await page.evaluate(`${ENGINE}.widenTerminal(${JSON.stringify(session)}, 40, true)`);
		await page.until(`document.querySelector(".terminal-host").classList.contains("phone-fits")`, "the terminal drew the phone's width");
		const narrow = await measure();
		expect(await page.evaluate(`${ENGINE}.terminalSize(${JSON.stringify(session)})`)).toEqual({ cols: 40, rows: own.rows });
		expect(narrow.lent).toBe(false);
		expect(await page.evaluate(`(() => {
			const note = document.querySelector(".terminal-phone-note");
			const drawn = document.querySelector(".terminal-screen .xterm-screen").getBoundingClientRect().width;
			return [note.textContent, getComputedStyle(note).display, drawn < document.querySelector(".terminal-screen").clientWidth / 2];
		})()`)).toEqual(["Sized for a phone. Click or type to use this width.", "block", true]);
		// The pane's own size is not told anew, and the page still does not scroll.
		expect(narrow.asked).toEqual(own);
		expect([narrow.pageScrollsX, narrow.pageScrollsY]).toEqual([false, false]);

		await page.click(".terminal-screen .xterm-screen");
		await page.until(`!document.querySelector(".terminal-host").classList.contains("phone-fits")`, "a click gave the pane its width back");
		expect(await page.evaluate(`${ENGINE}.terminalSize(${JSON.stringify(session)})`)).toEqual(own);
		await lend(300);
		await page.until(`document.querySelector(".terminal-host").classList.contains("lent")`, "the terminal drew the lent columns");
	});

	test("giving the columns back draws the pane's own width again, scrolled to the start", async () => {
		await lend(null);
		await page.until(`!document.querySelector(".terminal-host").classList.contains("lent")`, "the terminal gave the lent columns back");
		const back = await measure();
		expect(back.screenScrollLeft).toBe(0);
		expect(back.xtermWidth).toBeLessThanOrEqual(back.screenWidth);
		expect(await page.evaluate(`${ENGINE}.terminalSize(${JSON.stringify(session)})`)).toEqual(back.asked);
	});
});
