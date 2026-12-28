import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * A task clicked in a rendered Markdown file, as its tab is mounted in a
 * pane (issue 906): a real click reaches the box, and the file is saved with
 * only that task flipped, in a preview tab, a kept tab, and a pane that did
 * not have the focus. A box that cannot be ticked says why in its tooltip.
 * Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const WORKTREE = `${STORE}.getState().repositories[0].worktrees.find(worktree => worktree.id === ${STORE}.getState().selection.worktree)`;
const VIEW = `${STORE}.getState().files[${STORE}.getState().shownDocs[${WORKTREE}.id]]`;
const FIRST = ".file-viewer-rendered .markdown-checkbox";
const TERMINAL_PANE = "[data-pane]:has(.terminal-screen)";
const FILE_PANE_FOCUSED = `document.querySelector("[data-pane]:has(.file-viewer)").contains(document.activeElement)`;

const TODO = "# Tasks\n\n- [ ] one\n- [x] two\n";
const TICKED = "# Tasks\n\n- [x] one\n- [x] two\n";

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("a task clicked in a rendered Markdown file", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
		await page.resize(1280, 800);
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().selection !== null`, "a worktree was selected");
		// Every save the window asks for, with its text.
		await page.evaluate(`(() => {
			window.savedTexts = [];
			const write = ${ENGINE}.writeWorktreeFile;
			${ENGINE}.writeWorktreeFile = request => {
				window.savedTexts.push(request.text);
				return write.call(${ENGINE}, request);
			};
		})()`);
	}, 30_000);

	async function openTasks(kept: boolean) {
		await page.evaluate(`(() => {
			${ENGINE}.setWorktreeFile(${WORKTREE}.path, "tasks.md", ${JSON.stringify(TODO)});
			${STORE}.openFile(${WORKTREE}.id, "tasks.md", undefined, undefined, { sticky: ${kept} });
		})()`);
		await page.until(`document.querySelectorAll(${JSON.stringify(FIRST)}).length === 2`, "the tasks showed");
		expect(await page.evaluate<boolean>(`${VIEW}.preview`)).toBe(!kept);
	}

	/** Click the first task, and wait until it shows as `done` and its box can be clicked again. */
	async function clickFirst(done: boolean) {
		await page.click(FIRST);
		await page.until(`(box => box.checked === ${done} && !box.disabled)(document.querySelector(${JSON.stringify(FIRST)}))`, `the task showed as ${done ? "done" : "not done"}`);
	}

	const savedTexts = () => page.evaluate<string[]>("window.savedTexts");
	const onDisk = () => page.evaluate<string>(`${ENGINE}.readWorktreeFileNow(${WORKTREE}.path, "tasks.md")`);

	for (const kept of [false, true]) {
		const tab = kept ? "a kept tab" : "a preview tab";

		test(`in ${tab}, a click ticks the task and saves the file, and another unticks it`, async () => {
			await openTasks(kept);
			await clickFirst(true);
			expect(await savedTexts()).toEqual([TICKED]);
			expect(await onDisk()).toBe(TICKED);
			await clickFirst(false);
			expect(await savedTexts()).toEqual([TICKED, TODO]);
			expect(await onDisk()).toBe(TODO);
		}, 30_000);

		test(`in ${tab} of a pane without the focus, the first click ticks the task`, async () => {
			await page.evaluate(`${STORE}.openTerminal({ repository: ${STORE}.getState().repositories[0].path, worktree: ${WORKTREE}.path, cols: 80, rows: 24 })`);
			await page.until(`document.querySelector(".terminal-screen .xterm textarea") !== null`, "a terminal showed");
			await page.evaluate(`document.querySelector(".terminal-screen .xterm textarea").focus()`);
			await page.press("D", "ctrlShift");
			await page.until(`document.querySelectorAll(".terminal-screen .xterm").length === 2`, "a second pane showed its terminal");
			await openTasks(kept);
			await page.until(`document.querySelector(${JSON.stringify(TERMINAL_PANE)}) !== null`, "a terminal showed beside the file");
			await page.click(`${TERMINAL_PANE} .terminal-screen`);
			await page.until(`document.querySelector(${JSON.stringify(TERMINAL_PANE)}).contains(document.activeElement)`, "the terminal's pane had the keyboard");
			expect(await page.evaluate<boolean>(FILE_PANE_FOCUSED)).toBe(false);
			await clickFirst(true);
			expect(await savedTexts()).toEqual([TICKED]);
		}, 30_000);
	}

	test("with unsaved edits, a click saves nothing and the box's tooltip says why", async () => {
		await openTasks(true);
		await page.evaluate(`(() => {
			const id = ${VIEW}.id;
			${STORE}.editFile(id);
			${STORE}.changeDraft(id, ${JSON.stringify(`${TODO}typed\n`)});
			${STORE}.showFileAs(id, "rendered");
		})()`);
		await page.until(`document.querySelector(${JSON.stringify(FIRST)})?.disabled === true`, "the box was disabled");
		await page.click(FIRST);
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(FIRST)}).title`)).toBe("Not done. This file has unsaved edits. Save or discard them to tick a task.");
		expect(await savedTexts()).toEqual([]);
	}, 30_000);
});
