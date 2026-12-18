import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * An arena's dashboard (issue 782) in a real browser, over the mock engine:
 * the header shows it, each attempt has a tile, a tile's screen draws its
 * agent's session live and shrunk to fit, only the tiles scroll, and Open
 * and Compare go where they say. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const BOARD = ".arena-dashboard";
const sessionId = (name: string) => `${STORE}.getState().terminals.find(session => session.name === ${JSON.stringify(name)}).id`;
const screenText = (label: string) => `[...document.querySelectorAll(".arena-tile")].find(tile => tile.querySelector(".arena-tile-label")?.textContent === ${JSON.stringify(label)})?.querySelector(".arena-tile-terminal .xterm-rows")?.textContent ?? ""`;

describe.skipIf(browserPath === null || process.platform === "win32")("an arena's dashboard in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 640);
		await page.evaluate(`${STORE}.newArena({ repository: ${JSON.stringify(REPOSITORY)}, name: "demo", task: "make login faster", base: null, groups: [
			{ kind: "tool", tool: "codex", model: null, effort: null, runs: 3 },
			{ kind: "tool", tool: "claude", model: null, effort: null, runs: 2 },
			{ kind: "tool", tool: "manual", model: null, effort: null, runs: 1 },
		] })`);
		await page.until(`document.querySelector(".arena-head") !== null`, "the arena's header");
		await page.click(".arena-head");
		await page.until(`document.querySelector("${BOARD}") !== null`, "the dashboard");
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	test("the header shows the dashboard and stays selected, with a tile for every attempt", async () => {
		expect(await page.evaluate<string | null>(`document.querySelector(".arena-head").getAttribute("aria-current")`)).toBe("true");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".arena-tile-label")].map(label => label.textContent)`))
			.toEqual(["codex-1", "codex-2", "codex-3", "claude-1", "claude-2", "manual-1"]);
		expect(await page.evaluate<string>(`document.querySelector(".arena-tile.bucket-manual .arena-tile-note").textContent`)).toBe("A manual attempt has no agent. Open it to work in it yourself.");
	});

	test("a tile's screen draws its session live, shrunk to the tile and never past it", async () => {
		await page.until(`(${screenText("codex-2")}).trim() !== ""`, "codex-2's screen drawn");
		await page.evaluate(`${ENGINE}.printInto(${sessionId("codex-2")}, "\\r\\nDASHBOARD_LIVE_LINE\\r\\n")`);
		await page.until(`(${screenText("codex-2")}).includes("DASHBOARD_LIVE_LINE")`, "the new line on codex-2's screen");
		const fits = await page.evaluate<boolean[]>(`[...document.querySelectorAll(".arena-tile-frame")].map(frame => {
			const outer = frame.getBoundingClientRect();
			const screen = frame.querySelector(".xterm-screen")?.getBoundingClientRect();
			return screen !== undefined && screen.width > 0 && screen.width <= outer.width + 0.5;
		})`);
		expect(fits.length).toBe(5);
		expect(fits.every(Boolean)).toBe(true);
	});

	test("a tile's screen shows the pane's color behind its rows, over xterm.js's own", async () => {
		const colors = await page.evaluate<{ screen: string; viewports: string[] }>(`({
			screen: getComputedStyle(document.querySelector(".arena-tile-screen")).backgroundColor,
			viewports: [...document.querySelectorAll(".arena-tile-terminal .xterm-viewport")].map(viewport => getComputedStyle(viewport).backgroundColor),
		})`);
		expect(colors.viewports.length).toBe(5);
		expect(new Set(colors.viewports)).toEqual(new Set([colors.screen]));
	});

	test("only the tiles scroll: the page stays the window's height", async () => {
		await page.resize(700, 420);
		const sizes = await page.evaluate<{ page: number; window: number; scrolls: boolean; position: string }>(`({
			page: document.documentElement.scrollHeight, window: innerHeight,
			scrolls: document.querySelector(".arena-tiles").scrollHeight > document.querySelector(".arena-tiles").clientHeight,
			position: getComputedStyle(document.querySelector(".arena-tiles")).position,
		})`);
		expect(sizes).toEqual({ page: 420, window: 420, scrolls: true, position: "relative" });
		await page.resize(1100, 640);
	});

	test("Compare opens the comparison of this arena", async () => {
		await page.click(".arena-dashboard-compare");
		await page.until(`document.querySelector("dialog[open]")?.textContent.includes("Compare attempts of arena demo") === true`, "the Compare dialog");
		await page.press("Escape");
		await page.until(`document.querySelector("dialog[open]") === null`, "the dialog closed");
		expect(await page.evaluate<boolean>(`document.querySelector("${BOARD}") !== null`)).toBe(true);
	});

	test("Start agent on a tile starts that attempt's agent and the dashboard stays", async () => {
		await page.evaluate(`${STORE}.closeTerminal(${sessionId("codex-3")})`);
		const tile = `[...document.querySelectorAll(".arena-tile")].find(tile => tile.querySelector(".arena-tile-label")?.textContent === "codex-3")`;
		await page.until(`${tile}?.getAttribute("aria-label") === "codex-3: Not started"`, "codex-3 not started");
		await page.evaluate(`${tile}.querySelector(".arena-tile-actions .text-button").setAttribute("data-start", "")`);
		await page.click(`[data-start]`);
		await page.until(`${tile}?.getAttribute("aria-label") === "codex-3: Running"`, "codex-3 running again");
		await page.until(`(${screenText("codex-3")}).trim() !== ""`, "codex-3's new screen drawn");
		expect(await page.evaluate<boolean>(`document.querySelector("${BOARD}") !== null`)).toBe(true);
	});

	test("Open on an attempt with no session shows its worktree's Workspace tab", async () => {
		await page.click(`[aria-label="Open manual-1"]`);
		await page.until(`document.querySelector("${BOARD}") === null`, "the dashboard put away");
		expect(await page.evaluate<string>(`${STORE}.getState().repositories.flatMap(each => each.worktrees).find(each => each.id === ${STORE}.getState().selection.worktree).path`)).toEndWith("arena-demo-manual-1");
		expect(await page.evaluate<string>(`${STORE}.getState().tab`)).toBe("workspace");
		await page.click(".arena-head");
		await page.until(`document.querySelector("${BOARD}") !== null`, "the dashboard again");
	});

	test("Open shows the attempt's session in its workspace, and the header is no longer selected", async () => {
		await page.click(`[aria-label="Open claude-1"]`);
		await page.until(`document.querySelector("${BOARD}") === null`, "the dashboard put away");
		expect(await page.evaluate<string>(`${STORE}.getState().terminals.find(session => session.worktree === ${STORE}.getState().selection.worktree)?.name ?? ""`)).toBe("claude-1");
		expect(await page.evaluate<string | null>(`document.querySelector(".arena-head").getAttribute("aria-current")`)).toBe("false");
	});
});
