import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { createMockEngine } from "../src/mainview/engine/mock";
import { MOCK_REVIEW_WORKTREE, sampleReviewRound } from "../src/mainview/engine/mock-review-artifacts";
import { decisionsMessageFor } from "../src/mainview/review-artifact-format";
import { createAppStore } from "../src/mainview/store/store";
import { diffShows } from "./support/doc-tabs";

/**
 * The Review tab (issue 662) drawn over the mock engine as the window draws
 * it, and the store's part with the mock acting Timber out: a round that
 * arrives with a sync, an older round, a shot, a finding's path:line, and
 * the decisions sent to an agent. Clicks and keys are in
 * tests/review-tab-browser.test.ts.
 */

const TIMBER = "/work/timber";
const settle = async () => {
	for (let round = 0; round < 12; round++) await Bun.sleep(0);
};

async function reviewOn() {
	const engine = createMockEngine();
	const store = createAppStore(engine);
	store.start();
	await settle();
	const worktree = store.getState().repositories.flatMap(repository => repository.worktrees).find(entry => entry.path === MOCK_REVIEW_WORKTREE)!;
	store.select(worktree.id);
	store.lookReview(TIMBER, worktree.id);
	await settle();
	store.showTab("review");
	return { engine, store, id: worktree.id };
}
const render = (store: ReturnType<typeof createAppStore>) => renderToStaticMarkup(<App store={store} />);

