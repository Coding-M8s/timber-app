import { describe, expect, test } from "bun:test";
import { shownStart } from "../src/shared/phone/dispatch-shown";
import { NOT_LISTED_TO_DISPATCH, ORCHESTRATION_OFF, dispatchHandlers } from "../src/bun/phone-dispatch";
import { createListedIssues } from "../src/bun/phone-issues";
import { type DispatchIssue, type DispatchRequest, dispatchAgentsOf } from "../src/shared/dispatch";
import { QUEUE_LIMIT } from "../src/shared/dispatch-queue";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { IssueTracker } from "../src/shared/model";
import { MAX_NAME_LENGTH, MAX_PATH_LENGTH } from "../src/shared/phone/action-params";
import { PHONE_METHODS } from "../src/shared/phone/methods";
import type { Workflow } from "../src/shared/workflows";

/** What a phone may dispatch, start, and remove (issue 1094): the shapes the bridge takes, and the desktop's rules behind them. */

const R = "/work/timber";
const one = (change: Partial<DispatchIssue> = {}): DispatchIssue => ({ tracker: "github", key: "51", workflow: null, agent: "Codex", ...change });

/** An issue as a phone sends it, whatever it showed. */
const sent = (change: Partial<DispatchIssue> = {}) => ({ ...one(change), shown: "0123456789abcdef" });

