import { describe, expect, test } from "bun:test";
import { type CrewCommandRequest, type CrewQuestion, CREW_OFF, CREW_RECORD_LIMIT, NOT_ORCHESTRATOR } from "../src/shared/crew";
import { ADD_REQUEST_TEXT, type AddAnswer } from "../src/shared/crew-add";
import { type CrewPlanView, type CrewRow, PAUSED, REPORT_BRIEF, approvedPlanText, readCrewPlanSaved } from "../src/shared/crew-plan";
import { withWorkerHandedOut } from "../src/shared/crew-news";
import { type CrewPlanParts, FINISHED_WAIT_MILLISECONDS, createCrewPlanRunner } from "../src/shared/crew-plan-runner";
import type { Role } from "../src/shared/crews";
import { dispatchWorktreeRequest, readDispatchTask, readDispatchedWorkers, readSavedTask } from "../src/shared/dispatch";
import type { IssueCreateRequest, IssueCreateResult } from "../src/shared/issue-create";
import type { Worktree, WorktreeCommandResult } from "../src/shared/model";
import type { PullRequestEntry } from "../src/shared/pull-requests";
import type { TerminalSession } from "../src/shared/terminal";
import { ADDED_BRIEF, NOT_ADDED, addedNote } from "../src/shared/crew-added";
import { REPOSITORY, issue, linked, listedIssue, made, madeFix, pathOf, setUp, settle, unlinked } from "./support/dispatch-scene";
import type { AgentId } from "../src/shared/agent-registry";
import type { FollowUpSession, FollowUpView } from "../src/shared/follow-up";
import type { OrchestratorFollowUp } from "../src/shared/follow-up-runner";
import { type CrewAnswerers, PASS_WORDS } from "../src/shared/crew-answers";

/** What the orchestrator's commands and the person's decisions do (issue 1238), with Dispatch's own runner under them. */

const ORCHESTRATOR = { session: "orchestrator", repository: REPOSITORY };
const id = (digit: number) => digit.toString(16).padStart(32, "0");
const planFile = (...tasks: object[]) => JSON.stringify({ goal: "Fix the port.", tasks });
const TASK = { title: "Fix the port", brief: "Make the port 8080.", issue: "GH-12" };
const NEW_TASK = { title: "Document it", brief: "Write it down.", newIssue: { title: "Document the port", body: "Say which." } };
const FIX_TASK = { title: "Fix a typo", brief: "Fix the typo.", branch: "fix-typo" };

interface SceneOptions {
	create?: (request: IssueCreateRequest) => Promise<IssueCreateResult>;
	results?: Record<string, WorktreeCommandResult | Promise<WorktreeCommandResult>>;
	implementer?: Role | null;
}

function scene(options: SceneOptions = {}) {
	let crew: ReturnType<typeof createCrewPlanRunner>;
	const dispatch = setUp({ results: options.results ?? { "fix-typo": madeFix("fix-typo") }, tell: state => crew?.dispatchTold(state) });
	const issues: IssueCreateRequest[] = [];
	const views: CrewPlanView[] = [];
	const questions: CrewQuestion[] = [];
	const alive = new Set(["orchestrator"]);
	// Who may answer the questions, whether the orchestrator runs, and what it answered.
	const asking = { answerers: "both" as CrewAnswerers, on: true, runs: true, session: "orchestrator", answers: [] as [string, string, string][] };
	const state = { implementer: options.implementer ?? null, defaultAgent: "Codex" as string | null, defaultTracker: "github" as const, reviewRounds: 0 };
	// Where each `send` went, and the agents it is judged by, changed by a test.
	const sent: OrchestratorFollowUp[] = [];
	const running = { sessions: new Map<string, FollowUpSession[]>(), asleep: false, followUpsOff: [] as AgentId[], fails: null as string | null, cards: [] as FollowUpView[] };
	const dropped: string[] = [];
	const pullRequests: PullRequestEntry[] = [];
	const reports = new Map<string, string>();
	let plans = 0;
	const parts: CrewPlanParts = {
		pulls: dispatch.known,
		saved: dispatch.parts.saved,
		get dispatch() { return dispatch.runner; },
		includes: dispatch.parts.includes,
		find: dispatch.parts.find,
		elsewhere: dispatch.parts.elsewhere,
		agents: async () => (await dispatch.parts.preferences()).agents,
		programOf: dispatch.parts.programOf,
		signInKinds: async () => (await dispatch.parts.preferences()).agentSignInKinds,
		implementer: async () => state.implementer,
		defaultAgent: async () => state.defaultAgent,
		reviewer: async () => null,
		reviewing: async () => ({ rounds: state.reviewRounds, unasked: false }),
		trackers: async () => ({ ok: true, defaultTracker: state.defaultTracker, available: ["github"], githubRepository: null, githubProject: null }),
		async createIssue(_repository, request) {
			issues.push(request);
			return options.create?.(request) ?? { outcome: "created", key: String(90 + issues.length), url: "https://example.test", title: request.title, bodyCut: false, labels: [], notSet: [], problem: null };
		},
		planFor: async () => null,
		questions: () => questions,
		has: session => alive.has(session),
		enabled: async () => asking.on,
		followUpsOff: async () => running.followUpsOff,
		answerers: async () => asking.answerers,
		orchestrator: async () => asking.runs ? asking.session : null,
		async answer({ session, id, text }, from) {
			const open = questions.findIndex(question => question.session === session && question.id === id);
			if (open < 0) return { outcome: "refused", message: "This question was answered already." };
			const [question] = questions.splice(open, 1);
			asking.answers.push([id, from, text]);
			await dispatch.runner.said(REPOSITORY, question!.path, { lastAnswer: { id, by: from, question: question!.text, text } });
			return { outcome: "sent" };
		},
		followUps: {
			read: async repository => ({ repository, followUps: running.cards, checks: [] }),
			// Kept as the real one keeps it, so a request read again at the next beat is known.
			async fromOrchestrator(repository, send) {
				if (running.fails !== null) return running.fails;
				sent.push(send);
				await dispatch.parts.saved.change(repository, saved => ({ ...saved, followUps: [...saved.followUps ?? [], { id: send.id, worktree: send.worktree, from: "orchestrator", text: send.text, ...(send.why === null ? {} : { ask: { session: send.session, why: send.why } }) }] }));
				return null;
			},
			dropFromOrchestrator: async (_repository, worktree) => void dropped.push(worktree),
		},
		arenas: repository => dispatch.parts.arenas.list(repository),
		terminals: () => dispatch.sessions,
		readPullRequests: async () => {
			const list = { ok: true as const, worktrees: pullRequests };
			dispatch.read(list);
			crew.pullRequestsRead(REPOSITORY);
			return list;
		},
		reportOf: worktree => reports.get(worktree),
		newId: () => `plan-${(plans += 1)}`,
		sessions: worktree => running.sessions.get(worktree) ?? [],
		asleep: async () => running.asleep,
		tell: view => void views.push(view),
		clock: dispatch.parts.clock!,
	};
	crew = createCrewPlanRunner(parts);
	let asked = 0;
	const ask = (request: object, caller = ORCHESTRATOR) => {
		asked += 1;
		const command = { id: id(asked), ...request } as CrewCommandRequest;
		const run = async () => {
			const text = await crew.command(caller, command);
			await settle();
			return text === null ? null : JSON.parse(text) as Record<string, unknown>;
		};
		return { id: command.id, run };
	};
	const view = async () => (await crew.read(REPOSITORY))!;
	/** A read of the pull requests, as both runners hear it. A worktree it does not name has none. */
	const read = async (found: Record<string, { outcome?: "failed" } & Record<string, unknown>> = {}, at = dispatch.parts.clock!.now()) => {
		const list = {
			ok: true as const,
			worktrees: Object.entries(found).map(([key, change]) => ({
				path: pathOf(key), branch: `GH-${key}`,
				...(change.outcome === "failed" ? change : {
					outcome: "found",
					pullRequest: { number: 7, url: "https://example.test/7", state: "open", headCommit: "abcdef1", checks: { summary: "passing", runs: [], pending: 0 }, ...change },
				}),
			}) as unknown as PullRequestEntry),
		};
		if (dispatch.known.take(REPOSITORY, list, at)) {
			dispatch.runner.pullRequestsRead(REPOSITORY, list);
			crew.pullRequestsRead(REPOSITORY);
		}
		await settle();
	};
	return {
		read,
		dispatch, issues, views, questions, alive, asking, state, ask, view, sent, running, dropped, pullRequests, reports,
		get crew() { return crew; },
		/** Quit and open the app again: the plan and the queue are what was saved. */
		restart() {
			dispatch.restart(false);
			dispatch.forgetKnown();
			crew = createCrewPlanRunner(parts);
		},
		/** Propose tasks and answer the plan the board shows. */
		async propose(...tasks: object[]) {
			const request = ask({ command: "propose", text: planFile(...tasks) });
			expect(await request.run()).toBeNull();
			return { request, proposed: (await view()).proposed! };
		},
		approve: async (planId: string, rows?: CrewRow[]) => {
			const shown = (await view()).proposed;
			const answer = await crew.decide({ repository: REPOSITORY, planId, decision: "approve", revision: shown?.revision ?? 0, rows: rows ?? shown!.rows });
			await settle();
			return answer;
		},
		delegate: (worker: string, text: string, more: object = {}) => ask({ command: "delegate", worker, text, ...more }),
		/** A worktree made outside Dispatch, with agents running in it. */
		start(worktree: Worktree, ...agents: string[]) {
			dispatch.worktrees.push(worktree);
			const sessions = agents.map((name, at) => ({ id: `${worktree.branch}-${at}`, repository: REPOSITORY, path: worktree.path, worktree: worktree.id, kind: "agent", name, state: { kind: "running" }, status: null }) as unknown as TerminalSession);
			dispatch.sessions.push(...sessions);
			running.sessions.set(worktree.path, sessions.map((session, at) => ({ id: session.id, agent: "codex", name: agents[at]!, conversation: null, block: null, state: null, worked: false, asks: false })));
			return sessions;
		},
		async add(...worktrees: string[]) {
			const answer = await crew.changeWorkers({ repository: REPOSITORY, change: { kind: "add", worktrees } });
			await settle();
			return answer;
		},
		async remove(worker: string) {
			const answer = await crew.changeWorkers({ repository: REPOSITORY, change: { kind: "remove", worker } });
			await settle();
			return answer;
		},
		/** The next `wait`'s event, or null while there is none. */
		async wait() {
			const request = ask({ command: "wait" });
			const reply = await request.run();
			await crew.present(ORCHESTRATOR, new Set());
			return reply === null ? null : reply.event as Record<string, unknown>;
		},
	};
}

/** A scene with an approved plan of these tasks. */
async function approved(tasks: object[] = [TASK], options: SceneOptions = {}) {
	const one = scene(options);
	const { proposed } = await one.propose(...tasks);
	expect(await one.approve(proposed.id)).toEqual({ outcome: "done" });
	return one;
}

describe("the review of a plan's tasks", () => {
	test("who reviews is shown before approval and approved with the plan", async () => {
		const one = scene();
		one.state.reviewRounds = 3;
		const { proposed } = await one.propose(TASK);
		expect(proposed.reviewer).toEqual({ agent: "Codex" });
		expect(proposed.review).toContain("up to 3 times");
		expect(proposed.review).toContain("asks you in its terminal");
		expect(await one.approve(proposed.id)).toEqual({ outcome: "done" });
		expect((await one.view()).approved!.reviewer).toEqual({ agent: "Codex" });
		expect(approvedPlanText((await one.view()).approved!)).toContain("do not send review points yourself");
	});

	test("an orchestrator that takes over hears of the review only while the loop is on", async () => {
		const one = scene();
		one.state.reviewRounds = 3;
		const { proposed } = await one.propose(TASK);
		await one.approve(proposed.id);
		expect((await one.crew.facts(REPOSITORY, null)).reviewed).toBe(true);
		one.state.reviewRounds = 0;
		expect((await one.crew.facts(REPOSITORY, null)).reviewed).toBe(false);
	});

	test("with the loop off the plan names no reviewer", async () => {
		const { proposed } = await scene().propose(TASK);
		expect([proposed.reviewer, proposed.review]).toEqual([undefined, undefined]);
	});
});

describe("a proposed plan", () => {
	test("shows on the board with its agents filled in, and makes and starts nothing", async () => {
		const one = scene({ implementer: { agent: "Claude Code", model: "opus" } });
		const { proposed } = await one.propose(TASK, NEW_TASK, { ...FIX_TASK, agent: "Codex" });
		expect(proposed).toMatchObject({ goal: "Fix the port.", session: "orchestrator", heard: true });
		expect(proposed.rows).toEqual([
			{ id: 1, title: "Fix the port", brief: "Make the port 8080.", issue: { kind: "use", tracker: "github", key: "12" }, agent: "Claude Code", model: "opus" },
			{ id: 2, title: "Document it", brief: "Write it down.", issue: { kind: "new", tracker: "github", title: "Document the port", body: "Say which." }, agent: "Claude Code", model: "opus" },
			{ id: 3, title: "Fix a typo", brief: "Fix the typo.", issue: { kind: "none", branch: "fix-typo" }, agent: "Codex" },
		]);
		expect([one.issues, one.dispatch.created, one.dispatch.opened]).toEqual([[], [], []]);
	});

	test("with no implementer starts on the default agent, and a deleted one gives way to it", async () => {
		expect((await scene().propose(TASK)).proposed.rows[0]!.agent).toBe("Codex");
		expect((await scene({ implementer: { agent: "Gone" } }).propose(TASK)).proposed.rows[0]!.agent).toBe("Codex");
	});

	test("that cannot be read is refused with why", async () => {
		const one = scene();
		const reason = async (text: string) => (await one.ask({ command: "propose", text }).run())!.reason;
		expect(await reason("do things")).toStartWith("The plan is not JSON.");
		expect(await reason(planFile({ ...TASK, branch: "x" }))).toBe('Fix the port: give exactly one of "issue", "newIssue" and "branch".');
		expect(await reason(planFile({ ...TASK, issue: "ENG-1" }))).toBe("Fix the port: write the issue as GH-12, linear:ENG-12 or jira:ENG-12.");
		expect(await reason(planFile({ ...FIX_TASK, branch: "fix/typo" }))).toContain("letters, digits, dots");
		expect(await reason(planFile(TASK, { ...TASK, issue: "github:12" }))).toBe("Two tasks are for GH-12.");
		expect((await one.view()).proposed).toBeNull();
	});

	test("is replaced by a newer one, whose sender is told", async () => {
		const one = scene();
		const first = await one.propose(TASK);
		const second = await one.propose(FIX_TASK);
		expect(await first.request.run()).toMatchObject({ outcome: "refused", reason: "A newer plan replaced this one." });
		expect((await one.view()).proposed!.id).toBe(second.proposed.id);
		expect(await one.approve(first.proposed.id, first.proposed.rows)).toEqual({ outcome: "refused", message: "The plan changed. Look at it again before you decide." });
	});

	test("sent back gives the orchestrator the comment, and nothing is made or started", async () => {
		const one = scene();
		const { request, proposed } = await one.propose(TASK, NEW_TASK);
		expect(await one.crew.decide({ repository: REPOSITORY, planId: proposed.id, decision: "send-back", revision: proposed.revision, comment: "Split it." })).toEqual({ outcome: "done" });
		expect(await request.run()).toEqual({ schemaVersion: 1, id: request.id, outcome: "answered", decision: "rejected", text: "Split it." });
		expect(await one.view()).toMatchObject({ proposed: null, approved: null });
		expect([one.issues, one.dispatch.created]).toEqual([[], []]);
	});

	test("says when the session that proposed it ended", async () => {
		const one = scene();
		await one.propose(TASK);
		one.alive.clear();
		expect((await one.view()).proposed!.heard).toBe(false);
	});
});

