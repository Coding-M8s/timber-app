import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { HISTORY_PAGE } from "../src/shared/commit-history";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Changes view's commit graph in a real browser, over the mock engine
 * (issue 836): rows with lanes and badges, more read as the list scrolls, a
 * click opens a commit's files and a click on a file its diff in a commit's
 * diff tab, All and a branch from the trial sections change what is read,
 * and the window never scrolls. The store is tested without a window in
 * ./commit-graph-store.test.ts, and Git itself in ./commit-history.test.ts.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const ROWS = `document.querySelectorAll(".graph-row").length`;
const STILL = `document.scrollingElement.scrollHeight <= window.innerHeight && document.scrollingElement.scrollWidth <= window.innerWidth`;

describe.skipIf(browserPath === null || process.platform === "win32")("the commit graph in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1400, 900);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
		})()`);
		await page.until(`${ROWS} === ${HISTORY_PAGE}`, "the first page of commits showed");
		// The end of the read with a spinner makes the graph read its first page again: let that be over too.
		await page.until(`${STORE}.getState().operations.length === 0 && document.querySelector(".changes-spinner") === null`, "the first reads ended");
		await page.evaluate(`new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))`);
		await page.until(`document.querySelector('.graph-scroll[aria-busy="false"]') !== null`, "the graph read its first page again");
	}, 30_000);

	test("the rows show the lanes, the worktree's branch, its pull request, and who and when; scrolling reads the next page, and the window stays its height", async () => {
		const first = await page.evaluate<{ badges: string[]; who: string; lanes: number }>(`(() => {
			const row = document.querySelector(".graph-row");
			return { badges: [...row.querySelectorAll(".graph-badge")].map(badge => badge.className), who: row.querySelector(".graph-who").textContent, lanes: row.querySelectorAll(".graph-lanes circle").length };
		})()`);
		expect(first.badges).toContain("graph-badge branch current");
		expect(first.lanes).toBe(1);
		expect(first.who).toMatch(/ · \S+$/);
		expect(await page.evaluate<string>(`getComputedStyle(document.querySelector(".graph-scroll")).position`)).toBe("relative");
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
		const asked = await page.evaluate<number>(`${ENGINE}.historyRequests().length`);
		await page.evaluate(`(() => { const scroll = document.querySelector(".graph-scroll"); scroll.scrollTop = scroll.scrollHeight; })()`);
		await page.until(`${ROWS} > ${HISTORY_PAGE}`, "the next page showed");
		// The next page is read from the tips the first pinned, after the rows already shown.
		expect(await page.evaluate<unknown>(`${ENGINE}.historyRequests()[${asked}]`)).toMatchObject({ skip: HISTORY_PAGE, tips: expect.any(Array) });
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
	}, 30_000);

	test("a click on a commit lists its files, and a click on a file opens its diff in a commit's diff tab, with Next file", async () => {
		// The first row, by itself: a click at a point could land on another row while the list still lays out.
		await page.evaluate(`document.querySelector(".graph-row").click()`);
		await page.until(`document.querySelectorAll(".graph-file").length > 1`, "the commit's files showed");
		expect(await page.evaluate<boolean>(`document.querySelector(".graph-item").classList.contains("opened") && document.querySelector(".graph-row").getAttribute("aria-expanded") === "true"`)).toBe(true);
		const name = await page.evaluate<string>(`document.querySelector(".graph-file .change-file-name").textContent`);
		await page.click(".graph-file");
		await page.until(`document.querySelector(".commit-diff .diff-line.added") !== null`, "the commit's diff showed");
		expect(await page.evaluate<string>(`document.querySelector(".commit-diff .diff-path").textContent`)).toEndWith(name);
		await page.click(`.commit-diff button[aria-label="Next file"]`);
		await page.until(`!document.querySelector(".commit-diff .diff-path").textContent.endsWith(${JSON.stringify(name)})`, "Next file went on");
		await page.click(".commit-diff .diff-close");
		await page.until(`document.querySelector(".commit-diff") === null`, "the tab closed");
		// The graph is read-only: nothing was committed, staged, or written.
		expect(await page.evaluate<number>(`${ENGINE}.commits().length`)).toBe(0);
	}, 30_000);

	test("All reads every branch, and a branch from the trial sections shows that branch until cleared; folded, the graph reads nothing", async () => {
		await page.evaluate(`[...document.querySelectorAll(".graph-head .mode-option")].find(option => option.textContent === "All").click()`);
		await page.until(`${ENGINE}.historyRequests().at(-1).scope === "all"`, "All was read");
		await page.evaluate(`${STORE}.savePreferences({ changesTrialSections: true })`);
		await page.until(`document.querySelector(".trial-sections") !== null`, "the trial sections showed");
		await page.evaluate(`[...document.querySelectorAll(".trial-head .section-fold")].find(button => button.textContent === "Branches").click()`);
		await page.until(`document.querySelector(".trial-row") !== null`, "the branches showed");
		const branch = await page.evaluate<string>(`document.querySelector(".trial-row .trial-name").textContent`);
		await page.click(".trial-row");
		await page.until(`${ENGINE}.historyRequests().at(-1).ref === ${JSON.stringify(branch)}`, "the branch was read");
		expect(await page.evaluate<string>(`document.querySelector(".graph-ref-name").textContent`)).toBe(branch);
		await page.click(".graph-ref-clear");
		await page.until(`${ENGINE}.historyRequests().at(-1).scope === "branch"`, "This branch was read again");
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
		await page.evaluate(`document.querySelector(".graph-head .section-fold").click()`);
		await page.until(`document.querySelector(".graph-row") === null`, "the graph folded");
		const asked = await page.evaluate<number>(`${ENGINE}.historyRequests().length`);
		await page.evaluate(`${STORE}.reloadRepository(${STORE}.getState().repositories[0].path)`);
		await Bun.sleep(200);
		expect(await page.evaluate<number>(`${ENGINE}.historyRequests().length`)).toBe(asked);
	}, 30_000);

	test("in a short window the graph gives way to its heading, Review keeps its heading, and the window never scrolls", async () => {
		await page.resize(1400, 420);
		await page.until(`window.innerHeight === 420`, "the window was short");
		const boxes = await page.evaluate<{ graph: number; review: number; panel: number; files: number }>(`(() => {
			const box = selector => document.querySelector(selector).getBoundingClientRect();
			return { graph: box(".graph-head").bottom, review: box(".review-panel .review-head").bottom, panel: box(".changes-panel").bottom, files: box(".changes-panel-body").height };
		})()`);
		expect(boxes.graph).toBeLessThanOrEqual(boxes.panel);
		expect(boxes.review).toBeLessThanOrEqual(boxes.panel + 1);
		expect(boxes.files).toBeGreaterThanOrEqual(72);
		expect(await page.evaluate<boolean>(STILL)).toBe(true);
	}, 30_000);
});
