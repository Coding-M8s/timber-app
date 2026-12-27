import { describe, expect, test } from "bun:test";
import { type DispatchFailure, dispatchWorktreeRequest, readDispatchRequest, readDispatchedWorkers, taskName } from "../src/shared/dispatch";
import { asQueued, readDispatchQueue, readDispatchQueueRequest } from "../src/shared/dispatch-queue";
import { BRIEF_LIMIT, briefProblem, briefTitle, fixBranchProblem, suggestBranch } from "../src/shared/quick-fix";
import { describeDispatchFailure, describeDispatching, standingFailures } from "../src/mainview/dispatch-format";
import { describeQueuedCount, queuedRows } from "../src/mainview/dispatch-queue-format";
import { PLAN_NOW, REPOSITORY, failed, fix, fixPath, issue, madeFix, planRead, setUp, settle, unlinked } from "./support/dispatch-scene";

/** A quick fix without an issue (issue 1233): its names, what is saved of it, and what Dispatch does with it. */

describe("a quick fix's branch and brief", () => {
	test("a branch is suggested from the brief's words", () => {
		expect(suggestBranch("Fix the typo in README.md, please!", new Set())).toBe("fix-the-typo-in-readme-md-please");
		expect(suggestBranch("Café crème", new Set())).toBe("cafe-creme");
		expect(suggestBranch("one two three four five six seven eight nine ten eleven", new Set())).toBe("one-two-three-four-five-six-seven-eight");
		expect(suggestBranch("x".repeat(90), new Set())).toBe("x".repeat(40));
		expect(suggestBranch("!!!", new Set())).toBe("quick-fix");
	});

	test("a suggested name is never one Timber reads as an issue, or one that is taken", () => {
		expect(suggestBranch("404", new Set())).toBe("quick-fix-404");
		expect(suggestBranch("Fix 404", new Set())).toBe("quick-fix-fix-404");
		expect(suggestBranch("Fix", new Set(["fix"]))).toBe("quick-fix-fix-2");
		expect(suggestBranch("Tidy up", new Set(["tidy-up", "tidy-up-2"]))).toBe("tidy-up-3");
		for (const brief of ["404", "Fix 404", "node 22"]) expect(fixBranchProblem(suggestBranch(brief, new Set()))).toBeNull();
	});

	test("a branch that is no branch name, or that reads as an issue, is refused", () => {
		for (const name of ["fix-typo", "fix/typo", "GH-12-thing", "quick-fix-404"]) expect(fixBranchProblem(name)).toBeNull();
		for (const name of ["", "has space", "-x", "a..b", "github:12", "x/"]) expect(fixBranchProblem(name)).not.toBeNull();
		for (const name of ["12", "#12", "ENG-42", "node-22"]) expect(fixBranchProblem(name)).toBe(`Timber reads ${name} as an issue. Choose another name.`);
	});

	test("a brief must have text an agent can be sent, and is cut short as a title", () => {
		expect(briefProblem("Do it.\nThen test.")).toBeNull();
		expect(briefProblem("  ")).toBe("Type what you want done.");
		expect(briefProblem("x".repeat(BRIEF_LIMIT + 1))).toBe(`The brief is longer than ${BRIEF_LIMIT} characters.`);
		expect(briefProblem("a\u001bb")).toContain("control or invisible character");
		expect(briefTitle("Fix it.\n\nNow.")).toBe("Fix it. Now.");
		expect(briefTitle("y".repeat(200))).toBe(`${"y".repeat(100)}\u2026`);
	});
});

