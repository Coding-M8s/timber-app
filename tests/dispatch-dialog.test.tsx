import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { DispatchList, dispatchBody } from "../src/mainview/components/DispatchDialog";
import {
	type DispatchSources, type RowChoices,
	describeDispatchFailure, describeStarting, dispatchCommands, dispatchFollowUps, dispatchRows, dispatchSubmitLabel, dispatchedIssues, standingFailures, whyNotTickable, withChoice, workflowPicked,
} from "../src/mainview/dispatch-format";
import { firstRacers } from "../src/mainview/race-format";
import { createMockEngine } from "../src/mainview/engine/mock";
import { startWorkRequest } from "../src/mainview/start-work-format";
import { boardKey, emptyBoard } from "../src/mainview/store/issue-board";
import { createAppStore } from "../src/mainview/store/store";
import { type DispatchFailure, type DispatchIssue, dispatchWorktreeRequest, taskName } from "../src/shared/dispatch";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { Worktree } from "../src/shared/model";
import { newWorktreeArguments } from "../src/shared/worktree-commands";
import { NO_BASE } from "../src/shared/rebase-command";

/** Dispatch in the window (issue 1091): the dialog's rows and commands, the board's words, and the store over the mock engine. */

const TIMBER = "/work/timber";
const HERE = "example/timber";
const issue = (key: string, change: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key, url: `https://github.com/${HERE}/issues/${key}`, title: `Issue ${key}`, status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null, ...change,
});
const jira = issue("TIM-91", { tracker: "jira", url: "https://example.atlassian.net/browse/TIM-91" });
const linear = issue("API-21", { tracker: "linear", url: "https://linear.app/example/issue/API-21" });
const linkedTo = (key: string) => ({ path: `/w/${key}`, branch: `GH-${key}`, issue: { kind: "linked", tracker: "github", key, url: "" } }) as unknown as Worktree;
const AGENTS = [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }];
const found = AGENTS.map(({ name, command }) => ({ name, command, lookup: { state: "found" as const, path: `/bin/${command}` } }));
const sources = (change: Partial<DispatchSources> = {}): DispatchSources => ({
	githubRepository: HERE, worktrees: [], starting: [], queue: [], free: 3, agents: AGENTS, locations: found, repositoryAgent: null, notOffered: [],
	workflows: { ok: true, workflows: [
		{ name: "implement", description: null, agent: { kind: "command", command: "claude", args: ["/implement"] } },
		{ name: "explore", description: null, agent: { kind: "not-set" } },
		{ name: "triage", description: null, agent: { kind: "none" } },
	] },
	...change,
});
const tick = (...keys: string[]): RowChoices => keys.reduce<RowChoices>((choices, key) => withChoice(choices, key, { ticked: true }), {});

describe("which issues can be ticked", () => {
	test("one with a worktree, someone else's, and one in line cannot, and each says why", () => {
		const blocker = { key: "12", title: "First", url: `https://github.com/${HERE}/issues/12` };
		expect(whyNotTickable(issue("51"), sources())).toBeNull();
		expect(whyNotTickable(issue("51", { assignee: "octo-sam", assignedToMe: true }), sources())).toBeNull();
		expect(whyNotTickable(issue("51", { worktree: { path: "/w/51", branch: "GH-51" } as unknown as SuggestedIssue["worktree"] }), sources())).toBe("Has a worktree");
		// Made since the tracker was read.
		expect(whyNotTickable(issue("51"), sources({ worktrees: [linkedTo("51")] }))).toBe("Has a worktree");
		expect(whyNotTickable(issue("51", { assignee: "jo-park" }), sources())).toBe("Assigned to jo-park");
		// A blocked one waits in the queue (issue 1092).
		expect(whyNotTickable(issue("51", { blocked: true, blockedBy: [blocker] }), sources())).toBeNull();
		expect(whyNotTickable(issue("51"), sources({ queue: [{ tracker: "github", key: "51" }] }))).toBe("Queued");
		expect(whyNotTickable(issue("51"), sources({ starting: [{ tracker: "github", key: "51" }] }))).toBe("Being dispatched");
		expect(whyNotTickable(issue("51"), sources({ githubRepository: "someone/else" }))).toContain("another GitHub repository");
	});

	test("a tick on a row that cannot be ticked any more counts for nothing", () => {
		const rows = dispatchRows([issue("51", { assignee: "jo-park" }), issue("52"), issue("53")], tick("github:51", "github:52"), sources());
		expect(rows.map(row => [row.label, row.ticked, row.note])).toEqual([["#51", false, "Assigned to jo-park"], ["#52", true, "Starts now"], ["#53", false, "Left out"]]);
		expect(dispatchedIssues(rows)).toHaveLength(1);
	});
});

