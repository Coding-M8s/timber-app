import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type RowChoices, dispatchCommands, dispatchedIssues, tickedRows } from "../src/mainview/dispatch-format";
import { describeTruncated } from "../src/mainview/issue-board-format";
import { createDemoEngine } from "../src/phone/demo-engine";
import { type PhoneDispatchReads, offeredWorkflows, phoneDispatchRows, phoneDispatchSources, phoneFollowUps } from "../src/phone/dispatch-plan";
import { LOOK_BEFORE_AGAIN, sendDispatch, sendQueueChange } from "../src/phone/dispatch-send";
import { createPhoneOrchestration } from "../src/phone/orchestration-reads";
import { DispatchScreen, IssueChoice, IssueRows } from "../src/phone/screens/DispatchScreen";
import { NOT_CONNECTED, writeUnknown } from "../src/phone/socket-engine";
import { askedAgainWhenBusy } from "../src/phone/when-busy";
import type { DispatchState } from "../src/shared/dispatch";
import type { SuggestedIssue } from "../src/shared/issue-search";
import { READS_BUSY } from "../src/shared/phone/protocol";
import type { Workflow } from "../src/shared/workflows";

/** The phone's Dispatch screen (issue 1094) without a page: its rows and commands, its one send, and what it draws. */

import { describeQueuedWait } from "../src/phone/orchestration";

const R = "/work/timber";
const issue = (key: string, change: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key, url: `https://github.com/example/timber/issues/${key}`, title: `Issue ${key}`, status: { name: "Open", category: "open" }, assignee: null, worktree: null,
	pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: null, ...change,
});
const workflows: Workflow[] = [
	{ name: "implement", description: null, agent: { kind: "command", command: "/usr/bin/claude", args: ["/implement"] } },
	{ name: "explore", description: null, agent: { kind: "not-set" } },
	{ name: "manual", description: null, agent: { kind: "none" } },
] as Workflow[];
const queued: DispatchState = { repository: R, starting: [], failures: [], workers: [], queue: [], limit: 3, taken: 2, notOffered: [] };
const reads = (change: Partial<PhoneDispatchReads> = {}): PhoneDispatchReads => ({
	repository: { worktrees: [] },
	trackers: { ok: true, defaultTracker: "github", available: ["github"], githubRepository: "example/timber", githubProject: null },
	dispatches: queued,
	agents: { agents: ["Claude Code", "Codex"], read: true },
	workflows: { result: { list: { ok: true, workflows }, fallback: { name: "Codex" } }, problem: null },
	...change,
});
const ticked = (...picks: [key: string, choice?: { workflow?: string; agent?: string | null }][]): RowChoices =>
	Object.fromEntries(picks.map(([key, choice], index) => [`github:${key}`, { ticked: true, turn: index + 1, workflow: choice?.workflow ?? null, agent: choice?.agent }]));
const rowsOf = (issues: SuggestedIssue[], choices: RowChoices, from = reads(), limit = 3) => phoneDispatchRows(issues, choices, from, phoneDispatchSources(from, limit));

