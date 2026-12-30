// What finishing a landing does with a branch whose own pull request the app cannot close (issue 1552). Pure.
import { describe, expect, test } from "bun:test";
import type { Landing } from "../src/shared/landing";
import { FINISH_NOT_GITHUB, FINISH_UNREAD, type FinishFacts, finishBranches, landedCloseCommand } from "../src/shared/landing-finish";
import type { PullRequest, PullRequestEntry, PullRequestList } from "../src/shared/pull-requests";

const HEAD = "a".repeat(40);
const landing = {
	branch: "landing/1", worktree: "/w/landing", commit: "b".repeat(40), setAside: [],
	landed: [{ branch: "feat/x", commit: "c".repeat(40), merged: [] }],
} as unknown as Landing;
const facts: FinishFacts = { taken: () => HEAD, worktreeOf: branch => `/w/${branch}`, trouble: () => null, sameHead: (_branch, taken, head) => taken.startsWith(head) };
const open = { number: 12, url: "https://example.invalid/pull/12", state: "open" } as PullRequest;
const landed = (list: PullRequestList) => finishBranches(landing, list, facts)[0]!;
const listOf = (entry: PullRequestEntry, host?: "github" | "bitbucket"): PullRequestList => ({ ok: true, ...(host && { host }), worktrees: [entry] });

describe("a landed branch's own pull request", () => {
	test("is closed when it is open on GitHub", () => {
		expect(landed(listOf({ path: "/w/feat/x", branch: "feat/x", outcome: "found", pullRequest: open }, "github")))
			.toMatchObject({ pullRequest: { number: 12, url: open.url }, note: null, left: null });
	});

	test("stays open on another host, and the row says so", () => {
		expect(landed(listOf({ path: "/w/feat/x", branch: "feat/x", outcome: "found", pullRequest: open }, "bitbucket")))
			.toMatchObject({ pullRequest: null, note: FINISH_NOT_GITHUB, left: null });
	});

	test("is not closed when the host did not answer for it, and the row says so", () => {
		expect(landed(listOf({ path: "/w/feat/x", branch: "feat/x", outcome: "failed", reason: "offline", diagnostic: "No network." })))
			.toMatchObject({ pullRequest: null, note: FINISH_UNREAD, left: null });
	});

	test("is not closed when it is for another branch than the worktree has", () => {
		expect(landed(listOf({ path: "/w/feat/x", branch: "feat/y", outcome: "found", pullRequest: open }))).toMatchObject({ pullRequest: null, note: null });
	});

	test("the command quotes the comment and nothing else", () => {
		expect(landedCloseCommand(12, { number: 7, url: "https://example.invalid/pull/7" }))
			.toBe("gh pr close 12 --comment 'Merged with other finished branches in #7 (https://example.invalid/pull/7), which is merged.'");
	});
});