describe("what a phone sends", () => {
	const dispatch = (params: unknown) => PHONE_METHODS.dispatchIssues.params(params);
	const change = (params: unknown) => PHONE_METHODS.changeDispatchQueue.params(params);

	test("both write, and wait as a write does", () => {
		expect([PHONE_METHODS.dispatchIssues, PHONE_METHODS.changeDispatchQueue].map(({ kind, writes, wait }) => [kind, writes, wait])).toEqual([["engine", true, "write"], ["engine", true, "write"]]);
	});

	test("a dispatch is names of issues, workflows, and agents, and perhaps the limit", () => {
		const request = { repository: R, issues: [sent(), sent({ tracker: "jira", key: "TIM-91", workflow: "implement", agent: null })] };
		expect(dispatch(request)).toEqual({ ok: true, value: request });
		expect(dispatch({ ...request, limit: 2 })).toEqual({ ok: true, value: { ...request, limit: 2 } });
	});

	test("a dispatch with any other key, a command among them, is refused", () => {
		for (const key of ["command", "prompt", "base", "branch", "assign", "worktree"]) {
			expect(dispatch({ repository: R, issues: [{ ...sent(), [key]: "x" }] })).toMatchObject({ ok: false, reason: expect.stringContaining(key) });
			expect(dispatch({ repository: R, issues: [sent()], [key]: "x" })).toMatchObject({ ok: false, reason: expect.stringContaining(key) });
		}
	});

	test("a phone cannot dispatch a quick fix (issue 1233)", () => {
		const fix = { branch: "fix-typo", brief: "Fix it.", agent: "Codex", workflow: null };
		for (const issues of [[], [sent()]]) expect(dispatch({ repository: R, issues, fixes: [fix] })).toMatchObject({ ok: false, reason: expect.stringContaining("fixes") });
		expect(dispatch({ repository: R, issues: [fix] })).toMatchObject({ ok: false });
	});

	test("a queued quick fix is started or removed by its branch alone", () => {
		const issue = { branch: "fix-typo" };
		for (const kind of ["start", "remove"]) expect(change({ repository: R, change: { kind, issue } })).toEqual({ ok: true, value: { repository: R, change: { kind, issue } } } as never);
		for (const bad of [{ ...issue, brief: "x" }, { ...issue, key: "51" }, { branch: "12" }, { branch: "" }]) expect(change({ repository: R, change: { kind: "start", issue: bad } })).toMatchObject({ ok: false });
	});

	test("a dispatch that does not say what was shown is refused", () => {
		for (const shown of [undefined, "", 7, "x".repeat(17)]) expect(dispatch({ repository: R, issues: [{ ...sent(), shown }] })).toMatchObject({ ok: false });
	});

	test("a dispatch that is not whole, names an issue twice, or is too long is refused", () => {
		const many = Array.from({ length: QUEUE_LIMIT + 1 }, (_, index) => sent({ key: String(index + 1) }));
		for (const issues of [undefined, null, {}, [], [null], [sent(), sent()], [sent({ key: "TIM-91" })], [sent({ key: "" })], [{ ...sent(), tracker: "gitlab" }], [sent({ workflow: "--no-agent" })], [sent({ workflow: "" })], [sent({ agent: " " })], [sent({ agent: "x".repeat(MAX_NAME_LENGTH + 1) })], [{ tracker: "github", key: "51" }], many]) {
			expect(dispatch({ repository: R, issues })).toMatchObject({ ok: false });
		}
		for (const limit of [0, 21, 1.5, "2", null, undefined]) expect(dispatch({ repository: R, issues: [sent()], limit })).toMatchObject({ ok: false });
		for (const repository of [undefined, "", 4, "/".repeat(MAX_PATH_LENGTH + 1)]) expect(dispatch({ repository, issues: [sent()] })).toMatchObject({ ok: false });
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
	tracker, key, url, title: key, status: { name: "Open", category: "open" }, assignee: null, worktree: null, pullRequests: null, assignedToMe: null, blockedBy: null, blocked: null, labels: null, projectStatus: null, milestone: null, generatedBranch: null,
});
const workflow = (name: string, agent: Workflow["agent"]): Workflow => ({ name, description: null, agent }) as Workflow;

const workflows = (prompt: string) => [workflow("implement", { kind: "command", command: "claude", args: [prompt] }), workflow("explore", { kind: "not-set" })];
/** The issues as a phone that shows the desktop's settings as they are at first sends them. */
const shown = (issues: DispatchIssue[]) => issues.map(issue => ({
	...issue, shown: shownStart(issue, [{ name: "Codex", command: "codex" }], workflows("/implement").find(({ name }) => name === issue.workflow) ?? null) ?? "none",
}));

/** The desktop's side, with 51 and 52 of the repository, 60 of another one, and TIM-91 listed to a phone. */
function setUp(on = true) {
	const now = { on, gone: null as string | null, duringReads: () => {}, command: "codex", prompt: "/implement", unread: null as string | null };
	const ran: unknown[] = [];
	let trackerReads = 0;
	const listed = createListedIssues(async () => {
		trackerReads += 1;
		return { ok: true, defaultTracker: "github", available: ["github", "jira"], githubRepository: "example/timber", githubProject: null };
	});
	listed.add(R, { ok: true, outcome: "found", truncated: false, sprint: null, issues: [listedIssue("github", "51"), listedIssue("github", "52"), listedIssue("github", "60", "https://github.com/other/place/issues/60"), listedIssue("jira", "TIM-91")] });
	const rules = dispatchHandlers({
		readShowOrchestration: async () => now.on,
		readDispatchAgents: async () => (now.duringReads(), [
			{ name: "Codex", command: now.command, lookup: { state: "found" as const, path: "" } },
			{ name: "Gone", command: "gone", lookup: { state: "not-found" as const } },
		]),
		listWorkflows: async () => (now.unread === null ? { ok: true, workflows: workflows(now.prompt) } : { ok: false, message: now.unread }) as never,
		dispatchIssues: async request => (ran.push(request), { outcome: "started" }),
		changeDispatchQueue: async request => (ran.push(request), { outcome: "changed" }),
	}, { repositories: { includes: async path => path === R }, listed });
	const handlers = { ...rules, dispatchIssues: (request: DispatchRequest) => rules.dispatchIssues(request, () => now.gone) };
	const refused = async (issues: DispatchIssue[], repository = R) => {
		const answer = await handlers.dispatchIssues({ repository, issues: shown(issues) });
		expect(ran).toEqual([]);
		return answer.outcome === "refused" ? answer.message : answer.outcome;
	};
	return { handlers, now, ran, refused, trackerReads: () => trackerReads };
}

describe("what the desktop runs for a phone", () => {
	test("a dispatch of listed issues is the window's own, as the phone sent it, with one read of the trackers", async () => {
		const { handlers, ran, trackerReads } = setUp();
		const request = { repository: R, issues: shown([one(), one({ key: "52", workflow: "implement", agent: null }), one({ tracker: "jira", key: "TIM-91", workflow: "explore" })]), limit: 2 };
		expect(await handlers.dispatchIssues(request)).toEqual({ outcome: "started" });
		expect(ran).toEqual([request]);
		expect(trackerReads()).toBe(1);
	});

	test("an issue no list held, one of another repository, and a repository not in the list start nothing, not even the others", async () => {
		const { refused } = setUp();
		for (const issue of [one({ key: "53" }), one({ key: "60" }), one({ tracker: "linear", key: "TIM-91" })]) expect(await refused([one(), issue])).toBe(NOT_LISTED_TO_DISPATCH);
		expect(await refused([one()], "/work/other")).toBe(NOT_LISTED_TO_DISPATCH);
	});

	test("an agent that is not there to start, or not saved, starts nothing", async () => {
		const { refused } = setUp();
		for (const agent of ["Nobody", "Gone"]) expect(await refused([one(), one({ key: "52", agent })])).toBe(`${agent} is not an agent the desktop can start. Nothing was started.`);
	});

	test("any agent that can start may take a workflow's own agent's place (issue 1237)", async () => {
		const { handlers, ran } = setUp();
		const request = { repository: R, issues: shown([one({ workflow: "implement" })]) };
		expect(await handlers.dispatchIssues(request)).toEqual({ outcome: "started" });
		expect(ran).toEqual([request]);
	});

	test("a command or a prompt that changed since the phone showed it starts nothing", async () => {
		const changed = (name: string) => `What ${name} starts changed at the desktop. Read the commands again. Nothing was started.`;
		const command = setUp();
		command.now.command = "codex --search";
		expect(await command.refused([one()])).toBe(changed("Codex"));
		const prompt = setUp();
		prompt.now.prompt = "/implement again";
		expect(await prompt.refused([one({ key: "52", workflow: "implement", agent: null })])).toBe(changed("the implement workflow's agent"));
		expect(await prompt.refused([one({ workflow: "implement" })])).toBe(changed("Codex"));
	});

	test("workflows that cannot be read to compare start nothing, with the reason (issue 1237)", async () => {
		const { now, refused } = setUp();
		now.unread = "Timber did not answer.";
		for (const agent of [null, "Codex"]) expect(await refused([one({ workflow: "implement", agent })])).toBe("Timber did not answer. Nothing was started.");
	});

	test("a phone is told a saved agent's name, command, kind, and whether it is found, and nothing else (issue 1237)", () => {
		const setting = { name: "Claude work", command: "claude-work", agent: "claude" as const, configFolder: "~/work", planLimits: false as const };
		const told = dispatchAgentsOf([setting], [{ name: "Claude work", command: "claude-work", lookup: { state: "found", path: "/home/someone/bin/claude-work" } }]);
		// That it has a config folder of its own is said, since that keeps it out of a race (issue 1324), and never where.
		expect(told).toStrictEqual([{ name: "Claude work", command: "claude-work", agent: "claude", ownFolder: true, lookup: { state: "found", path: "" } }]);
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
		const request = { repository: R, issues: [sent()] };
		const read = dispatch(request);
		expect(read).toEqual({ ok: true, value: request });
		expect(read.ok && Object.keys((read.value as DispatchRequest).issues[0]!).sort()).toEqual(["agent", "key", "shown", "tracker", "workflow"]);
		const chosen = { repository: R, issues: [sent({ model: "gpt-6.2-sol", effort: "high" })] };
		expect(dispatch(chosen)).toEqual({ ok: true, value: chosen });
	});

	test("one that cannot be read is refused, never dropped", () => {
		for (const bad of [{ model: "--yolo" }, { model: "" }, { model: 7 }, { model: null }, { effort: "High" }, { effort: 'x"; y' }, { effort: undefined }]) {
			expect(dispatch({ repository: R, issues: [{ ...sent(), ...bad }] })).toMatchObject({ ok: false });
		}
	});
});

describe("a phone's race (issue 1324)", () => {
	const dispatch = (params: unknown) => PHONE_METHODS.dispatchIssues.params(params);
	const racers = [{ agent: "Codex" }, { agent: "Codex", model: "gpt-6.2-sol", effort: "high" }];
	const race = (change: Partial<DispatchIssue> = {}) => one({ agent: null, racers, ...change });

	test("a request names its agents, each with any model and effort", () => {
		const request = { repository: R, issues: [sent({ agent: null, racers })] };
		expect(dispatch(request)).toEqual({ ok: true, value: request });
	});

	test("agents that cannot be read, are too few or too many, or stand beside one agent are refused", () => {
		const refused = (issue: object) => expect(dispatch({ repository: R, issues: [{ ...sent({ agent: null, racers }), ...issue }] })).toMatchObject({ ok: false });
		for (const bad of [undefined, null, "Codex", [], [racers[0]], Array(9).fill(racers[0])]) refused({ racers: bad });
		for (const bad of [null, "Codex", {}, { agent: "" }, { agent: " " }, { agent: 7 }, { agent: "x".repeat(MAX_NAME_LENGTH + 1) }, { agent: "Codex", model: 7 }, { agent: "Codex", model: "--yolo" }, { agent: "Codex", effort: "High" }, { agent: "Codex", command: "rm" }]) refused({ racers: [racers[0], bad] });
		for (const beside of [{ agent: "Codex" }, { workflow: "implement" }, { model: "opus" }, { effort: "high" }, { from: {} }]) refused(beside);
	});

	test("the digest is of what the arena runs, so another model, effort, or agent changes it", () => {
		const agents = [{ name: "Codex", command: "codex" }, { name: "Claude Code", command: "claude" }];
		const of = (list: NonNullable<DispatchIssue["racers"]>, saved = agents) => shownStart(race({ racers: list }), saved, null);
		expect(of(racers)).toMatch(/^[0-9a-f]{16}$/);
		expect(of(racers)).toBe(of(structuredClone(racers)));
		expect(of([racers[0]!, racers[0]!])).not.toBe(of(racers));
		expect(of([racers[0]!, { agent: "Claude Code" }])).not.toBe(of(racers));
		expect(of(racers, [{ name: "Codex", command: "codex --model gpt-6.2" }])).not.toBe(of(racers));
		// One that cannot race has nothing to show, and the desktop's own rules refuse it in their words.
		expect(of(racers, [{ name: "Codex", command: "codex --search" }])).toBeNull();
	});

	test("a race of listed issues is the window's own, and one whose command changed or whose agent is not there starts nothing", async () => {
		const { handlers, ran, now, refused } = setUp();
		const request = { repository: R, issues: shown([race()]) };
		expect(await handlers.dispatchIssues(request)).toEqual({ outcome: "started" });
		expect(ran.splice(0)).toEqual([request]);
		expect(await refused([race({ racers: [{ agent: "Codex" }, { agent: "Gone" }] })])).toBe("Gone is not an agent the desktop can start. Nothing was started.");
		const before = shown([race()]);
		now.command = "codex --model gpt-6.2-sol";
		expect(await handlers.dispatchIssues({ repository: R, issues: before })).toEqual({ outcome: "refused", message: "What the race for 51 starts changed at the desktop. Read the commands again. Nothing was started." });
		expect(ran).toEqual([]);
	});

	test("a phone removed while the desktop reads starts no race", async () => {
		const removed = setUp();
		removed.now.duringReads = () => void (removed.now.gone = "This phone is not connected. Connect again.");
		expect(await removed.refused([race()])).toBe("This phone is not connected. Connect again.");
	});
});
