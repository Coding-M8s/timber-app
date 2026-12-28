import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/** Align in a real browser, over the mock engine: the row's button and its room, the dialog, the toast's Undo, and the keyboard. Skipped where no browser is installed. */

const PATH = "/work/timber-worktrees/fix-macos-portability";
const ROW = `[data-worktree-path="${PATH}"]`;
const ALIGN = `${ROW} .sync.align.row-sync-button`;
const DIALOG_OPEN = `document.querySelector("dialog[open]") !== null`;
const DIALOG_CLOSED = `document.querySelector("dialog[open]") === null`;
const READY = `document.querySelector("dialog[open] button[type=submit]")?.disabled === false`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Align in a real browser", () => {
	let page: BrowserPage;
	const rewrite = (by: "them" | null) => page.evaluate(`window.timberTestEngine.rewriteUpstream("/work/timber", "fix/macos-portability", ${JSON.stringify(by)})`);
	const texts = (selector: string) => page.evaluate<string[]>(`[...document.querySelectorAll(${JSON.stringify(selector)})].map(each => each.textContent)`);

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(ROW)}) !== null`, "the row showed");
	}, 30_000);

	test("the button stands beside both counts and covers nothing, in the narrowest sidebar too, and aligning levels the row and gives it the keyboard", async () => {
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(ALIGN)}) === null`)).toBe(true);
		await rewrite("them");
		await page.until(`document.querySelector(${JSON.stringify(ALIGN)}) !== null`, "Align showed");
		for (const width of [null, 1]) {
			if (width !== null) await page.evaluate(`window.timberTestStore.resizeSidebar(${width})`);
			expect(await page.evaluate<boolean>(`(() => { const button = document.querySelector(${JSON.stringify(ALIGN)}).getBoundingClientRect(); return [...document.querySelectorAll(${JSON.stringify(`${ROW} .row-name, ${ROW} .row > .row-line .sync`)})].every(each => each.getBoundingClientRect().right <= button.left); })()`)).toBe(true);
		}
		await page.click(ALIGN);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.until(READY, "the branch was read");
		expect(await texts("dialog[open] .dialog-command")).toEqual(["git fetch origin", "git reset --keep refs/remotes/origin/fix/macos-portability"]);
		await page.click("dialog[open] button[type=submit]");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		await page.until(`document.querySelector(${JSON.stringify(`${ROW} .sync`)}) === null`, "the row is level by itself");
		await page.until(`document.activeElement?.matches(${JSON.stringify(`${ROW} .row`)}) === true`, "the keyboard went to the row");
		expect(await texts(".toast-text")).toContain("Aligned fix/macos-portability with origin/fix/macos-portability.");
	}, 30_000);

	test("from the menu, the commits it keeps are listed, the page keeps the window's height, and the toast's Undo restores the row", async () => {
		await rewrite(null);
		await page.evaluate(`document.querySelector(${JSON.stringify(`${ROW} .row`)}).focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector("[role=menu]") !== null`, "the menu opened");
		await page.evaluate(`[...document.querySelectorAll("[role=menuitem]")].find(item => item.textContent.trim() === "Align").click()`);
		await page.until(READY, "the branch was read");
		expect((await texts("dialog[open] .align-commits li")).length).toBe(3);
		expect((await texts("dialog[open] .dialog-command"))[1]).toMatch(/^git branch --no-track backup\/fix\/macos-portability-\d{8}-\d{6} refs\/heads\/fix\/macos-portability$/);
		expect(await page.evaluate<boolean>(`document.documentElement.scrollHeight <= window.innerHeight`)).toBe(true);
		await page.click("dialog[open] button[type=submit]");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		await page.until(`document.querySelector(${JSON.stringify(`${ROW} .sync`)}) === null`, "the row is level");
		await page.evaluate(`[...document.querySelectorAll(".toast button")].find(button => button.textContent.trim() === "Undo").click()`);
		await page.until(`document.querySelector(${JSON.stringify(`${ROW} .sync.ahead`)}) !== null`, "the commits are back");
	}, 30_000);

	test("a fetch that fails stays in the dialog with Git's words, and the row still offers Align", async () => {
		await rewrite("them");
		await page.evaluate(`window.timberTestEngine.endSyncActions("fetch-failed")`);
		await page.until(`document.querySelector(${JSON.stringify(ALIGN)}) !== null`, "Align showed");
		await page.click(ALIGN);
		await page.until(READY, "the branch was read");
		await page.click("dialog[open] button[type=submit]");
		await page.until(`document.querySelector("dialog[open]")?.textContent.includes("Could not resolve host") === true`, "Git's words showed");
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(ALIGN)}) !== null`)).toBe(true);
	}, 30_000);
});