describe("an approval", () => {
	test("as proposed makes the issues the plan asks for, answers with their workers, and starts nothing", async () => {
		const one = scene();
		const { request, proposed } = await one.propose(TASK, NEW_TASK);
		expect(one.issues).toEqual([]);
		expect(await one.approve(proposed.id)).toEqual({ outcome: "done" });
		expect(one.issues).toEqual([{ tracker: "github", title: "Document the port", body: "Say which." }]);
		const reply = (await request.run())!;
		// The number is new to the orchestrator, so its plan changed.
		expect(reply.decision).toBe("changed");
		expect(JSON.parse(reply.text as string)).toEqual({ goal: "Fix the port.", tasks: [
			{ worker: "GH-12", title: "Fix the port", brief: "Make the port 8080.", agent: "Codex" },
			{ worker: "GH-91", title: "Document it", brief: "Write it down.", agent: "Codex" },
		] });
		expect(one.dispatch.created).toEqual([]);
	});

	test("says approved with nothing changed, and changed with the person's edits", async () => {
		const same = scene();
		const first = await same.propose(TASK);
		await same.approve(first.proposed.id);
		expect(await first.request.run()).toMatchObject({ decision: "approved", text: approvedPlanText({ goal: "Fix the port.", rows: first.proposed.rows }) });
		const edited = scene();
		const second = await edited.propose(TASK, FIX_TASK);
		await edited.approve(second.proposed.id, [second.proposed.rows[1]!]);
		expect(await second.request.run()).toMatchObject({ decision: "changed" });
		expect((await edited.view()).approved!.rows.map(row => row.id)).toEqual([2]);
	});

	test("is refused while a task has a problem", async () => {
		const one = scene();
		const { proposed } = await one.propose({ ...TASK, agent: "Gone" });
		expect(await one.approve(proposed.id)).toEqual({ outcome: "refused", message: "Fix the port: There is no agent named Gone in Settings, Agents." });
		expect((await one.view()).approved).toBeNull();
	});

	test("never gives an agent its provider keeps by hand a task, and says why", async () => {
		const one = scene();
		one.dispatch.agents.push({ name: "Grok", command: "grok" }, { name: "Mine", command: "my-agent" });
		for (const agent of ["Grok", "Mine"]) {
			const { proposed } = await one.propose({ ...TASK, agent });
			expect(await one.approve(proposed.id)).toMatchObject({ outcome: "refused", message: expect.stringContaining(`Timber cannot start ${agent} by itself.`) });
		}
	});

	test("stops at an issue that was not confirmed, keeps those made, and never makes one again by itself", async () => {
		let fails = true;
		const one = scene({
			create: async request => fails && request.title === "Second"
				? { outcome: "failed", reason: "stopped", message: "Timber was stopped." }
				: { outcome: "created", key: "70", url: "u", title: request.title, bodyCut: false, labels: [], notSet: [], problem: null },
		});
		const { request, proposed } = await one.propose(NEW_TASK, { ...NEW_TASK, newIssue: { title: "Second", body: "" } });
		expect(await one.approve(proposed.id)).toMatchObject({ outcome: "refused", message: "Second: the issue was not confirmed. Timber was stopped. The plan is not approved yet." });
		const { rows } = (await one.view()).proposed!;
		expect(rows.map(row => row.issue.kind)).toEqual(["use", "new"]);
		expect(rows[1]!.unsure).toBe("Timber was stopped. Look in the tracker before you create it again.");
		// Pressed again, the unsure task still holds the approval.
		expect(await one.approve(proposed.id)).toMatchObject({ outcome: "refused" });
		expect(one.issues).toHaveLength(2);
		// The person asks for it again.
		fails = false;
		const { unsure: _again, ...second } = rows[1]!;
		expect(await one.approve(proposed.id, [rows[0]!, { ...second, issue: { ...second.issue, kind: "use", tracker: "github", key: "71" } }])).toEqual({ outcome: "done" });
		expect(one.issues).toHaveLength(2);
		expect(await request.run()).toMatchObject({ decision: "changed" });
	});
});

describe("a second decision on the same rows", () => {
	test("makes no issue twice", async () => {
		const one = scene({ create: async request => request.title === "Second" ? { outcome: "failed", reason: "offline", message: "No answer." } : { outcome: "created", key: "70", url: "u", title: request.title, bodyCut: false, labels: [], notSet: [], problem: null } });
		const { proposed } = await one.propose(NEW_TASK, { ...NEW_TASK, newIssue: { title: "Second", body: "" } });
		const press = () => one.crew.decide({ repository: REPOSITORY, planId: proposed.id, decision: "approve", revision: proposed.revision, rows: proposed.rows });
		const answers = await Promise.all([press(), press()]);
		expect(answers[1]).toEqual({ outcome: "refused", message: "The plan changed. Look at it again before you decide." });
		expect(one.issues.map(issue => issue.title)).toEqual(["Document the port", "Second"]);
		expect((await one.view()).proposed!.rows.map(row => row.issue.kind)).toEqual(["use", "new"]);
	});

	test("a tracker that says it made nothing leaves the task free to approve again", async () => {
		const one = scene({ create: async () => ({ outcome: "failed", reason: "forbidden", message: "You may not." }) });
		const { proposed } = await one.propose(NEW_TASK);
		expect(await one.approve(proposed.id)).toEqual({ outcome: "refused", message: "Document the port: no issue was made. You may not. The plan is not approved yet." });
		expect((await one.view()).proposed!.rows[0]).not.toHaveProperty("unsure");
	});

	test("a plan too long to send back is refused before any issue is made", async () => {
		const one = scene();
		const { proposed } = await one.propose(NEW_TASK, ...Array.from({ length: 19 }, (_, index) => ({ ...FIX_TASK, branch: `part-${"abcdefghijklmnopqrs"[index]}` })));
		const rows = proposed.rows.map(row => ({ ...row, brief: "\u6e2f".repeat(3000) }));
		expect(await one.approve(proposed.id, rows)).toEqual({ outcome: "refused", message: "The plan is too long to send back to the orchestrator. Shorten the briefs." });
		expect(one.issues).toEqual([]);
	});
});

describe("a delegation inside the approved plan", () => {
	test("starts the worker through Dispatch's queue with the command shown and the approved brief", async () => {
		const one = await approved();
		const request = one.delegate("GH-12", "Make the\nport 8080.\n", { role: "implementer" });
		expect(await request.run()).toEqual({ schemaVersion: 1, id: request.id, outcome: "answered" });
		const shown = dispatchWorktreeRequest(REPOSITORY, { tracker: "github", key: "12", workflow: null })!;
		expect(one.dispatch.created).toEqual([shown]);
		expect(one.dispatch.opened).toMatchObject([{ agent: "Codex" }]);
		expect(one.dispatch.briefs).toEqual([[pathOf("12"), `Task from the orchestrator, approved in the Timber app. It is for issue GH-12.\n\nMake the port 8080.\n\n${REPORT_BRIEF}`]]);
		expect(one.dispatch.saved().workers).toMatchObject([{ key: "12", delegated: "GH-12", brief: "Make the port 8080." }]);
		expect((await one.view()).approved!.rows[0]!.delegatedBy).toBe(request.id);
		// Asked again, as after a quit before the reply was written.
		expect(await request.run()).toMatchObject({ outcome: "answered" });
		expect(one.dispatch.created).toHaveLength(1);
	});

	test("starts a task with no issue on its branch, named worker:<name> even if Timber made another branch", async () => {
		const one = await approved([FIX_TASK], { results: { "fix-typo": madeFix("fix-typo-2") } });
		expect(await one.delegate("worker:fix-typo", "Fix the typo.").run()).toMatchObject({ outcome: "answered" });
		expect(one.dispatch.created).toEqual([dispatchWorktreeRequest(REPOSITORY, { branch: "fix-typo" })!]);
		expect(one.dispatch.saved().workers).toMatchObject([{ branch: "fix-typo-2", delegated: "worker:fix-typo" }]);
		expect(await one.delegate("worker:fix-typo", "Fix the typo.").run()).toMatchObject({ outcome: "refused", reason: expect.stringContaining("has a worker already") });
	});

	test("is refused for a worker that runs or has its worktree", async () => {
		const one = await approved();
		one.dispatch.worktrees.push(linked("12"));
		expect(await one.delegate("GH-12", "Make the port 8080.").run()).toMatchObject({ outcome: "refused", reason: "GH-12 has a worktree already." });
	});
});

describe("a delegation outside the approved plan", () => {
	test("waits for the person, for each way it is outside", async () => {
		const one = await approved([TASK, FIX_TASK]);
		one.dispatch.agents.push({ name: "Other", command: "codex" });
		const asks = [
			one.delegate("GH-13", "New work."),
			one.delegate("GH-12", "Something else."),
			one.delegate("worker:fix-typo", "Fix the typo.", { agent: "Other" }),
		];
		for (const request of asks) expect(await request.run()).toBeNull();
		expect((await one.view()).asks.map(ask => ask.reason)).toEqual([
			"GH-13 is not in the approved plan.",
			"The brief differs from the one approved for GH-12.",
			"The plan gives worker:fix-typo to Codex, not Other.",
		]);
		expect(one.dispatch.created).toEqual([]);
	});

	test("with no plan at all waits too, and starts once the person says so", async () => {
		const one = scene();
		const request = one.delegate("GH-13", "New work.");
		expect(await request.run()).toBeNull();
		expect(await one.crew.decideAsk({ repository: REPOSITORY, id: request.id, approve: true })).toEqual({ outcome: "done" });
		await settle();
		expect(await request.run()).toMatchObject({ outcome: "answered" });
		expect(one.dispatch.created.map(made => made.name)).toEqual(["github:13"]);
		expect((await one.view()).asks).toEqual([]);
	});

	test("refused by the person answers so and starts nothing", async () => {
		const one = scene();
		const request = one.delegate("GH-13", "New work.");
		await request.run();
		await one.crew.decideAsk({ repository: REPOSITORY, id: request.id, approve: false });
		expect(await request.run()).toMatchObject({ outcome: "refused", reason: "The person refused it: GH-13." });
		expect(one.dispatch.created).toEqual([]);
	});

	test("is refused at once for a role, an agent, or a name it cannot be", async () => {
		const one = scene();
		one.dispatch.agents.push({ name: "Grok", command: "grok" });
		const reason = async (worker: string, more: object = {}) => (await one.delegate(worker, "Work.", more).run())!.reason;
		expect(await reason("GH-13", { role: "reviewer" })).toBe("Only the implementer role can be handed work.");
		expect(await reason("GH-13", { agent: "Grok" })).toContain("Timber cannot start Grok by itself.");
		expect(await reason("ENG-13")).toBe("Write ENG-13 as linear:ENG-13 or jira:ENG-13.");
		expect(await reason("nonsense")).toStartWith("nonsense is not a worker.");
		expect((await one.view()).asks).toEqual([]);
	});
});

describe("an agent's rule, asked again when the queue starts it", () => {
	test("holds a task whose sign-in may no longer be started by the app", async () => {
		const one = scene();
		one.dispatch.agents.push({ name: "Open", command: "opencode" });
		one.dispatch.switches.signInKinds = { opencode: "own" };
		const { proposed } = await one.propose({ ...TASK, agent: "Open" });
		expect(await one.approve(proposed.id)).toEqual({ outcome: "done" });
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		await one.delegate("GH-12", "Make the port 8080.").run();
		one.dispatch.switches.signInKinds = { opencode: "chatgpt" };
		await one.crew.pause({ repository: REPOSITORY, paused: false });
		await settle();
		expect(one.dispatch.created).toEqual([]);
		expect((await one.dispatch.state()).queue[0]!.held).toContain("Timber cannot start Open by itself.");
	});

	test("a wrapper picked as another agent is refused", async () => {
		const one = await approved();
		one.dispatch.agents.push({ name: "Wrapped", command: "env grok" });
		expect(await one.delegate("GH-12", "Make the port 8080.", { agent: "Wrapped" }).run()).toMatchObject({ outcome: "refused", reason: expect.stringContaining("Wrapped") });
	});
});

