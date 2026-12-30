import type { CrewPlanParts } from "../src/shared/crew-plan-runner";
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import * as crewPlan from "../src/shared/crew-plan-runner";
import type { SavedDispatches } from "../src/shared/dispatch-queue";
import * as dispatch from "../src/shared/dispatch-runner";
import type { FollowUpSession } from "../src/shared/follow-up";
import * as followUp from "../src/shared/follow-up-runner";
import * as orchestratorSwitch from "../src/shared/orchestrator-switch-runner";
import type { Repository } from "../src/shared/model";
import { type CopyFacts, type OrchestrationMachine, copyChecks, createOrchestration } from "../src/shared/orchestration-wiring";
import { type Preferences, defaultPreferences } from "../src/shared/preferences";
import type { PullRequestList } from "../src/shared/pull-requests";
import * as reviewLoop from "../src/shared/review-loop-runner";
import * as scorecard from "../src/shared/scorecard-runner";
import type { TerminalChange, TerminalSession } from "../src/shared/terminal";
import * as workerLimit from "../src/shared/worker-limit-runner";
import { agentPullRequest } from "../src/mainview/engine/mock-pull-requests";
import { REPOSITORY, issue, linked, pathOf, settle } from "./support/dispatch-scene";

/* Who hears which outside event, and how the runners are linked (issue 1331, ../src/shared/orchestration-wiring.ts). */

const WORKTREE = pathOf("12");
const LISTED = { path: REPOSITORY, available: true, failure: null, worktrees: [linked("12")] } as unknown as Repository;

const restores: (() => void)[] = [];
afterEach(() => restores.splice(0).forEach(restore => restore()));

const SOUND: CopyFacts = { sessionsKnown: () => true, quitting: () => false, hostTaken: () => false, sessionsElsewhere: () => false, openedElsewhere: () => false };

/** A machine with one repository, what Dispatch keeps in memory, and nothing running. */
function machine(overrides: Partial<OrchestrationMachine> = {}, told: string[] = []) {
	let kept: SavedDispatches = { workers: [], queue: [], limit: 3 };
	const preferences: Preferences = { ...defaultPreferences(), showOrchestration: true };
	const tell = (what: string) => () => void told.push(what);
	const facts = {
		saved: { read: async () => structuredClone(kept), change: async (_repository: string, next: (saved: SavedDispatches) => SavedDispatches) => void (kept = next(structuredClone(kept))) },
		repositories: async () => [REPOSITORY],
		includes: async () => true,
		find: async () => LISTED,
		known: async () => LISTED,
		preferences: async () => preferences,
		programOf: () => "codex",
		installed: () => true,
		planFor: async () => null,
		accountFor: () => null,
		sessions: () => [],
		agentsIn: () => [],
		type: () => ({ outcome: "typed" }),
		sleeping: () => [],
		orchestratorAgents: () => [],
		sleepingOrchestrators: () => [],
		sleepingOrchestratorWorktrees: () => [],
		workflows: async () => ({ ok: true, workflows: [] }),
		readPullRequests: async () => ({ ok: false, message: "None." }),
		questions: () => [],
		reportsSaved: async () => {},
		newId: () => "f1",
		copy: SOUND,
		tell: { dispatches: tell("dispatches"), followUps: tell("follow-ups"), workerLimits: tell("limits"), reviewLoops: tell("reviews"), crewPlan: tell("plan"), orchestratorSwitch: tell("switch"), crew: () => {} },
		...overrides,
	} as unknown as OrchestrationMachine;
	return { facts, preferences, kept: () => kept, keep: (next: Partial<SavedDispatches>) => void (kept = { ...kept, ...next }) };
}

/** The orchestration over runners that only note what they were asked, in one log with what was told outside, and what each was built from. */
function noted(overrides: Partial<OrchestrationMachine> = {}) {
	const asked: string[] = [];
	const built: Record<string, Record<string, (...given: never[]) => unknown>> = {};
	const given: Record<string, unknown[]> = {};
	const fake = (name: string) => (parts: unknown) => {
		built[name] = parts as Record<string, (...given: never[]) => unknown>;
		return new Proxy({}, { get: (_, method) => async (...args: unknown[]) => { given[`${name}.${String(method)}`] = args; asked.push(`${name}.${String(method)}`); } }) as never;
	};
	const spies = [
		spyOn(dispatch, "createDispatchRunner").mockImplementation(fake("dispatch")),
		spyOn(followUp, "createFollowUpRunner").mockImplementation(fake("followUps")),
		spyOn(workerLimit, "createWorkerLimitRunner").mockImplementation(fake("limits")),
		spyOn(reviewLoop, "createReviewLoopRunner").mockImplementation(fake("reviews")),
		spyOn(crewPlan, "createCrewPlanRunner").mockImplementation(fake("plans")),
		spyOn(orchestratorSwitch, "createOrchestratorSwitchRunner").mockImplementation(fake("switches")),
		spyOn(scorecard, "createScorecardRunner").mockImplementation(fake("scorecard")),
	];
	restores.push(() => spies.forEach(spy => spy.mockRestore()));
	const one = machine(overrides, asked);
	const orchestration = createOrchestration(one.facts);
	return { ...one, orchestration, built, asked, given };
}