describe("what a ticked issue says", () => {
	const blocker = (key: string) => ({ key, title: "", url: `https://github.com/${HERE}/issues/${key}` });
	const issues = [issue("51"), issue("52"), issue("53"), issue("55", { blocked: true, blockedBy: [blocker("51"), blocker("52")] })];

	test("the first ones ticked take the free places, a blocked one waits and takes none, and they are sent in the order they were ticked", () => {
		const rows = dispatchRows(issues, tick("github:55", "github:53", "github:51", "github:52"), sources({ free: 2 }));
		expect(rows.map(row => [row.label, row.note])).toEqual([["#51", "Starts now"], ["#52", "Starts when a place is free"], ["#53", "Starts now"], ["#55", "Waits for #51 and #52"]]);
		expect(dispatchedIssues(rows).map(one => one.key)).toEqual(["55", "53", "51", "52"]);
	});

	test("one ticked again goes to the end, and a blocked one left out says what blocks it", () => {
		const choices = withChoice(withChoice(tick("github:51", "github:52"), "github:51", { ticked: false }), "github:51", { ticked: true });
		const rows = dispatchRows(issues, choices, sources());
		expect(dispatchedIssues(rows).map(one => one.key)).toEqual(["52", "51"]);
		expect(rows[3]!.note).toBe("Blocked by #51, #52");
	});
});

describe("each issue's workflow and agent", () => {
	const chosen = (change: Parameters<typeof withChoice>[2], from = sources()) => {
		const [row] = dispatchRows([issue("51")], withChoice(tick("github:51"), "github:51", change), from);
		return { sent: dispatchedIssues([row!])[0], problem: row!.problem };
	};
	const sent = (workflow: string | null, agent: string | null): DispatchIssue => ({ tracker: "github", key: "51", workflow, agent });

	test("no workflow and the default agent at first, then as picked", () => {
		expect(chosen({})).toEqual({ sent: sent(null, "Claude Code"), problem: null });
		expect(chosen({}, sources({ repositoryAgent: "Codex" })).sent).toEqual(sent(null, "Codex"));
		expect(chosen({ agent: "Codex" }).sent).toEqual(sent(null, "Codex"));
		expect(chosen({ workflow: "implement" }).sent).toEqual(sent("implement", null));
		expect(chosen({ workflow: "implement", agent: "Codex" }).sent).toEqual(sent("implement", "Codex"));
		expect(chosen({ workflow: "explore" }).sent).toEqual(sent("explore", "Claude Code"));
	});

	test("picking a workflow with its own agent takes that agent, and any other keeps the pick", () => {
		expect(workflowPicked("implement", sources())).toEqual({ workflow: "implement", agent: undefined });
		expect(workflowPicked("explore", sources())).toEqual({ workflow: "explore" });
	});

	test("with no default agent the row says why, in the words used elsewhere, and an agent can still be picked", () => {
		const none = sources({ locations: AGENTS.map(({ name, command }) => ({ name, command, lookup: { state: "not-found" as const } })) });
		expect(chosen({}, none).problem).toBe("None of the agents in Settings, Agents was found. Pick an agent.");
		expect(chosen({ agent: "Codex" }, none)).toEqual({ sent: sent(null, "Codex"), problem: null });
		expect(chosen({}, sources({ agents: [] })).problem).toBe("No agent is saved in Settings, Agents.");
		expect(chosen({ workflow: "triage" }).problem).toBe("The triage workflow turns the agent off. Pick an agent.");
	});
});

