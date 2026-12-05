import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The issues board's Custom filters menu in a real browser (issue 628), on
 * the mock engine's Jira board of /work/timber: the keyboard opens it with
 * the search box focused, typing narrows the board's filters and says when
 * none match, Tab and Space tick one and keep the menu open, the button
 * counts the ticks, the board reads the narrowed list, Escape closes the
 * menu and puts the keyboard back on its button, and the keyboard leaving
 * the menu closes it. Focus and keys need a real
 * browser, so this is skipped where none is installed.
 */

const REPOSITORY = "/work/timber";
const STORE = "window.timberTestStore";
const BUTTON = `document.querySelector(".board-filters-button")`;
const MENU = `document.querySelector(".board-filters-menu")`;
const NAMES = `[...document.querySelectorAll(".board-filters-name")].map(name => name.textContent)`;
/** The names under the Board filters heading; the saved filters follow under their own (tests/saved-filters-browser.test.ts). */
const BOARD_NAMES = `[...document.querySelectorAll(".board-filters-group:first-child .board-filters-name")].map(name => name.textContent)`;
const NOTE = `(document.querySelector(".board-filters-note[role=status]")?.textContent ?? null)`;
const SUMMARY = `(document.querySelector(".board-summary")?.textContent ?? null)`;

describe.skipIf(browserPath === null || process.platform === "win32")("the Custom filters menu in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1280, 900);
		await page.evaluate(`(async () => {
			${STORE}.openBoard(${JSON.stringify(REPOSITORY)});
			await ${STORE}.pickBoardTracker(${JSON.stringify(REPOSITORY)}, "jira");
			await ${STORE}.pickBoardList(${JSON.stringify(REPOSITORY)}, "open");
		})()`);
		await page.until(`${BUTTON} !== null && ${SUMMARY}?.startsWith("Open issues in Jira")`, "the Jira board showed its open issues and the button");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("the keyboard opens the menu on its search box, which lists the board's filters in board order", async () => {
		await page.evaluate(`${BUTTON}.focus()`);
		await page.press("Enter");
		await page.until(`${MENU} !== null`, "the menu opened");
		expect(await page.evaluate<string>(`${BUTTON}.getAttribute("aria-expanded")`)).toBe("true");
		expect(await page.accessibleName(".board-filters-button")).toBe("Custom filters");
		expect(await page.evaluate<string>(`document.activeElement.getAttribute("aria-label")`)).toBe("Search custom filters");
		expect(await page.evaluate<string>(`document.querySelector(".board-filters-group:first-child .board-filters-heading").textContent`)).toBe("Board filters");
		expect(await page.evaluate<string[]>(BOARD_NAMES)).toEqual(["To Do", "In Progress", "I am a Stakeholder", "Needs my attention", "Bugs"]);
	});

	test("typing narrows the filters, and a search with no match says so", async () => {
		await page.type("zzz");
		await page.until(`${NAMES}.length === 0`, "nothing matched");
		expect(await page.evaluate<string | null>(NOTE)).toBe("No custom filters match “zzz”.");
		for (let index = 0; index < 3; index++) await page.press("Backspace");
		await page.type("do");
		await page.until(`${NAMES}.join() === "To Do"`, "the search kept To Do");
		// Enter in the search box ticks nothing and keeps the menu open.
		await page.press("Enter");
		expect(await page.evaluate<boolean>(`${MENU} !== null && document.querySelector(".board-filters-choice input").checked === false`)).toBe(true);
	});

	test("Tab reaches a filter and Space ticks it; the menu stays open, the button counts it, and the board reads the narrowed list", async () => {
		await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.closest(".board-filters-choice")?.textContent ?? ""`)).toContain("To Do");
		await page.press(" ");
		await page.until(`${SUMMARY}?.includes("“To Do”")`, "the board read the list narrowed by To Do");
		expect(await page.evaluate<boolean>(`${MENU} !== null && document.activeElement.type === "checkbox" && document.activeElement.checked`)).toBe(true);
		expect(await page.accessibleName(".board-filters-button")).toBe("Custom filters, 1 ticked");
		expect(await page.evaluate<string>(SUMMARY)).toBe("Open issues on the Jira board, matching “To Do”, 4 issues");
		expect(await page.evaluate<unknown>(`${STORE}.getState().layout.issueFilters[${JSON.stringify(REPOSITORY)}]`)).toEqual([{ id: "101", name: "To Do" }]);
	});

	test("Escape closes the menu and puts the keyboard back on its button; a press outside closes it too", async () => {
		await page.press("Escape");
		await page.until(`${MENU} === null`, "the menu closed");
		expect(await page.evaluate<boolean>(`document.activeElement === ${BUTTON}`)).toBe(true);
		await page.click(".board-filters-button");
		await page.until(`${MENU} !== null`, "the menu opened again");
		expect(await page.evaluate<string[]>(BOARD_NAMES)).toHaveLength(5);
		await page.click(".board-summary");
		await page.until(`${MENU} === null`, "a press outside closed the menu");
	});

	test("the keyboard leaving the menu closes it", async () => {
		await page.evaluate(`${BUTTON}.focus()`);
		await page.press("Enter");
		await page.until(`${MENU} !== null`, "the menu opened");
		await page.press("Tab", "shift");
		await page.press("Tab", "shift");
		await page.until(`${MENU} === null`, "Shift+Tab past the button closed the menu");
	});
});
