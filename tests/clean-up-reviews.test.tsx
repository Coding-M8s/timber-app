import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { mergedCandidates } from "../src/mainview/clean-up-format";
import { CleanUpMergedDialogView, storeRemovalParts } from "../src/mainview/components/CleanUpMergedDialog";
import { CleanUpMergedGroupDialogView, openGroupCleanUp, setGroupDeletesReviews } from "../src/mainview/components/CleanUpMergedGroupDialog";
import { PickedDoneView } from "../src/mainview/components/PickedWorktreesDialog";
import { cleanUpReviewOf } from "../src/mainview/components/done-dialog-parts";
import { REVIEWS_TEXT } from "../src/mainview/components/settings/reviews-group-parts";
import { CLEAN_UP_DELETES_REVIEWS_NOTE, CLEAN_UP_REVIEWS_NOTE, CLEAN_UP_REVIEW_SWITCH_LABEL, describeReviewsLeft } from "../src/mainview/done-format";
import { createMockEngine, sampleMergedAdminRepository, sampleMergedRepository, sampleRepositories } from "../src/mainview/engine/mock";
import { sampleAnswer } from "../src/mainview/engine/mock-pull-requests";
import { type CleanUpSession, createCleanUpSession, readyRows } from "../src/mainview/store/clean-up-session";
import { type AppStore, createAppStore } from "../src/mainview/store/store";
import type { Repository } from "../src/shared/model";
import { defaultPreferences } from "../src/shared/preferences";
import type { PullRequestList, PullRequestState } from "../src/shared/pull-requests";
import { withReviewDeleteChoice } from "../src/shared/review-delete-setting";
import type { DonePreviewRequest } from "../src/shared/timber-done";
import { emptySidebarTags } from "../src/shared/worktree-tags";

/**
 * Clean up merged and Done for picked worktrees delete the person's own
 * reviews as "Delete my review on Done" says (issue 1183), over the mock
 * engine, whose signed-in login opened every sample pull request of the
 * storefront.
 */

const STOREFRONT = sampleMergedRepository.path;
const ADMIN = sampleMergedAdminRepository.path;
const at = (branch: string) => `${STOREFRONT}-worktrees/${branch.replaceAll("/", "-")}`;
const COUPONS = at("feat/coupons");
const CI_CACHE = at("chore/ci-cache");
const ROUNDING = at("fix/currency-rounding");
const WISHLIST = at("feat/wishlist");

const settle = async () => {
	for (let turn = 0; turn < 10; turn++) await Bun.sleep(0);
};

/** The sample pull requests of a repository, with the author of some branches changed. */
function authored(repository: Repository, authors: Record<string, boolean | null>): PullRequestList {
	const list = sampleAnswer(repository);
	if (!list.ok) throw new Error("no sample pull requests");
	return {
		...list,
		worktrees: list.worktrees.map(entry => entry.outcome === "found" && entry.branch !== null && entry.branch in authors
			? { ...entry, pullRequest: { ...entry.pullRequest, viewerIsAuthor: authors[entry.branch]! } }
			: entry),
	};
}

const NOBODY = { "feat/coupons": false, "chore/ci-cache": null, "feat/cart-redesign": false, "fix/currency-rounding": false, "feat/wishlist": false };

async function startedStore(authors: Record<string, boolean | null> = {}, adminAuthors: Record<string, boolean | null> = {}) {
	const engine = createMockEngine([...sampleRepositories, sampleMergedRepository, sampleMergedAdminRepository], undefined, {
		sidebar: { tags: defaultPreferences().tags, sidebarTags: emptySidebarTags(), groups: [{ id: "shop", name: "Shop" }], membership: { [STOREFRONT]: "shop", [ADMIN]: "shop" } },
	});
	engine.setPullRequests(STOREFRONT, authored(sampleMergedRepository, authors));
	engine.setPullRequests(ADMIN, authored(sampleMergedAdminRepository, adminAuthors));
	const asked: string[] = [];
	const previewDone = engine.previewDone;
	engine.previewDone = (request: DonePreviewRequest) => {
		asked.push(`${request.path} ${request.options.review}`);
		return previewDone(request);
	};
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	return { store, engine, asked };
}

const storefront = (store: AppStore) => store.getState().repositories.find(repository => repository.path === STOREFRONT)!;

/** A session as the dialogs make it: for these paths when picked, otherwise for the merged worktrees. */
function sessionOf(store: AppStore, picked?: readonly string[]): CleanUpSession {
	return createCleanUpSession({
		...storeRemovalParts(store, STOREFRONT, picked !== undefined),
		candidates: picked ? storefront(store).worktrees.filter(worktree => picked.includes(worktree.path)) : mergedCandidates(storefront(store), store.getState().pullRequests[STOREFRONT]),
		keepsLoss: picked !== undefined,
	});
}

