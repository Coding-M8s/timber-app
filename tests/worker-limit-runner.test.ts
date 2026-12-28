import type { PullRequestList } from "../src/shared/pull-requests";
import { describe, expect, test } from "bun:test";
import type { CrewQuestion } from "../src/shared/crew";
import { issueWorker, noCrewPlan } from "../src/shared/crew-plan";
import type { FollowUpSession } from "../src/shared/follow-up";
import { createFollowUpRunner } from "../src/shared/follow-up-runner";
import type { OpenTerminalRequest } from "../src/shared/terminal";
import type { WorkerLimit, WorkerLimitChange, WorkerLimitList } from "../src/shared/worker-limit";
import { RECHECK_MILLISECONDS } from "../src/shared/runner-cycle";
import { type WorkerLimitParts, createWorkerLimitRunner } from "../src/shared/worker-limit-runner";
import { PLAN_NOW, REPOSITORY, issue, pathOf, planRead, settle, setUp } from "./support/dispatch-scene";

const WORKTREE = pathOf("12");

const agentAt = (name: string, change: Partial<FollowUpSession> = {}): FollowUpSession => ({
	id: `id ${name}`, agent: name === "Codex" ? "codex" : "claude", name, conversation: null, block: null, state: "error", worked: true, asks: false, ...change,
});

/** Dispatch with one worker on issue 12, whose agent is Codex, over sessions and plan limits a test drives. */
async function scene() {
	const dispatch = setUp({ limit: 3 });
	const running = new Map<string, FollowUpSession[]>();
	const opened: { request: OpenTerminalRequest; brief: string }[] = [];
	const closed: string[] = [];
	const told: WorkerLimitList[] = [];
	const questions: CrewQuestion[] = [];
	const state = { reviewer: false, asleep: false, typed: false, ready: true, elsewhere: null as string | null, openFails: null as string | null };
	/** What the pull request read answers for the worktree, and what happens while the reports are saved. */
	const pull = { outcome: "none" as "none" | "failed" };
	const hooks = { saving: () => {} };
	const plans = new Map<string, ReturnType<typeof planRead>>();
	const asked: string[] = [];
	let ids = 0;
	await dispatch.dispatch(issue("12"));
	await settle();
	running.set(WORKTREE, [agentAt("Codex")]);

	const followUps = createFollowUpRunner({
		pulls: dispatch.known,
		saved: dispatch.parts.saved,
		get dispatch() { return dispatch.runner; },
		repositories: async () => [REPOSITORY],
		includes: async path => path === REPOSITORY,
		find: dispatch.parts.find,
		sessions: worktree => running.get(worktree) ?? [],
		type: () => ({ outcome: "waits", block: "gone" }),
		asleep: async () => state.asleep,
		ready: () => true,
		elsewhere: () => null,
		enabled: async () => true,
		reviewing: async () => true,
		rules: async () => ({ agentSignInKinds: {}, agentFollowUpsOff: [] }),
		newId: () => `f${ids += 1}`,
		tell: () => {},
		clock: { now: () => PLAN_NOW, later: () => () => {} },
		checkLog: async () => null,
		readAgain: () => {},
		backgroundFetches: async () => true,
		tellStuck: () => {},
	});

	const parts: WorkerLimitParts = {
		pulls: dispatch.known,
		saved: dispatch.parts.saved,
		dispatch: { takeOver: (repository, worktree) => dispatch.runner.takeOver(repository, worktree) },
		followUps,
		repositories: async () => [REPOSITORY],
		includes: async path => path === REPOSITORY,
		find: dispatch.parts.find,
		known: dispatch.parts.find,
		readPullRequests: async () => {
			const list: PullRequestList = {
				ok: true,
				worktrees: [pull.outcome === "none" ? { path: WORKTREE, branch: "GH-12", outcome: "none" } : { path: WORKTREE, branch: "GH-12", outcome: "failed", reason: "offline", diagnostic: "offline" }],
			};
			dispatch.known.take(REPOSITORY, list, dispatch.parts.clock!.now());
			return list;
		},
		preferences: dispatch.parts.preferences,
		programOf: dispatch.parts.programOf,
		installed: () => true,
		async planFor(row) {
			asked.push(row.name);
			return plans.get(row.name) ?? null;
		},
		accountFor: row => row.command.split(" ")[0]!,
		orchestrators: () => [],
		sessions: worktree => running.get(worktree) ?? [],
		typedAgent: () => state.typed,
		reviewerIn: () => state.reviewer,
		asleep: async () => state.asleep,
		async close(id) {
			closed.push(id);
			for (const [worktree, sessions] of running) running.set(worktree, sessions.filter(session => session.id !== id));
		},
		async open(request, brief) {
			opened.push({ request, brief });
			if (state.openFails !== null) return { outcome: "failed", message: state.openFails };
			running.set(request.worktree, [agentAt(request.agent!, { state: "working" })]);
			return { outcome: "opened", session: {} as never };
		},
		questions: () => questions,
		changes: async () => ({ commits: ["abc1234 Add the parser"], committed: ["src/parser.ts"], uncommitted: ["notes.md"] }),
		reportsSaved: async () => hooks.saving(),
		workflows: async () => dispatch.workflows.list,
		ready: () => state.ready,
		elsewhere: () => state.elsewhere,
		tell: list => void told.push(list),
		clock: dispatch.parts.clock!,
	};
	const runner = createWorkerLimitRunner(parts);
	const card = async (): Promise<WorkerLimit | undefined> => (await runner.read(REPOSITORY))!.workers.find(worker => worker.worktree === WORKTREE);
	return {
		dispatch, running, opened, closed, told, questions, state, plans, asked, runner, card, parts, followUps, pull, hooks,
		change: (change: WorkerLimitChange, worktree = WORKTREE) => runner.change({ repository: REPOSITORY, worktree, change }),
		/** Codex's 5-hour window is used up, and resets in two hours unless said otherwise. */
		usedUp: (name = "Codex", hours: number | null = 2) => plans.set(name, planRead(name === "Codex" ? "codex" : "claude", 100, { hours })),
		worker: () => dispatch.saved().workers.find(worker => worker.worktree === WORKTREE)!,
		record: () => dispatch.saved().switches?.find(record => record.worktree === WORKTREE),
		failures: async () => (await dispatch.state()).failures,
		/** The worker is a task of an approved plan, which names Claude Code to take over. */
		async planned() {
			const delegated = issueWorker("github", "12");
			await dispatch.parts.saved.change(REPOSITORY, saved => ({
				...saved,
				workers: saved.workers.map(worker => ({ ...worker, delegated })),
				crewPlan: {
					...noCrewPlan(),
					approved: { id: "p", goal: "Ship", rows: [{ id: 1, title: "Parser", brief: "Write it.", issue: { kind: "use", tracker: "github", key: "12" }, agent: "Codex", fallback: { agent: "Claude Code" }, delegatedBy: "orchestrator" }] },
				},
			}));
		},
	};
}