describe("the Review tab, drawn", () => {
	test("the lead, the sync bar's command, each finding's choices with their commands, the questions, and the footer", async () => {
		const { store } = await reviewOn();
		const markup = render(store);
		expect(markup).toContain('id="tab-review"');
		expect(markup).toContain("One blocking finding: the backoff grows without a limit. The rest are optional.");
		expect(markup).toContain(`title="Runs timber __app-review sync -- ${MOCK_REVIEW_WORKTREE}"`);
		expect(markup).toContain(`title="Runs timber __app-review decide --finding=backoff-unbounded --pick=fix -- ${MOCK_REVIEW_WORKTREE}"`);
		expect(markup).toContain("https://github.com/coding-m8s/timber/pull/128 in the browser");
		expect(markup).toContain("Should an offline lookup keep the last answer, or fail?");
		expect(markup).toContain("Decide on a finding to mark your own decisions.");
		// A finding with no fix offers the field for what to do, and no Fix.
		expect(markup).toMatch(/Lookups are not cached[\s\S]*?What to do<\/label>/);
	});

	test("a decision marks itself saving, then Timber's answer names the person and counts it", async () => {
		const { store, id, engine } = await reviewOn();
		engine.holdReviewWrites();
		expect(store.decideReview(id, { kind: "finding", slug: "backoff-unbounded", pick: "fix", note: null })).toBeNull();
		await settle();
		expect(render(store)).toContain("Saving");
		engine.releaseReviewWrites();
		await settle();
		const markup = render(store);
		expect(markup).toContain("1 finding to act on, from your decisions.");
		expect(markup).not.toContain('class="report-pending');
		expect(store.getState().layout.reviewLogins[TIMBER]).toBe("octo-sam");
	});

	test("a question's answer and an Other note are refused empty, and saved with text", async () => {
		const { store, id, engine } = await reviewOn();
		expect(store.decideReview(id, { kind: "question", slug: "offline-lookup", answer: " " })).toBe("Write an answer first.");
		expect(store.decideReview(id, { kind: "finding", slug: "slow-remote-test", pick: "other", note: "" })).toBe("Say what to do instead.");
		expect(store.decideReview(id, { kind: "question", slug: "offline-lookup", answer: "Keep it." })).toBeNull();
		await settle();
		expect(engine.reviewRuns().filter(run => run.action === "decide").map(run => run.decision)).toEqual([{ kind: "question", slug: "offline-lookup", answer: "Keep it." }]);
		expect(render(store)).toContain("Keep it.</textarea>");
	});

	test("a failed push stays on the sync bar with Retry, and a new round arrives with a sync", async () => {
		const { store, id, engine } = await reviewOn();
		engine.failReviewPush(MOCK_REVIEW_WORKTREE, "sign-in-needed");
		store.decideReview(id, { kind: "finding", slug: "backoff-name", pick: "leave", note: null });
		await settle();
		expect(render(store)).toMatch(/class="report-sync failed"[\s\S]*?Retry/);
		engine.failReviewPush(MOCK_REVIEW_WORKTREE, null);
		engine.addReviewViewer(MOCK_REVIEW_WORKTREE, { login: "dee-ray", picks: { "lookup-cache": "fix" }, notes: { "lookup-cache": "Cache for a minute." }, answers: { "offline-lookup": "Fail fast." } });
		engine.publishReviewRound(MOCK_REVIEW_WORKTREE, { ...sampleReviewRound(2), verdict: { state: "ready", text: "Ready to merge." } });
		await store.syncReview(id);
		await settle();
		const markup = render(store);
		expect(markup).toContain("Ready to merge.");
		expect(markup).toContain("3 of 3");
		expect(markup).toContain("Cache for a minute.");
		expect(markup).toContain("Fail fast.");
	});

	test("a shot loads, and an older round is read from the ref, read-only", async () => {
		const { store, id } = await reviewOn();
		const shot = await store.readReviewShot(id, "slow-lookup.png");
		expect(shot.ok && shot.url.startsWith("data:image/png;base64,")).toBe(true);
		await store.showReviewRound(id, 1);
		const markup = render(store);
		expect(markup).toContain("older rounds are read-only");
		expect(markup).toContain("Retries read too early");
		expect(markup).not.toContain('class="report-choice');
		// Round 1 names no shots.
		expect(await store.readReviewShot(id, "slow-lookup.png")).toMatchObject({ ok: false });
		await store.showReviewRound(id, 2);
		expect(render(store)).not.toContain("older rounds are read-only");
	});

	test("a finding's path:line opens the diff against the base with its lines in view; a file not changed is said", async () => {
		const { store, id } = await reviewOn();
		// Nothing chose Base here: the line itself has to switch to it.
		await store.readChanges(store.getState().selection!.repository, id);
		expect(store.getState().changes?.compared).toBe("uncommitted");
		expect(await store.openReviewLine(id, "README.md", 4, 6)).toBeNull();
		expect(store.getState().lineInView).toEqual({ worktree: id, path: "README.md", from: 4, to: 6 });
		expect(store.getState().changes?.compared).toBe("base");
		expect(store.getState().layout.baseChanges).toEqual([id]);
		expect(diffShows(store.getState(), store.getState().selection!.worktree)).toBe(true);
		store.reviewLineShown();
		expect(store.getState().lineInView).toBeNull();
		expect(await store.openReviewLine(id, "src/gone.ts", 9, null)).toBe("src/gone.ts is not among the branch's changes against its base.");
		expect(await store.openReviewLine("nope", "README.md", 1, null)).toBe("The worktree is no longer listed.");
	});

	test("Send to agent's message is the decisions, and sending it leaves the review notes alone", async () => {
		const { store, id } = await reviewOn();
		expect(decisionsMessageFor(store.getState(), id)).toBeNull();
		store.decideReview(id, { kind: "finding", slug: "backoff-unbounded", pick: "jitter", note: null });
		await settle();
		const message = decisionsMessageFor(store.getState(), id)!;
		expect(message.split("\n")[0]).toBe("Review decisions for feat/github-issue-lookup, round 2 (1 finding to act on)");
		expect(message).toContain("Decision: Alternative: Add jitter and cap at 10 retries");
		store.openDialog({ kind: "send-decisions", worktree: id });
		expect(render(store)).toContain("Send decisions");
	});

	test("a Timber without __app-review shows no tab, and nothing more is asked of it", async () => {
		const engine = createMockEngine();
		engine.setReviewSupport(false);
		const store = createAppStore(engine);
		store.start();
		await settle();
		const worktree = store.getState().repositories.flatMap(repository => repository.worktrees).find(entry => entry.path === MOCK_REVIEW_WORKTREE)!;
		store.select(worktree.id);
		store.lookReview(TIMBER, worktree.id);
		await settle();
		expect(store.getState().reviewUnsupported).toBe(true);
		store.lookReview(TIMBER, worktree.id);
		await settle();
		expect(engine.reviewRuns().filter(run => run.worktree === MOCK_REVIEW_WORKTREE)).toHaveLength(1);
		expect(render(store)).not.toContain('id="tab-review"');
	});

	test("text typed and not saved, or a decision still saving, makes quitting ask; the text is saved as the question shows, and the app quits once it is (issue 951)", async () => {
		const { store, id, engine } = await reviewOn();
		const note = { kind: "finding", slug: "slow-remote-test", pick: "other", note: "Use -x" } as const;
		let release = () => {};
		const leave = () => {
			release();
			store.decideReview(id, note);
		};
		release = store.holdReviewText(id, leave);
		expect(store.getState().reviewTextHeld).toBe(1);
		expect(engine.unsavedFilesReported()).toBe(1);
		engine.holdReviewWrites();
		expect(engine.requestQuit()).toBe(false);
		// The question took the text, which now saves.
		expect(store.getState().reviewTextHeld).toBe(0);
		expect(store.getState().reviewTabs[id]!.pending["slow-remote-test"]?.state).toBe("saving");
		expect(engine.unsavedFilesReported()).toBe(1);
		expect(render(store)).toContain("A review decision is still being saved, and quitting now may lose it.");
		engine.releaseReviewWrites();
		await settle();
		expect(engine.unsavedFilesReported()).toBe(0);
		expect(engine.reviewRuns().filter(run => run.action === "decide").map(run => run.decision)).toEqual([note]);
		// Nothing left to lose: the app quits, as the person asked.
		expect(store.getState().quitRequest).toBeNull();
		expect(engine.quitConfirmed()).toBe(true);
	});

	test("a decision Timber did not save keeps the quit question, which says so (issue 951)", async () => {
		const { store, id, engine } = await reviewOn();
		engine.failReviewDecisions("The ref moved.");
		store.decideReview(id, { kind: "finding", slug: "backoff-name", pick: "leave", note: null });
		await settle();
		expect(store.getState().reviewTabs[id]!.pending["backoff-name"]?.state).toBe("failed");
		expect(engine.unsavedFilesReported()).toBe(1);
		expect(engine.requestQuit()).toBe(false);
		await settle();
		expect(engine.quitConfirmed()).toBe(false);
		expect(render(store)).toContain("A review decision was not saved, and will be lost.");
		store.cancelQuit();
		engine.failReviewDecisions(null);
		store.retryReviewDecision(id, "backoff-name");
		await settle();
		expect(engine.unsavedFilesReported()).toBe(0);
		expect(engine.quitConfirmed()).toBe(false);
	});

	test("another round showing saves the text typed on the latest first (issue 951)", async () => {
		const { store, id, engine } = await reviewOn();
		const answer = { kind: "question", slug: "offline-lookup", answer: "Keep it." } as const;
		let release = () => {};
		release = store.holdReviewText(id, () => {
			release();
			expect(store.decideReview(id, answer)).toBeNull();
		});
		await store.showReviewRound(id, 1);
		await settle();
		expect(store.getState().reviewTabs[id]!.round?.round).toBe(1);
		expect(engine.reviewRuns().filter(run => run.action === "decide").map(run => run.decision)).toEqual([answer]);
	});
});