const none = () => {};
const actions = { onDeletesReviews: none, onRefresh: none, onOpenDone: none, onTick: none, onTickAll: none, onRemove: none, onClose: none };
const view = (session: CleanUpSession) => renderToStaticMarkup(<CleanUpMergedDialogView repository="storefront" session={session.getState()} beingRemoved={() => false} runningSessions={() => 0} {...actions} />);
const pickedView = (session: CleanUpSession) => renderToStaticMarkup(<PickedDoneView repository="storefront" session={session.getState()} nested={[]} beingRemoved={() => false} runningSessions={() => 0} onNested={none} {...actions} />);
const switchOf = (markup: string) => markup.match(/<input[^>]*role="switch"[^>]*>/)?.[0] ?? null;
const toasts = (store: AppStore) => store.getState().toasts;

async function run(store: AppStore, session: CleanUpSession) {
	session.start();
	await settle();
	expect(session.remove()).toBe(true);
	const end = Date.now() + 2000;
	while (toasts(store).length === 0) {
		if (Date.now() > end) throw new Error("the run did not end");
		await Bun.sleep(5);
	}
}

describe("what becomes of each worktree's review", () => {
	const review = (state: PullRequestState, author: boolean | null, always: boolean, branch: string | null = "feat/coupons") => {
		const list = authored(sampleMergedRepository, { "feat/coupons": author });
		const { reviewDelete, ...preferences } = defaultPreferences();
		const pullRequests = list.ok ? { ...list, worktrees: list.worktrees.map(entry => entry.outcome === "found" ? { ...entry, pullRequest: { ...entry.pullRequest, state } } : entry) } : list;
		return cleanUpReviewOf({
			pullRequests: { [STOREFRONT]: pullRequests },
			preferences: { ...preferences, reviewDelete: always ? withReviewDeleteChoice(reviewDelete, STOREFRONT, "always") : reviewDelete },
		}, STOREFRONT)({ path: COUPONS, branch });
	};

	test("the author's merged one goes by Timber's own rule, and an unmerged one only at Always", () => {
		expect([review("merged", true, false), review("merged", true, true)]).toEqual(["default", "default"]);
		expect([review("open", true, false), review("open", true, true)]).toEqual(["keep", "delete"]);
	});

	test("someone else's, or an author not known, is kept at either setting", () => {
		for (const author of [false, null]) for (const always of [false, true]) for (const state of ["merged", "open"] as const) expect(review(state, author, always)).toBe("keep");
	});

	test("a pull request of another branch, or no branch, deletes nothing", () => {
		expect(review("open", true, true, "feat/other")).toBe("keep");
		expect(review("merged", true, true, null)).toBe("keep");
	});
});

