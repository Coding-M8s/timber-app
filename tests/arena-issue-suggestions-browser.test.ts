import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { ARENA_MODE_LABEL as ARENA } from "../src/mainview/arena-format";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The arena's Name or ticket field suggests issues as New branch's Name does
 * (issue 529). Its list shows only while the field has the keyboard: a mode
 * reached with the arrow keys leaves the keyboard on the switch, so the list
 * must not cover the Task below. Focus and keys need a real browser, so this
 * is skipped where none is installed.
 */

const REPOSITORY = "/work/timber";
const SELECTED = `document.querySelector("dialog[open] .mode-option.selected").textContent`;
const NAME = `document.querySelector("dialog[open] input[name=name]")`;
const TASK = `document.querySelector("dialog[open] textarea[name=task]")`;
const LIST = `document.querySelector("dialog[open] .suggestion-list")`;

const settle = () => new Promise(resolve => setTimeout(resolve, 150));

describe.skipIf(browserPath === null || process.platform === "win32")("issue suggestions in the arena's Name or ticket field, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1280, 900);
		await page.evaluate(`window.timberTestStore.openDialog({ kind: "new-worktree", repository: ${JSON.stringify(REPOSITORY)}, mode: "new" })`);
		await page.until(`${NAME} !== null && document.activeElement === ${NAME}`, "the dialog opened with the keyboard in Name");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("reached with the arrow keys, the arena lists nothing over its fields while the switch has the keyboard", async () => {
		await page.evaluate(`document.querySelector("dialog[open] .mode-radio:checked").focus()`);
		for (const label of ["Existing branch", ARENA]) {
			await page.press("ArrowRight");
			await page.until(`${SELECTED} === ${JSON.stringify(label)}`, `ArrowRight picked ${label}`);
		}
		await page.until(`${TASK} !== null`, "the arena's fields showed");
		await settle();
		expect(await page.evaluate<boolean>(`${LIST} === null`)).toBe(true);
	});

	test("with the keyboard in the field, the open issues list under it, and a pick fills the name and the task", async () => {
		await page.click("dialog[open] input[name=name]");
		await page.until(`${LIST} !== null && ${LIST}.querySelector(".suggestion-caption")?.textContent.startsWith("Open issues in GitHub")`, "the open issues listed");
		// The list is on top of the fields below, Task included, and inside the dialog: its first row is what a click there reaches.
		expect(await page.evaluate<boolean>(`(() => { const row = ${LIST}.querySelector(".suggestion"); const box = row.getBoundingClientRect(); return row.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)); })()`)).toBe(true);
		await page.type("look up");
		await page.until(`[...${LIST}?.querySelectorAll(".suggestion-key") ?? []].some(key => key.textContent === "#41")`, "#41 matched");
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`${NAME}.value === "GH-41"`, "the pick filled the name");
		await settle();
		expect(await page.evaluate<string>(`${TASK}.value`)).toBe("Look up GitHub issues by number\n\nhttps://github.com/example/timber/issues/41");
		expect(await page.evaluate<boolean>(`${LIST} === null`)).toBe(true);
		// Enter took the issue and did not create the arena.
		expect(await page.evaluate<boolean>(`document.querySelector("dialog[open]") !== null`)).toBe(true);
		expect(await page.evaluate<boolean>(`document.activeElement === ${NAME}`)).toBe(true);
	});
});