describe("the commands", () => {
	test("are those of Start work for an open issue, in GitHub, Jira, and Linear", () => {
		const rows = dispatchRows([issue("51"), jira, linear], withChoice(tick("github:51", "jira:TIM-91", "linear:API-21"), "github:51", { workflow: "implement" }), sources());
		const issues = dispatchedIssues(rows);
		expect(dispatchCommands(TIMBER, issues)).toEqual([
			"timber new --workflow implement --assign --no-setup --result-file <temporary file> --no-editor --no-agent -- github:51",
			"timber new --assign --no-setup --result-file <temporary file> --no-editor --no-agent -- jira:TIM-91",
			"timber new --assign --no-setup --result-file <temporary file> --no-editor --no-agent -- linear:API-21",
		]);
		for (const one of issues) {
			const start = startWorkRequest(TIMBER, `${one.tracker}:${one.key}`, { branch: "", base: NO_BASE }, { closed: null, others: null, reassign: false }, one.workflow);
			expect(newWorktreeArguments(dispatchWorktreeRequest(TIMBER, one)!, "/r")).toEqual(newWorktreeArguments(start, "/r"));
		}
	});

	test("each follow-up command shows once, with the issues it is for", () => {
		const choices = withChoice(withChoice(tick("github:51", "github:52", "github:53"), "github:53", { workflow: "implement" }), "github:53", { agent: "Codex" });
		const lines = dispatchFollowUps(dispatchRows([issue("51"), issue("52"), issue("53")], choices, sources()), { agent: false, workflows: {} });
		expect(lines.map(line => line.command)).toEqual([expect.stringContaining("timber open --setup"), expect.stringContaining("--workflow implement"), "claude", "codex", "/implement"]);
		expect(lines[2]!.note).toBe("And starts Claude Code in the worktree of #51 and #52, without waiting for setup:");
	});

	test("a model and effort chosen for one issue are sent with it, and its agent's command shows them (issue 1226)", () => {
		const fields = (model: string, effort: string) => ({ agent: "codex" as const, model, effort });
		const choices = withChoice(withChoice(tick("github:51", "github:52", "github:53"), "github:52", { agent: "Codex", fields: fields("gpt-6.2-sol", "high") }), "github:53", { agent: "Codex", fields: fields("", "") });
		const rows = dispatchRows([issue("51"), issue("52"), issue("53")], choices, sources());
		const sent = dispatchedIssues(rows);
		// A row nobody changed sends no key at all, so an older desktop reads it as before.
		expect(sent.map(one => Object.keys(one).sort())).toEqual([["agent", "key", "tracker", "workflow"], ["agent", "effort", "key", "model", "tracker", "workflow"], ["agent", "key", "tracker", "workflow"]]);
		expect(dispatchFollowUps(rows, { agent: false, workflows: {} }).map(line => line.command).slice(1)).toEqual(["claude", `codex --model gpt-6.2-sol --config 'model_reasoning_effort="high"'`, "codex"]);
	});

	test("the button counts", () => {
		expect([0, 1, 3].map(dispatchSubmitLabel)).toEqual(["Dispatch", "Dispatch 1", "Dispatch 3"]);
	});
});