describe("Pause", () => {
	test("holds what the orchestrator handed out, over a restart, and Resume lets it start", async () => {
		const one = await approved();
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		expect(await one.delegate("GH-12", "Make the port 8080.").run()).toMatchObject({ outcome: "answered" });
		expect(one.dispatch.created).toEqual([]);
		expect((await one.dispatch.state()).queue).toMatchObject([{ key: "12", held: PAUSED }]);
		expect(await one.dispatch.change({ kind: "start", issue: { tracker: "github", key: "12" } })).toEqual({ outcome: "refused", message: PAUSED });
		one.restart();
		await settle();
		expect(await one.view()).toMatchObject({ paused: true, approved: { rows: [{ title: "Fix the port" }] } });
		expect(one.dispatch.created).toEqual([]);
		await one.crew.pause({ repository: REPOSITORY, paused: false });
		await settle();
		expect(one.dispatch.created.map(request => request.name)).toEqual(["github:12"]);
	});

	test("pressed after the last check and before timber new holds the task", async () => {
		const one = await approved();
		const find = one.dispatch.parts.find;
		let pressed = false;
		one.dispatch.parts.find = async path => {
			const listed = await find(path);
			if (!pressed && one.dispatch.saved().queue.length > 0) {
				pressed = true;
				await one.crew.pause({ repository: REPOSITORY, paused: true });
			}
			return listed;
		};
		await one.delegate("GH-12", "Make the port 8080.").run();
		expect(pressed).toBe(true);
		expect(one.dispatch.created).toEqual([]);
		expect(one.dispatch.saved().queue).toMatchObject([{ key: "12" }]);
	});

	test("pressed during setup leaves the agent to start", async () => {
		const one = await approved([TASK], { results: { 12: made("12", { setupSkipped: true }) } });
		await one.delegate("GH-12", "Make the port 8080.").run();
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		await settle();
		expect(one.dispatch.opened.filter(request => request.timberWorktreeSetup === undefined)).toHaveLength(1);
	});

	test("is refused in a copy of the app without the queue", async () => {
		const one = scene();
		one.dispatch.switches.elsewhere = "Another copy of the app has the queue.";
		expect(await one.crew.pause({ repository: REPOSITORY, paused: true })).toEqual({ outcome: "refused", message: "Another copy of the app has the queue." });
	});

	test("does not hold what the person dispatched", async () => {
		const one = scene();
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		await one.dispatch.dispatch({ tracker: "github", key: "51", workflow: null, agent: "Codex" });
		await settle();
		expect(one.dispatch.created.map(request => request.name)).toEqual(["github:51"]);
	});

	test("pressed while the worktree is made leaves its agent to start", async () => {
		const create = Promise.withResolvers<WorktreeCommandResult>();
		const one = await approved([TASK], { results: { 12: create.promise } });
		await one.delegate("GH-12", "Make the port 8080.").run();
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		create.resolve(made("12"));
		await settle();
		expect(one.dispatch.opened).toHaveLength(1);
	});
});

describe("wait and status", () => {
	const started = async () => {
		const one = await approved();
		await one.delegate("GH-12", "Make the port 8080.").run();
		return one;
	};

	test("wait has nothing until a worker finishes, then returns it once, also over a restart", async () => {
		const one = await started();
		const wait = one.ask({ command: "wait" });
		expect(await wait.run()).toBeNull();
		await one.read({ 12: {} });
		const event = { type: "finished", worker: "GH-12" };
		expect(await wait.run()).toMatchObject({ event });
		// Not read yet: after a restart the same request gets it again.
		one.restart();
		await settle();
		expect(await wait.run()).toMatchObject({ event });
		one.crew.present(ORCHESTRATOR, new Set());
		await settle();
		expect(await one.ask({ command: "wait" }).run()).toBeNull();
	});

	test("wait tells of a worker that did not start", async () => {
		const one = await approved([TASK], { results: { 12: { outcome: "failed", failure: { command: null, diagnostic: "disk full", output: null }, worktree: null, created: false, setupSkipped: false } } });
		await one.delegate("GH-12", "Make the port 8080.").run();
		expect(await one.ask({ command: "wait" }).run()).toMatchObject({ event: { type: "failed", worker: "GH-12", text: "disk full" } });
	});

	const waited = async (one: Awaited<ReturnType<typeof started>>) => {
		const wait = one.ask({ command: "wait" });
		const reply = await wait.run();
		one.crew.present(ORCHESTRATOR, new Set());
		await settle();
		return reply?.event ?? null;
	};

	test("a worker another agent takes over is told failed once when it does not start, then finished once (issue 1247)", async () => {
		const one = await started();
		const place = (await one.dispatch.runner.takeOver(REPOSITORY, pathOf("12")))!;
		await place.failed("claude: command not found");
		await settle();
		expect(await waited(one)).toEqual({ type: "failed", worker: "GH-12", text: "claude: command not found" });
		const again = (await one.dispatch.runner.takeOver(REPOSITORY, pathOf("12")))!;
		await again.started({ agent: "Claude Code" });
		await settle();
		expect(await waited(one)).toBeNull();
		await one.read({ 12: {} });
		expect(await waited(one)).toMatchObject({ type: "finished", worker: "GH-12" });
		expect(await waited(one)).toBeNull();
	});

	test("a switch cut short by a quit is told as failed (issue 1247)", async () => {
		const one = await started();
		await one.dispatch.runner.takeOver(REPOSITORY, pathOf("12"));
		one.restart();
		await settle();
		expect(await waited(one)).toMatchObject({ type: "failed", worker: "GH-12" });
	});

	test("a failure told once is not told again after another approval, and Clear takes no later event", async () => {
		const failure: WorktreeCommandResult = { outcome: "failed", failure: { command: null, diagnostic: "disk full", output: null }, worktree: null, created: false, setupSkipped: false };
		const one = await approved([TASK], { results: { 12: failure } });
		await one.delegate("GH-12", "Make the port 8080.").run();
		expect(await waited(one)).toMatchObject({ type: "failed" });
		const next = await one.propose(FIX_TASK);
		await one.approve(next.proposed.id);
		expect(await waited(one)).toBeNull();
		// An event on its way when the plan is cleared is gone, and the next one is not taken with its request.
		await one.delegate("worker:fix-typo", "Fix the typo.").run();
		one.dispatch.pulls({ "fix-typo": "open" });
		await settle();
		const onItsWay = one.ask({ command: "wait" });
		await onItsWay.run();
		await one.crew.decide({ repository: REPOSITORY, planId: next.proposed.id, decision: "clear" });
		expect(one.dispatch.saved().crewPlan).toMatchObject({ events: [] });
		expect(one.dispatch.saved().crewPlan).not.toHaveProperty("sent");
	});

	test("wait tells of a queued task whose issue was closed, or that the person removed", async () => {
		const one = scene();
		const { proposed } = await one.propose(TASK, { ...TASK, title: "Other", issue: "GH-13" });
		await one.approve(proposed.id);
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		for (const worker of ["GH-12", "GH-13"]) await one.delegate(worker, "Make the port 8080.").run();
		await one.dispatch.change({ kind: "remove", issue: { tracker: "github", key: "12" } });
		await settle();
		expect(await waited(one)).toEqual({ type: "failed", worker: "GH-12", text: "The person removed it from the queue." });
		one.dispatch.tracker.open = [];
		one.dispatch.tracker.closed.add("13");
		one.dispatch.runner.fetched(REPOSITORY);
		await settle();
		expect(await waited(one)).toEqual({ type: "failed", worker: "GH-13", text: "The issue was closed before it started." });
	});

	test("an orchestrator another one took over from is refused (issue 1249)", async () => {
		const one = await started();
		one.asking.session = "next";
		expect(await one.ask({ command: "status" }).run()).toMatchObject({ outcome: "refused", reason: NOT_ORCHESTRATOR });
		expect(await one.ask({ command: "status" }, { session: "next", repository: REPOSITORY }).run()).toMatchObject({ outcome: "answered" });
	});

	test("a reply is forgotten once its request is gone", async () => {
		const one = await started();
		expect(one.dispatch.saved().crewPlan!.replies.length).toBeGreaterThan(0);
		// Another session's folder says nothing of the orchestrator's requests.
		one.crew.present({ session: "a-worker", repository: REPOSITORY }, new Set());
		await settle();
		expect(one.dispatch.saved().crewPlan!.replies.length).toBeGreaterThan(0);
		one.crew.present(ORCHESTRATOR, new Set());
		await settle();
		expect(one.dispatch.saved().crewPlan!.replies).toEqual([]);
	});

	test("status says the workers, the queue, what is approved, and Pause", async () => {
		const one = await started();
		const { status } = (await one.ask({ command: "status" }).run()) as { status: Record<string, unknown> };
		expect(status).toEqual({
			schemaVersion: 1,
			workers: [{ worker: "GH-12", state: "running", role: "implementer", branch: "GH-12", agent: "Codex", model: null, questionId: null }],
			queue: [], pullRequests: [], checks: [], limits: [],
			plan: [{ worker: "GH-12", title: "Fix the port", brief: "Make the port 8080.", agent: "Codex", handedOut: true }],
			paused: false,
		});
	});
});

describe("a follow-up the orchestrator sends (issue 1239)", () => {
	const session = (name: string): FollowUpSession => ({ id: name, agent: "codex", name, conversation: null, block: null, state: null, worked: false, asks: false });

	/** An approved plan with issue 12 handed out to Codex, which runs there beside another agent. */
	async function working() {
		const one = await approved([{ ...TASK, agent: "Codex" }]);
		await one.delegate("GH-12", TASK.brief).run();
		one.running.sessions.set(pathOf("12"), [session("Claude Code"), session("Codex")]);
		return one;
	}

	const send = (one: Awaited<ReturnType<typeof working>>, more: object = {}) => one.ask({ command: "send", worker: "GH-12", text: "Fix the check.", ...more });
	const reason = async (request: ReturnType<typeof send>) => (await request.run())!.reason;

	test("to a worker of the approved plan is queued once for the plan's agent and answered", async () => {
		const one = await working();
		const request = send(one);
		expect(await request.run()).toMatchObject({ outcome: "answered" });
		await request.run();
		expect(one.sent).toEqual([{ id: request.id, session: "orchestrator", worktree: pathOf("12"), agent: "Codex", text: "Fix the check.", why: null }]);
	});

	test("after another agent took the worker over, goes to that one, and is inside the plan (issue 1247)", async () => {
		const one = await working();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, switches: [{ worktree: pathOf("12"), history: [{ agent: "Codex", provider: "openai", account: "a" }, { agent: "Claude Code", provider: "anthropic", account: "b" }] }] }));
		expect(await send(one).run()).toMatchObject({ outcome: "answered" });
		expect(one.sent.at(-1)).toMatchObject({ agent: "Claude Code", why: null });
	});

	test("outside the plan is queued with why and not answered until the person says", async () => {
		const one = await working();
		one.running.followUpsOff = ["codex"];
		expect(await send(one).run()).toBeNull();
		expect(one.sent.at(-1)!.why).toContain("follow-ups");
		one.running.sessions.set(pathOf("12"), [session("Claude Code")]);
		expect(await send(one).run()).toBeNull();
		expect(one.sent.at(-1)!.why).toBe("The plan gives this worker to Codex.");
	});

	test("finds a worker the plan did not hand out by its branch or issue, asleep too, never the primary checkout", async () => {
		const one = scene();
		one.dispatch.worktrees.push(linked("12"), unlinked("fix-typo"), { ...linked("77"), path: REPOSITORY });
		one.running.asleep = true;
		for (const worker of ["GH-12", "worker:fix-typo"]) expect(await one.ask({ command: "send", worker, text: "Go on." }).run()).toBeNull();
		expect(one.sent.map(each => [each.worktree, each.agent, each.why])).toEqual([[pathOf("12"), null, "No plan is approved."], ["/w/fix-typo", null, "No plan is approved."]]);
		expect((await one.ask({ command: "send", worker: "GH-77", text: "Go on." }).run())!.reason).toBe("GH-77 has no worker here.");
	});

	test("that reaches no worker is refused with why, and nothing is queued", async () => {
		const one = await working();
		expect(await reason(send(one, { worker: "nobody" }))).toContain("is not a worker");
		expect(await reason(send(one, { worker: "GH-99" }))).toBe("GH-99 has no worker here.");
		// A permission prompt is no `crew ask` question, so nothing the orchestrator names reaches one.
		expect(await reason(send(one, { questionId: "0".repeat(32) }))).toBe("The agent no longer asks this question.");
		one.running.fails = "Too many wait.";
		expect(await reason(send(one))).toBe("Too many wait.");
		one.running.sessions.clear();
		expect(await reason(send(one))).toContain("has ended");
		expect(one.sent).toEqual([]);
	});

	test("to a worker still queued is refused", async () => {
		const one = scene();
		await one.dispatch.change({ kind: "limit", limit: 1 });
		await one.dispatch.dispatch(issue("13"), issue("14"));
		await settle();
		expect((await one.ask({ command: "send", worker: "GH-14", text: "Go on." }).run())!.reason).toContain("has not started yet");
	});
});

