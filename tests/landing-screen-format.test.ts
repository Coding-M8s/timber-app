import { describe, expect, test } from "bun:test";
import { describePickSummary, pickChoices, tickedBranches } from "../src/mainview/landing-format";
import { RUN_LEGEND, type BranchState, approvalCard, branchStates, describeEnded, describeHeading, describeSquare, describeSummary, endedStates, legendOf, legendWords, phaseMarks, planSquares, pullCard, stepCards } from "../src/mainview/landing-states";
import type { Landing, LandedBranch } from "../src/shared/landing";
import type { Repository, Worktree } from "../src/shared/model";
import type { PullRequest, PullRequestList } from "../src/shared/pull-requests";
import type { TerminalSession } from "../src/shared/terminal";

/** The reading of worktrees and of a `Landing` into the Landing screen's rows, squares and words (issue 1538). */

const worktree = (branch: string, fields: Partial<Worktree> = {}): Worktree => ({
	id: `id:${branch}`, path: `/w/${branch}`, canonicalPath: `/w/${branch}`, branch, head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null, ...fields,
});
const pull = (fields: Partial<PullRequest> = {}): PullRequest => ({
	number: 7, url: "https://example.test/7", title: "A title", state: "open", baseBranch: "main",
	checks: { summary: "passing", passing: 1, failing: 0, pending: 0, runs: [] }, review: "approved", reviewers: [], reviewersComplete: true, description: "", viewerIsAuthor: true, ...fields,
});

function picking(worktrees: Worktree[], pulls: Record<string, PullRequest> = {}, working: string[] = []) {
	const repository = { path: "/w", name: "w", worktrees: [worktree("main", { primary: true }), ...worktrees], fallbackBase: "refs/remotes/origin/trunk" } as unknown as Repository;
	const pullRequests: PullRequestList = { ok: true, host: "github", worktrees: Object.entries(pulls).map(([branch, pullRequest]) => ({ path: `/w/${branch}`, branch, outcome: "found" as const, pullRequest })) };
	const agent = { kind: "agent", state: { kind: "running" }, status: { state: "working" }, children: [] } as unknown as TerminalSession;
	return pickChoices(repository, { pullRequests, sessionsOf: candidate => working.includes(candidate.branch ?? "") ? [agent] : [] });
}

describe("what can be picked", () => {
	test("main, the primary checkout and a landing branch are not listed", () => {
		const choices = picking([worktree("trunk"), worktree("landing/2026-01-01"), worktree("feat/a")]);
		expect(choices.finished.map(row => row.branch)).toEqual(["feat/a"]);
		expect(choices.cannot).toEqual([]);
	});

	test("ticked at first: an open pull request that is ready, and no other", () => {
		const choices = picking(["ready", "no-checks", "draft", "failing", "pending", "changes", "none"].map(name => worktree(name)), {
			ready: pull(), "no-checks": pull({ checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] }, review: "none" }),
			draft: pull({ state: "draft" }), failing: pull({ checks: { summary: "failing", passing: 0, failing: 1, pending: 0, runs: [] } }),
			pending: pull({ checks: { summary: "pending", passing: 0, failing: 0, pending: 1, runs: [] } }), changes: pull({ review: "changes-requested" }),
		});
		expect(tickedBranches(choices.finished, {})).toEqual(["ready", "no-checks"]);
		expect(tickedBranches(choices.finished, { ready: false, none: true })).toEqual(["no-checks", "none"]);
		expect(choices.finished[0]).toMatchObject({ title: "A title", words: "#7 \u00b7 checks pass \u00b7 approved" });
		expect(choices.finished.at(-1)).toMatchObject({ title: "", words: "" });
	});

	test("each worktree that cannot land says why", () => {
		const choices = picking([
			worktree("dirty", { changes: { kind: "known", modified: ["a"], untracked: [] } }),
			worktree("rebasing", { conflicts: { files: 1, operation: "rebase" } }),
			worktree("loose", { branch: null, detached: true }),
			worktree("merged"), worktree("closed"), worktree("busy"),
		], { merged: pull({ state: "merged" }), closed: pull({ state: "closed" }) }, ["busy"]);
		expect(choices.finished).toEqual([]);
		expect(choices.cannot.map(row => row.reason)).toEqual([
			"It has uncommitted changes", "A rebase is in progress in it", "Its HEAD is detached",
			"Its pull request is merged already", "Its pull request is closed", "An agent is still working in it",
		]);
		expect(describePickSummary(0, choices)).toBe("0 of 6 picked, 6 cannot land");
	});
});

