import { describe, expect, test } from "bun:test";
import { NOT_LISTED_TO_DISPATCH, ORCHESTRATION_OFF, dispatchHandlers } from "../src/bun/phone-dispatch";
import { createListedIssues } from "../src/bun/phone-issues";
import type { DispatchIssue, DispatchRequest } from "../src/shared/dispatch";
import { QUEUE_LIMIT } from "../src/shared/dispatch-queue";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { IssueTracker } from "../src/shared/model";
import { MAX_NAME_LENGTH, MAX_PATH_LENGTH } from "../src/shared/phone/action-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import type { Workflow } from "../src/shared/workflows";

/** What a phone may dispatch, start, and remove (issue 1094): the shapes the bridge takes, and the desktop's rules behind them. */

const R = "/work/timber";
const one = (change: Partial<DispatchIssue> = {}): DispatchIssue => ({ tracker: "github", key: "51", workflow: null, agent: "Codex", ...change });

describe("what a phone sends", () => {
	const dispatch = (params: unknown) => PHONE_METHODS.dispatchIssues.params(params);
	const change = (params: unknown) => PHONE_METHODS.changeDispatchQueue.params(params);

	test("both write, and wait as a write does", () => {
		expect([PHONE_METHODS.dispatchIssues, PHONE_METHODS.changeDispatchQueue].map(({ kind, writes, wait }) => [kind, writes, wait])).toEqual([["engine", true, "write"], ["engine", true, "write"]]);
	});

	test("a dispatch is names of issues, workflows, and agents, and perhaps the limit", () => {
		const request = { repository: R, issues: [one(), one({ tracker: "jira", key: "TIM-91", workflow: "implement", agent: null })] };
		expect(dispatch(request)).toEqual({ ok: true, value: request });
		expect(dispatch({ ...request, limit: 2 })).toEqual({ ok: true, value: { ...request, limit: 2 } });
	});

	test("a dispatch with any other key, a command among them, is refused", () => {
		for (const key of ["command", "prompt", "base", "branch", "assign", "worktree"]) {
			expect(dispatch({ repository: R, issues: [{ ...one(), [key]: "x" }] })).toMatchObject({ ok: false, reason: expect.stringContaining(key) });
			expect(dispatch({ repository: R, issues: [one()], [key]: "x" })).toMatchObject({ ok: false, reason: expect.stringContaining(key) });
		}
	});

	test("a phone cannot dispatch a quick fix (issue 1233)", () => {
		const fix = { branch: "fix-typo", brief: "Fix it.", agent: "Codex", workflow: null };
		for (const issues of [[], [one()]]) expect(dispatch({ repository: R, issues, fixes: [fix] })).toMatchObject({ ok: false, reason: expect.stringContaining("fixes") });
		expect(dispatch({ repository: R, issues: [fix] })).toMatchObject({ ok: false });
	});

	test("a queued quick fix is started or removed by its branch alone", () => {
		const issue = { branch: "fix-typo" };
		for (const kind of ["start", "remove"]) expect(change({ repository: R, change: { kind, issue } })).toEqual({ ok: true, value: { repository: R, change: { kind, issue } } } as never);
		for (const bad of [{ ...issue, brief: "x" }, { ...issue, key: "51" }, { branch: "12" }, { branch: "" }]) expect(change({ repository: R, change: { kind: "start", issue: bad } })).toMatchObject({ ok: false });
	});

	test("a dispatch that is not whole, names an issue twice, or is too long is refused", () => {
		const many = Array.from({ length: QUEUE_LIMIT + 1 }, (_, index) => one({ key: String(index + 1) }));
		for (const issues of [undefined, null, {}, [], [null], [one(), one()], [one({ key: "TIM-91" })], [one({ key: "" })], [{ ...one(), tracker: "gitlab" }], [one({ workflow: "--no-agent" })], [one({ workflow: "" })], [one({ agent: " " })], [one({ agent: "x".repeat(MAX_NAME_LENGTH + 1) })], [{ tracker: "github", key: "51" }], many]) {
			expect(dispatch({ repository: R, issues })).toMatchObject({ ok: false });
		}
		for (const limit of [0, 21, 1.5, "2", null, undefined]) expect(dispatch({ repository: R, issues: [one()], limit })).toMatchObject({ ok: false });
		for (const repository of [undefined, "", 4, "/".repeat(MAX_PATH_LENGTH + 1)]) expect(dispatch({ repository, issues: [one()] })).toMatchObject({ ok: false });
		for (const bad of [null, "x", []]) expect(dispatch(bad)).toMatchObject({ ok: false });
	});

	test("a change of the queue is Start now or Remove of one issue, never the limit or a new look", () => {
		const issue = { tracker: "github", key: "51" };
		for (const kind of ["start", "remove"]) expect(change({ repository: R, change: { kind, issue } })).toEqual({ ok: true, value: { repository: R, change: { kind, issue } } } as never);
		for (const bad of [{ kind: "limit", limit: 20 }, { kind: "limit", issue }, { kind: "recheck" }, { kind: "recheck", issue }, { kind: "start" }, { kind: "stop", issue }, { kind: "agent", issue, agent: "Codex" }, { kind: "start", issue: { ...issue, agent: "Codex" } }, { kind: "start", issue, limit: 2 }, { kind: "start", issue: { tracker: "github", key: "x" } }, null]) {
			expect(change({ repository: R, change: bad })).toMatchObject({ ok: false });
		}
		expect(change({ repository: "", change: { kind: "start", issue } })).toMatchObject({ ok: false });
		expect(change({ repository: R, change: { kind: "start", issue }, now: true })).toMatchObject({ ok: false });
	});
});

