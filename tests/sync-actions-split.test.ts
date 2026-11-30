import { describe, expect, test } from "bun:test";
import { noUpstreamMismatch, targetMismatch } from "../src/bun/sync-actions";
import type { SyncState, Worktree } from "../src/shared/model";

const listed = (sync: SyncState | null): Worktree & { branch: string } => ({
	id: "/w", path: "/w", canonicalPath: "/w", branch: "feature", head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync, baseCounts: null,
});

const tracking: SyncState = { kind: "tracking", upstream: "origin/feature", ahead: 0, behind: 0, remote: "origin", upstreamRef: "refs/remotes/origin/feature" };

describe("whether the branch still matches the shown target", () => {
	test("a branch with no upstream needs commits no remote has", () => {
		expect(noUpstreamMismatch(listed({ kind: "unpublished", unpushed: 2 }))).toBeNull();
		expect(noUpstreamMismatch(listed({ kind: "unpublished" }))).toBe("Git could not count the commits of feature that no remote has.");
		expect(noUpstreamMismatch(listed({ kind: "unpublished", unpushed: 0 }))).toBe("The branch feature has no commits that a remote does not have.");
		expect(noUpstreamMismatch(listed(null))).toBe("Git could not say how the branch feature stands against a remote now.");
	});

	test("a branch that gained an upstream since is not pushed there", () => {
		expect(noUpstreamMismatch(listed(tracking))).toBe("The branch feature now has the upstream refs/remotes/origin/feature, and had none when the command was shown. Look at the command again.");
		expect(noUpstreamMismatch(listed({ kind: "gone", upstream: "origin/feature" }))).toBe("The branch feature now has the upstream origin/feature, and had none when the command was shown. Look at the command again.");
	});

	test("a no-upstream target goes to the no-upstream check", () => {
		expect(targetMismatch(listed({ kind: "unpublished", unpushed: 1 }), { kind: "no-upstream" })).toBeNull();
		expect(targetMismatch(listed(null), { kind: "no-upstream" })).toBe(noUpstreamMismatch(listed(null)));
	});

	test("an upstream target must be the upstream the branch has now", () => {
		expect(targetMismatch(listed(tracking), { remote: "origin", upstreamRef: "refs/remotes/origin/feature" })).toBeNull();
		expect(targetMismatch(listed({ kind: "unpublished", unpushed: 1 }), { remote: "origin", upstreamRef: "refs/remotes/origin/feature" })).toBe("The branch feature has no upstream on a remote.");
		expect(targetMismatch(listed(tracking), { remote: "origin", upstreamRef: "refs/remotes/origin/other" })).toBe("The upstream of feature is now refs/remotes/origin/feature, not the refs/remotes/origin/other that was shown. Look at the commands again.");
	});
});
