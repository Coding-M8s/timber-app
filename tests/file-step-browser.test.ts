import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Previous file, Next file, and Diff in a file tab's title line (issue 1419)
 * in a real browser, over the mock engine: the files of the tree, the filter,
 * quick open, and search in files; unsaved edits; and where the keyboard and
 * a screen reader are after a step. The store's side is tested without a
 * window (file-step.test.ts). Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const FEATURE = `${STORE}.getState().repositories[0].worktrees[1]`;
const VIEWER = `document.querySelector(".file-viewer")`;
const PREVIOUS = `.file-viewer button[aria-label="Previous file"]`;
const NEXT = `.file-viewer button[aria-label="Next file"]`;
const DIFF = `.file-viewer button[data-diff]`;
const ROW = (path: string) => `[data-row=${JSON.stringify(path)}]`;
const SHOWN = `(() => { const state = ${STORE}.getState(); return state.files[state.shownDocs[state.selection.worktree] ?? ""]?.path ?? null; })()`;
const TABS = `Object.values(${STORE}.getState().files).map(view => view.path + (view.draft === null ? "" : " (draft)")).join(",")`;
const SAID = `${VIEWER}?.querySelector('[role="status"].visually-hidden')?.textContent ?? ""`;
const IN_VIEWER = `${VIEWER}?.contains(document.activeElement) === true`;
const DISABLED = (selector: string) => `document.querySelector(${JSON.stringify(selector)})?.disabled ?? null`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("stepping from a file tab in a real browser", () => {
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
		await page.evaluate(`${STORE}.select(${FEATURE}.id)`);
	}, 30_000);

	const shows = (path: string) => page.until(`${SHOWN} === ${JSON.stringify(path)} && ${VIEWER}?.getAttribute("aria-label") === ${JSON.stringify(`File ${path}`)}`, `${path} showed`);

	const openFromTree = async (...rows: string[]) => {
		await page.press("E", "ctrlShift");
		for (const row of rows) {
			await page.until(`document.querySelector(${JSON.stringify(ROW(row))}) !== null`, `${row} was in the tree`);
			await page.click(ROW(row));
		}
		await shows(rows.at(-1)!);
	};

	test("Diff shows only for a changed file and opens its diff", async () => {
		await openFromTree("README.md");
		// The changes are read while the file shows: wait for them, so a missing button is not one still to come.
		await page.until(`${STORE}.getState().changes?.files != null`, "the changes were read");
		expect(await page.evaluate<boolean>(`document.querySelector(${JSON.stringify(DIFF)}) === null`)).toBe(true);
		await page.click(ROW("src"));
		await page.until(`document.querySelector(${JSON.stringify(ROW("src/changed-1.ts"))}) !== null`, "src opened");
		await page.click(ROW("src/changed-1.ts"));
		await page.until(`document.querySelector(${JSON.stringify(DIFF)}) !== null`, "Diff showed");
		await page.click(DIFF);
		await page.until(`document.querySelector('.changes-diff[aria-label*="src/changed-1.ts"]') !== null`, "its diff showed");
	}, 30_000);

	test("Next and Previous go through the tree's files, and stop at its ends", async () => {
		await openFromTree("src", "src/changed-1.ts");
		expect(await page.evaluate<boolean>(DISABLED(PREVIOUS))).toBe(true);
		await page.click(NEXT);
		await shows("src/changed-2.ts");
		await page.until(`${SAID}.startsWith("src/changed-2.ts, file 2 of ")`, "the step was said");
		await page.until(IN_VIEWER, "the keyboard went into the file");
		await page.click(PREVIOUS);
		await shows("src/changed-1.ts");
		expect(await page.evaluate<string>(TABS)).toBe("src/changed-1.ts");
	}, 30_000);

	test("a step to rendered Markdown keeps the keyboard in the tab, and the last file has no next", async () => {
		await openFromTree("README.md");
		// The tree's order, case ignored: badge.svg, the ignored debug.log, logo.png, README.md, report.txt.
		await page.click(NEXT);
		await shows("report.txt");
		expect(await page.evaluate<boolean>(DISABLED(NEXT))).toBe(true);
		for (const path of ["README.md", "logo.png", "debug.log", "badge.svg"]) {
			await page.click(PREVIOUS);
			await shows(path);
			if (path !== "README.md") await page.until(IN_VIEWER, `the keyboard went into ${path}`);
		}
		for (const path of ["debug.log", "logo.png", "README.md"]) {
			await page.click(NEXT);
			await shows(path);
		}
		await page.until(`document.activeElement?.classList.contains("file-viewer-rendered") === true`, "the keyboard went into the rendered file");
	}, 30_000);

	test("the filtered files step past their folders", async () => {
		await page.press("E", "ctrlShift");
		await page.until(`document.querySelector('[aria-label="Filter files"]') !== null`, "the filter showed");
		await page.click(`[aria-label="Filter files"]`);
		await page.type("login");
		await page.until(`document.querySelector('[data-filtered-row="tests/feature/login.test.ts"]') !== null`, "the matches showed");
		await page.click(`[data-filtered-row="tests/feature/login.test.ts"]`);
		await shows("tests/feature/login.test.ts");
		await page.click(NEXT);
		await shows("tests/unit/login.test.ts");
	}, 30_000);

	test("Next goes through the files quick open listed", async () => {
		await page.press("P", "ctrl");
		await page.until(`document.querySelectorAll("dialog.quick-open .quick-open-row").length > 0`, "the files were listed");
		await page.type("changed");
		await page.until(`document.querySelectorAll("dialog.quick-open .quick-open-row").length === 3`, "three files matched");
		await page.press("Enter");
		await shows("src/changed-1.ts");
		await page.click(NEXT);
		await shows("src/changed-2.ts");
		await page.click(NEXT);
		await shows("src/changed-3.ts");
		expect(await page.evaluate<boolean>(DISABLED(NEXT))).toBe(true);
	}, 30_000);

	test("Next goes through the files search in files found, at each one's match", async () => {
		await page.evaluate(`(() => {
			${ENGINE}.setWorktreeFile(${FEATURE}.path, "find/one.txt", "needle\\nneedle again\\n");
			${ENGINE}.setWorktreeFile(${FEATURE}.path, "find/two.txt", "hay\\nneedle\\n");
		})()`);
		await page.press("F", "ctrlShift");
		await page.until(`document.querySelector("dialog.search-files[open]") !== null`, "search opened");
		await page.type("needle");
		await page.until(`document.querySelectorAll("dialog.search-files .search-files-row").length === 3`, "the matches showed");
		await page.press("Enter");
		await shows("find/one.txt");
		await page.click(NEXT);
		await shows("find/two.txt");
		await page.until(`document.querySelector(".text-editor-status span")?.textContent?.startsWith("Ln 2,") === true`, "the caret was on the match's line");
		expect(await page.evaluate<boolean>(DISABLED(NEXT))).toBe(true);
	}, 30_000);

	test("stepping from unsaved edits keeps them in their tab, and stepping back shows them", async () => {
		await openFromTree("src", "src/changed-1.ts");
		await page.until(`document.querySelector(".cm-content") !== null`, "the editor showed");
		await page.click(".cm-content");
		await page.type("typed ");
		await page.click(NEXT);
		await shows("src/changed-2.ts");
		expect(await page.evaluate<string>(TABS)).toBe("src/changed-1.ts (draft),src/changed-2.ts");
		await page.click(PREVIOUS);
		await shows("src/changed-1.ts");
		await page.until(`document.querySelector(".cm-content").textContent.includes("typed ")`, "the edits showed");
		expect(await page.evaluate<boolean>(`document.querySelector(".file-unsaved") !== null && ${STORE}.getState().dialog === null`)).toBe(true);
	}, 30_000);
});
