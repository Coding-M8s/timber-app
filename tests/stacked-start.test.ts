import { describe, expect, test } from "bun:test";
import { baseName } from "../src/shared/base-name";
import { type StackFrom, type StartListing, type WorkerStack, heardIssue, heardPulls, judgeStart, mergeBaseFor, offeredStart, readStackFrom, readWorkerStack, savedOnBlocker, workerStack } from "../src/shared/stacked-start";
import type { SavedBase, Worktree } from "../src/shared/model";
import type { PullRequestEntry } from "../src/shared/pull-requests";
import { type StackCardFacts, CONFLICT_HINT, rebaseTarget, stackCard, stackDialog } from "../src/mainview/stacked-start-format";
import { publishedNow } from "../src/mainview/components/card-addons/StackedStart";
import { linked, listedIssue, pathOf } from "./support/dispatch-scene";

/** Starting a blocked issue from its blocker's branch (issue 1241): what is offered and kept, and what a card says. The runner's part is tests/dispatch-stacked.test.ts's. */

const URL_12 = "https://github.com/example/timber/issues/12";
const FROM: StackFrom = { key: "12", url: URL_12, branch: "GH-12", base: "origin/GH-12" };
const LOCAL: StackFrom = { ...FROM, base: "refs/heads/GH-12" };
const tracking = (branch: string) => ({ kind: "tracking" as const, upstream: `origin/${branch}`, ahead: 0, behind: 0, remote: "origin", upstreamRef: `refs/remotes/origin/${branch}` });
const assigned = (ref: string): SavedBase => ({ kind: "assigned", ref });
const pullLink = (branch: string, fromFork: boolean | null = false) => ({ number: 7, url: "https://github.com/example/timber/pull/7", branch, fromFork, draft: false });

const listing = (change: { worktrees?: Worktree[]; pulls?: ReturnType<typeof pullLink>[] | null; remotes?: string[]; truncated?: boolean; missing?: boolean } = {}): StartListing => ({
	issues: change.missing ? [] : [listedIssue("12", [], { pullRequests: change.pulls === undefined ? [] : change.pulls })],
	truncated: change.truncated ?? false,
	repository: { path: "/work/timber", worktrees: change.worktrees ?? [], remotes: change.remotes ?? ["origin"] },
});
const offered = (change: Parameters<typeof listing>[0] = {}) => offeredStart(listedIssue("51", ["12"]), listing(change));

