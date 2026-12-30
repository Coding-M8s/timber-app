import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { applyLandingSample, landingSampleRepository } from "../src/mainview/engine/mock-landing-sample";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The Landing screen (issue 1538) in a real browser, over the mock engine's
 * sample landing: the window keeps its height in Pick, Run, Review and
 * Approve, in List and in Cards, the arrow keys move among the tiles by the
 * rows the layout has, no two states of a legend differ by color alone, twenty
 * branches fit without scrolling, on Review too, a long name is cut, and no
 * panel scrolls inside another that does. Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const LONG = "feat/keyboard-hints-for-every-button-of-the-toolbar-and-the-sidebar";
// The sample with nine more finished worktrees: twenty that can land.
const MORE = ["fix/empty-group", "feat/arena-presets", "feat/fetch-all", "fix/long-titles", "feat/sort-by-activity", "fix/focus-after-close", LONG, "feat/copy-branch-name", "docs/landing-guide"];
const clean = landingSampleRepository.worktrees[1]!;
const repository = {
	...landingSampleRepository,
	worktrees: [...landingSampleRepository.worktrees, ...MORE.map(branch => {
		const path = `${landingSampleRepository.path}-worktrees/${branch.replaceAll("/", "-")}`;
		return { ...clean, branch, path, canonicalPath: path, id: `landing-sample:${branch}` };
	})],
};
const REPOSITORY = landingSampleRepository.path;
const ROW = `[data-repository="${REPOSITORY}"] .landing-row`;
const SCREEN = "main.landing";
const button = (label: string) => `[...document.querySelectorAll("${SCREEN} button")].find(button => button.textContent.startsWith(${JSON.stringify(label)}))`;

