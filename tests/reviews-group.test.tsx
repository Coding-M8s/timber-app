import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewsGroupView, type ReviewsGroupViewProps } from "../src/mainview/components/settings/ReviewsGroup";
import { REVIEWS_TEXT, authoredReviews, describeDeleteOutcome, describeNoAuthoredReviews } from "../src/mainview/components/settings/reviews-group-parts";
import { type ReviewRun, describeRunToast } from "../src/mainview/review-run";
import { createMockEngine, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { createReviewRuns } from "../src/mainview/store/review-runs";
import { createAppStore } from "../src/mainview/store/store";
import {
	REVIEW_DELETE_LIMIT, defaultReviewDeleteSetting, forgetReviewDeleteRepository, readReviewDeleteSetting, reviewDeleteChoice, withReviewDeleteChoice,
} from "../src/shared/review-delete-setting";
import type { RemoteReview, ReviewDeleteResult, ReviewList } from "../src/shared/timber-reviews";
import { AgentReviewsGroupView } from "../src/mainview/components/settings/AgentReviewsGroup";
import { AGENT_REVIEWS_TEXT } from "../src/mainview/components/settings/agent-reviews-text";
import { type AgentReviewSetting, agentReviewVariables, defaultAgentReviewSetting, readAgentReviewSetting } from "../src/shared/agent-review-setting";
import { applyPreferenceChange, defaultPreferences } from "../src/shared/preferences";
import type { SectionSave } from "../src/mainview/components/settings/SettingsSection";
import { until } from "./support/runtime";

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
			choice="merged" save={{ state: "idle" }} list={{ state: "idle" }} deletion={null} ticked={new Set()} run={null}
			onChoice={() => {}} onList={() => {}} onAsk={() => {}} onCancel={() => {}} onDelete={() => {}}
			onTick={() => {}} onTickAll={() => {}} onAskTicked={() => {}} onDeleteTicked={() => {}}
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

describe("Settings, Agents, Agent reviews (issue 775)", () => {
	const draw = (setting: AgentReviewSetting, save: SectionSave = { state: "idle" }) => renderToStaticMarkup(<AgentReviewsGroupView setting={setting} save={save} onChange={() => {}} />);
	/** The switch whose label is `label`, as drawn. */
	const switchOf = (markup: string, label: string) => {
		const at = markup.indexOf(label);
		return markup.slice(markup.lastIndexOf("<input", at), markup.indexOf(">", markup.lastIndexOf("<input", at)) + 1);
	};

	test("Timber reviews are on and publishing without asking is off by default", () => {
		expect(defaultAgentReviewSetting()).toEqual({ timberReviews: true, publishWithoutAsking: false });
		expect(defaultPreferences().agentReviews).toEqual(defaultAgentReviewSetting());
		const markup = draw(defaultAgentReviewSetting());
		expect(switchOf(markup, AGENT_REVIEWS_TEXT.timberReviews)).toContain('checked=""');
		expect(switchOf(markup, AGENT_REVIEWS_TEXT.publish)).not.toContain("checked");
		expect(switchOf(markup, AGENT_REVIEWS_TEXT.publish)).not.toContain("disabled");
		expect(markup).not.toContain(AGENT_REVIEWS_TEXT.publishOff.replaceAll('"', "&quot;"));
	});

	test("says published reviews are readable by anyone with access to the repository, and that changes apply to new sessions", () => {
		expect(AGENT_REVIEWS_TEXT.publishHint).toContain("review remote");
		expect(AGENT_REVIEWS_TEXT.publishHint).toContain("Anyone with access to the repository can read a published review.");
		expect(AGENT_REVIEWS_TEXT.description).toContain("Changes apply to sessions opened after them");
		const markup = draw(defaultAgentReviewSetting());
		expect(markup).toContain("Anyone with access to the repository can read a published review.");
		expect(markup).toContain(AGENT_REVIEWS_TEXT.title);
	});

	test("with agent reviews off, the publish switch is disabled, says why, and keeps its saved value", () => {
		const markup = draw({ timberReviews: false, publishWithoutAsking: true });
		const publish = switchOf(markup, AGENT_REVIEWS_TEXT.publish);
		expect(publish).toContain("disabled");
		expect(publish).toContain('checked=""');
		expect(markup).toContain(AGENT_REVIEWS_TEXT.publishOff.replaceAll('"', "&quot;"));
		expect(agentReviewVariables({ timberReviews: false, publishWithoutAsking: true })).toEqual({ TIMBER_AGENT_REVIEWS: "off", TIMBER_REVIEW_PUBLISH: "ask" });
	});

	test("both switches wait while saving, and a failed save says why", () => {
		const markup = draw(defaultAgentReviewSetting(), { state: "saving" });
		expect(switchOf(markup, AGENT_REVIEWS_TEXT.timberReviews)).toContain("disabled");
		expect(switchOf(markup, AGENT_REVIEWS_TEXT.publish)).toContain("disabled");
		expect(draw(defaultAgentReviewSetting(), { state: "failed", message: "Could not write settings.json" })).toContain('role="alert">Could not write settings.json');
	});

	test("a saved value that cannot be read whole takes the defaults, never publishing without asking", () => {
		expect(readAgentReviewSetting({ timberReviews: false, publishWithoutAsking: true })).toEqual({ timberReviews: false, publishWithoutAsking: true });
		expect(readAgentReviewSetting({ publishWithoutAsking: true })).toBeUndefined();
		expect(readAgentReviewSetting({ timberReviews: true, publishWithoutAsking: "yes" })).toBeUndefined();
		expect(readAgentReviewSetting([true, true])).toBeUndefined();
		expect(readAgentReviewSetting(null)).toBeUndefined();
		expect(applyPreferenceChange(defaultPreferences(), { agentReviews: { timberReviews: true } as unknown as AgentReviewSetting }).unreadable).toEqual(["agentReviews"]);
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

describe("several reviews together (issue 1184)", () => {
	const three = read([review("feat/a", true), review("feat/b", true), review("feat/c", true), review("feat/theirs", false)]);
	const shown = { state: "read", list: three } as const;
	const answered = (branch: string, outcome: "deleted" | "absent" | "refused" | "failed" | "cancelled", diagnostic: string | null = null): ReviewDeleteResult =>
		({ ok: true, outcome, branch, remote: "origin", ref: `refs/timber/reviews/${branch}`, reason: outcome === "refused" ? "offline" : null, diagnostic });
	/** Each button's label, and whether it is off. */
	const buttons = (markup: string) => [...markup.matchAll(/<button([^>]*)>([^<]*)<\/button>/g)].map(match => ({ label: match[2]!, off: match[1]!.includes("disabled") }));
	const button = (markup: string, label: string) => buttons(markup).find(candidate => candidate.label === label);
	const boxes = (markup: string) => markup.match(/<input type="checkbox"[^>]*>/g) ?? [];

	test("each of your reviews has a box, none ticked at first, and the button is off until one is", () => {
		const markup = render({ list: shown });
		expect(boxes(markup)).toHaveLength(3);
		expect(boxes(markup).some(box => box.includes("checked") || box.includes("disabled"))).toBe(false);
		expect(button(markup, "Delete reviews…")).toEqual({ label: "Delete reviews…", off: true });
		expect(button(render({ list: shown, ticked: new Set(["feat/a", "feat/c"]) }), "Delete 2 reviews…")?.off).toBe(false);
		expect(button(render({ list: shown, ticked: new Set(["feat/a"]) }), "Delete 1 review…")?.off).toBe(false);
		expect(render({ list: { state: "read", list: read([]) } })).not.toContain(REVIEWS_TEXT.selectAll);
	});

	test("the question names every ticked branch with its command, and no other", () => {
		const markup = render({ list: shown, ticked: new Set(["feat/a", "feat/c", "feat/theirs"]), deletion: { state: "confirming-ticked" } });
		expect(markup).toContain("Delete these 2 reviews on origin? This deletes every reviewer&#x27;s decisions for everyone, and cannot be undone.");
		expect(markup.match(/timber review delete --branch [^<]*/g)).toEqual(["timber review delete --branch feat/a --yes --json", "timber review delete --branch feat/c --yes --json"]);
		expect(button(markup, REVIEWS_TEXT.confirmTicked)?.off).toBe(false);
		expect(boxes(markup).every(box => box.includes("disabled"))).toBe(true);
	});

	test("while it runs, its progress shows and every tick and delete button is off, also with no list read", () => {
		const run: ReviewRun = { running: true, branches: ["feat/a", "feat/b", "feat/c"], ended: [{ branch: "feat/a", result: answered("feat/a", "deleted") }] };
		const markup = render({ list: shown, ticked: new Set(["feat/a", "feat/b", "feat/c"]), run });
		expect(markup).toContain("Deleting review 2 of 3: feat/b");
		expect(boxes(markup).every(box => box.includes("disabled"))).toBe(true);
		expect(buttons(markup).every(candidate => candidate.off)).toBe(true);
		const reopened = render({ run });
		expect(reopened).toContain("Deleting review 2 of 3: feat/b");
		expect(button(reopened, REVIEWS_TEXT.list)?.off).toBe(true);
	});

	test("ticks wait while the list is read and while one review is deleted", () => {
		for (const change of [{ list: { state: "loading", last: three } }, { list: shown, deletion: { branch: "feat/a", state: "running" } }] as const) {
			const markup = render({ ...change, ticked: new Set(["feat/b"]) });
			expect(boxes(markup).every(box => box.includes("disabled"))).toBe(true);
			expect(button(markup, "Delete 1 review…")?.off).toBe(true);
		}
	});

	test("once it ended, each problem shows its branch and reason, also with no review left", () => {
		const run: ReviewRun = {
			running: false, branches: ["feat/a", "feat/b", "feat/c", "feat/d"], ended: [
				{ branch: "feat/a", result: answered("feat/a", "refused", "Offline.") },
				{ branch: "feat/b", result: { ok: false, message: "Timber was not found on PATH." } },
				{ branch: "feat/c", result: answered("feat/c", "absent") },
				{ branch: "feat/d", result: answered("feat/d", "deleted", "A local ref was left.") },
			],
		};
		const markup = render({ list: { state: "read", list: read([]) }, run });
		expect(markup).toContain("Deleted 1 of 4 reviews. 1 was already gone. 2 were not confirmed deleted.");
		expect(markup).toContain("<li>feat/a: Timber did not delete the review of feat/a: Offline.</li>");
		expect(markup).toContain("<li>feat/b: Timber was not found on PATH.</li>");
		expect(markup).toContain("A local ref was left.");
		expect(markup).not.toContain("<li>feat/c");
	});

	test("the toast counts what was deleted, names at most three that were not, and says what was not tried", () => {
		const branches = ["a", "b", "c", "d", "e"];
		const failed = (branch: string) => ({ branch, result: answered(branch, "failed") });
		expect(describeRunToast({ running: false, branches: ["a", "b"], ended: ["a", "b"].map(branch => ({ branch, result: answered(branch, "deleted") })) }, "timber", true)).toEqual({ text: "Deleted 2 reviews in timber for everyone.", problem: false });
		expect(describeRunToast({ running: false, branches, ended: branches.map(failed) }, "timber", true)).toEqual({
			text: "Deleted 0 of 5 reviews in timber. Not confirmed deleted: a, b, c and 2 more. Settings, Repository, Reviews has the details.", problem: true,
		});
		expect(describeRunToast({ running: false, branches: ["a", "b"], ended: [{ branch: "a", result: answered("a", "deleted") }] }, "timber", false)).toEqual({
			text: "Deleted 1 of 2 reviews in timber. 1 was not tried, because the repository left the list.", problem: true,
		});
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

	/** Holds each deletion until it is let go, and counts how many run at once. */
	function held(engine: Awaited<ReturnType<typeof started>>["engine"]) {
		const ask = engine.deleteReview.bind(engine);
		const waiting: (() => void)[] = [];
		const asked: string[] = [];
		engine.deleteReview = async request => {
			asked.push(request.branch);
			await new Promise<void>(resolve => waiting.push(resolve));
			return ask(request);
		};
		return { asked, waiting, next: () => until(() => waiting.length > 0).then(() => waiting.shift()!()) };
	}
	const mineOf = (branches: readonly string[]) => branches.map((branch, index) => ({ branch, rounds: 1, pullRequest: { number: index + 1, state: "merged" as const, author: "you" }, viewerIsAuthor: true }));

	test("a run with a refused and a failed deletion goes on, deletes only the branches given, and one toast says how it ended (issue 1184)", async () => {
		const { engine, store } = await started();
		engine.setRemoteReviews(TIMBER, mineOf(["feat/a", "feat/b", "feat/c", "feat/kept"]));
		engine.setReviewDeleteEnding("feat/a", "offline");
		engine.setReviewDeleteEnding("feat/b", "failed");
		await store.deleteReviews({ repository: TIMBER, branches: ["feat/a", "feat/b", "feat/c", "feat/c"] });
		expect(engine.deletedReviews()).toEqual(["feat/c"]);
		const run = store.getState().reviewRuns[TIMBER]!;
		expect(run.running).toBe(false);
		expect(run.ended.map(end => [end.branch, end.result.ok && end.result.outcome, end.result.ok && end.result.diagnostic])).toEqual([
			["feat/a", "refused", "GitHub could not be reached; check connectivity and try again."],
			["feat/b", "failed", "The remote refused to delete refs/timber/reviews/feat/b."],
			["feat/c", "deleted", null],
		]);
		expect(store.getState().toasts.map(toast => [toast.text, toast.problem])).toEqual([["Deleted 1 of 3 reviews in timber. Not confirmed deleted: feat/a, feat/b. Settings, Repository, Reviews has the details.", true]]);
		store.dismissReviewRun(TIMBER);
		expect(store.getState().reviewRuns).toEqual({});
	});

	test("deletions run one at a time, a second run meanwhile is ignored, and no answer is not called a failure to delete", async () => {
		const { engine, store } = await started();
		const { asked, waiting, next } = held(engine);
		const run = store.deleteReviews({ repository: TIMBER, branches: ["fix/merged-login", "feat/github-issue-lookup"] });
		await store.deleteReviews({ repository: TIMBER, branches: ["feat/alice-search"] });
		store.dismissReviewRun(TIMBER);
		expect(store.getState().reviewRuns[TIMBER]).toMatchObject({ running: true, ended: [] });
		expect([asked, waiting.length]).toEqual([["fix/merged-login"], 1]);
		await next();
		await until(() => asked.length === 2);
		expect(store.getState().reviewRuns[TIMBER]!.ended).toHaveLength(1);
		await next();
		await run;
		expect(engine.deletedReviews()).toEqual(["fix/merged-login", "feat/github-issue-lookup"]);

		engine.deleteReview = () => Promise.reject(new Error("no answer"));
		await store.deleteReviews({ repository: TIMBER, branches: ["feat/alice-search"] });
		expect(store.getState().toasts.at(-1)!.text).toContain("Not confirmed deleted: feat/alice-search.");
		await store.deleteReviews({ repository: TIMBER, branches: [] });
		expect(store.getState().toasts).toHaveLength(2);
	});

	test("a repository removed during a run stops it after the deletion under way, and its late answer brings nothing back", async () => {
		const { engine, store } = await started();
		const { asked, next } = held(engine);
		const run = store.deleteReviews({ repository: TIMBER, branches: ["fix/merged-login", "feat/github-issue-lookup"] });
		await store.removeRepository(TIMBER);
		expect(store.getState().reviewRuns).toEqual({});
		await next();
		await run;
		expect(asked).toEqual(["fix/merged-login"]);
		expect(store.getState().reviewRuns).toEqual({});
		expect(store.getState().toasts.at(-1)!.text).toContain("1 was not tried, because the repository left the list.");
	});

	test("a late answer of a run whose repository was removed and added again leaves the newer run alone", async () => {
		const { store } = await started();
		let state = { repositories: store.getState().repositories, reviewRuns: store.getState().reviewRuns };
		const waiting: ((result: ReviewDeleteResult) => void)[] = [];
		const toasts: string[] = [];
		const runs = createReviewRuns({
			state: () => state,
			update: change => { state = { ...state, ...change }; },
			deleteReview: () => new Promise(resolve => waiting.push(resolve)),
			showToast: text => { toasts.push(text); },
		});
		const older = runs.start({ repository: TIMBER, branches: ["feat/a"] });
		runs.forget(TIMBER);
		const newer = runs.start({ repository: TIMBER, branches: ["feat/b"] });
		const newerRun = state.reviewRuns[TIMBER];
		waiting[0]!({ ok: false, message: "Offline." });
		await older;
		expect(state.reviewRuns[TIMBER]).toBe(newerRun);
		// The older run's details are gone, so its toast does not point at them.
		expect(toasts).toEqual(["Deleted 0 of 1 review in timber. Not confirmed deleted: feat/a."]);
		waiting[1]!({ ok: false, message: "Offline." });
		await newer;
		expect(state.reviewRuns[TIMBER]).toMatchObject({ running: false, branches: ["feat/b"] });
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

	test("how agents review is saved in the preferences, and each new session is told it, as the main process tells it (issue 775)", async () => {
		const { engine, store } = await started();
		expect(store.getState().preferences.agentReviews).toEqual({ timberReviews: true, publishWithoutAsking: false });
		/** What the session printed, once it printed `marker` and the prompt after it. */
		const printedAfter = async (id: string, marker: string) => {
			let data = "";
			await until(async () => {
				data = (await engine.readTerminal(id))!.data;
				const at = data.lastIndexOf(marker);
				return at >= 0 && data.indexOf("\r\n", at + marker.length) >= 0;
			});
			return data;
		};
		const told = async () => {
			const opened = await engine.openTerminal({ repository: TIMBER, worktree: TIMBER, cols: 80, rows: 24 });
			if (opened.outcome !== "opened") throw new Error(JSON.stringify(opened));
			engine.writeTerminal(opened.session.id, "printenv\r");
			return { id: opened.session.id, printed: await printedAfter(opened.session.id, "TIMBER_REVIEW_PUBLISH=") };
		};
		const first = await told();
		expect(first.printed).toContain("TIMBER_AGENT_REVIEWS=on\r\nTIMBER_REVIEW_PUBLISH=ask\r\n");
		expect((await store.savePreferences({ agentReviews: { timberReviews: true, publishWithoutAsking: true } })).outcome).toBe("saved");
		expect((await told()).printed).toContain("TIMBER_AGENT_REVIEWS=on\r\nTIMBER_REVIEW_PUBLISH=auto\r\n");
		// With agent reviews off, a session is told to ask, though the publish choice stays saved.
		await store.savePreferences({ agentReviews: { timberReviews: false, publishWithoutAsking: true } });
		expect(store.getState().preferences.agentReviews.publishWithoutAsking).toBe(true);
		const off = await told();
		expect(off.printed).toContain("TIMBER_AGENT_REVIEWS=off\r\nTIMBER_REVIEW_PUBLISH=ask\r\n");
		engine.writeTerminal(off.id, "printenv TIMBER_REVIEW_PUBLISH\r");
		expect(await printedAfter(off.id, "printenv TIMBER_REVIEW_PUBLISH\r\n")).toContain("printenv TIMBER_REVIEW_PUBLISH\r\nask\r\n");
		// The session already running keeps what it started with.
		engine.writeTerminal(first.id, "printenv TIMBER_REVIEW_PUBLISH\r");
		expect(await printedAfter(first.id, "printenv TIMBER_REVIEW_PUBLISH\r\n")).toContain("printenv TIMBER_REVIEW_PUBLISH\r\nask\r\n");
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