describe("a worker stopped at its plan limit", () => {
	test("one racing is offered no takeover, and one kept from a race is", async () => {
		const one = await scene();
		one.usedUp();
		// An arena's session runs no saved agent, so it has no name.
		one.running.set(WORKTREE, [{ ...agentAt("Codex"), name: null }]);
		const attempt = async (kept: boolean) => one.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, workers: saved.workers.map(worker => ({ ...worker, attempt: { arena: "gh-12", label: "codex-1", ...(kept ? { kept: true as const } : {}) } })),
		}));
		await attempt(false);
		expect((await one.card())!.stopped).toMatchObject({ offers: [], noOffer: "It is racing: no other agent takes over an attempt. Pick a winner first." });
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toMatchObject({ outcome: "refused" });
		expect(one.closed).toEqual([]);
		await attempt(true);
		expect((await one.card())!.stopped).toMatchObject({ offers: [{ agent: "Claude Code" }] });
	});

	test("its plan is read only once its agent stopped", async () => {
		const one = await scene();
		one.usedUp();
		one.running.set(WORKTREE, [agentAt("Codex", { state: "working" })]);
		expect(await one.card()).toBeUndefined();
		expect(one.asked).toEqual([]);
	});

	test("the card says when the limit resets, who can take over, and what waiting sends", async () => {
		const one = await scene();
		one.usedUp();
		expect((await one.card())!.stopped).toEqual({
			agent: "Codex", why: "Codex's 5-hour limit is used up.", resetsAt: new Date(PLAN_NOW + 2 * 3_600_000).toISOString(),
			offers: [{ agent: "Claude Code", command: "claude" }],
			wait: { session: "id Codex", message: "Your plan limit has reset. Continue the task from where you stopped." },
		});
	});

	test("a limit with no reset time offers no wait, and says so", async () => {
		const one = await scene();
		one.usedUp("Codex", null);
		const { stopped } = (await one.card())!;
		expect(stopped!.wait).toBeUndefined();
		expect(stopped!.noWait).toBeDefined();
	});

	test("switching closes the old agent, starts the other with the work so far, and keeps who worked", async () => {
		const one = await scene();
		one.usedUp();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, workers: saved.workers.map(worker => ({ ...worker, report: "Parser half done." })) }));
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "done" });
		expect(one.closed).toEqual(["id Codex"]);
		expect(one.opened.map(each => [each.request.worktree, each.request.agent])).toEqual([[WORKTREE, "Claude Code"]]);
		for (const part of ["Codex", "Parser half done.", "abc1234 Add the parser", "src/parser.ts", "notes.md"]) expect(one.opened[0]!.brief).toContain(part);
		expect(one.worker()).toMatchObject({ agent: "Claude Code", place: true });
		expect(one.worker().report).toBeUndefined();
		expect(one.record()!.history.map(each => [each.agent, each.provider])).toEqual([["Codex", "openai"], ["Claude Code", "anthropic"]]);
		expect(one.record()!.pending).toBeUndefined();
		expect((await one.card())!.worked).toEqual(["Codex", "Claude Code"]);
	});

	test("a start that fails is said on the card and by Dispatch, and can be tried again or dismissed", async () => {
		const one = await scene();
		one.usedUp();
		one.state.openFails = "claude: command not found";
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "refused", message: "claude: command not found" });
		expect((await one.card())!.unfinished).toEqual({ to: "Claude Code", why: "claude: command not found", offers: [{ agent: "Claude Code", command: "claude" }] });
		expect(await one.failures()).toMatchObject([{ kind: "agent", message: "claude: command not found" }]);
		expect(one.worker()?.place).toBeUndefined();

		one.state.openFails = null;
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "done" });
		expect(one.opened[1]!.brief).toBe(one.opened[0]!.brief);
		expect(one.record()!.history.map(each => each.agent)).toEqual(["Codex", "Claude Code"]);
	});

	test("a switch cut short by a quit is offered again, and never starts by itself", async () => {
		const one = await scene();
		one.usedUp();
		one.parts.open = () => new Promise(() => {});
		void one.change({ kind: "switch", agent: "Claude Code" });
		await settle();
		expect(one.record()!.pending!.to).toEqual({ agent: "Claude Code" });

		// The app opens again: nothing runs there, and what was saved says a switch began.
		const after = createWorkerLimitRunner({ ...one.parts, open: async () => { throw new Error("Started by itself."); } });
		after.lookAll();
		await settle();
		const left = (await after.read(REPOSITORY))!.workers[0]!.unfinished!;
		expect(left.why).toBe("The app closed before it started.");
		expect(left.offers.map(offer => offer.agent)).toEqual(["Claude Code"]);

		expect(await after.change({ repository: REPOSITORY, worktree: WORKTREE, change: { kind: "dismiss" } })).toEqual({ outcome: "done" });
		expect(one.record()).toBeUndefined();
	});

	test("waiting queues the message for after the reset, and a switch drops it", async () => {
		const one = await scene();
		one.usedUp();
		expect(await one.change({ kind: "wait" })).toEqual({ outcome: "done" });
		expect(one.dispatch.saved().followUps).toMatchObject([{ worktree: WORKTREE, notBefore: new Date(PLAN_NOW + 2 * 3_600_000).toISOString() }]);
		expect((await one.card())!.stopped!.wait!.waiting).toBe(true);
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "done" });
		expect(one.dispatch.saved().followUps ?? []).toEqual([]);
	});

	test("an agent that goes on before the reset is told nothing", async () => {
		const one = await scene();
		one.usedUp();
		await one.change({ kind: "wait" });
		one.running.set(WORKTREE, [agentAt("Codex", { state: "working" })]);
		one.runner.turn(REPOSITORY, WORKTREE, "working");
		await settle();
		expect(one.dispatch.saved().followUps ?? []).toEqual([]);
	});

	test("a second account of a provider the worker used is not offered", async () => {
		const one = await scene();
		one.dispatch.agents.push({ name: "Codex Two", command: "env CODEX_HOME=/other codex" });
		one.usedUp();
		expect((await one.card())!.stopped!.offers.map(offer => offer.agent)).toEqual(["Claude Code"]);
		expect(await one.change({ kind: "switch", agent: "Codex Two" })).toMatchObject({ outcome: "refused" });
		expect(one.closed).toEqual([]);
	});

	test("an agent whose own limit is used up is not offered", async () => {
		const one = await scene();
		one.usedUp();
		one.usedUp("Claude Code");
		const { stopped } = (await one.card())!;
		expect(stopped!.offers).toEqual([]);
		expect(stopped!.noOffer).toBe("No other saved agent can take over now.");
	});

	test("an agent started there while the old one was closed keeps the new one from starting", async () => {
		const one = await scene();
		one.usedUp();
		one.hooks.saving = () => void one.running.set(WORKTREE, [agentAt("Claude Code", { id: "by hand", state: "working" })]);
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "refused", message: "An agent was started there meanwhile." });
		expect(one.opened).toEqual([]);
		expect(one.closed).toEqual(["id Codex"]);
	});

	test("an agent that went on while the switch was made ready is not closed", async () => {
		const one = await scene();
		one.usedUp();
		one.parts.changes = async () => {
			one.running.set(WORKTREE, [agentAt("Codex", { state: "working" })]);
			return { commits: [], committed: [], uncommitted: [] };
		};
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toMatchObject({ outcome: "refused" });
		expect(one.closed).toEqual([]);
		expect(one.opened).toEqual([]);
		expect(one.record()).toBeUndefined();
		expect(one.worker().place).toBe(true);
	});

	test("with a second agent in the worktree nothing is offered or closed", async () => {
		const one = await scene();
		one.usedUp();
		one.running.set(WORKTREE, [agentAt("Codex"), agentAt("Claude Code", { state: "working" })]);
		expect((await one.card())!.stopped).toMatchObject({ offers: [], noOffer: "Another agent runs in this worktree too. End it first." });
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toMatchObject({ outcome: "refused" });
		expect(one.closed).toEqual([]);
	});

	test("the report its agent wrote just before it was closed goes to the next one", async () => {
		const one = await scene();
		one.usedUp();
		one.hooks.saving = () => void one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, workers: saved.workers.map(worker => ({ ...worker, report: "Written at the last moment." })) }));
		await one.change({ kind: "switch", agent: "Claude Code" });
		expect(one.opened[0]!.brief).toContain("Written at the last moment.");
		expect((await one.card())!.handover).toBe(one.opened[0]!.brief);
	});

	test("with no free place nothing is closed", async () => {
		const one = await scene();
		one.usedUp();
		one.parts.dispatch.takeOver = async () => null;
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toMatchObject({ outcome: "refused" });
		expect(one.closed).toEqual([]);
		expect(one.record()).toBeUndefined();
	});

	test("an error after the old agent is closed frees the place", async () => {
		const one = await scene();
		one.usedUp();
		one.parts.reportsSaved = async () => {
			throw new Error("The disk is full.");
		};
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "refused", message: "The disk is full." });
		expect(one.closed).toEqual(["id Codex"]);
		expect(one.worker().place).toBeUndefined();
	});

	test("an error before the old agent is closed leaves the worker as it was", async () => {
		const one = await scene();
		one.usedUp();
		one.followUps.dropWaits = async () => {
			throw new Error("The disk is full.");
		};
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "refused", message: "The disk is full." });
		expect(one.closed).toEqual([]);
		expect(one.worker().place).toBe(true);
		expect(one.record()).toBeUndefined();
	});

	test("trying a switch that did not finish again drops the waits first, and keeps it where they cannot be dropped", async () => {
		const one = await scene();
		one.usedUp();
		one.state.openFails = "claude: command not found";
		await one.change({ kind: "switch", agent: "Claude Code" });
		const left = one.record();
		one.state.openFails = null;
		const drop = one.followUps.dropWaits;
		let asked = 0;
		one.followUps.dropWaits = async () => {
			asked += 1;
			throw new Error("The disk is full.");
		};
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "refused", message: "The disk is full." });
		expect(asked).toBe(1);
		expect(one.opened).toHaveLength(1);
		expect(one.record()).toEqual(left!);
		one.followUps.dropWaits = drop;
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "done" });
	});

	test("a switch that cannot be saved closes nothing and leaves the worker's place", async () => {
		const one = await scene();
		one.usedUp();
		one.parts.saved = {
			...one.parts.saved,
			change: async () => {
				throw new Error("The disk is full.");
			},
		};
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toEqual({ outcome: "refused", message: "The switch could not be saved (The disk is full.)." });
		expect(one.closed).toEqual([]);
		expect(one.opened).toEqual([]);
		expect(one.worker().place).toBe(true);
	});

	test("with nothing kept back of each plan, one with nothing left is still not offered", async () => {
		const one = await scene();
		one.usedUp();
		one.usedUp("Claude Code");
		one.dispatch.amounts.floor = 0;
		expect((await one.card())!.stopped!.offers).toEqual([]);
	});

	test("the orchestrator's plan keeps its reserve", async () => {
		const one = await scene();
		one.usedUp();
		one.plans.set("Claude Code", planRead("claude", 85));
		expect((await one.card())!.stopped!.offers).toHaveLength(1);
		one.parts.orchestrators = () => ["Claude Code"];
		expect((await one.card())!.stopped!.offers).toEqual([]);
	});

	test.each([
		["merged", undefined],
		["closed", undefined],
		["open", "stopped"],
	] as const)("with its pull request %s", async (pull, shown) => {
		const one = await scene();
		one.usedUp();
		one.dispatch.read({ ok: true, worktrees: [{ path: WORKTREE, branch: "GH-12", outcome: "found", pullRequest: { state: pull } as never }] });
		one.runner.pullRequestsRead(REPOSITORY);
		await settle();
		expect((await one.card())?.stopped === undefined ? undefined : "stopped").toBe(shown);
	});

	test("a merged pull request still counts after a lookup that failed (issue 1398)", async () => {
		const one = await scene();
		one.usedUp();
		one.dispatch.read({ ok: true, worktrees: [{ path: WORKTREE, branch: "GH-12", outcome: "found", pullRequest: { state: "merged", checks: { runs: [] } } as never }] });
		one.dispatch.read({ ok: true, worktrees: [{ path: WORKTREE, branch: "GH-12", outcome: "failed", reason: "offline", diagnostic: "offline" }] });
		one.runner.pullRequestsRead(REPOSITORY);
		await settle();
		expect((await one.card())?.stopped).toBeUndefined();
	});

	test("a reset weeks away is looked at again within 5 minutes", async () => {
		const one = await scene();
		one.usedUp("Codex", 30 * 24);
		await one.runner.look(REPOSITORY);
		expect(Math.max(...one.dispatch.timers())).toBeLessThanOrEqual(RECHECK_MILLISECONDS);
		const looked: string[] = [];
		one.followUps.look = async () => void looked.push("follow-ups");
		one.parts.includes = async () => (looked.push("limits"), true);
		one.dispatch.pass(RECHECK_MILLISECONDS);
		await settle();
		expect(looked.slice(0, 2)).toEqual(["follow-ups", "limits"]);
	});

	test("a removed repository is not looked at again, and is told anew once back (issue 1407)", async () => {
		const one = await scene();
		one.usedUp();
		await one.runner.look(REPOSITORY);
		const told = one.told.length;
		expect(one.dispatch.timers()).not.toEqual([]);
		one.runner.forget(REPOSITORY);
		await settle();
		expect(one.dispatch.timers()).toEqual([]);
		await one.runner.look(REPOSITORY);
		expect(one.told).toHaveLength(told + 1);
	});

	test("an agent started by hand after a switch that did not finish ends it, and counts where it is the one meant", async () => {
		const one = await scene();
		one.usedUp();
		one.state.openFails = "Not found.";
		await one.change({ kind: "switch", agent: "Claude Code" });
		one.running.set(WORKTREE, [agentAt("Claude Code", { state: "working" })]);
		await one.runner.look(REPOSITORY);
		expect(one.record()).toMatchObject({ history: [{ agent: "Codex" }, { agent: "Claude Code" }] });
		expect(one.record()!.pending).toBeUndefined();
		one.running.set(WORKTREE, []);
		expect((await one.card())!.unfinished).toBeUndefined();
	});

	test.each([
		["an agent sleeps there", { asleep: true }],
		["an agent typed into a terminal runs there", { typed: true }],
		["another copy of the app holds the queue", { elsewhere: "Another copy runs it." }],
	])("nothing is closed while %s", async (_, change) => {
		const one = await scene();
		one.usedUp();
		Object.assign(one.state, change);
		expect(await one.change({ kind: "switch", agent: "Claude Code" })).toMatchObject({ outcome: "refused" });
		expect(one.closed).toEqual([]);
	});
});