describe("a race (issue 1244)", () => {
	const race = { kinds: {}, tools: null, limit: 3, unsupported: false, by: "dispatch" as const };
	const raced = (racers: { agent: string }[], change: Partial<DispatchSources> = {}) => {
		const from = sources({ race, ...change });
		const choices = withChoice(tick("github:51", "github:52"), "github:51", { racers, workflow: "implement" });
		return { from, choices, rows: dispatchRows([issue("51"), issue("52")], choices, from) };
	};
	const both = [{ agent: "Claude Code" }, { agent: "Codex" }];

	test("takes a place for each agent, runs no workflow, and is sent with its agents", () => {
		const { rows } = raced(both, { free: 2 });
		expect(rows.map(row => [row.note, row.problem])).toEqual([["Starts now", null], ["Starts when a place is free", null]]);
		expect(dispatchedIssues(rows)[0]).toEqual({ tracker: "github", key: "51", workflow: null, agent: null, racers: both });
	});

	test("shows the arena command and the assignee one, and no agent command of its own", () => {
		const { rows } = raced(both);
		const commands = dispatchCommands(TIMBER, dispatchedIssues(rows), AGENTS);
		expect(commands[0]).toBe("timber arena new --tool=claude --runs=1 --tool=codex --runs=1 --prompt-file <task file> --no-editor --no-agent --result-file <temporary file> -- github:51");
		expect(commands[1]).toContain("--assign");
		expect(commands).toHaveLength(3);
		expect(dispatchFollowUps(rows, { agent: false, workflows: {} }).map(line => line.command).slice(1)).toEqual(["claude"]);
	});

	test("starts with the row's agent and another that can, or the same again where only one can", () => {
		const agents = (racers: { agent: string }[]) => racers.map(racer => racer.agent);
		expect(agents(firstRacers("Codex", AGENTS, race))).toEqual(["Codex", "Claude Code"]);
		expect(agents(firstRacers(undefined, AGENTS, race))).toEqual(["Claude Code", "Codex"]);
		expect(agents(firstRacers("Claude Code", [AGENTS[0]!], race))).toEqual(["Claude Code", "Claude Code"]);
		expect(agents(firstRacers("Claude Code", [], race))).toEqual(["", ""]);
	});

	test("says why it cannot start: too few, too wide, an agent left out, or no arenas", () => {
		const problem = (racers: { agent: string }[], change: Partial<DispatchSources> = {}) => raced(racers, change).rows[0]!.problem;
		expect(problem([{ agent: "Codex" }])).toBe("A race takes at least 2 agents.");
		expect(problem(both, { race: { ...race, limit: 1 } })).toBe("A race of 2 agents needs 2 places, and Workers at once is 1.");
		expect(problem(both, { race: { ...race, unsupported: true } })).toBe("The Timber found has no arenas, so nothing can race.");
		const own = [...AGENTS, { name: "Mine", command: "claude --dangerously-skip-permissions" }];
		expect(problem([{ agent: "Claude Code" }, { agent: "Mine" }], { agents: own })).toContain("Mine cannot race.");
	});

	test("a ticked row has the Race switch, and a raced one each agent's fields", () => {
		const { rows, choices, from } = raced(both);
		const markup = renderToStaticMarkup(<DispatchList rows={rows} choices={choices} race={from.race} tracker="github" truncated={false} workflows={from.workflows} agents={AGENTS} locations={found} signIns={null} notOffered={[]} onChange={() => {}} onWorkflow={() => {}} />);
		expect(markup).toContain('aria-label="Race for #51"');
		expect(markup).toContain('aria-label="Race for #52"');
		expect(markup).toContain('aria-label="Agent for #51, racer 1"');
		expect(markup).toContain('aria-label="Model for #51, racer 2"');
		// Two agents is the fewest, so neither can be removed.
		expect(markup).not.toContain("Remove for #51");
		expect(markup).toContain("Add agent");
	});
});

