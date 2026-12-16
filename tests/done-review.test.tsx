import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { DoneDialogView, type DoneDialogViewProps } from "../src/mainview/components/DoneDialog";
import { type DoneReviewSwitch, doneReviewStart, withReviewSwitch } from "../src/mainview/components/done-dialog-parts";
import {
	DONE_REMOTE_NOTE, DONE_REVIEW_KEEP_BRANCH_HINT, DONE_REVIEW_STAYS, DONE_REVIEW_SWITCH_LABEL, describeRemoteEffect, describeReviewOutcome, withReviewOutcome,
} from "../src/mainview/done-format";
import { createMockEngine, doneReviewCleanup, sampleRepositories, sampleStatesRepository } from "../src/mainview/engine/mock";
import { sampleAnswer } from "../src/mainview/engine/mock-pull-requests";
import { createAppStore } from "../src/mainview/store/store";
import type { DoneSessionState } from "../src/mainview/store/done-session";
import type { SyncState, Worktree } from "../src/shared/model";
import type { PullRequest, PullRequestEntry, PullRequestList, PullRequestState } from "../src/shared/pull-requests";
import { defaultPreferences } from "../src/shared/preferences";
import { withReviewDeleteChoice } from "../src/shared/review-delete-setting";
import { DEFAULT_DONE_OPTIONS, type DoneOptions, type DonePreview, describeDonePreview, doneReviewChoice, readDonePreview } from "../src/shared/timber-done";
import { recordedDone } from "./support/timber";

/** The Done dialog and the branch's review (issue 688). */

const REPO = "/work/sample";
const PATH = "/work/sample-worktrees/feat-clean";

function recorded(text: string): DonePreview {
	const reading = readDonePreview(text);
	if (!reading.ok) throw new Error(reading.message);
	return reading.preview;
}

const previews = {
	mergedAuthor: recorded(recordedDone.previews.reviewMergedAuthor),
	deleting: recorded(recordedDone.previews.reviewDelete),
	keeping: recorded(recordedDone.previews.reviewKeep),
};

const inSync: SyncState = { kind: "tracking", upstream: "origin/feat/clean", ahead: 0, behind: 0 };
const worktreeOf = (preview: DonePreview): Worktree => ({ ...preview.worktree, id: preview.worktree.path, sync: inSync, baseCounts: null });
const optionsOf = (preview: DonePreview): DoneOptions => ({
	keepBranch: preview.options.keepBranch, keepIgnored: !preview.options.discardIgnored, base: preview.options.base,
	review: preview.options.deleteReview ? "delete" : preview.options.keepReview ? "keep" : "default",
});
const sessionOf = (preview: DonePreview, options = optionsOf(preview)): DoneSessionState =>
	({ options, preview: { kind: "ready", id: "p", preview, expired: false }, attempted: false });

function render(preview: DonePreview, reviewSwitch: DoneReviewSwitch | null, change: Partial<DoneDialogViewProps> = {}): string {
	return renderToStaticMarkup(
		<DoneDialogView
			repository="sample" worktree={worktreeOf(preview)} gone={false} session={sessionOf(preview)} submission={{ running: false, failure: null }}
			baseDraft="" onBaseDraft={() => {}} onBaseCommit={() => {}} onOptions={() => {}} onRefresh={() => {}} onRemove={() => {}} onClose={() => {}}
			reviewSwitch={reviewSwitch} onReviewSwitch={() => {}}
			{...change}
		/>,
	);
}

const switchOf = (markup: string) => /<input type="checkbox" role="switch"[^>]*>/.exec(markup)?.[0] ?? null;

const pull = (state: PullRequestState, viewerIsAuthor: boolean | null): PullRequest => ({
	number: 7, url: "https://github.com/example/sample/pull/7", title: "Clean", state, baseBranch: "main",
	checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] }, review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor,
});
const listWith = (entry: PullRequestEntry): PullRequestList => ({ ok: true, host: "github", worktrees: [entry] });
const found = (state: PullRequestState, viewerIsAuthor: boolean | null): PullRequestEntry => ({ path: PATH, branch: "feat/clean", outcome: "found", pullRequest: pull(state, viewerIsAuthor) });
const stateWith = (entry: PullRequestEntry | null, always = false) => {
	const preferences = defaultPreferences();
	return {
		pullRequests: entry === null ? {} : { [REPO]: listWith(entry) } as Record<string, PullRequestList>,
		preferences: { ...preferences, reviewDelete: always ? withReviewDeleteChoice(preferences.reviewDelete, REPO, "always") : preferences.reviewDelete },
	};
};
const commandFor = (options: DoneOptions) => describeDonePreview(PATH, options);

