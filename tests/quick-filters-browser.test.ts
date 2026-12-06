import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The issues board's quick filters (issue 630): search, Label, Milestone
 * (issue 636), Blocked, and people, set by keyboard alone and combined, then cleared. Focus and
 * keys need a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const TIMBER = JSON.stringify("/work/timber");
const BOARD = `document.querySelector(".issues-board")`;
const BAR = `${BOARD}.querySelector(".quick-filters")`;
const ROWS = `[...${BOARD}.querySelectorAll(".issue-row .issue-card-key")].map(key => key.textContent).join(" ")`;
/** What has the keyboard, named as a person would: the control's accessible text. */
const FOCUSED = `(() => {
	const one = document.activeElement;
	if (!${BAR}?.contains(one)) return "outside";
	return one.getAttribute("aria-label") ?? (one.tagName === "SELECT" ? one.closest("label").querySelector(".visually-hidden").textContent : one.tagName === "INPUT" ? "Search" : one.textContent.trim());
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("the issues board's quick filters", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("each is reached with Tab, they combine, and Clear filters brings every issue back and the keyboard to the search", async () => {
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "open")`);
		await page.until(`${BOARD}?.querySelectorAll(".issue-row").length === 5`, "the open issues showed");

		await page.evaluate(`${BAR}.querySelector("input").focus()`);
		await page.type("show");
		await page.until(`${ROWS} === "#46 #42"`, "the search matched two titles");

		const order: string[] = [];
		for (let step = 0; step < 6; step++) {
			await page.press("Tab");
			order.push(await page.evaluate<string>(FOCUSED));
		}
		expect(order).toEqual(["Label", "Milestone", "Blocked", "Show issues assigned to jo-park", "Show issues assigned to octo-sam", "Unassigned"]);

		// Back to Label, and choose "ui", the last of the labels, with the arrow keys, as a closed select takes them.
		for (let step = 0; step < 5; step++) await page.press("Tab", "shift");
		expect(await page.evaluate<string>(FOCUSED)).toBe("Label");
		expect(await page.evaluate<string[]>(`[...${BAR}.querySelectorAll(".quick-label option")].map(option => option.textContent)`)).toEqual(["All labels", "area: arena", "area: diff", "area: issues", "blocked", "bug", "enhancement", "ui"]);
		for (let step = 0; step < 7; step++) await page.press("ArrowDown");
		await page.until(`${BAR}.querySelector("select").value === "ui"`, "the label was chosen");
		expect(await page.evaluate<string>(ROWS)).toBe("#46 #42");

		// Past Milestone to Blocked.
		await page.press("Tab");
		await page.press("Tab");
		await page.press(" ");
		await page.until(`${ROWS} === "#46"`, "only the blocked one is left");

		// Unassigned, then octo-sam too: people are or'd, so 46 stays and 41 is not blocked.
		for (let step = 0; step < 3; step++) await page.press("Tab");
		expect(await page.evaluate<string>(FOCUSED)).toBe("Unassigned");
		await page.press(" ");
		await page.press("Tab", "shift");
		await page.press(" ");
		await page.until(`${BAR}.querySelectorAll('[aria-pressed="true"]').length === 3`, "Blocked and two people are on");
		expect(await page.evaluate<string>(ROWS)).toBe("#46");
		expect(await page.evaluate<string>(`${BOARD}.querySelector(".board-shown").textContent`)).toBe("Showing 1 of 5");
		expect(await page.evaluate(`${STORE}.getState().layout.quickFilters[${TIMBER}]`)).toEqual({ text: "show", label: "ui", blocked: true, people: [null, "octo-sam"] });

		// Clear filters is the last control, and leaves once used, so the keyboard goes to the search box.
		await page.press("Tab");
		await page.press("Tab");
		expect(await page.evaluate<string>(FOCUSED)).toBe("Clear filters");
		await page.press("Enter");
		await page.until(`${BOARD}.querySelectorAll(".issue-row").length === 5`, "every issue came back");
		expect(await page.evaluate<string>(FOCUSED)).toBe("Search");
		expect(await page.evaluate(`${STORE}.getState().layout.quickFilters`)).toEqual({});
		expect(await page.evaluate<string>(`${STORE}.getState().layout.issueLists[${TIMBER}]`)).toBe("open");
	}, 30_000);

	test("Milestone is picked with the keyboard, reads the list in it, and Clear filters clears it (issue 636)", async () => {
		await page.until(`${BOARD}?.querySelectorAll(".issue-row").length === 5`, "every open issue showed");
		await page.evaluate(`${BAR}.querySelector(".quick-milestone select").focus()`);
		expect(await page.evaluate<string>(FOCUSED)).toBe("Milestone");
		// The first past All milestones is v0.3, which holds 41, 42, and 44.
		await page.press("ArrowDown");
		await page.until(`${ROWS} === "#41 #42 #44"`, "only v0.3's issues showed");
		expect(await page.evaluate(`${STORE}.getState().layout.issueMilestones[${TIMBER}]`)).toEqual({ tracker: "github", id: "3", name: "v0.3" });
		expect(await page.evaluate<string>(`${BOARD}.querySelector(".issue-row-milestone").textContent`)).toBe("Milestone: v0.3");
		// The select stays while the narrowed list is read, so the keyboard is still on it and the next arrow picks v0.4.
		expect(await page.evaluate<string>(FOCUSED)).toBe("Milestone");
		await page.press("ArrowDown");
		await page.until(`${ROWS} === "#46"`, "only v0.4's issue showed");
		expect(await page.evaluate<string>(FOCUSED)).toBe("Milestone");
		await page.evaluate(`${BAR}.querySelector(".quick-clear").click()`);
		await page.until(`${BOARD}.querySelectorAll(".issue-row").length === 5`, "every issue came back");
		expect(await page.evaluate(`${STORE}.getState().layout.issueMilestones`)).toEqual({});
	}, 30_000);

	test("at a narrow window the controls wrap inside the board and none is cut off", async () => {
		await page.resize(600, 800);
		const fits = await page.evaluate<boolean>(`(() => {
			const board = ${BOARD}.getBoundingClientRect();
			return [...${BAR}.querySelectorAll("input, select, button")].every(control => {
				const box = control.getBoundingClientRect();
				return box.left >= board.left && box.right <= board.right && box.width > 0;
			});
		})()`);
		expect(fits).toBe(true);
	}, 30_000);
});