const listedIssue = (tracker: IssueTracker, key: string, url = `https://github.com/example/timber/issues/${key}`): SuggestedIssue => ({
	tracker, key, url, title: key, status: { name: "Open", category: "open" }, assignee: null, worktree: null, pullRequests: null, assignedToMe: null, blockedBy: null, blocked: null, labels: null, projectStatus: null, milestone: null,
});
const workflow = (name: string, agent: Workflow["agent"]): Workflow => ({ name, description: null, agent }) as Workflow;

/** The desktop's side, with 51 and 52 of the repository, 60 of another one, and TIM-91 listed to a phone. */
function setUp(on = true) {
	const now = { on, gone: null as string | null, duringReads: () => {}, implementer: null as string | null, judged: {} as { why?: string; deleted?: true }, labelRules: [] as { label: string; agent: string; why?: string; deleted?: true }[] };
	const ran: unknown[] = [];
	let trackerReads = 0;
	const listed = createListedIssues(async () => {
		trackerReads += 1;
		return { ok: true, defaultTracker: "github", available: ["github", "jira"], githubRepository: "example/timber", githubProject: null };
	});
	listed.add(R, { ok: true, outcome: "found", truncated: false, sprint: null, issues: [listedIssue("github", "51"), listedIssue("github", "52"), listedIssue("github", "60", "https://github.com/other/place/issues/60"), listedIssue("jira", "TIM-91")] });
	const rules = dispatchHandlers({
		readShowOrchestration: async () => now.on,
		listStartableAgents: async () => (now.duringReads(), ["Codex"]),
		listWorkflows: async () => ({ ok: true, workflows: [workflow("implement", { kind: "command", command: "claude", args: [] }), workflow("explore", { kind: "not-set" })] }) as never,
		dispatchIssues: async request => (ran.push(request), { outcome: "started" }),
		changeDispatchQueue: async request => (ran.push(request), { outcome: "changed" }),
		readDispatches: async () => ({ implementer: now.implementer === null ? undefined : { agent: now.implementer, ...now.judged }, labelRules: now.labelRules }) as never,
	}, { repositories: { includes: async path => path === R }, listed });
	const handlers = { ...rules, dispatchIssues: (request: DispatchRequest) => rules.dispatchIssues(request, () => now.gone) };
	const refused = async (issues: DispatchIssue[], repository = R) => {
		const answer = await handlers.dispatchIssues({ repository, issues });
		expect(ran).toEqual([]);
		return answer.outcome === "refused" ? answer.message : answer.outcome;
	};
	return { handlers, now, ran, refused, trackerReads: () => trackerReads };
}

