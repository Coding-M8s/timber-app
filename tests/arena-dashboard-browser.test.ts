import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * An arena's dashboard (issue 782) in a real browser, over the mock engine:
 * the header shows it, each attempt has a tile, a tile's screen draws its
 * agent's session live and shrunk to fit, only the tiles scroll, and Open
 * and Compare go where they say. Start agent on an Amp tile, whose tool
 * ends after its task, asks first on the tile (issue 940). Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const BOARD = ".arena-dashboard";
const sessionId = (name: string) => `${STORE}.getState().terminals.find(session => session.name === ${JSON.stringify(name)}).id`;
const tileOf = (label: string) => `[...document.querySelectorAll(".screen-tile")].find(tile => tile.querySelector(".screen-tile-label")?.textContent === ${JSON.stringify(label)})`;
/** The running sessions in an attempt's folder, its agent or a shell. */
const sessionsIn = (label: string) => `${STORE}.getState().terminals.filter(session => session.path.endsWith("arena-demo-${label}") && session.state.kind === "running").length`;
/** Marks a tile's button by its text, so it can be clicked as a selector. */
const markButton = (label: string, text: string) => `(() => {
	document.querySelectorAll("[data-under-test]").forEach(each => each.removeAttribute("data-under-test"));
	const button = [...(${tileOf(label)}?.querySelectorAll("button") ?? [])].find(each => each.textContent === ${JSON.stringify(text)} && !each.disabled);
	button?.setAttribute("data-under-test", "");
	return button !== undefined;
})()`;
const QUESTION = `${tileOf("amp-1")}?.querySelector(".arena-tile-question")`;
/**
 * Whether a tile shows its changes compared with the base. The dashboard
 * counts them a moment after an attempt's files change, or after Compare
 * closes, and until then a tile shows one line of uncommitted files: the
 * counted changes, two lines, make the tile taller. WebKit does not keep the
 * scroll in place, as Chrome does, so a button pressed before then moves
 * away from under the pointer: Start agent on amp-1 fell below the window,
 * and on codex-3 it was pressed as the count came (issue 1695).
 */
const compared = (label: string) => `(${tileOf(label)}?.querySelector(".screen-tile-changes")?.textContent ?? "").includes("Uncommitted:")`;
const screenText = (label: string) => `[...document.querySelectorAll(".screen-tile")].find(tile => tile.querySelector(".screen-tile-label")?.textContent === ${JSON.stringify(label)})?.querySelector(".screen-tile-terminal .xterm-rows")?.textContent ?? ""`;

