import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The issues board's details panel (issue 632): a title opens the issue's
 * details beside the board, and a comment is posted from it with the
 * command shown first. Layout, focus, and typing need a real browser, so
 * this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const BOARD = `document.querySelector(".issues-board")`;
const PANEL = `document.querySelector(".issue-details")`;
const TITLE_41 = `[...${BOARD}.querySelectorAll("[data-issue-url]")].find(title => title.dataset.issueUrl.endsWith("/issues/41"))`;

describe.skipIf(browserPath === null || process.platform === "win32")("the issues board's details panel", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	async function openOn41(view: "list" | "board") {
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, ${JSON.stringify(view)})`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "open")`);
		await page.until(`${TITLE_41} != null`, "#41 showed");
		await page.evaluate(`${TITLE_41}.setAttribute("data-test-title", "41")`);
		await page.click(`[data-test-title="41"]`);
		await page.until(`${PANEL}?.querySelector(".issue-comment") != null`, "the details were read");
		await page.until(`document.activeElement === ${PANEL}.querySelector(".issue-details-title")`, "the panel's title took the keyboard");
	}

	test("a title opens the details beside the board, in the mock's order, with the keyboard on its title", async () => {
		await openOn41("list");
		const panel = await page.evaluate<Record<string, unknown>>(`(() => {
			const panel = ${PANEL};
			const body = ${BOARD}.querySelector(".board-body").getBoundingClientRect();
			const box = panel.getBoundingClientRect();
			const order = [".issue-details-title", ".issue-details-actions", ".issue-details-section", ".issue-details-chips", ".issue-comments", ".issue-comment-box"]
				.map(selector => panel.querySelector(selector).getBoundingClientRect().top);
			return {
				name: panel.getAttribute("aria-label"),
				beside: Math.round(box.left) >= Math.round(body.right) && Math.round(box.top) === Math.round(body.top),
				inWindow: box.right <= window.innerWidth,
				inOrder: order.every((top, index) => index === 0 || top > order[index - 1]),
				focused: document.activeElement === panel.querySelector(".issue-details-title"),
				title: panel.querySelector(".issue-details-title").textContent,
				expanded: ${TITLE_41}.getAttribute("aria-expanded"),
				rowShown: ${TITLE_41}.closest(".issue-row").classList.contains("shown"),
				description: panel.querySelector(".markdown-body strong")?.textContent,
				chips: [...panel.querySelectorAll(".issue-details-chip")].map(chip => chip.textContent),
				labels: panel.querySelectorAll(".issue-details-chips .label-chip").length > 0,
				authors: [...panel.querySelectorAll(".issue-comment-author")].map(author => author.textContent),
				command: panel.querySelector(".issue-comment-command").textContent,
				comment: panel.querySelector(".issue-comment-box button[type=submit]").disabled,
			};
		})()`);
		expect(panel).toEqual({
			name: "Details of #41", beside: true, inWindow: true, inOrder: true, focused: true,
			title: "Look up GitHub issues by number", expanded: "true", rowShown: true, description: "Create",
			chips: ["Status: Open", "Assignee: OSocto-sam", "Priority: No priority", "Milestone: v0.3"], labels: true,
			authors: ["jo-park", "octo-sam"],
			command: "Comment runs timber __app-issue-update --tracker=github --comment=<comment> -- 41",
			comment: true,
		});
	}, 30_000);

	test("posting a comment runs the update once, with the tracker, and the comment shows after the read again", async () => {
		await openOn41("board");
		await page.click(".issue-comment-input");
		await page.type("Ready for review");
		await page.until(`!${PANEL}.querySelector(".issue-comment-box button[type=submit]").disabled`, "Comment turned on");
		await page.click(".issue-comment-box button[type=submit]");
		await page.until(`[...${PANEL}.querySelectorAll(".issue-comment .markdown-body")].some(body => body.textContent === "Ready for review")`, "the comment showed");
		const after = await page.evaluate<{ box: string; outcome: string; calls: unknown[] }>(`({
			box: ${PANEL}.querySelector(".issue-comment-input").value,
			outcome: ${PANEL}.querySelector(".issue-comment-outcome").textContent,
			calls: ${ENGINE}.botCalls().filter(call => call.method === "updateIssue").map(call => call.args),
		})`);
		expect(after).toEqual({ box: "", outcome: "Comment posted.", calls: [["41", { tracker: "github", comment: "Ready for review" }]] });
	}, 30_000);

	test("a comment that may not have been posted keeps its draft and says to check first", async () => {
		await openOn41("list");
		await page.evaluate(`${ENGINE}.setIssueUpdates({ outcome: "failed", reason: "stopped", message: "Timber was stopped before it finished.", detail: null })`);
		await page.click(".issue-comment-input");
		await page.type("Second look");
		await page.click(".issue-comment-box button[type=submit]");
		await page.until(`${PANEL}.querySelector(".issue-comment-outcome.failed") != null`, "the failure showed");
		expect(await page.evaluate<[string, string]>(`[${PANEL}.querySelector(".issue-comment-input").value, ${PANEL}.querySelector(".issue-comment-outcome").textContent]`))
			.toEqual(["Second look", "Timber was stopped before it finished. It may have been posted: check the comments before posting it again."]);
		await page.evaluate(`${ENGINE}.setIssueUpdates(null)`);
	}, 30_000);

	test("a panel taller than a short window scrolls inside itself: the window never scrolls, its hidden labels included", async () => {
		const [width, height] = await page.evaluate<[number, number]>("[innerWidth, innerHeight]");
		await page.resize(1270, 480);
		try {
			await openOn41("board");
			const sizes = await page.evaluate<{ page: number; window: number; panel: boolean }>(`({
				page: document.documentElement.scrollHeight, window: innerHeight,
				panel: ${PANEL}.scrollHeight > ${PANEL}.clientHeight,
			})`);
			expect(sizes).toEqual({ page: 480, window: 480, panel: true });
		} finally {
			await page.resize(width, height);
		}
	}, 30_000);

	test("Escape closes the panel and gives the keyboard back to the title", async () => {
		await openOn41("list");
		await page.press("Escape");
		await page.until(`${PANEL} == null`, "the panel closed");
		expect(await page.evaluate<[boolean, string]>(`[document.activeElement === ${TITLE_41}, ${TITLE_41}.getAttribute("aria-expanded")]`)).toEqual([true, "false"]);
	}, 30_000);

	test("a Timber without --details keeps what the board knows and says what the panel needs, with no comment box", async () => {
		await page.evaluate(`${STORE}.closeIssueDetails(${TIMBER})`);
		await page.evaluate(`${ENGINE}.setDetailsOption(false)`);
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, "list")`);
		await page.until(`${TITLE_41} != null`, "#41 showed");
		await page.evaluate(`${TITLE_41}.click()`);
		await page.until(`${PANEL}?.querySelector(".issue-details-failure") != null`, "the panel said why");
		const shown = await page.evaluate<{ failure: string; title: string; chips: number; box: boolean }>(`({
			failure: ${PANEL}.querySelector(".issue-details-failure").textContent,
			title: ${PANEL}.querySelector(".issue-details-title").textContent,
			chips: ${PANEL}.querySelectorAll(".issue-details-chip").length,
			box: ${PANEL}.querySelector(".issue-comment-box") != null,
		})`);
		expect(shown).toEqual({
			failure: "This Timber has no timber __app-issue --details. An issue's details need a Timber built from its main branch.",
			title: "Look up GitHub issues by number", chips: 4, box: false,
		});
		await page.evaluate(`${ENGINE}.setDetailsOption(true)`);
		await page.evaluate(`${STORE}.closeIssueDetails(${TIMBER})`);
	}, 30_000);
});
