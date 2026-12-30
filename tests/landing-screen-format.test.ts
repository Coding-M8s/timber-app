import { describe, expect, test } from "bun:test";
import { describePickSummary, describeRan, describeTook, landingRan, pickChoices, stepTook, tickedBranches } from "../src/mainview/landing-format";
import { TONES, type BranchState, approvalCard, branchStates, describeEnded, describeHeading, describeRun, describeSquare, describeSummary, endedStates, inWords, legendOf, phaseMarks, planSquares, pullCard, stepCards, toneOf } from "../src/mainview/landing-states";
import { LANDING_TONES } from "../src/shared/landing-colors";
import type { Landing, LandedBranch, SetAsideReason } from "../src/shared/landing";
import type { Repository, Worktree } from "../src/shared/model";
import type { PullRequest, PullRequestList } from "../src/shared/pull-requests";
import type { TerminalSession } from "../src/shared/terminal";

/** The reading of worktrees and of a `Landing` into the Landing screen's rows, tiles and words (issue 1538). */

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

	test("each worktree that cannot be merged says why", () => {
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
		expect(describePickSummary(0, choices)).toBe("0 of 6 picked, 6 cannot be merged");
	});
});

const landed = (branch: string, merged = false): LandedBranch => ({
	branch, commit: `${branch}0123456789`,
	merged: merged ? [{ path: "a.ts", rules: ["Kept both."], objects: { base: null, ours: null, theirs: null, result: null } }] : [],
});
const landing = (fields: Partial<Landing> = {}): Landing => ({
	id: "l", repository: "/w", branch: "landing/x", worktree: "/w/landing", main: { ref: "refs/remotes/origin/main", commit: "abc" }, check: "bun test",
	phase: "combining", message: "Combining the branches", order: ["a", "b", "c"], now: null, landed: [], setAside: [], commit: null, output: null, pullRequest: null, steps: [], ran: 0, ...fields,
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
		expect(states[0]).toMatchObject({ ring: "solved", note: "Conflict in a.ts solved by structure. Kept both." });
		expect(describeSquare(states[0]!)).toBe("1. a: Conflict solved. Conflict in a.ts solved by structure. Kept both.");
		expect(states[1]!.note).toBe("The check fails with this branch alone on main");
		expect(states.map(state => [state.detail, state.reason])).toEqual([["a.ts", null], ["alone on main", "breaks-alone"], ["", null], ["", "nothing-to-land"]]);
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
		expect(cards.map(card => card.count)).toEqual(["3 picked", "Order worked out", "3 merged", "3 of 3 pass", "Not needed", "3 wait for you", "Not opened"]);
		expect(approvalCard(ready)).toMatchObject({ count: "3 wait for you", mark: "needs-you" });
		expect(endedStates(ready)[0]!.note).toBe("Commit a012345678.");
	});

	test("the counts are short at each step", () => {
		const counts = (of: Landing, sources = {}) => stepCards(of, sources).map(card => card.count);
		const planning = landing({ phase: "planning", order: [], worktree: null });
		expect(counts(planning, { picked: ["a", "b"] })).toEqual(["2 picked", "Trying every pair", "Not started", "Not started", "Not needed yet", "Not ready yet", "Not opened"]);
		const pair = { branch: "a", with: "b", files: ["x.ts"] };
		expect(counts(landing(), { plan: { conflicts: [pair] } })[1]).toBe("1 pair conflicts");
		expect(counts(landing(), { plan: { conflicts: [pair, { ...pair, with: "c" }] } })[1]).toBe("2 pairs conflict");
		expect(counts(landing(), { plan: { conflicts: [] } })[1]).toBe("No conflicts");
		const three = { landed: [landed("a"), landed("b"), landed("c")] };
		expect(counts(landing({ ...three, phase: "checking" }))[3]).toBe("Starting");
		const testing = (branches: string[], passed: boolean | null) => ({ kind: "testing" as const, branches, passed });
		expect(counts(landing({ ...three, phase: "checking", now: testing(["a", "b"], null) }))[3]).toBe("Testing 2 of 3");
		expect(counts(landing({ ...three, phase: "checking", now: testing(["a", "b", "c"], false) }))[3]).toBe("3 of 3 fail");
		expect(counts(landing({ ...three, phase: "searching", output: "x" }))[4]).toBe("Looking");
		expect(counts(landing({ ...three, phase: "searching", now: testing([], null) }))[4]).toBe("Main alone");
		expect(counts(landing({ ...three, phase: "ready", setAside: [{ branch: "z", reason: { kind: "breaks-alone" } }] }))[4]).toBe("1 set aside");
		expect(counts(landing({ check: "" }))[3]).toBe("No check");
		expect(counts(landing({ ...three, phase: "opening" })).slice(5)).toEqual(["3 approved", "Opening"]);
	});

	test("with no check there is nothing to approve", () => {
		const untested = landing({ phase: "ready", check: "", landed: [landed("a")] });
		expect(at(untested)).toMatchObject({ test: "later", approve: "now" });
		expect(approvalCard(untested)).toMatchObject({ count: "Nothing was tested", mark: "" });
	});

	test("opened: the pull request's card says its number", () => {
		const opened = landing({ phase: "opened", landed: [landed("a")], commit: "f", pullRequest: { number: 90, url: "u" } });
		expect(pullCard(opened)).toMatchObject({ at: "done", count: "#90 is open" });
		expect(describeSummary(opened, "approve")).toBe("Pull request #90 is open.");
	});

	test("a planned conflict rings both of its branches", () => {
		const squares = planSquares(["a", "b", "c"], [{ branch: "b", with: "a", files: ["x.ts"] }]);
		expect(squares.map(square => square.ring)).toEqual(["meets", "meets", null]);
		expect(squares[0]!.note).toBe("Git cannot merge it with b in x.ts.");
	});

	test("a planned conflict names each file once on the tile", () => {
		const conflicts = [{ branch: "b", with: "a", files: ["src/x.ts", "docs/y.md"] }, { branch: "b", with: "c", files: ["src/x.ts"] }];
		expect(planSquares(["a", "b", "c"], conflicts).map(square => square.detail)).toEqual(["x.ts, y.md", "x.ts, y.md", "x.ts"]);
	});
});

