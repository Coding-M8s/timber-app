import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { MOCK_SCREENSHOT } from "../src/mainview/engine/mock-worktree-files";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * A path that wraps onto the next rows of a terminal, in a real browser over
 * the mock engine (issue 440): the pointer over any of its rows marks the
 * whole path as a link, underlined on each row, and a click on any part
 * opens the whole path. Once as Claude Code breaks a long path itself (the
 * mock shell's `screenshot`), and once as the terminal wraps a long line.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";

const OPEN_SESSION = `(async () => {
	const store = ${STORE};
	const { repository, worktree } = store.getState().selection;
	const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
	const session = await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
	return session?.id ?? store.getState().terminals.at(-1).id;
})()`;

/** Whether the link layer, or the drawn rows when the terminal draws without WebGL, has an underline on screen row `row`. */
const underlinedRow = (row: number, rows: number) => `(() => {
	const screen = document.querySelector(".terminal-screen .xterm-screen");
	const layer = screen.querySelector("canvas.xterm-link-layer");
	if (layer) {
		const band = layer.height / ${rows};
		const pixels = layer.getContext("2d").getImageData(0, Math.floor(${row} * band), layer.width, Math.ceil(band)).data;
		for (let at = 3; at < pixels.length; at += 4) if (pixels[at] > 0) return true;
		return false;
	}
	const line = screen.querySelectorAll(".xterm-rows > div")[${row}];
	return [...(line?.querySelectorAll("span") ?? [])].some(span => getComputedStyle(span).textDecorationLine.includes("underline"));
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("a path that wraps onto the next rows of a terminal", () => {
	let page: BrowserPage;
	let session: string;

	beforeAll(async () => {
		page = await openSidebarPage();
		// Narrow enough that the screenshot's path takes two or more rows.
		await page.resize(900, 700);
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		session = await page.evaluate<string>(OPEN_SESSION);
		await page.until(`document.querySelector(".terminal-screen .xterm") !== null`, "the session's terminal showed");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** The terminal's size in cells and where its screen is, as the mock engine was told. */
	const grid = async () => {
		const size = await page.evaluate<{ cols: number; rows: number }>(`${ENGINE}.terminalSize(${JSON.stringify(session)})`);
		const box = await page.evaluate<{ left: number; top: number; width: number; height: number }>(`(() => {
			const { left, top, width, height } = document.querySelector(".terminal-screen .xterm-screen").getBoundingClientRect();
			return { left, top, width, height };
		})()`);
		const cell = { width: box.width / size.cols, height: box.height / size.rows };
		return { size, at: (column: number, row: number) => ({ x: box.left + (column - 0.5) * cell.width, y: box.top + (row + 0.5) * cell.height }) };
	};

	const pointer = () => page.evaluate<boolean>(`document.querySelector(".terminal-screen .xterm-cursor-pointer") !== null`);

	/** Hover one cell, and wait for the link under it to show, or for long enough that it would have. */
	const hoverUntil = async (at: { x: number; y: number }, shown: boolean) => {
		for (const deadline = Date.now() + 5_000; Date.now() < deadline;) {
			await page.pointAt({ x: at.x + 1, y: at.y });
			await page.pointAt(at);
			if ((await pointer()) === shown) return true;
			await Bun.sleep(50);
		}
		return false;
	};

	/** A terminal just shown is fitted more than once, and a line typed before the last fit wraps at another width: wait until its size holds. */
	const settledSize = async () => {
		let last = "";
		let since = Date.now();
		for (const deadline = Date.now() + 5_000; Date.now() < deadline && Date.now() - since < 300;) {
			const size = JSON.stringify((await grid()).size);
			if (size !== last) [last, since] = [size, Date.now()];
			await Bun.sleep(25);
		}
	};

	const run = async (command: string) => {
		await settledSize();
		await page.evaluate(`${STORE}.writeTerminal(${JSON.stringify(session)}, "clear\\r")`);
		await page.evaluate(`${STORE}.writeTerminal(${JSON.stringify(session)}, ${JSON.stringify(command)})`);
	};

	const openedPath = () => page.evaluate<string | null>(`(() => {
		const state = ${STORE}.getState();
		return state.tab === "workspace" ? state.files[state.shownDocs[state.selection.worktree]]?.path ?? null : null;
	})()`);

	test("the path Claude Code broke itself is one link: each row underlines it all, and a click on any row opens it whole", async () => {
		// The session's chip, not the file opened from it, so its terminal shows.
		await page.evaluate(`${STORE}.showTab("workspace"); ${STORE}.showSession(${JSON.stringify(session)})`);
		await run("screenshot\r");
		const { size, at } = await grid();
		const room = size.cols - 2;
		const pathRows = Math.ceil(MOCK_SCREENSHOT.length / room);
		expect(pathRows).toBeGreaterThanOrEqual(2);
		// Row 0 holds the prompt and the command, row 1 the line above the path, and the path starts on row 2, after a two column indent.
		const first = 2;
		const last = first + pathRows - 1;
		for (const row of [first, last]) {
			expect(await hoverUntil(at(5, row), true)).toBe(true);
			for (let covered = first; covered <= last; covered++) expect(await page.evaluate<boolean>(underlinedRow(covered, size.rows))).toBe(true);
			expect(await page.evaluate<boolean>(underlinedRow(first - 1, size.rows))).toBe(false);
		}
		// The line above the path is no part of it.
		expect(await hoverUntil(at(5, first - 1), false)).toBe(true);
		// A click on the last row opens the whole path: the screenshot shows as a picture.
		expect(await hoverUntil(at(5, last), true)).toBe(true);
		await page.clickAt(at(5, last));
		await page.until(`(() => { const state = ${STORE}.getState(); return state.tab === "workspace" && state.files[state.shownDocs[state.selection?.worktree]] !== undefined; })()`, "the File tab showed");
		expect(await openedPath()).toBe(MOCK_SCREENSHOT);
		await page.until(`document.querySelector(".file-image img")?.complete === true && document.querySelector(".file-image img").naturalWidth === 48`, "the picture drew");
	}, 60_000);

	test("a path the terminal wrapped is one link too, hovered on its second row and opened from its first", async () => {
		// The session's chip, not the file opened from it, so its terminal shows.
		await page.evaluate(`${STORE}.showTab("workspace"); ${STORE}.showSession(${JSON.stringify(session)})`);
		await page.until(`document.querySelector(".terminal-screen .xterm") !== null`, "the terminal showed again");
		// Typed after the prompt, the echo wraps where the row ends, and the terminal marks the next row as wrapped.
		await run(`ls ${MOCK_SCREENSHOT}`);
		const { size, at } = await grid();
		// The start of the wrapped row is the rest of the path; the pointer there marks it all.
		expect(await hoverUntil(at(2, 1), true)).toBe(true);
		expect(await page.evaluate<boolean>(underlinedRow(0, size.rows))).toBe(true);
		expect(await page.evaluate<boolean>(underlinedRow(1, size.rows))).toBe(true);
		expect(await hoverUntil(at(size.cols - 3, 0), true)).toBe(true);
		await page.clickAt(at(size.cols - 3, 0));
		await page.until(`(() => { const state = ${STORE}.getState(); return state.tab === "workspace" && state.files[state.shownDocs[state.selection?.worktree]] !== undefined; })()`, "the File tab showed");
		expect(await openedPath()).toBe(MOCK_SCREENSHOT);
	}, 60_000);
});
