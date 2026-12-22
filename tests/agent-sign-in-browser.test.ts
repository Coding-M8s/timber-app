import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Whether each agent is signed in (issue 347), in a real browser over the
 * mock engine: opening Settings, Agents, the New worktree dialog, and the
 * Start work dialog asks, and each shows the answer. The words and the rules
 * are tested without a window in ./agent-sign-in.test.tsx. Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const ISSUE = { tracker: "jira", key: "TIM-91", url: "https://example.atlassian.net/browse/TIM-91", title: "Show the linked issue", status: { name: "To Do", category: "open" }, assignee: null, worktree: null, pullRequests: [], assignedToMe: false };
const OPTION = `[...document.querySelectorAll("dialog[open] select[name=agent] option")].some(option => option.textContent === "Codex (signed out)")`;
const PICKED = `document.querySelector("dialog[open] select[name=agent]").value`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("whether each agent is signed in, in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);
	afterAll(async () => {
		await page?.close();
	});
	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`${ENGINE}.setSignIn("codex", { state: "signed-out" })`);
		expect(await page.evaluate<number>(`${ENGINE}.signInRequests()`)).toBe(0);
	}, 30_000);

	test("Settings, Agents asks as it opens and says each state, also in a narrow window", async () => {
		await page.resize(480, 820);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "agents" })`);
		await page.until(`document.querySelectorAll(".agent-sign-in").length === 2`, "both rows say it");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll(".agent-sign-in")].map(line => line.textContent)`)).toEqual(["Sign-in Signed in, says claude auth status --json.", "Sign-in: Signed out, says codex login status.Sign in…"]);
		expect(await page.evaluate<boolean>(`[...document.querySelectorAll(".agent-sign-in")].every(line => line.scrollWidth <= line.clientWidth)`)).toBe(true);
	});

	test("the New worktree dialog asks as it opens, marks the agent, and keeps its pick; one opened again at once does not ask again", async () => {
		const open = async () => {
			await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${STORE}.getState().repositories[0].path })`);
			await page.until(OPTION, "Codex is marked");
		};
		await open();
		expect(await page.evaluate<string>(PICKED)).toBe("Claude Code");
		const asked = await page.evaluate<number>(`${ENGINE}.signInRequests()`);
		expect(asked).toBe(1);
		await page.evaluate(`${STORE}.closeDialog()`);
		await open();
		expect(await page.evaluate<number>(`${ENGINE}.signInRequests()`)).toBe(asked);
	});

	test("Sign in in Settings shows the login first, then Settings closes and the login runs in its own session (issue 348)", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "agents" })`);
		await page.until(`document.querySelector("button[aria-label='Sign in to Codex']") !== null`, "Codex offers Sign in");
		await page.evaluate(`document.querySelector("button[aria-label='Sign in to Codex']").scrollIntoView({ block: "center" })`);
		await page.click("button[aria-label='Sign in to Codex']");
		await page.until(`document.querySelector("dialog[open].sign-in-dialog") !== null`, "the Sign in dialog shows");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open].sign-in-dialog .dialog-command").textContent`)).toBe("codex login");
		await page.click("dialog[open].sign-in-dialog button[type=submit]");
		await page.until(`${STORE}.getState().terminals.some(session => session.kind === "sign-in" && session.name === "Sign in to Codex")`, "the login session started");
		expect(await page.evaluate<number>(`document.querySelectorAll("dialog[open]").length`)).toBe(0);
		await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea") === true`, "the login's terminal has the keyboard");
		const asked = await page.evaluate<number>(`${ENGINE}.signInRequests()`);
		await page.evaluate(`${STORE}.closeTerminal(${STORE}.getState().terminals.find(session => session.kind === "sign-in").id)`);
		await page.until(`${ENGINE}.signInRequests() === ${asked + 1}`, "it asked again once the login ended");
	});

	test("Run in the Sign in dialog does not save what Settings, Agents has unsaved (issue 1182)", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "agents" })`);
		await page.until(`document.querySelector("button[aria-label='Sign in to Codex']") !== null`, "Codex offers Sign in");
		const saved = await page.evaluate<number>(`${STORE}.getState().preferences.idleSleep`);
		await page.evaluate(`(() => {
			const select = [...document.querySelectorAll(".settings-section-form select")].find(select => select.labels[0]?.textContent === "Put idle agents to sleep");
			Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(select, [...select.options].find(option => option.value !== select.value).value);
			select.dispatchEvent(new Event("change", { bubbles: true }));
		})()`);
		await page.until(`document.querySelector(".settings-section-form button[type=submit]").getAttribute("aria-disabled") === "false"`, "Save was offered");
		await page.evaluate(`document.querySelector("button[aria-label='Sign in to Codex']").click()`);
		await page.until(`document.querySelector("dialog[open].sign-in-dialog") !== null`, "the Sign in dialog shows");
		await page.click("dialog[open].sign-in-dialog button[type=submit]");
		await page.until(`${STORE}.getState().terminals.some(session => session.kind === "sign-in")`, "the login session started");
		expect(await page.evaluate<number>(`${STORE}.getState().preferences.idleSleep`)).toBe(saved);
	});

	test("Sign in from the New worktree dialog puts it aside with what was typed, and shows it again once the login ends (issue 348)", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${STORE}.getState().repositories[0].path })`);
		await page.until(OPTION, "Codex is marked");
		await page.evaluate(`(() => { const name = document.querySelector("dialog[open] input[name=name]"); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(name, "feat/sign-in-kept"); name.dispatchEvent(new Event("input", { bubbles: true })); })()`);
		await page.evaluate(`(() => { const select = document.querySelector("dialog[open] select[name=agent]"); const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set; set.call(select, "Codex"); select.dispatchEvent(new Event("change", { bubbles: true })); })()`);
		await page.until(`document.querySelector("dialog[open] button[aria-label='Sign in to Codex']") !== null`, "the note offers Sign in");
		await page.click("dialog[open] button[aria-label='Sign in to Codex']");
		await page.until(`document.querySelector("dialog[open].sign-in-dialog") !== null`, "the Sign in dialog shows");
		await page.click("dialog[open].sign-in-dialog button[type=submit]");
		await page.until(`${STORE}.getState().signInWait?.session != null`, "the login session started");
		await page.until(`document.querySelectorAll("dialog[open]").length === 0`, "the New worktree dialog is put aside");
		await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea") === true`, "the login's terminal has the keyboard");
		expect(await page.evaluate<number>(`document.querySelectorAll("dialog.worktree-dialog").length`)).toBe(1);
		// Nothing holds the window as an open dialog would: the store has none open.
		expect(await page.evaluate<unknown>(`${STORE}.getState().dialog`)).toBeNull();
		await page.evaluate(`${STORE}.closeTerminal(${STORE}.getState().signInWait.session)`);
		await page.until(`document.querySelector("dialog[open].worktree-dialog") !== null`, "the New worktree dialog shows again");
		expect(await page.evaluate<string>(PICKED)).toBe("Codex");
		expect(await page.evaluate<string>(`document.querySelector("dialog[open] input[name=name]").value`)).toBe("feat/sign-in-kept");
	});

	test("the Start work dialog asks as it opens and marks the agent", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "start-work", repository: ${STORE}.getState().repositories[0].path, issue: ${JSON.stringify(ISSUE)} })`);
		await page.until(OPTION, "Codex is marked");
		expect(await page.evaluate<number>(`${ENGINE}.signInRequests()`)).toBe(1);
	});
});
