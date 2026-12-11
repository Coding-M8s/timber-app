import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * A file name alone clicked in a terminal, in a real browser over the mock
 * engine (issue 535): the mock shell's `tests` prints failures by file name,
 * as PHPUnit does. One name is one file of the worktree and opens it at the
 * line; another is two files and quick open offers just those; after the
 * pretend `cd`, which reports the folder through OSC 7, the shell's
 * folder decides. Which file a path means is tested without a
 * window in terminal-path-target.test.ts.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const BOX = `document.querySelector('dialog.quick-open[open]')`;
const ROWS = `[...document.querySelectorAll("dialog.quick-open .quick-open-row")].map(row => row.querySelector(".palette-label").textContent + " " + row.querySelector(".quick-open-folder").textContent).join(",")`;

const OPEN_SESSION = `(async () => {
	const store = ${STORE};
	const { repository, worktree } = store.getState().selection;
	const path = store.getState().repositories.find(candidate => candidate.path === repository).worktrees.find(candidate => candidate.id === worktree).path;
	const session = await store.openTerminal({ repository, worktree: path, cols: 80, rows: 24 });
	return session?.id ?? store.getState().terminals.at(-1).id;
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("a file name alone clicked in a terminal", () => {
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

	const write = (text: string) => page.evaluate(`${STORE}.writeTerminal(${JSON.stringify(session)}, ${JSON.stringify(text)})`);

	/** Where the middle of a cell is on screen, by column (from 1) and row (from 0). */
	const cellAt = async (column: number, row: number) => {
		const size = await page.evaluate<{ cols: number; rows: number }>(`${ENGINE}.terminalSize(${JSON.stringify(session)})`);
		const box = await page.evaluate<{ left: number; top: number; width: number; height: number }>(`(() => {
			const { left, top, width, height } = document.querySelector(".terminal-screen .xterm-screen").getBoundingClientRect();
			return { left, top, width, height };
		})()`);
		return { x: box.left + (column - 0.5) * (box.width / size.cols), y: box.top + (row + 0.5) * (box.height / size.rows) };
	};

	/** Hover a failure's file name (`FAIL  ` takes six columns, so it starts in column 7) until a link shows there, or does not. */
	const linkAt = async (row: number, shown: boolean) => {
		const at = await cellAt(10, row);
		// Off the row first: xterm looks for links again only when the pointer comes to another cell.
		const away = await cellAt(10, 20);
		for (const deadline = Date.now() + 5_000; Date.now() < deadline;) {
			await page.pointAt(away);
			await page.pointAt(at);
			if (await page.evaluate<boolean>(`document.querySelector(".terminal-screen .xterm-cursor-pointer") !== null`) === shown) return at;
			await Bun.sleep(50);
		}
		throw new Error(`The link on row ${row} never ${shown ? "showed" : "went"}`);
	};

	/**
	 * The failures, alone on a cleared screen: row 0 holds the prompt and the
	 * command, then one row a failure. The cleared screen shows first, so
	 * whatever was written before, such as a `cd`, has been read by then.
	 */
	const showFailures = async () => {
		// The session's chip, not the file opened from it, so its terminal shows.
		await page.evaluate(`${STORE}.showTab("workspace"); ${STORE}.showSession(${JSON.stringify(session)})`);
		await page.until(`document.querySelector(".terminal-screen .xterm-screen") !== null`, "the terminal showed");
		await write("clear\r");
		await linkAt(1, false);
		await write("tests\r");
	};

	const clickFailure = async (row: number) => page.clickAt(await linkAt(row, true));

	/** The caret's place in the editor, as its status line says it. */
	const caret = (line: number) => page.until(`document.querySelector(".text-editor-status span")?.textContent === "Ln ${line}, Col 1"`, `the caret went to line ${line}`);

	const openedFile = () => page.evaluate<string | null>(`(() => {
		const state = ${STORE}.getState();
		return state.tab === "workspace" ? state.files[state.shownDocs[state.selection.worktree]]?.path ?? null : null;
	})()`);

	test("a name one file has opens that file at the line", async () => {
		await showFailures();
		await clickFailure(1);
		await page.until(`(() => { const state = ${STORE}.getState(); return state.tab === "workspace" && state.files[state.shownDocs[state.selection?.worktree]] !== undefined; })()`, "the File tab showed");
		expect(await openedFile()).toBe("tests/feature/signup.test.ts");
		await caret(2);
	}, 60_000);

	test("a name two files have opens quick open over just them, and Enter opens the one picked at the line", async () => {
		await showFailures();
		await clickFailure(2);
		await page.until(`${BOX} !== null`, "quick open offered the files");
		await page.until(`${ROWS} === "login.test.ts tests/feature,login.test.ts tests/unit"`, "both files showed");
		expect(await page.evaluate<string>(`${BOX}.querySelector(".palette-input").placeholder`)).toBe("2 files end in login.test.ts. Pick one, or type to narrow them");
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`${BOX} === null`, "quick open closed");
		await page.until(`(() => { const state = ${STORE}.getState(); return state.tab === "workspace" && state.files[state.shownDocs[state.selection?.worktree]] !== undefined; })()`, "the File tab showed");
		expect(await openedFile()).toBe("tests/unit/login.test.ts");
		await caret(3);
	}, 60_000);

	test("after cd, the shell's folder decides between them", async () => {
		// The session's chip, not the file opened from it, so its terminal shows.
		await page.evaluate(`${STORE}.showTab("workspace"); ${STORE}.showSession(${JSON.stringify(session)})`);
		await page.until(`document.querySelector(".terminal-screen .xterm-screen") !== null`, "the terminal showed");
		await write("cd tests/feature\r");
		await showFailures();
		await clickFailure(2);
		await page.until(`(() => { const state = ${STORE}.getState(); return state.tab === "workspace" && state.files[state.shownDocs[state.selection?.worktree]] !== undefined; })()`, "the File tab showed");
		expect(await openedFile()).toBe("tests/feature/login.test.ts");
		await caret(3);
		expect(await page.evaluate<boolean>(`${BOX} === null`)).toBe(true);
	}, 60_000);

	test("a name no file has opens as before, and the File tab says it is missing", async () => {
		// The session's chip, not the file opened from it, so its terminal shows.
		await page.evaluate(`${STORE}.showTab("workspace"); ${STORE}.showSession(${JSON.stringify(session)})`);
		await page.until(`document.querySelector(".terminal-screen .xterm-screen") !== null`, "the terminal showed");
		await write("cd\r");
		await showFailures();
		await clickFailure(3);
		await page.until(`(() => { const state = ${STORE}.getState(); return state.tab === "workspace" && state.files[state.shownDocs[state.selection?.worktree]] !== undefined; })()`, "the File tab showed");
		await page.until(`(() => { const state = ${STORE}.getState(); return state.files[state.shownDocs[state.selection.worktree]]?.result?.outcome === "missing"; })()`, "the file was not found");
		expect(await openedFile()).toBe("missing.test.ts");
	}, 60_000);
});
