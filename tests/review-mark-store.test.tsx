import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { MOCK_REVIEW_WORKTREE, sampleReviewRound } from "../src/mainview/engine/mock-review-artifacts";
import { createAppStore } from "../src/mainview/store/store";
import { boardShown, onScreen } from "../src/mainview/on-screen";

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

describe("choosing the marked row from another worktree's Review tab (issue 1145)", () => {
	test("shows its Workspace tab, and its Review tab never shows on the way, so the round is not seen", async () => {
		const { engine, store, id, round } = await marked();
		const other = store.getState().repositories.flatMap(repository => repository.worktrees).find(entry => entry.id !== id)!;
		// The Review tab chosen while the window has no focus, so nothing is seen yet, stays chosen in the other worktree.
		store.windowChanged({ visible: true, focused: false });
		store.showTab("review");
		store.select(other.id);
		store.windowChanged({ visible: true, focused: true });
		expect(store.getState().tab).toBe("review");
		const seenOn: string[] = [];
		const stop = store.subscribe(() => {
			const on = onScreen(store.getState());
			if (on.kind === "worktree" && on.worktree === id) seenOn.push(on.tab);
		});
		store.showWorktree(id);
		await settle();
		stop();
		expect(store.getState().selection?.worktree).toBe(id);
		expect(store.getState().tab).toBe("workspace");
		expect(seenOn).not.toContain("review");
		expect(engine.seenReviewRounds()).toEqual([]);
		expect(render(store)).toContain(`New review round ${round} by alice.`);
	});
});

/**
 * A click on the chip (issue 745): `store.showReview` selects the worktree
 * and shows its Review tab at the latest round, which marks the round seen.
 */
describe("a click on the new round's chip", () => {
	/** The app started, another worktree selected, and the review's worktree marked with a round its tab never read. */
	async function unread() {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		const worktrees = store.getState().repositories.flatMap(repository => repository.worktrees);
		const worktree = worktrees.find(entry => entry.path === MOCK_REVIEW_WORKTREE)!;
		store.select(worktrees.find(entry => entry.id !== worktree.id)!.id);
		expect(engine.markNewReview(TIMBER, worktree.branch!, 2, "alice")).toBe(true);
		await settle();
		expect(store.getState().reviewTabs[worktree.id]).toBeUndefined();
		return { engine, store, id: worktree.id, branch: worktree.branch! };
	}

	test("on a worktree not selected, whose review was never read, selects it and shows its Review tab at the latest round", async () => {
		const { engine, store, id, branch } = await unread();
		store.showReview(id);
		expect(store.getState().selection?.worktree).toBe(id);
		await settle();
		const state = store.getState();
		expect(state.tab).toBe("review");
		expect(state.reviewTabs[id]!.record!.round).toBe(2);
		expect(state.reviewTabs[id]!.round).toBeNull();
		expect(engine.seenReviewRounds()).toEqual([{ repository: TIMBER, branch, round: 2 }]);
		await settle();
		expect(render(store)).not.toContain("row-new-review");
		// After a restart the chip stays gone: the engine kept that the round was seen.
		const again = createAppStore(engine);
		again.start();
		await settle();
		expect(render(again)).not.toContain("row-new-review");
	});

	test.each([true, false])("still shows the tab when the selection's own look at the review takes the place of the click's read (background fetching %p)", async background => {
		const { engine, store, id } = await unread();
		await store.savePreferences({ fetch: { ...store.getState().preferences.fetch, background } });
		expect(store.getState().preferences.fetch.background).toBe(background);
		// The second read, the look's, answers only after the click's read is over, as over a real engine it may.
		const read = engine.readReview.bind(engine);
		let reads = 0;
		engine.readReview = async request => {
			const late = ++reads === 2;
			const answer = await read(request);
			if (late) await Bun.sleep(20);
			return answer;
		};
		store.showReview(id);
		// As the Workspace does once the worktree shows: a newer read, so the click's answer is dropped.
		store.lookReview(TIMBER, id);
		await Bun.sleep(40);
		await settle();
		expect(reads).toBeGreaterThanOrEqual(2);
		expect(store.getState().tab).toBe("review");
		expect(store.getState().reviewTabs[id]!.record!.round).toBe(2);
	});

	test("on the selected worktree, switches to the Review tab from another tab at once", async () => {
		const { engine, store, id, branch, round } = await marked();
		expect(store.getState().tab).toBe("workspace");
		store.showReview(id);
		expect(store.getState().tab).toBe("review");
		expect(engine.seenReviewRounds()).toEqual([{ repository: TIMBER, branch, round }]);
	});

	test("on the selected worktree, puts the issues board away and shows the Review tab", async () => {
		const { store, id } = await marked();
		store.openBoard(TIMBER);
		expect(boardShown(onScreen(store.getState()))).toBe(TIMBER);
		store.showReview(id);
		expect(boardShown(onScreen(store.getState()))).toBeNull();
		expect(store.getState().tab).toBe("review");
	});

	test("shows the latest round, not an older one picked in the tab before", async () => {
		const { engine, store, id, branch, round } = await marked();
		await store.showReviewRound(id, round - 1);
		expect(store.getState().reviewTabs[id]!.round?.round).toBe(round - 1);
		store.showReview(id);
		expect(store.getState().tab).toBe("review");
		expect(store.getState().reviewTabs[id]!.round).toBeNull();
		expect(engine.seenReviewRounds()).toEqual([{ repository: TIMBER, branch, round }]);
	});

	/** Another worktree of the review's repository with a branch, which has no review. */
	const another = (store: ReturnType<typeof createAppStore>) =>
		store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.find(worktree => worktree.path !== MOCK_REVIEW_WORKTREE && !worktree.primary && worktree.branch !== null)!;

	test("on a round that is on the review remote only, brings it with a sync and then shows the tab", async () => {
		const { engine, store, id: elsewhere } = await unread();
		const worktree = another(store);
		store.select(elsewhere);
		engine.publishReviewRound(worktree.path, sampleReviewRound(1));
		expect(engine.markNewReview(TIMBER, worktree.branch!, 1, "bob")).toBe(true);
		await settle();
		store.showReview(worktree.id);
		store.lookReview(TIMBER, worktree.id);
		await settle();
		expect(store.getState().tab).toBe("review");
		expect(store.getState().reviewTabs[worktree.id]!.record!.round).toBe(1);
		expect(engine.seenReviewRounds()).toEqual([{ repository: TIMBER, branch: worktree.branch!, round: 1 }]);
	});

	test("shows nothing on a worktree whose review has no round, even after a sync", async () => {
		const { engine, store } = await unread();
		const worktree = another(store);
		store.showReview(worktree.id);
		await settle();
		expect(store.getState().selection?.worktree).toBe(worktree.id);
		// The click read and synced it.
		expect(engine.reviewRuns().filter(run => run.worktree === worktree.path).map(run => run.action)).toContain("sync");
		expect(store.getState().reviewTabs[worktree.id]!.record!.round).toBeNull();
		expect(store.getState().tab).toBe("workspace");
		// A round published later, and brought by a fetch's sync, does not pull the tab over.
		engine.publishReviewRound(worktree.path, sampleReviewRound(1));
		await store.syncReview(worktree.id);
		await settle();
		expect(store.getState().reviewTabs[worktree.id]!.record!.round).toBe(1);
		expect(store.getState().tab).toBe("workspace");
	});
});