describe("a follow-up to a worker approved outside the plan (issue 1529)", () => {
	const session = (name: string | null): FollowUpSession => ({ id: name ?? "shell", agent: "codex", name, conversation: null, block: null, state: null, worked: false, asks: false });

	/** The person starts GH-12 outside whatever plan there is, and its agents run there. */
	async function alone(one: ReturnType<typeof scene>, agents: (string | null)[] = ["Codex"], more: object = {}) {
		const request = one.delegate("GH-12", "New work.", more);
		expect(await request.run()).toBeNull();
		expect(await one.crew.decideAsk({ repository: REPOSITORY, id: request.id, approve: true })).toEqual({ outcome: "done" });
		await settle();
		one.running.sessions.set(pathOf("12"), agents.map(session));
		return one;
	}

	/** Send GH-12 a message, and give why it waits, or null when it goes by itself. */
	async function held(one: ReturnType<typeof scene>) {
		const reply = await one.ask({ command: "send", worker: "GH-12", text: "Fix the check." }).run();
		expect(reply === null).toBe(one.sent.at(-1)!.why !== null);
		return one.sent.at(-1)!.why;
	}

	test("goes without another press, with no plan approved and beside one, also after a new plan and Clear plan", async () => {
		const one = await alone(scene());
		expect(await held(one)).toBeNull();
		const { proposed } = await one.propose(FIX_TASK);
		await one.approve(proposed.id);
		expect(await held(one)).toBeNull();
		await one.crew.decide({ repository: REPOSITORY, planId: proposed.id, decision: "clear" });
		expect(await held(one)).toBeNull();
	});

	test("waits while another agent runs there, and goes to the approved one where both do", async () => {
		const one = await alone(scene(), ["Claude Code"]);
		expect(await held(one)).toBe("You approved this worker for Codex.");
		one.running.sessions.set(pathOf("12"), [session("Claude Code"), session("Codex")]);
		expect(await held(one)).toBeNull();
		expect(one.sent.at(-1)!.agent).toBe("Codex");
	});

	test("is judged by the agent approved where the plan's row names another", async () => {
		const one = await approved([{ ...TASK, agent: "Claude Code" }]);
		await alone(one, ["Claude Code"], { agent: "Codex" });
		expect(await held(one)).toBe("You approved this worker for Codex.");
		one.running.sessions.set(pathOf("12"), [session("Codex")]);
		expect(await held(one)).toBeNull();
	});

	test("goes to the agent that took the worker over at a limit", async () => {
		const one = await alone(scene(), ["Claude Code"]);
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, switches: [{ worktree: pathOf("12"), history: [{ agent: "Codex", provider: "openai", account: "a" }, { agent: "Claude Code", provider: "anthropic", account: "b" }] }] }));
		expect(await held(one)).toBeNull();
	});

	test("waits under the provider rules all the same", async () => {
		const one = await alone(scene());
		one.running.followUpsOff = ["codex"];
		expect(await held(one)).toContain("follow-ups");
	});

	test("is judged as before once the person adds the worker to a plan, and after Remove", async () => {
		const one = await alone(await approved([FIX_TASK]));
		expect(await one.add(pathOf("12"))).toEqual({ outcome: "done" });
		expect(one.dispatch.saved().workers.find(worker => worker.worktree === pathOf("12"))).not.toHaveProperty("approvedAlone");
		expect(await one.remove("GH-12")).toEqual({ outcome: "done" });
		expect(await held(one)).toBe("This worker is not in the approved plan.");
	});

	test("a task handed out inside the plan carries no approval of its own", async () => {
		const one = await approved([{ ...TASK, agent: "Codex" }]);
		await one.delegate("GH-12", TASK.brief).run();
		await settle();
		expect(one.dispatch.saved().workers[0]).toMatchObject({ delegated: "GH-12" });
		expect(one.dispatch.saved().workers[0]).not.toHaveProperty("approvedAlone");
	});

	test("the approval is kept with the worker over a restart, and no request can set it", async () => {
		const one = await alone(scene());
		expect(readDispatchedWorkers(JSON.parse(JSON.stringify(one.dispatch.saved().workers)))).toMatchObject([{ approvedAlone: true }]);
		const task = { tracker: "github", key: "12", workflow: null, agent: "Codex", delegated: "GH-12", approvedAlone: true };
		expect(readDispatchTask(task)).not.toHaveProperty("approvedAlone");
		expect(readSavedTask(task)).toHaveProperty("approvedAlone", true);
		expect(readSavedTask({ ...task, delegated: undefined })).not.toHaveProperty("approvedAlone");
	});
});

describe("why a request waits, for the note beside it (issue 1555)", () => {
	const SEND = { command: "send", worker: "GH-12", text: "Fix the check." } as const;
	const note = (one: ReturnType<typeof scene>, id: string, command: "send" | "delegate" | "wait") => one.crew.note(ORCHESTRATOR, { id, command } as CrewCommandRequest);
	const card = (id: string, change: Partial<FollowUpView> = {}): FollowUpView =>
		({ id, worktree: pathOf("12"), from: "orchestrator", text: SEND.text, reason: "This worker is not in the approved plan.", send: "send", held: false, sending: false, ...change });

	/** A `send` to a worker no plan has, which the person holds. */
	async function held() {
		const one = scene();
		one.dispatch.worktrees.push(linked("12"));
		one.running.asleep = true;
		const request = one.ask(SEND);
		expect(await request.run()).toBeNull();
		one.running.cards = [card(request.id)];
		return { one, id: request.id };
	}

	test("a `send` names the button on the worker's card, and follows what the card says", async () => {
		const { one, id } = await held();
		expect(await note(one, id, "send")).toBe("it waits for the person to press Send now on the worker's card. This worker is not in the approved plan.");
		one.running.cards = [card(id, { reason: "You approved this worker for Codex." })];
		expect(await note(one, id, "send")).toBe("it waits for the person to press Send now on the worker's card. The person approved this worker for Codex.");
		one.running.cards = [card(id, { reason: "Orchestration is off.", send: null })];
		expect(await note(one, id, "send")).toBe("it waits. Orchestration is off.");
		expect(await note(one, id, "wait")).toBeNull();
	});

	test("a `send` the person pressed, still queued for its agent, has none", async () => {
		const { one, id } = await held();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, followUps: saved.followUps!.map(({ ask: _ask, ...entry }) => ({ ...entry, approved: true as const })) }));
		one.running.cards = [card(id, { reason: "It is working. The message goes when it is done.", send: null })];
		expect(await note(one, id, "send")).toBeNull();
		one.running.cards = [];
		expect(await note(one, id, "send")).toBeNull();
	});

	test("a `delegate` names Start it on its task, and has none once decided", async () => {
		const one = scene();
		const request = one.delegate("GH-13", "New work.");
		expect(await request.run()).toBeNull();
		expect(await note(one, request.id, "delegate")).toBe("it waits for the person to press Start it on GH-13 under Outside the plan. No plan is approved.");
		one.asking.on = false;
		expect(await note(one, request.id, "delegate")).toBe("it waits. Orchestration is off.");
		one.asking.on = true;
		await one.crew.decideAsk({ repository: REPOSITORY, id: request.id, approve: false });
		expect(await note(one, request.id, "delegate")).toBeNull();
	});

	test("a request accepted at once has none", async () => {
		const one = await approved([TASK]);
		const request = one.delegate("GH-12", TASK.brief);
		expect(await request.run()).toMatchObject({ outcome: "answered" });
		expect(await note(one, request.id, "delegate")).toBeNull();
	});
});

describe("a decision from a phone", () => {
	const GONE = "This phone was removed.";

	test("is not made when the phone may not make it by the time its turn comes", async () => {
		const one = scene();
		const { proposed } = await one.propose(NEW_TASK);
		const decision = { repository: REPOSITORY, planId: proposed.id, decision: "approve" as const, revision: proposed.revision, rows: proposed.rows };
		let gone: string | null = null;
		const answer = one.crew.decide(decision, () => gone);
		gone = GONE;
		expect(await answer).toEqual({ outcome: "refused", message: GONE });
		expect(one.issues).toEqual([]);
		expect((await one.view()).proposed).not.toBeNull();
	});

	test("makes no further issue once the phone may not make one", async () => {
		let gone: string | null = null;
		const one = scene({ create: async request => {
			gone = GONE;
			return { outcome: "created", key: "91", url: "https://example.test", title: request.title, bodyCut: false, labels: [], notSet: [], problem: null };
		} });
		const { proposed } = await one.propose(NEW_TASK, { ...NEW_TASK, title: "Document it again", newIssue: { title: "Another", body: "x" } });
		const answer = await one.crew.decide({ repository: REPOSITORY, planId: proposed.id, decision: "approve", revision: proposed.revision, rows: proposed.rows }, () => gone);
		expect(answer).toEqual({ outcome: "refused", message: GONE });
		expect(one.issues).toHaveLength(1);
		// The issue made is kept on its task, so approving again makes no second one.
		expect((await one.view()).proposed!.rows.map(row => row.issue.kind)).toEqual(["use", "new"]);
	});
});

describe("a worker's question (issue 1242)", () => {
	const question = (digit: number, worktree: string, text = "Which port?"): CrewQuestion => ({ session: "Codex", id: id(900 + digit), repository: REPOSITORY, worktree: `id:${worktree}`, path: worktree, name: "Codex", text, askedAt: digit, waiting: true });

	/** An approved plan with issue 12 handed out to Codex, which asks. */
	async function asked() {
		const one = await approved([{ ...TASK, agent: "Codex" }]);
		await one.delegate("GH-12", TASK.brief).run();
		one.running.sessions.set(pathOf("12"), [{ id: "Codex", agent: "codex", name: "Codex", conversation: null, block: null, state: null, worked: false, asks: false }]);
		const first = question(1, pathOf("12"));
		one.questions.push(first);
		return { one, first };
	}

	const wait = async (one: ReturnType<typeof scene>) => {
		const request = one.ask({ command: "wait" });
		return { request, event: (await request.run())?.event ?? null };
	};
	const received = async (one: ReturnType<typeof scene>) => {
		one.crew.present(ORCHESTRATOR, new Set());
		await settle();
	};
	const answer = (one: ReturnType<typeof scene>, questionId: string, text = "8080.", worker = "GH-12") => one.ask({ command: "send", worker, text, questionId });

	test("reaches wait once, also over a restart", async () => {
		const { one, first } = await asked();
		const event = { type: "question", worker: "GH-12", questionId: first.id, text: "Which port?" };
		const given = await wait(one);
		expect(given.event).toEqual(event);
		one.restart();
		await settle();
		expect((await given.request.run())!.event).toEqual(event);
		await received(one);
		expect((await wait(one)).event).toBeNull();
		expect(one.dispatch.saved().crewPlan!.asked).toEqual([{ id: first.id, session: "orchestrator" }]);
	});

	test("is told again to the next orchestrator once the one that got it ended", async () => {
		const { one, first } = await asked();
		await wait(one);
		await received(one);
		one.alive.clear();
		one.alive.add("next");
		one.asking.session = "next";
		const request = one.ask({ command: "wait" }, { session: "next", repository: REPOSITORY });
		expect((await request.run())!.event).toMatchObject({ questionId: first.id });
		one.crew.present({ session: "next", repository: REPOSITORY }, new Set());
		await settle();
		expect(await one.ask({ command: "wait" }, { session: "next", repository: REPOSITORY }).run()).toBeNull();
	});

	test("is told to the next orchestrator while the first one's shell is still open", async () => {
		const { one, first } = await asked();
		await wait(one);
		await received(one);
		one.alive.add("next");
		one.asking.session = "next";
		expect((await one.ask({ command: "wait" }, { session: "next", repository: REPOSITORY }).run())!.event).toMatchObject({ questionId: first.id });
	});

	test("that stopped waiting before the answer is told again once it is asked again", async () => {
		const { one, first } = await asked();
		await wait(one);
		await received(one);
		one.questions.splice(0);
		expect(await answer(one, first.id).run()).toMatchObject({ reason: "The agent no longer asks this question." });
		one.questions.push(first);
		expect((await wait(one)).event).toMatchObject({ questionId: first.id });
	});

	test("answered while it waited to be read is not given to a new wait", async () => {
		const { one, first } = await asked();
		await wait(one);
		one.questions.splice(0);
		one.asking.session = "next";
		expect(await one.ask({ command: "wait" }, { session: "next", repository: REPOSITORY }).run()).toBeNull();
		expect(one.dispatch.saved().crewPlan).toMatchObject({ events: [] });
		expect(first.id).toBeDefined();
	});

	test("of a worker the orchestrator did not hand out is the person's", async () => {
		const one = await approved();
		one.questions.push(question(2, "/w/elsewhere"));
		expect((await wait(one)).event).toBeNull();
	});

	test("is answered by the orchestrator once, and the same request read again is accepted", async () => {
		const { one, first } = await asked();
		const request = answer(one, first.id);
		expect(await request.run()).toMatchObject({ outcome: "answered" });
		expect(one.asking.answers).toEqual([[first.id, "orchestrator", "8080."]]);
		expect(one.dispatch.saved().workers[0]!.lastAnswer).toEqual({ id: first.id, by: "orchestrator", question: "Which port?", text: "8080." });
		// The app quit before the reply was written.
		expect(await request.run()).toMatchObject({ outcome: "answered" });
		expect(await answer(one, first.id, "3000.").run()).toMatchObject({ reason: "The orchestrator answered this question first." });
		expect(one.asking.answers).toHaveLength(1);
	});

	test("the person answered first is not written over", async () => {
		const { one, first } = await asked();
		one.questions.splice(0);
		await one.dispatch.runner.said(REPOSITORY, pathOf("12"), { lastAnswer: { id: first.id, by: "person", question: first.text, text: "3000." } });
		expect(await answer(one, first.id).run()).toMatchObject({ outcome: "refused", reason: "This question was answered already." });
		expect(one.asking.answers).toEqual([]);
	});

	test("is held from the person only while the orchestrator alone may answer it and runs, as the setting stands now", async () => {
		const { one, first } = await asked();
		const judged = () => one.crew.judge(first);
		expect(await judged()).toEqual({});
		one.asking.answerers = "orchestrator";
		expect(await judged()).toEqual({ held: true });
		one.asking.runs = false;
		expect(await judged()).toEqual({});
		one.asking.runs = true;
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		expect(await judged()).toEqual({});
		await one.crew.pause({ repository: REPOSITORY, paused: false });
		one.running.followUpsOff = ["codex"];
		expect(await judged()).toEqual({});
		one.running.followUpsOff = [];
		expect(await one.crew.judge(question(3, "/w/elsewhere"))).toEqual({});
		one.asking.answerers = "person";
		expect(await judged()).toEqual({});
	});

	test("waits on the person when only they may answer it, or once no orchestrator is at work on it (issue 1514)", async () => {
		const { one, first } = await asked();
		const whose = (each = first) => one.crew.personsQuestion(each);
		const orchestrator = (state: string | null) => {
			const rest = one.dispatch.sessions.filter(session => session.id !== "orchestrator");
			one.dispatch.sessions.splice(0, Infinity, ...rest, { id: "orchestrator", path: REPOSITORY, repository: REPOSITORY, kind: "agent", state: { kind: "running" }, status: state === null ? null : { state }, children: [] } as unknown as TerminalSession);
		};
		orchestrator("working");
		expect(await whose()).toBeNull();
		orchestrator("done");
		expect(await whose()).toBe("unled");
		one.asking.runs = false;
		expect(await whose()).toBe("unled");
		one.asking.runs = true;
		orchestrator("working");

		// The orchestrator's own, and one from outside the plan.
		expect(await whose(question(3, REPOSITORY))).toBe("now");
		expect(await whose(question(4, "/w/elsewhere"))).toBe("now");
		one.asking.answerers = "person";
		expect(await whose()).toBe("now");
		one.asking.answerers = "both";
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		expect(await whose()).toBe("now");
		await one.crew.pause({ repository: REPOSITORY, paused: false });
		expect(await whose()).toBeNull();
		await answer(one, first.id, "ASK THE PERSON").run();
		expect(await whose()).toBe("now");
	});

	test("is refused to the orchestrator for each thing that leaves it to the person", async () => {
		const { one, first } = await asked();
		const reason = async (more: { worker?: string; text?: string } = {}) => (await answer(one, first.id, more.text, more.worker).run())!.reason;
		expect(await reason({ worker: "GH-99" })).toBe("That question is not from GH-99.");
		one.asking.answerers = "person";
		expect(await reason()).toBe("Settings, Orchestration lets only the person answer workers' questions.");
		one.asking.answerers = "both";
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		expect(await reason()).toBe(PAUSED);
		await one.crew.pause({ repository: REPOSITORY, paused: false });
		one.running.followUpsOff = ["codex"];
		expect(await reason()).toContain("follow-ups");
		one.running.followUpsOff = [];
		await one.crew.decide({ repository: REPOSITORY, planId: (await one.view()).approved!.id, decision: "clear" });
		expect(await reason()).toBe("No plan is approved. The person answers on the card.");
		expect(one.asking.answers).toEqual([]);
	});

	test("the orchestrator passes on goes to the person, and it cannot answer it after", async () => {
		const { one, first } = await asked();
		one.asking.answerers = "orchestrator";
		expect(await answer(one, first.id, "ask the person: it is not in the plan").run()).toMatchObject({ outcome: "refused", reason: `To leave it to the person, send ${PASS_WORDS} and nothing else.` });
		expect(await answer(one, first.id, "Ask the person.\n").run()).toMatchObject({ outcome: "answered" });
		expect(await one.crew.judge(first)).toEqual({ passed: true });
		expect(await answer(one, first.id).run()).toMatchObject({ reason: "You left this question to the person." });
		expect(one.asking.answers).toEqual([]);
		one.restart();
		await settle();
		expect(await one.crew.judge(first)).toEqual({ passed: true });
	});
});

