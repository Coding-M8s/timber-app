import { describe, expect, test } from "bun:test";
import { issueWorker, noCrewPlan } from "../src/shared/crew-plan";
import type { SavedDispatches } from "../src/shared/dispatch-queue";
import type { FollowUpSession } from "../src/shared/follow-up";
import { createFollowUpRunner } from "../src/shared/follow-up-runner";
import type { PullRequestList, PullRequestState } from "../src/shared/pull-requests";
import type { ReviewFinding, ReviewRecord, VerdictState } from "../src/shared/review-artifact";
import type { ReviewLoopCard, ReviewLoopChange } from "../src/shared/review-loop";
import { type ReviewLoopParts, createReviewLoopRunner } from "../src/shared/review-loop-runner";
import type { OpenTerminalRequest, TerminalSession } from "../src/shared/terminal";
import type { WorkerLimitRunner } from "../src/shared/worker-limit-runner";
import type { PlanReading } from "../src/shared/plan-hold";
import { PLAN_NOW, REPOSITORY, issue, pathOf, planRead, settle, setUp } from "./support/dispatch-scene";

const WORKTREE = pathOf("12");
const HEAD = (digit: number) => String(digit).repeat(40);

const finding = (slug: string, severity: ReviewFinding["severity"] = "issue") =>
	({ slug, severity, path: "src/parser.ts", line: 4, label: `Label ${slug}`, problem: `Problem ${slug}`, fix: `Fix ${slug}` }) as ReviewFinding;

