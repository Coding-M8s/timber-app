import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { sampleSpreadEdit } from "../src/mainview/engine/mock-file-changes";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The diff tab's search (Ctrl+F) in a real browser, over the mock engine:
 * opening it from the keyboard, stepping through the matches and scrolling
 * to them, Unified and Split, unchanged lines opened, the selection, and
 * Escape leaving a note being written and a drag alone. The matching is
 * tested without a window, in ./diff-search.test.ts. Skipped where no
 * browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const PATH = "src/spread.ts";
/** 200 lines, six edited. Each edited line becomes "export const lineN = N * 10;". The lines between hunks are unchanged lines, not shown until opened. */
const SPREAD = sampleSpreadEdit(PATH, 200, [6, 24, 60, 100, 150, 190]);

const FIELD = `document.querySelector(".diff-find-bar .text-editor-find-field")`;
const COUNT = `(document.querySelector(".diff-find-bar .text-editor-find-count")?.textContent ?? null)`;
const CURRENT = `[...document.querySelectorAll(".diff-match.current")].map(mark => mark.textContent).join("")`;
/** Whether the window stays its own height, every panel scrolling inside it. */
const WINDOW_FITS = "document.scrollingElement.scrollHeight <= innerHeight && document.body.scrollHeight <= innerHeight";
/**
 * Whether the match stepped to is inside the diff's visible lines. Within a
 * pixel: in a pane under the chips the diff can start part way through one,
 * and the browser scrolls by whole pixels.
 */
const CURRENT_IN_VIEW = `(() => {
	const mark = document.querySelector(".diff-match.current")?.getBoundingClientRect();
	const body = document.querySelector(".diff-body").getBoundingClientRect();
	return mark !== undefined && mark.top >= body.top - 1 && mark.bottom <= body.bottom + 1;
})()`;

