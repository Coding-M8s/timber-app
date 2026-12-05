import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Moving an issue on the board (issue 631): every column is one status; a
 * card dragged over another column shows the command on it before the drop,
 * and the drop runs it; the keyboard does the same from the card's Move to
 * menu. Pointer
 * drags and focus need a real browser, so this is skipped where none is
 * installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const BOARD = `document.querySelector(".issues-board")`;
const column = (name: string) => `[...${BOARD}.querySelectorAll(".board-column")].find(one => one.querySelector(".board-column-name").textContent === ${JSON.stringify(name)})`;
const card = (key: string) => `[...${BOARD}.querySelectorAll(".issue-card")].find(one => one.querySelector(".issue-card-key").textContent === ${JSON.stringify(key)})`;
/** The keys of a column's cards, in order. */
const keysIn = (name: string) => `[...${column(name)}.querySelectorAll(".issue-card .issue-card-key")].map(key => key.textContent).join(" ")`;
const centerOf = (element: string) => `(() => { const box = ${element}.getBoundingClientRect(); return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + box.height / 2) }; })()`;
/** A point on the card's key, which keeps no press of its own. */
const grip = (key: string) => `(() => { const box = ${card(key)}.querySelector(".issue-card-key").getBoundingClientRect(); return { x: Math.round(box.left + 4), y: Math.round(box.top + box.height / 2) }; })()`;

