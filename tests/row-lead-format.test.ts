import { describe, expect, test } from "bun:test";
import type { RowMarker } from "../src/mainview/format";
import { describeRowLead, markersBesideLead } from "../src/mainview/row-lead-format";
import type { Worktree } from "../src/shared/model";
import type { PullRequestEntry } from "../src/shared/pull-requests";

/** What leads a worktree row's second line (issue 477), without a window. */

const worktree: Worktree = {
	id: "/work/app/.git\0verified\0/work/app-worktrees/feat-x",
	path: "/work/app-worktrees/feat-x",
	canonicalPath: "/work/app-worktrees/feat-x",
	branch: "feat/x",
	head: "1234567890abcdef1234567890abcdef12345678",
	primary: false,
	detached: false,
	locked: false,
	prunable: false,
	pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] },
	base: null,
	issue: { kind: "linked", tracker: "linear", key: "API-17", url: "https://linear.app/example/issue/API-17/x" },
	sync: { kind: "tracking", upstream: "origin/feat/x", ahead: 0, behind: 0 },
	baseCounts: null,
};

const found: PullRequestEntry = {
	path: worktree.path,
	branch: "feat/x",
	outcome: "found",
	pullRequest: { number: 7, url: "https://bitbucket.org/example/app/pull-requests/7", title: "Make x", state: "merged", baseBranch: "main", checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] }, review: "none", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: null },
};

describe("describeRowLead", () => {
	test("a pull request leads, named on its host", () => {
		expect(describeRowLead(worktree, found, "bitbucket")).toEqual({ kind: "pull-request", text: "PR #7", url: "https://bitbucket.org/example/app/pull-requests/7", open: "Open pull request #7 on Bitbucket in the browser" });
		expect(describeRowLead(worktree, found)).toMatchObject({ open: "Open pull request #7 on GitHub in the browser" });
	});

	test("else the issue, by its tracker's key", () => {
		expect(describeRowLead(worktree, { path: worktree.path, branch: "feat/x", outcome: "none" })).toEqual({ kind: "issue", text: "Issue API-17", url: "https://linear.app/example/issue/API-17/x", open: "Open Linear issue API-17 in the browser" });
	});

	test("else the kind of checkout: no link, a Timber from before the field, an unusable link, or the primary checkout", () => {
		expect(describeRowLead({ ...worktree, issue: { kind: "none" } }, null)).toEqual({ kind: "plain", text: "Worktree" });
		expect(describeRowLead({ ...worktree, issue: null }, null)).toEqual({ kind: "plain", text: "Worktree" });
		expect(describeRowLead({ ...worktree, issue: { kind: "invalid", reason: "stale" } }, null)).toEqual({ kind: "plain", text: "Worktree" });
		expect(describeRowLead({ ...worktree, primary: true }, found)).toEqual({ kind: "plain", text: "Primary checkout" });
	});
});

describe("markersBesideLead", () => {
	const markers: RowMarker[] = [
		{ kind: "detached", place: "state", text: "detached", tooltip: "Detached." },
		{ kind: "pull-request", place: "pull-request", text: "#7 merged", tooltip: "Merged." },
		{ kind: "checks-passing", place: "pull-request", text: "checks pass", tooltip: "Pass." },
	];

	test("with the pull request leading, its marker keeps only the state word, or goes without one", () => {
		const lead = describeRowLead(worktree, found);
		expect(markersBesideLead(markers, lead, "merged").map(marker => marker.text)).toEqual(["detached", "merged", "checks pass"]);
		expect(markersBesideLead(markers, lead, "merged")[1]!.tooltip).toBe("Merged.");
		expect(markersBesideLead(markers, lead, null).map(marker => marker.text)).toEqual(["detached", "checks pass"]);
	});

	test("otherwise every marker stays as it is", () => {
		expect(markersBesideLead(markers, { kind: "plain", text: "Primary checkout" }, "merged")).toEqual(markers);
	});
});