describe("where the Done dialog starts about the review", () => {
	test("author with a merged pull request: the switch is on, and the preview is plain timber done; off, it keeps the review", () => {
		const { reviewSwitch, options } = doneReviewStart(stateWith(found("merged", true)), REPO, PATH);
		expect(reviewSwitch).toEqual({ on: true, merged: true });
		expect(commandFor(options)).toBe(`timber __ide-done preview -- ${PATH}`);
		expect(commandFor(withReviewSwitch(options, { on: false, merged: true }))).toBe(`timber __ide-done preview --keep-review -- ${PATH}`);
	});

	test("author with an open or closed pull request: the switch is off; on, the preview has --delete-review", () => {
		for (const state of ["open", "draft", "closed"] as const) {
			const { reviewSwitch, options } = doneReviewStart(stateWith(found(state, true)), REPO, PATH);
			expect(reviewSwitch).toEqual({ on: false, merged: false });
			expect(commandFor(options)).toBe(`timber __ide-done preview --keep-review -- ${PATH}`);
			expect(commandFor(withReviewSwitch(options, { on: true, merged: false }))).toBe(`timber __ide-done preview --delete-review -- ${PATH}`);
		}
	});

	test("with \"Always\", the author's switch is on whether it merged or not", () => {
		const merged = doneReviewStart(stateWith(found("merged", true), true), REPO, PATH);
		expect(merged.reviewSwitch).toEqual({ on: true, merged: true });
		expect(commandFor(merged.options)).toBe(`timber __ide-done preview -- ${PATH}`);
		const open = doneReviewStart(stateWith(found("open", true), true), REPO, PATH);
		expect(open.reviewSwitch).toEqual({ on: true, merged: false });
		expect(commandFor(open.options)).toBe(`timber __ide-done preview --delete-review -- ${PATH}`);
	});

	test("anyone else, an author not known, no pull request, or none read: no switch and --keep-review, with \"Always\" too", () => {
		const entries: (PullRequestEntry | null)[] = [
			found("merged", false), found("merged", null), { path: PATH, branch: "feat/clean", outcome: "none" },
			{ path: PATH, branch: "feat/clean", outcome: "failed", reason: "offline", diagnostic: "offline" }, null,
		];
		for (const entry of entries) {
			for (const always of [false, true]) {
				const { reviewSwitch, options } = doneReviewStart(stateWith(entry, always), REPO, PATH);
				expect(reviewSwitch).toBeNull();
				expect(options).toEqual(DEFAULT_DONE_OPTIONS);
				expect(commandFor(options)).toBe(`timber __ide-done preview --keep-review -- ${PATH}`);
			}
		}
	});

	test("a bot's worktree follows the same rule: a pull request opened by the bot's login is the author's only when GitHub says the signed-in login opened it", () => {
		// The app runs Timber with the person's login, so a pull request a bot opened with another login reads viewerIsAuthor false.
		expect(doneReviewStart(stateWith(found("merged", false)), REPO, PATH)).toEqual({ reviewSwitch: null, options: DEFAULT_DONE_OPTIONS });
		// A bot that opened it with the person's own login is the author.
		expect(doneReviewStart(stateWith(found("merged", true)), REPO, PATH).reviewSwitch).toEqual({ on: true, merged: true });
	});

	test("keeping the branch keeps the review, and the switch's place comes back after", () => {
		const reviewSwitch = { on: true, merged: false };
		const kept = withReviewSwitch({ ...DEFAULT_DONE_OPTIONS, keepBranch: true }, reviewSwitch);
		expect(kept.review).toBe("keep");
		expect(withReviewSwitch({ ...kept, keepBranch: false }, reviewSwitch).review).toBe("delete");
	});
});

