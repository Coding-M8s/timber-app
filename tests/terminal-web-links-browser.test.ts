import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Web links in the desktop's terminal, in a real browser over the mock engine:
 * a plain address and one a program marked (OSC 8) open through the app with
 * Ctrl, and never by a click alone. The phone finds its links the same way
 * (issue 812, `watchWebLinks`).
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

describe.skipIf(browserPath === null || process.platform !== "linux")("web links clicked in the desktop's terminal", () => {
	let page: BrowserPage;
	let session: string;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		session = await page.evaluate<string>(OPEN_SESSION);
		await page.until(`document.querySelector(".terminal-screen .xterm") !== null`, "the session's terminal showed");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Where the middle of a cell is on screen, by column (from 1) and row (from 0). */
	const cellAt = async (column: number, row: number) => {
		const size = await page.evaluate<{ cols: number; rows: number }>(`${ENGINE}.terminalSize(${JSON.stringify(session)})`);
		const box = await page.evaluate<{ left: number; top: number; width: number; height: number }>(`(() => {
			const { left, top, width, height } = document.querySelector(".terminal-screen .xterm-screen").getBoundingClientRect();
			return { left, top, width, height };
		})()`);
		return { x: box.left + (column - 0.5) * (box.width / size.cols), y: box.top + (row + 0.5) * (box.height / size.rows) };
	};

	const cases = [["a plain address", "https://example.com/plain", "https://example.com/plain"], ["a marked link", "\x1b]8;;https://example.com/marked\x1b\\the long report here\x1b]8;;\x1b\\", "https://example.com/marked"]] as const;
	for (const [name, text, url] of cases) {
		test(`${name} opens once with Ctrl held, and not without`, async () => {
			await page.evaluate(`window.openedLinks = []; ${STORE}.openLink = async url => void window.openedLinks.push(url); window.confirm = () => (window.openedLinks.push("asked"), false)`);
			// Off the link of the test before, so xterm looks at what is printed now.
			await page.pointAt(await cellAt(10, 15));
			await page.evaluate(`${ENGINE}.printInto(${JSON.stringify(session)}, ${JSON.stringify(`\x1b[2J\x1b[H${text}\r\n`)})`);
			await Bun.sleep(300);
			const at = await cellAt(10, 0);
			const away = await cellAt(10, 15);
			const linked = `document.querySelector(".terminal-screen .xterm-cursor-pointer") !== null`;
			for (const deadline = Date.now() + 5_000; Date.now() < deadline && !(await page.evaluate<boolean>(linked));) {
				await page.pointAt(away);
				await page.pointAt(at);
				await Bun.sleep(50);
			}
			expect(await page.evaluate<boolean>(linked)).toBe(true);
			await page.clickAt(at);
			expect(await page.evaluate<string[]>(`window.openedLinks`)).toEqual([]);
			await page.clickAt(at, 1, "ctrl");
			expect(await page.evaluate<string[]>(`window.openedLinks`)).toEqual([url]);
		}, 60_000);
	}
});
