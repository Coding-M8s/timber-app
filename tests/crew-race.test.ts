import { describe, expect, test } from "bun:test";
import type { CrewCommandRequest, CrewQuestion } from "../src/shared/crew";
import { whyOutsidePlan } from "../src/shared/crew-outside-plan";
import { type CrewRow, approvedPlanText, planFileOf, rowProblem } from "../src/shared/crew-plan";
import { type CrewPlanParts, createCrewPlanRunner } from "../src/shared/crew-plan-runner";
import { programByName } from "../src/shared/dispatch-offer";
import type { PullRequestList } from "../src/shared/pull-requests";
import { type FollowUpParts, createFollowUpRunner } from "../src/shared/follow-up-runner";
import { PLAN_NOW, REPOSITORY, attemptPath, listedIssue, setUp, settle } from "./support/dispatch-scene";

/** A race in the orchestrator's plan (issue 1244): what it is told, and what it may send. No Timber runs. */

const ORCHESTRATOR = { session: "orchestrator", repository: REPOSITORY };
const id = (digit: number) => digit.toString(16).padStart(32, "0");
const RACERS = [{ agent: "Claude Code" }, { agent: "Codex" }];
const BRIEF = "Make the port 8080.";
const RACED: CrewRow = { id: 1, title: "Fix the port", brief: BRIEF, issue: { kind: "use", tracker: "github", key: "12" }, agent: "", racers: RACERS };

function scene() {
	let crew: ReturnType<typeof createCrewPlanRunner>;
	const dispatch = setUp({ tell: state => crew?.dispatchTold(state) });
	dispatch.tracker.found = [listedIssue("12")];
	const questions: CrewQuestion[] = [];
	const sessions: { path: string; id: string; name: string | null; agent: string; block: null; state: string; worked: boolean; asks: boolean; conversation: null }[] = [];
	const typed: string[] = [];
	const parts = {
		saved: dispatch.parts.saved,
		get dispatch() { return dispatch.runner; },
		includes: dispatch.parts.includes,
		find: dispatch.parts.find,
		elsewhere: dispatch.parts.elsewhere,
		agents: async () => (await dispatch.parts.preferences()).agents,
		programOf: dispatch.parts.programOf,
		signInKinds: async () => ({}),
		implementer: async () => null,
		defaultAgent: async () => "Codex",
		followUpsOff: async () => [],
		reviewing: async () => ({ rounds: 0, unasked: false }),
		planFor: async () => null,
		questions: () => questions,
		answerers: async () => "both",
		orchestrator: async () => ORCHESTRATOR.session,
		has: () => true,
		enabled: async () => true,
		sessions: (path: string) => sessions.filter(session => session.path === path),
		get followUps() { return followUps; },
		asleep: async () => false,
		tell: () => {},
		pulls: dispatch.known,
	} as unknown as CrewPlanParts;
	let ids = 0;
	/** The real one, so a message is judged again as it is typed. */
	const followUps = createFollowUpRunner({
		pulls: dispatch.known,
		saved: dispatch.parts.saved,
		get dispatch() { return dispatch.runner; },
		repositories: async () => [REPOSITORY],
		includes: dispatch.parts.includes,
		find: dispatch.parts.find,
		sessions: (path: string) => sessions.filter(session => session.path === path),
		type: (_session: string, text: string) => (typed.push(text), { outcome: "typed" }),
		asleep: async () => false,
		ready: () => true,
		elsewhere: () => null,
		enabled: async () => true,
		reviewing: async () => false,
		rules: async () => ({ agentSignInKinds: {}, agentFollowUpsOff: [] }),
		newId: () => `f${ids += 1}`,
		tell: () => {},
		now: () => PLAN_NOW,
	} as unknown as FollowUpParts);
	crew = createCrewPlanRunner(parts);
	const command = async (request: Partial<CrewCommandRequest> & { id: string; command: string }) => crew.command(ORCHESTRATOR, request as CrewCommandRequest);
	const approve = async (rows: CrewRow[]) => {
		await dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, crewPlan: { asks: [], replies: [], events: [], running: [], reported: [], pulls: [], asked: [], passed: [], approved: { id: id(1), goal: "", rows } } }));
	};
	const events = () => dispatch.saved().crewPlan?.events ?? [];
	/** Each racer starts a turn and ends it. */
	const stopAll = async () => {
		for (const label of ["claude-1", "codex-1"]) {
			const path = attemptPath("gh-12", label);
			dispatch.runner.turn(REPOSITORY, path, "working");
			await settle();
			dispatch.runner.turn(REPOSITORY, path, "ready");
			await settle();
		}
	};
	const delegate = () => command({ id: id(2), command: "delegate", worker: "GH-12", text: BRIEF });
	return {
		facts: () => crew.facts(REPOSITORY, null),
		read: (list: PullRequestList) => {
			dispatch.known.take(REPOSITORY, list, Date.now());
			crew.pullRequestsRead(REPOSITORY);
		},
		dispatch, questions, sessions, typed, command, approve, events, stopAll, delegate };
}