describe("the Done dialog's review part", () => {
	test("the author's switch shows under the branch line, on, saying it removes every reviewer's decisions", () => {
		const markup = render(previews.mergedAuthor, { on: true, merged: true });
		expect(markup).toContain(DONE_REVIEW_SWITCH_LABEL);
		expect(markup).toContain("every reviewer&#x27;s decisions");
		expect(switchOf(markup)).toContain('checked=""');
		expect(markup.indexOf("Branch feat/clean in sample")).toBeLessThan(markup.indexOf(DONE_REVIEW_SWITCH_LABEL));
		expect(markup).toContain(`timber __ide-done preview -- ${PATH}`);
		expect(markup).not.toContain(DONE_REVIEW_STAYS);
	});

	test("off, the switch is not checked", () => {
		expect(switchOf(render(previews.keeping, { on: false, merged: false }))).not.toContain("checked");
	});

	test("anyone else gets no switch and the quiet line", () => {
		const markup = render(previews.keeping, null);
		expect(switchOf(markup)).toBeNull();
		expect(markup).toContain(DONE_REVIEW_STAYS);
		expect(markup).toContain(`timber __ide-done preview --keep-review -- ${PATH}`);
	});

	test("while the branch is kept, the switch is off and says why", () => {
		const markup = render(previews.mergedAuthor, { on: true, merged: true }, { session: sessionOf(previews.mergedAuthor, { ...optionsOf(previews.mergedAuthor), keepBranch: true, review: "keep" }) });
		expect(switchOf(markup)).toContain('disabled=""');
		expect(switchOf(markup)).not.toContain("checked");
		expect(markup).toContain(DONE_REVIEW_KEEP_BRANCH_HINT);
	});

	test("the preview says what becomes of the review on the remote", () => {
		expect(describeRemoteEffect(previews.keeping, false)).toBe(DONE_REMOTE_NOTE);
		expect(describeRemoteEffect(previews.deleting, true)).toBe("After the branch is deleted, the review refs/timber/reviews/feat/clean on origin, with every reviewer's decisions, is deleted for everyone. Nothing else on a remote is touched.");
		expect(describeRemoteEffect(previews.mergedAuthor, true)).toStartWith("If your pull request merged this branch's last commit, the review refs/timber/reviews/feat/clean on origin");
		// Asked to delete, and Timber names no review: its setting keeps it.
		expect(describeRemoteEffect({ ...previews.mergedAuthor, review: null }, true)).toContain("delete_review_after_merge");
		expect(render(previews.deleting, { on: true, merged: false })).toContain("is deleted for everyone");
	});
});

describe("the outcome after Done", () => {
	test("deleted, kept with the reason, or not deleted, with the ref", () => {
		expect(describeReviewOutcome({ kind: "deleted" })).toBe("Review deleted for everyone");
		expect(describeReviewOutcome({ kind: "kept", reason: "different-commit", diagnostic: null })).toBe("Review kept: the pull request merged a different commit than the branch's last one");
		expect(describeReviewOutcome({ kind: "kept", reason: "offline", diagnostic: null })).toBe("Review kept: the review remote, or GitHub or Bitbucket, could not be reached");
		expect(describeReviewOutcome({ kind: "kept", reason: "not-github", diagnostic: "x" })).toBe("Review kept: the review remote is on neither GitHub nor Bitbucket");
		// Which host, and which sign-in, only Timber's words say (issue 727).
		const login = "No usable Bitbucket login. Run timber setup to save an Atlassian email and Bitbucket API token, or set BITBUCKET_EMAIL and BITBUCKET_API_TOKEN.";
		expect(describeReviewOutcome({ kind: "kept", reason: "sign-in-needed", diagnostic: login })).toBe(`Review kept: the review remote, or GitHub or Bitbucket, needs a sign-in. Timber says: ${login}`);
		expect(describeReviewOutcome({ kind: "kept", reason: "offline", diagnostic: "GitHub did not answer in time." })).toBe("Review kept: the review remote, or GitHub or Bitbucket, could not be reached. Timber says: GitHub did not answer in time.");
		const failed = "GitHub answered with an error.";
		expect(describeReviewOutcome({ kind: "kept", reason: "lookup-failed", diagnostic: failed })).toBe(`Review kept: the pull request could not be read. Timber says: ${failed}`);
		expect(describeReviewOutcome({ kind: "kept", reason: "lookup-failed", diagnostic: null })).toBe("Review kept: the pull request could not be read");
		expect(describeReviewOutcome({ kind: "failed", ref: "refs/timber/reviews/feat/x", diagnostic: null })).toBe("Couldn't delete the review: refs/timber/reviews/feat/x");
		expect(withReviewOutcome("Removed feat/x", { kind: "deleted" })).toBe("Removed feat/x. Review deleted for everyone");
		expect(withReviewOutcome("Removed feat/x", null)).toBe("Removed feat/x");
	});

	test("the toast after Done says what the done record says of the review", async () => {
		const TIMBER = "/work/timber";
		const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";
		const engine = createMockEngine(sampleRepositories);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await Bun.sleep(0);
		const toasts = () => store.getState().toasts.map(toast => toast.text);
		const remove = async (path: string, review: DoneOptions["review"]) => {
			const preview = await store.previewDone({ repository: TIMBER, path, options: { ...DEFAULT_DONE_OPTIONS, review } });
			if (preview.outcome !== "previewed") throw new Error(preview.failure.diagnostic);
			const worktree = store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.find(tree => tree.path === path)!;
			return store.removeWorktree({ repository: TIMBER, worktree, preview: preview.id, toast: `Removed ${path}` });
		};
		// The mock's pull request for this branch is open and the signed-in login's: Timber's own rule keeps it.
		await remove(FEATURE, "default");
		expect(toasts()).toContain(`Removed ${FEATURE}. Review kept: the pull request has not merged`);
		const spike = "/work/timber-worktrees/spike-new-idea";
		engine.refuseReviewDeletion("spike/new-idea", "declined by hook");
		const failed = await remove(spike, "delete");
		expect(failed).toMatchObject({ outcome: "failed", review: { kind: "failed", ref: "refs/timber/reviews/spike/new-idea" } });
		const status = store.getState().removals.find(removal => removal.worktree.path === spike)?.status;
		expect(status?.kind === "failed" && status.failure.diagnostic).toStartWith("Couldn't delete the review: refs/timber/reviews/spike/new-idea. ");
	});
});

