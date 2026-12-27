import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The scorecard (issue 1248) in a real browser, over the mock engine: it
 * opens from the Orchestration board, only its body scrolls, the period
 * narrows it, Clear asks once more and empties it, and Back returns to the
 * board. Skipped where no browser is installed.
 */
const STORE = "window.timberTestStore";
const REPOSITORY = "/work/timber";
const BUTTON = (name: string) => `[...document.querySelectorAll(".orchestration-board button")].find(button => button.textContent === ${JSON.stringify(name)})`;
const ROWS = `document.querySelectorAll(".scorecard-row").length`;

describe.skipIf(browserPath === null || process.platform === "win32")("the scorecard in a real browser", () => {
	let page: BrowserPage;

	const press = async (name: string) => {
		await page.evaluate(`${BUTTON(name)}.setAttribute("data-under-test", "")`);
		await page.click("[data-under-test]");
		await page.evaluate(`document.querySelector("[data-under-test]")?.removeAttribute("data-under-test")`);
	};

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(900, 360);
		await page.evaluate(`${STORE}.savePreferences({ showOrchestration: true })`);
		await page.evaluate(`${STORE}.openOrchestration(${JSON.stringify(REPOSITORY)})`);
		await page.until(`document.querySelector(".orchestration-board") !== null`, "the board");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("opens from the board, and only its body scrolls", async () => {
		await press("Scorecard");
		await page.until(`${ROWS} > 0`, "the rows");
		for (const summary of [0, 1]) await page.evaluate(`document.querySelectorAll(".scorecard-row details")[${summary}]?.setAttribute("open", "")`);
		const sizes = await page.evaluate<{ page: number; window: number; scrolls: boolean; position: string }>(`({
			page: document.documentElement.scrollHeight, window: innerHeight,
			scrolls: document.querySelector(".scorecard-body").scrollHeight > document.querySelector(".scorecard-body").clientHeight,
			position: getComputedStyle(document.querySelector(".scorecard-body")).position,
		})`);
		expect(sizes).toEqual({ page: 360, window: 360, scrolls: true, position: "relative" });
	});

	test("the period narrows what is counted", async () => {
		const pulls = `document.querySelectorAll(".scorecard-pulls li").length`;
		const month = await page.evaluate<number>(pulls);
		await page.evaluate(`(() => {
			const select = document.querySelector(".scorecard-period select");
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, "all");
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await page.until(`${pulls} > ${month}`, "older pull requests under All time");
	});

	test("Clear asks once more, then empties the record, and Back returns to the board", async () => {
		await page.evaluate(`${BUTTON("Clear record")}.scrollIntoView()`);
		await press("Clear record");
		expect(await page.evaluate<number>(ROWS)).toBeGreaterThan(0);
		await page.evaluate(`${BUTTON("Clear")}.scrollIntoView()`);
		await press("Clear");
		await page.until(`${ROWS} === 0 && document.querySelector(".scorecard-empty") !== null`, "an empty scorecard");
		await press("Back to the board");
		await page.until(`document.querySelector(".orchestration-groups") !== null`, "the board's groups");
	});
});