describe("what is sent and saved", () => {
	const one = fix("fix-typo", { model: "gpt-6.2-sol" });

	test("a request may name quick fixes alone, or beside issues, and no branch twice", () => {
		expect(readDispatchRequest({ repository: REPOSITORY, issues: [], fixes: [one] })).toEqual({ repository: REPOSITORY, issues: [], fixes: [one] });
		expect(readDispatchRequest({ repository: REPOSITORY, issues: [issue("51")], fixes: [one] })?.fixes).toEqual([one]);
		for (const fixes of [[], [one, one], [{ ...one, branch: "12" }], [{ ...one, brief: "" }], [{ ...one, agent: "" }], [{ ...one, workflow: "implement" }]]) {
			expect(readDispatchRequest({ repository: REPOSITORY, issues: [], fixes })).toBeNull();
		}
	});

	test("its worktree is asked for by the branch alone, with no assignee or workflow", () => {
		expect(dispatchWorktreeRequest(REPOSITORY, one)).toEqual({ repository: REPOSITORY, name: "fix-typo", base: null });
	});

	test("a queued quick fix and its worker are read back, and one that cannot be read is dropped on its own", () => {
		const saved = asQueued(one);
		expect(readDispatchQueue([saved, { ...saved, branch: "two", brief: 3 }, asQueued(issue("51"))])).toEqual([saved, asQueued(issue("51"))]);
		expect(readDispatchedWorkers([{ ...one, worktree: fixPath("fix-typo"), place: true }])).toEqual([{ ...one, worktree: fixPath("fix-typo"), place: true }]);
	});

	test("a queue saved before quick fixes loads as it was", () => {
		const before = { tracker: "github", key: "51", workflow: null, agent: "Codex", title: "Old", url: "https://github.com/example/timber/issues/51", wait: { on: "label" }, unread: null };
		expect(readDispatchQueue([before])).toEqual([before as never]);
	});

	test("a queue change names a quick fix by its branch", () => {
		expect(readDispatchQueueRequest({ repository: REPOSITORY, change: { kind: "start", issue: { branch: "fix-typo" } } })?.change).toEqual({ kind: "start", issue: { branch: "fix-typo" } });
		expect(readDispatchQueueRequest({ repository: REPOSITORY, change: { kind: "start", issue: { branch: "12" } } })).toBeNull();
	});
});