describe.skipIf(browserPath === null || process.platform === "win32")("moving an issue on the board", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.evaluate(`${ENGINE}.setTimberConfig(${TIMBER}, { default_tracker: "github", github: { project: "example/5" }, jira: { site_url: "https://example.atlassian.net", board: 14 } })`);
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, "board")`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "sprint")`);
		await page.evaluate(`${STORE}.refreshBoard(${TIMBER})`);
		await page.until(`${BOARD}?.querySelectorAll(".board-column").length === 5`, "the Project's columns showed");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("a card dragged over a column shows that move's command there, and the drop runs it", async () => {
		expect(await page.evaluate<string>(keysIn("In progress"))).toBe("#41");
		// A card that can move looks it: a hand to grab it by, the Move to button only on hover or focus.
		expect(await page.evaluate<string>(`getComputedStyle(${card("#41")}).cursor`)).toBe("grab");
		expect(await page.evaluate<string>(`getComputedStyle(${card("#41")}.querySelector(".issue-card-move")).opacity`)).toBe("0");
		const from = await page.evaluate<{ x: number; y: number }>(grip("#41"));
		const to = await page.evaluate<{ x: number; y: number }>(centerOf(column("In review")));
		await page.dragTo(from, to);
		await page.until(`${column("In review")}.classList.contains("move") && ${column("In review")}.querySelector(".board-drop-command") != null`, "the column showed the command");
		expect(await page.evaluate<string>(`${column("In review")}.querySelector(".board-drop-command").textContent`))
			.toBe("timber __app-issue-update --tracker=github --status=In review --any-direction -- 41");
		expect(await page.evaluate<string>(`getComputedStyle(${card("#41")}).cursor`)).toBe("grabbing");
		// Only the column under the pointer shows a command.
		expect(await page.evaluate<number>(`${BOARD}.querySelectorAll(".board-drop-command").length`)).toBe(1);
		expect(await page.evaluate<boolean>(`${card("#41")}.classList.contains("dragging")`)).toBe(true);

		await page.release();
		await page.until(`${keysIn("In review")}.includes("#41")`, "the card moved");
		expect(await page.evaluate<unknown>(`${ENGINE}.issueMoves()`)).toEqual([
			{ repository: "/work/timber", key: "41", update: { tracker: "github", status: "In review", anyDirection: true } },
		]);
		await page.until(`${BOARD}.querySelector(".board-move-note")?.textContent === "Moved #41 to In review."`, "the board said so");
		// The board read again, and the list has it there.
		expect(await page.evaluate<string>(keysIn("In progress"))).toBe("");
		// The release did not open the issue's details, and a click right after is the person's own again.
		expect(await page.evaluate<unknown>(`${STORE}.getState().issueBoards[${TIMBER}].details`)).toBeNull();
		await page.clickAt(await page.evaluate<{ x: number; y: number }>(centerOf(`${card("#44")}.querySelector(".issue-card-move")`)));
		await page.until(`document.querySelector(".move-menu") != null`, "a click after the drop opened a Move to menu");
		await page.press("Escape");
		await page.until(`document.querySelector(".move-menu") == null`, "the menu closed");
	}, 30_000);

	test("a drop back on its own column moves nothing, and a click on the title still opens its details", async () => {
		const from = await page.evaluate<{ x: number; y: number }>(grip("#44"));
		const own = await page.evaluate<{ x: number; y: number }>(centerOf(column("In review")));
		await page.dragTo(from, { x: own.x, y: own.y + 20 });
		await page.until(`${column("In review")}.querySelector(".board-drop-hint.here")?.textContent === "#44 is here."`, "the column said the card is here");
		await page.release();
		await page.until(`${BOARD}.querySelector(".board-columns.dragging") == null`, "the drag ended");
		expect(await page.evaluate<number>(`${ENGINE}.issueMoves().length`)).toBe(1);

		await page.evaluate(`${card("#44")}.querySelector(".issue-card-title").click()`);
		await page.until(`${STORE}.getState().issueBoards[${TIMBER}].details?.target.key === "44"`, "the details opened");
		await page.evaluate(`${STORE}.closeIssueDetails(${TIMBER})`);
	}, 30_000);

	test("from the keyboard, a card's Move to menu shows each command and moves the issue, also backward", async () => {
		expect(await page.evaluate<string>(keysIn("Done"))).toBe("#7");
		await page.evaluate(`${card("#7")}.querySelector(".issue-card-move").focus()`);
		await page.press("Enter");
		await page.until(`document.activeElement?.getAttribute("role") === "menuitem"`, "the menu took the keyboard");
		const items = await page.evaluate<string[]>(`[...document.querySelectorAll(".move-menu [role=menuitem]")].map(item => item.querySelector(".move-menu-name").textContent + " | " + item.querySelector(".move-menu-command").textContent)`);
		expect(items).toEqual([
			"Todo | timber __app-issue-update --tracker=github --status=Todo --any-direction -- 7",
			"In progress | timber __app-issue-update --tracker=github --status=In progress --any-direction -- 7",
			"In review | timber __app-issue-update --tracker=github --status=In review --any-direction -- 7",
		]);
		await page.press("ArrowDown");
		expect(await page.evaluate<string>(`document.activeElement.querySelector(".move-menu-name").textContent`)).toBe("In progress");
		await page.press("Enter");
		await page.until(`${keysIn("In progress")}.includes("#7")`, "the card moved back");
		expect(await page.evaluate<boolean>(`document.activeElement === ${card("#7")}.querySelector(".issue-card-move")`)).toBe(true);
		expect(await page.evaluate<unknown>(`${ENGINE}.issueMoves()[1]`)).toEqual({ repository: "/work/timber", key: "7", update: { tracker: "github", status: "In progress", anyDirection: true } });

		// Escape closes the menu and gives the keyboard back to the button.
		await page.press("Enter");
		await page.until(`document.querySelector(".move-menu") != null`, "the menu opened again");
		await page.press("Escape");
		await page.until(`document.querySelector(".move-menu") == null`, "the menu closed");
		expect(await page.evaluate<boolean>(`document.activeElement === ${card("#7")}.querySelector(".issue-card-move")`)).toBe(true);
	}, 30_000);

	test("a move Timber refuses puts the card back and says Timber's reason", async () => {
		await page.evaluate(`${ENGINE}.setMoveResult({ outcome: "failed", reason: "forbidden", message: "timber __app-issue-update failed: The login may not change the Project.", detail: null })`);
		// The keyboard's move scrolled the Board to the right: the card and its target come back into view.
		await page.evaluate(`${BOARD}.querySelector(".board-columns").scrollLeft = 0`);
		const from = await page.evaluate<{ x: number; y: number }>(grip("#42"));
		const to = await page.evaluate<{ x: number; y: number }>(centerOf(column("Todo")));
		await page.dragTo(from, to);
		await page.until(`${column("Todo")}.classList.contains("move")`, "the column took the drag");
		await page.release();
		await page.until(`${BOARD}.querySelector(".board-move-note.failed") != null`, "the board said why");
		expect(await page.evaluate<string>(`${BOARD}.querySelector(".board-move-note").textContent`)).toBe("#42 was not moved to Todo. timber __app-issue-update failed: The login may not change the Project.");
		expect(await page.evaluate<string>(`${BOARD}.querySelector(".board-move-note").getAttribute("role")`)).toBe("alert");
		expect(await page.evaluate<string>(keysIn("No status"))).toBe("#42");
		expect(await page.evaluate<string>(keysIn("Todo"))).toBe("");
		await page.evaluate(`${ENGINE}.setMoveResult(null)`);
	}, 30_000);

	test("on Jira, every status is a column: a drop on one moves the card there; a column it cannot go to says why, on the drop too", async () => {
		await page.evaluate(`${STORE}.pickBoardTracker(${TIMBER}, "jira")`);
		await page.until(`${column("In Progress")}?.textContent.includes("TIM-80")`, "the Jira sprint showed");
		expect(await page.evaluate<string[]>(`[...${BOARD}.querySelectorAll(".board-column-name")].map(name => name.textContent)`))
			.toEqual(["To Do", "Selected for Dev", "In Progress", "In Review", "Done", "Won't Do"]);
		await page.evaluate(`${BOARD}.querySelector(".board-columns").scrollLeft = 0`);
		const from = await page.evaluate<{ x: number; y: number }>(grip("TIM-91"));
		await page.dragTo(from, await page.evaluate<{ x: number; y: number }>(centerOf(column("In Review"))));
		await page.until(`${column("In Review")}.querySelector(".board-drop-command")?.textContent === "timber __app-issue-update --tracker=jira --status=In Review --any-direction -- TIM-91"`, "the column showed its command");
		expect(await page.evaluate<number>(`${BOARD}.querySelectorAll(".board-drop-hint").length`)).toBe(1);
		await page.release();
		await page.until(`${keysIn("In Review")}.includes("TIM-91")`, "the card moved");
		expect(await page.evaluate<unknown>(`${ENGINE}.issueMoves().at(-1)`)).toEqual({ repository: "/work/timber", key: "TIM-91", update: { tracker: "jira", status: "In Review", anyDirection: true } });

		// Jira's workflow offers TIM-80 no way to To Do: its column says so, and so does a drop there, which runs nothing.
		await page.evaluate(`${ENGINE}.setIssueStatuses({ ok: true, outcome: "found", statuses: [{ name: "In Review", category: "in-progress" }, { name: "Done", category: "closed" }] })`);
		await page.evaluate(`${BOARD}.querySelector(".board-columns").scrollLeft = 0`);
		const moves = await page.evaluate<number>(`${ENGINE}.issueMoves().length`);
		await page.dragTo(await page.evaluate<{ x: number; y: number }>(grip("TIM-80")), await page.evaluate<{ x: number; y: number }>(centerOf(column("To Do"))));
		await page.until(`${column("To Do")}.querySelector(".board-drop-hint.why")?.textContent === "Jira offers no move from In Progress to To Do for TIM-80."`, "the column said why");
		await page.release();
		await page.until(`${BOARD}.querySelector(".board-move-note.failed")?.textContent === "Jira offers no move from In Progress to To Do for TIM-80."`, "the drop said why");
		expect(await page.evaluate<number>(`${ENGINE}.issueMoves().length`)).toBe(moves);
		expect(await page.evaluate<string>(keysIn("In Progress"))).toContain("TIM-80");
		await page.evaluate(`${ENGINE}.setIssueStatuses(null)`);
	}, 30_000);

	test("an older Timber's limits are drawn: forward-only shows a move back disabled with why, and one without the command says what it needs", async () => {
		// A fresh window, whose first read of which moves Timber makes finds an older Timber.
		const older = await openSidebarPage();
		try {
			await older.evaluate(`${ENGINE}.setMoveSupport("forward-only")`);
			await older.evaluate(`(async () => { ${STORE}.openBoard(${TIMBER}); ${STORE}.pickBoardView(${TIMBER}, "board"); await ${STORE}.pickBoardTracker(${TIMBER}, "jira"); await ${STORE}.pickBoardList(${TIMBER}, "sprint"); })()`);
			await older.until(`${card("TIM-70")} != null`, "the Jira sprint showed");
			await older.evaluate(`${card("TIM-70")}.querySelector(".issue-card-move").click()`);
			await older.until(`document.querySelectorAll(".move-menu [role=menuitem]").length === 5`, "the menu listed the statuses");
			const items = await older.evaluate<string[]>(`[...document.querySelectorAll(".move-menu [role=menuitem]")].map(item => item.getAttribute("aria-disabled") + " " + item.textContent)`);
			const why = "This Timber moves an issue only forward, so a move back to an earlier status needs a Timber built from its main branch.";
			// Done to Won't Do stays done, so it is no move back, but the mock's workflow offers no way there.
			expect(items).toEqual([`true To Do${why}`, `true Selected for Dev${why}`, `true In Progress${why}`, `true In Review${why}`, "true Won't DoJira offers no move from Done to Won't Do for TIM-70."]);
			await older.press("Escape");
			await older.until(`document.querySelector(".move-menu") == null`, "the menu closed");

			// Refresh forgets an older Timber's answer, so one without the command is noticed.
			await older.evaluate(`${ENGINE}.setMoveSupport("unsupported")`);
			await older.evaluate(`${STORE}.refreshBoard(${TIMBER})`);
			// The read again after it finds the Timber without the command.
			await older.until(`${STORE}.getState().issueBoards[${TIMBER}].moveSupport?.support === "unsupported"`, "the board read the Timber again");
			await older.evaluate(`${card("TIM-91")}.querySelector(".issue-card-move").click()`);
			await older.until(`document.querySelector(".move-menu-note")?.textContent === "This Timber has no timber __app-issue-update, so the board cannot move issues. Timber 0.3.0 or newer can."`, "the menu said what Timber needs");
			expect(await older.evaluate<number>(`document.querySelectorAll(".move-menu [role=menuitem]").length`)).toBe(0);
		} finally {
			await older.close();
		}
	}, 60_000);
});
