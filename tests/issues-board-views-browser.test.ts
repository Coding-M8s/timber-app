import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { defaultThemeChoice, themeStyleSheet } from "../src/shared/theme";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The issues board's two views (issue 629): a List of rows, which a GitHub
 * repository without a Project opens in, and a Board of columns, laid out
 * by a GitHub Project's Status options when one is set. Layout, colors, and
 * clicks need a real browser, so this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const BOARD = `document.querySelector(".issues-board")`;
const choice = (name: string) => `[...${BOARD}.querySelectorAll(".board-view-choice")].find(button => button.textContent === ${JSON.stringify(name)})`;

describe.skipIf(browserPath === null || process.platform === "win32")("the issues board's Board and List", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("GitHub without a Project opens as a List; each row's labels sit on one line with a tag color's dot, and Board is remembered", async () => {
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "open")`);
		await page.until(`${BOARD}?.querySelectorAll(".issue-row").length === 5`, "the List showed");
		expect(await page.evaluate<string>(`${choice("List")}.getAttribute("aria-pressed")`)).toBe("true");
		const row = await page.evaluate<{ chipsInOneLine: boolean; dotColored: boolean; headSticky: string; initialsRound: boolean }>(`(() => {
			const row = [...${BOARD}.querySelectorAll(".issue-row")].find(one => one.textContent.includes("#41"));
			const chips = [...row.querySelectorAll(".label-chip")].map(chip => chip.getBoundingClientRect());
			// The test page applies no theme, so the color is checked by the tag variable it names.
			const dot = row.querySelector(".label-chip-dot").style.background;
			const initials = row.querySelector(".person-initials").getBoundingClientRect();
			return {
				chipsInOneLine: chips.length === 2 && chips.every(chip => chip.top === chips[0].top),
				dotColored: ["1", "2", "3", "4", "5"].some(number => dot === "var(--tag-" + number + ")"),
				headSticky: getComputedStyle(${BOARD}.querySelector(".issue-table th")).position,
				initialsRound: Math.round(initials.width) === Math.round(initials.height),
			};
		})()`);
		expect(row).toEqual({ chipsInOneLine: true, dotColored: true, headSticky: "sticky", initialsRound: true });

		await page.evaluate(`${choice("Board")}.click()`);
		await page.until(`${BOARD}.querySelector(".board-columns") != null`, "the Board showed");
		expect(await page.evaluate<string | undefined>(`${STORE}.getState().layout.issueViews[${TIMBER}]`)).toBe("board");
		expect(await page.evaluate<number>(`${BOARD}.querySelectorAll(".issue-card").length`)).toBe(5);
		await page.evaluate(`${choice("List")}.click()`);
		await page.until(`${BOARD}.querySelector(".issue-table") != null`, "the List showed again");
	}, 30_000);

	test("with a GitHub Project, the sprint's Board has a column per Status option, side by side, and a progress bar", async () => {
		await page.evaluate(`${ENGINE}.setTimberConfig(${TIMBER}, { default_tracker: "github", github: { project: "example/5" } })`);
		await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, "board")`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "sprint")`);
		await page.evaluate(`${STORE}.refreshBoard(${TIMBER})`);
		await page.until(`${BOARD}.querySelectorAll(".board-column").length === 5`, "the Project's columns showed");
		const board = await page.evaluate<{ names: string[]; sideBySide: boolean; progress: number; words: string }>(`(() => {
			const columns = [...${BOARD}.querySelectorAll(".board-column")];
			const tops = columns.map(column => column.getBoundingClientRect().top);
			const bar = ${BOARD}.querySelector(".board-progress-bar").getBoundingClientRect();
			const done = ${BOARD}.querySelector(".board-progress-done").getBoundingClientRect();
			return {
				names: columns.map(column => column.querySelector(".board-column-name").textContent),
				sideBySide: tops.every(top => top === tops[0]),
				progress: Math.round(done.width / bar.width * 100),
				words: ${BOARD}.querySelector(".board-progress-words").textContent,
			};
		})()`);
		expect(board).toEqual({ names: ["No status", "Todo", "In progress", "In review", "Done"], sideBySide: true, progress: 25, words: "1 of 4 done" });
	}, 30_000);
	test("a Jira Board's columns are shaded panels with a status dot, at least 240px wide, and its cards are boxes apart from each other", async () => {
		// The test page applies no theme: the default one is added, as the app does before drawing.
		await page.evaluate(`(() => { const style = document.createElement("style"); style.textContent = ${JSON.stringify(themeStyleSheet(defaultThemeChoice()))}; document.head.append(style); })()`);
		await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, "board")`);
		await page.evaluate(`${STORE}.pickBoardTracker(${TIMBER}, "jira")`);
		// The test before set this repository's Timber settings to GitHub alone.
		await page.evaluate(`${ENGINE}.setTimberConfig(${TIMBER}, { default_tracker: "jira", jira: { site_url: "https://example.atlassian.net", board: 14 } })`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "sprint")`);
		await page.evaluate(`${STORE}.refreshBoard(${TIMBER})`);
		await page.until(`[...${BOARD}.querySelectorAll(".board-column-name")].map(name => name.textContent).join() === "To Do,Selected for Dev,In Progress,In Review,Done,Won't Do"`, "Jira's columns showed, one per status");
		const look = await page.evaluate<{ shaded: boolean; rounded: string; narrowest: number; dots: number; cardsBoxed: boolean; cardGap: number; initialsTinted: boolean }>(`(() => {
			const columns = [...${BOARD}.querySelectorAll(".board-column")];
			const behind = getComputedStyle(document.querySelector(".issues-board")).backgroundColor;
			const cards = [...columns[0].querySelectorAll(".issue-card")];
			const first = cards[0].getBoundingClientRect(), second = cards[1].getBoundingClientRect();
			const initials = getComputedStyle(${BOARD}.querySelector(".issue-card .person-initials")).backgroundColor;
			return {
				shaded: columns.every(column => getComputedStyle(column).backgroundColor !== behind && getComputedStyle(column).backgroundColor !== "rgba(0, 0, 0, 0)"),
				rounded: getComputedStyle(columns[0]).borderTopLeftRadius,
				narrowest: Math.round(Math.min(...columns.map(column => column.getBoundingClientRect().width))),
				dots: new Set(columns.map(column => getComputedStyle(column.querySelector(".board-column-dot")).backgroundColor)).size,
				cardsBoxed: cards.every(card => getComputedStyle(card).borderTopLeftRadius === "8px" && getComputedStyle(card).borderTopStyle === "solid"),
				cardGap: Math.round(second.top - first.bottom),
				initialsTinted: initials !== getComputedStyle(${BOARD}.querySelector(".issue-card")).backgroundColor,
			};
		})()`);
		expect(look).toEqual({ shaded: true, rounded: "10px", narrowest: Math.max(240, look.narrowest), dots: 3, cardsBoxed: true, cardGap: 8, initialsTinted: true });
		expect(look.narrowest).toBeGreaterThanOrEqual(240);
	}, 30_000);
});
