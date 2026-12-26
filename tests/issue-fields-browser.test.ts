import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";
import { hasKeyboardAfterFrames, withHeldUpdate } from "./support/held-update";

/**
 * Setting an issue's milestone and labels from the details panel (issue
 * 634), by keyboard, with the command shown before it runs. Focus and keys
 * need a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const BOARD = `document.querySelector(".issues-board")`;
const PANEL = `document.querySelector(".issue-details")`;
const MENU = `document.querySelector(".assignee-menu")`;
const ROW_41 = `[...${BOARD}.querySelectorAll(".issue-row")].find(row => row.querySelector("[data-issue-url]")?.dataset.issueUrl.endsWith("/issues/41"))`;
const MILESTONE = `${PANEL}.querySelector('[aria-label^="Milestone:"]')`;
const updates = `${ENGINE}.botCalls().filter(call => call.method === "updateIssue").map(call => call.args)`;

describe.skipIf(browserPath === null || process.platform === "win32")("setting fields in the details panel", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	async function panelOpen() {
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, "list")`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "open")`);
		await page.until(`${ROW_41} != null`, "#41 showed");
		await page.evaluate(`${ROW_41}.querySelector("[data-issue-url]").click()`);
		await page.until(`${PANEL}?.querySelector('[aria-label^="Milestone:"]') != null`, "the panel showed the Milestone chip");
		await page.evaluate(`${MILESTONE}.setAttribute("data-test", "milestone")`);
	}

	test("the Milestone menu takes the keyboard on the issue's milestone, shows each choice's command, and Enter sets it once", async () => {
		await panelOpen();
		await page.click(`[data-test="milestone"]`);
		await page.until(`document.activeElement?.closest(".assignee-menu") != null`, "the menu took the keyboard");
		const opened = await page.evaluate<Record<string, unknown>>(`({
			focused: document.activeElement.querySelector(".session-menu-label").textContent,
			command: ${MENU}.querySelector(".assignee-menu-command").textContent,
			choices: [...${MENU}.querySelectorAll("[role=menuitemradio]")].map(item => item.querySelector(".session-menu-label").textContent),
		})`);
		expect(opened).toEqual({ focused: "v0.3", command: "v0.3 is set now. Choosing it runs nothing.", choices: ["v0.3", "v0.4", "No milestone"] });
		await page.press("ArrowDown");
		await page.until(`document.activeElement.textContent.startsWith("v0.4")`, "v0.4 has the keyboard");
		expect(await page.evaluate(`${MENU}.querySelector(".assignee-menu-command").textContent`)).toBe("Runs timber __app-issue-update --tracker=github --milestone=4 -- 41");
		const chip = `document.querySelector('[data-test="milestone"]')`;
		await withHeldUpdate(page, async held => {
			await page.press("Enter");
			await page.until(`${MENU} == null && ${chip}.textContent.includes("Setting")`, "the menu closed and the chip said it sets");
			expect(await hasKeyboardAfterFrames(page, chip)).toBe(true);
			await held.release();
			await page.until(`${PANEL}.querySelector('[aria-label="Milestone: v0.4. Change it"]') != null`, "the chip shows v0.4");
			expect(await hasKeyboardAfterFrames(page, chip)).toBe(true);
		});
		expect(await page.evaluate(updates)).toEqual([["41", { tracker: "github", milestone: "4" }]]);
	}, 30_000);

	test("Escape puts a field's menu away and keeps the panel open, with the keyboard back on the chip", async () => {
		await panelOpen();
		await page.click(`[data-test="milestone"]`);
		await page.until(`document.activeElement?.closest(".assignee-menu") != null`, "the menu took the keyboard");
		await page.press("Escape");
		await page.until(`${MENU} == null`, "the menu closed");
		expect(await page.evaluate(`({ panel: ${PANEL} != null, focused: document.activeElement.dataset.test })`)).toEqual({ panel: true, focused: "milestone" });
	}, 30_000);
});