describe("Clean up merged's review switch", () => {
	test("on, the author's rows run plain and say so; anyone else's, or an unknown author's, run with --keep-review", async () => {
		const { store } = await startedStore({ "chore/ci-cache": false, "fix/currency-rounding": null });
		const session = sessionOf(store);
		expect(switchOf(view(session))).toContain('checked=""');
		session.start();
		await settle();
		const markup = view(session);
		expect(markup).toContain(CLEAN_UP_REVIEW_SWITCH_LABEL);
		expect(markup).toContain(`timber __ide-done preview -- ${COUPONS}`);
		for (const path of [CI_CACHE, ROUNDING]) expect(markup).toContain(`timber __ide-done preview --keep-review -- ${path}`);
		expect(markup.match(/is deleted for everyone/g)).toHaveLength(1);
		expect(markup).toContain("the review refs/timber/reviews/feat/coupons on origin");
		expect(markup).toContain(CLEAN_UP_DELETES_REVIEWS_NOTE);
		// The foot is about what Remove does, so about ticked rows only.
		session.tick(COUPONS, false);
		expect(view(session)).not.toContain(CLEAN_UP_DELETES_REVIEWS_NOTE);
	});

	test("off, every row is previewed again with --keep-review, and answers to the round before are dropped", async () => {
		const { store, asked } = await startedStore();
		const session = sessionOf(store);
		session.start();
		// Before the first answers arrive.
		expect(session.setDeletesReviews(false)).toBe(true);
		expect(session.setDeletesReviews(false)).toBe(false);
		await settle();
		expect(asked.slice(-4).every(entry => entry.endsWith(" keep"))).toBe(true);
		expect(readyRows(session.getState()).map(row => [row.review, row.preview.options.keepReview])).toEqual([["keep", true], ["keep", true], ["keep", true]]);
		const markup = view(session);
		expect(switchOf(markup)).not.toContain("checked");
		expect(markup.match(/preview --keep-review --/g)).toHaveLength(4);
		expect(markup).toContain(CLEAN_UP_REVIEWS_NOTE.replaceAll("'", "&#x27;"));
		expect(session.setDeletesReviews(true)).toBe(true);
		await settle();
		expect(readyRows(session.getState()).map(row => row.review)).toEqual(["default", "default", "default"]);
	});

	test("it is hidden when no row is the person's, and every row keeps its review", async () => {
		const { store, asked } = await startedStore(NOBODY);
		const session = sessionOf(store);
		session.start();
		await settle();
		expect(switchOf(view(session))).toBeNull();
		expect(session.setDeletesReviews(true)).toBe(false);
		expect(asked).toHaveLength(4);
		expect(asked.every(entry => entry.endsWith(" keep"))).toBe(true);
	});

	test("a preview for another branch than the one whose author was read is not used to delete", async () => {
		const { store } = await startedStore();
		const session = createCleanUpSession({
			...storeRemovalParts(store, STOREFRONT),
			candidates: [storefront(store).worktrees.find(worktree => worktree.path === COUPONS)!],
			preview: async request => {
				const result = await store.previewDone(request);
				return result.outcome === "previewed" ? { ...result, preview: { ...result.preview, worktree: { ...result.preview.worktree, branch: "feat/other" } } } : result;
			},
		});
		session.start();
		await settle();
		const [row] = session.getState().rows;
		expect(row?.kind === "skipped" && row.reason).toContain("another branch");
	});
});

describe("how a run says what became of the reviews", () => {
	test("a review the remote refused to delete is named, its worktree counts as removed, and its sessions end", async () => {
		const { store, engine } = await startedStore();
		engine.refuseReviewDeletion("feat/coupons", "declined by hook");
		await store.openTerminal({ repository: STOREFRONT, worktree: COUPONS, cols: 80, rows: 24 });
		const session = sessionOf(store);
		session.start();
		await settle();
		session.tick(ROUNDING, false);
		await run(store, session);
		expect(toasts(store)).toMatchObject([{ text: "Removed 2 merged worktrees from storefront. Review not deleted: feat/coupons (declined by hook). The sidebar shows what Timber said.", problem: true }]);
		expect(store.getState().removals).toMatchObject([{ worktree: { path: COUPONS }, status: { kind: "failed", gone: true } }]);
		expect(store.getState().terminals.filter(terminal => terminal.path === COUPONS)).toEqual([]);
	});

	test("picked worktrees name it too, and not as a worktree that was not removed", async () => {
		const { store, engine } = await startedStore();
		engine.refuseReviewDeletion("feat/coupons", "declined by hook");
		await run(store, sessionOf(store, [COUPONS, CI_CACHE]));
		expect(toasts(store)).toMatchObject([{ text: "Removed 2 worktrees in storefront. Review not deleted: feat/coupons (declined by hook). The sidebar shows what Timber said.", problem: true }]);
	});

	test("a review Timber kept though its preview said it may go is named with the reason; one kept on request is not", async () => {
		const { store, engine } = await startedStore({ "chore/ci-cache": false });
		const session = sessionOf(store, [COUPONS, CI_CACHE]);
		session.start();
		await settle();
		// Timber finds another author when it removes than the app read before.
		engine.setPullRequests(STOREFRONT, authored(sampleMergedRepository, NOBODY));
		expect(session.remove()).toBe(true);
		while (toasts(store).length === 0) await Bun.sleep(5);
		expect(toasts(store)).toMatchObject([{ text: "Removed 2 worktrees in storefront. Review not deleted: feat/coupons (the pull request is someone else's).", problem: true }]);
	});

	test("a review kept on the remote is named even when its local ref was left behind too", async () => {
		const { store, engine } = await startedStore();
		const applyDone = engine.applyDone;
		engine.applyDone = async request => {
			await applyDone(request);
			const review = { kind: "failed", ref: "refs/timber/reviews/feat/coupons", diagnostic: "locked", localOnly: true, kept: { kind: "kept", reason: "different-commit", diagnostic: null } } as const;
			return { outcome: "failed", ran: true, review, failure: { command: null, diagnostic: "The review was not cleaned up.", output: null } };
		};
		await run(store, sessionOf(store, [COUPONS]));
		expect(toasts(store)).toMatchObject([{ text: "Removed 1 worktree in storefront. Review not deleted: feat/coupons (the pull request merged a different commit than the branch's last one). Local review data left behind: feat/coupons (locked). The sidebar shows what Timber said.", problem: true }]);
	});

	test("with every review deleted the toast is as before", async () => {
		const { store } = await startedStore();
		await run(store, sessionOf(store, [COUPONS, CI_CACHE]));
		expect(toasts(store)).toMatchObject([{ text: "Removed 2 worktrees in storefront." }]);
		expect(toasts(store)[0]?.problem ?? false).toBe(false);
	});

	test("a review ref left in the repository is not said to be a review not deleted", () => {
		expect(describeReviewsLeft([])).toBeNull();
		expect(describeReviewsLeft([
			{ label: "a", outcome: { kind: "failed", ref: "refs/timber/reviews/a", diagnostic: "locked.", localOnly: true } },
			{ label: "b", outcome: { kind: "failed", ref: "refs/timber/reviews/b", diagnostic: null } },
			{ label: "c", outcome: { kind: "kept", reason: "not-merged", diagnostic: null } },
		])).toBe("Reviews not deleted: b, c (the pull request has not merged). Local review data left behind: a (locked). The sidebar shows what Timber said.");
	});
});

