import { describe, expect, test } from "bun:test";
import type { CommitRef, CommitSummary } from "../src/shared/commit-history";
import type { FileDiff } from "../src/shared/file-changes";
import type { PullRequest, PullRequestList } from "../src/shared/pull-requests";
import { DEFAULT_TAGS, emptySidebarTags } from "../src/shared/worktree-tags";
import { sampleRepositories } from "../src/mainview/engine/mock";
import {
	type GraphContext, badgeText, commitBadges, commitDiffTabTitle, commitTooltip, describeBadge, describeCommitDiffNotice, describeCommitRow, listCountText,
	graphReadKey, laneColorValue, messageBody, refColorFor, shortAgo, shortAuthor, shortSync, upstreamOf,
} from "../src/mainview/commit-graph-format";

const repository = sampleRepositories[0]!;
const [main, feature, other] = repository.worktrees as [typeof repository.worktrees[0], typeof repository.worktrees[0], typeof repository.worktrees[0]];
const commit = (refs: CommitRef[], extra: Partial<CommitSummary> = {}): CommitSummary => ({ hash: "a".repeat(40), parents: ["b".repeat(40)], author: "Ada Lovelace", at: 0, subject: "Read the pages", refs, ...extra });
const pullRequest = { number: 42, title: "Look up issues", state: "open" } as PullRequest;
const pullRequests: PullRequestList = { ok: true, worktrees: [{ path: feature.path, branch: feature.branch, outcome: "found", pullRequest }] };
const context: GraphContext = { worktree: feature, worktrees: repository.worktrees, pullRequests, tags: DEFAULT_TAGS, sidebarTags: emptySidebarTags(), repository: repository.path };

