import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Saved Jira filters in the Custom filters menu in a real browser (issue
 * 664), on the mock engine's Jira board of /work/timber: the menu shows the
 * board's custom filters and the saved filters under their own headings,
 * each saved filter marked starred or shared with its owner, the search
 * narrows both groups, the keyboard and the pointer tick a saved filter,
 * which reads the list through Jira with `--filter`, and the menu's foot
 * shows that command. Focus and keys need a real browser, so this is
 * skipped where none is installed.
 */

const REPOSITORY = "/work/timber";
const STORE = "window.timberTestStore";
const BUTTON = `document.querySelector(".board-filters-button")`;
const MENU = `document.querySelector(".board-filters-menu")`;
const HEADINGS = `[...document.querySelectorAll(".board-filters-heading")].map(heading => heading.textContent)`;
const GROUP = (heading: string) => `[...document.querySelectorAll(".board-filters-group")].find(group => group.querySelector(".board-filters-heading").textContent === ${JSON.stringify(heading)})`;
const SAVED_ROWS = `[...(${GROUP("Saved filters")}?.querySelectorAll(".board-filters-choice") ?? [])].map(row => [row.querySelector(".board-filters-name").textContent, row.querySelector(".board-filters-description")?.textContent ?? null])`;
const COMMAND = `(document.querySelector(".board-filters-command")?.textContent ?? null)`;
const SUMMARY = `(document.querySelector(".board-summary")?.textContent ?? null)`;
const TICKED = `${STORE}.getState().layout.savedIssueFilters[${JSON.stringify(REPOSITORY)}]`;

describe.skipIf(browserPath === null || process.platform === "win32")("saved filters in the Custom filters menu in a real browser", () => {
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

	test("the menu shows Board filters and Saved filters, each saved one marked starred or shared with its owner, and the command", async () => {
		await page.evaluate(`${BUTTON}.focus()`);
		await page.press("Enter");
		await page.until(`${MENU} !== null`, "the menu opened");
		expect(await page.evaluate<string[]>(HEADINGS)).toEqual(["Board filters", "Saved filters"]);
		expect(await page.evaluate<boolean>(`${GROUP("Saved filters")}.getAttribute("role") === "group"`)).toBe(true);
		expect(await page.evaluate<Array<[string, string | null]>>(SAVED_ROWS)).toEqual([
			["Needs My attention", "Starred"],
			["Release blockers", "Starred, Shared by Sam Okafor"],
			["My bugs", null],
			["Team triage", "Shared by Priya Raman"],
		]);
		expect(await page.evaluate<string | null>(COMMAND)).toBe("timber __app-issues open --tracker jira --limit 50");
	});

	test("the search narrows both groups: a group with no match loses its heading", async () => {
		await page.type("tri");
		await page.until(`${HEADINGS}.join() === "Saved filters"`, "only the saved group matched");
		expect(await page.evaluate<Array<[string, string | null]>>(SAVED_ROWS)).toEqual([["Team triage", "Shared by Priya Raman"]]);
	});

	test("Tab and Space tick a saved filter: the list is read with --filter, the button counts it, and the command says so", async () => {
		await page.press("Tab");
		expect(await page.evaluate<string>(`document.activeElement.closest(".board-filters-choice")?.textContent ?? ""`)).toContain("Team triage");
		await page.press(" ");
		await page.until(`${SUMMARY}?.includes("“Team triage”")`, "the board read the list narrowed by Team triage");
		expect(await page.evaluate<string>(SUMMARY)).toStartWith("Open issues in Jira, matching “Team triage”");
		expect(await page.evaluate<boolean>(`${MENU} !== null && document.activeElement.checked`)).toBe(true);
		expect(await page.accessibleName(".board-filters-button")).toBe("Custom filters, 1 ticked");
		expect(await page.evaluate<string | null>(COMMAND)).toBe("timber __app-issues open --tracker jira --limit 50 --filter 10301");
		expect(await page.evaluate<unknown>(TICKED)).toEqual([{ id: "10301", name: "Team triage" }]);
	});

	test("the pointer ticks one too", async () => {
		await page.evaluate(`document.querySelector(".board-filters-search").focus()`);
		for (let index = 0; index < 3; index++) await page.press("Backspace");
		await page.until(`${HEADINGS}.join() === "Board filters,Saved filters"`, "the search was cleared");
		const label = await page.evaluate<number>(`[...${GROUP("Saved filters")}.querySelectorAll(".board-filters-choice")].findIndex(row => row.textContent.includes("Release blockers"))`);
		await page.click(`.board-filters-group:last-child li:nth-child(${label + 1}) .board-filters-name`);
		await page.until(`${COMMAND}?.endsWith("--filter 10301 --filter 10300")`, "the pointer ticked Release blockers");
		expect(await page.evaluate<unknown>(TICKED)).toEqual([{ id: "10301", name: "Team triage" }, { id: "10300", name: "Release blockers" }]);
		expect(await page.accessibleName(".board-filters-button")).toBe("Custom filters, 2 ticked");
	});
});
