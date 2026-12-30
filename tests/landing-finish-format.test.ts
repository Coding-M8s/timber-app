import { describe, expect, test } from "bun:test";
import { FINISH_MERGED_LINE, describeClosed, describeFinishEffect, describeFinishSubmit, describeFinishTitle, describeMerged, describeNotClosed, finishCommands, finishLossOf, finishOrder, finishRows, landingMerged } from "../src/mainview/landing-finish";
import type { CleanUpRow, CleanUpSessionState } from "../src/mainview/store/clean-up-session";
import type { Landing } from "../src/shared/landing";
import { type FinishBranch, FINISH_LEFT, landedCloseCommand } from "../src/shared/landing-finish";
import type { Worktree } from "../src/shared/model";
import type { PullRequestList } from "../src/shared/pull-requests";
import { type DonePreview, describeDoneApply } from "../src/shared/timber-done";
import { barePullRequest } from "./support/pull-request";

/* The rules and words of Finish merged branches (issue 1552). */

const PULL = { number: 7, url: "https://github.com/example/app/pull/7" };
const LANDING = { phase: "opened", pullRequest: PULL, worktree: "/w/landing" } as Landing;
const listed = (number: number, state: "open" | "merged", path = "/w/landing"): PullRequestList =>
	({ ok: true, worktrees: [{ path, branch: "landing/1", outcome: "found", pullRequest: barePullRequest(number, state) }] });

const branch = (name: string, change: Partial<FinishBranch> = {}): FinishBranch =>
	({ branch: name, kind: "landed", head: "aaa", worktree: `/w/${name}`, pullRequest: null, note: null, left: null, ...change });

const worktreeAt = (path: string) => ({ path }) as Worktree;
const ready = (path: string) => ({ kind: "ready", worktree: worktreeAt(path), review: "keep" }) as CleanUpRow;
const session = (...rows: CleanUpRow[]): CleanUpSessionState => ({ rows, unticked: new Set(), deletesReviews: null });

describe("when finishing is offered", () => {
	test("only once the list says the landing's own pull request, by number, is merged", () => {
		expect(landingMerged(LANDING, listed(7, "merged"))).toBe(true);
		expect(landingMerged(LANDING, listed(7, "open"))).toBe(false);
		expect(landingMerged(LANDING, listed(8, "merged"))).toBe(false);
		expect(landingMerged(LANDING, listed(7, "merged", "/w/other"))).toBe(false);
		expect(landingMerged({ ...LANDING, worktree: null }, listed(7, "merged"))).toBe(false);
		expect(landingMerged({ ...LANDING, phase: "ready" }, listed(7, "merged"))).toBe(false);
		expect(landingMerged(LANDING, undefined)).toBe(false);
		expect(landingMerged(LANDING, { ok: false, message: "offline" })).toBe(false);
		expect(landingMerged(null, listed(7, "merged"))).toBe(false);
	});
});

describe("what holds a landed worktree back", () => {
	const preview = (head: string, modified: string[] = [], untracked: string[] = [], known = true) =>
		({ worktree: { head, changes: known ? { kind: "known", modified, untracked } : { kind: "unknown", reason: "no" } } }) as unknown as DonePreview;
	const lossOf = finishLossOf(new Map([["/w/a", "aaa"]]));

	test("another head, changed files, or files that cannot be read, each always skipped", () => {
		expect(lossOf(preview("bbb"), { path: "/w/a" })).toEqual({ kind: "unknown", reason: FINISH_LEFT.moved });
		expect(lossOf(preview("aaa", ["x"]), { path: "/w/a" })).toEqual({ kind: "unknown", reason: FINISH_LEFT.uncommitted });
		expect(lossOf(preview("aaa", [], ["y"]), { path: "/w/a" })).toEqual({ kind: "unknown", reason: FINISH_LEFT.uncommitted });
		expect(lossOf(preview("aaa", [], [], false), { path: "/w/a" })?.kind).toBe("unknown");
	});

	test("a clean worktree at its head is no loss, though its branch was never published", () => {
		expect(lossOf(preview("aaa"), { path: "/w/a" })).toBeNull();
	});
});

describe("the dialog's rows", () => {
	const pull = { number: 12, url: "u" };
	const branches = [
		branch("own", { kind: "landing" }),
		branch("a", { pullRequest: pull }),
		branch("b", { worktree: null, pullRequest: { number: 13, url: "u" } }),
		branch("c", { kind: "set-aside", left: "Set aside.", pullRequest: { number: 14, url: "u" } }),
	];

	test("the landing's own branch comes last", () => {
		expect(finishOrder(branches).map(one => one.branch)).toEqual(["a", "b", "c", "own"]);
	});

	test("before the previews, worktree branches load and a branch with only a pull request is ready", () => {
		expect(finishRows(branches, null, new Set()).map(row => [row.branch, row.state, row.ticked])).toEqual([["a", "loading", true], ["b", "ready", true], ["c", "left", false], ["own", "loading", true]]);
	});

	test("a row follows its preview, and a skipped one keeps its pull request open", () => {
		const skipped = { kind: "skipped", worktree: worktreeAt("/w/a"), review: "keep", reason: "Timber gave no preview.", failure: { command: null, diagnostic: "locked", output: null } } as CleanUpRow;
		const rows = finishRows(branches, session(skipped), new Set(["b"]));
		expect(rows.map(row => [row.branch, row.state, row.ticked, row.removes, row.closes?.number ?? null])).toEqual([
			["a", "left", false, false, null], ["b", "ready", false, false, 13], ["c", "left", false, false, null], ["own", "left", false, false, null],
		]);
		expect(rows[0]!.reason).toBe("Timber gave no preview. Timber says: locked");
		expect(rows[2]!.reason).toBe("Set aside.");
		expect(rows[3]!.reason).toBe("It is no longer in the list.");
	});

	test("the commands are every close, then every removal, of the ticked ready rows", () => {
		const rows = finishRows(branches, session(ready("/w/a"), ready("/w/own")), new Set());
		expect(finishCommands(rows, PULL).split("\n")).toEqual([landedCloseCommand(12, PULL), landedCloseCommand(13, PULL), describeDoneApply("/w/a"), describeDoneApply("/w/own")]);
		expect(finishCommands(finishRows(branches, session(ready("/w/a")), new Set(["a", "b"])), PULL)).toBe("No branch is ticked, so Finish runs nothing.");
		expect(finishCommands(finishRows([branches[3]!], null, new Set()), PULL)).toBe("Nothing is ready, so Finish runs nothing.");
	});

	test("the words", () => {
		expect(describeMerged(7)).toBe("Pull request #7 is merged");
		expect(describeFinishTitle("app")).toBe("Finish the merged branches of app");
		expect([describeFinishSubmit(0), describeFinishSubmit(1), describeFinishSubmit(3)]).toEqual(["Finish", "Finish 1 branch", "Finish 3 branches"]);
		expect(describeFinishEffect({ removes: true, closes: pull }, PULL)).toBe("Removes its worktree with Timber's Done. Closes its pull request #12 with a comment that links #7.");
		expect([describeClosed(1), describeClosed(2)]).toEqual(["Closed 1 pull request.", "Closed 2 pull requests."]);
		expect(describeNotClosed(12, "feat/x", "No access.", true)).toBe("#12 of feat/x was not closed: No access. Its worktree was left.");
		expect(describeNotClosed(12, "feat/x", "No access", false)).toBe("#12 of feat/x was not closed: No access.");
		expect(FINISH_MERGED_LINE).toContain("closes their own pull requests");
	});
});
