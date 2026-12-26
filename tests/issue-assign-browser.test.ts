import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";
import { hasKeyboardAfterFrames, withHeldUpdate } from "./support/held-update";

/**
 * Assigning on the issues board (issue 633): the Assign to menu in the List
 * and in the details panel, by keyboard, with the command shown before it
 * runs. Focus and keys need a real browser, so this is skipped where none
 * is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const BOARD = `document.querySelector(".issues-board")`;
const PANEL = `document.querySelector(".issue-details")`;
const MENU = `document.querySelector(".assignee-menu")`;
const ROW_42 = `[...${BOARD}.querySelectorAll(".issue-row")].find(row => row.querySelector("[data-issue-url]")?.dataset.issueUrl.endsWith("/issues/42"))`;
const ROW_BUTTON = `document.querySelector('[data-test="assignee-42"]')`;
const PANEL_BUTTON = `${PANEL}.querySelector(".issue-details-assignee")`;
const updates = `${ENGINE}.botCalls().filter(call => call.method === "updateIssue").map(call => call.args)`;

describe.skipIf(browserPath === null || process.platform === "win32")("assigning on the issues board", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	async function listOpen() {
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, "list")`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "open")`);
		await page.until(`${ROW_42} != null`, "#42 showed");
		await page.evaluate(`${ROW_42}.querySelector(".issue-row-assignee").setAttribute("data-test", "assignee-42")`);
	}

	test("the menu takes the keyboard on who has it now, shows each choice's command, and Enter assigns once", async () => {
		await listOpen();
		await page.click(`[data-test="assignee-42"]`);
		await page.until(`${MENU} != null && document.activeElement?.closest(".assignee-menu") != null`, "the menu took the keyboard");
		await page.until(`${MENU}.querySelectorAll("[role=menuitemradio]").length === 4`, "the people were read");
		const opened = await page.evaluate<Record<string, unknown>>(`({
			focused: document.activeElement.textContent,
			checked: document.activeElement.getAttribute("aria-checked"),
			command: ${MENU}.querySelector(".assignee-menu-command").textContent,
			choices: [...${MENU}.querySelectorAll("[role=menuitemradio]")].map(item => item.querySelector(".session-menu-label").textContent),
		})`);
		expect(opened).toEqual({
			focused: "UnassignedAssigned now", checked: "true", command: "Unassigned has it now. Choosing it runs nothing.",
			choices: ["jo-park", "mona-lee", "octo-sam (you)", "Unassigned"],
		});
		// The arrows wrap from the last entry to the first, and the command follows the keyboard.
		await page.press("ArrowDown");
		await page.until(`document.activeElement.textContent === "jo-park"`, "the first entry has the keyboard");
		expect(await page.evaluate(`${MENU}.querySelector(".assignee-menu-command").textContent`)).toBe("Runs timber __app-issue-update --tracker=github --assignee=jo-park -- 42");
		await withHeldUpdate(page, async held => {
			await page.press("Enter");
			await page.until(`${MENU} == null && ${ROW_BUTTON}.textContent.includes("Assigning")`, "the menu closed and the button said it assigns");
			expect(await hasKeyboardAfterFrames(page, ROW_BUTTON)).toBe(true);
			// The button keeps the keyboard, and opens nothing while the assignment runs.
			await page.press("Enter");
			await page.press("ArrowDown");
			expect(await page.evaluate(`${MENU} == null`)).toBe(true);
			expect(await held.asked()).toBe(1);
			await held.release();
			await page.until(`${ROW_BUTTON}.textContent.includes("jo-park") && !${ROW_BUTTON}.textContent.includes("Assigning")`, "the row shows jo-park");
			expect(await hasKeyboardAfterFrames(page, ROW_BUTTON)).toBe(true);
		});
		expect(await page.evaluate(updates)).toEqual([["42", { tracker: "github", assignee: "jo-park" }]]);
	}, 30_000);

	test("in the details panel, the chip keeps the keyboard while it assigns and after the panel is read again", async () => {
		await listOpen();
		await page.evaluate(`${ROW_42}.querySelector("[data-issue-url]").click()`);
		await page.until(`${PANEL}?.querySelector(".issue-details-assignee") != null`, "the panel showed");
		const had = await page.evaluate<string>(`${PANEL_BUTTON}.textContent`);
		await page.click(".issue-details-assignee");
		await page.until(`document.activeElement?.closest(".assignee-menu") != null`, "the menu took the keyboard");
		await page.until(`${MENU}.querySelectorAll("[role=menuitemradio]").length === 4`, "the people were read");
		await withHeldUpdate(page, async held => {
			// The entry after the one who has it now, whoever that is, so Enter assigns.
			await page.press("ArrowDown");
			await page.press("Enter");
			await page.until(`${MENU} == null && ${PANEL_BUTTON}.textContent.includes("Assigning")`, "the menu closed and the chip said it assigns");
			expect(await hasKeyboardAfterFrames(page, PANEL_BUTTON)).toBe(true);
			await held.release();
			await page.until(`![${JSON.stringify(had)}, "Assigning"].some(words => ${PANEL_BUTTON}.textContent.includes(words))`, "the chip shows the new assignee");
			expect(await hasKeyboardAfterFrames(page, PANEL_BUTTON)).toBe(true);
		});
	}, 30_000);

	test("in the details panel, Escape puts the menu away and keeps the panel open", async () => {
		await listOpen();
		await page.evaluate(`${ROW_42}.querySelector("[data-issue-url]").click()`);
		await page.until(`${PANEL}?.querySelector(".issue-details-assignee") != null`, "the panel showed");
		await page.click(".issue-details-assignee");
		await page.until(`document.activeElement?.closest(".assignee-menu") != null`, "the menu took the keyboard");
		await page.press("Escape");
		await page.until(`${MENU} == null`, "the menu closed");
		expect(await page.evaluate(`({ panel: ${PANEL} != null, focused: document.activeElement === ${PANEL}.querySelector(".issue-details-assignee") })`)).toEqual({ panel: true, focused: true });
	}, 30_000);
});