/** Dispatch with one worker of an approved plan on issue 12, its pull request open, over an agent and a reviewer a test drives. */
async function scene(options: { limit?: number; rounds?: number; reviewer?: string | null } = {}) {
	const dispatch = setUp({ limit: options.limit ?? 3 });
	const worker = new Map<string, FollowUpSession[]>();
	const typed: string[] = [];
	const opened: { request: OpenTerminalRequest; brief: string }[] = [];
	const handed: { to: string; review: string }[] = [];
	const state = {
		rounds: options.rounds ?? 3, review: null as ReviewRecord | null, publishes: 0,
		followUps: true, plan: null as PlanReading | null, switchFails: false, pendingSwitch: false,
	};
	const wakes: { milliseconds: number; run: () => void; off?: true }[] = [];
	/** How many of the next reads of the repository anew fail. */
	let lost = 0;
	let ids = 0;
	await dispatch.dispatch(issue("12"));
	await settle();
	// The worker's own session is the follow-ups'; Dispatch's copy goes, so reviewers are the only ones it counts.
	dispatch.sessions.length = 0;

	const atPrompt = (change: Partial<FollowUpSession> = {}): FollowUpSession =>
		({ id: "worker", agent: "codex", name: "Codex", conversation: null, block: null, state: "done", worked: true, asks: false, ...change });
	worker.set(WORKTREE, [atPrompt()]);
	const head = (digit: number) => void (dispatch.worktrees[0]!.head = HEAD(digit));
	head(1);

	const reviewer = options.reviewer === undefined ? "Claude Code" : options.reviewer;
	const delegated = issueWorker("github", "12");
	await dispatch.parts.saved.change(REPOSITORY, saved => ({
		...saved,
		workers: saved.workers.map(one => ({ ...one, delegated })),
		crewPlan: {
			...noCrewPlan(),
			approved: {
				id: "p", goal: "Ship", rows: [{ id: 1, title: "Parser", brief: "Write it.", issue: { kind: "use", tracker: "github", key: "12" }, agent: "Codex", delegatedBy: "orchestrator" }],
				...(reviewer === null ? {} : { reviewer: { agent: reviewer } }),
			},
		},
	}));

	const followUps = createFollowUpRunner({
		pulls: dispatch.known,
		saved: dispatch.parts.saved,
		get dispatch() { return dispatch.runner; },
		repositories: async () => [REPOSITORY],
		includes: async path => path === REPOSITORY,
		find: dispatch.parts.find,
		sessions: worktree => worker.get(worktree) ?? [],
		type(_session, text, _enter, settled) {
			typed.push(text);
			queueMicrotask(() => settled?.("entered"));
			return { outcome: "typed" };
		},
		asleep: async () => false,
		ready: () => true,
		elsewhere: () => null,
		enabled: async () => true,
		reviewing: async () => state.rounds > 0,
		checkLog: async () => null,
		readAgain: () => {},
		backgroundFetches: async () => true,
		tellStuck: () => {},
		rules: async () => ({ agentSignInKinds: {}, agentFollowUpsOff: state.followUps ? [] : ["codex" as const] }),
		newId: () => `f${ids += 1}`,
		tell: () => {},
	});

	const reviewers = () => dispatch.sessions.filter(session => session.reviewer === true);
	const workerLimits: Pick<WorkerLimitRunner, "handOverTo"> = {
		async handOverTo(_repository, _worktree, to, review) {
			handed.push({ to: to.agent, review });
			if (!state.switchFails) return { outcome: "done" };
			// A switch that closed the old agent and then failed is kept, to be finished from the card.
			if (state.pendingSwitch) {
				await dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, switches: [{ worktree: WORKTREE, history: [], pending: { to, handover: review } }] }));
			}
			return { outcome: "refused", message: "It did not start." };
		},
	};
	const list = (pull: PullRequestState): PullRequestList => ({
		ok: true,
		worktrees: [{ path: WORKTREE, branch: "GH-12", outcome: "found", pullRequest: { number: 7, url: "https://github.com/example/timber/pull/7", title: "Parser", state: pull, checks: { summary: "none", passing: 0, failing: 0, pending: 0, runs: [] } } as never }],
	});
	const parts: ReviewLoopParts = {
		pulls: dispatch.known,
		saved: dispatch.parts.saved,
		dispatch: { review: (repository, worktree) => dispatch.runner.review(repository, worktree) },
		followUps,
		workerLimits,
		repositories: async () => [REPOSITORY],
		includes: async path => path === REPOSITORY,
		find: async repository => lost > 0 ? (lost -= 1, null) : dispatch.parts.find(repository),
		known: dispatch.parts.find,
		clock: { now: () => PLAN_NOW, later(milliseconds, run) {
			const wake: (typeof wakes)[number] = { milliseconds, run };
			wakes.push(wake);
			return () => void (wake.off = true);
		} },
		readPullRequests: async () => {
			dispatch.known.take(REPOSITORY, list("open"), dispatch.parts.clock!.now());
			return list("open");
		},
		preferences: async () => ({ ...await dispatch.parts.preferences(), reviewRounds: state.rounds } as never),
		programOf: dispatch.parts.programOf,
		installed: () => true,
		planFor: async () => state.plan,
		accountFor: () => null,
		orchestrators: () => [],
		sessions: worktree => worker.get(worktree) ?? [],
		reviewers,
		async close(id) {
			dispatch.sessions.splice(dispatch.sessions.findIndex(session => session.id === id), 1);
			dispatch.runner.terminalChanged({ id, session: null });
		},
		async open(request, brief) {
			opened.push({ request, brief });
			const session = { id: `r${opened.length}`, repository: REPOSITORY, path: request.worktree, kind: "agent", reviewer: true, state: { kind: "running" }, status: { state: "working" } } as unknown as TerminalSession;
			dispatch.sessions.push(session);
			return { outcome: "opened", session };
		},
		readReview: async () => ({ ok: true, record: state.review ?? ({ round: null, rounds: [], review: null, decisions: [], problem: null } as unknown as ReviewRecord) }),
		questions: () => [],
		ready: () => true,
		elsewhere: () => null,
		tell: () => {},
		newId: () => `m${ids += 1}`,
	};
	const runner = createReviewLoopRunner(parts);

	const go = async () => {
		await runner.look(REPOSITORY);
		await settle();
	};
	return {
		loseReads: (count: number) => void (lost = count),
		dispatch, runner, followUps, worker, typed, opened, handed, state, head, atPrompt, reviewers, go, wakes,
		places: async () => (await dispatch.state()).taken,
		paused: (on: boolean) => dispatch.parts.saved.change(REPOSITORY, saved => {
			const { paused: _paused, ...plan } = saved.crewPlan!;
			return { ...saved, crewPlan: on ? { ...plan, paused: true as const } : plan };
		}),
		/** The pull request is read, which starts what can start. */
		async pulls(pull: PullRequestState = "open") {
			dispatch.known.take(REPOSITORY, list(pull), dispatch.parts.clock!.now());
			runner.pullRequestsRead(REPOSITORY);
			await settle();
		},
		/** The reviewer publishes the next round, of the commit there now, and ends its turn. */
		async publishes(verdict: VerdictState, findings: ReviewFinding[] = [], commit = dispatch.worktrees[0]!.head!) {
			state.publishes += 1;
			state.review = {
				round: state.publishes, rounds: Array.from({ length: state.publishes }, (_, index) => index + 1), problem: null, decisions: [],
				review: { verdict: { state: verdict, text: "Verdict text." }, target: { commit }, findings },
			} as unknown as ReviewRecord;
			await this.ends();
		},
		/** The reviewer ends a turn. */
		async ends() {
			for (const session of reviewers()) (session as { status: unknown }).status = { state: "done" };
			runner.reviewerTurn(REPOSITORY, WORKTREE, "ready");
			await settle();
		},
		/** The worker takes what it was sent: a turn, with a new commit unless it made none. */
		async fixes(commit: number | null) {
			worker.set(WORKTREE, [atPrompt({ state: "working", block: "busy" })]);
			await go();
			if (commit !== null) head(commit);
			worker.set(WORKTREE, [atPrompt()]);
			await go();
		},
		card: async (): Promise<ReviewLoopCard | undefined> => (await runner.read(REPOSITORY))!.workers.find(one => one.worktree === WORKTREE),
		change: (change: ReviewLoopChange) => runner.change({ repository: REPOSITORY, worktree: WORKTREE, change }),
		record: () => dispatch.saved().reviews?.find(one => one.worktree === WORKTREE),
		queued: () => dispatch.saved().followUps ?? [],
	};
}

