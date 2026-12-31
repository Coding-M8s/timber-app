import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { fileManagerName } from "../src/mainview/folder-actions-format";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Copy path, Show in the file manager, and Open terminal here in a worktree's
 * two menus (issue 336), in a real browser over the mock engine: the sidebar
 * row's menu, opened with Shift+F10, and the workspace header's More. The
 * entries' rules are tested without a window in ./folder-actions-format.test.ts;
 * the opener's arguments in ./file-manager.test.ts.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const MORE = ".workspace-actions .workspace-more";
const MENU_OPEN = `document.querySelector(".worktree-menu") !== null`;
const MENU_CLOSED = `document.querySelector(".worktree-menu") === null`;
const FOCUSED_TEXT = `(document.activeElement?.textContent ?? "")`;
/** A linked sample worktree whose folder is there, not the one selected first. */
const LOOKUP = "/work/timber-worktrees/feat-github-issue-lookup";
const ROW = `.sidebar [data-worktree-path="${LOOKUP}"] .row`;
/** The worktree selected now. */
const SELECTED_PATH = `${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.id === ${STORE}.getState().selection?.worktree)?.path ?? null`;
/** The sample worktree's identity, which sessions name their worktree by. */
const LOOKUP_ID = `${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(LOOKUP)}).id`;
/** Whether the session whose terminal has the keyboard is in the sample worktree. */
const TERMINAL_IN_LOOKUP = `(() => {
	const id = document.activeElement?.closest(".terminal-screen")?.getAttribute("data-drop-session");
	return ${STORE}.getState().terminals.find(terminal => terminal.id === id)?.worktree === ${LOOKUP_ID};
})()`;
const TERMINALS_IN = `${STORE}.getState().terminals.filter(terminal => terminal.worktree === ${LOOKUP_ID}).length`;
const TOASTS = `${STORE}.getState().toasts.map(toast => toast.text)`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("a worktree's folder entries in a real browser", () => {
	let page: BrowserPage;
	let showLabel = "";

	beforeAll(async () => {
		page = await openSidebarPage();
		showLabel = `Show in ${fileManagerName(await page.evaluate<string>("navigator.platform"))}`;
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(ROW)}) !== null && document.querySelector(${JSON.stringify(MORE)}) !== null`, "the row and More showed");
	}, 30_000);

	/** Open the row's menu from the keyboard and move to the entry with this label. */
	const rowEntry = async (label: string) => {
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW)}).focus()`);
		await page.press("F10", "shift");
		await page.until(MENU_OPEN, "the row's menu opened");
		await moveTo(label);
	};

	/** Select the sample worktree, open More from the keyboard, and move to the entry with this label. */
	const moreEntry = async (label: string) => {
		await page.evaluate(`(() => {
			const worktree = ${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(LOOKUP)});
			${STORE}.select(worktree.id);
		})()`);
		await page.until(`document.querySelector(".workspace .path")?.textContent === ${JSON.stringify(LOOKUP)}`, "the worktree showed");
		await page.evaluate(`document.querySelector(${JSON.stringify(MORE)}).focus()`);
		await page.press("Enter");
		await page.until(MENU_OPEN, "the More menu opened");
		await moveTo(label);
	};

	const moveTo = async (label: string) => {
		for (let step = 0; step < 12 && (await page.evaluate<string>(FOCUSED_TEXT)) !== label; step++) await page.press("ArrowDown");
		expect(await page.evaluate<string>(FOCUSED_TEXT)).toBe(label);
	};

	test("both menus list the three entries, with More's Done still last", async () => {
		const entries = `[...document.querySelectorAll(".worktree-menu [role=menuitem]")].map(item => item.querySelector(".session-menu-label").textContent)`;
		await rowEntry("Copy path");
		expect(await page.evaluate<string[]>(entries)).toEqual(expect.arrayContaining(["Copy path", showLabel, "Open terminal here", "Done"]));
		await page.press("Escape");
		await page.until(MENU_CLOSED, "the menu closed");
		await moreEntry("Copy path");
		const more = await page.evaluate<string[]>(entries);
		expect(more.slice(1)).toEqual(["Merge in origin/main\u2026", "Copy path", showLabel, "Open terminal here", "Start workflow…", "Done…"]);
	}, 30_000);

	test("Copy path from the row's menu puts the row's path on the clipboard and says so", async () => {
		await rowEntry("Copy path");
		await page.press("Enter");
		await page.until(MENU_CLOSED, "the menu closed");
		await page.until(`${TOASTS}.some(text => text.startsWith("Copied the path of"))`, "a toast said the path was copied");
		expect(await page.evaluate<string | null>(`${ENGINE}.readClipboard()`)).toBe(LOOKUP);
	}, 30_000);

	test("Show in the file manager from More asks the engine to show that worktree's folder", async () => {
		await moreEntry(showLabel);
		await page.press("Enter");
		await page.until(MENU_CLOSED, "the menu closed");
		await page.until(`${ENGINE}.shownFolders().includes(${JSON.stringify(LOOKUP)})`, "the folder was shown");
		expect(await page.evaluate<string[]>(TOASTS)).toEqual([]);
	}, 30_000);

	test("Open terminal here from the row's menu selects the row's worktree and its new shell takes the keyboard", async () => {
		expect(await page.evaluate<string | null>(SELECTED_PATH)).not.toBe(LOOKUP);
		const before = await page.evaluate<number>(TERMINALS_IN);
		await rowEntry("Open terminal here");
		await page.press("Enter");
		await page.until(`${TERMINALS_IN} === ${before + 1}`, "a shell started in the worktree");
		await page.until(`${SELECTED_PATH} === ${JSON.stringify(LOOKUP)}`, "the worktree was selected");
		await page.until(TERMINAL_IN_LOOKUP, "its terminal took the keyboard");
	}, 30_000);

	test("Open terminal here from More starts a shell in the shown worktree that takes the keyboard", async () => {
		const before = await page.evaluate<number>(TERMINALS_IN);
		await moreEntry("Open terminal here");
		await page.press("Enter");
		await page.until(`${TERMINALS_IN} === ${before + 1}`, "a shell started in the worktree");
		await page.until(TERMINAL_IN_LOOKUP, "its terminal took the keyboard");
	}, 30_000);
});
