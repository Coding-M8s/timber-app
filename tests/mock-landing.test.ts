import { describe, expect, test } from "bun:test";
import { type Landing, type LandingApproveRequest, type LandingNow, landingPullRequestCommand } from "../src/shared/landing";
import { FINISH_CHANGED, FINISH_REFUSED, describeNotMerged, landedCloseCommand } from "../src/shared/landing-finish";
import { applyLandingSample, landingSampleBranches, landingSampleRepository } from "../src/mainview/engine/mock-landing-sample";
import { type MockEngine, createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";

const REPOSITORY = "/work/timber";
const BRANCHES = ["spare/a", "spare/b", "spare/c"];

/** The mock over its sample repository with three finished branches no worktree has. */
const mock = () => createMockEngine(sampleRepositories, undefined, { spareBranches: { [REPOSITORY]: BRANCHES.map(selector => ({ selector, kind: "local" as const })) } });

async function start(engine: MockEngine, check = "bun test"): Promise<Landing> {
	const planned = await engine.planLanding({ repository: REPOSITORY, branches: BRANCHES });
	if (planned.outcome !== "planned") throw new Error(planned.message);
	const { branches, main, branch, command } = planned.plan;
	const started = await engine.startLanding({ repository: REPOSITORY, branches, main, branch, command, check });
	if (started.outcome !== "done" || started.landing === null) throw new Error(JSON.stringify(started));
	return started.landing;
}

async function read(engine: MockEngine): Promise<Landing> {
	const landing = await engine.readLanding(REPOSITORY);
	if (landing === null) throw new Error("There is no landing.");
	return landing;
}

async function finished(engine: MockEngine, check?: string): Promise<Landing> {
	await start(engine, check);
	await engine.landingSettled(REPOSITORY);
	return read(engine);
}

const approval = (landing: Landing): LandingApproveRequest =>
	({ repository: REPOSITORY, id: landing.id, commit: landing.commit!, title: "Land", body: "Done.", command: landingPullRequestCommand(landing, "Land", "Done.") });

describe("the mock's landings (issue 1537)", () => {
	test("a branch that breaks the check with another is set aside, and both are named", async () => {
		const engine = mock();
		engine.breakLanding(REPOSITORY, "spare/c", ["spare/a"]);
		const landing = await finished(engine);
		expect(landing.phase).toBe("ready");
		expect(landing.setAside).toEqual([{ branch: "spare/c", reason: { kind: "breaks-together", with: ["spare/a"] } }]);
		expect(landing.landed.map(entry => entry.branch)).toEqual(["spare/a", "spare/b"]);
	});

	test("a branch that breaks the check alone says so", async () => {
		const engine = mock();
		engine.breakLanding(REPOSITORY, "spare/b");
		expect((await finished(engine)).setAside).toEqual([{ branch: "spare/b", reason: { kind: "breaks-alone" } }]);
	});

	test("a refused branch lands once the one it met is set aside", async () => {
		const engine = mock();
		engine.setLandingConflicts(REPOSITORY, [{ branch: "spare/b", with: "spare/a", files: ["a.txt"] }]);
		engine.breakLanding(REPOSITORY, "spare/a");
		const landing = await finished(engine);
		expect(landing.setAside).toEqual([{ branch: "spare/a", reason: { kind: "breaks-alone" } }]);
		expect(landing.landed.map(entry => entry.branch).sort()).toEqual(["spare/b", "spare/c"]);
		expect(landing.steps.map(step => step.text)).toContain("spare/b is merged after all");
	});

	test("a branch built on the one that breaks the check is set aside with it", async () => {
		const [repository] = sampleRepositories;
		const [primary, , clean] = repository!.worktrees;
		const stacked = (branch: string, base: string) =>
			({ ...clean!, branch, path: `${primary!.path}-${branch}`, canonicalPath: `${primary!.path}-${branch}`, id: branch, base: { kind: "assigned" as const, ref: `refs/heads/${base}` } });
		const engine = createMockEngine([{ ...repository!, worktrees: [primary!, stacked("below", "main"), stacked("above", "below"), stacked("apart", "main")] }]);
		engine.breakLanding(REPOSITORY, "below");
		const branches = ["above", "apart", "below"];
		const planned = await engine.planLanding({ repository: REPOSITORY, branches });
		if (planned.outcome !== "planned") throw new Error(planned.message);
		const { main, branch, command } = planned.plan;
		await engine.startLanding({ repository: REPOSITORY, branches: planned.plan.branches, main, branch, command, check: "bun test" });
		await engine.landingSettled(REPOSITORY);
		const landing = await read(engine);
		expect(landing.phase).toBe("ready");
		expect(landing.setAside).toEqual([{ branch: "below", reason: { kind: "breaks-alone" } }, { branch: "above", reason: { kind: "needs", branch: "below" } }]);
		expect(landing.landed.map(entry => entry.branch)).toEqual(["apart"]);
	});

	test("a check that fails once blames nobody", async () => {
		const engine = mock();
		engine.failLandingCheckOnce(REPOSITORY);
		const landing = await finished(engine);
		expect(landing.setAside).toEqual([]);
		expect(landing.steps.map(step => step.text)).toContain("It passed the second time: the failure was not the branches'.");
	});

	test("a held landing goes a stage at a time and tells each change", async () => {
		const engine = mock();
		const phases: string[] = [];
		engine.onLandingChanged(({ landing }) => {
			if (landing !== null && phases.at(-1) !== landing.phase) phases.push(landing.phase);
		});
		engine.holdLanding(true);
		await start(engine);
		for (let stage = 0; stage < 8 && (await read(engine)).phase !== "ready"; stage++) await engine.stepLanding(REPOSITORY);
		expect(phases).toEqual(["planning", "creating", "combining", "checking", "ready"]);
	});

	test("a stopped landing goes on where it was", async () => {
		const engine = mock();
		engine.holdLanding(true);
		const { id } = await start(engine);
		await engine.stepLanding(REPOSITORY);
		await engine.changeLanding({ repository: REPOSITORY, id, action: "stop" });
		await engine.landingSettled(REPOSITORY);
		expect((await read(engine)).phase).toBe("stopped");
		engine.holdLanding(false);
		expect((await engine.changeLanding({ repository: REPOSITORY, id, action: "continue" })).outcome).toBe("done");
		await engine.landingSettled(REPOSITORY);
		expect((await read(engine)).phase).toBe("ready");
	});

	test("a stop before a stage begins ends a held landing", async () => {
		const engine = mock();
		engine.holdLanding(true);
		engine.onLandingChanged(({ landing }) => {
			if (landing?.phase === "creating") void engine.changeLanding({ repository: REPOSITORY, id: landing.id, action: "stop" });
		});
		await start(engine);
		await engine.stepLanding(REPOSITORY);
		await engine.landingSettled(REPOSITORY);
		expect((await read(engine)).phase).toBe("stopped");
	});

	test("approval opens one pull request, and after main moved it opens none until the branches land again", async () => {
		const engine = mock();
		const ready = await finished(engine);
		engine.moveLandingMain(REPOSITORY);
		expect(await engine.approveLanding(approval(ready))).toMatchObject({ outcome: "moved", moved: ["origin/main"] });
		expect((await engine.changeLanding({ repository: REPOSITORY, id: ready.id, action: "again" })).outcome).toBe("done");
		await engine.landingSettled(REPOSITORY);
		const anew = await read(engine);
		expect(anew.branch).not.toBe(ready.branch);
		expect((await engine.approveLanding(approval(anew))).outcome).toBe("done");
		expect(await read(engine)).toMatchObject({ phase: "opened", pullRequest: { number: expect.any(Number) } });
	});

	test("a pull request Timber cannot open leaves the landing ready, with why", async () => {
		const engine = mock();
		const ready = await finished(engine);
		engine.endPullRequestResults("refused");
		expect((await engine.approveLanding(approval(ready))).outcome).toBe("refused");
		expect(await read(engine)).toMatchObject({ phase: "ready", pullRequest: null });
	});

	test("a held landing shows each branch as it is combined, and each check", async () => {
		const engine = mock();
		engine.holdLanding(true);
		await start(engine);
		const seen: [LandingNow | null, number][] = [];
		for (let stage = 0; stage < 12 && (await read(engine)).phase !== "ready"; stage++) {
			await engine.stepLanding(REPOSITORY);
			const { now, landed } = await read(engine);
			seen.push([now, landed.length]);
		}
		expect(seen.filter(([now]) => now !== null)).toEqual([
			...BRANCHES.map((branch, at): [LandingNow, number] => [{ kind: "combining", branch }, at]),
			[{ kind: "testing", branches: BRANCHES, passed: null }, 3],
		]);
	});

	test("the sample merges by structure, refuses, and finds what breaks the check", async () => {
		const engine = createMockEngine([landingSampleRepository]);
		applyLandingSample(engine);
		const repository = landingSampleRepository.path;
		const planned = await engine.planLanding({ repository, branches: landingSampleBranches });
		if (planned.outcome !== "planned") throw new Error(planned.message);
		const { branches, main, branch, command } = planned.plan;
		await engine.startLanding({ repository, branches, main, branch, command, check: (await engine.suggestLandingCheck(repository))! });
		await engine.landingSettled(repository);
		const landing = (await engine.readLanding(repository))!;
		expect(landing).toMatchObject({ phase: "ready", now: null });
		expect(landing.setAside.map(entry => `${entry.branch} ${entry.reason.kind}`)).toEqual(["fix/login-behind-proxy uncommitted", "feat/arena-names breaks-together", "feat/compact-rows refused"]);
		const merged = landing.landed.filter(entry => entry.merged.length > 0);
		expect(merged.map(entry => entry.branch)).toEqual(["feat/linked-issue-header", "docs/tags-guide"]);
		const answer = await engine.readLandingMerge({ repository, id: landing.id, branch: "docs/tags-guide", path: "docs/guide.md" });
		expect(answer).toMatchObject({ outcome: "read", oursFrom: ["docs/arena-guide"], ours: { added: 1, removed: 0 }, theirs: { added: 1 }, result: { added: 2 } });
	});

	test("the suggested check can be changed", async () => {
		const engine = mock();
		expect(await engine.suggestLandingCheck(REPOSITORY)).toBe("bun run test");
		engine.setLandingCheckSuggestion(REPOSITORY, null);
		expect(await engine.suggestLandingCheck(REPOSITORY)).toBeNull();
		expect(await engine.suggestLandingCheck("/nowhere")).toBeNull();
	});

	test("a merged landing is finished: the landed branches' pull requests are closed, and one that fails does not stop the next (issue 1552)", async () => {
		const engine = mock();
		const ready = await finished(engine);
		expect(await engine.planLandingFinish({ repository: REPOSITORY, id: ready.id })).toEqual({ outcome: "refused", message: FINISH_REFUSED.notOpened });
		expect((await engine.approveLanding(approval(ready))).outcome).toBe("done");
		const opened = await read(engine);
		const request = { repository: REPOSITORY, id: opened.id };
		expect(await engine.planLandingFinish(request)).toEqual({ outcome: "refused", message: describeNotMerged(opened.pullRequest!.number) });
		engine.mergeLandingPullRequest(REPOSITORY);

		// The spare branches have no worktree: each gets one, with an open pull request of its own.
		const names = ["spare/a", "spare/b", "spare/c"];
		for (const name of names) expect((await engine.newWorktree({ repository: REPOSITORY, name, base: null })).outcome).toBe("succeeded");
		const listed = (await engine.listRepositories()).find(repository => repository.path === REPOSITORY)!;
		for (const name of names) expect((await engine.createPullRequest({ repository: REPOSITORY, worktree: listed.worktrees.find(worktree => worktree.branch === name)!.path, title: name, body: "", base: "main", draft: false, reviewers: [] })).outcome).toBe("created");

		engine.failLandedClose("spare/b", "No permission.");
		const plan = await engine.planLandingFinish(request);
		if (plan.outcome !== "planned") throw new Error(plan.message);
		expect(plan.branches.map(entry => [entry.branch, entry.kind, entry.left])).toEqual([...names.map(name => [name, "landed", null]), [opened.branch, "landing", null]]);
		const close = plan.branches.slice(0, 3).map(({ branch, pullRequest }) => ({ branch, number: pullRequest!.number, command: landedCloseCommand(pullRequest!.number, plan.pullRequest) }));
		expect(await engine.closeLandedPullRequests({ ...request, close }))
			.toEqual({ outcome: "done", closed: ["spare/a", "spare/c"], failed: [{ branch: "spare/b", message: "No permission." }] });
		const after = await engine.planLandingFinish(request);
		if (after.outcome !== "planned") throw new Error(after.message);
		expect(after.branches.map(entry => entry.pullRequest !== null)).toEqual([false, true, false, false]);
		engine.moveLandedBranch(REPOSITORY, "spare/b");
		expect(await engine.closeLandedPullRequests({ ...request, close: [close[1]!] }))
			.toEqual({ outcome: "done", closed: [], failed: [{ branch: "spare/b", message: FINISH_CHANGED }] });
	});
});