const session = (change: Partial<TerminalSession> = {}) => ({ id: "s1", repository: REPOSITORY, path: WORKTREE, ...change }) as TerminalSession;

describe("who hears each outside event, in order", () => {
	test("a terminal change", () => {
		const { orchestration, asked } = noted();
		orchestration.terminalChanged({ id: "s1", session: session() } as TerminalChange);
		expect(asked.splice(0)).toEqual(["dispatch.terminalChanged", "plans.terminalChanged", "followUps.look", "limits.look", "switches.look", "reviews.look"]);
		orchestration.terminalChanged({ id: "s1", session: null });
		expect(asked).toEqual(["dispatch.terminalChanged", "plans.terminalChanged", "followUps.lookAll", "limits.lookAll", "switches.lookAll", "reviews.lookAll"]);
	});

	test("a turn, a worker's and a reviewer's", () => {
		const { orchestration, asked } = noted();
		orchestration.turn(session(), "ready");
		expect(asked.splice(0)).toEqual(["dispatch.turn", "limits.turn", "followUps.ready", "switches.look", "reviews.turn", "followUps.look"]);
		orchestration.turn(session(), "working");
		expect(asked.splice(0)).toEqual(["dispatch.turn", "limits.turn", "switches.look", "reviews.turn", "followUps.look"]);
		orchestration.turn(session({ reviewer: true }), "ready");
		expect(asked).toEqual(["reviews.reviewerTurn"]);
	});

	test("a read of the pull requests, which the review loop's own read is too, and the worker limits' is not", async () => {
		const list: PullRequestList = { ok: true, worktrees: [] };
		const { orchestration, built, asked } = noted({ readPullRequests: async () => list });
		const everyone = ["scorecard.pullRequestsRead", "followUps.checksRead", "plans.pullRequestsRead", "dispatch.pullRequestsRead", "limits.pullRequestsRead", "reviews.pullRequestsRead"];
		expect(await orchestration.readPullRequests(REPOSITORY)).toBe(list);
		expect(asked.splice(0)).toEqual(everyone);
		await built["reviews"]!["readPullRequests"]!(REPOSITORY as never);
		expect(asked.splice(0)).toEqual(everyone);
		await built["limits"]!["readPullRequests"]!(REPOSITORY as never);
		expect(asked).toEqual([]);
	});

	test("a review loop's change reaches the plan, and a read is taken as of when it began (issue 1376)", async () => {
		const list: PullRequestList = { ok: true, worktrees: [] };
		const { orchestration, built, asked } = noted({ readPullRequests: async () => list, clock: { now: () => 5, later: () => () => {} } });
		await orchestration.readPullRequests(REPOSITORY);
		expect((built["plans"] as unknown as CrewPlanParts).pulls.readAt(REPOSITORY)).toBe(5);
		asked.splice(0);
		built["reviews"]!["tell"]!({ repository: REPOSITORY } as never);
		expect(asked).toEqual(["plans.reviewsChanged", "reviews"]);
	});

	/** Reads answered when the test says, each with the pull request list given then. */
	function held() {
		const answers: ((list: PullRequestList) => void)[] = [];
		let time = 0;
		return {
			overrides: { readPullRequests: () => new Promise<PullRequestList>(resolve => answers.push(resolve)), clock: { now: () => ++time, later: () => () => {} } },
			answers,
		};
	}
	const listed = (branch: string): PullRequestList => ({ ok: true, worktrees: [{ path: WORKTREE, branch, outcome: "none" }] });

	test("an older read that answers late is told to no runner (issue 1398)", async () => {
		const reads = held();
		const { orchestration, asked } = noted(reads.overrides);
		const older = orchestration.readPullRequests(REPOSITORY);
		const newer = orchestration.readPullRequests(REPOSITORY);
		reads.answers[1]!(listed("newer"));
		await newer;
		asked.splice(0);
		reads.answers[0]!(listed("older"));
		await older;
		// The scorecard keeps no pull requests: it hears every read.
		expect(asked).toEqual(["scorecard.pullRequestsRead"]);
	});

	test("a read the worker limit's own overtook tells its runners what the limit read (issue 1398)", async () => {
		const reads = held();
		const { orchestration, built, asked, given } = noted(reads.overrides);
		const ordinary = orchestration.readPullRequests(REPOSITORY);
		const limits = built["limits"]!["readPullRequests"]!(REPOSITORY as never);
		reads.answers[1]!(listed("limits"));
		await limits;
		expect(asked).toEqual([]);
		reads.answers[0]!(listed("older"));
		await ordinary;
		expect(asked.splice(0)).toContain("dispatch.pullRequestsRead");
		expect(given["dispatch.pullRequestsRead"]).toEqual([REPOSITORY, listed("limits")]);

		// Told once: a later read that fails as a whole tells nobody.
		const failing = orchestration.readPullRequests(REPOSITORY);
		reads.answers[2]!({ ok: false, message: "No answer." });
		await failing;
		expect(asked).toEqual(["scorecard.pullRequestsRead"]);
	});

	test("an ordinary read that failed tells its runners what the worker limit read meanwhile (issue 1398)", async () => {
		const reads = held();
		const { orchestration, built, asked, given } = noted(reads.overrides);
		const limits = built["limits"]!["readPullRequests"]!(REPOSITORY as never);
		reads.answers[0]!(listed("limits"));
		await limits;
		const failing = orchestration.readPullRequests(REPOSITORY);
		reads.answers[1]!({ ok: false, message: "No answer." });
		await failing;
		expect(given["dispatch.pullRequestsRead"]).toEqual([REPOSITORY, listed("limits")]);
		expect(asked.filter(each => each === "dispatch.pullRequestsRead")).toHaveLength(1);
	});

	test("a removed repository's pull requests are forgotten (issue 1398)", async () => {
		const reads = held();
		const { orchestration, built, asked } = noted(reads.overrides);
		const { pulls } = built["plans"] as unknown as CrewPlanParts;
		const first = orchestration.readPullRequests(REPOSITORY);
		const late = orchestration.readPullRequests(REPOSITORY);
		reads.answers[0]!(listed("first"));
		await first;
		orchestration.repositoryRemoved(REPOSITORY);
		expect(pulls.readAt(REPOSITORY)).toBeUndefined();
		asked.splice(0);
		reads.answers[1]!(listed("late"));
		await late;
		expect([pulls.readAt(REPOSITORY), asked]).toEqual([undefined, ["scorecard.pullRequestsRead"]]);
	});

	test("saved preferences", () => {
		const { orchestration, asked, preferences } = noted();
		const looked = ["followUps.lookAll", "limits.lookAll", "switches.lookAll", "reviews.lookAll"];
		orchestration.preferencesSaved(preferences, preferences);
		expect(asked.splice(0)).toEqual(looked);
		orchestration.preferencesSaved({ ...preferences, showOrchestration: false }, preferences);
		expect(asked).toEqual(["dispatch.resume", ...looked]);
	});

	test("the launch, places let go, a fetch, a listing, and a removed repository", async () => {
		const { orchestration, asked, given } = noted();
		orchestration.launched();
		expect(asked.splice(0)).toEqual(["dispatch.resume", "limits.lookAll", "switches.lookAll", "reviews.lookAll"]);
		// Each repository's plan is told again, now that the sessions are known (issue 1654).
		await settle();
		expect(asked.splice(0)).toEqual(["plans.retell"]);
		expect(given["plans.retell"]).toEqual([REPOSITORY]);
		orchestration.placesFreed();
		orchestration.fetched(REPOSITORY);
		orchestration.listed([], [WORKTREE]);
		orchestration.repositoryRemoved(REPOSITORY);
		expect(asked).toEqual(["dispatch.resume", "dispatch.fetched", "dispatch.workersChanged", "dispatch.listed", "dispatch.forget", "followUps.forget", "limits.forget", "switches.forget", "reviews.forget"]);
	});

	test("a repository added again is looked at when it is next listed, once (issue 1407)", async () => {
		let listedNow = false;
		const { orchestration, asked } = noted({ includes: async () => listedNow });
		orchestration.repositoryRemoved(REPOSITORY);
		asked.splice(0);
		// A listing from before the removal may still come in.
		orchestration.listed([LISTED]);
		await settle();
		expect(asked.splice(0)).toEqual(["dispatch.listed"]);
		listedNow = true;
		orchestration.listed([LISTED]);
		await settle();
		expect(asked.splice(0)).toEqual(["dispatch.listed", "followUps.look", "limits.look", "switches.look", "reviews.look"]);
		orchestration.listed([LISTED]);
		await settle();
		expect(asked).toEqual(["dispatch.listed"]);
	});

	test("a removed repository's reports are forgotten (issue 1407)", () => {
		const { orchestration, built } = noted();
		orchestration.crew.report({ repository: REPOSITORY, path: WORKTREE } as never, "Done.");
		orchestration.repositoryRemoved(REPOSITORY);
		expect(built["plans"]!["reportOf"]!(WORKTREE as never)).toBeUndefined();
	});

	test("a report is kept for a worker added later, until a listing no longer has its worktree (issue 1341)", () => {
		const { orchestration, built } = noted();
		const reportOf = () => built["plans"]!["reportOf"]!(WORKTREE as never);
		orchestration.crew.report({ repository: REPOSITORY, path: WORKTREE } as never, "Done.");
		orchestration.listed([LISTED]);
		orchestration.listed([{ ...LISTED, failure: "Timber did not answer.", worktrees: [] } as never]);
		expect(reportOf()).toBe("Done.");
		orchestration.listed([{ ...LISTED, worktrees: [] } as never]);
		expect(reportOf()).toBeUndefined();
	});

	test("what each runner tells reaches the others before or after the outside, as it did", () => {
		const { built, asked } = noted();
		const state = { repository: REPOSITORY } as never;
		built["dispatch"]!["tell"]!(state);
		expect(asked.splice(0)).toEqual(["plans.dispatchTold", "followUps.look", "limits.look", "reviews.look", "dispatches"]);
		built["followUps"]!["tell"]!(state);
		expect(asked.splice(0)).toEqual(["follow-ups", "reviews.look"]);
		built["plans"]!["tell"]!(state);
		expect(asked.splice(0)).toEqual(["limits.look", "switches.look", "reviews.look", "followUps.look", "plan"]);
	});
});