describe("the graph's words and colors (issue 836)", () => {
	test("a row's badges: its branch, the branch's pull request, remote branches, tags, then the other worktrees on it", () => {
		const onIt = { ...other, head: "a".repeat(40) };
		const badges = commitBadges(commit([{ kind: "remote", name: "origin/x" }, { kind: "tag", name: "v1" }, { kind: "branch", name: feature.branch!, current: true }]), { ...context, worktrees: [main, feature, onIt] });
		expect(badges.map(badgeText)).toEqual([feature.branch!, "#42", "origin/x", "v1", onIt.branch!]);
		expect(badges.map(describeBadge)).toEqual([
			`branch ${feature.branch}, checked out here`,
			"pull request 42, open: Look up issues",
			"remote branch origin/x",
			"tag v1",
			`worktree ${onIt.branch} is here`,
		]);
		// The worktree badge is drawn in its tag's color.
		expect(badges[4]).toMatchObject({ kind: "worktree", color: expect.stringContaining("var(") });
		expect(badgeText({ kind: "head" })).toBe("HEAD");
	});

	test("a lane is the worktree's own from HEAD, another worktree's from its branch, incoming from the upstream ahead of HEAD, and plain at any other branch", () => {
		const color = refColorFor(context);
		const upstream = upstreamOf(feature)!;
		expect(color(commit([{ kind: "branch", name: feature.branch!, current: true }]), true)).toBe("head");
		expect(color(commit([{ kind: "head" }]), true)).toBe("head");
		expect(color(commit([{ kind: "branch", name: main.branch!, current: false }]), true)).toBe(`worktree:${main.id}`);
		expect(color(commit([{ kind: "remote", name: upstream }]), true)).toBe("incoming");
		// The upstream met on HEAD's own line is commits already pushed: the lane keeps its color.
		expect(color(commit([{ kind: "remote", name: upstream }]), false)).toBeNull();
		expect(color(commit([{ kind: "remote", name: "origin/main" }]), false)).toBe("other");
		expect(color(commit([{ kind: "tag", name: "v1" }]), false)).toBeNull();
		expect(laneColorValue("head", context)).toBe("var(--ahead)");
		expect(laneColorValue("incoming", context)).toBe("var(--behind)");
		expect(laneColorValue("other", context)).toBe("var(--text-3)");
		expect(laneColorValue(`worktree:${main.id}`, context)).toContain("var(");
		expect(laneColorValue("worktree:gone", context)).toBe("var(--text-3)");
	});

	test("a row says its time in a few letters, its author by first name, and all of it to a screen reader and in its tooltip", () => {
		const now = Date.UTC(2026, 11, 18, 12);
		expect([30_000, 12 * 60_000, 3 * 3_600_000, 2 * 86_400_000, 21 * 86_400_000, 90 * 86_400_000, 800 * 86_400_000].map(ago => shortAgo(now - ago, now))).toEqual(["now", "12m", "3h", "2d", "3w", "3mo", "2y"]);
		expect(shortAuthor("Ada Lovelace")).toBe("Ada");
		const merge = commit([{ kind: "tag", name: "v1" }], { at: now - 3_600_000, parents: ["b", "c"] });
		const badges = commitBadges(merge, context);
		expect(describeCommitRow(merge, badges, now)).toBe("Read the pages, Ada Lovelace, 1h ago, tag v1, merge");
		expect(describeCommitRow({ ...merge, at: now }, [], now)).toBe("Read the pages, Ada Lovelace, just now, merge");
		expect(commitTooltip(merge, badges).split("\n")).toEqual([expect.stringMatching(/^a{40} · Ada Lovelace · /), "Read the pages", "tag v1"]);
	});

	test("an opened commit's body is its message after the subject", () => {
		expect(messageBody("Subject\n\nThe body,\nin two lines.\n")).toBe("The body,\nin two lines.");
		expect(messageBody("Only a subject")).toBe("");
	});

	test("the first page is read again when a head, a branch, the choice, or the last fetch changes, and not otherwise", () => {
		const key = graphReadKey({ scope: "branch", ref: null }, repository.worktrees, 1);
		expect(graphReadKey({ scope: "branch", ref: null }, repository.worktrees.map(worktree => ({ ...worktree })), 1)).toBe(key);
		expect(graphReadKey({ scope: "all", ref: null }, repository.worktrees, 1)).not.toBe(key);
		expect(graphReadKey({ scope: "branch", ref: null }, repository.worktrees, 2)).not.toBe(key);
		expect(graphReadKey({ scope: "branch", ref: null }, [{ ...main, head: "f".repeat(40) }, ...repository.worktrees.slice(1)], 1)).not.toBe(key);
		// A push moves the upstream, not HEAD: the sync changes, and so does the key. So does Refresh.
		expect(graphReadKey({ scope: "branch", ref: null }, [main, { ...feature, sync: { kind: "tracking", upstream: upstreamOf(feature)!, ahead: 0, behind: 0 } }, ...repository.worktrees.slice(2)], 1)).not.toBe(key);
		expect(graphReadKey({ scope: "branch", ref: null }, repository.worktrees, 1, 1)).not.toBe(key);
	});

	test("the sections under the graph say a branch's sync and how many a list holds in short", () => {
		expect(shortSync(null)).toBe("");
		expect(shortSync({ kind: "unpublished" })).toBe("local");
		expect(shortSync({ kind: "gone", upstream: "origin/x" })).toBe("gone");
		expect(shortSync({ kind: "tracking", upstream: "origin/x", ahead: 2, behind: 1 })).toBe("↑2 ↓1");
		expect(shortSync({ kind: "tracking", upstream: "origin/x", ahead: 0, behind: 0 })).toBe("");
		expect([{ count: 0, more: false }, { count: 12, more: false }, { count: 500, more: true }].map(listCountText)).toEqual(["0", "12", "500+"]);
	});

	test("a commit's diff tab names its file and commit, and says why a file has no lines", () => {
		expect(commitDiffTabTitle({ file: { path: "b.ts", previousPath: "a.ts" }, commit: { hash: "abcdef1234", subject: "Rename" } })).toBe("a.ts → b.ts, in commit abcdef1 Rename");
		const text = (hunks: number): FileDiff => ({ kind: "text", sections: [{ header: [], hunks: Array.from({ length: hunks }, () => ({ header: "@@", lines: [], unchanged: null })) }] } as unknown as FileDiff);
		const commit = { file: { kind: "modified" as const }, commit: { hash: "abcdef1234", subject: "Rename" } };
		expect(describeCommitDiffNotice(text(1), commit)).toBeNull();
		expect(describeCommitDiffNotice(text(0), commit)?.title).toBe("No lines changed");
		expect(describeCommitDiffNotice({ kind: "binary" } as FileDiff, commit)?.title).toBe("Binary file");
		expect(describeCommitDiffNotice({ kind: "too-large", lines: 9000 } as FileDiff, commit)?.text).toContain("9000 lines, too many to show here. Read it in a terminal: git show.");
	});

	test("a stash's diff tab names the stash, and its notices give commands that show it", () => {
		const stash = { hash: "abcdef1234", subject: "try lanes", stash: true as const };
		const large = { kind: "too-large", lines: null } as FileDiff;
		const empty = { kind: "text", sections: [{ header: [], hunks: [] }] } as unknown as FileDiff;
		expect(commitDiffTabTitle({ file: { path: "a.ts", previousPath: null }, commit: stash })).toBe("a.ts, in stash try lanes");
		expect(describeCommitDiffNotice(large, { file: { kind: "modified" }, commit: stash })?.text).toEndWith("git stash show -p abcdef1.");
		expect(describeCommitDiffNotice(large, { file: { kind: "added", from: "1234567890" }, commit: stash })?.text).toEndWith("git show 1234567.");
		expect(describeCommitDiffNotice(empty, { file: { kind: "added", from: "1234567890" }, commit: stash })?.title).toBe("Empty file");
		expect(describeCommitDiffNotice(empty, { file: { kind: "modified" }, commit: stash })?.text).toContain("in this stash");
		expect(describeCommitDiffNotice({ kind: "unchanged" }, { file: { kind: "modified" }, commit: stash })?.title).toBe("Not in this stash");
	});
});