describe("the list", () => {
	const list = (workflows: DispatchSources["workflows"], truncated = false) => {
		const from = sources({ workflows });
		return renderToStaticMarkup(<DispatchList rows={dispatchRows([issue("51"), issue("52")], tick("github:51"), from)} tracker="github" truncated={truncated} workflows={workflows} agents={AGENTS} locations={found} signIns={null} notOffered={from.notOffered} onChange={() => {}} onWorkflow={() => {}} />);
	};
	test("heads the issues with their count, and a row left out has its fields off", () => {
		const markup = list(sources().workflows);
		expect(markup).toContain("Open issues, 2");
		expect(markup).toContain('aria-label="Workflow for #51"');
		expect(markup.match(/<select[^>]* disabled=""/g)).toHaveLength(2);
	});
	test("a ticked row whose agent takes a model has Model and Effort fields, and one left out has none (issue 1226)", () => {
		const markup = list(sources().workflows);
		expect(markup).toContain('aria-label="Model for #51"');
		expect(markup).toContain('aria-label="Effort for #51"');
		expect(markup).not.toContain('aria-label="Model for #52"');
	});
	test("has no Workflow column without workflows, and says when they could not be read or the list was cut off", () => {
		expect(list({ ok: true, workflows: [] })).not.toContain("Workflow");
		expect(list({ ok: false, message: "Invalid TOML" })).toContain("Workflows could not be read, so none can be picked. Invalid TOML");
		expect(list(sources().workflows, true)).toContain("GitHub has more.");
	});
	test("a tracker signed out or not reached shows the issues board's words, and an answer from before the dialog opened does not count", () => {
		const trackers = { ok: true as const, defaultTracker: "github" as const, available: ["github" as const], githubRepository: HERE, githubProject: null };
		const board = { ...emptyBoard(), trackers, latest: { [boardKey("github", "open")]: { at: 5, result: { ok: true as const, outcome: "failed" as const, reason: "sign-in-needed" as const, diagnostic: "gh auth login" } } } };
		expect(dispatchBody(board as never, "github", 5, null)).toMatchObject({ kind: "quiet", detail: "gh auth login" });
		expect(dispatchBody(board as never, "github", 6, null)).toEqual({ kind: "loading" });
		expect(dispatchBody({ ...emptyBoard(), trackers: { ok: false, message: "no Timber" } }, null, 0, null)).toMatchObject({ kind: "quiet", detail: "no Timber" });
	});
});

describe("an agent Dispatch does not offer (issue 1232)", () => {
	const notOffered = [{ name: "Cursor", why: "Cursor's policy bars it." }];
	const agents = [...AGENTS, { name: "Cursor", command: "cursor-agent" }];
	const locations = [...found, { name: "Cursor", command: "cursor-agent", lookup: { state: "found" as const, path: "/bin/cursor-agent" } }];
	const draw = (from: DispatchSources, rows = dispatchRows([issue("51")], tick("github:51"), from)) =>
		renderToStaticMarkup(<DispatchList rows={rows} tracker="github" truncated={false} workflows={from.workflows} agents={agents} locations={from.locations} signIns={null} notOffered={from.notOffered} onChange={() => {}} onWorkflow={() => {}} />);

	test("is left out of the list, which says why in one line", () => {
		const markup = draw(sources({ agents, locations, notOffered }));
		expect(markup).not.toContain('<option value="Cursor"');
		expect(markup.match(/Dispatch does not start Cursor\. Cursor/g)).toHaveLength(1);
	});

	test("as the repository's default it stays shown and off, the row says why, and nothing takes its place", () => {
		const from = sources({ agents, locations, notOffered, repositoryAgent: "Cursor" });
		const [row] = dispatchRows([issue("51")], tick("github:51"), from);
		expect(row!.problem).toBe("Dispatch does not start Cursor. Cursor's policy bars it. Pick another agent.");
		expect(draw(from)).toMatch(/<option value="Cursor" disabled="" selected="">/);
		expect(dispatchFollowUps([row!], undefined).map(step => step.command).join()).not.toContain("cursor-agent");
	});

	test("a workflow whose own command is Cursor's says so", () => {
		const from = sources({ workflows: { ok: true, workflows: [{ name: "ship", description: null, agent: { kind: "command", command: "cursor-agent", args: ["/ship"] } }] } });
		const [row] = dispatchRows([issue("51")], withChoice(tick("github:51"), "github:51", { workflow: "ship" }), from);
		expect(row!.problem).toStartWith("Dispatch does not start the ship workflow's agent. Cursor's policy");
		expect(row!.problem).toEndWith("Pick another agent.");
	});
});

