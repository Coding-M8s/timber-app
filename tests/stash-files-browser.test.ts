import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Stash in the Changes view in a real browser, over the mock engine: a file's
 * right-click menu opens the dialog with the keyboard in the message, and
 * Enter there stashes. The words and the store are tested in
 * ./stash-files-view.test.tsx, and Git itself in ./stash-files.test.ts.
 * Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";

const patch = (path: string) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-a\n+b\n`;
const FILES = ["src/total.ts", "src/lines.ts"].map(path => ({ change: { area: "unstaged", kind: "modified", path, previousPath: null }, patch: patch(path) }));
const COUNT = `document.querySelectorAll(".change-file").length`;
const DIALOG_OPEN = `document.querySelector("dialog[open]") !== null`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("stashing in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("Stash in a file's menu opens the dialog on the message, and Enter stashes the file", async () => {
		await page.resize(1400, 900);
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify(FILES)});
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`${COUNT} === 2`, "the files were listed");
		await page.evaluate(`document.querySelector('.change-file[title="src/total.ts"]').dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 1300, clientY: 200 }))`);
		await page.until(`document.querySelector('[role="menu"]') !== null`, "the menu opened");
		await page.evaluate(`[...document.querySelectorAll('[role="menuitem"]')].find(item => item.textContent === "Stash…").click()`);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.until(`document.activeElement?.getAttribute("name") === "message"`, "the keyboard is in the message");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open] .discard-files").textContent`)).toBe("src/total.ts");
		await page.press("Enter");
		await page.until(`!(${DIALOG_OPEN})`, "the dialog closed");
		await page.until(`${COUNT} === 1`, "the file left the list");
	}, 30_000);

	test("a stash saved without putting every file back cannot be asked again", async () => {
		await page.evaluate(`${ENGINE}.stashFiles = () => Promise.resolve({ outcome: "saved-not-cleared", command: "git restore", message: "The changes are saved in a stash." })`);
		await page.evaluate(`(() => {
			const state = ${STORE}.getState();
			${STORE}.openDialog({ kind: "stash-files", repository: state.changes.repository, worktree: state.changes.worktree, files: [{ area: "unstaged", path: "src/lines.ts", previousPath: null }] });
		})()`);
		await page.until(DIALOG_OPEN, "the dialog opened");
		await page.until(`document.activeElement?.getAttribute("name") === "message"`, "the keyboard is in the message");
		await page.press("Enter");
		const BUTTONS = `[...document.querySelectorAll("dialog[open] .dialog-buttons button")].map(button => button.textContent + (button.disabled ? " off" : ""))`;
		await page.until(`document.querySelector("dialog[open]").textContent.includes("The stash did not finish")`, "the failure said the stash did not finish");
		expect(await page.evaluate<string[]>(BUTTONS)).toEqual(["Close", "Stash off"]);
	}, 30_000);
});