const landed = (branch: string, merged = false): LandedBranch => ({
	branch, commit: `${branch}0123456789`,
	merged: merged ? [{ path: "a.ts", rules: ["Kept both."], objects: { base: null, ours: null, theirs: null, result: null } }] : [],
});
const landing = (fields: Partial<Landing> = {}): Landing => ({
	id: "l", repository: "/w", branch: "landing/x", worktree: "/w/landing", main: { ref: "refs/remotes/origin/main", commit: "abc" }, check: "bun test",
	phase: "combining", message: "Combining the branches", order: ["a", "b", "c"], now: null, landed: [], setAside: [], commit: null, output: null, pullRequest: null, steps: [], ...fields,
});
const kinds = (states: BranchState[]) => states.map(state => `${state.branch}:${state.kind}`);
const reached = (of: Landing) => phaseMarks(of).filter(mark => mark.glyph === "done").map(mark => mark.phase);

describe("the branches of a landing", () => {
	test("planning shows what was picked, all waiting", () => {
		const planning = landing({ phase: "planning", order: [], worktree: null });
		expect(kinds(branchStates(planning, { picked: ["b", "a"] }))).toEqual(["b:waiting", "a:waiting"]);
		expect(describeHeading(planning)).toBe("Picked");
		expect(reached(planning)).toEqual([]);
	});

	test("combining, with a conflict merged and a branch set aside", () => {
		const now = landing({ now: { kind: "combining", branch: "c" }, landed: [landed("a", true)], setAside: [{ branch: "b", reason: { kind: "breaks-alone" } }, { branch: "z", reason: { kind: "nothing-to-land" } }] });
		const states = branchStates(now);
		expect(kinds(states)).toEqual(["a:landed", "b:aside", "c:combining", "z:aside"]);
		expect(states.map(state => state.number)).toEqual([1, 2, 3, null]);
		expect(states[0]).toMatchObject({ ring: "solved", note: "Conflict in a.ts merged by structure. Kept both." });
		expect(describeSquare(states[0]!)).toBe("1. a: Landed, conflict merged. Conflict in a.ts merged by structure. Kept both.");
		expect(states[1]!.note).toBe("The check fails with this branch alone on main");
	});

	test("the search: tested together, left out, and main alone", () => {
		const base = landing({ phase: "searching", landed: [landed("a"), landed("b"), landed("c")], output: "1 failed" });
		const some = landing({ ...base, now: { kind: "testing", branches: ["a"], passed: null } });
		expect(kinds(branchStates(some))).toEqual(["a:testing", "b:left", "c:left"]);
		expect(describeHeading(some)).toBe("Testing 1 of 3 together");
		const failed = landing({ ...base, now: { kind: "testing", branches: ["a", "b"], passed: false } });
		expect(kinds(branchStates(failed))).toEqual(["a:fails", "b:fails", "c:left"]);
		expect(describeHeading(failed)).toBe("Tested 2 of 3 together: the check fails");
		const alone = landing({ ...base, now: { kind: "testing", branches: [], passed: true } });
		expect(kinds(branchStates(alone))).toEqual(["a:left", "b:left", "c:left"]);
		expect(describeHeading(alone)).toBe("Tested main alone: the check passes");
	});

	test("a finished or stopped landing does not say what a check looks at", () => {
		for (const phase of ["ready", "stopped", "failed"] as const) {
			const now = landing({ phase, landed: [landed("a")], now: { kind: "testing", branches: ["a"], passed: true } });
			expect(kinds(branchStates(now))).toEqual(["a:landed", "b:waiting", "c:waiting"]);
		}
	});
});

describe("the phases line", () => {
	const ready = landing({ phase: "ready", landed: [landed("a")], commit: "f00" });

	test("a search that never ran has no check mark", () => {
		expect(reached(ready)).toEqual(["planning", "creating", "combining", "checking", "ready"]);
		expect(reached(landing({ ...ready, setAside: [{ branch: "b", reason: { kind: "breaks-together", with: ["a"] } }] }))).toContain("searching");
	});

	test("with no check nothing was checked", () => {
		expect(reached(landing({ ...ready, check: "" }))).toEqual(["planning", "creating", "combining", "ready"]);
	});

	test("a flaky check that then passed is no search", () => {
		expect(reached(ready)).not.toContain("searching");
	});

	test("the current phase turns, and a stopped landing is at none", () => {
		expect(phaseMarks(landing({ phase: "checking" })).find(mark => mark.current)).toMatchObject({ phase: "checking", glyph: "working" });
		expect(phaseMarks(landing({ phase: "stopped" })).some(mark => mark.current)).toBe(false);
	});
});