describe("the board's words", () => {
	const at = (kind: "stopped" | "setup" | "agent" | "held-back" | "not-assigned", message: string): DispatchFailure => ({ tracker: "github", key: "51", kind, message, worktree: "/w/51" });
	test("name the issue with Timber's reason", () => {
		const worktrees = [linkedTo("51")];
		expect(describeDispatchFailure({ tracker: "jira", key: "TIM-91", kind: "not-created", message: "Jira is not reachable." }, [])).toBe("TIM-91 was not dispatched: Jira is not reachable.");
		expect(describeDispatchFailure({ tracker: "github", key: "51", kind: "not-created", message: "Use --reassign", assignees: ["jo", "sam"] }, [])).toBe("#51 was not dispatched: it is assigned to jo and sam in GitHub. Nothing was created or assigned.");
		expect(describeDispatchFailure(at("agent", "Codex is gone."), worktrees)).toBe("#51: the agent did not start in GH-51: Codex is gone.");
		expect(describeDispatchFailure(at("stopped", "Disk full."), worktrees)).toContain("Choose Run setup in the worktree's menu");
		expect(describeDispatchFailure({ tracker: "github", key: "51", kind: "closed" }, [])).toBe("#51 left the queue: it was closed in GitHub. Nothing was started.");
		expect(describeDispatchFailure({ tracker: "github", key: "51", kind: "linked" }, worktrees)).toBe("#51 left the queue: it has a worktree now. The queue started no agent in it.");
		expect(describeDispatchFailure(at("held-back", "setup ended with exit code 2"), worktrees)).toContain("wait_for_setup");
	});
	test("a failure is over once the issue has a worktree, or its worktree is gone", () => {
		const failures: DispatchFailure[] = [{ tracker: "github", key: "52", kind: "not-created", message: "x" }, at("agent", "y")];
		expect(standingFailures({ failures }, [linkedTo("51")])).toEqual(failures);
		expect(standingFailures({ failures }, [linkedTo("52")])).toEqual([]);
	});
	test("say which worktree is being made", () => {
		expect(describeStarting(undefined)).toBeNull();
		expect(describeStarting({ starting: [{ tracker: "github", key: "51" }, { tracker: "jira", key: "TIM-91" }], queue: [] })).toBe("Creating the worktree for #51. Next: TIM-91.");
	});
});