describe("Dispatch with a quick fix", () => {
	test("makes its worktree, starts its agent, and sends the brief", async () => {
		const scene = setUp();
		expect(await scene.dispatchFixes([fix("fix-typo", { model: "gpt-6.2-sol", effort: "high" })])).toEqual({ outcome: "started" });
		await settle();
		expect(scene.created).toEqual([{ repository: REPOSITORY, name: "fix-typo", base: null }]);
		expect(scene.opened).toMatchObject([{ worktree: fixPath("fix-typo"), agent: "Codex", model: "gpt-6.2-sol", effort: "high" }]);
		expect(scene.briefs).toEqual([[fixPath("fix-typo"), "Do fix-typo"]]);
		expect((await scene.state()).workers).toEqual([{ ...fix("fix-typo", { model: "gpt-6.2-sol", effort: "high" }), worktree: fixPath("fix-typo"), place: true, since: new Date(PLAN_NOW).toISOString() }]);
		// No tracker has anything to say of it.
		expect(scene.reads).toEqual([]);
	});

	test("starts after the issues, under the same limit, and is kept over a restart", async () => {
		const scene = setUp({ limit: 1 });
		await scene.dispatchFixes([fix("fix-typo")], [issue("51")]);
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		expect((await scene.state()).queue).toMatchObject([{ branch: "fix-typo", now: false }]);
		scene.restart();
		await settle();
		expect(scene.saved().queue).toMatchObject([{ branch: "fix-typo", brief: "Do fix-typo" }]);
		scene.pulls({ 51: "open" });
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51", "fix-typo"]);
		expect(scene.briefs).toEqual([[fixPath("fix-typo"), "Do fix-typo"]]);
	});

	test("is held by its plan as an issue is, and Start anyway starts it (issue 1230)", async () => {
		const scene = setUp();
		scene.plans.set("codex", planRead("codex", 94));
		await scene.dispatchFixes([fix("fix-typo")]);
		await settle();
		expect(scene.created).toEqual([]);
		expect((await scene.state()).queue).toMatchObject([{ branch: "fix-typo", limit: { why: "Codex's 5-hour limit has 6% left." } }]);
		expect(await scene.change({ kind: "start", issue: { branch: "fix-typo" } })).toEqual({ outcome: "changed" });
		await settle();
		expect(scene.briefs).toEqual([[fixPath("fix-typo"), "Do fix-typo"]]);
	});

	test("its pull request frees its place", async () => {
		const scene = setUp({ limit: 1 });
		await scene.dispatchFixes([fix("one"), fix("two")]);
		await settle();
		expect(scene.created).toHaveLength(1);
		scene.runner.pullRequestsRead(REPOSITORY, { ok: true, worktrees: [{ path: fixPath("one"), branch: "one", outcome: "found", pullRequest: { state: "open" } }] } as never);
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["one", "two"]);
	});

	test("Start now and Remove work on a queued one", async () => {
		const scene = setUp({ limit: 1 });
		await scene.dispatchFixes([fix("one"), fix("two"), fix("three")]);
		await settle();
		expect(await scene.change({ kind: "remove", issue: { branch: "two" } })).toEqual({ outcome: "changed" });
		expect(await scene.change({ kind: "start", issue: { branch: "three" } })).toEqual({ outcome: "changed" });
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["one", "three"]);
		expect(await scene.change({ kind: "start", issue: { branch: "two" } })).toEqual({ outcome: "refused", message: "two is not in the queue any more." });
	});

	test("a branch a worktree or another quick fix has is refused, and the same fix again is taken once", async () => {
		const scene = setUp({ limit: 1, worktrees: [unlinked("there")] });
		expect(await scene.dispatchFixes([fix("there")])).toEqual({ outcome: "refused", message: "A worktree is on the branch there already. Nothing was started." });
		await scene.dispatchFixes([fix("one"), fix("two")]);
		await settle();
		expect(await scene.dispatchFixes([fix("two", { brief: "Something else" })])).toEqual({ outcome: "refused", message: "A quick fix on the branch two is queued already. Nothing was started." });
		expect(await scene.dispatchFixes([fix("two")])).toEqual({ outcome: "started" });
		await settle();
		expect(scene.saved().queue).toHaveLength(1);
	});

	test("one Timber refuses keeps its brief on the failure, and can be dispatched again", async () => {
		const results = { taken: failed("Branch taken already exists. Use timber open instead.") } as Record<string, ReturnType<typeof failed>>;
		const scene = setUp({ results });
		await scene.dispatchFixes([fix("taken")]);
		await settle();
		const [failure] = (await scene.state()).failures;
		expect(failure).toEqual({ ...fix("taken"), kind: "not-created", message: "Branch taken already exists. Use timber open instead." });
		expect(describeDispatchFailure(failure!, [])).toBe("Quick fix taken was not dispatched: Branch taken already exists. Use timber open instead.");
		// The worktree on its branch does not hide the line that holds the brief.
		expect(standingFailures({ failures: [failure!] }, [unlinked("taken")])).toEqual([failure!]);
		delete results.taken;
		await scene.dispatchFixes([fix("taken")]);
		await settle();
		expect((await scene.state()).failures).toEqual([]);
		expect(scene.briefs).toHaveLength(1);
	});

	test("a worktree Timber found and did not make gets no agent, and the board says so", async () => {
		const scene = setUp({ results: { found: { ...madeFix("found"), created: false } as never } });
		await scene.dispatchFixes([fix("found")]);
		await settle();
		expect(scene.opened).toEqual([]);
		expect((await scene.state()).failures).toMatchObject([{ kind: "linked", branch: "found", brief: "Do found" }]);
	});

	test("one whose branch got a worktree while it waited leaves the queue", async () => {
		const scene = setUp({ limit: 1 });
		await scene.dispatchFixes([fix("one"), fix("two")]);
		await settle();
		scene.worktrees.push(unlinked("two"));
		scene.runner.listed([{ path: REPOSITORY, worktrees: scene.worktrees } as never]);
		await settle();
		expect(scene.saved().queue).toEqual([]);
		expect((await scene.state()).failures).toMatchObject([{ kind: "linked", branch: "two" }]);
	});

	test("one whose worker could not be saved still shows, and its agent starts", async () => {
		const scene = setUp({ save: next => { if (next.workers.length > 0) throw new Error("disk full"); } });
		await scene.dispatchFixes([fix("one")]);
		await settle();
		const state = await scene.state();
		expect(state.workers.map(taskName)).toEqual(["one"]);
		expect(state.failures.map((failure: DispatchFailure) => failure.kind)).toEqual(["not-saved"]);
		expect(scene.briefs).toHaveLength(1);
	});

	test("an issue made first whose worktree fails can be dispatched again", async () => {
		const results = { 77: failed("disk full") } as Record<string, ReturnType<typeof failed>>;
		const scene = setUp({ results });
		await scene.dispatch(issue("77"));
		await settle();
		expect((await scene.state()).failures).toMatchObject([{ key: "77", kind: "not-created" }]);
		delete results[77];
		expect(await scene.dispatch(issue("77"))).toEqual({ outcome: "started" });
		await settle();
		expect((await scene.state()).workers.map(taskName)).toEqual(["77"]);
	});
});

describe("quick fixes in words", () => {
	test("a queued one is a line with its branch, its brief, and its command", () => {
		const rows = queuedRows({ repository: REPOSITORY, starting: [], queue: [{ ...asQueued(fix("fix-typo")), now: false }] });
		expect(rows).toMatchObject([{ label: "fix-typo", title: "Do fix-typo", note: "Codex, when a place is free" }]);
		expect(rows[0]!.command).toContain("timber new");
	});

	test("counts name what there is", () => {
		expect(describeDispatching(2, 1)).toBe("Dispatching 2 issues and 1 quick fix");
		expect(describeDispatching(0, 2)).toBe("Dispatching 2 quick fixes");
		expect(describeDispatching(1)).toBe("Dispatching 1 issue");
		expect(describeQueuedCount([{ queue: [{ ...asQueued(fix("a")), now: false }] }])).toContain("1 task is queued.");
	});
});
