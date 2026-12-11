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
	`| ${WORDS.map((word, index) => (index === 0 ? "`readConfigurationFromEnvironment`" : index === 1 ? "https://example.com/a/long/path/that/must/not/break" : word)).join(" | ")} |`,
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

/** The pane that holds the rendered body: its width, and whether it stays inside the window without scrolling sideways. */
const HOST = (host: string) => `(() => {
	const host = ${host};
	const box = host.getBoundingClientRect();
	return { width: Math.round(box.width), still: host.scrollWidth <= host.clientWidth && box.right <= innerWidth + 0.5 };
})()`;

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

	const FILE_HOST = `document.querySelector(".file-viewer-rendered")`;

	async function openMarkdown(path: string, text: string, shown: string) {
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${ENGINE}.setWorktreeFile(feature.path, ${JSON.stringify(path)}, ${JSON.stringify(text)});
			${STORE}.openFile(feature.id, ${JSON.stringify(path)});
		})()`);
		await page.until(`${STORE}.getState().files[${STORE}.getState().shownDocs[${FEATURE}]]?.result?.path === ${JSON.stringify(path)}`, `${path} was read`);
		await page.until(shown, `${path} showed`);
	}

	for (const width of [1280, 800]) {
		test(`in the File tab at ${width} px wide, words stay whole, a wide table scrolls inside itself, a small one stays small, and the pane keeps its width`, async () => {
			await page.resize(width, 800);
			await openMarkdown(`plain-${width}.md`, "# Plain\n\nNo tables here.\n", `document.querySelector(".file-viewer-rendered h1")?.textContent === "Plain"`);
			const before = await page.evaluate<{ width: number; still: boolean }>(HOST(FILE_HOST));
			await openMarkdown(`tables-${width}.md`, MARKDOWN, `document.querySelectorAll(".file-viewer-rendered .markdown-table").length === 4`);
			expect(await page.evaluate(LAYOUT(`document.querySelector(".file-viewer-rendered .markdown-body")`))).toEqual(EXPECTED);
			expect(await page.evaluate(HOST(FILE_HOST))).toEqual({ width: before.width, still: true });
		}, 30_000);
	}

	async function open41(shown: string) {
		await page.evaluate(`${STORE}.closeIssueDetails(${TIMBER})`);
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardView(${TIMBER}, "list")`);
		await page.evaluate(`${STORE}.pickBoardList(${TIMBER}, "open")`);
		await page.until(`${TITLE_41} != null`, "#41 showed");
		await page.evaluate(`${TITLE_41}.setAttribute("data-test-title", "41")`);
		await page.click(`[data-test-title="41"]`);
		await page.until(shown, "the details showed");
	}

	test("in the issue details panel, the same tables lay out the same way, and the panel keeps its width", async () => {
		await page.resize(1280, 800);
		await open41(`${PANEL}?.querySelector(".markdown-body strong")?.textContent === "Create"`);
		const before = await page.evaluate<{ width: number; still: boolean }>(HOST(PANEL));
		expect(before.still).toBe(true);
		const details = await page.evaluate<{ details: { description: string } }>(`${ENGINE}.readIssueDetails({ repository: "/work/timber", tracker: "github", key: "41" })`);
		details.details.description = MARKDOWN;
		await page.evaluate(`${ENGINE}.setIssueDetails(${JSON.stringify(details)})`);
		try {
			await open41(`${PANEL}?.querySelectorAll(".markdown-table").length === 4`);
			expect(await page.evaluate(LAYOUT(`${PANEL}.querySelector(".markdown-body")`))).toEqual(EXPECTED);
			expect(await page.evaluate(HOST(PANEL))).toEqual({ width: before.width, still: true });
		} finally {
			await page.evaluate(`${ENGINE}.setIssueDetails(null)`);
		}
	}, 30_000);
});
