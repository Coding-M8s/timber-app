import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { NEW_FILE_LABEL } from "../src/mainview/files-panel-format";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * New file in the file explorer, in a real browser over the mock engine
 * (issue 755): the header button, where the name box opens, Enter, Escape,
 * leaving it empty, and a refused name. The rest is tested without a window.
 */

const STORE = "window.timberTestStore";
const FILES = "#side-panel-rail-files";
const NEW_FILE = `[aria-label="${NEW_FILE_LABEL}"]`;
const BOX = ".files-tree-new-name";
const ROW = (path: string) => `[data-row=${JSON.stringify(path)}]`;
const BOX_SHOWN = `document.querySelector(${JSON.stringify(BOX)}) !== null`;
const BOX_FOCUSED = `document.activeElement?.matches(${JSON.stringify(BOX)}) === true`;
const BOX_LABEL = `document.querySelector(${JSON.stringify(BOX)})?.getAttribute("aria-label") ?? null`;
const OPEN_FILE = `(() => { const state = ${STORE}.getState(); const id = state.selection?.worktree; return state.tab === "workspace" && id ? state.files[state.shownDocs[id]]?.path ?? null : null; })()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("New file in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.reload();
		await page.until(`document.querySelector(${JSON.stringify(FILES)}) !== null`, "the Files button showed");
		await page.click(FILES);
		await page.until(`document.querySelector(${JSON.stringify(ROW("README.md"))}) !== null`, "the tree showed");
	}, 30_000);

	test("in the selected file's folder, Enter makes the file with its folders, selects its row, and gives the editor the keyboard", async () => {
		await page.click(ROW("docs"));
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs/plan.md"))}) !== null`, "docs opened");
		await page.click(ROW("docs/plan.md"));
		await page.click(NEW_FILE);
		await page.until(BOX_FOCUSED, "the name box took the keyboard");
		expect(await page.evaluate<string | null>(BOX_LABEL)).toBe("Name of the new file in docs");
		await page.type("drafts/next.ts");
		await page.press("Enter");
		await page.until(`${OPEN_FILE} === "docs/drafts/next.ts"`, "the new file opened");
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs/drafts/next.ts"))})?.getAttribute("tabindex") === "0"`, "its row is the tree's selected row");
		await page.until(`document.querySelector(".file-viewer .cm-content") === document.activeElement`, "the editor took the keyboard");
		expect(await page.evaluate<boolean>(BOX_SHOWN)).toBe(false);
		await page.type("export {};");
		expect(await page.evaluate<string>(`document.querySelector(".file-viewer .cm-content").textContent`)).toBe("export {};");
	}, 30_000);

	test("with nothing selected it opens at the top; a name that is there is refused under the box and stays typed; Escape makes nothing", async () => {
		await page.click(NEW_FILE);
		await page.until(BOX_FOCUSED, "the name box took the keyboard");
		expect(await page.evaluate<string | null>(BOX_LABEL)).toBe("Name of the new file");
		await page.type("README.md");
		// The tree's keys stay out of the box.
		await page.press("ArrowDown");
		await page.press("Enter");
		await page.until(`document.querySelector(".files-tree-new-problem")?.textContent === "README.md is there already. Nothing was made."`, "the refusal showed");
		expect(await page.evaluate<string>(`document.querySelector(${JSON.stringify(BOX)}).value`)).toBe("README.md");
		expect(await page.evaluate<boolean>(BOX_FOCUSED)).toBe(true);
		await page.type("?");
		expect(await page.evaluate<boolean>(`document.querySelector(".files-tree-new-problem") === null`)).toBe(true);
		await page.press("Enter");
		await page.until(`document.querySelector(".files-tree-new-problem")?.textContent === "README.md? has ?, which Windows does not allow in a name."`, "the bad name was refused");
		await page.press("Escape");
		await page.until(`!(${BOX_SHOWN})`, "the box closed");
		expect(await page.evaluate<string | null>(OPEN_FILE)).toBeNull();
		expect(await page.evaluate<boolean>(`document.querySelector('[data-view="files"]') !== null`)).toBe(true);
	}, 30_000);

	test("after the view was left, it opens in the open file's folder; Enter on an empty name says to type one", async () => {
		await page.click(ROW("docs"));
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs/plan.md"))}) !== null`, "docs opened");
		await page.click(ROW("docs/plan.md"));
		await page.until(`${OPEN_FILE} === "docs/plan.md"`, "the file opened");
		await page.click("#side-panel-rail-changes");
		await page.until(`document.querySelector('[data-view="changes"]') !== null`, "the Changes view showed");
		await page.click(FILES);
		await page.until(`document.querySelector(${JSON.stringify(ROW("docs/plan.md"))}) !== null`, "the files showed again");
		await page.click(NEW_FILE);
		await page.until(BOX_FOCUSED, "the name box took the keyboard");
		expect(await page.evaluate<string | null>(BOX_LABEL)).toBe("Name of the new file in docs");
		await page.press("Enter");
		await page.until(`document.querySelector(".files-tree-new-problem")?.textContent === "Type a name for the new file."`, "it said to type a name");
	}, 30_000);

	test("leaving the box empty cancels it", async () => {
		await page.click(NEW_FILE);
		await page.until(BOX_FOCUSED, "the name box took the keyboard");
		await page.click(ROW("README.md"));
		await page.until(`!(${BOX_SHOWN})`, "the box closed");
	}, 30_000);
});
