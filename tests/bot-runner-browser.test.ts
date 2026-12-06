import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The bot runner in a real browser, over the mock engine: a start bot turned
 * on takes its issue, its worktree shows in the sidebar with the bot's badge
 * and an agent, and the bot's log says what it did; a stage bot leaves a
 * staged item under Needs you. The timing and the rest are tested without a
 * window, in bot-runner.test.ts. Skipped where no browser is installed.
 */

const ENGINE = "window.timberTestEngine";
const STORE = "window.timberTestStore";
const TIMBER = "/work/timber";
const FILES_BUTTON = "#titlebar-files";
const ISSUE = { key: "88", title: "Fix crash on resize", url: "https://github.com/example/timber/issues/88" };
const CLICK_TEXT = (text: string) => `[...document.querySelectorAll("button")].find(button => button.textContent === ${JSON.stringify(text)}).click()`;
const BADGE = `[...document.querySelectorAll(".row-bot")].map(badge => badge.textContent)`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the bot runner in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(FILES_BUTTON)}) !== null`, "the Files button showed");
		await page.click(FILES_BUTTON);
		await page.until(`document.getElementById("side-panel-view-bots") !== null`, "the switch showed");
		await page.click("#side-panel-view-bots");
		await page.until(`document.querySelector('[data-bot="bug-fixer"]') !== null`, "the bots were read");
	}, 30_000);

	/** Turn bug-fixer on through its approval, as the person would. */
	async function turnOn() {
		await page.click('[data-bot="bug-fixer"] [role="switch"]');
		await page.until(`document.body.textContent.includes("Approve bug-fixer?")`, "the approval showed");
		await page.evaluate(CLICK_TEXT("Approve and turn on"));
	}

	test("a start bot takes its issue: the worktree shows with the bot's badge and an agent, and the log says so", async () => {
		await page.evaluate(`${ENGINE}.setBotIssues(${JSON.stringify(TIMBER)}, "bug-fixer", [${JSON.stringify(ISSUE)}])`);
		await turnOn();
		await page.until(`${BADGE}.length === 1`, "the badge showed");
		expect(await page.evaluate<string[]>(BADGE)).toEqual(["bot bug-fixer"]);
		expect(await page.evaluate<string>(`document.querySelector(".row-bot").title`)).toBe("Taken by the bot bug-fixer on this machine.");
		await page.until(`${STORE}.getState().terminals.some(session => session.name === "Claude Code" && session.path.includes("88-issue"))`, "the agent started");
		await page.until(`document.querySelector('[data-bot="bug-fixer"]').textContent.includes("Started the agent for 88.")`, "the log said so");
	}, 30_000);

	test("a stage bot leaves a staged item under Needs you, with Start agent", async () => {
		await page.evaluate(`(async () => {
			const list = await ${ENGINE}.listBots(${JSON.stringify(TIMBER)});
			const bots = list.bots.map(({ approval, on, ...bot }) => bot.name === "bug-fixer" ? { ...bot, settings: { ...bot.settings, level: "stage" } } : bot);
			${ENGINE}.setBots(${JSON.stringify(TIMBER)}, { state: "listed", slack: true, bots });
			${ENGINE}.setBotIssues(${JSON.stringify(TIMBER)}, "bug-fixer", [${JSON.stringify(ISSUE)}]);
			await ${STORE}.readBots(${JSON.stringify(TIMBER)});
		})()`);
		await turnOn();
		await page.until(`document.querySelector('[data-bot-item="bug-fixer:88"]') !== null`, "the staged item showed");
		expect(await page.evaluate<boolean>(`document.querySelector('[data-bot-item="bug-fixer:88"]').textContent.includes("Start agent")`)).toBe(true);
		expect(await page.evaluate<string[]>(BADGE)).toEqual(["bot bug-fixer"]);
	}, 30_000);
});