describe("what a blocked issue can start from", () => {
	test("the branch of the blocker's worktree: on the remote when published, else here", () => {
		expect(offered({ worktrees: [{ ...linked("12"), sync: tracking("GH-12") }] })).toEqual(FROM);
		expect(offered({ worktrees: [linked("12")] })).toEqual(LOCAL);
		expect(offered({ worktrees: [{ ...linked("12"), sync: { kind: "gone", upstream: "origin/GH-12" } }] })).toEqual(LOCAL);
		// The remote's name for it, when it differs.
		expect(offered({ worktrees: [{ ...linked("12"), sync: tracking("feat/twelve") }] })).toEqual({ ...FROM, branch: "feat/twelve", base: "origin/feat/twelve" });
		// A branch that tracks what it was made from is not published under that name.
		expect(offered({ worktrees: [{ ...linked("12"), sync: tracking("main"), base: assigned("refs/remotes/origin/main") }] })).toEqual(LOCAL);
	});

	test("else its one open pull request from this repository, where there is one remote", () => {
		expect(offered({ pulls: [pullLink("GH-12")] })).toEqual(FROM);
		expect(offered({ pulls: [pullLink("GH-12", true)] })).toBeNull();
		expect(offered({ pulls: [pullLink("GH-12", null)] })).toBeNull();
		expect(offered({ pulls: [pullLink("a"), pullLink("b")] })).toBeNull();
		expect(offered({ pulls: [pullLink("GH-12")], remotes: ["origin", "upstream"] })).toBeNull();
		expect(offered({ pulls: [pullLink("-x")] })).toBeNull();
		expect(offered()).toBeNull();
	});

	test("nothing for an issue that is not blocked, or blocked by two", () => {
		const worktrees = [linked("12")];
		expect(offeredStart(listedIssue("51"), listing({ worktrees }))).toBeNull();
		expect(offeredStart(listedIssue("51", ["12", "13"]), listing({ worktrees }))).toBeNull();
	});

	test("the blocker is told by its address, in any case on GitHub, and another repository's issue of the same number is not it", () => {
		const elsewhere = { ...linked("12"), issue: { kind: "linked" as const, tracker: "github" as const, key: "12", url: "https://github.com/other/repo/issues/12" } };
		expect(offered({ worktrees: [elsewhere] })).toBeNull();
		const shouted = { ...linked("12"), issue: { kind: "linked" as const, tracker: "github" as const, key: "12", url: URL_12.replace("example/timber", "Example/Timber") } };
		expect(offered({ worktrees: [shouted] })).toEqual(LOCAL);
	});

	test("a start read back keeps only what can go into a command", () => {
		expect(readStackFrom({ ...FROM, extra: 1 })).toEqual(FROM);
		for (const bad of [{ branch: "-x", base: "origin/-x" }, { base: "origin/other" }, { base: "--upload-pack/GH-12" }, { url: "file:///x" }, { key: "" }]) {
			expect(readStackFrom({ ...FROM, ...bad })).toBeNull();
		}
		const stack: WorkerStack = { ...FROM, local: "twelve", onto: "refs/remotes/origin/main", state: "merged", into: "main", targeted: true, mergeBase: "GH-12" };
		expect(readWorkerStack(stack)).toEqual(stack);
		expect(readWorkerStack({ ...FROM, state: "odd", into: "-x" })).toEqual(FROM);
	});

	test("the worker keeps the blocker's local branch and saved base while its worktree is there", () => {
		const worktrees = [{ ...linked("12"), branch: "twelve", base: assigned("refs/remotes/origin/main") }];
		expect(workerStack(FROM, listing({ worktrees }).repository)).toEqual({ ...FROM, local: "twelve", onto: "refs/remotes/origin/main" });
		expect(workerStack(FROM, null)).toEqual(FROM);
	});
});

describe("whether a queued start still holds", () => {
	const blocked = listedIssue("51", ["12"]);

	test("gone with the block, unoffered once the open blocker has no such branch, else kept", () => {
		expect(judgeStart(FROM, listedIssue("51"), listing())).toBe("gone");
		expect(judgeStart(FROM, listedIssue("51", ["13"]), listing())).toBe("gone");
		expect(judgeStart(FROM, blocked, listing())).toBe("unoffered");
		expect(judgeStart(FROM, blocked, listing({ pulls: [pullLink("GH-12")] }))).toBe("keep");
		// Chosen before it was published: it may be by now.
		expect(judgeStart(LOCAL, blocked, listing({ worktrees: [{ ...linked("12"), sync: tracking("other") }] }))).toBe("keep");
	});

	test("kept when the answer does not say", () => {
		expect(judgeStart(FROM, listedIssue("51", [], { blocked: null }), listing())).toBe("keep");
		expect(judgeStart(FROM, listedIssue("51", [], { blockedBy: null, blocked: true }), listing())).toBe("keep");
		expect(judgeStart(FROM, blocked, null)).toBe("keep");
		expect(judgeStart(FROM, blocked, listing({ pulls: null }))).toBe("keep");
		expect(judgeStart(FROM, blocked, listing({ missing: true, truncated: true }))).toBe("keep");
		expect(judgeStart(FROM, blocked, listing({ missing: true }))).toBe("unoffered");
	});
});

const found = (path: string, branch: string, state: "open" | "merged" | "closed", baseBranch = "main"): PullRequestEntry =>
	({ path, branch, outcome: "found", pullRequest: { state, baseBranch } }) as unknown as PullRequestEntry;

