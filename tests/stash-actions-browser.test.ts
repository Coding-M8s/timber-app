import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Pop, Apply, and Drop on a row of Stashes in a real browser, over the mock
 * engine (issue 1608). Git itself is tested in ./stash-actions.test.ts.
 * Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ROWS = `[...document.querySelectorAll('[aria-label="Stashes"] li')]`;
const NAMES = `${ROWS}.map(row => row.querySelector(".facts-name").textContent)`;
const DIALOG = `document.querySelector("dialog[open]")`;
const COMMANDS = `${DIALOG}.querySelector(".dialog-command").textContent`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("acting on a stash in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1400, 900);
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			${STORE}.setSectionFolded("stashes", false);
		})()`);
		await page.until(`${ROWS}.length === 2`, "the stashes were listed");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("a row shows its message and branch apart, and Pop asks with the worktree and both commands before it drops the stash", async () => {
		expect(await page.evaluate<string>(`${ROWS}[0].querySelector(".facts-name").textContent`)).toBe("try the lanes as a canvas");
		expect(await page.evaluate<string>(`${ROWS}[0].querySelector(".stash-branch").textContent`)).toStartWith(", on ");
		await page.evaluate(`${ROWS}[0].querySelector(".text-button").click()`);
		await page.until(`${DIALOG} !== null`, "the dialog opened");
		expect(await page.evaluate<string>(COMMANDS)).toMatch(/^git stash apply --index [0-9a-f]{40}\ngit stash drop 'stash@\{0\}'$/);
		expect(await page.evaluate<string>(`${DIALOG}.textContent`)).toContain("into ");
		await page.evaluate(`${DIALOG}.querySelector(".button.primary").click()`);
		await page.until(`${DIALOG} === null && ${ROWS}.length === 1`, "the stash was popped");
	}, 30_000);

	test("a row's menu has Apply and Drop, and Drop asks with the keyboard on Cancel", async () => {
		const name = await page.evaluate<string>(`${NAMES}[0]`);
		await page.evaluate(`${ROWS}[0].querySelector(".facts-row").dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 1300, clientY: 500 }))`);
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('[role="menuitem"] .session-menu-label')].map(item => item.textContent)`)).toEqual(["Apply…", "Drop…"]);
		await page.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent.startsWith("Drop")).click()`);
		await page.until(`${DIALOG} !== null && document.activeElement?.textContent === "Cancel"`, "the dialog opened on Cancel");
		expect(await page.evaluate<string>(COMMANDS)).toBe("git stash drop 'stash@{0}'");
		await page.press("Enter");
		await page.until(`${DIALOG} === null`, "Enter on Cancel closed it");
		expect(await page.evaluate<string[]>(NAMES)).toEqual([name]);
	}, 30_000);
});
