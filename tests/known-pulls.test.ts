import { describe, expect, test } from "bun:test";
import { createKnownPulls } from "../src/shared/known-pulls";
import type { PullRequest, PullRequestEntry, PullRequestList } from "../src/shared/pull-requests";

/* The last known pull requests (issue 1398, ../src/shared/known-pulls.ts): read order and failed lookups, tested here only. */

const REPOSITORY = "/work/timber";
const WORKTREE = "/w/GH-12";
const pull = (number: number) => ({ number }) as PullRequest;

const found = (number: number, path = WORKTREE): PullRequestEntry => ({ path, branch: "GH-12", outcome: "found", pullRequest: pull(number) });
const none: PullRequestEntry = { path: WORKTREE, branch: "GH-12", outcome: "none" };
const failed = (reason: "offline" | "not-github" = "offline"): PullRequestEntry => ({ path: WORKTREE, branch: "GH-12", outcome: "failed", reason, diagnostic: reason });
const list = (...worktrees: PullRequestEntry[]): PullRequestList => ({ ok: true, worktrees });

describe("what is known of a worktree's pull request", () => {
	test("is found, none, or not known", () => {
		const pulls = createKnownPulls();
		expect([pulls.of(REPOSITORY, WORKTREE), pulls.readAt(REPOSITORY), pulls.found(REPOSITORY)]).toEqual([{ pull: undefined, failed: null }, undefined, []]);
		pulls.take(REPOSITORY, list(found(7)), 1);
		expect([pulls.of(REPOSITORY, WORKTREE), pulls.readAt(REPOSITORY), pulls.found(REPOSITORY)]).toEqual([{ pull: pull(7), failed: null }, 1, [[WORKTREE, pull(7)]]]);
		pulls.take(REPOSITORY, list(none), 2);
		expect([pulls.of(REPOSITORY, WORKTREE), pulls.found(REPOSITORY)]).toEqual([{ pull: null, failed: null }, []]);
		// One the read does not list is not known.
		pulls.take(REPOSITORY, list(), 3);
		expect(pulls.of(REPOSITORY, WORKTREE).pull).toBeUndefined();
	});

	test("an older read that answers late never replaces a newer one", () => {
		const pulls = createKnownPulls();
		expect(pulls.take(REPOSITORY, list(found(7)), 5)).toBe(true);
		expect(pulls.take(REPOSITORY, list(none), 4)).toBe(false);
		expect([pulls.of(REPOSITORY, WORKTREE).pull, pulls.readAt(REPOSITORY)]).toEqual([pull(7), 5]);
		// One begun at the same moment is as new.
		expect(pulls.take(REPOSITORY, list(none), 5)).toBe(true);
	});

	test("a read that failed as a whole changes nothing", () => {
		const pulls = createKnownPulls();
		pulls.take(REPOSITORY, list(found(7)), 1);
		expect(pulls.take(REPOSITORY, { ok: false, message: "No answer." }, 2)).toBe(false);
		expect([pulls.of(REPOSITORY, WORKTREE).pull, pulls.readAt(REPOSITORY)]).toEqual([pull(7), 1]);
	});

	test.each(["offline", "not-github"] as const)("a lookup that failed (%s) keeps what was known before, and says why", reason => {
		const pulls = createKnownPulls();
		pulls.take(REPOSITORY, list(failed(reason)), 1);
		expect(pulls.of(REPOSITORY, WORKTREE)).toEqual({ pull: undefined, failed: reason });
		pulls.take(REPOSITORY, list(found(7)), 2);
		pulls.take(REPOSITORY, list(failed(reason)), 3);
		pulls.take(REPOSITORY, list(failed(reason)), 4);
		expect([pulls.of(REPOSITORY, WORKTREE), pulls.found(REPOSITORY)]).toEqual([{ pull: pull(7), failed: reason }, [[WORKTREE, pull(7)]]]);
		pulls.take(REPOSITORY, list(none), 5);
		pulls.take(REPOSITORY, list(failed(reason)), 6);
		expect(pulls.of(REPOSITORY, WORKTREE).pull).toBeNull();
	});

	test("a worktree made again at a path is not known", () => {
		const pulls = createKnownPulls();
		pulls.take(REPOSITORY, list(found(7), found(8, "/w/GH-13")), 1);
		pulls.drop(REPOSITORY, WORKTREE);
		expect(pulls.found(REPOSITORY)).toEqual([["/w/GH-13", pull(8)]]);
	});

	test("a removed repository is forgotten, also by a read begun before it was removed", () => {
		const pulls = createKnownPulls();
		pulls.take(REPOSITORY, list(found(7)), 1);
		pulls.take("/work/other", list(found(9)), 1);
		pulls.forget(REPOSITORY, 3);
		expect([pulls.of(REPOSITORY, WORKTREE).pull, pulls.readAt(REPOSITORY)]).toEqual([undefined, undefined]);
		expect(pulls.take(REPOSITORY, list(found(7)), 2)).toBe(false);
		expect(pulls.readAt(REPOSITORY)).toBeUndefined();
		expect(pulls.of("/work/other", WORKTREE).pull).toEqual(pull(9));
		// Added again, it is read as any other.
		expect(pulls.take(REPOSITORY, list(found(7)), 4)).toBe(true);
	});
});