describe("picked worktrees", () => {
	test("an unmerged pull request's review is kept, with no switch when it is the only one, until the setting is Always", async () => {
		const { store } = await startedStore();
		const only = sessionOf(store, [WISHLIST]);
		expect(only.getState().deletesReviews).toBeNull();
		const mixed = sessionOf(store, [COUPONS, WISHLIST]);
		mixed.start();
		await settle();
		const markup = pickedView(mixed);
		expect(switchOf(markup)).toContain('checked=""');
		expect(markup).toContain(`timber __ide-done preview -- ${COUPONS}`);
		expect(markup).toContain(`timber __ide-done preview --keep-review -- ${WISHLIST}`);

		await store.savePreferences({ reviewDelete: withReviewDeleteChoice(store.getState().preferences.reviewDelete, STOREFRONT, "always") });
		const always = sessionOf(store, [WISHLIST]);
		always.start();
		await settle();
		expect(pickedView(always)).toContain(`timber __ide-done preview --delete-review -- ${WISHLIST}`);
		expect(pickedView(always)).toContain("is deleted for everyone.");
	});
});

describe("a group", () => {
	const groupView = (opened: NonNullable<ReturnType<typeof openGroupCleanUp>>) => renderToStaticMarkup(
		<CleanUpMergedGroupDialogView group={opened.label} sections={opened.sections.map(section => ({ repository: section.repository, name: section.repository, session: section.session.getState() }))} beingRemoved={() => false} runningSessions={() => 0} {...actions} />,
	);

	test("one switch covers every repository, each by its own pull requests", async () => {
		const { store } = await startedStore({}, NOBODY);
		const opened = openGroupCleanUp(store, "shop")!;
		for (const section of opened.sections) section.session.start();
		await settle();
		const markup = groupView(opened);
		expect(markup.match(/role="switch"/g)).toHaveLength(1);
		expect(switchOf(markup)).toContain('checked=""');
		expect(markup).toContain(`timber __ide-done preview -- ${COUPONS}`);
		expect(markup).toContain(`timber __ide-done preview --keep-review -- ${ADMIN}-worktrees/feat-coupons`);
		setGroupDeletesReviews(opened, opened.sections, false);
		await settle();
		const off = groupView(opened);
		expect(switchOf(off)).not.toContain("checked");
		expect(off).not.toContain("timber __ide-done preview -- ");
	});

	test("flipping it while previews wait their turn leaves a repository without the switch as it was", async () => {
		const { store } = await startedStore({}, NOBODY);
		const opened = openGroupCleanUp(store, "shop")!;
		for (const section of opened.sections) section.session.start();
		// The storefront's four run, so the other repository's all wait.
		setGroupDeletesReviews(opened, opened.sections, false);
		await settle();
		await settle();
		const [first, second] = opened.sections;
		expect(readyRows(first!.session.getState()).map(row => row.review)).toEqual(["keep", "keep", "keep"]);
		expect(readyRows(second!.session.getState())).toHaveLength(2);
	});

	test("there is no switch when no repository has a review of the person's", async () => {
		const { store } = await startedStore(NOBODY, NOBODY);
		expect(switchOf(groupView(openGroupCleanUp(store, "shop")!))).toBeNull();
	});
});

test("the setting's hint names Clean up merged and picked worktrees", () => {
	expect(REVIEWS_TEXT.settingHint).toContain("Clean up merged and Done for picked worktrees");
});