describe("the store, over the mock engine", () => {
	const settle = async () => {
		for (let round = 0; round < 60; round++) await Bun.sleep(1);
	};
	async function setUp() {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		await store.savePreferences({ showOrchestration: true });
		store.openOrchestration(TIMBER);
		await settle();
		return { engine, store };
	}
	const listedIssues = (store: Awaited<ReturnType<typeof setUp>>["store"]) => store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees.flatMap(({ issue: link }) => link?.kind === "linked" ? [`${link.tracker}:${link.key}`] : []);

	test("dispatched issues become linked worktrees with an agent each, the board stays, and the state names their workflow", async () => {
		const { store } = await setUp();
		const agent = store.getState().preferences.agents[0]!.name;
		const before = store.getState().selection?.worktree;
		expect(await store.dispatchIssues({ repository: TIMBER, issues: [{ tracker: "jira", key: "TIM-91", workflow: null, agent }, { tracker: "github", key: "999999", workflow: null, agent }, { tracker: "github", key: "42", workflow: null, agent }] })).toBeNull();
		await settle();
		expect(listedIssues(store)).toEqual(expect.arrayContaining(["jira:TIM-91", "github:42"]));
		const state = store.getState();
		expect(state.main).toEqual({ kind: "orchestration", repository: TIMBER });
		expect(state.selection?.worktree).toBe(before);
		expect(state.dispatches[TIMBER]!.workers.map(taskName)).toEqual(expect.arrayContaining(["TIM-91", "42"]));
		for (const worker of state.dispatches[TIMBER]!.workers) expect(state.terminals.some(session => session.path === worker.worktree && session.kind === "agent")).toBe(true);
	});

	test("one the engine refuses says why, and one Timber refuses is on the board", async () => {
		const { engine, store } = await setUp();
		expect(await store.dispatchIssues({ repository: TIMBER, issues: [{ tracker: "github", key: "42", workflow: null, agent: "Nobody" }] })).toContain("There is no agent named Nobody");
		engine.endCommands("refused");
		await store.dispatchIssues({ repository: TIMBER, issues: [{ tracker: "github", key: "42", workflow: null, agent: store.getState().preferences.agents[0]!.name }] });
		await settle();
		expect(store.getState().dispatches[TIMBER]!.failures).toMatchObject([{ key: "42", kind: "not-created" }]);
		expect(renderToStaticMarkup(<App store={store} />)).toContain("#42 was not dispatched: ");
	});

	test("issues over the limit and blocked ones wait on the board, Start now and Remove change the queue, and Settings counts it", async () => {
		const { store } = await setUp();
		const agent = store.getState().preferences.agents[0]!.name;
		const at = (key: string) => ({ tracker: "github" as const, key });
		const dispatches = () => store.getState().dispatches[TIMBER]!;
		expect(await store.dispatchIssues({ repository: TIMBER, limit: 1, issues: ["42", "51", "46"].map(key => ({ ...at(key), workflow: null, agent })) })).toBeNull();
		await settle();
		expect(dispatches()).toMatchObject({ limit: 1, taken: 1, workers: [{ key: "42" }], queue: [{ key: "51" }, { key: "46", wait: { on: "blockers", blockers: [{ key: "42" }] } }] });
		expect(renderToStaticMarkup(<App store={store} />)).toContain("Waits for #42");
		await store.changeDispatchQueue(TIMBER, { kind: "start", issue: at("46") });
		await store.changeDispatchQueue(TIMBER, { kind: "remove", issue: at("51") });
		await settle();
		expect(dispatches()).toMatchObject({ workers: [{ key: "42" }, { key: "46" }], queue: [] });
		await store.changeDispatchQueue(TIMBER, { kind: "remove", issue: at("51") });
		expect(store.getState().toasts.at(-1)?.text).toContain("51 is not in the queue any more.");
		await store.readEveryDispatch();
		expect(store.getState().dispatches[TIMBER]!.queue).toEqual([]);
	});

	test("the mock holds an issue whose plan is nearly used up, as the main process does, and Start anyway starts it (issue 1230)", async () => {
		const { engine, store } = await setUp();
		const agent = store.getState().preferences.agents.find(row => row.command === "codex")!.name;
		engine.setUsage("codex", { state: "read", windows: [{ label: "5-hour", percentUsed: 96, resetsAt: new Date(Date.now() + 3_600_000).toISOString(), model: null }] });
		expect(await store.dispatchIssues({ repository: TIMBER, issues: [{ tracker: "github", key: "42", workflow: null, agent }] })).toBeNull();
		await settle();
		const dispatches = () => store.getState().dispatches[TIMBER]!;
		expect(dispatches()).toMatchObject({ workers: [], queue: [{ key: "42", limit: { why: `${agent}'s 5-hour limit has 4% left.` } }] });
		await store.changeDispatchQueue(TIMBER, { kind: "start", issue: { tracker: "github", key: "42" } });
		await settle();
		expect(dispatches()).toMatchObject({ workers: [{ key: "42" }], queue: [] });
	});

	test("a dismissed failure stays off the board until it happens again", async () => {
		const { engine, store } = await setUp();
		const agent = store.getState().preferences.agents[0]!.name;
		const dispatch = async (key: string, tracker: "github" | "jira" = "github") => {
			await store.dispatchIssues({ repository: TIMBER, issues: [{ tracker, key, workflow: null, agent }] });
			await settle();
		};
		const failed = () => store.getState().dispatches[TIMBER]!.failures.map(taskName);
		engine.endCommands("refused");
		await dispatch("42");
		store.dismissDispatchFailure(TIMBER, store.getState().dispatches[TIMBER]!.failures[0]!);
		expect(failed()).toEqual([]);
		// What the main process tells next still has it.
		await dispatch("TIM-91", "jira");
		expect(failed()).toEqual(["TIM-91"]);
		await dispatch("42");
		expect(failed()).toEqual(["TIM-91", "42"]);
	});

	test("the issues board opened while the dialog still reads the trackers reads its lists all the same", async () => {
		const { store } = await setUp();
		void store.readBoardTrackers(TIMBER);
		store.openBoard(TIMBER);
		await settle();
		expect(Object.keys(store.getState().issueBoards[TIMBER]!.latest)).not.toEqual([]);
	});

	test("the board's button opens the dialog, which asks nothing of Timber's worktrees until Dispatch", async () => {
		const { store } = await setUp();
		const before = listedIssues(store);
		expect(renderToStaticMarkup(<App store={store} />)).toContain("Dispatch\u2026");
		store.openDialog({ kind: "dispatch-issues", repository: TIMBER });
		expect(renderToStaticMarkup(<App store={store} />)).toContain("Dispatch in timber");
		store.closeDialog();
		await settle();
		expect(listedIssues(store)).toEqual(before);
	});
});