describe("for an orchestrator that takes over (issue 1249)", () => {
	const next = { session: "next", repository: REPOSITORY };
	const status = async (one: ReturnType<typeof scene>) => (await one.ask({ command: "status" }, next).run())!.status as Record<string, unknown>;

	test("the facts name the plan, each task, and the plan sent back that nobody read", async () => {
		const one = scene();
		const { proposed } = await one.propose(TASK);
		await one.crew.decide({ repository: REPOSITORY, planId: proposed.id, decision: "send-back", revision: proposed.revision, comment: "Split it." });
		expect((await one.crew.facts(REPOSITORY, "orchestrator")).decisions).toEqual(["The person sent the plan back with: Split it."]);
		// Another session's replies are not its decisions.
		expect((await one.crew.facts(REPOSITORY, "someone else")).decisions).toEqual([]);
	});

	test("a question left to the person is said to be theirs, and never given to the new one", async () => {
		const one = await approved([{ ...TASK, agent: "Codex" }]);
		await one.delegate("GH-12", TASK.brief).run();
		one.running.sessions.set(pathOf("12"), [{ id: "Codex", agent: "codex", name: "Codex", conversation: null, block: null, state: null, worked: false, asks: false }]);
		const question: CrewQuestion = { session: "Codex", id: id(901), repository: REPOSITORY, worktree: `id:${pathOf("12")}`, path: pathOf("12"), name: "Codex", text: "Which port?", askedAt: 1, waiting: true };
		one.questions.push(question);
		one.asking.answerers = "orchestrator";
		await one.ask({ command: "send", worker: "GH-12", text: PASS_WORDS, questionId: question.id }).run();
		expect((await one.crew.facts(REPOSITORY, "orchestrator")).questions).toEqual([{ id: question.id, worker: "GH-12", text: "Which port?", passed: true }]);
		one.asking.session = "next";
		expect(await one.ask({ command: "wait" }, next).run()).toBeNull();
	});

	test("the facts say what each task is at", async () => {
		const one = await approved([TASK, { ...TASK, title: "Then", issue: "GH-13" }]);
		await one.delegate("GH-12", "Make the port 8080.").run();
		await one.dispatch.runner.said(REPOSITORY, pathOf("12"), { report: "Half done." });
		const { tasks, proposed, goal } = await one.crew.facts(REPOSITORY, null);
		expect([goal, proposed]).toEqual(["Fix the port.", false]);
		expect(tasks).toMatchObject([{ worker: "GH-12", state: "running", report: "Half done.", agent: "Codex" }, { worker: "GH-13", state: "not handed out", report: null }]);
	});

	test("the facts name who took a worker over, and tell a queued message from one that waits", async () => {
		const one = await approved([{ ...TASK, agent: "Codex" }]);
		await one.delegate("GH-12", TASK.brief).run();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({
			...saved,
			workers: saved.workers.map(worker => ({ ...worker, agent: "Claude Code" })),
			followUps: [{ id: "a", worktree: pathOf("12"), from: "orchestrator", text: "Fix it." }, { id: "b", worktree: pathOf("12"), from: "orchestrator", text: "Rewrite it.", ask: { session: "orchestrator", why: "Outside." } }],
		}));
		const { tasks, waiting } = await one.crew.facts(REPOSITORY, null);
		expect(tasks).toMatchObject([{ worker: "GH-12", agent: "Claude Code" }]);
		expect(waiting).toEqual([`Queued, it goes by itself: a message to the worker in ${pathOf("12")}: Fix it.`, `For the person: a message to the worker in ${pathOf("12")}: Rewrite it.`]);
	});

	test("a plan a newer one replaced is nothing the person decided", async () => {
		const one = scene();
		await one.propose(TASK);
		await one.propose(FIX_TASK);
		expect((await one.crew.facts(REPOSITORY, "orchestrator")).decisions).toEqual([]);
	});

	test("status has the proposed plan and the reports, and says what a reply too long leaves out", async () => {
		const one = await approved();
		await one.delegate("GH-12", "Make the port 8080.").run();
		await one.dispatch.runner.said(REPOSITORY, pathOf("12"), { report: "Half done." });
		await one.propose(FIX_TASK);
		one.asking.session = "next";
		const all = await status(one);
		expect(all).toMatchObject({ workers: [{ worker: "GH-12", report: "Half done." }], proposed: { tasks: [{ branch: "fix-typo" }] } });
		expect(all).not.toHaveProperty("omitted");
		await one.dispatch.runner.said(REPOSITORY, pathOf("12"), { report: "x".repeat(CREW_RECORD_LIMIT) });
		const short = await status(one);
		expect(short.omitted).toEqual(["reports"]);
		expect(short.workers).toMatchObject([{ worker: "GH-12" }]);
		expect((short.workers as Record<string, unknown>[])[0]).not.toHaveProperty("report");
		expect(short).toHaveProperty("proposed");
	});
});

describe("what wait says of a worker's end (issue 1242)", () => {
	async function started() {
		const one = await approved();
		await one.delegate("GH-12", "Make the port 8080.").run();
		return one;
	}

	const finish = (one: Awaited<ReturnType<typeof started>>) => one.read({ 12: {} });
	const event = async (one: Awaited<ReturnType<typeof started>>) => (await one.ask({ command: "wait" }).run())!.event as Record<string, unknown>;

	test("is its report, branch, pull request and checks, kept over a restart", async () => {
		const one = await started();
		await one.dispatch.runner.said(REPOSITORY, pathOf("12"), { report: "Port is 8080. Tests pass." });
		await finish(one);
		one.restart();
		await settle();
		expect(await event(one)).toMatchObject({
			type: "finished", worker: "GH-12", report: "Port is 8080. Tests pass.",
			pullRequest: { number: 7, url: "https://example.test/7", state: "open" }, checks: "passed",
		});
		expect((await one.view()).approved).not.toBeNull();
	});

	test("is not lost when another ends while a wait is answered", async () => {
		const one = await approved([TASK, { ...TASK, title: "Other", issue: "GH-13" }]);
		for (const worker of ["GH-12", "GH-13"]) await one.delegate(worker, "Make the port 8080.").run();
		await finish(one);
		// Dispatch tells of the second one while the first wait reads and writes.
		const [first] = await Promise.all([event(one), (async () => {
			await one.read({ 12: {}, 13: {} });
		})()]);
		expect(first.worker).toBe("GH-12");
		one.crew.present(ORCHESTRATOR, new Set());
		await settle();
		expect((await event(one)).worker).toBe("GH-13");
	});

	test("says there is no report, and sends the rest", async () => {
		const one = await started();
		await finish(one);
		const told = await event(one);
		expect(told).toMatchObject({ report: null, checks: "passed" });
		expect(told.text).toEndWith(" It left no report.");
	});

	test("the next issue of the plan starts once the one that blocks it is closed", async () => {
		const one = await approved([TASK, { ...TASK, title: "Then", issue: "GH-13" }]);
		one.dispatch.tracker.open = [listedIssue("12"), listedIssue("13", ["12"])];
		await one.delegate("GH-12", "Make the port 8080.").run();
		await one.delegate("GH-13", "Make the port 8080.").run();
		expect(one.dispatch.created.map(request => request.name)).toEqual(["github:12"]);
		one.dispatch.tracker.open = [listedIssue("13")];
		one.dispatch.tracker.closed.add("12");
		one.dispatch.runner.fetched(REPOSITORY);
		await settle();
		expect(one.dispatch.created.map(request => request.name)).toEqual(["github:12", "github:13"]);
	});
});

describe("a race at approval (issue 1325)", () => {
	const RACERS = [{ agent: "Claude Code" }, { agent: "Codex" }];
	const raced = (rows: CrewRow[]): CrewRow[] => rows.map(({ model: _model, effort: _effort, ...row }) => row.issue.kind === "new" ? row : { ...row, agent: "", racers: RACERS });
	const limit = (one: ReturnType<typeof scene>, to: number) => one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, limit: to }));

	/** Propose a task to race beside one whose issue approval would make, then approve. */
	async function refusedFor(change: (one: ReturnType<typeof scene>) => unknown, why: string) {
		const one = scene();
		const { proposed } = await one.propose(NEW_TASK, TASK);
		await change(one);
		expect(await one.approve(proposed.id, raced(proposed.rows))).toEqual({ outcome: "refused", message: `Fix the port: ${why}` });
		expect(one.issues).toEqual([]);
		expect((await one.view()).proposed).toMatchObject({ revision: proposed.revision, rows: proposed.rows });
		expect((await one.view()).approved).toBeNull();
	}

	test("wider than Workers at once is not approved, and nothing is made", () =>
		refusedFor(one => limit(one, 1), "A race of 2 agents needs 2 places, and Workers at once is 1. Raise it or pick fewer agents."));

	test("with a tool the Timber found does not run is not approved", () => refusedFor(
		one => one.dispatch.parts.arenas.tools = async () => ({ state: "listed", tools: [{ tool: "claude", effort: true, interactive: true }] }),
		"Codex cannot race. The Timber found does not run it in an arena.",
	));

	test("on a Timber with no arenas is not approved", () =>
		refusedFor(one => one.dispatch.arenas.list = "unsupported", "The Timber found has no arenas for apps."));

	test("approved while it fits is still refused at delegate once the limit is lowered", async () => {
		const one = scene();
		const { proposed } = await one.propose(TASK);
		expect(await one.approve(proposed.id, raced(proposed.rows))).toEqual({ outcome: "done" });
		await limit(one, 1);
		expect((await one.delegate("GH-12", TASK.brief).run())!.reason).toBe("A race of 2 agents needs 2 places, and Workers at once is 1. Raise it or pick fewer agents.");
		expect(one.dispatch.saved().queue).toEqual([]);
		expect(one.dispatch.arenas.asked).toEqual([]);
	});
});

