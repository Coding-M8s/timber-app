import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * "Count emoji as agents do" (issue 1124) in a terminal already open, in a
 * real browser over the mock engine: what is printed next counts the new way,
 * and a full-screen program draws its screen again, which takes a drawn
 * terminal. The widths themselves are in ./terminal-widths.test.ts.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";

describe.skipIf(browserPath === null || process.platform === "win32")("counting emoji as agents do in an open terminal", () => {
	let page: BrowserPage;
	let id: string;

	/** An expression over the session's xterm Terminal. */
	const view = <T>(expression: string) => page.evaluate<T>(`(terminal => ${expression})(window.timberTestWebgl.sessionTerminal(${id}))`);
	const print = (text: string) => page.evaluate(`${ENGINE}.printInto(${id}, ${JSON.stringify(text)})`);
	const turn = async (on: boolean) => {
		await page.evaluate(`${STORE}.savePreferences({ terminalGraphemes: ${on} })`);
		await page.until(`${STORE}.getState().preferences.terminalGraphemes === ${on}`, "the switch was saved");
	};
	/** The cells an emoji with a skin tone takes, printed now. */
	const cells = async () => {
		await print("\r\x1b[2K\u{1f44d}\u{1f3fd}|");
		await page.until(`(terminal => terminal.buffer.active.getLine(terminal.buffer.active.baseY + terminal.buffer.active.cursorY).translateToString(true).endsWith("|"))(window.timberTestWebgl.sessionTerminal(${id}))`, "the emoji was drawn");
		return await view<number>("terminal.buffer.active.cursorX") - 1;
	};

	beforeAll(async () => {
		page = await openSidebarPage("webgl-contexts-page.tsx");
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		id = JSON.stringify(await page.evaluate<string>(`(async () => {
			const store = ${STORE};
			const { repository, worktree } = store.getState().selection;
			const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
			const session = await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
			return session?.id ?? store.getState().terminals.at(-1).id;
		})()`));
		await page.until(`document.querySelector(".terminal-screen .xterm-screen") !== null`, "the session's terminal showed");
		// Every size the session is told from here on.
		await page.evaluate(`(() => {
			const engine = ${ENGINE};
			const resize = engine.resizeTerminal.bind(engine);
			window.rowsTold = [];
			engine.resizeTerminal = (id, cols, rows) => {
				window.rowsTold.push(rows);
				return resize(id, cols, rows);
			};
		})()`);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("counts what is printed next, and a full-screen program is told a size one row smaller and its own again, a shell nothing", async () => {
		expect(await cells()).toBe(2);
		await turn(false);
		expect(await cells()).toBe(4);
		// Rested, so no size of the first show is still on its way.
		await Bun.sleep(300);
		await page.evaluate("window.rowsTold = []");
		await turn(true);
		expect(await cells()).toBe(2);
		await Bun.sleep(300);
		expect(await page.evaluate<number[]>("window.rowsTold")).toEqual([]);
		await turn(false);
		expect(await cells()).toBe(4);

		await print("\x1b[?1049h");
		await page.until(`window.timberTestWebgl.sessionTerminal(${id}).buffer.active.type === "alternate"`, "the alternate screen showed");
		const rows = await view<number>("terminal.rows");
		await turn(true);
		await page.until("window.rowsTold.length === 2", "the program was told two sizes");
		expect(await page.evaluate<number[]>("window.rowsTold")).toEqual([rows - 1, rows]);
		expect(await cells()).toBe(2);
	}, 30_000);
});