describe("the tone of a branch", () => {
	const aside = (reason: SetAsideReason) => branchStates(landing({ setAside: [{ branch: "a", reason }] }))[0]!;

	test("each reason it was set aside for has its tone, detail and words", () => {
		const reasons: SetAsideReason[] = [
			{ kind: "refused", file: "src/row-height.ts", why: "w" },
			{ kind: "breaks-alone" },
			{ kind: "breaks-together", with: ["b", "c"] },
			{ kind: "needs", branch: "b" },
			{ kind: "nothing-to-land" },
		];
		expect(reasons.map(reason => [toneOf(aside(reason)), aside(reason).detail, inWords(aside(reason))])).toEqual([
			["refused", "row-height.ts", "Set aside: refused by the merge"],
			["breaks", "alone on main", "Set aside: breaks the check"],
			["breaks", "with b, c", "Set aside: breaks the check"],
			["needs", "on b", "Set aside: built on one set aside"],
			["aside", "", "Set aside"],
		]);
	});

	test("a merged or met conflict is a tone only where it is the news", () => {
		expect(toneOf({ kind: "landed", ring: "solved", reason: null })).toBe("solved");
		expect(toneOf({ kind: "ticked", ring: "meets", reason: null })).toBe("meets");
		expect(inWords({ kind: "passes", ring: "solved", reason: null })).toBe("Passes together, conflict solved");
		expect(inWords({ kind: "unticked", ring: "meets", reason: null })).toBe("Not ticked, meets a conflict");
		expect(inWords({ kind: "landed", ring: "solved", reason: null })).toBe("Conflict solved");
	});

	test("the legend counts the tones shown, in their order, in words for one and for more", () => {
		const one = (kind: BranchState["kind"], ring: BranchState["ring"] = null): BranchState => ({ branch: "a", number: 1, kind, ring, note: "", reason: null, detail: "" });
		const states = [one("landed", "solved"), one("landed"), one("landed"), one("waiting"), aside({ kind: "refused", file: "f", why: "w" })];
		expect(legendOf(states).map(entry => [entry.tone, entry.count, entry.words])).toEqual([
			["waiting", 1, "1 waiting"], ["landed", 2, "2 merged"], ["solved", 1, "1 conflict solved"], ["refused", 1, "1 set aside: refused by the merge"],
		]);
		expect(legendOf([1, 2].flatMap(() => [one("landed", "solved"), one("ticked", "meets"), one("passes"), one("fails")])).map(entry => entry.words))
			.toEqual(["2 meet a conflict", "2 conflicts solved", "2 pass together", "2 fail together"]);
		expect(new Set(LANDING_TONES.map(tone => TONES[tone].word)).size).toBe(LANDING_TONES.length);
	});
});

