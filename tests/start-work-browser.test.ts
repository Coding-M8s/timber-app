import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Start work with "Show the new worktree after Start work" off (issue 701):
 * the dialog closes, the board stays, and the keyboard stays on the board,
 * on the issue's title, also once the board, read again, swaps the card's
 * Start work for Open worktree. Focus needs a real browser, so this is
 * skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const TIMBER = JSON.stringify("/work/timber");
const BOARD = `document.querySelector(".issues-board")`;
const TITLE = `${BOARD}?.querySelector('[data-issue-url="https://example.atlassian.net/browse/TIM-91"]')`;
const START = `${TITLE}?.closest("li, tr")?.querySelector(".issue-card-start-work")`;
const DIALOG = `document.querySelector("dialog[open]")`;

describe.skipIf(browserPath === null || process.platform === "win32")("Start work with the board left open", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("the board stays, nothing is selected, and the keyboard is on the issue's title", async () => {
		await page.evaluate(`${STORE}.savePreferences({ focusAfterStartWork: false })`);
		const before = await page.evaluate<string | null>(`${STORE}.getState().selection?.worktree ?? null`);
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardTracker(${TIMBER}, "jira")`);
		await page.until(`${START} != null`, "TIM-91 offers Start work");
		await page.evaluate(`(() => { const button = ${START}; button.focus(); button.click(); })()`);
		await page.until(`${DIALOG}?.textContent.includes("Start work on TIM-91") === true`, "the dialog showed");
		await page.until(`${DIALOG}.querySelector("option") != null`, "the agents showed");
		await page.evaluate(`[...${DIALOG}.querySelectorAll("button")].find(button => button.textContent === "Start work").click()`);
		await page.until(`${DIALOG} == null`, "the dialog closed");
		await page.until(`${START} == null && ${TITLE} != null`, "the board, read again, offers Open worktree");
		await page.until(`document.activeElement === ${TITLE}`, "the issue's title has the keyboard");
		expect(await page.evaluate<unknown>(`${STORE}.getState().main`)).toEqual({ kind: "board", repository: "/work/timber" });
		expect(await page.evaluate<string | null>(`${STORE}.getState().selection?.worktree ?? null`)).toBe(before);
		await page.evaluate(`${STORE}.savePreferences({ focusAfterStartWork: true })`);
	}, 30_000);
});
