import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Tables in rendered Markdown (issue 744): cells wrap only between words, a
 * table wider than its pane scrolls sideways inside its own box, a small
 * table keeps its natural width, and text outside tables still wraps
 * anywhere. Checked in the File tab and in the issue details panel, which
 * share the styles. Layout needs a real browser, so this is skipped where
 * none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const FEATURE = `${STORE}.getState().repositories[0].worktrees[1].id`;
const BOARD = `document.querySelector(".issues-board")`;
const PANEL = `document.querySelector(".issue-details")`;
const TITLE_41 = `[...${BOARD}.querySelectorAll("[data-issue-url]")].find(title => title.dataset.issueUrl.endsWith("/issues/41"))`;

const WORDS = ["configuration", "repository", "environment", "description", "maintenance", "conversation", "translation", "performance", "notification", "relationship"];
const LONG_WORD = "x".repeat(400);
/** Four tables, in order: many columns, two short columns, long sentences, and each alignment; then a paragraph with one very long word. */
const MARKDOWN = [
	"# Tables",
	"",
	`| ${WORDS.join(" | ")} |`,
	`| ${WORDS.map(() => "---").join(" | ")} |`,
	`| ${WORDS.map((word, index) => (index === 0 ? "`readConfigurationFromEnvironment`" : word)).join(" | ")} |`,
	"",
	"| Key | Value |",
	"| --- | --- |",
	"| a | 1 |",
	"",
	"| Question | Answer |",
	"| --- | --- |",
	`| ${"Why does the table use the width it has when its cells hold long sentences of plain words? ".repeat(3)} | ${"Because a cell wraps between words and the table may grow to the width of the body. ".repeat(3)} |`,
	"",
	"| Left | Center | Right |",
	"| :-- | :-: | --: |",
	"| l | c | r |",
	"",
	LONG_WORD,
	"",
].join("\n");

/** How the tables and the paragraph in `root` lay out, and whether the window itself stays put. */
const LAYOUT = (root: string) => `(() => {
	const root = ${root};
	const wrappers = [...root.querySelectorAll(".markdown-table")];
	const [wide, compact, sentences, aligned] = wrappers;
	const rootBox = root.getBoundingClientRect();
	const brokenWords = [];
	for (const cell of wide.querySelectorAll("th, td")) {
		const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const range = document.createRange();
			range.selectNodeContents(node);
			if (range.getClientRects().length !== 1) brokenWords.push(node.textContent);
		}
	}
	const paragraph = [...root.querySelectorAll("p")].find(p => p.textContent === ${JSON.stringify(LONG_WORD)});
	const cell = wide.querySelector("td");
	return {
		tables: wrappers.length,
		wideScrolls: wide.scrollWidth > wide.clientWidth,
		wideInsideBody: wide.getBoundingClientRect().right <= rootBox.right + 0.5,
		brokenWords,
		compactIsCompact: compact.querySelector("table").getBoundingClientRect().width < compact.clientWidth / 2,
		sentencesFillWidth: sentences.querySelector("table").getBoundingClientRect().width >= sentences.clientWidth - 1,
		sentencesScroll: sentences.scrollWidth > sentences.clientWidth,
		padding: getComputedStyle(cell).padding,
		alignment: [...aligned.querySelectorAll("td")].map(td => getComputedStyle(td).textAlign),
		paragraphWraps: getComputedStyle(paragraph).overflowWrap === "anywhere" && paragraph.scrollWidth <= paragraph.clientWidth,
		windowStill: document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight === innerHeight,
	};
})()`;

const EXPECTED = {
	tables: 4,
	wideScrolls: true,
	wideInsideBody: true,
	brokenWords: [],
	compactIsCompact: true,
	sentencesFillWidth: true,
	sentencesScroll: false,
	padding: "6px 13px",
	alignment: ["left", "center", "right"],
	paragraphWraps: true,
	windowStill: true,
};

describe.skipIf(browserPath === null || process.platform === "win32")("tables in rendered Markdown", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1280, 800);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("in the File tab, words stay whole, a wide table scrolls inside itself, and a small one stays small", async () => {
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${ENGINE}.setWorktreeFile(feature.path, "tables.md", ${JSON.stringify(MARKDOWN)});
			${STORE}.openFile(feature.id, "tables.md");
		})()`);
		await page.until(`${STORE}.getState().files[${FEATURE}]?.result?.outcome === "read"`, "the file was read");
		await page.until(`document.querySelectorAll(".file-viewer-rendered .markdown-table").length === 4`, "the tables showed");
		expect(await page.evaluate(LAYOUT(`document.querySelector(".file-viewer-rendered .markdown-body")`))).toEqual(EXPECTED);
	}, 30_000);

	test("in the issue details panel, the same tables lay out the same way", async () => {
		const details = await page.evaluate<{ details: { description: string } }>(`${ENGINE}.readIssueDetails({ repository: "/work/timber", tracker: "github", key: "41" })`);
		details.details.description = MARKDOWN;
		await page.evaluate(`${ENGINE}.setIssueDetails(${JSON.stringify(details)})`);
		try {
			await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
			await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, "list")`);
			await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "open")`);
			await page.until(`${TITLE_41} != null`, "#41 showed");
			await page.evaluate(`${TITLE_41}.setAttribute("data-test-title", "41")`);
			await page.click(`[data-test-title="41"]`);
			await page.until(`${PANEL}?.querySelectorAll(".markdown-table").length === 4`, "the tables showed");
			expect(await page.evaluate(LAYOUT(`${PANEL}.querySelector(".issue-details-section .markdown-body") ?? ${PANEL}.querySelector(".markdown-body")`))).toEqual(EXPECTED);
		} finally {
			await page.evaluate(`${ENGINE}.setIssueDetails(null)`);
		}
	}, 30_000);
});
