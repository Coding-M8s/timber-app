import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * Quick open in a real browser, over the mock engine: Ctrl+P from anywhere
 * and from a focused terminal, typing, the marked letters, `:line`, the
 * Files view's choice of ignored files, a file with unsaved edits, the
 * palette's row, and the key set in Settings, Shortcuts. Its ranking and
 * words are tested without a window (quick-open.test.ts). Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const BOX = `document.querySelector('dialog.quick-open[open]')`;
const OPEN = `${BOX} !== null`;
const CLOSED = `${BOX} === null`;
const ROWS = `[...document.querySelectorAll("dialog.quick-open .quick-open-row")].map(row => row.querySelector(".palette-label").textContent + (row.querySelector(".quick-open-folder") ? " " + row.querySelector(".quick-open-folder").textContent : "")).join(",")`;
const IN_BOX = `document.activeElement?.classList.contains("palette-input") === true && ${BOX}?.contains(document.activeElement) === true`;
const OPEN_FILE = `(() => { const state = ${STORE}.getState(); const id = state.selection?.worktree; return state.tab === "workspace" && id ? state.files[state.shownDocs[id]]?.path ?? null : null; })()`;
const STATUS = `document.querySelector(".text-editor-status span")?.textContent ?? null`;
const UNSAVED = `document.querySelector(".file-unsaved") !== null`;
const FEATURE = `${STORE}.getState().repositories[0].worktrees[1].id`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("quick open in a real browser", () => {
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
		await page.press("P", "ctrl");
		await page.until(OPEN, "quick open opened");
		await page.until(`document.querySelectorAll("dialog.quick-open .quick-open-row").length > 0`, "the files were listed");
	};

	test("the files opened lately come first under their heading, and the arrows go on into the others", async () => {
		const HEADINGS = `[...${BOX}.querySelectorAll(".palette-heading")].map(heading => heading.textContent).join(",")`;
		const ACTIVE = `${BOX}.querySelector(".quick-open-row.active .palette-label").textContent`;
		await openBox();
		expect(await page.evaluate<string>(HEADINGS)).toBe("");
		await page.press("Escape");
		await page.until(CLOSED, "Escape closed it");
		await page.evaluate(`${STORE}.openFile(${FEATURE}, "docs/plan.md")`);
		await openBox();
		expect(await page.evaluate<string>(HEADINGS)).toBe("Recently opened,Other files");
		expect((await page.evaluate<string>(ROWS)).split(",")[0]).toBe("plan.md docs");
		expect(await page.evaluate<string>(ACTIVE)).toBe("plan.md");
		await page.press("ArrowDown");
		await page.until(`${ACTIVE} !== "plan.md"`, "the highlight moved into the other files");
		expect(await page.evaluate<boolean>(`document.activeElement.getAttribute("aria-activedescendant") === ${BOX}.querySelector(".quick-open-row.active").id`)).toBe(true);
		await page.type("p");
		await page.until(`${HEADINGS} === ""`, "typing took the headings away");
		expect((await page.evaluate<string>(ROWS)).split(",")[0]).toBe("plan.md docs");
	}, 30_000);

	test("Ctrl+P opens it from anywhere, takes the keyboard, and closes it again, giving the keyboard back", async () => {
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		const before = await page.evaluate<string>(`document.activeElement.className`);
		await openBox();
		expect(await page.evaluate<boolean>(IN_BOX)).toBe(true);
		expect(await page.evaluate<string>(`${BOX}.querySelector(".quick-open-where").textContent`)).toBe(`in ${await page.evaluate<string>(`${STORE}.getState().repositories[0].worktrees[1].branch`)}`);
		await page.press("P", "ctrl");
		await page.until(CLOSED, "quick open closed");
		expect(await page.evaluate<string>(`document.activeElement.className`)).toBe(before);
		await openBox();
		await page.press("Escape");
		await page.until(CLOSED, "Escape closed it");
	}, 30_000);

	test("typing narrows the list and marks the letters; Enter opens the file in the File tab", async () => {
		await openBox();
		await page.type("plan");
		await page.until(`${ROWS} === "plan.md docs"`, "the search found docs/plan.md");
		expect(await page.evaluate<string>(`[...${BOX}.querySelectorAll(".quick-open-row.active mark")].map(mark => mark.textContent).join("")`)).toBe("plan");
		expect(await page.evaluate<string>(`${BOX}.querySelector(".palette-hint").textContent`)).toBe("Enter opens docs/plan.md.");
		await page.press("Enter");
		await page.until(CLOSED, "quick open closed");
		await page.until(`${OPEN_FILE} === "docs/plan.md"`, "the file opened in the File tab");
	}, 30_000);

	test("a pick replaces the preview tab, and with Always open a new tab each pick keeps its own (issue 910)", async () => {
		const TABS = `[...document.querySelectorAll(".doc-chip")].map(chip => chip.classList.contains("preview")).join(",")`;
		const pick = async (typed: string, path: string) => {
			await openBox();
			await page.type(typed);
			await page.until(`${ROWS}.startsWith("${typed}")`, `${typed} was found`);
			await page.press("Enter");
			await page.until(CLOSED, "quick open closed");
			await page.until(`${OPEN_FILE} === "${path}"`, `${path} opened`);
		};
		await pick("plan.md", "docs/plan.md");
		await pick("report.txt", "report.txt");
		await page.until(`${TABS} === "true"`, "one preview tab showed");
		await page.evaluate(`${STORE}.savePreferences({ fileOpensIn: "tab" })`);
		await pick("plan.md", "docs/plan.md");
		await pick("README.md", "README.md");
		await page.until(`${TABS} === "true,false,false"`, "two kept tabs showed beside the preview");
		await page.evaluate(`${STORE}.savePreferences({ fileOpensIn: "preview" })`);
	}, 30_000);

	test("the arrows move the highlight, and a query ending in :line opens the file at that line", async () => {
		await openBox();
		await page.type("re");
		await page.until(`${ROWS}.startsWith("README.md,report.txt")`, "README.md and report.txt were found");
		await page.press("ArrowDown");
		await page.until(`${BOX}.querySelector(".quick-open-row.active .palette-label").textContent === "report.txt"`, "report.txt was highlighted");
		await page.type("port.txt:42");
		await page.until(`${ROWS} === "report.txt"`, "only report.txt is left");
		expect(await page.evaluate<string>(`${BOX}.querySelector(".palette-hint").textContent`)).toBe("Enter opens report.txt at line 42.");
		await page.press("Enter");
		await page.until(`${OPEN_FILE} === "report.txt"`, "report.txt opened");
		await page.until(`${STATUS} === "Ln 42, Col 1"`, "the caret went to line 42");
	}, 30_000);

	test("ignored files are listed, marked, by default, and not once Show ignored files is turned off", async () => {
		await openBox();
		await page.type("debug");
		await page.until(`${ROWS} === "debug.log"`, "debug.log was listed");
		expect(await page.evaluate<boolean>(`${BOX}.querySelector(".quick-open-row.ignored .quick-open-ignored") !== null`)).toBe(true);
		await page.press("Escape");
		await page.until(CLOSED, "quick open closed");
		await page.evaluate(`${STORE}.savePreferences({ showIgnoredFiles: false })`);
		await openBox();
		await page.type("debug");
		await page.until(`${ROWS} === ""`, "debug.log was not listed");
		expect(await page.evaluate<string>(`${BOX}.querySelector(".palette-empty").textContent`)).toBe(`No files match "debug".`);
	}, 30_000);

	test("Ctrl+P from a focused terminal opens it", async () => {
		// Ctrl+T: a new terminal in the selected worktree, which takes the keyboard.
		await page.press("T", "ctrl");
		await page.until(`document.activeElement?.classList.contains("xterm-helper-textarea") === true`, "the terminal took the keyboard");
		await openBox();
		expect(await page.evaluate<boolean>(IN_BOX)).toBe(true);
		await page.press("Escape");
		await page.until(CLOSED, "quick open closed");
	}, 30_000);

	test("a file with unsaved edits keeps its tab, and the palette's row opens it with its key shown", async () => {
		await page.evaluate(`${STORE}.openFile(${FEATURE}, "report.txt")`);
		await page.until(`document.querySelector(".cm-content") !== null`, "the editor showed");
		await page.evaluate(`document.querySelector(".cm-content").focus()`);
		await page.type("x");
		await page.until(UNSAVED, "the file showed as unsaved");
		await openBox();
		await page.type("plan");
		await page.until(`${ROWS} === "plan.md docs"`, "the search found docs/plan.md");
		await page.press("Enter");
		// Typing kept report.txt's tab, so the file opens in a tab of its own and the edits stay, unasked (issue 746).
		await page.until(`${OPEN_FILE} === "docs/plan.md"`, "docs/plan.md opened in a tab of its own");
		expect(await page.evaluate<string | null>(`${STORE}.getState().dialog?.kind ?? null`)).toBeNull();
		expect(await page.evaluate<string[]>(`Object.values(${STORE}.getState().files).filter(view => view.draft !== null).map(view => view.path)`)).toEqual(["report.txt"]);

		await page.press("P", "ctrlShift");
		await page.until(`document.querySelector("dialog.palette[open] .palette-input") !== null`, "the palette opened");
		await page.type("quick open");
		const ROW = `[...document.querySelectorAll("dialog.palette .palette-row")].find(row => row.textContent.includes("Quick open a file"))`;
		await page.until(`${ROW} !== undefined`, "the palette found quick open");
		expect(await page.evaluate<string>(`${ROW}.querySelector(".palette-shortcut").textContent`)).toBe("Ctrl+P");
		await page.press("Enter");
		await page.until(OPEN, "the palette opened quick open");
	}, 30_000);

	test("Settings, Shortcuts lists it and takes a new key, and the new key opens it while Ctrl+P no longer does", async () => {
		await page.evaluate(`${STORE}.openDialog({ kind: "settings", section: "shortcuts" })`);
		const FIELD = `document.querySelector('.shortcut-field[data-shortcut="quick-open"]')`;
		await page.until(`${FIELD} !== null`, "the shortcut field showed");
		expect(await page.evaluate<string>(`${FIELD}.textContent`)).toContain("Quick open a file in the selected worktree");
		expect(await page.evaluate<string>(`${FIELD}.querySelector("input").value`)).toBe("Ctrl+P");
		await page.evaluate(`${FIELD}.querySelector("input").focus()`);
		await page.press("Q", "ctrlShift");
		await page.until(`${FIELD}.querySelector("input").value === "Ctrl+Shift+Q"`, "the new key showed");
		await page.evaluate(`${FIELD}.closest("form").querySelector('button[type="submit"]').click()`);
		await page.until(`${STORE}.getState().preferences.shortcuts["quick-open"] === "Ctrl+Shift+Q"`, "the key was saved");
		await page.evaluate(`${STORE}.closeDialog()`);
		await page.until(`${STORE}.getState().dialog === null`, "Settings closed");
		await page.press("P", "ctrl");
		expect(await page.evaluate<boolean>(CLOSED)).toBe(true);
		await page.press("Q", "ctrlShift");
		await page.until(OPEN, "the new key opened quick open");
		// Back as it was, for the other tests.
		await page.evaluate(`${STORE}.savePreferences({ shortcuts: {} })`);
	}, 30_000);
});