describe.skipIf(browserPath === null || process.platform === "win32")("an arena's dashboard in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 640);
		await page.evaluate(`${STORE}.newArena({ repository: ${JSON.stringify(REPOSITORY)}, name: "demo", task: "make login faster", base: null, groups: [
			{ kind: "tool", tool: "codex", model: null, effort: null, runs: 3 },
			{ kind: "tool", tool: "claude", model: null, effort: null, runs: 2 },
			{ kind: "tool", tool: "manual", model: null, effort: null, runs: 1 },
			{ kind: "tool", tool: "amp", model: "openai/gpt-6-astra", effort: null, runs: 1 },
		] })`);
		await page.until(`document.querySelector(".arena-head") !== null`, "the arena's header");
		await page.click(".arena-head");
		await page.until(`document.querySelector("${BOARD}") !== null`, "the dashboard");
	}, 60_000);

	afterAll(async () => {
		await page?.evaluate(`${ENGINE}.setArenaTools(null)`);
		await page?.close();
	});

	test("the header shows the dashboard and stays selected, with a tile for every attempt", async () => {
		expect(await page.evaluate<string | null>(`document.querySelector(".arena-head").getAttribute("aria-current")`)).toBe("true");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".screen-tile-label")].map(label => label.textContent)`))
			.toEqual(["codex-1", "codex-2", "codex-3", "claude-1", "claude-2", "manual-1", "amp-1"]);
		expect(await page.evaluate<string>(`document.querySelector(".screen-tile.bucket-manual .screen-tile-note").textContent`)).toBe("A manual attempt has no agent. Open it to work in it yourself.");
	});

	test("a tile's screen draws its session live, shrunk to the tile and never past it", async () => {
		await page.until(`(${screenText("codex-2")}).trim() !== ""`, "codex-2's screen drawn");
		await page.evaluate(`${ENGINE}.printInto(${sessionId("codex-2")}, "\\r\\nDASHBOARD_LIVE_LINE\\r\\n")`);
		await page.until(`(${screenText("codex-2")}).includes("DASHBOARD_LIVE_LINE")`, "the new line on codex-2's screen");
		const fits = await page.evaluate<boolean[]>(`[...document.querySelectorAll(".screen-tile-frame")].map(frame => {
			const outer = frame.getBoundingClientRect();
			const screen = frame.querySelector(".xterm-screen")?.getBoundingClientRect();
			return screen !== undefined && screen.width > 0 && screen.width <= outer.width + 0.5;
		})`);
		expect(fits.length).toBe(6);
		expect(fits.every(Boolean)).toBe(true);
	});

	test("a tile's screen shows the pane's color behind its rows, over xterm.js's own", async () => {
		const colors = await page.evaluate<{ screen: string; viewports: string[] }>(`({
			screen: getComputedStyle(document.querySelector(".screen-tile-screen")).backgroundColor,
			viewports: [...document.querySelectorAll(".screen-tile-terminal .xterm-viewport")].map(viewport => getComputedStyle(viewport).backgroundColor),
		})`);
		expect(colors.viewports.length).toBe(6);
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
		const tile = `[...document.querySelectorAll(".screen-tile")].find(tile => tile.querySelector(".screen-tile-label")?.textContent === "codex-3")`;
		await page.until(`${tile}?.getAttribute("aria-label") === "codex-3: Not started"`, "codex-3 not started");
		// Start agent sits at the bottom of the window here, so the taller changes would move it from under the pointer (issue 1695).
		await page.until(compared("codex-3"), "codex-3's changes compared");
		await page.evaluate(`${tile}.querySelector(".screen-tile-actions .text-button").setAttribute("data-start", "")`);
		await page.click(`[data-start]`);
		await page.until(`${tile}?.getAttribute("aria-label") === "codex-3: Running"`, "codex-3 running again");
		await page.until(`(${screenText("codex-3")}).trim() !== ""`, "codex-3's new screen drawn");
		expect(await page.evaluate<boolean>(`document.querySelector("${BOARD}") !== null`)).toBe(true);
	});

	test("Start agent on an Amp tile asks first, names the agent and the launch command, and Cancel starts nothing", async () => {
		await page.until(`${sessionsIn("amp-1")} === 1`, "amp-1's agent started");
		await page.evaluate(`${STORE}.closeTerminal(${STORE}.getState().terminals.find(session => session.path.endsWith("arena-demo-amp-1") && session.state.kind === "running").id)`);
		await page.until(`${sessionsIn("amp-1")} === 0`, "amp-1's session closed");
		await page.until(compared("amp-1"), "amp-1's changes compared");
		await page.until(markButton("amp-1", "Start agent"), "amp-1's Start agent");
		await page.click("[data-under-test]");
		await page.until(`${QUESTION} != null`, "the question on amp-1's tile");
		expect(await page.evaluate<string | null>(`${QUESTION}.getAttribute("aria-label")`)).toBe("Start Amp again in amp-1?");
		expect(await page.evaluate<string>(`${QUESTION}.querySelector("p").textContent`)).toBe("Amp runs the task again, for one turn, on this attempt's current work. Start it?");
		expect(await page.evaluate<string>(`${QUESTION}.querySelector("code").textContent`)).toBe("timber __app-arena launch demo --attempt amp-1");
		// Cancel has the keyboard, so Enter never starts it: only Start Amp does.
		await page.until(`document.activeElement?.textContent === "Cancel"`, "Cancel focused");
		expect(await page.evaluate<number>(sessionsIn("amp-1"))).toBe(0);
		expect(await page.evaluate<boolean>(markButton("amp-1", "Cancel"))).toBe(true);
		await page.click("[data-under-test]");
		await page.until(`${QUESTION} == null`, "the question gone");
		await page.until(`document.activeElement?.textContent === "Start agent" && ${tileOf("amp-1")}.contains(document.activeElement)`, "focus back on amp-1's Start agent");
		expect(await page.evaluate<number>(sessionsIn("amp-1"))).toBe(0);
		expect(await page.evaluate<boolean>(`document.querySelector("${BOARD}") !== null`)).toBe(true);
	});

	test("the question goes away by itself when a session opens in the attempt meanwhile", async () => {
		await page.until(compared("amp-1"), "amp-1's changes compared");
		await page.until(markButton("amp-1", "Start agent"), "amp-1's Start agent");
		await page.click("[data-under-test]");
		await page.until(`${QUESTION} != null`, "the question on amp-1's tile");
		await page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: "/work/timber-worktrees/arena-demo-amp-1", cols: 80, rows: 24 })`);
		await page.until(`${QUESTION} == null`, "the question gone");
		expect(await page.evaluate<boolean>(markButton("amp-1", "Start agent"))).toBe(false);
		await page.evaluate(`${STORE}.closeTerminal(${STORE}.getState().terminals.find(session => session.path.endsWith("arena-demo-amp-1") && session.state.kind === "running").id)`);
		await page.until(markButton("amp-1", "Start agent"), "amp-1's Start agent again");
		// The question does not come back by itself.
		expect(await page.evaluate<boolean>(`${QUESTION} == null`)).toBe(true);
	});

	test("Start Amp starts it and the dashboard stays", async () => {
		await page.until(compared("amp-1"), "amp-1's changes compared");
		await page.until(markButton("amp-1", "Start agent"), "amp-1's Start agent");
		await page.click("[data-under-test]");
		await page.until(markButton("amp-1", "Start Amp"), "the Start Amp button");
		await page.click("[data-under-test]");
		await page.until(`${sessionsIn("amp-1")} === 1`, "amp-1's agent started");
		await page.until(`${QUESTION} == null`, "the question gone");
		expect(await page.evaluate<boolean>(`document.querySelector("${BOARD}") !== null`)).toBe(true);
	});

	test("with tools that could not be read, Amp starts at once as before", async () => {
		await page.evaluate(`${ENGINE}.setArenaTools({ state: "failed", message: "Timber did not answer." })`);
		await page.evaluate(`${STORE}.closeTerminal(${STORE}.getState().terminals.find(session => session.path.endsWith("arena-demo-amp-1") && session.state.kind === "running").id)`);
		await page.until(`${sessionsIn("amp-1")} === 0`, "amp-1's session closed");
		// The tools are read as the dashboard opens: leave it and come back.
		await page.click(`[aria-label="Open manual-1"]`);
		await page.until(`document.querySelector("${BOARD}") === null`, "the dashboard put away");
		await page.click(".arena-head");
		await page.until(`document.querySelector("${BOARD}") !== null`, "the dashboard again");
		await page.until(compared("amp-1"), "amp-1's changes compared");
		await page.until(markButton("amp-1", "Start agent"), "amp-1's Start agent");
		await page.click("[data-under-test]");
		await page.until(`${sessionsIn("amp-1")} === 1`, "amp-1's agent started");
		expect(await page.evaluate<boolean>(`${QUESTION} == null`)).toBe(true);
		await page.evaluate(`${ENGINE}.setArenaTools(null)`);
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
