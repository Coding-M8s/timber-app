import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The side panel's Bots view in a real browser, over the mock engine: the
 * switch, Close and where the keyboard goes, turning a bot on through its
 * approval, New bot opening its file in the File tab, Retry, and the count
 * on the switch. The rest is tested without a window, in
 * bots-panel.test.tsx. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const TIMBER = "/work/timber";
const BOTS_SHOWN = `document.querySelector('[data-view="bots"] [data-bot="bug-fixer"]') !== null`;
const PANEL_HIDDEN = `document.getElementById("chops-panel") === null`;
const FILES_BUTTON = "#titlebar-files";
const ACTIVE = `(() => {
	const active = document.activeElement;
	if (!active || active === document.body) return "nothing";
	return active.id || active.getAttribute("aria-label") || active.textContent || active.className;
})()`;
const ROW_STATE = (name: string) => `document.querySelector('[data-bot=${JSON.stringify(name)}]')?.dataset.botState ?? null`;
/** Click the button with exactly this text, as a pointer would. */
const CLICK_TEXT = (text: string) => `[...document.querySelectorAll("button")].find(button => button.textContent === ${JSON.stringify(text)}).click()`;
const SET_VALUE = (selector: string, value: string) => `(() => {
	const field = document.querySelector(${JSON.stringify(selector)});
	Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, ${JSON.stringify(value)});
	field.dispatchEvent(new Event("input", { bubbles: true }));
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the Bots view in a real browser", () => {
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
		await page.until(BOTS_SHOWN, "the bots were read");
	}, 30_000);

	test("the switch shows the bots and keeps the keyboard; Close hides the panel and gives the keyboard back", async () => {
		expect(await page.evaluate<string>(ACTIVE)).toBe("side-panel-view-bots");
		expect(await page.evaluate<string | null>(ROW_STATE("broken"))).toBe("invalid");
		expect(await page.evaluate<string | null>(ROW_STATE("bug-fixer"))).toBe("off");
		await page.click('[aria-label="Hide the bots panel"]');
		await page.until(PANEL_HIDDEN, "the panel hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe("titlebar-files");
		expect(await page.evaluate<string>(`${STORE}.getState().layout.sidePanel`)).toBe("bots");
	}, 30_000);

	test("turning a bot on shows its file, with Cancel focused, and Approve and turn on turns it on", async () => {
		await page.click('[data-bot="bug-fixer"] [role="switch"]');
		await page.until(`document.querySelector(".dialog") !== null && document.body.textContent.includes("Approve bug-fixer?")`, "the approval showed");
		expect(await page.evaluate<boolean>(`document.querySelector(".dialog").textContent.includes("You fix small bugs.")`)).toBe(true);
		expect(await page.evaluate<string>(ACTIVE)).toBe("Cancel");
		// Enter on Cancel approves nothing.
		await page.press("Enter");
		await page.until(`document.querySelector(".dialog") === null`, "the approval closed");
		expect(await page.evaluate<string | null>(ROW_STATE("bug-fixer"))).toBe("off");
		await page.click('[data-bot="bug-fixer"] [role="switch"]');
		await page.until(`document.body.textContent.includes("Approve bug-fixer?")`, "the approval showed again");
		await page.evaluate(CLICK_TEXT("Approve and turn on"));
		await page.until(`${ROW_STATE("bug-fixer")} === "on"`, "the bot turned on");
		expect(await page.evaluate<string | null>(`document.querySelector('[data-bot="bug-fixer"] [role="switch"]').getAttribute("aria-checked")`)).toBe("true");
		expect(await page.evaluate<number>(`window.timberTestEngine.botApprovals()[${JSON.stringify(TIMBER)}].length`)).toBe(1);
	}, 30_000);

	test("New bot writes the file from a template and opens it in the primary checkout's File tab", async () => {
		await page.click('[aria-label="New bot"]');
		await page.until(`document.querySelectorAll('input[name="bot-template"]').length === 7`, "the seven templates showed");
		await page.click('input[name="bot-template"][value="planner"]');
		await page.evaluate(SET_VALUE('input[name="bot-name"]', "scout"));
		await page.until(`document.querySelector(".dialog").textContent.includes("timber __app-bot new -- planner scout")`, "the command showed");
		await page.evaluate(CLICK_TEXT("Write bot"));
		await page.until(`(() => { const state = ${STORE}.getState(); const id = state.selection?.worktree; return state.tab === "file" && id ? state.files[id]?.path === ".timber/bots/scout.md" : false; })()`, "the file opened");
		expect(await page.evaluate<boolean>(`${STORE}.getState().repositories[0].worktrees.find(worktree => worktree.primary).id === ${STORE}.getState().selection.worktree`)).toBe(true);
		await page.until(`document.querySelector('[data-bot="scout"]') !== null`, "the new bot is listed");
		expect(await page.evaluate<string | null>(ROW_STATE("scout"))).toBe("off");
	}, 30_000);

	test("Retry takes a key off the skip list, and the switch counts the items that need you", async () => {
		await page.evaluate(`${STORE}.skipBotKey(${JSON.stringify(TIMBER)}, "bug-fixer", "88")`);
		await page.evaluate(`${STORE}.addBotItem(${JSON.stringify(TIMBER)}, { bot: "review-watcher", key: "91", kind: "notify", detail: "Review the docs", worktree: null, url: "https://github.com/example/timber/issues/91" })`);
		await page.until(`document.querySelector("#side-panel-view-bots .tab-count")?.textContent === "1"`, "the switch counted the item");
		await page.click('[data-bot="bug-fixer"] .bots-log summary');
		await page.click('[aria-label="Retry #88 for bug-fixer"]');
		await page.until(`document.querySelector('[data-bot-skip="bug-fixer"]') === null`, "the skip list emptied");
		expect(await page.evaluate<unknown>(`${STORE}.getState().bots[${JSON.stringify(TIMBER)}].skip`)).toEqual({});
		await page.evaluate(CLICK_TEXT("Dismiss"));
		await page.until(`document.querySelector("#side-panel-view-bots .tab-count") === null`, "the count went");
	}, 30_000);
});
