import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The side panel's Workflows view (issue 831) in a real browser, over the
 * mock engine: the rail button and its key, only the list scrolling while
 * the page stays the window's height, and where a row's New worktree and
 * Edit and Add a workflow go. The rest is tested without a window, in
 * workflows-panel.test.tsx. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const BUTTON = "#side-panel-rail-workflows";
const LISTED = `document.querySelector('[data-view="workflows"] [data-workflow="review"]') !== null`;
const PANEL_HIDDEN = `document.getElementById("chops-panel") === null`;
const DIALOG = `${STORE}.getState().dialog`;
/** The legend of the workflow form open in Settings, or null. */
const FORM_LEGEND = `document.querySelector(".settings-panel:not([hidden]) .workflow-form legend")?.textContent ?? null`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the Workflows view in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(BUTTON)}) !== null`, "the Workflows rail button showed");
		await page.click(BUTTON);
		await page.until(LISTED, "the workflows were read");
	}, 30_000);

	test("the rail button and Ctrl+Shift+O show and hide it, and the key gives the keyboard to the first row", async () => {
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('[data-view="workflows"] [data-workflow]')].map(row => row.dataset.workflow)`)).toEqual(["review", "triage", "explore"]);
		await page.press("O", "ctrlShift");
		await page.until(PANEL_HIDDEN, "the panel hid");
		await page.press("O", "ctrlShift");
		await page.until(LISTED, "the workflows showed again");
		await page.until(`document.activeElement?.getAttribute("aria-label") === "New worktree with review"`, "the first row's button took the keyboard");
	}, 30_000);

	test("only the list scrolls: the page stays the window's height", async () => {
		await page.resize(900, 260);
		try {
			const sizes = await page.evaluate<{ page: number; window: number; scrolls: boolean; position: string }>(`(() => {
				const body = document.querySelector(".workflows-panel-body");
				return { page: document.documentElement.scrollHeight, window: innerHeight, scrolls: body.scrollHeight > body.clientHeight, position: getComputedStyle(body).position };
			})()`);
			expect(sizes).toEqual({ page: 260, window: 260, scrolls: true, position: "relative" });
		} finally {
			await page.resize(1100, 640);
		}
	}, 30_000);

	test("New worktree opens the dialog with the workflow picked, and its command shows --workflow before it runs", async () => {
		await page.click('[aria-label="New worktree with review"]');
		await page.until(`${DIALOG}?.kind === "new-worktree" && ${DIALOG}.workflow === "review"`, "New worktree opened with review");
		await page.until(`document.querySelector('select[name="workflow"]')?.value === "review"`, "the Workflow field picked review");
		expect(await page.evaluate<string>(`document.querySelector('.dialog-command[aria-label="Command that will run"]').textContent`)).toContain("--workflow review");
	}, 30_000);

	test("Edit opens the repository's settings at that workflow's form", async () => {
		await page.click('[aria-label="Edit review"]');
		await page.until(`${DIALOG}?.kind === "settings"`, "Settings opened");
		expect(await page.evaluate(`({ section: ${DIALOG}.section, group: ${DIALOG}.group, workflow: ${DIALOG}.workflow })`)).toEqual({ section: "repository", group: "workflows", workflow: { kind: "edit", name: "review" } });
		await page.until(`${FORM_LEGEND} === "Edit review"`, "the review workflow's form opened");
	}, 30_000);

	test("Edit on a workflow the repository takes from the machine opens the machine's settings at its form", async () => {
		await page.evaluate(`(async () => {
			const engine = window.timberTestEngine;
			const read = await engine.readTimberSettings({ scope: "machine", repository: null });
			const values = { ...read.settings.values, workflows: { ship: { description: "Release", post_create: [] } } };
			await engine.saveTimberSettings({ scope: "machine", repository: null, revision: read.settings.revision, values, editTracked: false, saveWorkflows: true });
			await ${STORE}.readWorkflowList("/work/timber");
		})()`);
		await page.until(`document.querySelector('[data-view="workflows"] [data-workflow="ship"]') !== null`, "the machine's workflow was listed");
		await page.click('[aria-label="Edit ship"]');
		await page.until(`${DIALOG}?.kind === "settings"`, "Settings opened");
		expect(await page.evaluate<string>(`${DIALOG}.section`)).toBe("machine");
		await page.until(`${FORM_LEGEND} === "Edit ship"`, "the ship workflow's form opened");
	}, 30_000);

	test("Add a workflow opens a new workflow's form, and a workflow saved there is listed once Settings closes", async () => {
		await page.click(".workflows-add button");
		await page.until(`${FORM_LEGEND} === "New workflow"`, "a new workflow's form opened");
		await page.evaluate(`window.timberTestEngine.setWorkflows("/work/timber", { ok: true, workflows: [{ name: "ship", description: "Release", agent: { kind: "none" } }] })`);
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(`document.querySelector('[data-view="workflows"] [data-workflow="ship"]') !== null`, "the list was read again");
	}, 30_000);
});
