import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { type RowChoices, dispatchCommands, dispatchFollowUps, dispatchedIssues, tickedRows, withCrewPicked } from "../src/mainview/dispatch-format";
import { describeTruncated } from "../src/mainview/issue-board-format";
import { createDemoEngine } from "../src/phone/demo-engine";
import type { ArenaModelSuggestions } from "../src/mainview/arena-models-format";
import { askModels, withModelRead } from "../src/mainview/use-model-reads";
import { DISPATCH_TOO_LARGE, type PhoneDispatchReads, offeredWorkflows, whyTooLarge, phoneDispatchRows, phoneDispatchSources } from "../src/phone/dispatch-plan";
import { LOOK_BEFORE_AGAIN, sendDispatch, sendQueueChange } from "../src/phone/dispatch-send";
import { createPhoneOrchestration } from "../src/phone/orchestration-reads";
import { DispatchScreen, IssueChoice, IssueRows, agentChips } from "../src/phone/screens/DispatchScreen";
import { NOT_CONNECTED, writeUnknown } from "../src/phone/socket-engine";
import type { DispatchAgent, DispatchCrew, DispatchState } from "../src/shared/dispatch";
import { shownStart, startedWords } from "../src/shared/phone/dispatch-shown";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { ArenaToolList } from "../src/shared/arenas";
import { RACE_TEXT } from "../src/mainview/race-format";
import type { Workflow } from "../src/shared/workflows";

/** The phone's Dispatch screen (issue 1094) without a page: its rows and commands, its one send, and what it draws. */

import { describeQueuedWait } from "../src/phone/orchestration";

const R = "/work/timber";
const issue = (key: string, change: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key, url: `https://github.com/example/timber/issues/${key}`, title: `Issue ${key}`, status: { name: "Open", category: "open" }, assignee: null, worktree: null,
	pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: null, generatedBranch: null, ...change,
});
const workflows: Workflow[] = [
	{ name: "implement", description: null, agent: { kind: "command", command: "/usr/bin/claude", args: ["/implement"] } },
	{ name: "explore", description: null, agent: { kind: "not-set" } },
	{ name: "manual", description: null, agent: { kind: "none" } },
] as Workflow[];
const queued: DispatchState = { repository: R, starting: [], failures: [], workers: [], queue: [], limit: 3, taken: 2, notOffered: [] };
/** Saved agents as the desktop answers them, each found. */
const saved = (...agents: [name: string, command: string][]): DispatchAgent[] => agents.map(([name, command]) => ({ name, command, lookup: { state: "found", path: "" } }));
const agentsOf = (...names: string[]) => ({ saved: saved(...names.map((name): [string, string] => [name, name === "Codex" ? "codex" : name === "Cursor" ? "cursor-agent" : "claude"])), read: true });
const chipsOf = (from: PhoneDispatchReads) => { const { agents, locations } = phoneDispatchSources(from, 3); return agentChips(agents, locations); };
/** One crew that is the repository's own. */
const crewed = (implementer: DispatchCrew["implementer"]): DispatchState => ({ ...queued, crews: [{ name: "Duo", implementer: implementer! }], crew: "Duo" });
const reads = (change: Partial<PhoneDispatchReads> = {}): PhoneDispatchReads => ({
	repository: { path: R, worktrees: [] },
	trackers: { ok: true, defaultTracker: "github", available: ["github"], githubRepository: "example/timber", githubProject: null },
	dispatches: queued,
	agents: agentsOf("Claude Code", "Codex"),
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
		expect(problem(reads({ agents: { saved: [], read: false } }))).toBe("The desktop's agents are not read yet.");
		expect(problem(reads({ workflows: { result: null, problem: null } }))).toBe("Pick an agent.");
		expect(problem(reads({ agents: { saved: [], read: true }, workflows: { result: null, problem: null } }))).toBe("The desktop found no agent.");
		expect(problem(reads({ agents: { saved: [], read: true }, workflows: { result: { list: { ok: true, workflows: [] }, fallback: { reason: "None was found." } }, problem: null } }))).toBe("None was found.");
		expect(problem(reads(), { workflow: "manual" })).toBe("The manual workflow turns the agent off. Pick an agent.");
	});

	test("a workflow picked that left the list is said, and never dropped without a word", () => {
		expect(rowsOf([issue("51")], ticked(["51", { workflow: "gone" }]))[0]!.problem).toBe("gone is not in the repository's workflows any more. Pick another, or None.");
	});

	test("a queue that could not be read counts the limit's places as free", () => {
		expect(rowsOf([issue("51"), issue("52")], ticked(["51"], ["52"]), reads({ dispatches: null, trackers: reads().trackers }), 1).map(row => row.note)).toEqual(["Starts now", "Starts when a place is free"]);
		expect(phoneDispatchSources(reads({ trackers: undefined, dispatches: undefined }), 1)).toMatchObject({ githubRepository: null, starting: [], queue: [], free: 1 });
	});

	test("what follows shows each agent's command, as the desktop's dialog does", () => {
		const rows = rowsOf([issue("51"), issue("52")], ticked(["51"], ["52", { workflow: "implement" }]));
		const agents = dispatchFollowUps(rows, undefined).filter(({ note }) => note.startsWith("And starts"));
		expect(agents.map(({ command }) => command)).toEqual(["codex", "/usr/bin/claude /implement"]);
	});

	test("each command shown is the one the digest is of: a saved agent, a workflow's own, and one in its place (issue 1237)", () => {
		const from = reads();
		const rows = rowsOf([issue("51"), issue("52"), issue("53")], ticked(["51"], ["52", { workflow: "implement" }], ["53", { workflow: "implement", agent: "Codex" }]), from);
		const digested = dispatchedIssues(rows).map(each => startedWords(each, from.agents.saved, workflows.find(({ name }) => name === each.workflow) ?? null)?.join(" "));
		const shownCommands = dispatchFollowUps(rows, undefined).filter(({ note }) => note.startsWith("And starts")).map(({ command }) => command);
		expect(digested).toEqual(["codex", "/usr/bin/claude /implement", "codex"]);
		expect([...new Set(digested)]).toEqual([...new Set(shownCommands)]);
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
});

