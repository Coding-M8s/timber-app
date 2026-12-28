import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The side panel's Changes view and the diff tab in a real browser, over
 * the mock engine: the Review section at the foot of the panel, choosing a
 * reference, where the keyboard goes when notes go, Ctrl+Shift+G, and the
 * diff's Review button with the panel hidden. The rest is tested without a
 * window. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ACTIVE = `(() => {
	const active = document.activeElement;
	if (!active || active === document.body) return "nothing";
	return active.getAttribute("aria-label") || active.id || active.className;
})()`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("the Changes view and the diff tab in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	/** Open a file of the feature worktree from the Changes view, and write a note on its first line. */
	async function writeNote(path: string, text: string) {
		await page.evaluate(`[...document.querySelectorAll(".change-file")].find(button => button.title === ${JSON.stringify(path)}).click()`);
		await page.until(`document.querySelector(".changes-diff")?.getAttribute("aria-label") === ${JSON.stringify(`Diff of ${path}`)} && document.querySelector(".diff-note-target") !== null`, `the diff of ${path} showed`);
		await page.click(".diff-note-target");
		await page.until(`document.querySelector(".diff-body .note-field") === document.activeElement`, "the note's field took the keyboard");
		await page.type(text);
		await page.evaluate(`[...document.querySelectorAll(".diff-body button")].find(button => button.textContent === "Save note").click()`);
		await page.until(`[...document.querySelectorAll(".diff-note-text")].some(note => note.textContent === ${JSON.stringify(text)})`, "the note was kept");
	}

	beforeEach(async () => {
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(() => {
			const feature = ${STORE}.getState().repositories[0].worktrees[1];
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
		})()`);
		await page.until(`document.querySelector(".change-file") !== null`, "the changed files were listed");
		// The files noted here are changes since the base, so choose Base.
		await page.evaluate(`${STORE}.compareChanges("base")`);
		await page.until(`${STORE}.getState().changes.compared === "base" && document.querySelector(".change-file") !== null`, "the changes since the base were listed");
		await writeNote("README.md", "Why change the retries?");
		await writeNote("src/changed-1.ts", "Sort these imports.");
	}, 30_000);

	test("the notes are listed at the foot of the panel, below the files, and the diff fills its tab", async () => {
		expect(await page.evaluate<number>(`document.querySelectorAll(".review-item").length`)).toBe(2);
		const below = await page.evaluate<boolean>(`document.querySelector(".review-panel").getBoundingClientRect().top >= document.querySelector(".changes-files").getBoundingClientRect().bottom - 1`);
		expect(below).toBe(true);
		const inPanel = await page.evaluate<boolean>(`document.querySelector('[data-view="changes"]').contains(document.querySelector(".review-panel"))`);
		expect(inPanel).toBe(true);
		const fills = await page.evaluate<boolean>(`(() => {
			const diff = document.querySelector(".changes-diff").getBoundingClientRect();
			const panel = document.querySelector(".workspace-panel").getBoundingClientRect();
			return Math.abs(diff.width - panel.width) < 2 && Math.abs(diff.bottom - panel.bottom) < 2;
		})()`);
		expect(fills).toBe(true);
		expect(await page.evaluate<boolean>(`document.documentElement.scrollWidth <= document.documentElement.clientWidth`)).toBe(true);
		// The Changes view shows, so the diff has no Review button of its own.
		expect(await page.evaluate<boolean>(`document.querySelector(".review-toggle") === null`)).toBe(true);
		// Copy review puts the review on the clipboard, says so, and the notes stay.
		await page.evaluate(`[...document.querySelectorAll(".review-bar button")].find(button => button.textContent === "Copy review").click()`);
		await page.until(`[...document.querySelectorAll(".toast-text")].some(toast => toast.textContent.startsWith("Review copied."))`, "the review was copied");
		expect(await page.evaluate<number>(`document.querySelectorAll(".review-item").length`)).toBe(2);
	}, 30_000);

	test("choosing a reference opens its file's diff, marks its lines, and gives the diff the keyboard", async () => {
		await page.click('.review-ref[aria-label="Show README.md:1"]');
		await page.until(`document.querySelector(".changes-diff").getAttribute("aria-label") === "Diff of README.md"`, "README.md showed");
		await page.until(`document.querySelectorAll(".diff-line.shown").length === 1`, "its line was marked");
		expect(await page.evaluate<string>(`document.activeElement.closest(".diff-body") === null ? "outside" : "diff"`)).toBe("diff");
		expect(await page.evaluate<string>(`document.querySelector('.review-ref[aria-current="true"]').getAttribute("aria-label")`)).toBe("Show README.md:1");
		// The diff is a tab of the Workspace panes, and Workspace is the top row's tab that shows.
		expect(await page.evaluate<string>(`document.querySelector('[role="tab"][aria-selected="true"]').id`)).toBe("tab-workspace");
		expect(await page.evaluate<boolean>(`document.querySelector(".doc-chip.selected") !== null`)).toBe(true);
		await page.until(`document.querySelectorAll(".diff-line.shown").length === 0`, "the mark went after a moment");
	}, 30_000);

	test("the review folds to one line, and the commit box above the files stays in sight in a short window, with the review's heading in reach; Send review… is Send… below 300 pixels (issues 757, 908)", async () => {
		const box = (selector: string) => page.evaluate<{ top: number; bottom: number }>(`(() => { const { top, bottom } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { top, bottom }; })()`);
		// Eight notes, more than the review's 168 pixels hold, so its list scrolls.
		await page.evaluate(`(() => {
			const worktree = ${STORE}.getState().selection.worktree;
			const [first] = ${STORE}.getState().reviews[worktree];
			for (let n = 0; n < 6; n += 1) ${STORE}.addReviewNote(worktree, { comparison: first.comparison, file: first.file, lines: first.lines, text: "Another note " + n });
		})()`);
		await page.until(`document.querySelectorAll(".review-item").length === 8`, "eight notes were listed");
		await page.evaluate(`${STORE}.compareChanges("uncommitted")`);
		await page.until(`document.querySelector(".changes-panel .commit-box textarea") !== null`, "the commit box showed");
		await page.resize(1400, 520);
		expect(await page.evaluate<boolean>(`(() => { const list = document.querySelector(".review-items"); return list.scrollHeight > list.clientHeight && list.clientHeight <= 168; })()`)).toBe(true);
		const commit = await box(".changes-panel .commit-box");
		expect(commit.bottom).toBeLessThanOrEqual(520);
		expect(commit.bottom).toBeLessThanOrEqual((await box(".changes-panel-body")).top + 1);
		// Six headings do not fit under them here, so the foot scrolls to the review's (issue 1215).
		await page.evaluate(`document.querySelector(".review-head").scrollIntoView({ block: "nearest" })`);
		expect((await box(".changes-panel .review-head")).bottom).toBeLessThanOrEqual(521);
		expect(await page.evaluate<boolean>(`document.scrollingElement.scrollHeight <= window.innerHeight`)).toBe(true);
		await page.click(".review-fold");
		await page.until(`document.querySelector(".review-fold").getAttribute("aria-expanded") === "false"`, "the review folded");
		expect(await page.evaluate<boolean>(`document.querySelector(".review-item") === null || document.querySelector(".review-body").hidden`)).toBe(true);
		expect(await page.evaluate<string>(`document.querySelector(".review-send").textContent`)).toContain("Send review…");
		await page.evaluate(`${STORE}.resizeChopsPanel(240)`);
		await page.until(`getComputedStyle(document.querySelector(".review-send-long")).display === "none"`, "Send review… shortened");
		expect(await page.evaluate<string>(`getComputedStyle(document.querySelector(".review-send-short")).display`)).toBe("inline");
		expect(await page.accessibleName(".review-send")).toBe("Send review…");
		// Below 280 pixels a changed file's folder goes, and stays in its tooltip.
		expect(await page.evaluate<boolean>(`[...document.querySelectorAll(".change-file-folder")].every(folder => getComputedStyle(folder).display === "none")`)).toBe(true);
		await page.resize(1400, 900);
	}, 30_000);

	test("Ctrl+Shift+G gives the keyboard to the selected file, and ⋯ offers Change base… and Discard all… (issue 757)", async () => {
		await page.evaluate(`${STORE}.hideChopsPanel()`);
		await page.evaluate(`document.querySelector(".group-header").focus()`);
		await page.press("G", "ctrlShift");
		await page.until(`document.activeElement?.classList.contains("change-file") === true`, "the selected file took the keyboard");
		await page.click('[aria-label="More changes actions"]');
		await page.until(`document.querySelector('.side-panel-menu [role="menuitem"]') === document.activeElement`, "the menu opened with its first entry");
		expect(await page.evaluate<string[]>(`[...document.querySelectorAll('.side-panel-menu [role^="menuitem"] .session-menu-label, .side-panel-menu [role="menuitem"]')].map(item => item.textContent)`)).toEqual(["Change base…", "Discard all…", "Graph", "Branches", "Stashes", "Remotes", "Repository", "Review", "Reset order"]);
		await page.press("Escape");
		await page.until(`document.querySelector(".side-panel-menu") === null`, "Escape closed the menu");
		expect(await page.evaluate<string>(ACTIVE)).toBe("More changes actions");
		expect(await page.evaluate<boolean>(`document.querySelector('[data-view="changes"]') !== null`)).toBe(true);
	}, 30_000);

	test("deleting a note gives the keyboard to the next one; the last going leaves the hint and gives it to the list", async () => {
		await page.click('.review-item button[aria-label="Delete the note on README.md:1"]');
		await page.until(`document.querySelectorAll(".review-item").length === 1`, "the note went");
		await page.until(`document.activeElement?.getAttribute("aria-label") === "Show src/changed-1.ts:1"`, "the keyboard went to the next reference");
		await page.click('.review-item button[aria-label="Delete the note on src/changed-1.ts:1"]');
		await page.until(`document.querySelector(".review-item") === null && document.querySelector(".review-hint") !== null`, "the hint showed in place of the notes");
		await page.until(`document.activeElement?.classList.contains("change-file") === true`, "the keyboard went to the list");
	}, 30_000);

	test("Ctrl+Shift+G hides the view and gives the keyboard to its rail button, and with it hidden the diff's Review button shows it again", async () => {
		await page.click(".change-file");
		await page.press("G", "ctrlShift");
		await page.until(`document.querySelector('[data-view="changes"]') === null`, "the view hid");
		expect(await page.evaluate<string>(ACTIVE)).toBe("Changes, 2 review notes");
		await page.until(`document.querySelector(".review-toggle") !== null`, "the diff showed Review");
		expect(await page.evaluate<string>(`document.querySelector(".review-toggle").getAttribute("aria-label")`)).toBe("Review, 2 review notes. Show the Changes view");
		await page.click(".review-toggle");
		await page.until(`document.querySelector('[data-view="changes"]') !== null`, "the view showed again");
		await page.until(`document.querySelector('[data-view="changes"]').contains(document.activeElement)`, "the view took the keyboard");
		await page.until(`document.querySelector(".review-toggle") === null`, "the button went with the view on screen");
		// Pressed again from inside the view, the shortcut hides it. The Review button it came from went, so the keyboard goes to the Changes rail button.
		await page.press("G", "ctrlShift");
		await page.until(`document.querySelector('[data-view="changes"]') === null`, "the view hid again");
		expect(await page.evaluate<string>(ACTIVE)).toBe("Changes, 2 review notes");
	}, 30_000);
});