describe("a worker added while it runs (issue 1341)", () => {
	const PULL = (key: string, change: object = {}) => ({ path: pathOf(key), branch: `GH-${key}`, outcome: "found", pullRequest: { number: 7, url: "https://example.test/7", state: "open", headCommit: "abcdef1", checks: { summary: "passing", runs: [], pending: 0 }, ...change } }) as unknown as PullRequestEntry;

	test("makes a plan of only it, handed out, and starts, types and closes nothing", async () => {
		const one = scene();
		one.start(linked("12"), "Claude Code");
		expect(await one.add(pathOf("12"))).toEqual({ outcome: "done" });
		expect((await one.view()).approved).toEqual({
			id: "plan-1", goal: "",
			rows: [{ id: 1, title: "GH-12", brief: ADDED_BRIEF, issue: { kind: "use", tracker: "github", key: "12" }, agent: "Claude Code", delegatedBy: "added", added: {} }],
		});
		expect(one.dispatch.saved().workers).toMatchObject([{ worktree: pathOf("12"), delegated: "GH-12", added: "outside", place: true }]);
		expect([one.dispatch.created, one.dispatch.opened, one.sent]).toEqual([[], [], []]);
		expect((await one.ask({ command: "status" }).run())!.status).toMatchObject({ workers: [{ worker: "GH-12", state: "running", agent: "Claude Code", role: "implementer" }], plan: [{ worker: "GH-12", handedOut: true }] });
	});

	test("takes no place", async () => {
		const one = scene();
		one.start(linked("12"), "Codex");
		const before = (await one.dispatch.state()).taken;
		await one.add(pathOf("12"));
		expect((await one.dispatch.state()).taken).toBe(before);
	});

	test("joins an approved plan beside its tasks, and holds after a restart", async () => {
		const one = await approved([FIX_TASK]);
		one.start(linked("12"), "Codex");
		expect(await one.add(pathOf("12"))).toEqual({ outcome: "done" });
		one.restart();
		expect((await one.view()).approved!.rows.map(row => [row.title, row.added])).toEqual([["Fix a typo", undefined], ["GH-12", {}]]);
	});

	test("that the plan already held keeps that task, which Remove puts back", async () => {
		const one = await approved([TASK]);
		const task = (await one.view()).approved!.rows[0]!;
		one.start(linked("12"), "Claude Code");
		expect(await one.add(pathOf("12"))).toEqual({ outcome: "done" });
		expect((await one.view()).approved!.rows).toMatchObject([{ id: 1, title: "Fix the port", agent: "Claude Code", delegatedBy: "added" }]);
		expect(await one.remove("GH-12")).toEqual({ outcome: "done" });
		expect((await one.view()).approved!.rows).toEqual([task]);
		expect(one.dispatch.saved().workers).toEqual([]);
	});

	test("is refused with why, and one refused adds none", async () => {
		const one = scene();
		one.start(linked("12"), "Codex");
		one.start(linked("13"));
		one.start(linked("14"), "Codex", "Claude Code");
		one.start({ ...unlinked("own"), path: REPOSITORY }, "Codex");
		one.start(unlinked("by-hand"), "Codex");
		const why = async (...paths: string[]) => (await one.add(...paths) as { message?: string }).message;
		expect(await why(pathOf("12"), pathOf("13"))).toBe(`GH-13: ${NOT_ADDED.none}`);
		expect(await why(pathOf("14"))).toBe(`GH-14: ${NOT_ADDED.several}`);
		expect(await why(REPOSITORY)).toBe(`own: ${NOT_ADDED.primary}`);
		expect(await why("/w/by-hand")).toBe(`by-hand: ${NOT_ADDED.notWorker}`);
		expect(await why("/w/gone")).toBe(NOT_ADDED.gone);
		one.running.asleep = true;
		expect(await why(pathOf("13"))).toBe(`GH-13: ${NOT_ADDED.asleep}`);
		expect((await one.view()).approved).toBeNull();
		expect(one.dispatch.saved().workers).toEqual([]);
	});

	test("is refused a second worktree of one issue, and delegate is refused for it", async () => {
		const one = scene();
		one.start(linked("12"), "Codex");
		one.start({ ...linked("12"), id: "/w/again", path: "/w/again", branch: "again" }, "Codex");
		await one.add(pathOf("12"));
		expect(await one.add("/w/again")).toEqual({ outcome: "refused", message: `again: GH-12 is the worker in ${pathOf("12")} already.` });
		expect(await one.delegate("GH-12", "Do it.").run()).toMatchObject({ outcome: "refused", reason: "GH-12 has a worker already. Ask the person." });
		expect(one.dispatch.created).toEqual([]);
	});

	test("has its questions and its finish told, each once, with no report said", async () => {
		const one = scene();
		const [session] = one.start(linked("12"), "Codex");
		one.questions.push({ session: session!.id, id: "q1", repository: REPOSITORY, path: pathOf("12"), worktree: pathOf("12"), text: "Which port?" } as CrewQuestion);
		await one.add(pathOf("12"));
		expect(await one.wait()).toMatchObject({ type: "question", worker: "GH-12", text: "Which port?" });
		expect(await one.wait()).toBeNull();
		one.dispatch.sessions.splice(0);
		one.dispatch.runner.terminalChanged({ id: session!.id, session: null });
		await settle();
		await one.read();
		const finished = await one.wait();
		expect(finished).toMatchObject({ type: "finished", worker: "GH-12" });
		expect(finished!.text).toEndWith("It left no report.");
		expect(await one.wait()).toBeNull();
	});

	test("with a pull request already is told of once, with the report it wrote, and its failing checks are not sent", async () => {
		const one = scene();
		one.pullRequests.push(PULL("12", { checks: { summary: "failing", runs: [{ name: "test", status: "failing", url: null }], pending: 0 } }));
		one.reports.set(pathOf("12"), "Done.");
		one.start(linked("12"), "Codex");
		await one.add(pathOf("12"));
		expect((await one.ask({ command: "status" }).run())!.status).toMatchObject({ workers: [{ worker: "GH-12", branch: linked("12").branch }], pullRequests: [{ worker: "GH-12", number: 7 }] });
		expect(await one.wait()).toMatchObject({ type: "finished", worker: "GH-12", report: "Done.", pullRequest: { number: 7 } });
		expect(await one.wait()).toBeNull();
		expect(one.dispatch.saved().checkReturns).toEqual([{ worktree: pathOf("12"), pull: 7, tries: 0, commits: [{ commit: "abcdef1", sent: [] }] }]);
	});

	test("is sent a follow-up by the plan's rules", async () => {
		const one = scene();
		one.start(linked("12"), "Codex");
		await one.add(pathOf("12"));
		await one.ask({ command: "send", worker: "GH-12", text: "Also fix the test." }).run();
		expect(one.sent).toMatchObject([{ worktree: pathOf("12"), agent: "Codex", why: null }]);
	});

	test("removed, is heard of no more, and nothing of it stops", async () => {
		const one = scene();
		const [session] = one.start(linked("12"), "Codex");
		await one.add(pathOf("12"));
		const before = one.dispatch.told.at(-1)!;
		expect(await one.remove("GH-12")).toEqual({ outcome: "done" });
		// Dispatch's state from before the Remove.
		one.crew.dispatchTold(before);
		await settle();
		expect([one.dispatch.saved().workers, one.dispatch.saved().crewPlan, one.dropped]).toEqual([[], { asks: [], replies: [], events: [], running: [], reported: [], pulls: [], asked: [], passed: [] }, [pathOf("12")]]);
		expect(one.dispatch.sessions).toEqual([session!]);
		one.dispatch.sessions.splice(0);
		one.dispatch.runner.terminalChanged({ id: session!.id, session: null });
		await settle();
		expect(await one.wait()).toBeNull();
		expect(await one.remove("GH-12")).toEqual({ outcome: "refused", message: "GH-12 was not added to the plan." });
	});

	test("removed, is not told of a failure from before", async () => {
		const one = scene();
		one.start(linked("12"), "Codex");
		await one.add(pathOf("12"));
		const before = one.dispatch.told.at(-1)!;
		await one.remove("GH-12");
		one.crew.dispatchTold({ ...before, workers: [], failures: [{ ...issue("12"), kind: "agent", message: "It did not start.", worktree: pathOf("12"), delegated: "GH-12" }] } as never);
		await settle();
		expect(one.dispatch.saved().crewPlan!.events).toEqual([]);
	});

	test("removed, mutes no worker handed out later at the same path", async () => {
		const one = await approved([TASK]);
		one.start(linked("12"), "Codex");
		await one.add(pathOf("12"));
		await one.remove("GH-12");
		one.dispatch.worktrees.splice(0);
		one.dispatch.sessions.splice(0);
		await one.delegate("GH-12", TASK.brief).run();
		const [worker] = one.dispatch.saved().workers;
		expect(worker).toMatchObject({ worktree: pathOf("12"), delegated: "GH-12" });
		for (const session of one.dispatch.sessions.splice(0)) one.dispatch.runner.terminalChanged({ id: session.id, session: null });
		await settle();
		await one.read();
		expect(await one.wait()).toMatchObject({ type: "finished", worker: "GH-12" });
	});

	test("that Dispatch started goes back to what it was when removed or the plan is cleared", async () => {
		const one = scene();
		await one.dispatch.dispatch(issue("12"));
		await settle();
		const [before] = one.dispatch.saved().workers;
		one.running.sessions.set(pathOf("12"), [{ id: "s1", agent: "codex", name: "Codex", conversation: null, block: null, state: null, worked: false, asks: false }]);
		one.dispatch.sessions.forEach(session => void Object.assign(session, { status: null }));
		expect(await one.add(pathOf("12"))).toEqual({ outcome: "done" });
		expect(one.dispatch.saved().workers).toMatchObject([{ delegated: "GH-12", added: "dispatch" }]);
		const { id: planId } = (await one.view()).approved!;
		expect(await one.crew.decide({ repository: REPOSITORY, planId, decision: "clear" })).toEqual({ outcome: "done" });
		expect(one.dispatch.saved().workers).toEqual([before!]);
		expect((await one.view()).approved).toBeNull();
	});

	test("is kept by a plan approved later, which says so and drops a task for the same worker", async () => {
		const one = scene();
		one.start(linked("12"), "Codex");
		await one.add(pathOf("12"));
		const { proposed, request } = await one.propose(FIX_TASK, TASK);
		expect(addedNote(await one.view())).toBe("Approving keeps the workers you added: GH-12. It drops the proposed task for the same: Fix the port.");
		expect(await one.approve(proposed.id)).toEqual({ outcome: "done" });
		expect((await one.view()).approved!.rows.map(row => [row.id, row.title, row.added !== undefined])).toEqual([[1, "Fix a typo", false], [3, "GH-12", true]]);
		const reply = await request.run();
		expect(reply!.decision).toBe("changed");
		expect(String(reply!.text)).not.toContain("GH-12");
	});
});

