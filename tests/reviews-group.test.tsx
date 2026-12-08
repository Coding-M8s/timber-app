import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewsGroupView, type ReviewsGroupViewProps } from "../src/mainview/components/settings/ReviewsGroup";
import { REVIEWS_TEXT, authoredReviews, describeDeleteOutcome, describeNoAuthoredReviews } from "../src/mainview/components/settings/reviews-group-parts";
import { createMockEngine, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { createAppStore } from "../src/mainview/store/store";
import {
	REVIEW_DELETE_LIMIT, defaultReviewDeleteSetting, forgetReviewDeleteRepository, readReviewDeleteSetting, reviewDeleteChoice, withReviewDeleteChoice,
} from "../src/shared/review-delete-setting";
import type { RemoteReview, ReviewList } from "../src/shared/timber-reviews";

/** Settings, Repository, Reviews (issue 688). */

const TIMBER = "/work/timber";
const BILLING = "/work/billing";

const review = (name: string, viewerIsAuthor: boolean | null, state: "open" | "merged" = "merged", rounds = 2): RemoteReview => ({
	branch: name, name, ref: `refs/timber/reviews/${name}`, rounds, viewerIsAuthor,
	pullRequest: viewerIsAuthor === null ? null : { number: 12, url: "https://github.com/example/app/pull/12", state, author: viewerIsAuthor ? "me" : "alice" },
});
const read = (reviews: RemoteReview[], authorship: Extract<ReviewList, { ok: true }>["authorship"] = null): Extract<ReviewList, { ok: true }> => ({ ok: true, remote: "origin", authorship, reviews });

function render(change: Partial<ReviewsGroupViewProps> = {}): string {
	return renderToStaticMarkup(
		<ReviewsGroupView
			choice="merged" save={{ state: "idle" }} list={{ state: "idle" }} deletion={null}
			onChoice={() => {}} onList={() => {}} onAsk={() => {}} onCancel={() => {}} onDelete={() => {}}
			{...change}
		/>,
	);
}

describe("\"Delete my review on Done\"", () => {
	test("is \"When the PR merged\" by default, and \"Always\" only for the repositories set to it", () => {
		const setting = withReviewDeleteChoice(defaultReviewDeleteSetting(), "/work/a", "always");
		expect(reviewDeleteChoice(setting, "/work/a")).toBe("always");
		expect(reviewDeleteChoice(setting, "/work/b")).toBe("merged");
		expect(reviewDeleteChoice(withReviewDeleteChoice(setting, "/work/a", "merged"), "/work/a")).toBe("merged");
		expect(forgetReviewDeleteRepository(setting, "/work/a")).toEqual({ always: [] });
	});

	test("a saved value that cannot be read whole is never \"Always\"", () => {
		expect(readReviewDeleteSetting({ always: ["/work/b", "/work/a", "/work/a"] })).toEqual({ always: ["/work/a", "/work/b"] });
		expect(readReviewDeleteSetting({ always: ["/work/a", 3] })).toBeUndefined();
		expect(readReviewDeleteSetting({ always: "/work/a" })).toBeUndefined();
		expect(readReviewDeleteSetting([])).toBeUndefined();
		expect(readReviewDeleteSetting({ always: Array.from({ length: REVIEW_DELETE_LIMIT + 1 }, (_, index) => `/work/${index}`) })).toBeUndefined();
	});
});

describe("the list of reviews", () => {
	test("lists only the reviews whose pull request the signed-in login opened", () => {
		const list = read([review("feat/mine", true), review("feat/theirs", false), review("spike", null)]);
		expect(authoredReviews(list).map(entry => entry.name)).toEqual(["feat/mine"]);
		const markup = render({ list: { state: "read", list } });
		expect(markup).toContain("feat/mine");
		expect(markup).toContain("PR #12 merged · 2 rounds");
		expect(markup).not.toContain("feat/theirs");
		expect(markup).not.toContain("spike");
		expect(markup).toContain(REVIEWS_TEXT.onlyAuthor.replace("'", "&#x27;"));
		expect(markup).toContain(REVIEWS_TEXT.open.replace("…", "…"));
	});

	test("with no authored reviews, or authorship that could not be read, the list is empty with the reason", () => {
		expect(describeNoAuthoredReviews(read([review("feat/theirs", false)]))).toBe(REVIEWS_TEXT.none);
		expect(describeNoAuthoredReviews(read([]))).toBe(REVIEWS_TEXT.empty);
		const unread = read([{ ...review("feat/mine", null) }], { reason: "sign-in-needed", diagnostic: "Run gh auth login." });
		expect(describeNoAuthoredReviews(unread)).toBe("Who opened each pull request could not be read (GitHub or Bitbucket needs a sign-in, with gh auth login or GH_TOKEN for GitHub, or timber setup or BITBUCKET_EMAIL and BITBUCKET_API_TOKEN for Bitbucket: Run gh auth login.), so no review can be deleted here.");
		const markup = render({ list: { state: "read", list: unread } });
		expect(markup).not.toContain(REVIEWS_TEXT.confirm);
		expect(markup).toContain("could not be read");
	});

	test("names GitHub or Bitbucket, never GitHub alone, and a remote on neither as such (issue 727)", () => {
		expect(REVIEWS_TEXT.listHint).toBe("Listing reads the review remote and its pull requests on GitHub or Bitbucket. Nothing is changed by it.");
		const words = (reason: "offline" | "sign-in-needed" | "not-github" | "failed") => describeNoAuthoredReviews(read([review("feat/mine", null)], { reason, diagnostic: "Timber's words." }));
		expect(words("not-github")).toContain("(the review remote is on neither GitHub nor Bitbucket: Timber's words.)");
		expect(words("offline")).toContain("(GitHub or Bitbucket could not be reached: ");
		expect(words("failed")).toContain("(the pull request lookup failed: ");
		for (const reason of ["offline", "sign-in-needed", "not-github", "failed"] as const) {
			expect(words(reason)!.replaceAll("GitHub or Bitbucket", "").replaceAll("GitHub nor Bitbucket", "").replaceAll("GH_TOKEN for GitHub", "")).not.toContain("GitHub");
		}
	});

	test("a list that failed shows Timber's words", () => {
		expect(render({ list: { state: "read", list: { ok: false, message: "timber review list --json exited with code 1: offline" } } })).toContain("exited with code 1: offline");
	});

	test("nothing is read until asked, since listing fetches every review", () => {
		const markup = render();
		expect(markup).toContain(REVIEWS_TEXT.list);
		expect(markup).toContain(REVIEWS_TEXT.listHint);
	});

	test("Delete confirms with the branch, the review remote, what it deletes, and the command, before it runs", () => {
		const list = read([review("feat/mine", true)]);
		const markup = render({ list: { state: "read", list }, deletion: { branch: "feat/mine", state: "confirming" } });
		expect(markup).toContain("Delete the review of feat/mine on origin? This deletes every reviewer&#x27;s decisions for everyone");
		expect(markup).toContain("timber review delete --branch feat/mine --yes --json");
		expect(markup).toContain(`>${REVIEWS_TEXT.confirm}</button>`);
		expect(markup).toContain(`>${REVIEWS_TEXT.cancel}</button>`);
	});

	test("how a deletion ended: Timber's reason when it refused or failed", () => {
		expect(describeDeleteOutcome({ ok: true, outcome: "deleted", branch: "feat/mine", remote: "origin", ref: "r", reason: null, diagnostic: null })).toEqual({ text: "Deleted the review of feat/mine for everyone.", problem: false });
		expect(describeDeleteOutcome({ ok: true, outcome: "refused", branch: "feat/mine", remote: "origin", ref: "r", reason: "not-author", diagnostic: "Only its author can delete it." }))
			.toEqual({ text: "Timber did not delete the review of feat/mine: Only its author can delete it.", problem: true });
		expect(describeDeleteOutcome({ ok: false, message: "Timber was not found on PATH." })).toEqual({ text: "Timber was not found on PATH.", problem: true });
		const markup = render({ list: { state: "read", list: read([]) }, deletion: { branch: "feat/mine", state: "ended", text: "Timber did not delete it: offline", problem: true } });
		expect(markup).toContain('role="alert">Timber did not delete it: offline');
	});
});

describe("the reviews, acted out by the mock as Timber would", () => {
	async function started() {
		// The browser build's repositories: billing's pull requests are on Bitbucket.
		const engine = createMockEngine([...sampleRepositories, sampleStatesRepository]);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await Bun.sleep(0);
		return { engine, store };
	}

	test("lists the sample reviews, and deletes one only for its author, then the list no longer has it", async () => {
		const { engine, store } = await started();
		const list = await store.listReviews(TIMBER);
		if (!list.ok) throw new Error(list.message);
		expect(authoredReviews(list).map(entry => entry.name)).toEqual(["feat/github-issue-lookup", "fix/merged-login"]);
		expect(await store.deleteReview({ repository: TIMBER, branch: "feat/alice-search" })).toMatchObject({ ok: true, outcome: "refused", reason: "not-author" });
		expect(await store.deleteReview({ repository: TIMBER, branch: "fix/merged-login" })).toMatchObject({ ok: true, outcome: "deleted" });
		expect(engine.deletedReviews()).toEqual(["fix/merged-login"]);
		const after = await store.listReviews(TIMBER);
		expect(after.ok && after.reviews.map(entry => entry.name)).not.toContain("fix/merged-login");
	});

	test("unread authorship, an unreadable remote, and a remote that refuses", async () => {
		const { engine, store } = await started();
		engine.setReviewAuthorship(TIMBER, "offline");
		const unread = await store.listReviews(TIMBER);
		expect(unread.ok && unread.authorship?.reason).toBe("offline");
		expect(unread.ok && authoredReviews(unread)).toEqual([]);
		engine.setReviewRemoteUnreadable(TIMBER, true);
		expect((await store.listReviews(TIMBER)).ok).toBe(false);
		// While authorship is unread, Timber refuses to delete a review with a pull request, with the same reason and words.
		const refused = await store.deleteReview({ repository: TIMBER, branch: "fix/merged-login" });
		expect(refused).toMatchObject({ ok: true, outcome: "refused", reason: "offline", diagnostic: "GitHub could not be reached; check connectivity and try again." });
		// One without a pull request is refused as having none, since Timber looks no further.
		expect(await store.deleteReview({ repository: TIMBER, branch: "spike/no-pull-request" })).toMatchObject({ ok: true, outcome: "refused", reason: "no-pull-request" });
		expect(engine.deletedReviews()).toEqual([]);
		engine.setReviewDeleteEnding("feat/github-issue-lookup", "failed");
		expect(await store.deleteReview({ repository: TIMBER, branch: "feat/github-issue-lookup" })).toMatchObject({ ok: true, outcome: "failed" });
	});

	test("on a Bitbucket review remote, your reviews are listed with Bitbucket links and can be deleted (issue 727)", async () => {
		const { engine, store } = await started();
		const list = await store.listReviews(BILLING);
		if (!list.ok) throw new Error(list.message);
		const mine = authoredReviews(list);
		expect(mine.map(entry => entry.name)).toEqual(["feat/github-issue-lookup", "fix/merged-login"]);
		expect(mine[0]!.pullRequest?.url).toBe("https://bitbucket.org/example/timber/pull-requests/42");
		expect(await store.deleteReview({ repository: BILLING, branch: "fix/merged-login" })).toMatchObject({ ok: true, outcome: "deleted" });
		expect(engine.deletedReviews()).toEqual(["fix/merged-login"]);
	});

	test("a Bitbucket token without the read:user:bitbucket scope shows Timber's words naming it, in the list and on delete", async () => {
		const { engine, store } = await started();
		engine.setReviewAuthorship(BILLING, "failed");
		const list = await store.listReviews(BILLING);
		if (!list.ok) throw new Error(list.message);
		expect(describeNoAuthoredReviews(list)).toBe("Who opened each pull request could not be read (the pull request lookup failed: Who opened the pull request cannot be checked: The Bitbucket API token cannot read your account; give it the read:user:bitbucket scope.), so no review can be deleted here.");
		const refused = await store.deleteReview({ repository: BILLING, branch: "fix/merged-login" });
		expect(refused).toMatchObject({ ok: true, outcome: "refused", reason: "failed" });
		expect(describeDeleteOutcome(refused)).toEqual({ text: "Timber did not delete the review of fix/merged-login: Who opened the pull request cannot be checked: The Bitbucket API token cannot read your account; give it the read:user:bitbucket scope.", problem: true });
		expect(engine.deletedReviews()).toEqual([]);
		engine.setReviewAuthorship(BILLING, "sign-in-needed");
		const signIn = await store.listReviews(BILLING);
		expect(signIn.ok && signIn.authorship?.diagnostic).toContain("BITBUCKET_API_TOKEN");
	});

	test("the choice is saved in the app's preferences, by repository", async () => {
		const { store } = await started();
		const saved = await store.savePreferences({ reviewDelete: withReviewDeleteChoice(store.getState().preferences.reviewDelete, TIMBER, "always") });
		expect(saved.outcome).toBe("saved");
		expect(reviewDeleteChoice(store.getState().preferences.reviewDelete, TIMBER)).toBe("always");
		await store.removeRepository(TIMBER);
		expect(store.getState().preferences.reviewDelete.always).toEqual([]);
	});
});
