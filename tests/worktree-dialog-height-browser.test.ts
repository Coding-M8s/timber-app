import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sampleWorkflows } from "../src/mainview/engine/mock-workflows";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * New worktree and Start work take the height of what they show, up to the
 * window's (issue 1202): a tall window shows every workflow's fields without a
 * scroll bar, a short one scrolls the fields between the header and the
 * footer, and a size a person dragged stays. Layout needs a real browser, so
 * this is skipped where none is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const TIMBER = JSON.stringify("/work/timber");
const DIALOG = `document.querySelector("dialog[open]")`;
const WORKFLOWS = [
	{ name: "implement", description: "Implement the issue", agent: { kind: "command", command: "claude-personal", args: ["/implement"] } },
	...sampleWorkflows,
];
/** None first, then every workflow. */
const PICKS = ["", ...WORKFLOWS.map(workflow => workflow.name)];
const TIM_91 = `document.querySelector('.issues-board [data-issue-url="https://example.atlassian.net/browse/TIM-91"]')?.closest("li, tr")?.querySelector(".issue-card-start-work")`;

interface Layout { fieldsScroll: boolean; dialogScrolls: boolean; inside: boolean; footerInside: boolean; page: number; width: number; height: number }

const LAYOUT = `(() => {
	const dialog = ${DIALOG};
	const body = dialog.querySelector(".dialog-body");
	const box = dialog.getBoundingClientRect();
	const foot = dialog.querySelector(".dialog-foot").getBoundingClientRect();
	return {
		fieldsScroll: body.scrollHeight > body.clientHeight,
		dialogScrolls: dialog.scrollHeight > dialog.clientHeight,
		inside: box.top >= 0 && box.bottom <= innerHeight,
		footerInside: foot.top >= box.top && foot.bottom <= box.bottom + 0.5,
		page: document.scrollingElement.scrollHeight,
		width: box.width,
		height: box.height,
	};
})()`;

