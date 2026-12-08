import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { MOCK_REVIEW_WORKTREE } from "../src/mainview/engine/mock-review-artifacts";
import { createAppStore } from "../src/mainview/store/store";

/**
 * A new review round's mark on a sidebar row (issue 731), over the mock
 * engine, which acts the main process out: the row is marked until the
 * window says the round was seen, which it does once the worktree's Review
 * tab shows that round in a shown, focused window.
 */

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

async function marked() {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await settle();
	const worktree = store.getState().repositories.flatMap(repository => repository.worktrees).find(entry => entry.path === MOCK_REVIEW_WORKTREE)!;
	store.select(worktree.id);
	store.lookReview(TIMBER, worktree.id);
	await settle();
	const round = store.getState().reviewTabs[worktree.id]!.record!.round!;
	expect(engine.markNewReview(TIMBER, worktree.branch!, round, "alice")).toBe(true);
	await settle();
	return { engine, store, id: worktree.id, branch: worktree.branch!, round };
}

describe("a new review round on its row", () => {
	test("shows on the row until the Review tab shows the round, and then goes", async () => {
		const { engine, store, branch, round } = await marked();
		expect(render(store)).toContain(`New review round ${round} by alice.`);
		expect(engine.seenReviewRounds()).toEqual([]);
		store.showTab("review");
		expect(engine.seenReviewRounds()).toEqual([{ repository: TIMBER, branch, round }]);
		await settle();
		expect(render(store)).not.toContain("row-new-review");
		// Told once.
		store.showTab("workspace");
		store.showTab("review");
		expect(engine.seenReviewRounds().length).toBe(1);
	});

	test("the same round marked again, as after a review deleted and published again, is told again", async () => {
		const { engine, store, branch, round } = await marked();
		store.showTab("review");
		await settle();
		expect(engine.seenReviewRounds().length).toBe(1);
		expect(engine.markNewReview(TIMBER, branch, round, "alice")).toBe(true);
		await settle();
		expect(engine.seenReviewRounds()).toEqual([{ repository: TIMBER, branch, round }, { repository: TIMBER, branch, round }]);
		await settle();
		expect(render(store)).not.toContain("row-new-review");
	});

	test("is not seen while another tab shows, or the window is hidden or has no focus", async () => {
		const { engine, store } = await marked();
		store.windowChanged({ visible: true, focused: false });
		store.showTab("review");
		store.showTab("workspace");
		store.windowChanged({ visible: false, focused: false });
		store.showTab("review");
		expect(engine.seenReviewRounds()).toEqual([]);
		store.windowChanged({ visible: true, focused: true });
		expect(engine.seenReviewRounds().length).toBe(1);
	});

	test("a round newer than the tab shows brings the tab up to it, and only then is seen", async () => {
		const { engine, store, id, branch, round } = await marked();
		store.showTab("review");
		expect(engine.markNewReview(TIMBER, branch, round + 5, "bob")).toBe(true);
		await settle();
		// The tab read and synced, and the mock has no such round: the round the tab shows is told, which the main process keeps as it was, and the mark stays.
		expect(store.getState().reviewTabs[id]!.record!.round).toBe(round);
		expect(engine.seenReviewRounds().every(seen => seen.round === round)).toBe(true);
		expect(render(store)).toContain(`New review round ${round + 5} by bob.`);
	});
});