describe("what is heard of the blocker since", () => {
	const own = pathOf("51");

	test("its pull request merged or closed, and opened again", () => {
		const merged = heardPulls(FROM, own, [found(pathOf("12"), "GH-12", "merged")]);
		expect(merged).toEqual({ ...FROM, state: "merged", into: "main" });
		// Merged stays merged.
		expect(heardPulls(merged, own, [found(pathOf("12"), "GH-12", "open")])).toEqual(merged);
		const closed = heardPulls(FROM, own, [found(pathOf("12"), "GH-12", "closed")]);
		expect(closed).toEqual({ ...FROM, state: "unmerged" });
		expect(heardPulls(closed, own, [found(pathOf("12"), "GH-12", "open")])).toEqual(FROM);
		// The issue said closed: an open pull request does not take that back, or each read would turn it over.
		expect(heardPulls({ ...FROM, state: "closed" }, own, [found(pathOf("12"), "GH-12", "open")]).state).toBe("closed");
		expect(heardPulls(FROM, own, [found(pathOf("13"), "GH-13", "merged")])).toEqual(FROM);
	});

	test("the worker's own pull request into the blocker's branch is remembered", () => {
		expect(heardPulls(FROM, own, [found(own, "GH-51", "open", "GH-12")])).toEqual({ ...FROM, targeted: true });
		expect(heardPulls(FROM, own, [found(own, "GH-51", "open", "main")])).toEqual(FROM);
	});

	test("its issue closed says only that, and is taken back once it is open", () => {
		expect(heardIssue(FROM, true)).toEqual({ ...FROM, state: "closed" });
		expect(heardIssue({ ...FROM, state: "closed" }, false)).toEqual(FROM);
		expect(heardIssue({ ...FROM, state: "merged" }, true).state).toBe("merged");
		expect(heardIssue({ ...FROM, state: "unmerged" }, false).state).toBe("unmerged");
	});

	test("gh's merge base follows the saved base", () => {
		expect(savedOnBlocker(assigned("refs/remotes/origin/GH-12"), FROM)).toBe(true);
		expect(savedOnBlocker(assigned("refs/heads/twelve"), { branch: "GH-12", local: "twelve" })).toBe(true);
		expect(savedOnBlocker(assigned("refs/remotes/origin/main"), FROM)).toBe(false);
		expect(mergeBaseFor(assigned("refs/remotes/origin/GH-12"), FROM)).toBe("GH-12");
		expect(mergeBaseFor(assigned("refs/remotes/origin/main"), FROM)).toBe("main");
		expect(mergeBaseFor({ kind: "commit", commit: "a".repeat(40) }, FROM)).toBeNull();
		expect(mergeBaseFor(null, FROM)).toBeUndefined();
		expect(mergeBaseFor({ kind: "unassigned" }, FROM)).toBeUndefined();
	});
});