/** Set a field of the open dialog as a person's change does, so React hears it. */
const setField = (selector: string, prototype: string, event: string, value: string) => `(() => {
	const field = ${DIALOG}.querySelector(${JSON.stringify(selector)});
	Object.getOwnPropertyDescriptor(${prototype}.prototype, "value").set.call(field, ${JSON.stringify(value)});
	field.dispatchEvent(new Event(${JSON.stringify(event)}, { bubbles: true }));
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the height of New worktree and Start work", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.resize(1280, 1200);
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`${ENGINE}.setWorkflows(${TIMBER}, ${JSON.stringify({ ok: true, workflows: WORKFLOWS })})`);
	}, 30_000);

	afterEach(async () => {
		await page.evaluate(`${STORE}.closeDialog()`);
	});

	const layout = () => page.evaluate<Layout>(LAYOUT);
	const opened = () => page.until(`${DIALOG}?.querySelector('select[name=workflow] option[value=implement]') != null && ${DIALOG}.querySelector("select[name=agent]") != null`, "the dialog read the workflows");

	const openNewWorktree = async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "new-worktree", repository: ${TIMBER}, mode: "new" })`);
		await opened();
	};

	const openStartWork = async () => {
		await page.evaluate(`${STORE}.openBoard(${TIMBER})`);
		await page.evaluate(`${STORE}.pickBoardTracker(${TIMBER}, "jira")`);
		await page.until(`${TIM_91} != null`, "TIM-91 offers Start work");
		await page.evaluate(`${TIM_91}.click()`);
		await opened();
	};

	const pickWorkflow = async (name: string) => {
		await page.evaluate(setField("select[name=workflow]", "HTMLSelectElement", "change", name));
		const shown = name === "" ? `!${DIALOG}.textContent.includes("--workflow")` : `${DIALOG}.textContent.includes(${JSON.stringify(`--workflow ${name} `)})`;
		await page.until(shown, `the footer passed ${name || "no workflow"}`);
	};

	/** Every workflow, in the open dialog, with nothing scrolling. */
	const everyWorkflowFits = async (where: string) => {
		for (const workflow of PICKS) {
			await pickWorkflow(workflow);
			const seen = await layout();
			expect({ where, workflow, ...seen, width: 600, height: 0 }).toEqual({ where, workflow, fieldsScroll: false, dialogScrolls: false, inside: true, footerInside: true, page: 1200, width: 600, height: 0 });
		}
	};

	test("a tall window shows New worktree's two modes and Start work with any workflow without a scroll bar", async () => {
		await openNewWorktree();
		await everyWorkflowFits("New branch");
		await page.evaluate(`${DIALOG}.querySelector(".mode-option:nth-child(2) .mode-radio").click()`);
		await page.until(`${DIALOG}.querySelector(".branch-box") != null`, "Existing branch showed");
		await everyWorkflowFits("Existing branch");
		await page.evaluate(`${STORE}.closeDialog()`);
		await openStartWork();
		await everyWorkflowFits("Start work");
	}, 60_000);

	test("the dialog grows with a workflow's Prompt field, and a longer prompt stays in its field", async () => {
		await openNewWorktree();
		const none = (await layout()).height;
		await pickWorkflow("implement");
		expect(await page.evaluate<string>(`${DIALOG}.querySelector("textarea[name=workflow-prompt]").value`)).toBe("/implement");
		expect((await layout()).height).toBeGreaterThan(none);
		await page.evaluate(setField("textarea[name=workflow-prompt]", "HTMLTextAreaElement", "input", "one\ntwo\nthree\nfour\nfive\nsix"));
		await page.until(`${DIALOG}.querySelector(".dialog-foot").textContent.includes("six")`, "the footer showed the edit");
		expect(await layout()).toMatchObject({ fieldsScroll: false, dialogScrolls: false, inside: true, footerInside: true });
	}, 30_000);

	test("a shorter window keeps the dialog inside it: the fields scroll, the footer and the progress stay in view, and the page does not scroll", async () => {
		await openNewWorktree();
		await pickWorkflow("implement");
		await page.resize(1280, 600);
		expect(await layout()).toMatchObject({ fieldsScroll: true, dialogScrolls: false, inside: true, footerInside: true, page: 600 });
		await page.evaluate(setField("input[name=name]", "HTMLInputElement", "input", "feat/short-window"));
		await page.evaluate(`(() => { ${ENGINE}.newWorktree = () => new Promise(() => {}); })()`);
		await page.evaluate(`${DIALOG}.querySelector("button[type=submit]").click()`);
		await page.until(`${DIALOG}.querySelector(".dialog-progress") != null`, "the command was running");
		expect(await page.evaluate<boolean>(`(() => { const status = ${DIALOG}.querySelector(".dialog-status"); return status.scrollHeight <= status.clientHeight; })()`)).toBe(true);
		expect(await layout()).toMatchObject({ inside: true, footerInside: true, page: 600 });
	}, 30_000);

	test("a long failure leaves the fields their room", async () => {
		await openNewWorktree();
		await pickWorkflow("implement");
		await page.evaluate(setField("input[name=name]", "HTMLInputElement", "input", "feat/long-failure"));
		const failure = { command: null, diagnostic: "Stopped for the test. ".repeat(400), output: null };
		await page.evaluate(`(() => { ${ENGINE}.newWorktree = async () => (${JSON.stringify({ outcome: "failed", failure, worktree: null, created: false, setupSkipped: false })}); })()`);
		await page.evaluate(`${DIALOG}.querySelector("button[type=submit]").click()`);
		await page.until(`${DIALOG}.querySelector(".failure-title") != null`, "the failure showed");
		const heights = await page.evaluate<{ body: number; status: number }>(`({ body: ${DIALOG}.querySelector(".dialog-body").clientHeight, status: ${DIALOG}.querySelector(".dialog-status").clientHeight })`);
		expect(heights.status).toBeLessThanOrEqual(Math.ceil((1200 - 48) * 0.45));
		expect(heights.body).toBeGreaterThan(300);
		expect(await layout()).toMatchObject({ inside: true, footerInside: true, page: 1200 });
	}, 30_000);

	test("a dialog the person resized keeps their size when a workflow is picked", async () => {
		await openNewWorktree();
		// Inside the rounded corner, whose very pixel WebKit gives to the backdrop, and near enough to take both edges.
		const corner = await page.evaluate<{ x: number; y: number }>(`(() => { const box = ${DIALOG}.getBoundingClientRect(); return { x: box.right - 1, y: box.bottom - 10 }; })()`);
		await page.dragTo(corner, { x: corner.x + 60, y: corner.y - 120 });
		await page.release();
		const sized = await layout();
		expect(sized.width).toBeGreaterThan(600);
		for (const workflow of ["implement", "triage", ""]) {
			await pickWorkflow(workflow);
			const seen = await layout();
			expect({ workflow, width: seen.width, height: seen.height, inside: seen.inside, footerInside: seen.footerInside }).toEqual({ workflow, width: sized.width, height: sized.height, inside: true, footerInside: true });
		}
	}, 30_000);
});
