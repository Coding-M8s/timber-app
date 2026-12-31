import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Issues for every repository (issue 1655) in a real browser, over the mock
 * engine: one row above the sidebar's filter, also with Orchestration off,
 * opens the dashboard, where a failed read shows on its repository's card and
 * only the panel scrolls; an issue opens with its details, and a tab opens a
 * board, by keyboard too. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = "/work/timber";
const ROW = ".sidebar-global .global-row:has(.issues-row-icon)";
const tabNamed = (name: string) => `[...document.querySelectorAll(".global-tab")].find(tab => tab.querySelector(".global-tab-name").textContent === ${JSON.stringify(name)})`;
const cardNamed = (name: string) => `document.querySelector('.repository-card[aria-label="${name}"]')`;

describe.skipIf(browserPath === null || process.platform === "win32")("the Issues dashboard in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(900, 320);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("one row sits above the filter, with Orchestration off too, and counts nothing until the dashboard is read", async () => {
		expect(await page.evaluate<boolean>(`document.querySelectorAll(".global-row").length === 1 && document.querySelector(".global-row").getBoundingClientRect().bottom <= document.querySelector(".sidebar-tools").getBoundingClientRect().top`)).toBe(true);
		expect(await page.evaluate<boolean>(`document.querySelector(".global-count") === null && document.querySelector(".issues-row-sprint") === null`)).toBe(true);
	});

	test("a failed read shows on its card while the others load, and only the cards scroll", async () => {
		await page.evaluate(`(() => {
			const engine = ${ENGINE};
			const list = engine.listIssues.bind(engine);
			engine.listIssues = request => request.repository === "/work/api-server" ? Promise.reject(new Error("the read broke")) : list(request);
		})()`);
		await page.click(ROW);
		await page.until(`${cardNamed("timber")}?.querySelector(".dashboard-issue") !== null`, "timber's issues");
		await page.until(`${cardNamed("api-server")}?.textContent.includes("the read broke")`, "the failure on api-server's card");
		await page.until(`document.querySelector(".global-count")?.textContent.endsWith("+")`, "a count that says it is not complete");
		expect(await page.evaluate<string | null>(`document.querySelector(${JSON.stringify(ROW)}).getAttribute("aria-current")`)).toBe("true");
		expect(await page.evaluate<{ page: number; scrolls: boolean; position: string }>(`(() => {
			const body = document.querySelector(".orchestration-groups");
			return { page: document.documentElement.scrollHeight, scrolls: body.scrollHeight > body.clientHeight, position: getComputedStyle(body).position };
		})()`)).toEqual({ page: 320, scrolls: true, position: "relative" });
	});

	test("an issue opens by keyboard on its repository's board with its details, the keyboard on their title", async () => {
		await page.evaluate(`${cardNamed("timber")}.querySelector(".dashboard-issue").focus()`);
		const title = await page.evaluate<string>(`document.activeElement.querySelector(".dashboard-row-title").textContent`);
		await page.press("Enter");
		await page.until(`document.activeElement?.classList.contains("issue-details-title") && document.activeElement.textContent.includes(${JSON.stringify(title)})`, "the details, with the keyboard on the title");
		expect(await page.evaluate<boolean>(`${tabNamed("timber")}.getAttribute("aria-pressed") === "true" && document.querySelector(".issues-board") !== null`)).toBe(true);
		expect(await page.evaluate<number>(`document.documentElement.scrollHeight`)).toBe(320);
	});

	test("closing an issue the board's list leaves out puts the keyboard on the board's tab", async () => {
		// The board shows the current sprint; this is an open issue outside it.
		await page.evaluate(`(() => {
			const board = ${STORE}.getState().issueBoards[${JSON.stringify(TIMBER)}];
			const listed = new Set(board.good["github sprint"].result.issues.map(issue => issue.url));
			const left = board.good["github open"].result.issues.find(issue => !listed.has(issue.url));
			${STORE}.openIssue(${JSON.stringify(TIMBER)}, { tracker: left.tracker, key: left.key, url: left.url, title: left.title });
		})()`);
		await page.until(`document.querySelector(".issue-details-title") !== null`, "the details");
		await page.evaluate(`document.querySelector(".issue-details-title").closest("aside, [id]").querySelector('button[aria-label^="Close"]').focus()`);
		await page.press("Enter");
		await page.until(`document.querySelector(".issue-details-title") === null && document.activeElement === ${tabNamed("timber")}`, "the keyboard on timber's tab");
	});

	test("a repository added while the dashboard shows is read, and a GitHub issue of another repository opens in the browser", async () => {
		await page.evaluate(`${tabNamed("Dashboard")}.click()`);
		await page.evaluate(`(() => {
			const engine = ${ENGINE};
			window.timberOpened = [];
			engine.openLink = async url => (window.timberOpened.push(url), { ok: true });
			const list = engine.listIssues.bind(engine);
			engine.listIssues = async request => {
				const result = await list(request);
				if (request.repository !== ${JSON.stringify(TIMBER)} || result.outcome !== "found") return result;
				return { ...result, issues: result.issues.map((issue, index) => index === 0 ? { ...issue, url: "https://github.com/elsewhere/other/issues/1" } : issue) };
			};
		})()`);
		// Added from elsewhere, as by a phone: the window's own Add repository leaves the dashboard.
		await page.evaluate(`${ENGINE}.addRepository()`);
		await page.until(`${cardNamed("docs-site")}?.querySelector(".dashboard-issue") != null`, "a card for the new repository, read");
		await page.until(`document.querySelector('.issues-screen button[title^="Read every"]')?.disabled === false`, "the first reads done");
		await page.evaluate(`${STORE}.readIssues()`);
		await page.until(`document.querySelector('.issues-screen button[title^="Read every"]')?.disabled === false`, "the reads done");
		await page.evaluate(`${cardNamed("timber")}.querySelector(".dashboard-issue").click()`);
		await page.until(`window.timberOpened.includes("https://github.com/elsewhere/other/issues/1")`, "the issue opened in the browser");
		expect(await page.evaluate<boolean>(`document.querySelector(".issues-board") === null`)).toBe(true);
	});

	test("Open board takes the keyboard to its tab, and the Dashboard tab goes back", async () => {
		await page.evaluate(`${STORE}.closeIssueDetails(${JSON.stringify(TIMBER)})`);
		await page.evaluate(`${tabNamed("Dashboard")}.focus()`);
		await page.press("Enter");
		await page.until(`${cardNamed("timber")} !== null`, "the dashboard again");
		await page.evaluate(`${cardNamed("timber")}.querySelector(".repository-card-head").focus()`);
		await page.press("Enter");
		await page.until(`document.querySelector(".issues-board") !== null && document.activeElement === ${tabNamed("timber")}`, "the keyboard on timber's tab");
	});
});
