import { describe, expect, test } from "bun:test";
import { changeMarkers, removalMarkers, worktreeStateMarkers } from "../src/mainview/format";
import type { Worktree } from "../src/shared/model";

const base: Worktree = {
	id: "/work/app/.git\0verified\0/work/app",
	path: "/work/app",
	canonicalPath: "/work/app",
	branch: "main",
	head: "1234567890abcdef1234567890abcdef12345678",
	primary: true,
	detached: false,
	locked: false,
	prunable: false,
	pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] },
	base: null,
	issue: null,
	sync: { kind: "unpublished" },
	baseCounts: null,
};

const kinds = (markers: readonly { kind: string }[]) => markers.map(marker => marker.kind);

describe("removalMarkers", () => {
	test("says where a removal stands, and nothing without one", () => {
		expect(kinds(removalMarkers(null))).toEqual([]);
		expect(kinds(removalMarkers({ kind: "running" }))).toEqual(["removing"]);
		expect(kinds(removalMarkers({ kind: "waiting" }))).toEqual(["removal-waiting"]);
		expect(kinds(removalMarkers({ kind: "failed", failure: { kind: "other", message: "no" } as never, gone: false }))).toEqual(["removal-failed"]);
	});

	test("puts every marker among the state markers", () => {
		expect(removalMarkers({ kind: "running" })[0]!.place).toBe("state");
	});
});

describe("worktreeStateMarkers", () => {
	test("a clean worktree on a branch has none", () => {
		expect(worktreeStateMarkers(base)).toEqual([]);
	});

	test("a detached HEAD names its commit, or only says so without one", () => {
		expect(worktreeStateMarkers({ ...base, branch: null })[0]!.tooltip).toBe("No branch is checked out here. The folder is at commit 1234567.");
		expect(worktreeStateMarkers({ ...base, branch: null, head: "" })[0]!.tooltip).toBe("No branch is checked out here.");
	});

	test("a missing folder says so, and that its status is unknown when it is", () => {
		const unknown = { kind: "unknown" as const, reason: "gone" };
		expect(worktreeStateMarkers({ ...base, pathExists: false })[0]!.tooltip).toBe("The folder is missing: /work/app.");
		expect(worktreeStateMarkers({ ...base, pathExists: false, changes: unknown })[0]!.tooltip).toBe("The folder is missing: /work/app. Its status is unknown.");
		expect(kinds(worktreeStateMarkers({ ...base, changes: unknown }))).toEqual(["status-unknown"]);
	});

	test("a lock is marked, and a stale record only while the folder is there", () => {
		expect(kinds(worktreeStateMarkers({ ...base, locked: true }))).toEqual(["locked"]);
		expect(kinds(worktreeStateMarkers({ ...base, prunable: true }))).toEqual(["prunable"]);
		expect(kinds(worktreeStateMarkers({ ...base, prunable: true, pathExists: false }))).toEqual(["folder-missing"]);
	});

	test("an unusable base is marked unless it is stale only because the status could not be read", () => {
		const stale = { kind: "invalid", reason: "stale" } as Worktree["base"];
		expect(kinds(worktreeStateMarkers({ ...base, base: stale }))).toEqual(["base-unknown"]);
		expect(kinds(worktreeStateMarkers({ ...base, base: stale, changes: { kind: "unknown", reason: "no" } }))).toEqual(["status-unknown"]);
	});
});

describe("changeMarkers", () => {
	test("counts modified and untracked files, and nothing when the status is unknown", () => {
		expect(changeMarkers({ kind: "unknown", reason: "no" })).toEqual([]);
		expect(changeMarkers({ kind: "known", modified: [], untracked: [] })).toEqual([]);
		expect(changeMarkers({ kind: "known", modified: ["a", "b"] as never, untracked: ["c"] as never }).map(marker => marker.text)).toEqual(["2M", "1U"]);
		expect(kinds(changeMarkers({ kind: "known", modified: [], untracked: ["c"] as never }))).toEqual(["untracked"]);
	});
});
