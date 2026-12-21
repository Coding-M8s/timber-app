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

	type Size = { cols: number; rows: number };
	const sizeNow = () => page.evaluate<Size>(`${ENGINE}.terminalSize(${JSON.stringify(session)})`);

	/** The middle of a cell on the page, in a terminal of this size. */
	const cellAt = async (size: Size, column: number, row: number) => {
		const box = await page.evaluate<{ left: number; top: number; width: number; height: number }>(`(() => {
			const { left, top, width, height } = document.querySelector(".terminal-screen .xterm-screen").getBoundingClientRect();
			return { left, top, width, height };
		})()`);
		return { x: box.left + (column - 0.5) * (box.width / size.cols), y: box.top + (row + 0.5) * (box.height / size.rows) };
	};

	const type = (text: string) => page.evaluate(`${STORE}.writeTerminal(${JSON.stringify(session)}, ${JSON.stringify(text)})`);

	/**
	 * Whether the pointer on a cell marks a link, and which rows are underlined for it. The pointer comes from the
	 * last row, which is empty: xterm looks for links only when the pointer enters a row, so one that stayed on the
	 * row would never see text that was drawn after it came.
	 */
	const linkAt = async (size: Size, column: number, row: number) => {
		await page.pointAt(await cellAt(size, column, size.rows - 1));
		await page.pointAt(await cellAt(size, column, row));
		const link = await page.evaluate<boolean>(`document.querySelector(".terminal-screen .xterm-cursor-pointer") !== null`);
		const underlined: number[] = [];
		for (let each = 0; each < size.rows; each++) if (await page.evaluate<boolean>(underlinedRow(each, size.rows))) underlined.push(each);
		return { link, underlined };
	};

	/**
	 * Clears the screen, types `command`, and answers the terminal's size once the pointer on `cell` finds a link.
	 * What is printed is broken for the terminal's width at that moment. A terminal that shows is fitted twice: at
	 * once, by the cells of the elements it starts with, and again after its pane's size rested, by the narrower
	 * cells WebGL draws. Until then it leaves many columns of the pane empty; after it, less than the scroll bar's
	 * room and one cell.
	 */
	const typed = async (command: string, cell: [column: number, row: number]): Promise<Size> => {
		await page.until(`(() => {
			const screen = document.querySelector(".terminal-screen .xterm-screen");
			const { cols } = ${ENGINE}.terminalSize(${JSON.stringify(session)});
			if (!screen || cols === 0) return false;
			const width = screen.getBoundingClientRect().width;
			return screen.closest(".xterm").getBoundingClientRect().width - width < 14 + width / cols;
		})()`, "the terminal filled its pane");
		await type("clear\r");
		await type(command);
		const size = await sizeNow();
		for (let round = 0; round < 200; round++) {
			if ((await linkAt(size, ...cell)).link) return size;
			await Bun.sleep(25);
		}
		throw new Error(`Never happened: the pointer found a link in what ${JSON.stringify(command)} drew`);
	};

	const openedPath = () => page.evaluate<string | null>(`(() => {
		const state = ${STORE}.getState();
		return state.tab === "workspace" ? state.files[state.shownDocs[state.selection.worktree]]?.path ?? null : null;
	})()`);

	test("the path Claude Code broke itself is one link: each row underlines it all, and a click on any row opens it whole", async () => {
		// The session's chip, not the file opened from it, so its terminal shows.
		await page.evaluate(`${STORE}.showTab("workspace"); ${STORE}.showSession(${JSON.stringify(session)})`);
		// Row 0 holds the prompt and the command, row 1 the line above the path, and the path starts on row 2, after a two column indent.
		const first = 2;
		const size = await typed("screenshot\r", [5, first]);
		const pathRows = Math.ceil(MOCK_SCREENSHOT.length / (size.cols - 2));
		expect(pathRows).toBeGreaterThanOrEqual(2);
		const last = first + pathRows - 1;
		const all = Array.from({ length: pathRows }, (_, index) => first + index);
		expect(await linkAt(size, 5, first)).toEqual({ link: true, underlined: all });
		// The line above the path is no part of it.
		expect(await linkAt(size, 5, first - 1)).toEqual({ link: false, underlined: [] });
		// A click on the last row opens the whole path: the screenshot shows as a picture.
		expect(await linkAt(size, 5, last)).toEqual({ link: true, underlined: all });
		await page.clickAt(await cellAt(size, 5, last));
		await page.until(`(() => { const state = ${STORE}.getState(); return state.tab === "workspace" && state.files[state.shownDocs[state.selection?.worktree]] !== undefined; })()`, "the File tab showed");
		expect(await openedPath()).toBe(MOCK_SCREENSHOT);
		await page.until(`document.querySelector(".file-image img")?.complete === true && document.querySelector(".file-image img").naturalWidth === 48`, "the picture drew");
	}, 60_000);

	test("a path the terminal wrapped is one link too, hovered on its second row and opened from its first", async () => {
		// The session's chip, not the file opened from it, so its terminal shows.
		await page.evaluate(`${STORE}.showTab("workspace"); ${STORE}.showSession(${JSON.stringify(session)})`);
		await page.until(`document.querySelector(".terminal-screen .xterm") !== null`, "the terminal showed again");
		// Typed after the prompt, the echo wraps where the row ends, and the terminal marks the next row as wrapped.
		// The start of the wrapped row is the rest of the path; the pointer there marks it all.
		const size = await typed(`ls ${MOCK_SCREENSHOT}`, [2, 1]);
		expect(await linkAt(size, 2, 1)).toEqual({ link: true, underlined: [0, 1] });
		expect(await linkAt(size, size.cols - 3, 0)).toEqual({ link: true, underlined: [0, 1] });
		await page.clickAt(await cellAt(size, size.cols - 3, 0));
		await page.until(`(() => { const state = ${STORE}.getState(); return state.tab === "workspace" && state.files[state.shownDocs[state.selection?.worktree]] !== undefined; })()`, "the File tab showed");
		expect(await openedPath()).toBe(MOCK_SCREENSHOT);
	}, 60_000);
});