describe("on Bitbucket, where Timber says who opened the pull request too (issue 944)", () => {
	const BILLING = sampleStatesRepository.path;
	const answer = sampleAnswer(sampleStatesRepository);
	const entryOf = (branch: string, state?: PullRequestState): Extract<PullRequestEntry, { outcome: "found" }> => {
		const entry = answer.ok ? answer.worktrees.find(candidate => candidate.branch === branch) : undefined;
		if (entry?.outcome !== "found") throw new Error(`no sample pull request for ${branch}`);
		return state === undefined ? entry : { ...entry, pullRequest: { ...entry.pullRequest, state } };
	};
	const startOf = (entry: PullRequestEntry, always: boolean) => {
		const preferences = defaultPreferences();
		const state = {
			pullRequests: { [BILLING]: answer.ok ? { ...answer, worktrees: [entry] } : answer } as Record<string, PullRequestList>,
			preferences: { ...preferences, reviewDelete: always ? withReviewDeleteChoice(preferences.reviewDelete, BILLING, "always") : preferences.reviewDelete },
		};
		return doneReviewStart(state, BILLING, entry.path);
	};
	const remoteOutcome = (entry: PullRequestEntry, options: DoneOptions) => doneReviewCleanup(entry.branch ?? "", options, entry).remote.outcome;

	test("the sample repository is on Bitbucket, with one pull request by the viewer, one by someone else, and one whose author is not known", () => {
		expect(answer.ok && answer.host).toBe("bitbucket");
		expect(entryOf("feat/invoices").pullRequest.viewerIsAuthor).toBe(true);
		expect(entryOf("fix/unreadable").pullRequest.viewerIsAuthor).toBe(false);
		expect(entryOf("release/2.4").pullRequest.viewerIsAuthor).toBeNull();
	});

	test("the viewer's merged pull request: the switch starts on at either setting, and Done deletes the review", () => {
		const entry = entryOf("feat/invoices", "merged");
		for (const always of [false, true]) {
			expect(doneReviewChoice(entry, always)).toEqual({ offered: true, merged: true, on: true });
			const { reviewSwitch, options } = startOf(entry, always);
			expect(reviewSwitch).toEqual({ on: true, merged: true });
			expect(describeDonePreview(entry.path, options)).toBe(`timber __ide-done preview -- ${entry.path}`);
			expect(remoteOutcome(entry, options)).toBe("deleted-merged-author");
		}
	});

	test("the viewer's pull request not merged: the switch starts off and keeps the review, and on at \"Always\", which deletes it", () => {
		const entry = entryOf("feat/invoices");
		expect(entry.pullRequest.state).toBe("draft");
		expect(doneReviewChoice(entry, false)).toEqual({ offered: true, merged: false, on: false });
		const whenMerged = startOf(entry, false);
		expect(whenMerged.reviewSwitch).toEqual({ on: false, merged: false });
		expect(describeDonePreview(entry.path, whenMerged.options)).toBe(`timber __ide-done preview --keep-review -- ${entry.path}`);
		expect(remoteOutcome(entry, whenMerged.options)).toBe("kept");
		expect(doneReviewChoice(entry, true)).toEqual({ offered: true, merged: false, on: true });
		const always = startOf(entry, true);
		expect(always.reviewSwitch).toEqual({ on: true, merged: false });
		expect(describeDonePreview(entry.path, always.options)).toBe(`timber __ide-done preview --delete-review -- ${entry.path}`);
		expect(remoteOutcome(entry, always.options)).toBe("deleted-requested");
	});

	test("someone else's pull request, or one whose author is not known, merged or not: no switch at either setting, and the review stays", () => {
		for (const branch of ["fix/unreadable", "release/2.4"]) {
			for (const state of [undefined, "merged"] as const) {
				const entry = entryOf(branch, state);
				for (const always of [false, true]) {
					expect(doneReviewChoice(entry, always)).toEqual({ offered: false });
					const { reviewSwitch, options } = startOf(entry, always);
					expect(reviewSwitch).toBeNull();
					expect(options).toEqual(DEFAULT_DONE_OPTIONS);
					expect(describeDonePreview(entry.path, options)).toBe(`timber __ide-done preview --keep-review -- ${entry.path}`);
					expect(remoteOutcome(entry, options)).toBe("kept");
				}
			}
		}
	});
});
