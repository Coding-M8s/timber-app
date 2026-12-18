import { afterEach, describe, expect, test } from "bun:test";
import { setSystemTime } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { MOCK_REVIEW_WORKTREE, sampleReviewRound } from "../src/mainview/engine/mock-review-artifacts";
import { createAppStore } from "../src/mainview/store/store";

/**
 * Opening a worktree's Review tab fetches its review by itself (issue 896),
 * over the mock engine, whose review remote holds what other people
 * published: a read brings only this machine's copy, a sync brings the rest.
 */

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};

afterEach(() => setSystemTime());

type Store = ReturnType<typeof createAppStore>;
type Engine = ReturnType<typeof createMockEngine>;

const worktrees = (store: Store) => store.getState().repositories.flatMap(repository => repository.worktrees);
/** Another worktree of the review's repository with a branch, which has no review of its own yet. */
const another = (store: Store) =>
	store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.find(worktree => worktree.path !== MOCK_REVIEW_WORKTREE && !worktree.primary && worktree.branch !== null)!;
const syncsOf = (engine: Engine, path: string) => engine.reviewRuns().filter(run => run.action === "sync" && run.worktree === path).length;

/** The app started with background fetching as asked, the review's worktree selected and its review read, its Workspace tab showing. */
async function started(background: boolean) {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await settle();
	await store.savePreferences({ fetch: { ...store.getState().preferences.fetch, background } });
	const worktree = worktrees(store).find(entry => entry.path === MOCK_REVIEW_WORKTREE)!;
	store.select(worktree.id);
	store.lookReview(TIMBER, worktree.id);
	await settle();
	expect(store.getState().reviewTabs[worktree.id]!.record!.round).not.toBeNull();
	expect(store.getState().tab).toBe("workspace");
	return { engine, store, id: worktree.id, before: syncsOf(engine, MOCK_REVIEW_WORKTREE) };
}

describe("opening the Review tab fetches its review", () => {
	test.each([true, false])("by a click on the tab, every time it opens, and another person's decision shows with no press (background fetching %p)", async background => {
		setSystemTime(new Date("2026-12-18T12:00:00Z"));
		const { engine, store, id, before } = await started(background);
		engine.addReviewViewer(MOCK_REVIEW_WORKTREE, { login: "ana-lin", picks: { "backoff-unbounded": "leave" } });
		// Later than 30 seconds after the sync a first look runs with background fetching on.
		setSystemTime(new Date("2026-12-18T12:00:31Z"));
		store.showTab("review");
		// The copy already read shows at once, and the fetch runs behind it.
		expect(store.getState().reviewTabs[id]!.record).not.toBeNull();
		expect(store.getState().reviewTabs[id]!.syncing).toBe(true);
		await settle();
		expect(syncsOf(engine, MOCK_REVIEW_WORKTREE)).toBe(before + 1);
		expect(store.getState().reviewTabs[id]!.record!.decisions.map(file => file.login)).toContain("ana-lin");
		// Opened again 30 seconds later: it fetches again, not only the first time.
		store.showTab("workspace");
		setSystemTime(new Date("2026-12-18T12:01:02Z"));
		store.showTab("review");
		await settle();
		expect(syncsOf(engine, MOCK_REVIEW_WORKTREE)).toBe(before + 2);
	});

	test("by the new-round chip on another worktree already read, which brings a round another person published even as the selection's look runs", async () => {
		setSystemTime(new Date("2026-12-18T12:00:00Z"));
		const { engine, store, id, before } = await started(false);
		const other = another(store);
		const round = store.getState().reviewTabs[id]!.record!.round!;
		store.select(other.id);
		store.lookReview(TIMBER, other.id);
		await settle();
		setSystemTime(new Date("2026-12-18T12:00:31Z"));
		engine.publishReviewRound(MOCK_REVIEW_WORKTREE, { ...sampleReviewRound(2), round: round + 1 });
		// A real sync over the network answers after the local read does.
		engine.holdReviewWrites();
		store.showReview(id);
		// As Workspace's ReviewLook does right after the worktree renders.
		store.lookReview(TIMBER, id);
		expect(store.getState().tab).toBe("review");
		await settle();
		engine.releaseReviewWrites();
		await settle();
		expect(syncsOf(engine, MOCK_REVIEW_WORKTREE)).toBe(before + 1);
		expect(store.getState().reviewTabs[id]!.record!.round).toBe(round + 1);
	});

	test("by selecting another worktree while the Review tab shows, keeping what the remote had even as the selection's look runs", async () => {
		setSystemTime(new Date("2026-12-18T12:00:00Z"));
		const { engine, store, id } = await started(false);
		const other = another(store);
		engine.publishReviewRound(other.path, sampleReviewRound(1));
		store.showTab("review");
		await settle();
		store.select(other.id);
		store.lookReview(TIMBER, other.id);
		await settle();
		// The round was on the review remote only: it shows once the selection's look and the open tab bring it.
		await store.syncReview(other.id);
		await settle();
		const synced = syncsOf(engine, MOCK_REVIEW_WORKTREE);
		// Back to the first worktree, its Review tab still chosen, more than 30 seconds after its fetch.
		setSystemTime(new Date(Date.now() + 31_000));
		engine.addReviewViewer(MOCK_REVIEW_WORKTREE, { login: "ana-lin", picks: { "backoff-unbounded": "leave" } });
		// A real sync over the network answers after the local read does.
		engine.holdReviewWrites();
		store.select(id);
		// As Workspace's ReviewLook does right after the worktree renders.
		store.lookReview(TIMBER, id);
		await settle();
		engine.releaseReviewWrites();
		await settle();
		expect(store.getState().tab).toBe("review");
		expect(syncsOf(engine, MOCK_REVIEW_WORKTREE)).toBe(synced + 1);
		expect(store.getState().reviewTabs[id]!.record!.decisions.map(file => file.login)).toContain("ana-lin");
	});

	test("moving quickly between tabs starts no second fetch while one runs, or within 30 seconds of one that succeeded", async () => {
		const { engine, store, before } = await started(false);
		engine.holdReviewWrites();
		store.showTab("review");
		store.showTab("workspace");
		store.showTab("review");
		await settle();
		expect(syncsOf(engine, MOCK_REVIEW_WORKTREE)).toBe(before + 1);
		engine.releaseReviewWrites();
		await settle();
		store.showTab("workspace");
		store.showTab("review");
		await settle();
		expect(syncsOf(engine, MOCK_REVIEW_WORKTREE)).toBe(before + 1);
	});

	test("the Fetch button still fetches within the 30 seconds", async () => {
		const { engine, store, id, before } = await started(false);
		store.showTab("review");
		await settle();
		await store.syncReview(id);
		expect(syncsOf(engine, MOCK_REVIEW_WORKTREE)).toBe(before + 2);
	});

	test("offline, the local copy stays and the sync bar says why, with no toast", async () => {
		const { engine, store, id } = await started(false);
		engine.failReviewPush(MOCK_REVIEW_WORKTREE, "offline");
		const toasts = store.getState().toasts.length;
		store.showTab("review");
		await settle();
		const shown = store.getState().reviewTabs[id]!;
		expect(shown.record!.round).not.toBeNull();
		expect(shown.syncFailure).toContain("Could not resolve host");
		expect(store.getState().toasts.length).toBe(toasts);
		expect(store.getState().tab).toBe("review");
	});
});