describe("a race in the plan", () => {
	test("is sent to the orchestrator by its racers, and needs agents the app may start", () => {
		expect(JSON.parse(approvedPlanText({ goal: "", rows: [RACED] })).tasks[0]).toEqual({ worker: "GH-12", title: "Fix the port", brief: BRIEF, racers: RACERS });
		const rules = { agents: [{ name: "Codex", command: "codex" }, { name: "Wrapped", command: "claude -p" }], programOf: programByName, kinds: {} };
		expect(rowProblem({ ...RACED, racers: [{ agent: "Codex" }, { agent: "Wrapped" }] }, rules)).toContain("Wrapped cannot race.");
		const branch: CrewRow = { ...RACED, issue: { kind: "none", branch: "Fix.Typo" }, racers: [{ agent: "Codex" }, { agent: "Codex" }] };
		expect(rowProblem(branch, rules)).toContain("A race's branch names its arena");
	});

	test("is delegated as one arena, with each racer told to open no pull request", async () => {
		const one = scene();
		await one.approve([RACED]);
		await one.delegate();
		await settle();
		expect(one.dispatch.arenas.asked).toHaveLength(1);
		expect(one.dispatch.arenas.asked[0]!.task).toContain(`${BRIEF}\n\n`);
		expect(one.dispatch.arenas.asked[0]!.task).toContain("Open no pull request");
		expect(one.dispatch.saved().workers.map(worker => worker.delegated)).toEqual(["GH-12", "GH-12"]);
	});

	test("is refused when delegated with an agent of its own", async () => {
		const one = scene();
		await one.approve([RACED]);
		expect(await one.command({ id: id(2), command: "delegate", worker: "GH-12", text: BRIEF, agent: "Codex" })).toBeNull();
		expect(one.dispatch.saved().crewPlan!.asks).toMatchObject([{ reason: "The plan races GH-12: delegate it with no agent or model." }]);
	});

	test("is told of once, when the last racer stopped, with what each did", async () => {
		const one = scene();
		await one.approve([RACED]);
		await one.delegate();
		await settle();
		await one.dispatch.runner.said(REPOSITORY, attemptPath("gh-12", "codex-1"), { report: "Changed the port." });
		await settle();
		expect(one.events()).toEqual([]);
		await one.stopAll();
		expect(one.events()).toHaveLength(1);
		expect(one.events()[0]).toMatchObject({ type: "finished", worker: "GH-12" });
		const { text } = one.events()[0] as { text: string };
		expect(text).toContain("claude-1 (Claude Code), branch arena/gh-12/claude-1: It left no report.");
		expect(text).toContain("codex-1 (Codex), branch arena/gh-12/codex-1: Changed the port.");
	});

	test("takes a recommendation and nothing else, and the pick gives the plan the winner's branch", async () => {
		const one = scene();
		await one.approve([RACED]);
		await one.delegate();
		await settle();
		const send = (digit: number, text: string) => one.command({ id: id(digit), command: "send", worker: "GH-12", text });
		expect(await send(3, "Try harder.")).toContain("Only `recommend <label> <reason>` goes to it.");
		expect(await send(4, "recommend grok-1 faster")).toContain("racers are claude-1, codex-1.");
		await send(5, "recommend codex-1: smaller change");
		await settle();
		expect(one.dispatch.saved().workers.map(worker => worker.attempt!.recommended)).toEqual(Array(2).fill({ label: "codex-1", reason: "smaller change" }));
		await one.stopAll();
		one.dispatch.arenas.pick("gh-12", "codex-1", true);
		await one.dispatch.runner.settle(REPOSITORY);
		await settle();
		expect(one.events().at(-1)).toMatchObject({ type: "finished", worker: "GH-12", text: "The person kept codex-1.", branch: "gh-12" });
		expect(one.events()).toHaveLength(2);
		expect(await send(6, "recommend claude-1 better")).toContain("picked in GH-12's race already");
	});

	test("has its kept winner's pull request told as any worker's (issue 1376)", async () => {
		const one = scene();
		await one.approve([RACED]);
		await one.delegate();
		await settle();
		await one.stopAll();
		one.dispatch.arenas.pick("gh-12", "codex-1", true);
		await one.dispatch.runner.settle(REPOSITORY);
		await settle();
		const path = one.dispatch.saved().workers[0]!.worktree;
		const pullRequest = { number: 7, url: "https://example.test/7", state: "open", headCommit: "abcdef1", checks: { summary: "passing", runs: [], pending: 0 } };
		one.read({ ok: true, worktrees: [{ path, branch: "gh-12", outcome: "found", pullRequest }] } as unknown as PullRequestList);
		await settle();
		expect(one.events().map(event => event.type)).toEqual(["finished", "finished", "opened", "ready"]);
	});

	test("keeps its questions for the person, and status gives each attempt", async () => {
		const one = scene();
		await one.approve([RACED]);
		await one.delegate();
		await settle();
		one.questions.push({ id: id(9), session: "s1", repository: REPOSITORY, path: attemptPath("gh-12", "codex-1"), worktree: attemptPath("gh-12", "codex-1"), text: "Which port?" } as unknown as CrewQuestion);
		expect(await one.command({ id: id(3), command: "send", worker: "GH-12", text: "8080", questionId: id(9) })).toContain("The person answers a race's questions.");
		const { status } = JSON.parse((await one.command({ id: id(4), command: "status" }))!) as { status: { workers: unknown[] } };
		expect(status.workers).toMatchObject([{ worker: "GH-12", state: "waiting", agent: null, attempts: [{ label: "claude-1", state: "running" }, { label: "codex-1", state: "waiting" }] }]);
	});

	test("is told to an orchestrator that takes over as a race, without the racers' questions (issue 1249)", async () => {
		const one = scene();
		await one.approve([RACED]);
		await one.delegate();
		await settle();
		await one.dispatch.runner.said(REPOSITORY, attemptPath("gh-12", "codex-1"), { report: "Changed the port." });
		one.questions.push({ id: id(9), session: "s1", repository: REPOSITORY, path: attemptPath("gh-12", "codex-1"), worktree: attemptPath("gh-12", "codex-1"), text: "Which port?" } as unknown as CrewQuestion);
		const { questions, tasks } = await one.facts();
		expect(questions).toEqual([]);
		expect(tasks).toMatchObject([{ worker: "GH-12", agent: "a race of Claude Code and Codex", report: "claude-1 (Claude Code): It left no report.\ncodex-1 (Codex): Changed the port.", answered: null }]);
		// A proposed race goes back into a plan file with its racers and no one agent.
		expect(planFileOf({ goal: "", rows: [RACED] }).tasks).toEqual([{ title: "Fix the port", brief: BRIEF, issue: "GH-12", racers: RACERS }]);
	});

	test("sends the winner more once the person picked, inside the plan", async () => {
		const one = scene();
		await one.approve([RACED]);
		await one.delegate();
		await settle();
		const path = attemptPath("gh-12", "codex-1");
		// An arena's session runs no saved agent, so it has no name.
		one.sessions.push({ path, id: "s2", name: null, agent: "codex", block: null, state: "ready", worked: true, asks: false, conversation: null });
		// What it asks is judged the same way (./crew-answers.ts).
		expect(whyOutsidePlan(one.dispatch.saved(), path, "codex-1")).toBe("The person has not picked in its race yet.");
		one.dispatch.arenas.pick("gh-12", "codex-1");
		await one.dispatch.runner.settle(REPOSITORY);
		await settle();
		expect(whyOutsidePlan(one.dispatch.saved(), path, "codex-1")).toBeNull();
		await one.command({ id: id(3), command: "send", worker: "GH-12", text: "Add a test." });
		await settle();
		expect(one.typed).toHaveLength(1);
		expect(one.typed[0]).toContain("Add a test.");
		// Another agent took it over at a limit (issue 1247): the plan means that one from then on.
		const worked = (agent: string) => ({ agent, provider: null, account: null });
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, switches: [{ worktree: path, history: [worked("Codex"), worked("Claude Code")] }] }));
		expect(whyOutsidePlan(one.dispatch.saved(), path, "Claude Code")).toBeNull();
		expect(whyOutsidePlan(one.dispatch.saved(), path, "")).toBe("The plan gives this worker to Claude Code.");
	});

	test("says nothing failed of a race Timber made only part of, once the person picked", async () => {
		const one = scene();
		one.dispatch.arenas.answer = result => result.outcome === "created" ? { ...result, arena: { ...result.arena, attempts: result.arena.attempts.slice(0, 1) } } : result;
		await one.approve([RACED]);
		await one.delegate();
		await settle();
		const failures = async () => (await one.dispatch.state()).failures.map(failure => failure.kind);
		expect(await failures()).toEqual(["stopped"]);
		one.dispatch.arenas.pick("gh-12", "claude-1");
		await one.dispatch.runner.settle(REPOSITORY);
		await settle();
		expect(await failures()).toEqual([]);
		// A message opens the worker's report again, and tells of no failure.
		const path = attemptPath("gh-12", "claude-1");
		one.sessions.push({ path, id: "s1", name: null, agent: "claude", block: null, state: "ready", worked: true, asks: false, conversation: null });
		await one.command({ id: id(3), command: "send", worker: "GH-12", text: "Add a test." });
		await settle();
		expect(one.typed).toHaveLength(1);
		expect(one.events().map(event => event.type)).not.toContain("failed");
	});
});