describe("what the desktop runs for a phone", () => {
	test("a dispatch of listed issues is the window's own, as the phone sent it, with one read of the trackers", async () => {
		const { handlers, ran, trackerReads } = setUp();
		const request = { repository: R, issues: [one(), one({ key: "52", workflow: "implement", agent: null }), one({ tracker: "jira", key: "TIM-91", workflow: "explore" })], limit: 2 };
		expect(await handlers.dispatchIssues(request)).toEqual({ outcome: "started" });
		expect(ran).toEqual([request]);
		expect(trackerReads()).toBe(1);
	});

	test("an issue no list held, one of another repository, and a repository not in the list start nothing, not even the others", async () => {
		const { refused } = setUp();
		for (const issue of [one({ key: "53" }), one({ key: "60" }), one({ tracker: "linear", key: "TIM-91" })]) expect(await refused([one(), issue])).toBe(NOT_LISTED_TO_DISPATCH);
		expect(await refused([one()], "/work/other")).toBe(NOT_LISTED_TO_DISPATCH);
	});

	test("an agent the desktop does not offer, and one in place of a workflow's own, start nothing", async () => {
		const { refused } = setUp();
		expect(await refused([one(), one({ key: "52", agent: "Nobody" })])).toBe("Nobody is not an agent the desktop can start. Nothing was started.");
		expect(await refused([one({ workflow: "implement" })])).toContain("The implement workflow sets its own agent.");
	});

	test("the crew's implementer may take a workflow's own agent's place", async () => {
		const { handlers, now, ran } = setUp();
		now.implementer = "Codex";
		const request = { repository: R, issues: [one({ workflow: "implement" })] };
		expect(await handlers.dispatchIssues(request)).toEqual({ outcome: "started" });
		expect(ran).toEqual([request]);
	});

	test("no other agent may, nor an implementer the desktop judged barred or deleted", async () => {
		for (const [implementer, judged] of [["Claude Code", {}], ["Codex", { why: "No." }], ["Codex", { deleted: true }]] as const) {
			const { now, refused } = setUp();
			Object.assign(now, { implementer, judged });
			expect(await refused([one({ workflow: "implement" })])).toContain("The implement workflow sets its own agent.");
		}
	});

	test("so may the agent of a usable label rule of the crew, for any listed issue (issue 1240)", async () => {
		const { handlers, now, ran } = setUp();
		now.labelRules = [{ label: "docs", agent: "Codex" }];
		const request = { repository: R, issues: [one({ workflow: "implement" })] };
		expect(await handlers.dispatchIssues(request)).toEqual({ outcome: "started" });
		expect(ran).toEqual([request]);
		for (const rule of [{ agent: "Codex", why: "No." }, { agent: "Codex", deleted: true as const }, { agent: "Claude Code" }]) {
			const other = setUp();
			other.now.labelRules = [{ label: "docs", ...rule }];
			expect(await other.refused([one({ workflow: "implement" })])).toContain("The implement workflow sets its own agent.");
		}
	});

	test("Start now and Remove are the window's own", async () => {
		const { handlers, ran } = setUp();
		const change = { repository: R, change: { kind: "remove", issue: { tracker: "github", key: "51" } } } as const;
		expect(await handlers.changeDispatchQueue(change)).toEqual({ outcome: "changed" });
		expect(ran).toEqual([change]);
	});

	test("nothing runs while Orchestration is off at the desktop", async () => {
		const { handlers, ran, refused } = setUp(false);
		expect(await refused([one()])).toBe(ORCHESTRATION_OFF);
		expect(await handlers.changeDispatchQueue({ repository: R, change: { kind: "start", issue: { tracker: "github", key: "51" } } })).toEqual({ outcome: "refused", message: ORCHESTRATION_OFF });
		expect(ran).toEqual([]);
	});

	test("Orchestration turned off, or the phone removed, while the desktop reads the lists: nothing is queued", async () => {
		const off = setUp();
		off.now.duringReads = () => void (off.now.on = false);
		expect(await off.refused([one()])).toBe(ORCHESTRATION_OFF);
		const removed = setUp();
		removed.now.duringReads = () => void (removed.now.gone = "This phone is not connected. Connect again.");
		expect(await removed.refused([one()])).toBe("This phone is not connected. Connect again.");
	});
});

describe("a phone's model and effort", () => {
	const dispatch = (params: unknown) => PHONE_METHODS.dispatchIssues.params(params);

	test("a request without them is read as before, and one with them keeps them", () => {
		const request = { repository: R, issues: [one()] };
		const read = dispatch(request);
		expect(read).toEqual({ ok: true, value: request });
		expect(read.ok && Object.keys((read.value as DispatchRequest).issues[0]!).sort()).toEqual(["agent", "key", "tracker", "workflow"]);
		const chosen = { repository: R, issues: [one({ model: "gpt-6.2-sol", effort: "high" })] };
		expect(dispatch(chosen)).toEqual({ ok: true, value: chosen });
	});

	test("one that cannot be read is refused, never dropped", () => {
		for (const bad of [{ model: "--yolo" }, { model: "" }, { model: 7 }, { model: null }, { effort: "High" }, { effort: 'x"; y' }, { effort: undefined }]) {
			expect(dispatch({ repository: R, issues: [{ ...one(), ...bad }] })).toMatchObject({ ok: false });
		}
	});
});
