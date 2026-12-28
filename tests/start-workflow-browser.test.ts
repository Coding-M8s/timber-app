import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Start workflow on a worktree that is there already (issue 1415), in a real
 * browser over the mock engine: both of a worktree's menus, the commands on
 * screen before anything runs, the sessions Start opens, and a list that
 * could not be read. The dialog's words and rules are tested without a
 * window, in start-workflow-dialog.test.tsx. Skipped where no browser is
 * installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const MORE = ".workspace-actions .workspace-more";
/** A linked sample worktree whose folder is there, not the one selected first. */
const LOOKUP = "/work/timber-worktrees/feat-github-issue-lookup";
const ROW = `.sidebar [data-worktree-path="${LOOKUP}"] .row`;
const WORKTREE = `${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(LOOKUP)})`;
const DIALOG = `document.querySelector("dialog[open]")`;
const SESSIONS = `${STORE}.getState().terminals.filter(terminal => terminal.path === ${JSON.stringify(LOOKUP)}).map(terminal => terminal.endedSetup?.command ?? terminal.command)`;
const COMMANDS = `[...document.querySelectorAll("dialog[open] .dialog-command")].map(command => command.textContent)`;
const SETUP = `timber open --setup --workflow review --no-editor --no-agent -- ${LOOKUP}`;
const AGENT = "claude --permission-mode plan";
/** What setup's session ran: the app's own Timber, by its full path. */
const STARTED_SETUP = new RegExp(`(^|/)timber open --setup --workflow review --no-editor --no-agent -- ${LOOKUP}$`);
/** What the agent's session ran: the pretend PATH's claude, with the session id the app gave it. */
const STARTED_AGENT = /^\/usr\/local\/bin\/claude --session-id [0-9a-f-]+ --permission-mode plan$/;
const FOCUSED_TEXT = `(document.activeElement?.textContent ?? "")`;
const START = `dialog[open] button[type="submit"]`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("Start workflow in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(ROW)}) !== null && document.querySelector(${JSON.stringify(MORE)}) !== null`, "the row and More showed");
	}, 30_000);

	const chooseStartWorkflow = async () => {
		for (let step = 0; step < 14 && (await page.evaluate<string>(FOCUSED_TEXT)) !== "Start workflow…"; step++) await page.press("ArrowDown");
		expect(await page.evaluate<string>(FOCUSED_TEXT)).toBe("Start workflow…");
		await page.press("Enter");
		await page.until(`${DIALOG}?.querySelector('select[name="workflow"]') != null`, "the dialog listed the workflows");
	};

	const fromRow = async () => {
		await page.evaluate(`document.querySelector(${JSON.stringify(ROW)}).focus()`);
		await page.press("F10", "shift");
		await page.until(`document.querySelector(".worktree-menu") !== null`, "the row's menu opened");
		await chooseStartWorkflow();
	};

	const fromMore = async () => {
		await page.evaluate(`${STORE}.select(${WORKTREE}.id)`);
		await page.until(`document.querySelector(".workspace .path")?.textContent === ${JSON.stringify(LOOKUP)}`, "the worktree showed");
		await page.evaluate(`document.querySelector(${JSON.stringify(MORE)}).focus()`);
		await page.press("Enter");
		await page.until(`document.querySelector(".worktree-menu") !== null`, "the More menu opened");
		await chooseStartWorkflow();
	};

	const pick = (name: string) => page.evaluate(`(() => {
		const select = document.querySelector('dialog[open] select[name="workflow"]');
		Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, ${JSON.stringify(name)});
		select.dispatchEvent(new Event("change", { bubbles: true }));
	})()`);

	test("the row's menu shows the commands before anything runs, then Start runs setup and the agent", async () => {
		await fromRow();
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('dialog[open] select[name="workflow"] option')].map(option => option.value)`)).toEqual(["review", "triage", "explore"]);
		expect(await page.evaluate<string[]>(COMMANDS)).toEqual([SETUP, AGENT]);
		expect(await page.evaluate<string[]>(SESSIONS)).toEqual([]);
		await page.click(START);
		await page.until(`${DIALOG} === null && ${SESSIONS}.length === 2`, "setup and the agent started");
		expect(await page.evaluate<string[]>(SESSIONS)).toEqual([expect.stringMatching(STARTED_SETUP), expect.stringMatching(STARTED_AGENT)]);
	}, 30_000);

	test("More, with setup off, starts only the agent", async () => {
		await fromMore();
		await page.click('dialog[open] input[name="setup"]');
		await page.until(`${COMMANDS}.length === 1`, "the setup command went");
		expect(await page.evaluate<string[]>(COMMANDS)).toEqual([AGENT]);
		await page.click(START);
		await page.until(`${DIALOG} === null && ${SESSIONS}.length === 1`, "the agent started");
		expect(await page.evaluate<string[]>(SESSIONS)).toEqual([expect.stringMatching(STARTED_AGENT)]);
	}, 30_000);

	test("a workflow with no agent and setup off cannot start, and says why", async () => {
		await fromRow();
		await pick("triage");
		await page.click('dialog[open] input[name="setup"]');
		await page.until(`${DIALOG}.textContent.includes("Nothing to start")`, "the dialog said why");
		expect(await page.evaluate<boolean>(`document.querySelector('${START}').disabled`)).toBe(true);
	}, 30_000);

	test("a list that cannot be read says why, and Retry reads it again", async () => {
		await page.evaluate(`${ENGINE}.setWorkflows("/work/timber", { ok: false, message: "Timber could not read .timber.toml." })`);
		await page.evaluate(`${STORE}.openDialog({ kind: "start-workflow", repository: "/work/timber", worktree: ${WORKTREE}.id })`);
		await page.until(`${DIALOG}?.textContent.includes("Timber could not read .timber.toml.")`, "the reason showed");
		expect(await page.evaluate<string[]>(COMMANDS)).toEqual([]);
		await page.evaluate(`${ENGINE}.setWorkflows("/work/timber", null)`);
		await page.evaluate(`[...document.querySelectorAll("dialog[open] button")].find(button => button.textContent === "Retry").click()`);
		await page.until(`${DIALOG}?.querySelector('select[name="workflow"]') != null`, "the workflows were read");
	}, 30_000);
});