describe("the rows", () => {
	test("say what the desktop's dialog says of each issue, with the free places counted from the queue", () => {
		const issues = [issue("51"), issue("52"), issue("53", { blocked: true, blockedBy: [{ key: "51", title: "", url: "https://github.com/example/timber/issues/51" }] }), issue("54"), issue("55"), issue("56", { assignee: "jo-park" })];
		const from = reads({ dispatches: { ...queued, queue: [{ tracker: "github", key: "55", workflow: null, agent: "Codex", title: null, url: null, wait: { on: "label" }, unread: null, now: false }] } });
		expect(rowsOf(issues, ticked(["52"], ["51"], ["53"]), from).map(({ label, note, open }) => [label, note, open])).toEqual([
			["#51", "Starts when a place is free", true], ["#52", "Starts now", true], ["#53", "Waits for #51", true], ["#54", "Left out", true], ["#55", "Queued", false], ["#56", "Assigned to jo-park", false],
		]);
	});

	test("send the names alone: the workflow's own agent is none, another starts the agent picked, or the repository's default", () => {
		const rows = rowsOf([issue("51"), issue("52"), issue("53"), issue("54")], ticked(["54", { workflow: "manual", agent: "Claude Code" }], ["51"], ["52", { workflow: "implement" }], ["53", { workflow: "explore", agent: "Claude Code" }]));
		expect(dispatchedIssues(rows)).toEqual([
			{ tracker: "github", key: "54", workflow: "manual", agent: "Claude Code" },
			{ tracker: "github", key: "51", workflow: null, agent: "Codex" },
			{ tracker: "github", key: "52", workflow: "implement", agent: null },
			{ tracker: "github", key: "53", workflow: "explore", agent: "Claude Code" },
		]);
		expect(rows.map(row => row.problem)).toEqual([null, null, null, null]);
	});

	test("without the repository's default agent no other one takes its place, and the row says the desktop's reason", () => {
		const reason = "Codex, this repository's default agent, was not found.";
		const from = reads({ workflows: { result: { list: { ok: true, workflows }, fallback: { reason } }, problem: null } });
		const [row] = rowsOf([issue("51")], ticked(["51"]), from);
		expect(row!.plan).toMatchObject({ source: "pick", agent: null });
		expect(row!.problem).toBe(`${reason} Pick an agent.`);
		expect(rowsOf([issue("51")], ticked(["51", { agent: "Claude Code" }]), from)[0]!.problem).toBeNull();
		expect(rowsOf([issue("51")], {}, from)[0]!.problem).toBeNull();
	});

	test("nothing can be dispatched before the agents are read, with none found, or with an agent turned off by the workflow", () => {
		const problem = (from: PhoneDispatchReads, choice = {}) => rowsOf([issue("51")], ticked(["51", choice]), from)[0]!.problem;
		expect(problem(reads({ agents: { agents: [], read: false } }))).toBe("The desktop's agents are not read yet.");
		expect(problem(reads({ workflows: { result: null, problem: null } }))).toBe("Pick an agent.");
		expect(problem(reads({ agents: { agents: [], read: true }, workflows: { result: null, problem: null } }))).toBe("The desktop found no agent.");
		expect(problem(reads({ agents: { agents: [], read: true }, workflows: { result: { list: { ok: true, workflows: [] }, fallback: { reason: "None was found." } }, problem: null } }))).toBe("None was found.");
		expect(problem(reads(), { workflow: "manual" })).toBe("The manual workflow turns the agent off. Pick an agent.");
	});

	test("a workflow picked that left the list is said, and never dropped without a word", () => {
		expect(rowsOf([issue("51")], ticked(["51", { workflow: "gone" }]))[0]!.problem).toBe("gone is not in the repository's workflows any more. Pick another, or None.");
	});

	test("a queue that could not be read counts the limit's places as free", () => {
		expect(rowsOf([issue("51"), issue("52")], ticked(["51"], ["52"]), reads({ dispatches: null, trackers: reads().trackers }), 1).map(row => row.note)).toEqual(["Starts now", "Starts when a place is free"]);
		expect(phoneDispatchSources(reads({ trackers: undefined, dispatches: undefined }), 1)).toMatchObject({ githubRepository: null, starting: [], queue: [], free: 1 });
	});

	test("what follows names a saved agent without a command, and shows a workflow's own", () => {
		const rows = rowsOf([issue("51"), issue("52")], ticked(["51"], ["52", { workflow: "implement" }]));
		const agents = phoneFollowUps(rows, null).filter(({ note }) => note.startsWith("And starts"));
		expect(agents).toHaveLength(2);
		expect(agents[0]).toEqual({ note: expect.stringMatching(/^And starts Codex in the worktree of #51.*wait_for_setup\.$/), command: null });
		expect(agents[1]).toEqual({ note: expect.stringMatching(/implement workflow's agent in the worktree of #52.*:$/), command: "/usr/bin/claude /implement" });
	});
});

test("workflows are offered as read, and why there are none is said once a read failed", () => {
	expect(offeredWorkflows({ result: null, problem: null })).toEqual({ workflows: [], unread: null });
	expect(offeredWorkflows({ result: null, problem: "Timber did not answer." })).toEqual({ workflows: [], unread: "Timber did not answer." });
	expect(offeredWorkflows(reads().workflows)).toEqual({ workflows, unread: null });
	expect(offeredWorkflows({ result: { list: { ok: false, message: "No config." }, fallback: { name: "Codex" } }, problem: null })).toEqual({ workflows: [], unread: "No config." });
});

describe("sending", () => {
	const request = { repository: R, issues: [{ tracker: "github" as const, key: "51", workflow: null, agent: "Codex" }] };
	const change = { repository: R, change: { kind: "start" as const, issue: { tracker: "github" as const, key: "51" } } };

	test("an answer says it began, or why nothing did", async () => {
		expect(await sendDispatch({ dispatchIssues: async () => ({ outcome: "started" }) }, request)).toEqual({ outcome: "done" });
		expect(await sendDispatch({ dispatchIssues: async () => ({ outcome: "refused", message: "why" }) }, request)).toEqual({ outcome: "refused", message: "why" });
		expect(await sendQueueChange({ changeDispatchQueue: async () => ({ outcome: "changed" }) }, change)).toEqual({ outcome: "done" });
		expect(await sendQueueChange({ changeDispatchQueue: async () => ({ outcome: "refused", message: "gone" }) }, change)).toEqual({ outcome: "refused", message: "gone" });
	});

	test("a request that was never sent is refused; one with no answer is unknown, and is sent once", async () => {
		let sent = 0;
		const failing = (message: string) => ({ dispatchIssues: async () => { sent += 1; throw new Error(message); } });
		expect(await sendDispatch(failing(NOT_CONNECTED), request)).toEqual({ outcome: "refused", message: NOT_CONNECTED });
		sent = 0;
		const unknown = writeUnknown("the connection was lost");
		expect(await sendDispatch(failing(unknown), request)).toEqual({ outcome: "unknown", message: `${unknown} ${LOOK_BEFORE_AGAIN}` });
		expect(sent).toBe(1);
	});

	test("a read is asked again only while the desktop is busy", async () => {
		let asked = 0;
		const read = (busy: number, then: string | null) => async (name: string) => {
			asked += 1;
			if (asked <= busy) throw new Error(READS_BUSY);
			if (then !== null) throw new Error(then);
			return name;
		};
		expect(await askedAgainWhenBusy(read(2, null), 0)("x")).toBe("x");
		expect(asked).toBe(3);
		asked = 0;
		await expect(askedAgainWhenBusy(read(0, "gone"), 0)("x")).rejects.toThrow("gone");
		expect(asked).toBe(1);
		asked = 0;
		await expect(askedAgainWhenBusy(read(99, null), 0)("x")).rejects.toThrow(READS_BUSY);
		expect(asked).toBe(6);
	});
});

describe("an agent the desktop does not offer (issue 1232)", () => {
	const notOffered = [{ name: "Cursor", why: "Cursor's policy bars it." }];
	const from = reads({ dispatches: { ...queued, notOffered }, agents: { agents: ["Codex", "Cursor"], read: true }, workflows: { result: { list: { ok: true, workflows: [{ name: "ship", description: null, agent: { kind: "command", command: "cursor-agent", args: [] } }] }, fallback: { name: "Cursor" } }, problem: null } as never });

	test("as the repository's default, the row gives the provider's reason, not only to pick", () => {
		expect(rowsOf([issue("51")], ticked(["51"]), from)[0]!.problem).toBe("Dispatch does not start Cursor. Cursor's policy bars it. Pick another agent.");
	});

	test("a workflow's own says to pick another workflow, as a phone cannot put an agent in its place", () => {
		const [row] = rowsOf([issue("51")], ticked(["51", { workflow: "ship" }]), from);
		expect(row!.problem).toStartWith("Dispatch does not start the ship workflow's agent.");
		expect(row!.problem).toEndWith("Pick another workflow.");
	});

	test("its chip is gone, one line says why, and a held queued issue says what to do", () => {
		const rows = rowsOf([issue("51")], ticked(["51"]), from);
		const markup = renderToStaticMarkup(<IssueRows form={{
			rows, tracker: "github", agents: from.agents, notOffered, implementer: undefined, implementerBarred: false, running: false, workflows: { read: from.workflows } as Parameters<typeof IssueRows>[0]["form"]["workflows"],
			found: { ok: true, outcome: "found", issues: rows.map(row => row.issue), truncated: false, sprint: null }, change: () => undefined, pickWorkflow: () => undefined,
		}} />);
		expect(markup).not.toContain('data-agent="Cursor"');
		expect(markup).toContain('data-agent="Codex"');
		expect(markup).toContain("Dispatch does not start Cursor. Cursor&#x27;s policy bars it.</p>");
		const line = { tracker: "github" as const, key: "51", workflow: null, agent: "Cursor", title: null, url: null, wait: null, unread: null, now: false, held: "Dispatch does not start Cursor." };
		expect(describeQueuedWait({ line, note: "", starting: false })).toBe("Dispatch does not start Cursor. Give it another agent at the desktop, or remove it and dispatch it again.");
	});
});

describe("what is drawn", () => {
	const draw = (row: ReturnType<typeof rowsOf>[number], offered: readonly Workflow[] = workflows) => renderToStaticMarkup(<IssueChoice row={row} workflows={offered} agents={["Claude Code", "Codex"]} disabled={false} onChange={() => undefined} onWorkflow={() => undefined} />);
	const pressed = (markup: string) => /data-agent="([^"]+)" aria-pressed="true"/.exec(markup)?.[1];

	test("an issue left out has its tick and note alone; ticked, a workflow and the agents, on the default one", () => {
		const [out] = rowsOf([issue("51")], {});
		expect(draw(out!)).not.toContain("<select");
		expect(draw(out!)).not.toContain("data-agent");
		const [row] = rowsOf([issue("51")], ticked(["51"]));
		expect(draw(row!)).toContain('aria-label="Workflow for #51"');
		expect(pressed(draw(row!))).toBe("Codex");
		expect(draw(row!, [])).not.toContain("<select");
	});

	test("a workflow that sets its agent names it, and one that turns it off offers the agents with none pressed", () => {
		const own = draw(rowsOf([issue("51")], ticked(["51", { workflow: "implement" }]))[0]!);
		expect(own).toContain("Starts claude");
		expect(own).not.toContain("data-agent");
		const off = draw(rowsOf([issue("51")], ticked(["51", { workflow: "manual" }]))[0]!);
		expect(off).toContain("data-agent");
		expect(pressed(off)).toBeUndefined();
		expect(off).toContain("Pick an agent.");
	});

	test("the issues say how many there are, when the tracker has more, and why no workflow can be picked", () => {
		const from = reads({ workflows: { result: null, problem: "Timber did not answer." } });
		const rows = rowsOf([issue("51"), issue("52")], ticked(["51"]), from);
		const list = (truncated: boolean, workflows = from.workflows) => renderToStaticMarkup(<IssueRows form={{
			rows, tracker: "github", agents: from.agents, notOffered: [], implementer: undefined, implementerBarred: false, running: false, workflows: { read: workflows } as Parameters<typeof IssueRows>[0]["form"]["workflows"],
			found: { ok: true, outcome: "found", issues: rows.map(row => row.issue), truncated, sprint: null }, change: () => undefined, pickWorkflow: () => undefined,
		}} />);
		expect(list(true)).toContain("Open issues, 2");
		expect(list(true)).toContain(describeTruncated("open", "github"));
		expect(list(true)).toContain("Workflows could not be read, so none can be picked. Timber did not answer.");
		expect(list(false, reads().workflows)).not.toContain(describeTruncated("open", "github"));
		expect(list(false, reads().workflows)).not.toContain("could not be read");
	});

	test("the screen begins with what it is, reading the issues, and Dispatch off", async () => {
		const engine = await createDemoEngine();
		const repository = (await engine.listRepositories()).find(each => each.path === R)!;
		const markup = renderToStaticMarkup(<DispatchScreen engine={engine} repository={repository} board={createPhoneOrchestration(R)} pullRequests={undefined} status="demo" onBack={() => undefined} onDone={() => undefined} />);
		expect(markup).toContain("Dispatch issues");
		expect(markup).toContain("Each issue gets its own worktree and one agent, which runs the workflow you choose.");
		expect(markup).toContain("Reading the open issues.");
		expect(markup).toContain("Tick an issue to see its command.");
		expect(markup).toMatch(/data-action="dispatch" disabled=""[^>]*>Dispatch</);
	});

	test("the crew's implementer is picked at first, over a workflow's own agent too, with its model and effort", () => {
		const from = reads({ dispatches: { ...queued, implementer: { agent: "Claude Code", model: "opus", effort: "high" } } });
		const rows = rowsOf([issue("51"), issue("52")], ticked(["51"], ["52", { workflow: "implement" }]), from);
		expect(dispatchedIssues(rows)).toEqual([
			{ tracker: "github", key: "51", workflow: null, agent: "Claude Code", model: "opus", effort: "high" },
			{ tracker: "github", key: "52", workflow: "implement", agent: "Claude Code", model: "opus", effort: "high" },
		]);
		const over = renderToStaticMarkup(<IssueChoice row={rows[1]!} workflows={workflows} agents={["Claude Code", "Codex"]} implementer="Claude Code" disabled={false} onChange={() => undefined} onWorkflow={() => undefined} />);
		expect(pressed(over)).toBe("Claude Code");
		expect(over).toContain('data-agent="The workflow&#x27;s agent"');
		expect(over).not.toContain('data-agent="Codex"');
		const own = rowsOf([issue("52")], ticked(["52", { workflow: "implement", agent: null }]), from);
		expect(dispatchedIssues(own)).toEqual([{ tracker: "github", key: "52", workflow: "implement", agent: null }]);
	});

	test("the implementer's chip keeps its model and effort, and unread agents are said to be", () => {
		const from = reads({ dispatches: { ...queued, implementer: { agent: "Codex", model: "gpt-5" } } });
		expect(dispatchedIssues(rowsOf([issue("51")], ticked(["51", { agent: "Codex" }]), from))).toEqual([{ tracker: "github", key: "51", workflow: null, agent: "Codex", model: "gpt-5" }]);
		const unread = reads({ agents: { agents: [], read: false }, dispatches: { ...queued, implementer: { agent: "Codex" } } });
		expect(rowsOf([issue("51")], ticked(["51"]), unread)[0]!.problem).toBe("The desktop's agents are not read yet.");
	});

	test("an implementer the desktop cannot start takes no other agent's place, and says so", () => {
		const from = reads({ dispatches: { ...queued, implementer: { agent: "Helium" } } });
		expect(rowsOf([issue("51")], ticked(["51"]), from)[0]!.problem).toBe("Helium, the crew's implementer, is not an agent the desktop can start. Pick another agent.");
	});

	test("the commands are the desktop's own, in the order they were ticked", () => {
		const rows = rowsOf([issue("51"), issue("52")], ticked(["52", { workflow: "implement" }], ["51"]));
		const commands = dispatchCommands(R, dispatchedIssues(rows));
		expect(tickedRows(rows).map(row => row.label)).toEqual(["#52", "#51"]);
		expect(commands[0]).toContain("github:52");
		expect(commands[0]).toContain("implement");
		expect(commands[1]).toContain("github:51");
		for (const command of commands) expect(command).toContain("--assign");
	});
});