describe("an agent the desktop does not offer (issue 1232)", () => {
	const notOffered = [{ name: "Cursor", why: "Cursor's policy bars it." }];
	const from = reads({ dispatches: { ...queued, notOffered }, agents: agentsOf("Codex", "Cursor"), workflows: { result: { list: { ok: true, workflows: [{ name: "ship", description: null, agent: { kind: "command", command: "cursor-agent", args: [] } }] }, fallback: { name: "Cursor" } }, problem: null } as never });

	test("as the repository's default, the row gives the provider's reason, not only to pick", () => {
		expect(rowsOf([issue("51")], ticked(["51"]), from)[0]!.problem).toBe("Dispatch does not start Cursor. Cursor's policy bars it. Pick another agent.");
	});

	test("a workflow's own says to pick another agent, which then takes its place", () => {
		const [row] = rowsOf([issue("51")], ticked(["51", { workflow: "ship" }]), from);
		expect(row!.problem).toStartWith("Dispatch does not start the ship workflow's agent.");
		expect(row!.problem).toEndWith("Pick another agent.");
		expect(rowsOf([issue("51")], ticked(["51", { workflow: "ship", agent: "Codex" }]), from)[0]!.problem).toBeNull();
	});

	test("its chip is gone, one line says why, and a held queued issue says what to do", () => {
		const rows = rowsOf([issue("51")], ticked(["51"]), from);
		const markup = renderToStaticMarkup(<IssueRows form={{
			rows, tracker: "github", agents: phoneDispatchSources(from, 3).agents, locations: phoneDispatchSources(from, 3).locations, notOffered, running: false, workflows: { read: from.workflows } as Parameters<typeof IssueRows>[0]["form"]["workflows"],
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
	const draw = (row: ReturnType<typeof rowsOf>[number], offered: readonly Workflow[] = workflows) => renderToStaticMarkup(<IssueChoice row={row} workflows={offered} agents={chipsOf(reads())} disabled={false} onChange={() => undefined} onWorkflow={() => undefined} />);
	const pressed = (markup: string) => /data-agent="([^"]+)" aria-pressed="true"/.exec(markup)?.[1];

	test("an issue left out has its tick and note alone; ticked, a workflow and the agents, on the default one", () => {
		const [out] = rowsOf([issue("51")], {});
		expect(draw(out!)).not.toContain("<select");
		expect(draw(out!)).not.toContain("data-agent");
		const [row] = rowsOf([issue("51")], ticked(["51"]));
		expect(draw(row!)).toContain('aria-label="Workflow for #51"');
		expect(pressed(draw(row!))).toBe("Codex");
		expect(draw(row!, [])).not.toContain('name="dispatch-workflow"');
	});

	test("a workflow that sets its agent names it, and one that turns it off offers the agents with none pressed", () => {
		const own = draw(rowsOf([issue("51")], ticked(["51", { workflow: "implement" }]))[0]!);
		expect(own).toContain("Starts claude");
		expect(pressed(own)).toBeUndefined();
		expect(own).toMatch(/data-agent="" aria-pressed="true"[^>]*>The workflow&#x27;s agent</);
		const off = draw(rowsOf([issue("51")], ticked(["51", { workflow: "manual" }]))[0]!);
		expect(off).toContain("data-agent");
		expect(pressed(off)).toBeUndefined();
		expect(off).toContain("Pick an agent.");
	});

	test("the issues say how many there are, when the tracker has more, and why no workflow can be picked", () => {
		const from = reads({ workflows: { result: null, problem: "Timber did not answer." } });
		const rows = rowsOf([issue("51"), issue("52")], ticked(["51"]), from);
		const list = (truncated: boolean, workflows = from.workflows) => renderToStaticMarkup(<IssueRows form={{
			rows, tracker: "github", agents: phoneDispatchSources(from, 3).agents, locations: phoneDispatchSources(from, 3).locations, notOffered: [], running: false, workflows: { read: workflows } as Parameters<typeof IssueRows>[0]["form"]["workflows"],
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
		const from = reads({ dispatches: crewed({ agent: "Claude Code", model: "opus", effort: "high" }) });
		const rows = rowsOf([issue("51"), issue("52")], ticked(["51"], ["52", { workflow: "implement" }]), from);
		expect(dispatchedIssues(rows)).toEqual([
			{ tracker: "github", key: "51", workflow: null, agent: "Claude Code", model: "opus", effort: "high" },
			{ tracker: "github", key: "52", workflow: "implement", agent: "Claude Code", model: "opus", effort: "high" },
		]);
		expect(dispatchFollowUps(rows, undefined).map(({ command }) => command)).toContain("claude --model opus --effort high");
		const over = renderToStaticMarkup(<IssueChoice row={rows[1]!} workflows={workflows} agents={chipsOf(from)} disabled={false} onChange={() => undefined} onWorkflow={() => undefined} />);
		expect(pressed(over)).toBe("Claude Code");
		expect(over).toContain('data-agent="Codex"');
		expect(over).toContain('aria-label="Model for #52"');
		expect(over).toContain('aria-label="Effort for #52"');
		const own = rowsOf([issue("52")], ticked(["52", { workflow: "implement", agent: null }]), from);
		expect(dispatchedIssues(own)).toEqual([{ tracker: "github", key: "52", workflow: "implement", agent: null }]);
	});

	test("another crew picked for this Dispatch starts its implementer, and one issue can still be changed", () => {
		const dispatches: DispatchState = { ...queued, crews: [{ name: "Duo", implementer: { agent: "Claude Code", model: "opus" } }, { name: "Other", implementer: { agent: "Codex", model: "gpt-5" } }], crew: "Duo" };
		const from = reads({ dispatches });
		const choices = ticked(["51"], ["52", { agent: "Claude Code" }]);
		const picked = (crew: string | undefined) => dispatchedIssues(phoneDispatchRows([issue("51"), issue("52")], choices, from, phoneDispatchSources(from, 3, crew))).map(({ agent, model }) => [agent, model]);
		expect(picked(undefined)).toEqual([["Claude Code", "opus"], ["Claude Code", "opus"]]);
		expect(picked("Other")).toEqual([["Codex", "gpt-5"], ["Claude Code", undefined]]);
		expect(picked("")).toEqual([["Codex", undefined], ["Claude Code", undefined]]);
		expect(picked("Gone")).toEqual(picked(undefined));
	});

	test("another crew drops what was touched of the last one's model, but not of a picked agent", () => {
		const fields = { agent: "claude" as const, model: "opus", effort: "low" };
		const choices: RowChoices = { "github:51": { ticked: true, workflow: null, agent: undefined, fields }, "github:52": { ticked: true, workflow: null, agent: "Claude Code", fields } };
		const after = withCrewPicked(choices);
		expect(after["github:51"]!.fields).toBeUndefined();
		expect(after["github:52"]!.fields).toEqual(fields);
	});

	test("a command that names its own model says the model is fixed, and no second one is sent", () => {
		const from = reads({ agents: { saved: saved(["Codex", "codex --model gpt-5"]), read: true }, dispatches: crewed({ agent: "Codex", model: "gpt-6" }) });
		const [row] = rowsOf([issue("51")], ticked(["51"]), from);
		expect(row!.model!.fixedModel).toBe("gpt-5");
		expect(dispatchedIssues([row!])[0]).not.toHaveProperty("model");
		const markup = renderToStaticMarkup(<IssueChoice row={row!} workflows={[]} agents={chipsOf(from)} disabled={false} onChange={() => undefined} onWorkflow={() => undefined} />);
		expect(markup).toContain("Model fixed by the command: gpt-5");
		expect(markup).not.toContain('aria-label="Model for #51"');
	});

	test("an agent that is not there to start is off and says why", () => {
		const agents = [...saved(["Codex", "codex"]), { name: "Helium", command: "agy", lookup: { state: "not-found" as const } }, { name: "Local", command: "./run", lookup: { state: "unusable" as const, message: "A relative path is not started." } }];
		const chips = chipsOf(reads({ agents: { saved: agents, read: true } }));
		expect(chips).toEqual([
			{ name: "Codex", label: "Codex", why: null },
			{ name: "Helium", label: "Helium (not found)", why: "Helium was not found on the desktop." },
			{ name: "Local", label: "Local (cannot start)", why: "A relative path is not started." },
		]);
		const [row] = rowsOf([issue("51")], ticked(["51"]));
		const markup = renderToStaticMarkup(<IssueChoice row={row!} workflows={[]} agents={chips} disabled={false} onChange={() => undefined} onWorkflow={() => undefined} />);
		expect(markup).toMatch(/data-agent="Helium" aria-pressed="false" disabled=""/);
	});

	test("the implementer's chip keeps its model and effort, and unread agents are said to be", () => {
		const from = reads({ dispatches: crewed({ agent: "Codex", model: "gpt-5" }) });
		expect(dispatchedIssues(rowsOf([issue("51")], ticked(["51", { agent: "Codex" }]), from))).toEqual([{ tracker: "github", key: "51", workflow: null, agent: "Codex", model: "gpt-5" }]);
		const unread = reads({ agents: { saved: [], read: false }, dispatches: crewed({ agent: "Codex" }) });
		expect(rowsOf([issue("51")], ticked(["51"]), unread)[0]!.problem).toBe("The desktop's agents are not read yet.");
	});

	test("a model name that cannot be one is said, not the default agent's reason", () => {
		const fields = { agent: "codex" as const, model: "-x", effort: "" };
		const [row] = rowsOf([issue("51")], { "github:51": { ticked: true, turn: 1, workflow: null, agent: undefined, fields } });
		expect(row!.problem).toStartWith("A model name is one line");
	});

	test("an implementer the desktop cannot start takes no other agent's place, and says so", () => {
		const from = reads({ dispatches: crewed({ agent: "Helium" }) });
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

describe("Timber's models, read again for a new connection (issue 1237)", () => {
	test("a list already read stays while it is read again and when that fails, so the command does not change", () => {
		const listed: ArenaModelSuggestions = { state: "listed", models: [], warning: null };
		const lists = withModelRead({}, "agy", listed);
		for (const answer of [{ state: "reading" }, { state: "failed", message: "The connection was lost." }] as const) {
			expect(withModelRead(lists, "agy", answer)).toBe(lists);
			expect(withModelRead({}, "agy", answer)).toEqual({ agy: answer });
		}
		expect(withModelRead(lists, "agy", { state: "none" })).toEqual({ agy: { state: "none" } });
	});

	test("each tool is asked about once, again of a new connection, and the last one's late answer is dropped", async () => {
		const kept: [string, string][] = [];
		const keep = (tool: string, answer: ArenaModelSuggestions) => void kept.push([tool, answer.state]);
		const slow = Promise.withResolvers<{ state: "none" }>();
		const first = () => slow.promise;
		const next = () => Promise.reject(new Error("The connection was lost."));
		const asked = { current: { list: first, tools: new Set<string>() } };
		const ask = (list: typeof first, tools: string) => askModels(asked, { repository: R, tools, list }, keep);
		ask(first, "agy codex");
		ask(first, "agy ");
		ask(next, "agy");
		slow.resolve({ state: "none" });
		await Bun.sleep(0);
		expect(kept).toEqual([["agy", "reading"], ["codex", "reading"], ["agy", "reading"], ["agy", "failed"]]);
	});
});

describe("the digest of what a phone showed", () => {
	const agents = [{ name: "Codex", command: "codex" }];
	const ask = { tracker: "github" as const, key: "51", workflow: null, agent: "Codex" };
	const ship: Workflow = { name: "ship", description: null, agent: { kind: "command", command: "claude", args: ["/ship"] } };

	test("is the same for the same start, and another for another command, model, effort, or prompt", () => {
		const base = shownStart(ask, agents, null);
		expect(base).toMatch(/^[0-9a-f]{16}$/);
		expect(shownStart({ ...ask, key: "52" }, [{ name: "Codex", command: "  codex " }], null)).toBe(base);
		for (const other of [shownStart(ask, [{ name: "Codex", command: "codex --search" }], null), shownStart({ ...ask, model: "gpt-5" }, agents, null), shownStart({ ...ask, effort: "high" }, agents, null), shownStart({ ...ask, workflow: "ship" }, agents, ship)]) expect(other).not.toBe(base);
		const own = shownStart({ ...ask, workflow: "ship", agent: null }, agents, ship);
		expect(own).not.toBe(shownStart({ ...ask, workflow: "ship", agent: null }, agents, { ...ship, agent: { kind: "command", command: "claude", args: ["/ship now"] } }));
	});

	test("is nothing when nothing would start", () => {
		expect(shownStart({ ...ask, agent: "Nobody" }, agents, null)).toBeNull();
		expect(shownStart({ ...ask, agent: null }, agents, null)).toBeNull();
	});
});

describe("racing an issue (issue 1324)", () => {
	const tools: ArenaToolList = { state: "listed", tools: [{ tool: "codex", effort: true, interactive: true }, { tool: "claude", effort: true, interactive: true }] };
	const agents: DispatchAgent[] = [
		...saved(["Codex", "codex"], ["Claude Code", "claude"], ["Searching", "codex --search"], ["Cursor", "cursor-agent"]),
		{ name: "Claude work", command: "claude", ownFolder: true, lookup: { state: "found", path: "" } },
		{ name: "Gone", command: "claude", lookup: { state: "not-found" } },
	];
	const notOffered = [{ name: "Cursor", why: "Cursor's policy bars it." }];
	const racing = (change: Partial<PhoneDispatchReads> = {}) => reads({ agents: { saved: agents, read: true }, dispatches: { ...queued, taken: 0, notOffered }, race: { tools, unsupported: false }, ...change });
	const raced = (racers = [{ agent: "Codex" }, { agent: "Claude Code" }], choice: { workflow?: string } = {}): RowChoices => ({ "github:51": { ticked: true, turn: 1, workflow: choice.workflow ?? null, agent: undefined, racers } });
	const row = (choices = raced(), from = racing(), limit = 3) => rowsOf([issue("51")], choices, from, limit)[0]!;
	const drawn = (from = racing(), choices = raced()) => {
		const sources = phoneDispatchSources(from, 3);
		return renderToStaticMarkup(<IssueChoice row={row(choices, from)} workflows={workflows} agents={agentChips(sources.agents, sources.locations)} racing={{ sources: sources.race!, agents: sources.agents, locations: sources.locations, choices }} disabled={false} onChange={() => undefined} onWorkflow={() => undefined} />);
	};

	test("sends its agents and shows the arena's command before it runs", () => {
		const from = racing();
		const issues = dispatchedIssues([row()]);
		expect(issues).toEqual([{ tracker: "github", key: "51", workflow: null, agent: null, racers: [{ agent: "Codex" }, { agent: "Claude Code" }] }]);
		const commands = dispatchCommands(R, issues, phoneDispatchSources(from, 3).agents);
		expect(commands[0]).toStartWith("timber arena new");
		expect(row().problem).toBeNull();
	});

	test("shows each agent with its model and effort in place of the one agent's fields, and a way to add one", () => {
		const markup = drawn();
		expect(markup).toContain('aria-label="Race for #51"');
		for (const field of ["Agent", "Model", "Effort"]) for (const at of [1, 2]) expect(markup).toContain(`aria-label="${field} for #51, racer ${at}"`);
		expect(markup).toContain('data-action="add-racer"');
		expect(markup).not.toContain('aria-label="Workflow for #51"');
		expect(markup).not.toContain('data-field="agent"');
		// Two is the fewest, so neither can be removed.
		expect(markup).not.toContain("Remove for #51");
	});

	test("leaves out each agent that cannot race, with its reason", () => {
		const markup = drawn();
		const left = [...markup.matchAll(/data-left-out="true">([^<]*)</g)].map(([, why]) => why!.replaceAll("&#x27;", "'"));
		expect(left).toEqual([
			"Searching cannot race. Its command has its own arguments, path, or config folder, which an arena does not use.",
			"Dispatch does not start Cursor. Cursor's policy bars it.",
			"Claude work cannot race. Its command has its own arguments, path, or config folder, which an arena does not use.",
			"Gone was not found on the desktop.",
		]);
		for (const name of ["Searching", "Cursor", "Claude work", "Gone"]) expect(markup).toMatch(new RegExp(`<option value="${name}" disabled=""`));
		for (const name of ["Searching", "Cursor", "Claude work", "Gone"]) expect(row(raced([{ agent: "Codex" }, { agent: name }])).problem).not.toBeNull();
		const older = racing({ race: { tools: { state: "listed", tools: [tools.tools[0]!] }, unsupported: false } });
		expect(row(raced(), older).problem).toBe("Claude Code cannot race. The Timber found does not run it in an arena.");
	});

	test("only its own problem holds it: not a workflow that left the list, but agents not read, the limit, and a Timber without arenas", () => {
		expect(row(raced(undefined, { workflow: "gone" })).problem).toBeNull();
		expect(row(raced(), racing({ agents: { saved: [], read: false } })).problem).toBe("The desktop's agents are not read yet.");
		expect(row(raced(), racing(), 1).problem).toBe("A race of 2 agents needs 2 places, and Workers at once is 1.");
		const none = racing({ race: { tools: null, unsupported: true } });
		expect(row(raced(), none).problem).toBe(RACE_TEXT.unsupported);
		const off = drawn(none, ticked(["51"]));
		expect(off).toMatch(/<input type="checkbox" aria-label="Race for #51" disabled=""/);
		expect(off).toContain(RACE_TEXT.unsupported);
	});

	test("too much to fit one message is said, and not sent", () => {
		expect(whyTooLarge({ repository: R, issues: dispatchedIssues([row()]) })).toBeNull();
		const long = Array.from({ length: 8 }, () => ({ agent: "a".repeat(1000), model: "m".repeat(1000) }));
		const issues = Array.from({ length: 4 }, (_, index) => ({ tracker: "github" as const, key: String(index + 1), workflow: null, agent: null, racers: long }));
		expect(whyTooLarge({ repository: R, issues })).toBe(DISPATCH_TOO_LARGE);
	});
});