describe("the cards", () => {
	const at = (of: Landing) => Object.fromEntries(stepCards(of).map(card => [card.id, card.at]));

	test("seven, the current step now and the rest done or later", () => {
		const cards = at(landing({ now: { kind: "combining", branch: "a" } }));
		expect(cards).toEqual({ all: "done", order: "done", merge: "now", test: "later", search: "later", approve: "later", pull: "later" });
	});

	test("ready: the search is passed over, the check passes and approval waits", () => {
		const ready = landing({ phase: "ready", landed: [landed("a"), landed("b"), landed("c")], commit: "f00" });
		const cards = stepCards(ready);
		expect(at(ready)).toMatchObject({ test: "done", search: "later", approve: "now" });
		expect(cards.find(card => card.id === "search")!.count).toBe("Not needed");
		expect(kinds(cards.find(card => card.id === "test")!.squares!)).toEqual(["a:passes", "b:passes", "c:passes"]);
		expect(approvalCard(ready)).toMatchObject({ count: "3 branches wait for you", mark: "needs-you" });
		expect(approvalCard(ready).squares![0]!.note).toBe("Commit a012345678.");
	});

	test("with no check there is nothing to approve", () => {
		const untested = landing({ phase: "ready", check: "", landed: [landed("a")] });
		expect(at(untested)).toMatchObject({ test: "later", approve: "now" });
		expect(approvalCard(untested)).toMatchObject({ count: "Nothing was tested", mark: "" });
	});

	test("opened: the pull request's card says its number", () => {
		const opened = landing({ phase: "opened", landed: [landed("a")], commit: "f", pullRequest: { number: 90, url: "u" } });
		expect(pullCard(opened)).toMatchObject({ at: "done", pull: "#90 is open", count: "1 branch into main" });
		expect(describeSummary(opened, "approve")).toBe("Pull request #90 is open.");
	});

	test("a planned conflict rings both of its branches", () => {
		const squares = planSquares(["a", "b", "c"], [{ branch: "b", with: "a", files: ["x.ts"] }]);
		expect(squares.map(square => square.ring)).toEqual(["meets", "meets", null]);
		expect(squares[0]!.note).toBe("Git cannot merge it with b in x.ts.");
	});

	test("the legend of a run names every entry once", () => {
		expect(new Set(RUN_LEGEND.map(legendWords)).size).toBe(RUN_LEGEND.length);
	});
});

describe("a landing that ended", () => {
	const ended = landing({ phase: "ready", landed: [landed("a"), landed("c", true)], setAside: [{ branch: "b", reason: { kind: "breaks-alone" } }], commit: "f00" });

	test("each branch once, in the state it ended in, ready and opened alike", () => {
		for (const phase of ["ready", "opening", "opened"] as const) {
			const states = endedStates({ ...ended, phase });
			expect(states.map(({ number, branch, kind, ring }) => [number, branch, kind, ring])).toEqual([[1, "a", "landed", null], [2, "b", "aside", null], [3, "c", "landed", "solved"]]);
		}
		expect(endedStates(ended)[2]!.note).toBe("Commit c012345678. Conflict in a.ts merged by structure. Kept both.");
	});

	test("the steps in one line, without what did not happen", () => {
		expect(describeEnded(ended)).toBe("2 landed, 1 conflict merged, 1 set aside, the check passes");
		expect(describeEnded({ ...ended, landed: [landed("a")], setAside: [] })).toBe("1 landed, the check passes");
		expect(describeEnded({ ...ended, check: "" })).toBe("2 landed, 1 conflict merged, 1 set aside, nothing was tested");
	});

	test("a card and the line count the conflicts alike, two files of one branch too", () => {
		const two = landed("a", true);
		const both = landing({ ...ended, landed: [{ ...two, merged: [...two.merged, ...two.merged] }], setAside: [] });
		expect(describeEnded(both)).toContain("1 landed, 2 conflicts merged");
		expect(stepCards(both).find(card => card.id === "merge")!.count).toBe("1 landed, 2 conflicts merged");
	});

	test("the legend has the states shown, each once, and no other", () => {
		expect(legendOf(endedStates(ended)).map(legendWords)).toEqual(["Landed", "Conflict merged", "Set aside"]);
		expect(legendOf(endedStates({ ...ended, landed: [landed("a"), landed("b"), landed("c")], setAside: [] })).map(legendWords)).toEqual(["Landed"]);
	});
});
