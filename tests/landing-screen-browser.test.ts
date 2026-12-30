import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { applyLandingSample, landingSampleRepository } from "../src/mainview/engine/mock-landing-sample";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Landing screen (issue 1538) in a real browser, over the mock engine's
 * sample landing: the window keeps its height in Pick, Run, Review and
 * Approve, in List and in Cards, the arrow keys move among a card's squares,
 * the one grid has rows of ten, and no two states of a legend differ by color alone. Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = landingSampleRepository.path;
const ROW = `[data-repository="${REPOSITORY}"] .landing-row`;
const SCREEN = "main.landing";
const button = (label: string) => `[...document.querySelectorAll("${SCREEN} button")].find(button => button.textContent.startsWith(${JSON.stringify(label)}))`;

describe.skipIf(browserPath === null || process.platform === "win32")("the Landing screen in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 560);
		const calls: [string, unknown[]][] = [];
		applyLandingSample({
			setLandingConflicts: (...args) => void calls.push(["setLandingConflicts", args]),
			breakLanding: (...args) => void calls.push(["breakLanding", args]),
		});
		await page.evaluate(`(async () => {
			${ENGINE}.setRepositories([${JSON.stringify(landingSampleRepository)}]);
			for (const [name, args] of ${JSON.stringify(calls)}) ${ENGINE}[name](...args);
			await ${STORE}.savePreferences({ showLanding: true });
			await ${STORE}.refresh();
		})()`);
		await page.until(`document.querySelector(${JSON.stringify(ROW)}) !== null`, "the Landing row");
		await page.click(ROW);
		await page.until(`document.querySelector("${SCREEN}") !== null`, "the screen");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** The page is the window's height and every column that scrolls is positioned, in List and then in Cards. */
	async function keepsHeight(): Promise<void> {
		for (const view of ["cards", "list"]) {
			await page.evaluate(`${STORE}.savePreferences({ landingView: "${view}" })`);
			await page.until(`(document.querySelector("${SCREEN} .landing-flow") !== null) === ${view === "cards"}`, `the ${view} view`);
			expect(await page.evaluate<unknown>(`({
				page: document.documentElement.scrollHeight, window: innerHeight,
				loose: [...document.querySelectorAll("${SCREEN} .landing-column")].filter(column => getComputedStyle(column).position !== "relative").length,
			})`)).toEqual({ page: 560, window: 560, loose: 0 });
		}
	}

	/** No two states of the legend in Cards differ by color alone. */
	async function statesDiffer(): Promise<void> {
		await page.evaluate(`${STORE}.savePreferences({ landingView: "cards" })`);
		await page.until(`document.querySelector("${SCREEN} .landing-legend") !== null`, "the legend");
		const shapes = await page.evaluate<string[]>(`[...document.querySelectorAll("${SCREEN} .landing-legend .landing-square")].map(square => {
			const style = getComputedStyle(square);
			return [square.querySelector(".status-glyph").innerHTML, style.borderTopStyle, style.borderTopWidth, style.borderTopLeftRadius].join("|");
		})`);
		expect(shapes.length).toBeGreaterThan(1);
		expect(new Set(shapes).size).toBe(shapes.length);
	}

	test("Pick keeps the window's height, and no two states differ by color alone", async () => {
		await page.evaluate(`for (const box of document.querySelectorAll("${SCREEN} .landing-list input:not(:checked)")) box.click()`);
		await page.until(`${button("Land ")}?.disabled === false`, "the plan");
		await statesDiffer();
		await keepsHeight();
	}, 30_000);

	test("the arrow keys move among the squares, and the line tells the focused one", async () => {
		await page.evaluate(`${STORE}.savePreferences({ landingView: "cards" })`);
		const first = `${SCREEN} .landing-squares .landing-square`;
		await page.until(`document.querySelector('${first}') !== null`, "the squares");
		await page.evaluate(`document.querySelector('${first}').focus()`);
		await page.press("ArrowRight");
		await page.press("ArrowDown");
		const at = await page.evaluate<{ row: number; index: number; stops: number; line: string; label: string }>(`(() => {
			const squares = [...document.querySelectorAll('${first}')];
			return { row: squares.filter(square => square.offsetTop === squares[0].offsetTop).length, index: squares.indexOf(document.activeElement), stops: squares.filter(square => square.tabIndex === 0).length, line: document.querySelector("${SCREEN} .landing-line strong")?.textContent ?? "", label: document.activeElement.getAttribute("aria-label") };
		})()`);
		expect(at.row).toBe(10);
		expect(at.index).toBe(11);
		expect(at.stops).toBe(1);
		expect(at.label).toContain(at.line.replace(/^\d+\. /, ""));
		await page.evaluate(`${STORE}.savePreferences({ landingView: "list" })`);
	}, 30_000);

	test("Run keeps the window's height, and no two states differ by color alone", async () => {
		await page.evaluate(`${ENGINE}.holdLanding(true)`);
		await page.until(`${button("Land ")}?.disabled === false`, "the plan");
		await page.evaluate(`${button("Land ")}.click()`);
		await page.until(`${button("Stop")} !== undefined`, "the run");
		await page.evaluate(`(async () => { for (let stage = 0; stage < 4; stage++) await ${ENGINE}.stepLanding("${REPOSITORY}"); })()`);
		await keepsHeight();
		await statesDiffer();
		await page.evaluate(`${ENGINE}.holdLanding(false)`);
		await page.until(`${button("Review")} !== undefined`, "the check passed");
	}, 60_000);

	test("Review and Approve keep the window's height", async () => {
		await page.evaluate(`${button("Review")}.click()`);
		await page.until(`document.querySelectorAll("${SCREEN} .landing-diff .diff-line").length > 0`, "the two sides and the result");
		expect(await page.evaluate<number>(`document.querySelectorAll("${SCREEN} .landing-diff").length`)).toBe(3);
		await keepsHeight();
		await page.evaluate(`${button("Approve ")}.click()`);
		await page.until(`document.querySelector("${SCREEN} .landing-command") !== null`, "the pull request's command");
		await keepsHeight();
		await page.evaluate(`${button("Approve ")}.click()`);
		await page.until(`${button("Open pull request")} !== undefined`, "the pull request");
		await keepsHeight();
	}, 60_000);

	test("a narrow window scrolls the columns together, never the page", async () => {
		await page.resize(800, 560);
		await keepsHeight();
	}, 30_000);
});