describe("an approved plan that names who takes over", () => {
	test("switches by itself once the agent says it failed", async () => {
		const one = await scene();
		await one.planned();
		one.usedUp();
		await one.runner.look(REPOSITORY);
		expect(one.opened.map(each => each.request.agent)).toEqual(["Claude Code"]);
		expect(one.opened[0]!.brief).toContain("report.md");
		await one.runner.look(REPOSITORY);
		expect(one.opened).toHaveLength(1);
	});

	test.each([
		["the agent stopped without saying it failed", { state: "idle" as const }],
		["it shows a question", { state: "blocked" as const, asks: true }],
	])("asks first where %s", async (_, change) => {
		const one = await scene();
		await one.planned();
		one.usedUp();
		one.running.set(WORKTREE, [agentAt("Codex", change)]);
		await one.runner.look(REPOSITORY);
		expect(one.opened).toEqual([]);
		expect((await one.card())!.stopped!.asksFirst).toBeDefined();
	});

	test("asks first while a question to the orchestrator has no answer", async () => {
		const one = await scene();
		await one.planned();
		one.usedUp();
		one.questions.push({ path: WORKTREE, text: "Which port?" } as CrewQuestion);
		await one.runner.look(REPOSITORY);
		expect(one.opened).toEqual([]);
		expect((await one.card())!.stopped!.asksFirst).toBe("A question of its waits for an answer.");
	});

	test("asks first where its pull request cannot be read, and says so", async () => {
		const one = await scene();
		await one.planned();
		one.usedUp();
		one.pull.outcome = "failed";
		await one.runner.look(REPOSITORY);
		expect(one.opened).toEqual([]);
		expect((await one.card())!.stopped!.asksFirst).toBe("Timber could not read whether it has a pull request.");
	});

	test("says why it could not switch, and tries again only later", async () => {
		const one = await scene();
		await one.planned();
		one.usedUp();
		let asks = 0;
		one.parts.dispatch.takeOver = async () => {
			asks += 1;
			return null;
		};
		await one.runner.look(REPOSITORY);
		await one.runner.look(REPOSITORY);
		expect(asks).toBe(1);
		expect((await one.card())!.stopped!.asksFirst).toContain("no free place");
		one.dispatch.pass(RECHECK_MILLISECONDS);
		await settle();
		expect(asks).toBe(2);
	});

	test("starts nothing while the orchestrator is paused", async () => {
		const one = await scene();
		await one.planned();
		one.usedUp();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, crewPlan: { ...saved.crewPlan!, paused: true } }));
		await one.runner.look(REPOSITORY);
		expect(one.opened).toEqual([]);
	});
});

