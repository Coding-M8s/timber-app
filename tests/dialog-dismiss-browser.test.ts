import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * A click outside a dialog (issue 534), in a real browser over the mock
 * engine: on the backdrop it closes the dialog as Escape does, but not for a
 * press that started inside or ended inside, not with something typed or
 * chosen in its fields, and not while its command runs. Settings forgets a
 * section's changes once saved, a dialog over Settings closes alone, and the
 * palettes still close with a query typed. The rule itself is tested without
 * a window in dialog-dismiss.test.ts. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const OPEN = (selector: string) => `document.querySelector(${JSON.stringify(`${selector}[open]`)}) !== null`;
const CLOSED = (selector: string) => `document.querySelector(${JSON.stringify(`${selector}[open]`)}) === null`;
/** The window's top left corner, on every dialog's backdrop at this size. */
const OUTSIDE = { x: 12, y: 12 };
const NEW_WORKTREE = "dialog.worktree-dialog";
const SETTINGS = "dialog.settings-dialog";
const HOOK = "dialog.status-hook-dialog";

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("a click outside a dialog in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.resize(1280, 820);
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
	}, 30_000);

	const openNewWorktree = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${STORE}.getState().repositories[0].path, mode: "new" })`);
		await page.until(`document.querySelector("${NEW_WORKTREE}[open] input[name=name]") === document.activeElement`, "New worktree opened");
	};

	test("a click on the backdrop closes a dialog that has nothing typed in it", async () => {
		await openNewWorktree();
		await page.clickAt(OUTSIDE);
		await page.until(CLOSED(NEW_WORKTREE), "the click outside closed New worktree");
	}, 30_000);

	test("a press that starts inside and ends outside, or the other way round, leaves it open", async () => {
		await openNewWorktree();
		const title = await page.middle(`${NEW_WORKTREE}[open] .dialog-title`);
		await page.dragTo(title, OUTSIDE);
		await page.release();
		await page.dragTo(OUTSIDE, title);
		await page.release();
		// A press on the dialog's own edge is inside it too.
		const box = await page.evaluate<{ x: number; y: number }>(`(() => { const box = document.querySelector("${NEW_WORKTREE}[open]").getBoundingClientRect(); return { x: box.right - 2, y: box.top + 40 }; })()`);
		await page.clickAt(box);
		await page.clickAt(title);
		expect(await page.evaluate<boolean>(OPEN(NEW_WORKTREE))).toBe(true);
		await page.clickAt(OUTSIDE);
		await page.until(CLOSED(NEW_WORKTREE), "a whole click outside still closed it");
	}, 30_000);

	test("with a name typed it stays open, and Escape still closes it", async () => {
		await openNewWorktree();
		await page.type("half-typed");
		await page.clickAt(OUTSIDE);
		await page.clickAt(OUTSIDE);
		expect(await page.evaluate<boolean>(OPEN(NEW_WORKTREE))).toBe(true);
		expect(await page.evaluate<string>(`document.querySelector("${NEW_WORKTREE}[open] input[name=name]").value`)).toBe("half-typed");
		await page.press("Escape");
		await page.until(CLOSED(NEW_WORKTREE), "Escape closed it");
	}, 30_000);

	test("switching modes alone is not unsaved input, but a model picked from the list with Enter is", async () => {
		await openNewWorktree();
		await page.click(`${NEW_WORKTREE}[open] .mode-option:nth-child(3) .mode-radio`);
		await page.until(`document.querySelector("${NEW_WORKTREE}[open] .mode-option:nth-child(3) .mode-radio").checked`, "another mode showed");
		await page.clickAt(OUTSIDE);
		await page.until(CLOSED(NEW_WORKTREE), "the click outside closed it after only a mode switch");

		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${STORE}.getState().repositories[0].path, mode: "arena" })`);
		const model = `${NEW_WORKTREE}[open] .arena-group .model-field input`;
		await page.until(`document.querySelector("${model}") !== null`, "the arena form showed");
		await page.evaluate(`document.querySelector("${model}").focus()`);
		await page.until(`document.querySelectorAll("${NEW_WORKTREE}[open] .model-list [role=option]").length > 0`, "the models showed");
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`document.querySelector("${model}").value !== ""`, "Enter filled the field");
		await page.clickAt(OUTSIDE);
		expect(await page.evaluate<boolean>(OPEN(NEW_WORKTREE))).toBe(true);
	}, 30_000);

	test("while its command runs, neither a click outside nor Escape closes it", async () => {
		await openNewWorktree();
		await page.type("running-branch");
		await page.evaluate(`${ENGINE}.newWorktree = () => new Promise(resolve => { window.releaseCreate = resolve; })`);
		await page.click(`${NEW_WORKTREE}[open] button[type=submit]`);
		await page.until(`document.querySelector("${NEW_WORKTREE}[open] button[type=submit]")?.textContent === "Running"`, "the command was running");
		await page.clickAt(OUTSIDE);
		await page.press("Escape");
		expect(await page.evaluate<boolean>(OPEN(NEW_WORKTREE))).toBe(true);
		await page.evaluate(`window.releaseCreate({ outcome: "failed", failure: { command: null, diagnostic: "Stopped for the test.", output: null }, worktree: null, created: false, setupSkipped: false })`);
		await page.until(`document.querySelector("${NEW_WORKTREE}[open]")?.textContent.includes("Stopped for the test.") === true`, "the failure showed");
		await page.press("Escape");
		await page.until(CLOSED(NEW_WORKTREE), "Escape closed it once the run ended");
	}, 30_000);

	test("Settings stays open while a section has changes not yet saved, and closes once they are saved", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "notifications" })`);
		const box = `${SETTINGS}[open] .settings-panel:not([hidden]) input[type=checkbox]`;
		await page.until(`document.querySelector("${box}") !== null`, "Settings showed Notifications");
		await page.click(box);
		await page.clickAt(OUTSIDE);
		expect(await page.evaluate<boolean>(OPEN(SETTINGS))).toBe(true);
		await page.click(`${SETTINGS}[open] .settings-panel:not([hidden]) button[type=submit]`);
		await page.until(`document.querySelector("${SETTINGS}[open] .settings-panel:not([hidden])").textContent.includes("Saved")`, "the section saved");
		await page.clickAt(OUTSIDE);
		await page.until(CLOSED(SETTINGS), "the click outside closed Settings once saved");
	}, 30_000);

	test("Settings stays open after a change made with a button, such as removing an agent, until it is saved", async () => {
		await page.evaluate(`${STORE}.savePreferences({ agents: [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }] })`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "agents" })`);
		await page.until(`document.querySelectorAll("${SETTINGS}[open] .agent-remove").length === 2`, "the agents showed");
		await page.click(`${SETTINGS}[open] .agent-remove`);
		await page.until(`document.querySelectorAll("${SETTINGS}[open] .agent-remove").length === 1`, "the agent was removed from the draft");
		await page.clickAt(OUTSIDE);
		expect(await page.evaluate<boolean>(OPEN(SETTINGS))).toBe(true);
		await page.click(`${SETTINGS}[open] .settings-panel:not([hidden]) button[type=submit]`);
		await page.until(`${STORE}.getState().preferences.agents.length === 1`, "the section saved");
		await page.clickAt(OUTSIDE);
		await page.until(CLOSED(SETTINGS), "the click outside closed Settings once saved");
	}, 30_000);

	test("a click outside a dialog over Settings closes that dialog only", async () => {
		await page.evaluate(`${STORE}.savePreferences({ agents: [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }, { name: "Cursor CLI", command: "cursor-agent" }] })`);
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "agents" })`);
		const line = `.agent-rows > li:nth-child(3) .agent-status`;
		await page.until(`document.querySelector("${line}")?.textContent.includes("Off.") === true`, "the Cursor CLI row showed its hook");
		await page.evaluate(`document.querySelector("${line}").scrollIntoView({ block: "center" })`);
		await page.click(`${line} button`);
		await page.until(OPEN(HOOK), "the Turn on dialog opened");
		await page.clickAt(OUTSIDE);
		await page.until(CLOSED(HOOK), "the click outside closed the Turn on dialog");
		expect(await page.evaluate<boolean>(OPEN(SETTINGS))).toBe(true);
		await page.clickAt(OUTSIDE);
		await page.until(CLOSED(SETTINGS), "a second click outside closed Settings");
	}, 30_000);

	test("the command palette closes on a click outside with a query typed, but not for a press that started inside", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "palette" })`);
		await page.until(OPEN("dialog.palette"), "the palette opened");
		await page.type("new");
		const input = await page.middle("dialog.palette[open] .palette-input");
		await page.dragTo(input, OUTSIDE);
		await page.release();
		expect(await page.evaluate<boolean>(OPEN("dialog.palette"))).toBe(true);
		await page.clickAt(OUTSIDE);
		await page.until(CLOSED("dialog.palette"), "the click outside closed the palette");
	}, 30_000);
});