describe("the review loop", () => {
	test("points go back to the worker, the next round starts by itself, and a pass ends it", async () => {
		const one = await scene();
		await one.pulls();
		expect(one.opened).toHaveLength(1);
		expect(one.opened[0]!.request).toMatchObject({ worktree: WORKTREE, agent: "Claude Code", reviewer: true });
		expect(one.opened[0]!.brief).toContain("review round 1");
		expect((await one.card())!.words).toBe("Review round 1 of 3: reviewing.");

		await one.publishes("changes", [finding("a"), finding("b", "nit")]);
		expect(one.reviewers()).toEqual([]);
		expect(one.typed).toHaveLength(1);
		expect(one.typed[0]).toContain("Problem a");
		expect(one.typed[0]).not.toContain("Problem b");
		expect(one.typed[0]!.startsWith("Review round 1 from the Timber app.")).toBe(true);
		expect(one.opened).toHaveLength(1);

		await one.fixes(2);
		expect(one.opened).toHaveLength(2);
		expect((await one.card())!.words).toBe("Review round 2 of 3: reviewing.");
		await one.publishes("ready");
		expect((await one.card())!.words).toBe("Review round 2 of 3: passed. Nothing was merged.");
		expect(one.reviewers()).toEqual([]);
		expect(one.typed).toHaveLength(1);
	});

	test("it stops at the limit and says what is still open", async () => {
		const one = await scene({ rounds: 1 });
		await one.pulls();
		await one.publishes("changes", [finding("a", "blocking")]);
		const card = (await one.card())!;
		expect(card.words).toBe("Review round 1 of 1: stopped.");
		expect(card.points).toEqual(["[blocking] src/parser.ts:4 Label a"]);
		expect(card.actions).toEqual(["stronger", "another", "takeover"]);
		expect(card.needsYou).toBe(true);
		expect(one.typed).toEqual([]);
		expect(one.opened).toHaveLength(1);
	});

	test("another round sends the open points back and reviews once more", async () => {
		const one = await scene({ rounds: 1 });
		await one.pulls();
		await one.publishes("changes", [finding("a")]);
		expect(await one.change({ kind: "another" })).toEqual({ outcome: "done" });
		await settle();
		expect(one.typed[0]).toContain("Problem a");
		await one.fixes(2);
		expect((await one.card())!.words).toBe("Review round 2 of 2: reviewing.");
	});

	test("points go back also when 10 messages wait for the worker", async () => {
		const one = await scene({ rounds: 1 });
		await one.pulls();
		await one.publishes("changes", [finding("a")]);
		one.worker.set(WORKTREE, [one.atPrompt({ state: "working", block: "busy" })]);
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, followUps: Array.from({ length: 10 }, (_, index) => ({ id: `w${index}`, worktree: WORKTREE, from: "person" as const, text: "Also this." })),
		}));
		expect(await one.change({ kind: "another" })).toEqual({ outcome: "done" });
		await settle();
		expect(one.queued()).toHaveLength(11);
		expect(one.queued().at(-1)).toMatchObject({ from: "review", text: expect.stringContaining("Problem a") });
		expect(one.record()!.state).toMatchObject({ kind: "fixing", message: one.queued().at(-1)!.id });
	});

	test("a stronger model continues with the open points", async () => {
		const one = await scene({ rounds: 1 });
		await one.pulls();
		await one.publishes("changes", [finding("a")]);
		expect(await one.change({ kind: "stronger", agent: "Claude Code", model: "opus" })).toEqual({ outcome: "done" });
		expect(one.handed).toEqual([{ to: "Claude Code", review: expect.stringContaining("Problem a") }]);
		expect(one.record()!.state.kind).toBe("fixing");
	});

	test("a worker that ends its turn with no new commit stops the loop", async () => {
		const one = await scene();
		await one.pulls();
		await one.publishes("changes", [finding("a")]);
		await one.fixes(null);
		expect((await one.card())!.notes).toEqual(["The worker ended its turn without a new commit. Still open:"]);
		expect(one.opened).toHaveLength(1);
	});

	test("a verdict with nothing to fix that does not pass stops and shows it", async () => {
		const one = await scene();
		await one.pulls();
		await one.publishes("blocked");
		expect((await one.card())!.notes).toEqual(["The verdict is \"blocked\" with no point to fix: Verdict text."]);
		expect(one.typed).toEqual([]);
	});

	test("removing the waiting points stops the loop", async () => {
		const one = await scene();
		await one.pulls();
		one.worker.set(WORKTREE, [one.atPrompt({ block: "busy", state: "working" })]);
		await one.publishes("changes", [finding("a")]);
		expect(one.queued()).toHaveLength(1);
		await one.followUps.change({ repository: REPOSITORY, change: { kind: "remove", id: one.queued()[0]!.id } });
		await one.go();
		expect((await one.card())!.notes).toEqual(["The message with the points was removed. Still open:"]);
	});

	test("Pause starts no reviewer", async () => {
		const one = await scene();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, crewPlan: { ...saved.crewPlan!, paused: true } }));
		await one.pulls();
		expect(one.opened).toEqual([]);
		expect((await one.card())!.notes).toEqual(["The orchestrator is paused, so no review starts."]);
	});

	test("a reviewer that ends a turn with no review waits for the person, and a later one goes on", async () => {
		const one = await scene();
		await one.pulls();
		await one.ends();
		const card = (await one.card())!;
		expect(card.needsYou).toBe(true);
		expect(card.actions).toEqual(["takeover"]);
		expect(card.reviewer).toBe("r1");
		await one.publishes("caveats");
		expect((await one.card())!.words).toContain("passed");
	});

	test("taking over closes the reviewer", async () => {
		const one = await scene();
		await one.pulls();
		await one.ends();
		expect(await one.change({ kind: "takeover" })).toEqual({ outcome: "done" });
		expect(one.reviewers()).toEqual([]);
		await one.go();
		expect(one.opened).toHaveLength(1);
	});

	test("a review of a commit made after the reviewer started counts", async () => {
		const one = await scene();
		await one.pulls();
		one.head(2);
		await one.publishes("ready");
		expect((await one.card())!.words).toContain("passed");
	});

	test("a reviewer lost with a quit is read first, then started again", async () => {
		const one = await scene();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, reviews: [{ worktree: WORKTREE, rounds: 0, extra: 0, points: [], state: { kind: "reviewing", session: "lost", baseline: 0, commit: HEAD(1) } }],
		}));
		await one.pulls();
		await one.go();
		expect(one.opened).toHaveLength(1);
	});

	test("a reviewer that is not there any more starts nothing and says why", async () => {
		const one = await scene({ reviewer: "Gone" });
		await one.pulls();
		expect(one.opened).toEqual([]);
		const card = (await one.card())!;
		expect(card.notes).toEqual(["There is no agent named Gone in Settings, Agents."]);
		expect(card.actions).toEqual(["retry", "takeover"]);
	});

	test("a plan approved with no reviewer, and the loop turned off, start nothing", async () => {
		const old = await scene({ reviewer: null });
		await old.pulls();
		const off = await scene({ rounds: 0 });
		await off.pulls();
		expect([old.opened, off.opened, await old.card(), await off.card()]).toEqual([[], [], undefined, undefined]);
	});

	test("a reviewer takes one of the workers at once", async () => {
		const one = await scene({ limit: 1 });
		// The worker with a pull request gave its place up, and another took it.
		await one.dispatch.pulls({ "12": "open" });
		await one.dispatch.dispatch(issue("13"));
		await settle();
		await one.pulls();
		expect(one.opened).toEqual([]);
		expect((await one.card())!.notes).toEqual(["Waiting for a free place (Workers at once)."]);
		one.dispatch.endAgent("13");
		await settle();
		await one.go();
		expect(one.opened).toHaveLength(1);
		expect(await one.dispatch.runner.review(REPOSITORY, pathOf("13"))).toBeNull();
	});

	test("a merged pull request ends the loop and closes the reviewer", async () => {
		const one = await scene();
		await one.pulls();
		await one.pulls("merged");
		expect(one.reviewers()).toEqual([]);
		expect(one.record()).toBeUndefined();
	});

	test("paused between rounds, the points wait and no round starts, and both go on after", async () => {
		const one = await scene();
		await one.pulls();
		await one.paused(true);
		await one.publishes("changes", [finding("a")]);
		expect([one.typed, one.queued().length, one.reviewers()]).toEqual([[], 1, []]);
		await one.paused(false);
		await one.followUps.look(REPOSITORY);
		await settle();
		expect(one.typed).toHaveLength(1);
		await one.paused(true);
		await one.fixes(2);
		expect(one.opened).toHaveLength(1);
		expect((await one.card())!.notes).toEqual(["The orchestrator is paused, so no review starts."]);
		await one.paused(false);
		await one.go();
		expect(one.opened).toHaveLength(2);
	});

	test("the reviewer holds the place a queued issue waits for, and Take over frees it", async () => {
		const one = await scene({ limit: 1 });
		one.dispatch.read({ ok: true, worktrees: [{ path: WORKTREE, branch: "GH-12", outcome: "found", pullRequest: { state: "open" } as never }] });
		await settle();
		await one.pulls();
		await one.dispatch.dispatch(issue("13"));
		await settle();
		expect(one.opened).toHaveLength(1);
		expect(one.dispatch.saved().queue).toHaveLength(1);
		await one.ends();
		expect(await one.change({ kind: "takeover" })).toEqual({ outcome: "done" });
		await settle();
		expect(one.dispatch.saved().queue).toEqual([]);
	});

	test("a lookup that failed keeps the pull request, so the next round still starts (issue 1398)", async () => {
		const one = await scene();
		await one.paused(true);
		await one.pulls();
		one.dispatch.read({ ok: true, worktrees: [{ path: WORKTREE, branch: "GH-12", outcome: "failed", reason: "offline", diagnostic: "offline" }] });
		one.runner.pullRequestsRead(REPOSITORY);
		await settle();
		await one.paused(false);
		await one.go();
		expect(one.opened).toHaveLength(1);
	});

	test("a turn too short to be seen at work still counts", async () => {
		const one = await scene();
		await one.pulls();
		await one.publishes("changes", [finding("a")]);
		one.runner.turn(REPOSITORY, WORKTREE, "working");
		one.runner.turn(REPOSITORY, WORKTREE, "ready");
		await settle();
		expect((await one.card())!.notes).toEqual(["The worker ended its turn without a new commit. Still open:"]);
	});

	test("fixes made with no round left are said not to be reviewed", async () => {
		const one = await scene();
		await one.pulls();
		await one.publishes("changes", [finding("a")]);
		one.state.rounds = 1;
		await one.fixes(2);
		expect((await one.card())!.notes).toEqual(["The rounds ran out. Still open:", "The branch has commits newer than this review."]);
	});

	test("a review that waits for a plan limit looks again by itself", async () => {
		const one = await scene();
		one.state.plan = planRead("claude", 100, { hours: 2 });
		await one.pulls();
		expect(one.opened).toEqual([]);
		expect((await one.card())!.notes[0]).toContain("limit to reset.");
		expect(one.wakes.at(-1)!.milliseconds).toBe(5 * 60_000);
		one.state.plan = null;
		one.wakes.at(-1)!.run();
		await settle();
		expect(one.opened).toHaveLength(1);
	});

	test("a removed repository's waiting review is called off (issue 1407)", async () => {
		const one = await scene();
		one.state.plan = planRead("claude", 100, { hours: 2 });
		await one.pulls();
		expect(one.wakes.at(-1)!.off).toBeUndefined();
		one.runner.forget(REPOSITORY);
		await settle();
		expect(one.wakes.at(-1)!.off).toBe(true);
	});

	test.each([
		["cleared", (saved: SavedDispatches) => ({ ...saved, crewPlan: noCrewPlan() })],
		["replaced", (saved: SavedDispatches) => ({ ...saved, crewPlan: { ...noCrewPlan(), approved: { id: "q", goal: "", rows: [], reviewer: { agent: "Codex" } } } })],
	])("a plan %s during a review closes the reviewer and drops the loop", async (_name, without) => {
		const one = await scene();
		await one.pulls();
		await one.dispatch.parts.saved.change(REPOSITORY, without);
		await one.go();
		expect([one.reviewers(), one.record(), await one.places()]).toEqual([[], undefined, 0]);
	});

	test("turned off during a review, the reviewer is closed, and the round starts again once on", async () => {
		const one = await scene();
		await one.pulls();
		one.state.rounds = 0;
		await one.go();
		expect([one.reviewers(), one.record()!.state]).toEqual([[], { kind: "waiting" }]);
		one.state.rounds = 3;
		await one.go();
		expect(one.opened).toHaveLength(2);
	});

	test.each([["rounds", 0], ["followUps", false]] as const)("points waiting are not typed by themselves with %s off", async (setting, value) => {
		const one = await scene();
		await one.pulls();
		one.worker.set(WORKTREE, [one.atPrompt({ block: "busy", state: "working" })]);
		await one.publishes("changes", [finding("a")]);
		Object.assign(one.state, { [setting]: value });
		one.worker.set(WORKTREE, [one.atPrompt()]);
		await one.followUps.look(REPOSITORY);
		await settle();
		expect([one.typed, one.queued().length]).toEqual([[], 1]);
	});

	test("the orchestrator's message waits while a review runs", async () => {
		const one = await scene();
		await one.pulls();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, followUps: [{ id: "o", worktree: WORKTREE, from: "orchestrator", text: "Also this." }] }));
		await one.followUps.look(REPOSITORY);
		await settle();
		expect(one.typed).toEqual([]);
		expect((await one.followUps.read(REPOSITORY))!.followUps[0]!.reason).toContain("review");
	});

	test("a failing check's message waits while a review runs", async () => {
		const one = await scene();
		await one.pulls();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, followUps: [{ id: "c", worktree: WORKTREE, from: "checks", text: "A check failed.", check: { pull: 7, commit: "abcdef1", names: ["test"] } }] }));
		await one.followUps.look(REPOSITORY);
		await settle();
		expect(one.typed).toEqual([]);
		expect((await one.followUps.read(REPOSITORY))!.followUps[0]!.reason).toContain("review");
	});

	test("more than one new round holds the points for Send", async () => {
		const one = await scene();
		await one.pulls();
		one.state.publishes += 1;
		await one.publishes("changes", [finding("a")]);
		expect(one.typed).toEqual([]);
		expect(one.queued()[0]!.held).toBe(true);
	});

	test("a restart finds the round already published", async () => {
		const one = await scene();
		await one.pulls();
		await one.publishes("ready");
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, reviews: [{ worktree: WORKTREE, rounds: 0, extra: 0, points: [], state: { kind: "reviewing", session: "lost", baseline: 0, commit: HEAD(1) } }],
		}));
		await one.go();
		expect((await one.card())!.words).toContain("passed");
		expect(one.opened).toHaveLength(1);
	});

	test("a restart while the worker fixes goes on once it committed", async () => {
		const one = await scene();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, reviews: [{ worktree: WORKTREE, rounds: 1, extra: 0, points: [], state: { kind: "fixing", commit: HEAD(1) } }],
		}));
		await one.pulls();
		expect(one.opened).toEqual([]);
		one.head(2);
		await one.go();
		expect(one.opened).toHaveLength(1);
	});

	test.each([[true, "fixing"], [false, "stopped"]])("a switch that fails, kept to finish: %s, leaves the loop %s", async (pending, kind) => {
		const one = await scene({ rounds: 1 });
		await one.pulls();
		await one.publishes("changes", [finding("a")]);
		Object.assign(one.state, { switchFails: true, pendingSwitch: pending });
		expect(await one.change({ kind: "stronger", agent: "Claude Code" })).toEqual({ outcome: "refused", message: "It did not start." });
		expect(one.record()!.state.kind).toBe(kind as never);
	});

	test("a repository that cannot be read once is read again, and the finished turn is not lost", async () => {
		const one = await scene();
		await one.pulls();
		one.loseReads(1);
		await one.publishes("ready");
		await one.go();
		expect((await one.card())!.words).toContain("passed");
		expect(one.reviewers()).toEqual([]);
	});

	test("an attempt of a race is reviewed only once the person picked it", async () => {
		const one = await scene();
		const attempt = async (kept: boolean) => one.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, workers: saved.workers.map(worker => ({ ...worker, attempt: { arena: "GH-12", label: "a", ...(kept ? { kept: true } : {}) } as never })),
		}));
		await attempt(false);
		await one.pulls();
		expect([one.opened, await one.card()]).toEqual([[], undefined]);
		await attempt(true);
		await one.go();
		expect(one.opened).toHaveLength(1);
	});

	test("a commit after a pass is said not to be reviewed", async () => {
		const one = await scene();
		await one.pulls();
		await one.publishes("ready");
		expect((await one.card())!.notes).toEqual([]);
		one.head(2);
		expect((await one.card())!.notes).toEqual(["The branch has commits newer than this review."]);
	});
});