describe("timber crew add from any session (issue 1343)", () => {
	const OTHER = { session: "other", repository: REPOSITORY };
	const BRIEF = "Make the port 8080.";
	const start: AddAnswer = { approve: true, running: false, brief: BRIEF, agent: "Codex" };

	/** A scene with a session that is no orchestrator, which asks. */
	function asking(options: SceneOptions = {}) {
		const one = scene(options);
		one.alive.add("other");
		one.dispatch.sessions.push({ id: "other", repository: REPOSITORY, path: "/w/side", name: "Claude Code", kind: "agent", state: { kind: "exited" } } as unknown as TerminalSession);
		const add = (worker: string, text?: string, caller = OTHER) => one.ask({ command: "add", worker, ...(text === undefined ? {} : { text }) }, caller);
		const answer = async (id: string, decision: AddAnswer) => {
			const done = await one.crew.changeWorkers({ repository: REPOSITORY, change: { kind: "answer-add", id, answer: decision } });
			await settle();
			return done;
		};
		/** An add that waits for the person. */
		const waiting = async (worker: string, text?: string) => {
			const request = add(worker, text);
			expect(await request.run()).toBeNull();
			return request;
		};
		return Object.assign(one, { addWorker: add, answer, waiting });
	}

	test("it waits for the person, starting nothing and joining no plan, and says who asked", async () => {
		const one = asking();
		const request = await one.waiting("GH-12", BRIEF);
		expect(await request.run()).toBeNull();
		const view = await one.view();
		expect(view.adds).toEqual([{ id: request.id, session: "other", from: "Claude Code", path: "/w/side", worker: "GH-12", brief: BRIEF, agent: "Codex", heard: true }]);
		expect(view.approved).toBeNull();
		expect((await one.dispatch.parts.saved.read(REPOSITORY)).queue).toEqual([]);
		expect(one.dispatch.created).toEqual([]);
	});

	test("approved, it is in the plan and in Dispatch, status lists it, and the asking session is told", async () => {
		const one = asking();
		const request = await one.waiting("GH-12", BRIEF);
		expect(await one.answer(request.id, start)).toEqual({ outcome: "done" });
		expect(await request.run()).toMatchObject({ decision: "approved", text: "GH-12 is in the plan and in Dispatch's queue." });
		const view = await one.view();
		expect(view.adds).toBeUndefined();
		expect(view.approved!.rows).toMatchObject([{ title: "GH-12", brief: BRIEF, agent: "Codex", delegatedBy: request.id }]);
		expect(one.dispatch.created).toHaveLength(1);
		const status = (await one.ask({ command: "status" }).run())!.status as { plan: object[] };
		expect(status.plan).toMatchObject([{ worker: "GH-12", handedOut: true }]);
		expect((await one.crew.facts(REPOSITORY, "other")).decisions).toEqual([]);
	});

	test("without a file the person writes the brief, and the session hears what they changed", async () => {
		const one = asking();
		const request = await one.waiting("worker:fix-typo");
		expect((await one.view()).adds).toMatchObject([{ brief: "" }]);
		expect(await one.answer(request.id, { ...start, brief: "" })).toMatchObject({ outcome: "refused" });
		expect(await one.answer(request.id, { ...start, brief: "Fix the typo.", agent: "Claude Code" })).toEqual({ outcome: "done" });
		expect(await request.run()).toMatchObject({ decision: "changed", text: "The person wrote the brief. The person gave it to Claude Code." });
	});

	test("refused by the person, the session is told the reason and nothing is made", async () => {
		const one = asking();
		const request = await one.waiting("GH-12", BRIEF);
		expect(await one.answer(request.id, { approve: false, reason: "Not now." })).toEqual({ outcome: "done" });
		expect(await request.run()).toMatchObject({ outcome: "answered", decision: "rejected", text: "Not now." });
		expect((await one.view()).approved).toBeNull();
		expect(await one.answer(request.id, start)).toEqual({ outcome: "refused", message: ADD_REQUEST_TEXT.gone });
	});

	test("Orchestration off or no orchestrator is said, with what to do, and a request that waits is kept while off", async () => {
		const one = asking();
		one.asking.runs = false;
		expect(await one.addWorker("GH-12").run()).toMatchObject({ outcome: "refused", reason: ADD_REQUEST_TEXT.noOrchestrator });
		one.asking.runs = true;
		const request = await one.waiting("GH-12", BRIEF);
		one.asking.on = false;
		expect(await request.run()).toBeNull();
		expect(await one.addWorker("GH-13").run()).toMatchObject({ outcome: "refused", reason: CREW_OFF });
		expect((await one.view()).adds).toHaveLength(1);
	});

	test("every other command stays the orchestrator's", async () => {
		const one = asking();
		for (const request of [{ command: "propose", text: planFile(TASK) }, { command: "delegate", worker: "GH-12", text: BRIEF }, { command: "send", worker: "GH-12", text: "More." }, { command: "wait" }, { command: "status" }]) {
			expect(await one.ask(request, OTHER).run()).toMatchObject({ outcome: "refused", reason: NOT_ORCHESTRATOR });
		}
	});

	test("nothing is added twice: in the plan, queued, proposed, or waiting already", async () => {
		const one = asking();
		const first = await one.waiting("GH-12", BRIEF);
		one.alive.add("third");
		const third = { session: "third", repository: REPOSITORY };
		expect(await one.addWorker("GH-12", BRIEF, third).run()).toMatchObject({ reason: "GH-12 waits for the person's approval already, asked by Claude Code." });
		// The same session asking with another brief replaces its own.
		const again = await one.waiting("GH-12", "Another brief.");
		expect(await first.run()).toMatchObject({ outcome: "refused", reason: ADD_REQUEST_TEXT.replaced });
		expect((await one.view()).adds).toMatchObject([{ id: again.id }]);
		expect(await one.answer(again.id, start)).toEqual({ outcome: "done" });
		expect(await one.addWorker("GH-12").run()).toMatchObject({ outcome: "refused" });
		await one.propose(NEW_TASK, FIX_TASK);
		expect(await one.addWorker("worker:fix-typo").run()).toMatchObject({ reason: `worker:fix-typo: ${ADD_REQUEST_TEXT.proposed}` });
	});

	test("a task in the approved plan, or waiting outside it, is not asked for again", async () => {
		const one = asking();
		const { proposed } = await one.propose(TASK);
		expect(await one.approve(proposed.id)).toEqual({ outcome: "done" });
		expect(await one.addWorker("GH-12").run()).toMatchObject({ reason: "GH-12 is in the plan already." });
		expect(await one.delegate("GH-13", BRIEF).run()).toBeNull();
		expect(await one.addWorker("GH-13").run()).toMatchObject({ reason: `GH-13: ${ADD_REQUEST_TEXT.asked}` });
	});

	test("a task of the plan that was started by hand is added, and keeps what it said for Remove", async () => {
		const one = asking();
		const { proposed } = await one.propose(TASK);
		await one.approve(proposed.id);
		one.start(linked("12"), "Codex");
		const request = await one.waiting("GH-12");
		expect(await one.answer(request.id, { approve: true, running: true })).toEqual({ outcome: "done" });
		expect((await one.view()).approved!.rows).toMatchObject([{ delegatedBy: "added", added: { before: { brief: TASK.brief } } }]);
	});

	test("a worker told of before is told of again once an add hands it out", async () => {
		const one = asking();
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, crewPlan: { asks: [], replies: [], events: [], running: [], asked: [], passed: [], reported: ["GH-12"], pulls: [] } }));
		const request = await one.waiting("GH-12", BRIEF);
		expect(await one.answer(request.id, start)).toEqual({ outcome: "done" });
		expect((await one.dispatch.parts.saved.read(REPOSITORY)).crewPlan!.reported).toEqual([]);
	});

	test("a worktree with no agent is no worker: approving says why and leaves the request as it was", async () => {
		const one = asking();
		const request = await one.waiting("GH-12", BRIEF);
		one.dispatch.worktrees.push(linked("12"));
		expect(await one.answer(request.id, start)).toEqual({ outcome: "refused", message: `GH-12: ${NOT_ADDED.none}` });
		expect((await one.view()).adds).toMatchObject([{ brief: BRIEF, agent: "Codex" }]);
		expect((await one.view()).adds![0]!.running).toBeUndefined();
	});

	test("a worker that went after the request is shown as a task before anything is done", async () => {
		const one = asking();
		one.start(linked("12"), "Codex");
		const request = await one.waiting("GH-12", BRIEF);
		one.dispatch.worktrees.length = 0;
		one.dispatch.sessions.length = 0;
		expect(await one.answer(request.id, { approve: true, running: true })).toMatchObject({ message: "GH-12 has no worker now. Look at the request again." });
		expect((await one.view()).adds).toMatchObject([{ agent: "Codex", brief: BRIEF }]);
		expect((await one.view()).adds![0]!.running).toBeUndefined();
		expect((await one.view()).approved).toBeNull();
	});

	test("a request that cannot be taken is refused with the reason", async () => {
		const one = asking();
		expect(await one.addWorker("nonsense").run()).toMatchObject({ outcome: "refused", reason: expect.stringContaining("is not a worker") });
		expect(await one.addWorker("ENG-42").run()).toMatchObject({ reason: "Write ENG-42 as linear:ENG-42 or jira:ENG-42." });
		expect(await one.addWorker("worker:123").run()).toMatchObject({ outcome: "refused" });
		expect(await one.addWorker("GH-12", "x".repeat(4001)).run()).toMatchObject({ reason: "The brief is longer than 4000 characters." });
		one.dispatch.worktrees.push(linked("14"));
		expect(await one.addWorker("GH-14").run()).toMatchObject({ reason: `GH-14: ${NOT_ADDED.none}` });
	});

	test("a worker that runs is added as Add to plan does, with nothing started", async () => {
		const one = asking();
		one.start(linked("12"), "Codex");
		const request = await one.waiting("GH-12");
		expect((await one.view()).adds).toMatchObject([{ worker: "GH-12", running: true, agent: "" }]);
		expect(await one.answer(request.id, { approve: true, running: true })).toEqual({ outcome: "done" });
		expect(await request.run()).toMatchObject({ decision: "approved", text: "GH-12 is in the plan." });
		expect((await one.view()).approved!.rows).toMatchObject([{ agent: "Codex", added: {}, brief: ADDED_BRIEF }]);
		expect(one.dispatch.created).toEqual([]);
		expect(one.dispatch.opened).toEqual([]);
	});

	test("a worker that started after the request is shown as one before anything is done", async () => {
		const one = asking();
		const request = await one.waiting("GH-12", BRIEF);
		one.start(linked("12"), "Codex");
		expect(await one.answer(request.id, start)).toMatchObject({ outcome: "refused", message: "GH-12 has a worker now. Look at the request again." });
		expect((await one.view()).adds).toMatchObject([{ running: true }]);
		expect((await one.view()).approved).toBeNull();
		expect(await one.answer(request.id, { approve: true, running: true })).toEqual({ outcome: "done" });
		expect((await one.view()).approved!.rows).toMatchObject([{ brief: BRIEF, added: {} }]);
	});

	test("an approved add follows Pause, Workers at once, and the provider rules", async () => {
		const one = asking();
		await one.crew.pause({ repository: REPOSITORY, paused: true });
		const held = await one.waiting("GH-12", BRIEF);
		expect(await one.answer(held.id, start)).toEqual({ outcome: "done" });
		expect((await one.dispatch.runner.read(REPOSITORY))!.queue).toMatchObject([{ key: "12", held: PAUSED }]);
		expect(one.dispatch.created).toEqual([]);

		const limited = asking();
		await limited.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, limit: 1 }));
		for (const worker of ["GH-12", "GH-13"]) expect(await limited.answer((await limited.waiting(worker, BRIEF)).id, start)).toEqual({ outcome: "done" });
		expect(limited.dispatch.created).toHaveLength(1);
		expect((await limited.dispatch.parts.saved.read(REPOSITORY)).queue).toMatchObject([{ key: "13" }]);

		const barred = asking();
		const request = await barred.waiting("GH-12", BRIEF);
		// OpenCode signed in with a Claude account is one the app starts for nobody.
		barred.dispatch.agents.push({ name: "OpenCode", command: "opencode" });
		barred.dispatch.switches.signInKinds.opencode = "claude";
		expect(await barred.answer(request.id, { ...start, agent: "OpenCode" })).toMatchObject({ outcome: "refused", message: expect.stringMatching(/Claude/) });
		expect((await barred.view()).approved).toBeNull();
		expect((await barred.view()).adds).toMatchObject([{ id: request.id }]);
	});

	test("a request is kept over a restart, before the orchestrator is taken up again, and says when its session ended", async () => {
		const one = asking();
		const request = await one.waiting("GH-12", BRIEF);
		one.restart();
		one.asking.runs = false;
		expect(await request.run()).toBeNull();
		one.alive.delete("other");
		expect((await one.view()).adds).toMatchObject([{ id: request.id, heard: false }]);
	});
});

describe("a worker's pull request (issue 1376)", () => {
	const MINUTE = 60_000;
	const checks = (summary: string, more: object = {}) => ({ checks: { summary, runs: summary === "failing" ? [{ name: "test", status: "failing", url: null }] : [], pending: summary === "pending" ? 1 : 0 }, ...more });
	const pending = (more: object = {}) => checks("pending", more);
	const failing = (more: object = {}) => checks("failing", more);

	async function started(tasks: object[] = [TASK]) {
		const one = await approved(tasks);
		await one.delegate("GH-12", TASK.brief).run();
		return one;
	}
	type Scene = Awaited<ReturnType<typeof started>>;

	/** Every event that waits, as a Timber that reads them gets them. */
	async function events(one: Scene) {
		const all: Record<string, unknown>[] = [];
		for (;;) {
			const reply = await one.ask({ command: "wait", pullStates: true }).run();
			await one.crew.present(ORCHESTRATOR, new Set());
			await settle();
			if (reply === null) return all;
			all.push(reply.event as Record<string, unknown>);
		}
	}
	const types = async (one: Scene) => (await events(one)).map(event => event.type);
	const worker = async (one: Scene, pullStates = true) =>
		((await one.ask({ command: "status", ...(pullStates ? { pullStates } : {}) }).run())!.status as { workers: Record<string, unknown>[] }).workers[0]!;
	const save = (one: Scene, change: object) => one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, ...change }));
	const tried = (one: Scene, tries: number, commit: string) =>
		save(one, { checkReturns: [{ worktree: pathOf("12"), pull: 7, tries, commits: [{ commit, sent: ["test"] }] }] });
	const loop = (one: Scene, state: object) => save(one, { reviews: [{ worktree: pathOf("12"), rounds: 1, extra: 0, points: [], state }] });
	async function end(one: Scene) {
		for (const session of one.dispatch.sessions.splice(0)) one.dispatch.runner.terminalChanged({ id: session.id, session: null });
		await settle();
	}

	test("is opened while checks run, then ready once for each commit that passes", async () => {
		const one = await started();
		await one.read({ 12: pending() });
		expect(await types(one)).toEqual(["opened"]);
		expect(await worker(one)).toMatchObject({ state: "opened" });
		await one.read({ 12: {} });
		const [ready] = await events(one);
		expect(ready).toMatchObject({ type: "ready", worker: "GH-12", checks: "passed", pullRequest: { number: 7 } });
		expect(await worker(one)).toMatchObject({ state: "ready" });
		await one.read({ 12: {} });
		await one.read({ 12: pending() });
		await one.read({ 12: {} });
		expect(await types(one)).toEqual([]);
		await one.read({ 12: pending({ headCommit: "fedcba2" }) });
		expect(await worker(one)).toMatchObject({ state: "opened" });
		await one.read({ 12: { headCommit: "fedcba2" } });
		expect(await types(one)).toEqual(["ready"]);
	});

	test("lets no other chat be picked until it is ready, also while its agent ended before a read (issue 1557)", async () => {
		const one = await started();
		const stands = async () => [await one.crew.underWay(REPOSITORY), one.views.at(-1)!.workerPulls?.map(each => each.state)];
		expect((await stands())[0]).toBe(true);
		await end(one);
		expect((await stands())[0]).toBe(true);
		expect((await one.view()).workerPulls).toMatchObject([{ worker: "GH-12", state: "running" }]);
		await one.read({ 12: pending() });
		expect(await stands()).toEqual([true, ["opened"]]);
		await one.read({ 12: {} });
		expect(await stands()).toEqual([false, ["ready"]]);
		await one.read({ 12: { state: "merged" } });
		expect(await stands()).toEqual([false, ["merged"]]);
	});

	test("tells the window once a read finds that an ended worker has none (issue 1557)", async () => {
		const one = await started();
		await end(one);
		const told = one.views.length;
		one.dispatch.pass(MINUTE);
		await one.read({});
		expect(await one.crew.underWay(REPOSITORY)).toBe(false);
		expect(one.views.length).toBeGreaterThan(told);
		expect(one.views.at(-1)!.workerPulls).toBeUndefined();
	});

	test("with no checks is ready once they had time to appear", async () => {
		const one = await started();
		await one.read({ 12: checks("none") });
		expect(await types(one)).toEqual(["opened"]);
		one.dispatch.pass(3 * MINUTE);
		// Time alone says nothing: only a read does.
		expect(await types(one)).toEqual([]);
		await one.read({ 12: checks("none") });
		const [ready] = await events(one);
		expect(ready!.text).toContain("it has no checks");
	});

	test("says when it is a draft or conflicts", async () => {
		const one = await started();
		await one.read({ 12: { state: "draft", mergeable: "conflicting" } });
		const ready = (await events(one)).at(-1)!;
		expect(ready.text).toContain("It is still a draft.");
		expect(ready.text).toContain("It conflicts with its base branch.");
	});

	test("is not stuck while tries are left, is once they are used, and can still be ready", async () => {
		const one = await started();
		await tried(one, 1, "abcdef1");
		await one.read({ 12: failing() });
		expect(await types(one)).toEqual(["opened"]);
		expect(await worker(one)).toMatchObject({ state: "opened" });
		await tried(one, 3, "abcdef1");
		await one.read({ 12: failing({ headCommit: "fedcba2" }) });
		const [stuck] = await events(one);
		expect(stuck).toMatchObject({ type: "stuck", reason: "checks", checks: "failed" });
		expect(await worker(one)).toMatchObject({ state: "stuck", reason: "checks" });
		await one.read({ 12: failing({ headCommit: "fedcba2" }) });
		expect(await types(one)).toEqual([]);
		await one.read({ 12: { headCommit: "fedcba2" } });
		expect(await types(one)).toEqual(["ready"]);
		await one.read({ 12: failing({ headCommit: "a1a1a13" }) });
		expect(await types(one)).toEqual(["stuck"]);
	});

	test("is stuck when the worker stops after its last try without a push", async () => {
		const one = await started();
		await one.read({ 12: failing() });
		await tried(one, 3, "abcdef1");
		one.dispatch.pass(MINUTE);
		await one.read({ 12: failing() });
		expect(await types(one)).toEqual(["opened", "stuck"]);
	});

	test("is stuck when checks are still pending after 30 minutes of reads", async () => {
		const one = await started();
		await one.read({ 12: pending() });
		one.dispatch.pass(29 * MINUTE);
		await one.read({ 12: pending() });
		one.dispatch.pass(2 * MINUTE);
		expect(await types(one)).toEqual(["opened"]);
		await one.read({ 12: pending() });
		expect(await events(one)).toMatchObject([{ type: "stuck", reason: "pending" }]);
		await one.read({ 12: {} });
		expect(await types(one)).toEqual(["ready"]);
	});

	test("waits for the review loop, and is stuck when the loop gives up", async () => {
		const one = scene();
		one.state.reviewRounds = 3;
		const { proposed } = await one.propose(TASK);
		await one.approve(proposed.id);
		await one.delegate("GH-12", TASK.brief).run();
		await one.read({ 12: {} });
		expect(await types(one)).toEqual(["opened"]);
		await loop(one, { kind: "stopped", why: "limit", commit: "abcdef1" });
		one.crew.reviewsChanged(REPOSITORY);
		await settle();
		const [stuck] = await events(one);
		expect(stuck).toMatchObject({ type: "stuck", reason: "review" });
		expect(stuck!.text).toContain("reached its limit");
		await loop(one, { kind: "passed", commit: "abcdef1" });
		one.crew.reviewsChanged(REPOSITORY);
		await settle();
		const [ready] = await events(one);
		expect(ready!.text).toContain("and the review passed");
	});

	test("drops a ready nobody read once it no longer holds", async () => {
		const one = await started();
		await one.read({ 12: {} });
		await one.read({ 12: failing() });
		expect(await types(one)).toEqual(["opened"]);
		await one.read({ 12: {} });
		expect(await types(one)).toEqual(["ready"]);
	});

	test("stuck after its last try is not told again by a read begun before a restart", async () => {
		const one = await started();
		await one.read({ 12: failing() });
		await tried(one, 3, "abcdef1");
		one.dispatch.pass(MINUTE);
		await one.read({ 12: failing() });
		expect(await types(one)).toEqual(["opened", "stuck"]);
		const before = one.dispatch.parts.clock!.now();
		one.dispatch.pass(MINUTE);
		one.restart();
		await settle();
		await one.read({ 12: failing() }, before);
		expect(await worker(one)).toMatchObject({ state: "stuck", reason: "checks" });
		one.dispatch.pass(MINUTE);
		await one.read({ 12: failing() });
		expect(await types(one)).toEqual([]);
	});

	test("keeps what it saw over a read that failed", async () => {
		const one = await started();
		await end(one);
		one.dispatch.pass(MINUTE);
		await one.read({ 12: pending() });
		expect(await types(one)).toEqual(["opened"]);
		one.dispatch.pass(MINUTE);
		await one.read({ 12: { outcome: "failed" } });
		expect(await worker(one)).toMatchObject({ state: "opened" });
		expect(await types(one)).toEqual([]);
	});

	test("is not finished by a read that failed for it", async () => {
		const one = await started();
		await end(one);
		one.dispatch.pass(MINUTE);
		await one.read({ 12: { outcome: "failed" } });
		expect(await types(one)).toEqual([]);
	});

	test("is finished without one in a repository that has no pull requests (issue 1398)", async () => {
		const one = await started();
		await end(one);
		one.dispatch.pass(MINUTE);
		await one.read({ 12: { outcome: "failed", reason: "not-github" } });
		expect(await types(one)).toEqual(["finished"]);
	});

	test("given its place back is not opened again, and is when handed out anew", async () => {
		const one = await started();
		await one.read({ 12: pending() });
		expect(await types(one)).toEqual(["opened"]);
		await save(one, { workers: one.dispatch.saved().workers.map(task => ({ ...task, place: true })) });
		await one.read({ 12: pending() });
		expect(await types(one)).toEqual([]);
		await save(one, { crewPlan: withWorkerHandedOut(one.dispatch.saved().crewPlan!, "GH-12") });
		await one.read({ 12: pending() });
		expect(await types(one)).toEqual(["opened"]);
	});

	test("of a worker the person dispatched is never finished in status", async () => {
		const one = await started();
		await save(one, { workers: one.dispatch.saved().workers.map(({ delegated: _by, ...task }) => task) });
		for (const state of ["open", "merged", "closed"]) {
			await one.read({ 12: { ...failing(), state } });
			expect(await worker(one)).toMatchObject({ state: state === "open" ? "opened" : state, role: null });
		}
	});

	test("is said by the copy that has the queue alone", async () => {
		const one = await started();
		one.dispatch.switches.elsewhere = "Another copy.";
		await one.read({ 12: {} });
		expect(one.dispatch.saved().crewPlan).toMatchObject({ events: [], pulls: [] });
	});

	test("is told of once over a restart, and keeps its standing before the first read", async () => {
		const one = await started();
		await tried(one, 3, "0000000");
		await one.read({ 12: failing() });
		expect(await types(one)).toEqual(["opened", "stuck"]);
		one.restart();
		await settle();
		one.crew.reviewsChanged(REPOSITORY);
		await settle();
		expect(await worker(one)).toMatchObject({ state: "stuck", reason: "checks" });
		await one.read({ 12: failing() });
		expect(await types(one)).toEqual([]);
	});

	test("is not finished when its agent ended before a read found it", async () => {
		const one = await started();
		await end(one);
		expect(await types(one)).toEqual([]);
		expect(await worker(one)).toMatchObject({ state: "running" });
		await one.read({ 12: pending() });
		expect(await types(one)).toEqual(["opened"]);
		expect(await worker(one)).toMatchObject({ state: "opened" });
	});

	test("never opened is finished after a read, or once none came in time", async () => {
		const one = await started();
		await end(one);
		one.dispatch.pass(MINUTE);
		await one.read();
		expect(await events(one)).toMatchObject([{ type: "finished", text: "Its agent ended without a pull request. It left no report." }]);
		expect(await worker(one)).toMatchObject({ state: "finished" });
		const two = await started();
		await end(two);
		expect(await types(two)).toEqual([]);
		two.dispatch.pass(FINISHED_WAIT_MILLISECONDS);
		const [finished] = await events(two);
		expect(finished!.text).toContain("could not check for a pull request");
	});

	test("lets the next task start once it opens", async () => {
		const one = await approved([TASK, { ...TASK, title: "Then", issue: "GH-13" }]);
		await one.dispatch.parts.saved.change(REPOSITORY, saved => ({ ...saved, limit: 1 }));
		await one.delegate("GH-12", TASK.brief).run();
		await one.delegate("GH-13", TASK.brief).run();
		await one.read({ 12: pending() });
		expect(one.dispatch.created.map(request => request.name)).toEqual(["github:12", "github:13"]);
	});

	test("is told to an older Timber as finished, and nothing more", async () => {
		const one = await started();
		await one.read({ 12: {} });
		expect(await one.wait()).toMatchObject({ type: "finished", worker: "GH-12", text: "Pull request #7 is open: https://example.test/7 It left no report." });
		expect(await one.wait()).toBeNull();
		expect(one.dispatch.saved().crewPlan!.events).toEqual([]);
		expect(await worker(one, false)).toMatchObject({ state: "finished" });
	});

	test("an older Timber's wait passes over ready to what follows it", async () => {
		const one = await started();
		await one.read({ 12: {} });
		one.questions.push({ session: "s", id: "q1", repository: REPOSITORY, path: pathOf("12"), worktree: pathOf("12"), text: "Which port?" } as CrewQuestion);
		expect(await one.wait()).toMatchObject({ type: "finished" });
		expect(await one.wait()).toMatchObject({ type: "question" });
	});

	test("told of as finished by an older version is not opened again, only ready", async () => {
		const one = await started();
		const { pulls: _none, ...old } = one.dispatch.saved().crewPlan!;
		await save(one, { crewPlan: readCrewPlanSaved({ ...old, reported: ["GH-12"] }) });
		await one.read({ 12: {} });
		expect(await types(one)).toEqual(["ready"]);
	});

	test("has an older version's unread finished told as opened", async () => {
		const one = await started();
		const { pulls: _none, ...old } = one.dispatch.saved().crewPlan!;
		await save(one, { crewPlan: readCrewPlanSaved({ ...old, reported: ["GH-12"], events: [{ type: "finished", worker: "GH-12", text: "Done." }] }) });
		await one.read({ 12: pending() });
		expect(await types(one)).toEqual(["opened"]);
	});
});