describe("the crew's implementer (issue 1231)", () => {
	const crew = (change: Partial<NonNullable<DispatchSources["implementer"]>> = {}, from: Partial<DispatchSources> = {}) => sources({ implementer: { agent: "Codex", model: "gpt-5", effort: "high", ...change }, ...from });
	const one = (from: DispatchSources, choice: Partial<RowChoices[string]> = {}) => dispatchRows([issue("51")], withChoice(tick("github:51"), "github:51", choice), from)[0]!;

	test("starts each issue with its model and effort, in place of a workflow's agent too, and one issue can be changed", () => {
		for (const workflow of [null, "implement", "explore", "triage"]) {
			expect(dispatchedIssues([one(crew(), { workflow })])).toEqual([{ tracker: "github", key: "51", workflow, agent: "Codex", model: "gpt-5", effort: "high" }]);
		}
		expect(one(crew(), { workflow: "implement" }).plan.source).toBe("override");
		expect(dispatchedIssues([one(crew(), { agent: "Claude Code" })])).toEqual([{ tracker: "github", key: "51", workflow: null, agent: "Claude Code" }]);
		// The workflow's own can be asked for again, and counts for nothing once the workflow sets none.
		expect(dispatchedIssues([one(crew(), { workflow: "implement", agent: null })])).toEqual([{ tracker: "github", key: "51", workflow: "implement", agent: null }]);
		expect(dispatchedIssues([one(crew(), { workflow: "explore", agent: null })])[0]!.agent).toBe("Codex");
		expect(one(crew(), { workflow: "implement" }).command).toContain("gpt-5");
	});

	test("one whose agent was deleted says so and starts what starts with no crew", () => {
		const from = crew({ agent: "Helium", deleted: true });
		expect(one(from).plan).toMatchObject({ source: "pick", agent: { name: "Claude Code" } });
		expect(one(from).crewNote).toBe("The crew's implementer, Helium, is not saved in Settings, Agents, so the default agent is used.");
		expect(one(from, { workflow: "implement" }).plan.source).toBe("workflow");
		expect(one(from, { workflow: "implement" }).crewNote).toContain("so the workflow's choice stands.");
		expect(one(from, { workflow: "triage" }).problem).toContain("turns the agent off");
		expect(dispatchedIssues([one(from)])).toEqual([{ tracker: "github", key: "51", workflow: null, agent: "Claude Code" }]);
	});

	test("one barred, not installed, or not looked for takes no other agent's place", () => {
		expect(one(crew({ why: "Codex cannot be the implementer. No." })).problem).toBe("Codex cannot be the implementer. No. Pick another agent.");
		const gone = found.map(location => location.name === "Codex" ? { ...location, lookup: { state: "not-found" as const } } : location);
		expect(one(crew({}, { locations: gone })).problem).toBe("Codex, the crew's implementer, was not found. Pick another agent.");
		expect(one(crew({}, { locations: null })).problem).toContain("has not found out yet whether Codex");
	});

	test("a model or effort its command cannot take is left out, and the row says so", () => {
		const fixed = [AGENTS[0]!, { name: "Codex", command: "codex --model gpt-4" }];
		const locations = fixed.map(({ name, command }) => ({ name, command, lookup: { state: "found" as const, path: `/bin/codex` } }));
		const row = one(crew({}, { agents: fixed, locations }));
		expect(row.choice).toEqual({ effort: "high" });
		expect(row.crewNote).toContain("already sets the model gpt-4, not gpt-5");
	});

	test("picked by name it still starts at the role's model and effort, barred from the role or not", () => {
		for (const from of [crew(), crew({ why: "Codex cannot be the implementer. No." })]) {
			const row = one(from, { agent: "Codex" });
			expect(dispatchedIssues([row])).toEqual([{ tracker: "github", key: "51", workflow: null, agent: "Codex", model: "gpt-5", effort: "high" }]);
			expect(row.problem).toBeNull();
		}
	});
});
