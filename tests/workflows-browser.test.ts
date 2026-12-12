import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The side panel's Workflows view (issue 831) in a real browser, over the
 * mock engine: the rail button and its key, only the list scrolling while
 * the page stays the window's height, and where a row's New worktree and
 * Edit go, and a workflow made with Add a workflow in the view. The rest is tested without a window, in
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
		expect(await page.evaluate(`({ section: ${DIALOG}.section, group: ${DIALOG}.group, workflow: ${DIALOG}.workflow })`)).toEqual({ section: "repository", group: "workflows", workflow: "review" });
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

	describe("Add a workflow", () => {
		const FORM = `document.querySelector('[data-view="workflows"] form.new-workflow')`;
		const ADD = `[data-add-workflow]`;
		const NO_DIALOG = `${DIALOG} === null`;
		const NAMES = `[...document.querySelectorAll('[data-view="workflows"] [data-workflow]')].map(row => row.dataset.workflow)`;
		const SAVED = `window.timberTestEngine.readTimberSettings({ scope: "repository", repository: "/work/timber" }).then(read => read.settings.values.workflows)`;
		const NAME_VALUE = `${FORM}?.querySelector("input")?.value`;

		async function openForm() {
			await page.click(ADD);
			await page.until(`${FORM} !== null && ${FORM}.querySelector("input") === document.activeElement`, "the form opened and its name took the keyboard");
			expect(await page.evaluate<boolean>(NO_DIALOG)).toBe(true);
		}
		const tickTracked = () => page.evaluate(`[...${FORM}.querySelectorAll("label.check")].find(label => label.textContent.includes("Change the tracked file")).click()`);
		const command = () => page.evaluate<string>(`${FORM}.querySelector(".dialog-command").textContent`);

		test("makes one in the view, without Settings: the command shows, the tracked file needs the say-so, and the new row takes the keyboard", async () => {
			await openForm();
			await page.type("ship");
			expect(await command()).not.toContain("--edit-tracked");
			// Held until the person agrees to change the tracked file.
			await page.click('form.new-workflow button[type="submit"]');
			expect(await page.evaluate<string[]>(`${SAVED}.then(Object.keys)`)).toEqual(["review", "triage", "explore"]);
			await tickTracked();
			await page.until(`${FORM}.querySelector(".dialog-command").textContent.includes("--edit-tracked")`, "the command said it changes the tracked file");
			await page.click('form.new-workflow button[type="submit"]');
			await page.until(`${FORM} === null && ${NAMES}.includes("ship")`, "the workflow was listed and the form closed");
			expect(await page.evaluate<string[]>(NAMES)).toEqual(["review", "triage", "explore", "ship"]);
			await page.until(`document.activeElement?.getAttribute("aria-label") === "New worktree with ship"`, "the new row took the keyboard");
			expect(await page.evaluate<Record<string, unknown>>(SAVED)).toMatchObject({ review: { agent: { command: "claude" } }, triage: { agent: false }, ship: { post_create: [] } });
			expect(await page.evaluate<boolean>(NO_DIALOG)).toBe(true);
		}, 30_000);

		test("Escape cancels it and gives the keyboard back to the button, and what is typed stays while the panel is hidden", async () => {
			await openForm();
			await page.type("ship");
			await page.click(BUTTON);
			await page.until(PANEL_HIDDEN, "the panel hid");
			await page.click(BUTTON);
			await page.until(`${NAME_VALUE} === "ship"`, "the form was still there");
			expect(await page.evaluate<string>(`document.activeElement?.id`)).toBe("side-panel-rail-workflows");
			await page.evaluate(`${FORM}.querySelector("input").focus()`);
			await page.press("Escape");
			await page.until(`${FORM} === null && document.activeElement?.matches(${JSON.stringify(ADD)})`, "the form closed");
			expect(await page.evaluate<boolean>(PANEL_HIDDEN)).toBe(false);
		}, 30_000);

		test("a file changed since is read again, keeping what was typed and what the file has now", async () => {
			await openForm();
			await page.type("ship");
			await tickTracked();
			await page.evaluate(`window.timberTestEngine.setTimberConfig("/work/timber", { workflows: { other: { post_create: [] } } })`);
			await page.click('form.new-workflow button[type="submit"]');
			await page.until(`${FORM}?.textContent.includes("These settings changed outside the app")`, "the conflict was said");
			await page.evaluate(`[...${FORM}.querySelectorAll("button")].find(button => button.textContent === "Read again").click()`);
			await page.until(`!${FORM}.textContent.includes("These settings changed outside the app")`, "the settings were read again");
			expect(await page.evaluate<string>(NAME_VALUE)).toBe("ship");
			await page.click('form.new-workflow button[type="submit"]');
			await page.until(`${FORM} === null`, "the form closed");
			expect(await page.evaluate<string[]>(`${SAVED}.then(Object.keys)`)).toEqual(["other", "ship"]);
		}, 30_000);

		test("does not open while the repository hides every workflow: says why, and offers Settings", async () => {
			await page.evaluate(`window.timberTestEngine.setTimberConfig("/work/timber", { workflows: false }); ${STORE}.readWorkflowList("/work/timber")`);
			await page.until(`${NAMES}.length === 0`, "no workflow was listed");
			await page.click(ADD);
			await page.until(`document.querySelector('[data-view="workflows"]').textContent.includes("This repository hides every workflow")`, "the reason showed");
			expect(await page.evaluate<boolean>(`${FORM} === null`)).toBe(true);
			expect(await page.evaluate<boolean>(`${SAVED}.then(saved => saved === false)`)).toBe(true);
		}, 30_000);

		test("the whole form fits the panel at its narrowest, and the page stays the window's height", async () => {
			await page.evaluate(`${STORE}.resizeChopsPanel(240)`);
			await openForm();
			await page.evaluate(`[...${FORM}.querySelectorAll("button")].find(button => button.textContent === "Add setup command").click()`);
			await page.evaluate(`[...${FORM}.querySelectorAll('input[type="radio"][value="set"]')].forEach(radio => radio.click())`);
			await page.until(`${FORM}.querySelectorAll(".preset-row").length === 2`, "the editor and the assistant showed their fields");
			const sizes = await page.evaluate<{ panel: number; sideways: boolean; page: number; window: number }>(`(() => {
				const body = document.querySelector(".workflows-panel-body");
				return { panel: document.getElementById("chops-panel").getBoundingClientRect().width, sideways: body.scrollWidth > body.clientWidth, page: document.documentElement.scrollHeight, window: innerHeight };
			})()`);
			expect(sizes).toMatchObject({ panel: 240, sideways: false });
			expect(sizes.page).toBe(sizes.window);
		}, 30_000);
	});
});
