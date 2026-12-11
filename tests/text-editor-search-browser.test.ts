import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath } from "./support/browser";
import { ACTIVE, DOC_LENGTH, ENGINE, LONG, STATUS, STORE, UNSAVED, openEditorPage } from "./support/text-editor";

/**
 * The File tab's editor in a real browser, over the mock engine, on a
 * TypeScript file of 10,000 lines: search from the bar above the text, the
 * edits and undo history kept across tabs, Save, and the window's own keys
 * from the editor. Split from ./text-editor-keyboard-browser.test.ts for CI
 * time (issue 584). Skipped where no browser is installed.
 */

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the editor in a real browser: search, Save, and the window's keys", () => {
	let page: BrowserPage;
	openEditorPage(opened => (page = opened));

	test("Ctrl+F searches from a bar above the text, and Escape goes back to the text", async () => {
		await page.press("F", "ctrl");
		await page.until(`document.activeElement?.classList.contains("text-editor-find-field") === true`, "the search field took the keyboard");
		// Above the text, not below it.
		expect(await page.evaluate<boolean>(`document.querySelector(".cm-panels-top .text-editor-find") !== null`)).toBe(true);
		await page.type("value9999 ");
		await page.until(`document.querySelector(".text-editor-find-count").textContent === "1 match"`, "the match was counted");
		await page.press("Enter");
		await page.until(`document.querySelector(".text-editor-find-count").textContent === "1 of 1"`, "Enter went to the match");
		expect(await page.evaluate<string>(STATUS)).toBe("Ln 9,999, Col 18");
		expect(await page.evaluate<number>(`document.querySelectorAll(".cm-searchMatch-selected").length`)).toBe(1);
		await page.press("Escape");
		await page.until(`document.querySelector(".text-editor-find") === null`, "Escape closed the bar");
		expect(await page.evaluate<string>(ACTIVE)).toBe("cm-content");
	}, 30_000);

	test("keeps the edits and the undo history while another tab shows, and Ctrl+S saves only that file", async () => {
		await page.type("abc");
		await page.evaluate(`${STORE}.showTab("pull-request")`);
		await page.until(`document.querySelector(".cm-content") === null`, "the editor went");
		await page.evaluate(`${STORE}.showTab("workspace")`);
		await page.until(`document.querySelector(".cm-content") === document.activeElement`, "the editor came back with the keyboard");
		expect(await page.evaluate<number>(DOC_LENGTH)).toBe(LONG.length + 3);
		expect(await page.evaluate<string>(STATUS)).toBe("Ln 5,000, Col 5");
		await page.press("Z", "ctrl");
		await page.until(`${DOC_LENGTH} === ${LONG.length}`, "undo still worked after the tab came back");
		await page.press("Z", "ctrlShift");
		await page.press("S", "ctrl");
		await page.until(`!(${UNSAVED})`, "the file was saved");
		const saved = await page.evaluate<string>(`${ENGINE}.readWorktreeFileNow(${STORE}.getState().repositories[0].worktrees[1].path, "src/long.ts")`);
		expect(saved.length).toBe(LONG.length + 3);
		expect(saved.split("\n")[4999]).toBe("\tabcconst value5000 = compute(5000, \"a line of the long file\");");
	}, 30_000);

	test("Ctrl+F with the bar open goes back to the field, and Ctrl+S saves from the field", async () => {
		await page.type("abc");
		await page.press("F", "ctrl");
		await page.until(`document.activeElement?.classList.contains("text-editor-find-field") === true`, "the search field took the keyboard");
		await page.evaluate(`document.querySelector(".cm-content").focus()`);
		await page.press("F", "ctrl");
		await page.until(`document.activeElement?.classList.contains("text-editor-find-field") === true`, "Ctrl+F gave the field the keyboard again");
		await page.press("S", "ctrl");
		await page.until(`!(${UNSAVED})`, "Ctrl+S in the field saved the file");
	}, 30_000);

	test("the first edit after a save reaches the store at once, so quitting knows", async () => {
		await page.type("a");
		await page.press("S", "ctrl");
		await page.until(`!(${UNSAVED})`, "the file was saved");
		await page.type("b");
		expect(await page.evaluate<number>(`window.timberTestEngine.unsavedFilesReported()`)).toBe(1);
	}, 30_000);

	test("a search bar left open comes back with the editor and leaves the keyboard in the text", async () => {
		await page.press("F", "ctrl");
		await page.until(`document.activeElement?.classList.contains("text-editor-find-field") === true`, "the search field took the keyboard");
		await page.evaluate(`${STORE}.showTab("pull-request")`);
		await page.until(`document.querySelector(".cm-content") === null`, "the editor went");
		await page.evaluate(`${STORE}.showTab("workspace")`);
		await page.until(`document.querySelector(".text-editor-find-field") !== null`, "the bar came back");
		await Bun.sleep(100);
		expect(await page.evaluate<string>(ACTIVE)).toBe("cm-content");
	}, 30_000);

	test("Ctrl+Shift+K never deletes a line, with the chops panel or a dialog in the way", async () => {
		await page.press("K", "ctrlShift");
		await Bun.sleep(100);
		expect(await page.evaluate<number>(DOC_LENGTH)).toBe(LONG.length);
	}, 30_000);

	test("the window's own keys still work from the editor: Ctrl+Shift+P opens the palette", async () => {
		await page.press("P", "ctrlShift");
		await page.until(`${STORE}.getState().dialog?.kind === "palette"`, "the palette opened");
	}, 30_000);
});