describe.skipIf(browserPath === null || process.platform === "win32")("searching the diff in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1500, 500);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${ENGINE}.setFileChanges(feature.path, ${JSON.stringify([SPREAD])});
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("uncommitted");
		})()`);
		await page.until(`document.querySelectorAll(".change-file").length === 1`, "the file was listed");
		// A real click, so the keyboard is on the file's row in the side panel, not in the diff.
		await page.click(`.change-file[title="${PATH}"]`);
		await page.until(`document.querySelectorAll(".diff-gap").length > 0`, "the diff showed");
	}, 30_000);

	async function openSearch() {
		await page.press("F", "ctrl");
		await page.until(`document.activeElement === ${FIELD}`, "the search field took the keyboard");
	}

	async function search(text: string) {
		await openSearch();
		await page.evaluate(`${FIELD}.select()`);
		await page.type(text);
	}

	test("Ctrl+F opens the bar; Enter, Shift+Enter, and F3 step through the matches, wrapping, each scrolled into view; Escape gives the keyboard back to the diff", async () => {
		await search("* 10;");
		await page.until(`${COUNT} === "6 matches"`, "the matches were counted");
		// One mark for each match, around its code's colors. Only the lines near the view are drawn.
		const marks = await page.evaluate<string[]>(`[...document.querySelectorAll("mark.diff-match")].map(mark => mark.textContent)`);
		expect(marks.length).toBeGreaterThan(0);
		expect(new Set(marks)).toEqual(new Set(["* 10;"]));
		// The bar is inside the diff panel, above its lines, and the window keeps its height.
		expect(await page.evaluate<boolean>(`document.querySelector(".changes-diff > .diff-find-bar + .diff-body") !== null`)).toBe(true);
		expect(await page.evaluate<boolean>(WINDOW_FITS)).toBe(true);

		await page.press("Enter");
		await page.until(`${COUNT} === "1 of 6"`, "Enter went to the first match");
		expect(await page.evaluate<string>(CURRENT)).toBe("* 10;");
		for (const at of [2, 3, 4, 5, 6]) {
			await page.press("Enter");
			await page.until(`${COUNT} === "${at} of 6"`, `Enter went to match ${at}`);
		}
		await page.until(CURRENT_IN_VIEW, "the last match scrolled into view");
		expect(await page.evaluate<number>(`document.querySelector(".diff-body").scrollTop`)).toBeGreaterThan(0);
		await page.press("Enter");
		await page.until(`${COUNT} === "1 of 6"`, "Enter wrapped around to the first match");
		await page.until(CURRENT_IN_VIEW, "the first match scrolled into view");
		await page.press("Enter", "shift");
		await page.until(`${COUNT} === "6 of 6"`, "Shift+Enter wrapped back to the last");
		await page.press("F3", "shift");
		await page.until(`${COUNT} === "5 of 6"`, "Shift+F3 went to the previous");
		await page.press("F3");
		await page.until(`${COUNT} === "6 of 6"`, "F3 went to the next");
		expect(await page.evaluate<boolean>(WINDOW_FITS)).toBe(true);

		await page.press("Escape");
		await page.until(`document.querySelector(".diff-find-bar") === null`, "Escape closed the bar");
		expect(await page.evaluate<boolean>(`document.activeElement === document.querySelector(".diff-body")`)).toBe(true);
		expect(await page.evaluate<number>(`document.querySelectorAll(".diff-match").length`)).toBe(0);
		// The Changes view stays.
		expect(await page.evaluate<boolean>(`document.querySelector(".change-file") !== null`)).toBe(true);
	}, 30_000);

	test("Ctrl+F with the bar open goes back to its field, and Ctrl+Shift+F is still search in files", async () => {
		await search("line6 ");
		await page.evaluate(`document.querySelector(".diff-body").focus()`);
		await page.press("F", "ctrl");
		await page.until(`document.activeElement === ${FIELD}`, "Ctrl+F gave the field the keyboard again");
		await page.press("F", "ctrlShift");
		await page.until(`${STORE}.getState().dialog?.kind === "search-files"`, "Ctrl+Shift+F opened search in files");
	}, 30_000);

	test("unchanged lines not opened are not searched; opening them updates the count; Match case works", async () => {
		await search("EXPORT CONST LINE15 ");
		await page.until(`${COUNT} === "No matches"`, "the closed lines were not searched");
		await page.evaluate(`[...document.querySelectorAll(".diff-gap")].find(row => row.textContent === "Show 11 unchanged lines").click()`);
		await page.until(`${COUNT} === "1 match"`, "the opened lines were searched");
		await page.evaluate(`document.querySelector(".diff-find-bar .text-editor-find-case input").click()`);
		await page.until(`${COUNT} === "No matches"`, "Match case left out the other case");
	}, 30_000);

	test("in Split each side is searched: a kept line's match shows on both sides, an edited line's on its own", async () => {
		await page.evaluate(`${STORE}.chooseDiffLayout("split")`);
		try {
			await page.until(`document.querySelector('.diff-text-editor[data-layout="split"]') !== null`, "the diff showed in Split");
			await search("line5 ");
			await page.until(`${COUNT} === "2 matches"`, "the kept line was found on both sides");
			expect(await page.evaluate<string[]>(`[...document.querySelectorAll("mark.diff-match")].map(mark => mark.closest(".diff-cell") === null ? "new" : "old")`)).toEqual(["old", "new"]);
			await page.press("Enter");
			await page.press("Enter");
			await page.until(`${COUNT} === "2 of 2"`, "Enter went to the right side");
			expect(await page.evaluate<string>(`document.querySelector(".diff-match.current").closest(".diff-cell") === null ? "new" : "old"`)).toBe("new");
			await page.evaluate(`${FIELD}.select()`);
			await page.type("= 6 * 10;");
			await page.until(`${COUNT} === "1 match"`, "the added line was found");
			expect(await page.evaluate<string>(`document.querySelector(".diff-match").closest(".diff-cell") === null ? "new" : "old"`)).toBe("new");
		} finally {
			await page.evaluate(`${STORE}.chooseDiffLayout("unified")`);
		}
	}, 30_000);

	test("the bar opens with the text selected in the diff", async () => {
		// Once the code is colored and the diff has stopped changing, so the line is not drawn again under the selection.
		await page.until(`document.querySelector(".cm-line.diff-line.added > span[class]:not(.diff-lead)") !== null`, "the code was colored");
		await page.evaluate(`(() => {
			window.diffChanged = performance.now();
			new MutationObserver(() => (window.diffChanged = performance.now())).observe(document.querySelector(".diff-body"), { subtree: true, childList: true, characterData: true });
		})()`);
		await page.until(`performance.now() - window.diffChanged > 200`, "the diff stopped changing");
		await page.evaluate(`(() => {
			const line = document.querySelector(".cm-line.diff-line.added");
			const range = document.createRange();
			range.selectNodeContents(line);
			range.setStartAfter(line.querySelector(".diff-lead"));
			getSelection().removeAllRanges();
			getSelection().addRange(range);
			document.querySelector(".diff-body").focus();
		})()`);
		await openSearch();
		expect(await page.evaluate<string>(`${FIELD}.value`)).toBe("export const line6 = 6 * 10;");
		await page.until(`${COUNT} === "1 match"`, "the selection was searched");
	}, 30_000);

	test("Escape in the bar leaves a note being written open", async () => {
		await page.click(`.diff-note-target[aria-label="Add a note on line 6"]`);
		await page.until(`document.querySelector(".diff-body .note-field") !== null`, "the note's field opened");
		await page.type("Keep this.");
		await page.evaluate(`document.querySelector(".diff-body").focus()`);
		await search("line6 ");
		await page.press("Escape");
		await page.until(`document.querySelector(".diff-find-bar") === null`, "Escape closed the bar");
		expect(await page.evaluate<string>(`document.querySelector(".diff-body .note-field").value`)).toBe("Keep this.");
	}, 30_000);

	test("Escape in the bar leaves a drag going", async () => {
		await search("line6 ");
		const from = await page.middle(`.diff-note-target[aria-label="Add a note on line 5"] .diff-note-plus`);
		const to = await page.middle(`.diff-note-target[aria-label="Add a note on line 7"]`);
		await page.dragTo(from, { x: from.x, y: to.y });
		await page.until(`document.querySelector(".diff-drag-label") !== null`, "the drag reached another line");
		await page.evaluate(`${FIELD}.focus()`);
		await page.press("Escape");
		await page.until(`document.querySelector(".diff-find-bar") === null`, "Escape closed the bar");
		expect(await page.evaluate<boolean>(`document.querySelector(".diff-drag-label") !== null`)).toBe(true);
		await page.release();
		await page.until(`document.querySelector(".diff-body .note-field") !== null`, "letting go started the note");
	}, 30_000);
});
