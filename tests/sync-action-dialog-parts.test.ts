import { describe, expect, test } from "bun:test";
import { describeSyncDialog, findListedWorktree, syncDialogOffersRebase, syncDialogSubmission, trackedUpstream } from "../src/mainview/components/sync-action-dialog-parts";
import type { Repository, SyncState, Worktree } from "../src/shared/model";
import type { SyncActionResult } from "../src/shared/sync-actions";

const target = { remote: "origin", upstreamRef: "refs/remotes/origin/feat/x" };
const tracking = (ahead: number, behind: number): SyncState => ({ kind: "tracking", upstream: "origin/feat/x", ahead, behind, ...target });

const behind: Worktree = {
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
	issue: null,
	sync: tracking(0, 3),
	baseCounts: null,
};
const repository = { path: "/work/app", worktrees: [behind], fallbackBase: null } as unknown as Repository;

const failure = { command: "git fetch origin", diagnostic: "fatal: could not read from remote", output: null };
const failed = (ran: boolean): SyncActionResult => ({ outcome: "failed", action: "pull", ran, fetchFailure: null, failure } as SyncActionResult);
const refused: SyncActionResult = { outcome: "refused", action: "pull", reason: "diverged", fetchFailure: null, failure };

describe("what a sync action's dialog shows", () => {
	test("for a listed worktree with an upstream, its title and commands, and it can be submitted", () => {
		const look = describeSyncDialog({ action: "pull", worktree: behind, path: behind.path, result: null, rebaseOffered: true });
		expect(look.title).toContain("feat/x");
		expect(look.commands?.command).toBe("git fetch origin");
		expect(look.target).not.toBeNull();
		expect(look.canSubmit).toBe(true);
		expect(look.note).toBeNull();
		expect(look.ran).toBe(false);
	});

	test("for a worktree that left the list, its path and nothing to run", () => {
		const look = describeSyncDialog({ action: "pull", worktree: null, path: behind.path, result: null, rebaseOffered: true });
		expect(look.title).toBe(`${behind.path} is no longer in the list`);
		expect(look.commands).toBeNull();
		expect(look.canSubmit).toBe(false);
	});

	test("for a worktree that lost its upstream, nothing to run", () => {
		const look = describeSyncDialog({ action: "pull", worktree: { ...behind, sync: { kind: "unpublished" } }, path: behind.path, result: null, rebaseOffered: true });
		expect(look.target).toBeNull();
		expect(look.commands).toBeNull();
		expect(look.canSubmit).toBe(false);
	});

	test("something ran unless the app refused before running anything, and a refusal has its note", () => {
		const of = (result: SyncActionResult) => describeSyncDialog({ action: "pull", worktree: behind, path: behind.path, result, rebaseOffered: true });
		expect(of(failed(true)).ran).toBe(true);
		expect(of(failed(false)).ran).toBe(false);
		expect(of(refused).ran).toBe(true);
		expect(of(refused).note).not.toBeNull();
	});
});

describe("the sync action dialog's state", () => {
	test("finds the worktree by repository and id, as the list has it now", () => {
		expect(findListedWorktree([repository], repository.path, behind.id)).toBe(behind);
		expect(findListedWorktree([repository], repository.path, "gone")).toBeNull();
		expect(findListedWorktree([repository], "/work/other", behind.id)).toBeNull();
	});

	test("names the upstream of a tracking worktree only", () => {
		expect(trackedUpstream(behind)).toBe("origin/feat/x");
		expect(trackedUpstream({ sync: { kind: "unpublished" } })).toBeNull();
		expect(trackedUpstream(null)).toBeNull();
		expect(trackedUpstream(undefined)).toBeNull();
	});

	test("offers Rebase unless a primary checkout pulls in its place", () => {
		expect(syncDialogOffersRebase(undefined, behind)).toBe(true);
		expect(syncDialogOffersRebase(repository, null)).toBe(true);
		expect(syncDialogOffersRebase(repository, behind)).toBe(true);
		const primary: Worktree = { ...behind, primary: true, base: { kind: "assigned", ref: target.upstreamRef } as Worktree["base"] };
		expect(syncDialogOffersRebase(repository, primary)).toBe(false);
	});

	test("shows a pull's failure from before the dialog opened until Pull is submitted again", () => {
		const idle = { running: false, failure: null };
		const ended = failed(true) as Exclude<SyncActionResult, { outcome: "done" }>;
		expect(syncDialogSubmission(ended, idle)).toEqual({ running: false, failure });
		expect(syncDialogSubmission(null, idle)).toBe(idle);
		const running = { running: true, failure: null };
		expect(syncDialogSubmission(ended, running)).toBe(running);
		const other = { running: false, failure: { ...failure, diagnostic: "another" } };
		expect(syncDialogSubmission(ended, other)).toBe(other);
	});
});
