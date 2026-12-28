import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/** Force push in a real browser, over the mock engine: the row's button and its room, and the dialog. Skipped where no browser is installed. */

const PATH = "/work/timber-worktrees/fix-macos-portability";
const ROW = `[data-worktree-path="${PATH}"]`;
const FORCE_PUSH = `${ROW} .sync.force-push.row-sync-button`;
const DIALOG_OPEN = `document.querySelector("dialog[open]") !== null`;
const DIALOG_CLOSED = `document.querySelector("dialog[open]") === null`;
const READY = `document.querySelector("dialog[open] button[type=submit]")?.disabled === false`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Force push in a real browser", () => {
	let page: BrowserPage;
	const rewrite = (by: "you" | null) => page.evaluate(`window.timberTestEngine.rewriteUpstream("/work/timber", "fix/macos-portability", ${JSON.stringify(by)})`);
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

	test("the button stands beside both counts and covers nothing, in the narrowest sidebar too, and force pushing levels the row and gives it the keyboard", async () => {
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(FORCE_PUSH)}) === null`)).toBe(true);
		await rewrite("you");
		await page.until(`document.querySelector(${JSON.stringify(FORCE_PUSH)}) !== null`, "Force push showed");
		// The row as it is, then with the room a running mark or a failed removal would give it instead.
		const covered = () => page.evaluate<boolean>(`(() => { const button = document.querySelector(${JSON.stringify(FORCE_PUSH)}).getBoundingClientRect(); return [...document.querySelectorAll(${JSON.stringify(`${ROW} .row-name, ${ROW} .row > .row-line .sync`)})].some(each => each.getBoundingClientRect().right > button.left); })()`);
		const item = `document.querySelector(${JSON.stringify(ROW)}).closest(".row-item").classList`;
		for (const width of [null, 1]) {
			if (width !== null) await page.evaluate(`window.timberTestStore.resizeSidebar(${width})`);
			expect(await covered()).toBe(false);
			for (const state of ["with-mark-room", "removal-failed"]) {
				await page.evaluate(`${item}.add("${state}")`);
				expect([state, await covered()]).toEqual([state, false]);
				await page.evaluate(`${item}.remove("${state}")`);
			}
		}
		await page.click(FORCE_PUSH);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.until(READY, "the branch was read");
		expect((await texts("dialog[open] .dialog-command"))[0]).toMatch(/^timber publish --force-with-lease=[0-9a-f]{40} --result-file <temporary file> -- /);
		expect((await texts("dialog[open] .sync-commits li")).length).toBe(3);
		await page.click("dialog[open] button[type=submit]");
		await page.until(DIALOG_CLOSED, "the dialog closed");
		await page.until(`document.querySelector(${JSON.stringify(`${ROW} .sync`)}) === null`, "the row is level by itself");
		await page.until(`document.activeElement?.matches(${JSON.stringify(`${ROW} .row`)}) === true`, "the keyboard went to the row");
		expect(await texts(".toast-text")).toContain("Force pushed fix/macos-portability to origin/fix/macos-portability, replacing commits there.");
	}, 30_000);

	test("from the menu, with commits never in the branch, it warns, keeps the page's height, and a refusal stays in the dialog", async () => {
		await rewrite(null);
		await page.evaluate(`window.timberTestEngine.endSyncActions("lease-moved")`);
		await page.evaluate(`document.querySelector(${JSON.stringify(`${ROW} .row`)}).focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector("[role=menu]") !== null`, "the menu opened");
		await page.evaluate(`[...document.querySelectorAll("[role=menuitem]")].find(item => item.textContent.trim() === "Force push").click()`);
		await page.until(READY, "the branch was read");
		expect((await texts("dialog[open] [role=alert]")).join()).toContain("never in fix/macos-portability");
		expect(await page.evaluate<boolean>(`document.documentElement.scrollHeight <= window.innerHeight`)).toBe(true);
		await page.click("dialog[open] button[type=submit]");
		await page.until(`document.querySelector("dialog[open]")?.textContent.includes("is no longer at") === true`, "Timber's words showed");
	}, 30_000);
});
