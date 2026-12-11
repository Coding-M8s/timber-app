import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPageForEach } from "./support/browser";

/**
 * A real click on a row's new review round chip (issue 745), over the mock
 * engine: it selects the worktree and shows its Review tab, which marks the
 * round seen, so the chip goes. A click elsewhere on the same line still only
 * selects the row. Skipped where no browser is installed.
 */

const STORE = "window.timberTestStore";
const ENGINE = "window.timberTestEngine";
const REPOSITORY = "/work/timber";
const WORKTREE = "/work/timber-worktrees/feat-github-issue-lookup";
const ITEM = `document.querySelector('.row-item[data-worktree-path="${WORKTREE}"]')`;

/** The review's worktree's id and branch, as the store lists it. */
const REVIEWED = `${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path === ${JSON.stringify(WORKTREE)})`;

/** Select another worktree on the Workspace tab, and mark the review's worktree with round 2, which its tab never showed. */
async function markOther(page: BrowserPage): Promise<void> {
	await page.evaluate(`(() => {
		const other = ${STORE}.getState().repositories.flatMap(repository => repository.worktrees).find(worktree => worktree.path !== ${JSON.stringify(WORKTREE)});
		${STORE}.select(other.id);
		${STORE}.showTab("workspace");
		return ${ENGINE}.markNewReview(${JSON.stringify(REPOSITORY)}, ${REVIEWED}.branch, 2, "alice");
	})()`);
	await page.until(`${ITEM}?.querySelector(".row-review-pick .row-new-review") !== null`, "the row showed the new round's chip");
}

describe.skipIf(browserPath === null)("a click on a row's new review round chip", () => {
	let page: BrowserPage;
	openSidebarPageForEach(opened => (page = opened), async opened => {
		await opened.reload();
	});

	test("selects the worktree, shows its Review tab at the latest round, and the chip goes", async () => {
		await markOther(page);
		await page.click(`.row-item[data-worktree-path="${WORKTREE}"] .row-new-review`);
		await page.until(`${STORE}.getState().tab === "review" && ${STORE}.getState().selection?.worktree === ${REVIEWED}.id`, "the Review tab showed for the worktree");
		expect(await page.evaluate<number | null>(`${STORE}.getState().reviewTabs[${REVIEWED}.id].record.round`)).toBe(2);
		await page.until(`${ITEM}?.querySelector(".row-new-review") === null`, "the chip went once the round was seen");
		expect(await page.evaluate<unknown>(`${ENGINE}.seenReviewRounds().map(seen => seen.round)`)).toEqual([2]);
	}, 30_000);

	test("a click elsewhere on the second line only selects the row", async () => {
		await markOther(page);
		// The far end of the line, clear of the chip and of any link on it.
		const at = await page.evaluate<{ x: number; y: number }>(`(() => {
			const line = ${ITEM}.querySelector(".row-meta").getBoundingClientRect();
			return { x: line.right - 3, y: line.top + line.height / 2 };
		})()`);
		await page.clickAt(at);
		await page.until(`${STORE}.getState().selection?.worktree === ${REVIEWED}.id`, "the row was selected");
		expect(await page.evaluate<string>(`${STORE}.getState().tab`)).toBe("workspace");
		expect(await page.evaluate<number>(`${ENGINE}.seenReviewRounds().length`)).toBe(0);
	}, 30_000);
});