describe("a stronger model for a worker a review did not pass", () => {
	const review = "1. [issue] src/parser.ts Still open";

	test("the same agent goes on with another model in the same worktree, with no limit", async () => {
		const one = await scene();
		expect(await one.runner.handOverTo(REPOSITORY, WORKTREE, { agent: "Codex", model: "stronger" }, review)).toEqual({ outcome: "done" });
		expect(one.closed).toEqual(["id Codex"]);
		expect(one.opened).toHaveLength(1);
		expect(one.opened[0]!.request).toMatchObject({ worktree: WORKTREE, agent: "Codex", model: "stronger" });
		expect(one.opened[0]!.brief).toContain("whose changes a review did not pass");
		expect(one.opened[0]!.brief).toContain(review);
		expect(one.record()!.history.map(each => [each.agent, each.model])).toEqual([["Codex", undefined], ["Codex", "stronger"]]);
	});

	test("a switch of the same agent cut short is not taken for one that happened", async () => {
		const one = await scene();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved, switches: [{ worktree: WORKTREE, history: [{ agent: "Codex", provider: "openai", account: "codex" }], pending: { to: { agent: "Codex" }, handover: "Go on.", from: "id Codex" } }],
		}));
		await one.runner.look(REPOSITORY);
		await settle();
		// Forgotten as a switch that never happened, not counted as a second agent.
		expect(one.record()).toBeUndefined();
	});
});

describe("a worker a reviewer reads", () => {
	test("is not switched while the reviewer runs", async () => {
		const one = await scene();
		one.state.reviewer = true;
		expect((await one.runner.handOverTo(REPOSITORY, WORKTREE, { agent: "Codex", model: "stronger" }, "Open.")).outcome).toBe("refused");
		expect([one.closed, one.opened]).toEqual([[], []]);
	});
});
