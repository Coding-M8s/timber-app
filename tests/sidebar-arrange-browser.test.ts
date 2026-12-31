import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The sidebar's Group and sort button (issue 1635) in a real browser over the
 * mock engine: its menu reorders the rows, a sorted row cannot be moved and
 * keeps the selection, Settings shows the same choices, and the page never
 * scrolls. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const MENU = `document.querySelector("[role=menu]")`;
const BUTTON = ".sidebar-arrange";
/** The paths of the first repository's plain rows, as drawn. */
const ROWS = `[...document.querySelector(".group .rows").querySelectorAll("li[data-row-path]")].map(row => row.dataset.rowPath)`;
const PAGE_KEPT = `document.scrollingElement.scrollTop === 0 && document.scrollingElement.scrollHeight <= window.innerHeight`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Group and sort", () => {
	let page: BrowserPage;

	const choose = async (label: string) => {
		await page.click(BUTTON);
		await page.until(`${MENU}?.contains(document.activeElement) === true`, "the menu opened and had the keyboard");
		await page.evaluate(`[...${MENU}.querySelectorAll("[role^=menuitem]")].find(entry => entry.textContent.includes(${JSON.stringify(label)})).click()`);
		await page.until(`${MENU} === null`, "the menu closed");
	};

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("Sort by Name reorders the rows, keeps the selection, and offers no moving; My order brings them back", async () => {
		const dragged = await page.evaluate<string[]>(ROWS);
		const selected = await page.evaluate<string>(`JSON.stringify(${STORE}.getState().selection)`);
		await choose("Sort by Name");
		await page.until(`${STORE}.getState().preferences.worktreeSort === "name"`, "the sort was saved");
		await page.until(`JSON.stringify(${ROWS}) !== ${JSON.stringify(JSON.stringify(dragged))}`, "the rows were reordered");
		expect(await page.evaluate<string>(`JSON.stringify(${STORE}.getState().selection)`)).toBe(selected);
		expect(await page.evaluate<number>(`document.querySelector(".group .rows").querySelectorAll("li[data-row-path] .row[aria-keyshortcuts*=Alt]").length`)).toBe(0);
		expect(await page.evaluate<string>(`document.querySelector("${BUTTON}").getAttribute("aria-label")`)).toBe("Group and sort: by Name");
		await choose("Sort by My order");
		await page.until(`JSON.stringify(${ROWS}) === ${JSON.stringify(JSON.stringify(dragged))}`, "the dragged order came back");
		expect(await page.evaluate<boolean>(PAGE_KEPT)).toBe(true);
	}, 30_000);

	test("Settings, Layout shows the same two choices and changes them", async () => {
		await choose("Group by tag");
		await page.until(`${STORE}.getState().preferences.groupByTag === false`, "grouping went off");
		await page.click(".sidebar-settings");
		const box = `[...document.querySelectorAll("label.check")].find(label => label.textContent.startsWith("Group worktrees by tag"))?.querySelector("input")`;
		await page.until(`${box} !== undefined`, "Settings showed the group");
		expect(await page.evaluate<boolean>(`${box}.checked`)).toBe(false);
		await page.evaluate(`${box}.click()`);
		await page.until(`${STORE}.getState().preferences.groupByTag === true`, "grouping went on");
		await page.evaluate(`document.querySelector("input[name=worktree-sort][value=issue]").click()`);
		await page.until(`${STORE}.getState().preferences.worktreeSort === "issue"`, "the sort was saved");
		await page.press("Escape");
		expect(await page.evaluate<boolean>(PAGE_KEPT)).toBe(true);
	}, 30_000);
});