describe("the quiet line of a run", () => {
	const three = landing({ landed: [landed("a")], setAside: [{ branch: "c", reason: { kind: "breaks-alone" } }], message: "Combining the branches" });

	test("says what is being tested, how far the merge is, how it ended, or the landing's message", () => {
		expect(describeRun(three)).toBe("1 of 2 merged so far.");
		expect(describeRun({ ...three, phase: "searching", now: { kind: "testing", branches: ["a"], passed: null } })).toBe("Testing 1 of 2 together.");
		expect(describeRun({ ...three, phase: "ready" })).toBe("1 merged, 1 set aside, the check passes.");
		expect(describeRun({ ...three, phase: "stopped", message: "Stopped." })).toBe("Stopped.");
	});
});

describe("a landing that ended", () => {
	const ended = landing({ phase: "ready", landed: [landed("a"), landed("c", true)], setAside: [{ branch: "b", reason: { kind: "breaks-alone" } }], commit: "f00" });

	test("each branch once, in the state it ended in, ready and opened alike", () => {
		for (const phase of ["ready", "opening", "opened"] as const) {
			const states = endedStates({ ...ended, phase });
			expect(states.map(({ number, branch, kind, ring }) => [number, branch, kind, ring])).toEqual([[1, "a", "landed", null], [2, "b", "aside", null], [3, "c", "landed", "solved"]]);
		}
		expect(endedStates(ended)[2]!.note).toBe("Commit c012345678. Conflict in a.ts solved by structure. Kept both.");
	});

	test("the steps in one line, without what did not happen", () => {
		expect(describeEnded(ended)).toBe("2 merged, 1 conflict solved, 1 set aside, the check passes");
		expect(describeEnded({ ...ended, landed: [landed("a")], setAside: [] })).toBe("1 merged, the check passes");
		expect(describeEnded({ ...ended, check: "" })).toBe("2 merged, 1 conflict solved, 1 set aside, nothing was tested");
	});

	test("a card and the line count the conflicts alike, two files of one branch too", () => {
		const two = landed("a", true);
		const both = landing({ ...ended, landed: [{ ...two, merged: [...two.merged, ...two.merged] }], setAside: [] });
		expect(describeEnded(both)).toContain("1 merged, 2 conflicts solved");
		expect(stepCards(both).find(card => card.id === "merge")!.count).toBe("1 merged, 2 solved");
	});

	test("the legend has the states shown, each once, and no other", () => {
		expect(legendOf(endedStates(ended)).map(entry => entry.words)).toEqual(["1 merged", "1 conflict solved", "1 set aside: breaks the check"]);
		expect(legendOf(endedStates({ ...ended, landed: [landed("a"), landed("b"), landed("c")], setAside: [] })).map(entry => entry.words)).toEqual(["3 merged"]);
	});
});

describe("how long a landing ran", () => {
	const at = "2026-01-01T10:00:00.000Z";
	const now = Date.parse(at) + 7_000;

	test("words a time by its size", () => {
		expect([0, 999, 1_000, 59_999, 60_000, 185_000, 3_599_000, 3_840_000].map(describeTook))
			.toEqual(["under 1 s", "under 1 s", "1 s", "59 s", "1 min 0 s", "3 min 5 s", "59 min 59 s", "1 h 4 min"]);
	});

	test("a step that ended keeps its time, and the running one counts to now", () => {
		expect(stepTook({ at, text: "a", took: 2_000 }, now)).toBe(2_000);
		expect(stepTook({ at, text: "a" }, now)).toBe(7_000);
		expect(stepTook({ at, text: "a" }, Date.parse(at) - 1)).toBe(0);
	});

	test("the landing adds the running step, and not the wait for the person", () => {
		const running = landing({ ran: 545_000, steps: [{ at, text: "a" }] });
		expect(landingRan(running, now)).toBe(552_000);
		expect(describeRan(running, now)).toBe("Running for 9 min 12 s");
		const rests = landing({ ran: 552_000, steps: [{ at, text: "a", took: 0 }] });
		expect(landingRan(rests, now + 100_000)).toBe(552_000);
		expect(describeRan(rests, now)).toBe("Ran 9 min 12 s");
	});
});
