import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Search in files in a real browser, over the mock engine: Ctrl+Shift+F
 * from anywhere, a focused terminal, and the text editor, typing, the marked
 * matches, opening a line with Enter and a click, a stale answer that comes
 * late, a file with unsaved edits, a long list in a short window, the
 * palette's row, and the key set in Settings, Shortcuts. Its words and marks
 * are tested without a window (search-files.test.ts). Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const BOX = `document.querySelector('dialog.search-files[open]')`;
const OPEN = `${BOX} !== null`;
const CLOSED = `${BOX} === null`;
const ROWS = `[...document.querySelectorAll("dialog.search-files .search-files-row")].map(row => row.querySelector(".search-files-place").textContent).join(",")`;
const ROW_COUNT = `document.querySelectorAll("dialog.search-files .search-files-row").length`;
const IN_BOX = `document.activeElement?.classList.contains("palette-input") === true && ${BOX}?.contains(document.activeElement) === true`;
const OPEN_FILE = `(() => { const state = ${STORE}.getState(); const id = state.selection?.worktree; return state.tab === "file" && id ? state.files[id]?.path ?? null : null; })()`;
const STATUS = `document.querySelector(".text-editor-status span")?.textContent ?? null`;
const UNSAVED = `document.querySelector(".file-unsaved") !== null`;
const FEATURE = `${STORE}.getState().repositories[0].worktrees[1].id`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("search in files in a real browser", () => {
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
		await page.evaluate(`${STORE}.select(${FEATURE})`);
	}, 30_000);

	const openBox = async () => {
		await page.press("F", "ctrlShift");
		await page.until(OPEN, "search in files opened");
		await page.until(IN_BOX, "the box took the keyboard");
	};

	test("Ctrl+Shift+F opens it from anywhere, named for the worktree, and closes it again, giving the keyboard back; so does Escape", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		const before = await page.evaluate<string>(`document.activeElement.className`);
		await openBox();
		expect(await page.evaluate<string>(`${BOX}.querySelector(".quick-open-where").textContent`)).toBe(`in ${await page.evaluate<string>(`${STORE}.getState().repositories[0].worktrees[1].branch`)}`);
		await page.press("F", "ctrlShift");
		await page.until(CLOSED, "search in files closed");
		expect(await page.evaluate<string>(`document.activeElement.className`)).toBe(before);
		await openBox();
		await page.press("Escape");
		await page.until(CLOSED, "Escape closed it");
	}, 30_000);

	test("typing finds the matching lines with their file and line, the text marked; Enter opens the file at the line", async () => {
		await openBox();
		await page.type("retry five");
		await page.until(`${ROWS} === "docs/plan.md:6"`, "the search found docs/plan.md line 6");
		expect(await page.evaluate<string>(`[...${BOX}.querySelectorAll(".search-files-row.active mark")].map(mark => mark.textContent).join("")`)).toBe("Retry five");
		expect(await page.evaluate<string>(`${BOX}.querySelector(".search-files-text").textContent`)).toBe("2. Retry five times, 250 ms apart.");
		expect(await page.evaluate<string>(`${BOX}.querySelector(".palette-hint").textContent`)).toBe("Enter opens docs/plan.md at line 6.");
		await page.press("Enter");
		await page.until(CLOSED, "search in files closed");
		await page.until(`${OPEN_FILE} === "docs/plan.md"`, "the file opened in the File tab");
		await page.until(`${STATUS} === "Ln 6, Col 4"`, "the caret went to the match");
	}, 30_000);

	test("a click opens the line clicked, and a capital letter minds case", async () => {
		await openBox();
		await page.type("expect(check");
		await page.until(`${ROWS} === "tests/unit/login.test.ts:2,tests/unit/login.test.ts:3"`, "both lines were found");
		await page.click(`dialog.search-files .search-files-row:nth-child(2)`);
		await page.until(`${OPEN_FILE} === "tests/unit/login.test.ts"`, "the file opened");
		await page.until(`${STATUS} === "Ln 3, Col 2"`, "the caret went to the clicked line");
		await openBox();
		await page.type("Checked");
		await page.until(`document.querySelector("dialog.search-files .palette-empty")?.textContent === 'No file holds "Checked".'`, "nothing matched with a capital C");
	}, 30_000);

	test("each keystroke stops the search still running, and a stale answer that comes late never replaces newer results", async () => {
		await page.evaluate(`${ENGINE}.holdTextSearch("line 1")`);
		await openBox();
		await page.type("line 1");
		await page.until(`${ENGINE}.textSearches().queries.includes("line 1")`, "the first search started");
		const stops = await page.evaluate<number>(`${ENGINE}.textSearches().stops`);
		await page.type("2");
		await page.until(`${ROWS} === "report.txt:12,report.txt:120"`, "the newer search showed");
		expect(await page.evaluate<number>(`${ENGINE}.textSearches().stops`)).toBeGreaterThan(stops);
		await page.evaluate(`${ENGINE}.releaseTextSearch("line 1")`);
		// Time for the late answer to arrive and be drawn, were it kept.
		await page.evaluate(`new Promise(resolve => setTimeout(resolve, 300))`);
		expect(await page.evaluate<string>(ROWS)).toBe("report.txt:12,report.txt:120");
	}, 30_000);

	test("Ctrl+Shift+F from a focused terminal and from the text editor opens it, and the editor's own search does not", async () => {
		await page.press("T", "ctrl");
		await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea") === true`, "the terminal took the keyboard");
		await openBox();
		await page.press("Escape");
		await page.until(CLOSED, "search in files closed");
		await page.evaluate(`${STORE}.openFile(${FEATURE}, "report.txt")`);
		await page.until(`document.querySelector(".cm-content") !== null`, "the editor showed");
		await page.evaluate(`document.querySelector(".cm-content").focus()`);
		await openBox();
		expect(await page.evaluate<boolean>(`document.querySelector(".cm-search") === null`)).toBe(true);
	}, 30_000);

	test("a file with unsaved edits asks first, and the palette's row opens it with its key shown", async () => {
		await page.evaluate(`${STORE}.openFile(${FEATURE}, "report.txt")`);
		await page.until(`document.querySelector(".cm-content") !== null`, "the editor showed");
		await page.evaluate(`document.querySelector(".cm-content").focus()`);
		await page.type("x");
		await page.until(UNSAVED, "the file showed as unsaved");
		await openBox();
		await page.type("retry five");
		await page.until(`${ROWS} === "docs/plan.md:6"`, "the search found docs/plan.md");
		await page.press("Enter");
		await page.until(`${STORE}.getState().dialog?.kind === "unsaved-file"`, "the unsaved edits were asked about");
		expect(await page.evaluate<string | null>(OPEN_FILE)).toBe("report.txt");
		await page.evaluate(`${STORE}.closeDialog()`);

		await page.press("P", "ctrlShift");
		await page.until(`document.querySelector("dialog.palette[open] .palette-input") !== null`, "the palette opened");
		await page.type("search in files");
		const ROW = `[...document.querySelectorAll("dialog.palette .palette-row")].find(row => row.textContent.includes("Search in files"))`;
		await page.until(`${ROW} !== undefined`, "the palette found search in files");
		expect(await page.evaluate<string>(`${ROW}.querySelector(".palette-shortcut").textContent`)).toBe("Ctrl+Shift+F");
		await page.press("Enter");
		await page.until(OPEN, "the palette opened search in files");
	}, 30_000);

	test("many matches scroll inside the box in a short window, the page staying the window's height, and the line under the list says only the first are shown", async () => {
		const [width, height] = await page.evaluate<[number, number]>("[innerWidth, innerHeight]");
		await page.resize(1270, 480);
		try {
			await openBox();
			await page.type("compute(");
			await page.until(`${ROW_COUNT} === 500`, "the first 500 matches showed");
			expect(await page.evaluate<string>(`${BOX}.querySelector(".palette-hint").textContent`)).toBe("Only the first 500 matches are shown.");
			for (let step = 0; step < 30; step++) await page.press("ArrowUp");
			const sizes = await page.evaluate<{ page: number; window: number; list: boolean; position: string }>(`({
				page: document.documentElement.scrollHeight, window: innerHeight,
				list: ${BOX}.querySelector(".search-files-list").scrollHeight > ${BOX}.querySelector(".search-files-list").clientHeight,
				position: getComputedStyle(${BOX}.querySelector(".search-files-list")).position,
			})`);
			expect(sizes).toEqual({ page: 480, window: 480, list: true, position: "relative" });
		} finally {
			await page.resize(width, height);
		}
	}, 30_000);

	test("Settings, Shortcuts lists it and takes a new key, and the new key opens it while Ctrl+Shift+F no longer does", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "shortcuts" })`);
		const FIELD = `document.querySelector('.shortcut-field[data-shortcut="search-files"]')`;
		await page.until(`${FIELD} !== null`, "the shortcut field showed");
		expect(await page.evaluate<string>(`${FIELD}.textContent`)).toContain("Search the text of every file in the selected worktree");
		expect(await page.evaluate<string>(`${FIELD}.querySelector("input").value`)).toBe("Ctrl+Shift+F");
		await page.evaluate(`${FIELD}.querySelector("input").focus()`);
		await page.press("O", "ctrlShift");
		await page.until(`${FIELD}.querySelector("input").value === "Ctrl+Shift+O"`, "the new key showed");
		await page.evaluate(`${FIELD}.closest("form").querySelector('button[type="submit"]').click()`);
		await page.until(`${STORE}.getState().preferences.shortcuts["search-files"] === "Ctrl+Shift+O"`, "the key was saved");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(`${STORE}.getState().dialog === null`, "Settings closed");
		await page.press("F", "ctrlShift");
		expect(await page.evaluate<boolean>(CLOSED)).toBe(true);
		await page.press("O", "ctrlShift");
		await page.until(OPEN, "the new key opened search in files");
		// Back as it was, for the other tests.
		await page.evaluate(`${STORE}.savePreferences({ shortcuts: {} })`);
	}, 30_000);
});
