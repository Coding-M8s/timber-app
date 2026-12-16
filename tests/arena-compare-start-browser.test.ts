import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Start agent in Compare on an attempt whose tool Timber lists as ending
 * after its task, such as Amp (issue 774), in a real browser over the mock
 * engine: it asks first, Back starts nothing, and Start runs it as before.
 * An interactive tool, and a Timber whose tools could not be read, start
 * at once as they always have. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const DIALOG = "dialog[open]";
const sessionsIn = (label: string) => `${STORE}.getState().terminals.filter(session => session.path.endsWith("arena-demo-${label}") && session.state.kind === "running").length`;
/** The running session in an attempt's folder, its agent or a shell. */
const sessionId = (label: string) => `${STORE}.getState().terminals.find(session => session.path.endsWith("arena-demo-${label}") && session.state.kind === "running").id`;
/** Marks a row's button by its text, so it can be clicked as a selector. */
const markButton = (label: string, text: string) => `(() => {
	document.querySelectorAll("[data-under-test]").forEach(each => each.removeAttribute("data-under-test"));
	const row = [...document.querySelectorAll("${DIALOG} tbody tr")].find(each => each.querySelector(".arena-attempt-label")?.textContent === ${JSON.stringify(label)});
	const button = [...(row?.querySelectorAll("button") ?? [])].find(each => each.textContent === ${JSON.stringify(text)});
	button?.setAttribute("data-under-test", "");
	return button !== undefined;
})()`;
const markFooterButton = (text: string) => `(() => {
	document.querySelectorAll("[data-under-test]").forEach(each => each.removeAttribute("data-under-test"));
	const button = [...document.querySelectorAll("${DIALOG} button")].find(each => each.textContent === ${JSON.stringify(text)});
	button?.setAttribute("data-under-test", "");
	return button !== undefined;
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("Start agent in Compare on a one-turn attempt", () => {
	let page: BrowserPage;

	const openCompare = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "arena-compare", repository: ${JSON.stringify(REPOSITORY)}, arena: "demo" })`);
		await page.until(`document.querySelector("${DIALOG}")?.textContent.includes("Compare attempts of arena demo") === true`, "the Compare dialog");
	};
	const closeSession = async (label: string) => {
		await page.evaluate(`${STORE}.closeTerminal(${sessionId(label)})`);
		await page.until(`${sessionsIn(label)} === 0`, `${label}'s session closed`);
	};
	const clickStartAgent = async (label: string) => {
		await page.until(markButton(label, "Start agent"), `${label}'s Start agent`);
		await page.click("[data-under-test]");
	};

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1100, 640);
		await page.evaluate(`${STORE}.newArena({ repository: ${JSON.stringify(REPOSITORY)}, name: "demo", task: "make login faster", base: null, groups: [
			{ kind: "tool", tool: "codex", model: null, effort: null, runs: 1 },
			{ kind: "tool", tool: "amp", model: "openai/gpt-6-astra", effort: null, runs: 1 },
		] })`);
		await page.until(`${sessionsIn("amp-1")} === 1 && ${sessionsIn("codex-1")} === 1`, "both attempts' agents started");
	}, 60_000);

	afterAll(async () => {
		await page?.evaluate(`${ENGINE}.setArenaTools(null)`);
		await page?.close();
	});

	test("Amp asks first, names the agent and the launch command, and Back starts nothing", async () => {
		await closeSession("amp-1");
		await openCompare();
		await clickStartAgent("amp-1");
		await page.until(`document.querySelector("${DIALOG} .dialog-title")?.textContent === "Start Amp again in amp-1? (Beta)"`, "the question");
		const dialog = await page.evaluate<string>(`document.querySelector("${DIALOG}").textContent`);
		expect(dialog).toContain("Amp runs the task again, for one turn, on this attempt's current work. Start it?");
		expect(await page.evaluate<string>(`document.querySelector("${DIALOG} .dialog-command").textContent`)).toBe("timber __app-arena launch demo --attempt amp-1");
		// As for a pick, Close has the keyboard, so Enter never runs it: only its own button does.
		expect(await page.evaluate<string>(`document.activeElement?.textContent ?? ""`)).toBe("Close");
		expect(await page.evaluate<number>(sessionsIn("amp-1"))).toBe(0);
		expect(await page.evaluate<boolean>(markFooterButton("Back to the comparison"))).toBe(true);
		await page.click("[data-under-test]");
		await page.until(`document.querySelector("${DIALOG} .dialog-title")?.textContent === "Compare attempts of arena demo (Beta)"`, "the comparison again");
		expect(await page.evaluate<number>(sessionsIn("amp-1"))).toBe(0);
	});

	test("the question goes away by itself when a session opens in the attempt meanwhile", async () => {
		await clickStartAgent("amp-1");
		await page.until(`document.querySelector("${DIALOG} .dialog-title")?.textContent === "Start Amp again in amp-1? (Beta)"`, "the question");
		await page.evaluate(`${STORE}.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: "/work/timber-worktrees/arena-demo-amp-1", cols: 80, rows: 24 })`);
		await page.until(`document.querySelector("${DIALOG} .dialog-title")?.textContent === "Compare attempts of arena demo (Beta)"`, "the comparison again");
		expect(await page.evaluate<boolean>(markButton("amp-1", "Start agent"))).toBe(false);
		await closeSession("amp-1");
		await page.until(markButton("amp-1", "Start agent"), "amp-1's Start agent again");
	});

	test("confirming starts Amp as Start agent always did", async () => {
		await clickStartAgent("amp-1");
		await page.until(markFooterButton("Start Amp"), "the Start Amp button");
		await page.click("[data-under-test]");
		await page.until(`document.querySelector("${DIALOG}") === null`, "the dialog closed");
		await page.until(`${sessionsIn("amp-1")} === 1`, "amp-1's agent started");
	});

	test("an interactive tool starts at once, with no question", async () => {
		await closeSession("codex-1");
		await openCompare();
		await clickStartAgent("codex-1");
		await page.until(`document.querySelector("${DIALOG}") === null`, "the dialog closed");
		await page.until(`${sessionsIn("codex-1")} === 1`, "codex-1's agent started");
	});

	test("with tools that could not be read, Amp starts at once as before", async () => {
		await page.evaluate(`${ENGINE}.setArenaTools({ state: "failed", message: "Timber did not answer." })`);
		await closeSession("amp-1");
		await openCompare();
		await clickStartAgent("amp-1");
		await page.until(`document.querySelector("${DIALOG}") === null`, "the dialog closed");
		await page.until(`${sessionsIn("amp-1")} === 1`, "amp-1's agent started");
	});
});