describe("merging when ready (issue 1554)", () => {
	const tick = (one: Awaited<ReturnType<typeof approved>>, change: object, planId: string) => one.crew.changeMerge({ repository: REPOSITORY, planId, change });

	test("is off unless the person's approval says so, and an agent's plan file cannot say it", async () => {
		const one = scene();
		const request = one.ask({ command: "propose", text: JSON.stringify({ goal: "Fix the port.", merge: true, tasks: [{ ...TASK, noMerge: true }] }) });
		await request.run();
		const { proposed } = await one.view();
		expect(proposed).not.toHaveProperty("merge");
		expect(await one.approve(proposed!.id)).toEqual({ outcome: "done" });
		const view = await one.view();
		expect(view.approved).not.toHaveProperty("merge");
		expect(view.merge).toBeUndefined();
	});

	test("the tick at approval is kept over a restart and told to the orchestrator", async () => {
		const one = scene();
		const { request, proposed } = await one.propose(TASK);
		await one.crew.decide({ repository: REPOSITORY, planId: proposed.id, decision: "approve", revision: proposed.revision, rows: proposed.rows, merge: true });
		await settle();
		expect(JSON.stringify(await request.run())).toContain("The person has the app merge");
		one.restart();
		expect((await one.view()).approved!.merge).toBe(true);
		expect((await one.view()).merge).toMatchObject({ on: true });
		const status = await one.ask({ command: "status" }).run();
		expect((status as { status: { mergeWhenReady?: boolean } }).status.mergeWhenReady).toBe(true);
	});

	test("can be turned off and on again while the plan runs, and only for that plan", async () => {
		const one = await approved();
		const planId = (await one.view()).approved!.id;
		expect(await tick(one, { kind: "plan", on: true }, "another")).toMatchObject({ outcome: "refused" });
		expect((await one.view()).approved).not.toHaveProperty("merge");
		expect(await tick(one, { kind: "plan", on: true }, planId)).toEqual({ outcome: "done" });
		expect((await one.view()).approved!.merge).toBe(true);
		expect(await tick(one, { kind: "plan", on: false }, planId)).toEqual({ outcome: "done" });
		expect((await one.view()).approved).not.toHaveProperty("merge");
	});

	test("Do not merge this one is kept on the worker's task over a restart, and status says it", async () => {
		const one = await approved([TASK], { results: { 12: made("12") } });
		const planId = (await one.view()).approved!.id;
		await one.delegate("GH-12", "Make the port 8080.").run();
		expect(await tick(one, { kind: "worker", worker: "GH-99", merge: false }, planId)).toMatchObject({ outcome: "refused", message: "GH-99 is not a worker of the plan." });
		expect(await tick(one, { kind: "worker", worker: "GH-12", merge: false }, planId)).toEqual({ outcome: "done" });
		one.restart();
		expect((await one.view()).approved!.rows[0]!.noMerge).toBe(true);
		const status = await one.ask({ command: "status" }).run() as { status: { workers: { worker: string; noMerge?: boolean }[] } };
		expect(status.status.workers).toEqual([expect.objectContaining({ worker: "GH-12", noMerge: true })]);
		expect(await tick(one, { kind: "worker", worker: "GH-12", merge: true }, planId)).toEqual({ outcome: "done" });
		expect((await one.view()).approved!.rows[0]).not.toHaveProperty("noMerge");
	});

	test("a request with no change this app knows, and a copy without the queue, change nothing", async () => {
		const one = await approved();
		const planId = (await one.view()).approved!.id;
		expect(await tick(one, { kind: "plan", on: "yes" }, planId)).toMatchObject({ outcome: "refused" });
		expect(await one.crew.changeMerge({ repository: REPOSITORY, planId, change: { kind: "plan", on: true } }, () => "This phone was removed.")).toEqual({ outcome: "refused", message: "This phone was removed." });
		expect((await one.view()).approved).not.toHaveProperty("merge");
	});
});

describe("another chat picked as the orchestrator (issue 1557)", () => {
	const caller = (session: string) => ({ session, repository: REPOSITORY });
	/** What the engine does once a pick went through. */
	async function pick(one: ReturnType<typeof scene>, session: string) {
		one.alive.add(session);
		one.asking.session = session;
		await one.crew.handOn(REPOSITORY, session);
		await settle();
	}
	const sendBack = async (one: ReturnType<typeof scene>, comment: string) => {
		const proposed = (await one.view()).proposed!;
		expect(await one.crew.decide({ repository: REPOSITORY, planId: proposed.id, decision: "send-back", revision: proposed.revision, comment })).toEqual({ outcome: "done" });
		await settle();
	};

	test("the plan stays on its card, and its command is told another chat orchestrates", async () => {
		const one = scene();
		const { request, proposed } = await one.propose(TASK);
		await pick(one, "next");
		// The reply the command that waits reads.
		const reply = one.dispatch.saved().crewPlan!.replies.find(each => each.id === request.id)!;
		expect(JSON.parse(reply.text)).toMatchObject({ outcome: "refused", reason: "Another chat is the orchestrator now." });
		// The same card, so what the window holds of your edits to it stays.
		expect((await one.view()).proposed).toMatchObject({ id: proposed.id, revision: proposed.revision, handedOn: true, heard: true });
		expect(await one.crew.waiting(REPOSITORY)).toEqual({ planWaits: true, asks: [] });
	});

	test("proposed again it keeps the card, and the new one hears the decision", async () => {
		const one = scene();
		const { proposed } = await one.propose(TASK);
		await pick(one, "next");
		const again = one.ask({ command: "propose", text: planFile(TASK) }, caller("next"));
		expect(await again.run()).toBeNull();
		expect((await one.view()).proposed).toMatchObject({ id: proposed.id });
		expect((await one.view()).proposed!.handedOn).toBeUndefined();
		await sendBack(one, "Split it.");
		expect(await again.run()).toMatchObject({ decision: "rejected", text: "Split it." });
	});

	test("decided before it is proposed again, the decision is heard once, by the chat that leads then", async () => {
		const one = scene();
		await one.propose(TASK);
		await pick(one, "next");
		await sendBack(one, "Split it.");
		expect((await one.view()).unheard).toBe(true);
		await pick(one, "third");
		expect(await one.crew.waiting(REPOSITORY)).toEqual({ planWaits: true, asks: [] });
		const status = await one.ask({ command: "status" }, caller("third")).run();
		expect(JSON.stringify(status)).toContain("Fix the port");
		const again = one.ask({ command: "propose", text: planFile(TASK) }, caller("third"));
		expect(await again.run()).toMatchObject({ decision: "rejected", text: "Split it." });
		expect((await one.view()).unheard).toBeUndefined();
		// A later plan is a new one, which waits for its own decision.
		const later = one.ask({ command: "propose", text: planFile(TASK) }, caller("third"));
		expect(await later.run()).toBeNull();
	});

	test("survives a restart between the pick and the proposal", async () => {
		const one = scene();
		await one.propose(TASK);
		await pick(one, "next");
		one.restart();
		expect((await one.view()).proposed).toMatchObject({ handedOn: true });
	});
});