describe.skipIf(browserPath === null || process.platform === "win32")("the Mass-merge screen in a real browser", () => {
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
			${ENGINE}.setRepositories([${JSON.stringify(repository)}]);
			for (const [name, args] of ${JSON.stringify(calls)}) ${ENGINE}[name](...args);
			await ${STORE}.savePreferences({ showLanding: true });
			await ${STORE}.refresh();
		})()`);
		await page.until(`document.querySelector(${JSON.stringify(ROW)}) !== null`, "the Mass-merge row");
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

	/** No part of the screen that scrolls up and down sits in another that does, in Cards and List, at three window sizes. The description's field keeps its own. */
	async function oneScrollbar(): Promise<void> {
		for (const [width, height] of [[1440, 900], [760, 900], [1100, 560]] as const) {
			await page.resize(width, height);
			await page.until(`innerWidth === ${width} && innerHeight === ${height}`, "the window's size");
			for (const view of ["cards", "list"]) {
				await page.evaluate(`${STORE}.savePreferences({ landingView: "${view}" })`);
				await page.until(`(document.querySelector("${SCREEN} .landing-flow") !== null) === ${view === "cards"}`, `the ${view} view`);
				expect(await page.evaluate<string[]>(`(() => {
					const scrolls = element => /auto|scroll/.test(getComputedStyle(element).overflowY) && element.scrollHeight > element.clientHeight + 1;
					const main = document.querySelector("${SCREEN}");
					return [...main.querySelectorAll("*")].filter(element => element.tagName !== "TEXTAREA" && scrolls(element)).filter(element => {
						for (let parent = element.parentElement; parent !== null && parent !== main; parent = parent.parentElement) if (scrolls(parent)) return true;
						return false;
					}).map(element => element.className);
				})()`)).toEqual([]);
				// Nor does a column scroll sideways.
				expect(await page.evaluate<number>(`[...document.querySelectorAll("${SCREEN} .landing-column, ${SCREEN} .landing-columns")].filter(column => column.scrollWidth > column.clientWidth + 1).length`)).toBe(0);
			}
		}
	}

	/** After a step, the newest one is inside the box of what scrolls it. */
	async function newestInView(): Promise<void> {
		for (const view of ["cards", "list"]) {
			await page.evaluate(`${STORE}.savePreferences({ landingView: "${view}" })`);
			await page.until(`(document.querySelector("${SCREEN} .landing-flow") !== null) === ${view === "cards"}`, `the ${view} view`);
			const before = await page.evaluate<number>(`document.querySelectorAll("${SCREEN} .landing-steps li").length`);
			// Not every stage of the mock writes a step.
			await page.evaluate(`(async () => {
				for (let stage = 0; stage < 60 && document.querySelectorAll("${SCREEN} .landing-steps li").length === ${before}; stage++) {
					await ${ENGINE}.stepLanding("${REPOSITORY}");
					await new Promise(drawn => requestAnimationFrame(() => setTimeout(drawn)));
				}
			})()`);
			await page.until(`document.querySelectorAll("${SCREEN} .landing-steps li").length > ${before}`, "a new step");
			await page.until(`(() => {
				const last = document.querySelector("${SCREEN} .landing-steps li:last-child");
				let scroller = last.parentElement;
				while (!/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
				return last.getBoundingClientRect().bottom <= scroller.getBoundingClientRect().bottom + 1;
			})()`, "the newest step in view");
		}
	}

	/** No two states of the legend in Cards differ by color alone, and their colors differ too. */
	async function statesDiffer(): Promise<void> {
		await page.evaluate(`${STORE}.savePreferences({ landingView: "cards" })`);
		await page.until(`document.querySelector("${SCREEN} .landing-legend li") !== null`, "the legend");
		const shown = await page.evaluate<[string, string][]>(`[...document.querySelectorAll("${SCREEN} .landing-legend li")]
			.map(entry => [entry.querySelector(".landing-mark").outerHTML, entry.style.getPropertyValue("--landing-fill")])`);
		expect(shown.length).toBeGreaterThan(1);
		expect(new Set(shown.map(([mark]) => mark)).size).toBe(shown.length);
		expect(new Set(shown.map(([, fill]) => fill)).size).toBe(shown.length);
	}

	test("Pick keeps the window's height, and no two states differ by color alone", async () => {
		await page.evaluate(`for (const box of document.querySelectorAll("${SCREEN} .landing-list input:not(:checked)")) box.click()`);
		await page.until(`${button("Mass-merge ")}?.disabled === false`, "the plan");
		// One unticked again, so the legend has more than ticked and meeting a conflict.
		await page.evaluate(`[...document.querySelectorAll("${SCREEN} .landing-list input")].at(-1).click()`);
		await page.until(`${button("Mass-merge ")}?.disabled === false`, "the plan");
		await statesDiffer();
		await keepsHeight();
		await oneScrollbar();
		await page.evaluate(`[...document.querySelectorAll("${SCREEN} .landing-list input")].at(-1).click()`);
	}, 60_000);

	test("the arrow keys move among the tiles by the row the layout has, and the line tells the focused one", async () => {
		await page.evaluate(`${STORE}.savePreferences({ landingView: "cards" })`);
		const tiles = `${SCREEN} .landing-board .landing-tile`;
		await page.until(`document.querySelector('${tiles}') !== null`, "the tiles");
		await page.evaluate(`document.querySelector('${tiles}').focus()`);
		await page.press("ArrowRight");
		await page.press("ArrowDown");
		const at = await page.evaluate<{ row: number; index: number; stops: number; line: string; title: string }>(`(() => {
			const all = [...document.querySelectorAll('${tiles}')];
			return { row: all.filter(tile => tile.offsetTop === all[0].offsetTop).length, index: all.indexOf(document.activeElement), stops: all.filter(tile => tile.tabIndex === 0).length, line: document.querySelector("${SCREEN} .landing-line strong")?.textContent ?? "", title: document.activeElement.title };
		})()`);
		expect(at.row).toBeGreaterThan(1);
		expect(at.index).toBe(at.row + 1);
		expect(at.stops).toBe(1);
		expect(at.line.replace(/^\d+\. /, "")).toBe(at.title);
		await page.evaluate(`${STORE}.savePreferences({ landingView: "list" })`);
	}, 30_000);

	test("a long name is cut on its tile and whole in its title", async () => {
		await page.evaluate(`${STORE}.savePreferences({ landingView: "cards" })`);
		const tile = `document.querySelector('${SCREEN} .landing-tile[title="${LONG}"]')`;
		await page.until(`${tile} !== null`, "the long name's tile");
		expect(await page.evaluate<boolean>(`(() => { const name = ${tile}.querySelector(".landing-branch"); return name.scrollWidth > name.clientWidth; })()`)).toBe(true);
		await page.evaluate(`${STORE}.savePreferences({ landingView: "list" })`);
	}, 30_000);

	test("Run keeps the window's height, and no two states differ by color alone", async () => {
		await page.evaluate(`${ENGINE}.holdLanding(true)`);
		await page.until(`${button("Mass-merge ")}?.disabled === false`, "the plan");
		await page.evaluate(`${button("Mass-merge ")}.click()`);
		await page.until(`${button("Stop")} !== undefined`, "the run");
		await page.evaluate(`(async () => { for (let stage = 0; stage < 4; stage++) await ${ENGINE}.stepLanding("${REPOSITORY}"); })()`);
		await keepsHeight();
		// Each step says how long it took, and the header how long the landing has run (issue 1551).
		expect(await page.evaluate<unknown>(`({
			steps: [...document.querySelectorAll("${SCREEN} .landing-steps li")].every(step => step.querySelector(".landing-took").textContent !== ""),
			ran: [...document.querySelectorAll("${SCREEN} .orchestration-limit")].some(line => line.textContent.startsWith("Running for ")),
		})`)).toEqual({ steps: true, ran: true });
		await statesDiffer();
		await page.resize(1440, 900);
		await page.evaluate(`${STORE}.savePreferences({ landingView: "cards" })`);
		await page.until(`document.querySelectorAll("${SCREEN} .landing-tile").length === 20`, "a tile for each branch");
		expect(await page.evaluate<unknown>(`(() => {
			const column = document.querySelector("${SCREEN} .landing-column");
			const bottom = column.getBoundingClientRect().bottom;
			return { scrolls: column.scrollHeight - column.clientHeight, below: [...column.querySelectorAll(".landing-tile")].filter(tile => tile.getBoundingClientRect().bottom > bottom).length };
		})()`)).toEqual({ scrolls: 0, below: 0 });
		await page.resize(760, 900);
		await page.until(`innerWidth === 760`, "the narrow window");
		expect(await page.evaluate<unknown>(`({
			page: document.documentElement.scrollHeight,
			small: [...document.querySelectorAll("${SCREEN} .landing-branch")].filter(name => parseFloat(getComputedStyle(name).fontSize) < 12).length,
		})`)).toEqual({ page: 900, small: 0 });
		await page.resize(1100, 560);
		await oneScrollbar();
		await newestInView();
		// On to the search, whose failed checks have printed something.
		const landing = `${STORE}.getState().landings["${REPOSITORY}"]`;
		await page.evaluate(`(async () => { for (let stage = 0; stage < 40 && !(${landing}.phase === "searching" && ${landing}.output !== null); stage++) await ${ENGINE}.stepLanding("${REPOSITORY}"); })()`);
		await page.until(`document.querySelector("${SCREEN} .landing-output") !== null`, "the printed output");
		await oneScrollbar();
		await newestInView();
		await page.evaluate(`${ENGINE}.holdLanding(false)`);
		await page.until(`${button("Review")} !== undefined`, "the check passed");
		await oneScrollbar();
	}, 120_000);

	test("Review and Approve keep the window's height", async () => {
		await page.evaluate(`${button("Review")}.click()`);
		await page.until(`document.querySelectorAll("${SCREEN} .landing-diff .diff-line").length > 0`, "the two sides and the result");
		expect(await page.evaluate<number>(`document.querySelectorAll("${SCREEN} .landing-diff").length`)).toBe(3);
		await keepsHeight();
		await oneScrollbar();
		await page.resize(1440, 900);
		await page.evaluate(`${STORE}.savePreferences({ landingView: "cards" })`);
		await page.until(`innerWidth === 1440 && document.querySelectorAll("${SCREEN} .landing-tile").length === 20`, "the board beside the conflicts");
		expect(await page.evaluate<unknown>(`(() => {
			const column = document.querySelector("${SCREEN} .landing-column");
			return { scrolled: column.scrollTop, below: Math.max(0, Math.ceil(document.querySelector("${SCREEN} .landing-panel").getBoundingClientRect().bottom - column.getBoundingClientRect().bottom)) };
		})()`)).toEqual({ scrolled: 0, below: 0 });
		await page.resize(1100, 560);
		await page.evaluate(`${button("Approve ")}.click()`);
		await page.until(`document.querySelector("${SCREEN} .landing-command") !== null`, "the pull request's command");
		await keepsHeight();
		await oneScrollbar();
		await page.evaluate(`${button("Approve ")}.click()`);
		await page.until(`${button("Open pull request")} !== undefined`, "the pull request");
		await keepsHeight();
		await oneScrollbar();
	}, 120_000);

	test("a narrow window scrolls the columns together, never the page", async () => {
		await page.resize(800, 560);
		await keepsHeight();
	}, 30_000);
});
