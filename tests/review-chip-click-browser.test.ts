import { describe, expect, test } from "bun:test";
import { type BrowserPage, browserPath, openSidebarPageForEach } from "./support/browser";

/**
 * A real click on a row's new review round chip (issue 745), over the mock
 * engine: it selects the worktree and shows its Review tab, which marks the
 * round seen, so the chip goes. A click elsewhere on the same line selects the
 * row, which shows the Workspace tab (issue 1145). Skipped where no browser is installed.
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

	test("on a snoozed row with Hide snoozed on, shows its Review tab and wakes nothing, and the row goes once another is selected (issue 1488)", async () => {
		await page.evaluate(`(async () => {
			const store = ${STORE};
			store.select(${REVIEWED}.id);
			await store.openTerminal({ repository: ${JSON.stringify(REPOSITORY)}, worktree: ${JSON.stringify(WORKTREE)}, cols: 80, rows: 24 });
			await store.snoozeWorktree(${REVIEWED}.id);
			store.toggleSnoozedFilter();
		})()`);
		await markOther(page);
		await page.until(`${ITEM}?.classList.contains("snoozed")`, "the snoozed row showed");
		// The chip sits on the word's line, after it, inside the row.
		const place = await page.evaluate<{ gap: number; offCenter: number; inside: boolean }>(`(() => {
			const word = ${ITEM}.querySelector(".row-snoozed").getBoundingClientRect();
			const chip = ${ITEM}.querySelector(".row-new-review").getBoundingClientRect();
			const row = ${ITEM}.getBoundingClientRect();
			return { gap: chip.left - word.right, offCenter: Math.abs((chip.top + chip.bottom) / 2 - (word.top + word.bottom) / 2), inside: chip.right <= row.right && chip.bottom <= row.bottom };
		})()`);
		expect(place.gap).toBeGreaterThan(2);
		expect(place.offCenter).toBeLessThan(3);
		expect(place.inside).toBe(true);
		await page.click(`.row-item[data-worktree-path="${WORKTREE}"] .row-new-review`);
		await page.until(`${STORE}.getState().tab === "review" && ${STORE}.getState().selection?.worktree === ${REVIEWED}.id`, "the Review tab showed for the worktree");
		await page.until(`${ITEM} !== null && ${ITEM}.querySelector(".row-new-review") === null`, "the chip went and the selected row stayed");
		expect(await page.evaluate<unknown>(`[${STORE}.getState().snoozed.includes(${REVIEWED}.id), ${STORE}.getState().terminals.filter(session => session.worktree === ${REVIEWED}.id && session.state.kind === "running").length]`)).toEqual([true, 0]);
		await page.evaluate(`${STORE}.select(${STORE}.getState().repositories[0].worktrees.find(worktree => worktree.primary).id)`);
		await page.until(`${ITEM} === null`, "the row hid once another worktree was selected");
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

	test("a click on the row from another worktree's Review tab shows the Workspace tab, and the round is not seen", async () => {
		await markOther(page);
		// The store refuses the Review tab of a worktree with no review, so the reviewed one's is left chosen, unseen, as the other is selected.
		await page.evaluate(`(async () => {
			const store = ${STORE};
			const other = store.getState().selection.worktree;
			store.windowChanged({ visible: true, focused: false });
			store.showReview(${REVIEWED}.id);
			while (store.getState().tab !== "review") await new Promise(resolve => setTimeout(resolve, 5));
			store.select(other);
			store.windowChanged({ visible: true, focused: true });
		})()`);
		expect(await page.evaluate<string>(`${STORE}.getState().tab`)).toBe("review");
		await page.click(`.row-item[data-worktree-path="${WORKTREE}"] .row`);
		await page.until(`${STORE}.getState().selection?.worktree === ${REVIEWED}.id && ${STORE}.getState().tab === "workspace"`, "the row's Workspace tab showed");
		await Bun.sleep(100);
		expect(await page.evaluate<number>(`${ENGINE}.seenReviewRounds().length`)).toBe(0);
	}, 30_000);
});