describe("what the card says", () => {
	const facts = (change: Partial<StackCardFacts> = {}): StackCardFacts => ({
		issue: { tracker: "github", url: "https://github.com/example/timber/issues/51" }, stack: FROM,
		worktree: { base: assigned("refs/remotes/origin/GH-12"), baseCounts: { kind: "counted", ahead: 1, behind: 0 } },
		repository: { remotes: ["origin"], fallbackBase: null }, pull: null, published: "refs/remotes/origin/GH-12", ...change,
	});
	const said = (change: Partial<StackCardFacts> = {}) => stackCard(facts(change));
	const FIRST = "Started from GH-12 (#12).";

	test("the branch, and a rebase once it has new commits", () => {
		expect(said()).toEqual({ lines: [FIRST], action: null });
		expect(said({ worktree: { base: assigned("refs/remotes/origin/GH-12"), baseCounts: { kind: "counted", ahead: 1, behind: 2 } } })).toEqual({ lines: [FIRST, `GH-12 has new commits. Rebase onto it. ${CONFLICT_HINT}`], action: { kind: "rebase-worktree", label: "Rebase\u2026" } });
	});

	test("merged: a rebase onto where it went", () => {
		expect(said({ stack: { ...FROM, state: "merged", into: "main" } })).toEqual({
			lines: [FIRST, "#12 was merged.", `Rebase onto ${baseName("refs/remotes/origin/main", ["origin"])}. ${CONFLICT_HINT}`],
			action: { kind: "rebase-worktree", label: "Rebase\u2026", ref: "refs/remotes/origin/main" },
		});
	});

	test("where a rebase goes: the merged branch, else the fallback, else the blocker's saved base, else no button", () => {
		const target = (stack: WorkerStack, fallbackBase: string | null = null) => rebaseTarget({ stack, repository: { remotes: ["origin"], fallbackBase } });
		expect(target({ ...LOCAL, state: "merged", into: "dev" })).toBe("refs/remotes/origin/dev");
		expect(target({ ...FROM, state: "closed" }, "refs/remotes/origin/main")).toBe("refs/remotes/origin/main");
		expect(target({ ...FROM, state: "closed", onto: "refs/remotes/origin/trunk" })).toBe("refs/remotes/origin/trunk");
		expect(said({ stack: { ...FROM, state: "closed" } })).toEqual({ lines: [FIRST, "#12 was closed. Timber could not tell whether it was merged."], action: null });
	});

	test("its button opens Timber's Rebase or Set base dialog with the ref", () => {
		expect(stackDialog({ kind: "rebase-worktree", label: "", ref: "refs/remotes/origin/main" }, "/r", "w")).toEqual({ kind: "rebase-worktree", repository: "/r", worktree: "w", onto: "refs/remotes/origin/main" });
		expect(stackDialog({ kind: "rebase-worktree", label: "" }, "/r", "w")).toEqual({ kind: "rebase-worktree", repository: "/r", worktree: "w" });
		expect(stackDialog({ kind: "set-base", label: "", ref: "refs/remotes/origin/GH-12" }, "/r", "w")).toEqual({ kind: "set-base", repository: "/r", worktree: "w", base: "refs/remotes/origin/GH-12" });
	});

	test("the branch is published as its worktree tracks it, or else as its pull request names it", () => {
		const repository = (worktrees: Worktree[]) => ({ worktrees, remotes: ["origin"] });
		expect(publishedNow(LOCAL, pathOf("51"), repository([{ ...linked("12"), sync: tracking("feat/twelve") }]), [])).toBe("refs/remotes/origin/feat/twelve");
		expect(publishedNow(LOCAL, pathOf("51"), repository([linked("12")]), [found(pathOf("12"), "GH-12", "open")])).toBe("refs/remotes/origin/GH-12");
		expect(publishedNow(LOCAL, pathOf("51"), repository([linked("12")]), [])).toBeNull();
	});

	test("closed without merging says so and offers nothing", () => {
		expect(said({ stack: { ...FROM, state: "unmerged" } })).toEqual({ lines: [FIRST, "The pull request of #12 was closed without merging. Its changes are in this branch."], action: null });
	});

	test("a branch that cannot be found", () => {
		const card = said({ stack: { ...FROM, onto: "refs/remotes/origin/main" }, worktree: { base: assigned("refs/remotes/origin/GH-12"), baseCounts: { kind: "unreadable" } } });
		expect(card!.lines[1]).toBe("GH-12 cannot be found.");
		expect(card!.action).toMatchObject({ ref: "refs/remotes/origin/main" });
	});

	test("published since a local start: set it as the base", () => {
		const local = { stack: LOCAL, worktree: { base: assigned("refs/heads/GH-12"), baseCounts: null } };
		expect(said({ ...local, published: null })!.action).toBeNull();
		expect(said(local)!.action).toEqual({ kind: "set-base", label: "Set base\u2026", ref: "refs/remotes/origin/GH-12" });
	});

	test("a pull request into another branch shows the blocker's changes", () => {
		const pull = { state: "open" as const, baseBranch: "main" };
		expect(said({ pull })!.lines[1]).toBe("Its pull request merges into main, so it shows #12's changes too. Change its base to GH-12.");
		expect(said({ pull, stack: { ...FROM, targeted: true } })!.lines[1]).toBe("Its pull request now targets main. Until #12 is merged, it shows #12's changes too.");
		expect(said({ pull: { state: "open", baseBranch: "GH-12" } })!.lines).toEqual([FIRST]);
	});

	test("a pull request left on a merged blocker's branch stays said after the rebase, and then nothing does", () => {
		const moved = { base: assigned("refs/remotes/origin/main"), baseCounts: null };
		const stack: WorkerStack = { ...FROM, state: "merged", into: "main" };
		expect(said({ worktree: moved, stack, pull: { state: "open", baseBranch: "GH-12" } })).toEqual({ lines: [FIRST, "Its pull request still targets GH-12. Change its base to main, or merging it will not reach main."], action: null });
		expect(said({ worktree: moved, stack, pull: { state: "open", baseBranch: "main" } })).toBeNull();
		expect(said({ worktree: moved })).toBeNull();
	});
});