/** An agent of the registry at its prompt in the worker's worktree, or at work. */
const agent = (state: FollowUpSession["state"]): FollowUpSession => ({ id: "s1", agent: "codex", name: "Codex", conversation: "c1", block: state === "working" ? "busy" : null, state, worked: true, asks: false });

describe("the linked runners over a fake machine", () => {
	/** A worker on issue 12, and what is typed into it. */
	function worker(state: FollowUpSession["state"]) {
		const typed: string[] = [];
		let now = agent(state);
		const one = machine({ agentsIn: () => [now], type: (_session, text) => (typed.push(text), { outcome: "typed" }) });
		one.keep({ workers: [{ ...issue("12"), worktree: WORKTREE, place: true }] });
		const orchestration = createOrchestration(one.facts);
		const add = () => orchestration.followUps.change({ repository: REPOSITORY, change: { kind: "add", worktree: WORKTREE, session: null, text: "Add a test." } });
		return { ...one, orchestration, typed, add, becomes: (next: FollowUpSession["state"]) => void (now = agent(next)) };
	}

	test("a turn that ends types what waited for it", async () => {
		const one = worker("working");
		expect(await one.add()).toEqual({ outcome: "done" });
		await settle();
		expect(one.typed).toEqual([]);

		one.becomes("done");
		one.orchestration.turn(session(), "ready");
		await settle();
		expect(one.typed).toEqual(["Add a test."]);
	});

	test("a read of the pull requests frees the place of a worker with one", async () => {
		const list: PullRequestList = { ok: true, worktrees: [{ path: WORKTREE, branch: "12-fix", outcome: "found", pullRequest: agentPullRequest("timber", "12-fix", 7) }] };
		const one = machine({ readPullRequests: async () => list });
		one.keep({ workers: [{ ...issue("12"), worktree: WORKTREE, place: true }] });
		const orchestration = createOrchestration(one.facts);

		await orchestration.readPullRequests(REPOSITORY);
		await settle();
		expect(one.kept().workers[0]!.place).not.toBe(true);
	});

	test("saved preferences that turn Orchestration on type what waited for it", async () => {
		const one = worker("working");
		expect(await one.add()).toEqual({ outcome: "done" });
		one.preferences.showOrchestration = false;
		one.becomes("done");
		one.orchestration.turn(session(), "ready");
		await settle();
		expect(one.typed).toEqual([]);

		const before = { ...one.preferences };
		one.preferences.showOrchestration = true;
		one.orchestration.preferencesSaved(before, one.preferences);
		await settle();
		expect(one.typed).toEqual(["Add a test."]);
	});
});

/** The one "may this copy act", over each fact that stops it. */
describe("the copy checks", () => {
	const HAS_IT = "Another running copy of the app has the queue. Use that one, or close it and open this one again.";
	const OPENED = "This copy of the app opened while another one had the queue. Quit it and open it again to go on with the queue.";
	test.each([
		["nothing", {}, true, null],
		["sessions not known yet", { sessionsKnown: () => false }, false, null],
		["quitting", { quitting: () => true }, false, null],
		["another window took the sessions", { hostTaken: () => true }, false, HAS_IT],
		["another copy owns the sessions now", { sessionsElsewhere: () => true }, true, HAS_IT],
		["another copy owned them at launch", { openedElsewhere: () => true }, false, OPENED],
	] as const)("%s", (_, change, ready, elsewhere) => {
		const checks = copyChecks({ ...SOUND, ...change });
		expect([checks.ready(), checks.elsewhere()]).toEqual([ready, elsewhere]);
	});
});
