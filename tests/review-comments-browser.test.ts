import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { QUOTE_FRAME } from "../src/mainview/review-comments-format";
import { type BrowserPage, browserPath, openSidebarPage } from "./support/browser";

/**
 * The pull request's review comments in a real browser, over the mock
 * engine's sample comments (../src/mainview/engine/mock-pull-request-comments.ts):
 * choosing Base reads them by itself, Refresh reads them again, and "Add to
 * review notes" makes a note quoting the thread. Where each thread shows is
 * tested in ./review-comments.test.tsx. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const FEATURE = `${STORE}.getState().repositories[0].worktrees[1]`;

// Not tried on Windows yet, so it does not run there.
describe.skipIf(browserPath === null || process.platform === "win32")("review comments in a real browser", () => {
	let page: BrowserPage;

	beforeAll(async () => {
		page = await openSidebarPage();
	}, 60_000);

	afterAll(async () => {
		await page?.close();
	});

	beforeEach(async () => {
		await page.resize(1400, 900);
		await page.reload();
		await page.until(`${STORE}.getState().repositories.length > 0`, "the repositories were listed");
		await page.evaluate(`(async () => {
			const repository = ${STORE}.getState().repositories[0];
			const feature = repository.worktrees[1];
			${STORE}.select(feature.id);
			${STORE}.showSidePanel("changes");
			await ${STORE}.readChanges(repository.path, feature.id);
			await ${STORE}.compareChanges("base");
		})()`);
	}, 60_000);

	test("choosing Base reads the comments by itself, counts them on rows, and Refresh reads them again", async () => {
		await page.until(`document.querySelector(".review-comments-state")?.textContent === "7 review comments on #42."`, "the comments were read");
		expect(await page.evaluate(`${ENGINE}.pullRequestCommentReads(${FEATURE}.path)`)).toBe(1);
		expect(await page.evaluate(`[...document.querySelectorAll(".change-file")].find(button => button.title === "README.md").getAttribute("aria-label")`)).toEndWith(", 3 review comments");
		await page.click(".review-comments-refresh");
		await page.until(`${ENGINE}.pullRequestCommentReads(${FEATURE}.path) === 2`, "Refresh read them again");
	});

	test("Add to review notes makes a note on the thread's line, quoting it", async () => {
		await page.until(`document.querySelector(".review-comments-state")?.textContent === "7 review comments on #42."`, "the comments were read");
		await page.evaluate(`(async () => {
			const file = ${STORE}.getState().changes.files.find(candidate => candidate.path === "README.md");
			await ${STORE}.selectChangedFile(file);
		})()`);
		await page.until(`document.querySelectorAll(".review-thread").length === 2`, "the threads show under their lines");
		await page.click(".review-thread .note-buttons .text-button");
		await page.until(`(${STORE}.getState().reviews[${FEATURE}.id] ?? []).length === 1`, "a note was made");
		const note = await page.evaluate(`${STORE}.getState().reviews[${FEATURE}.id][0]`) as { text: string; lines: { kind: string; oldLine: number | null }[] };
		expect(note.text.startsWith(QUOTE_FRAME)).toBe(true);
		expect(note.text).toContain("From mona:\n> Keep the old default in the changelog");
		expect(note.lines).toEqual([expect.objectContaining({ kind: "removed", oldLine: 3 })]);
		expect(await page.evaluate(`document.querySelector(".review-thread-added")?.textContent`)).toBe("Added to review notes");
		// The window never scrolls, only panels inside it.
		expect(await page.evaluate(`document.scrollingElement.scrollHeight <= window.innerHeight`)).toBe(true);
	});
});
