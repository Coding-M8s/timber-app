import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "../src/mainview/App";
import { DispatchList, dispatchBody } from "../src/mainview/components/DispatchDialog";
import {
	type DispatchSources, type RowChoices,
	describeDispatchFailure, describeStarting, dispatchCommands, dispatchFollowUps, dispatchRows, dispatchSubmitLabel, dispatchedIssues, standingFailures, whyNotTickable, withChoice, workflowPicked,
} from "../src/mainview/dispatch-format";
import { createMockEngine } from "../src/mainview/engine/mock";
import { startWorkRequest } from "../src/mainview/start-work-format";
import { boardKey, emptyBoard } from "../src/mainview/store/issue-board";
import { createAppStore } from "../src/mainview/store/store";
import { type DispatchFailure, type DispatchIssue, dispatchWorktreeRequest } from "../src/shared/dispatch";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { Worktree } from "../src/shared/model";
import { newWorktreeArguments } from "../src/shared/worktree-commands";

/** Dispatch in the window (issue 1091): the dialog's rows and commands, the board's words, and the store over the mock engine. */

const TIMBER = "/work/timber";
const HERE = "example/timber";
const issue = (key: string, change: Partial<SuggestedIssue> = {}): SuggestedIssue => ({
	tracker: "github", key, url: `https://github.com/${HERE}/issues/${key}`, title: `Issue ${key}`, status: { name: "Open", category: "open" }, assignee: null,
	worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", ...change,
});
const jira = issue("TIM-91", { tracker: "jira", url: "https://example.atlassian.net/browse/TIM-91" });
const linear = issue("API-21", { tracker: "linear", url: "https://linear.app/example/issue/API-21" });
const linkedTo = (key: string) => ({ path: `/w/${key}`, branch: `GH-${key}`, issue: { kind: "linked", tracker: "github", key, url: "" } }) as unknown as Worktree;
const AGENTS = [{ name: "Claude Code", command: "claude" }, { name: "Codex", command: "codex" }];
const found = AGENTS.map(({ name, command }) => ({ name, command, lookup: { state: "found" as const, path: `/bin/${command}` } }));
const sources = (change: Partial<DispatchSources> = {}): DispatchSources => ({
	githubRepository: HERE, worktrees: [], starting: [], agents: AGENTS, locations: found, repositoryAgent: null,
	workflows: { ok: true, workflows: [
		{ name: "implement", description: null, agent: { kind: "command", command: "claude", args: ["/implement"] } },
		{ name: "explore", description: null, agent: { kind: "not-set" } },
		{ name: "triage", description: null, agent: { kind: "none" } },
	] },
	...change,
});
const tick = (...keys: string[]): RowChoices => keys.reduce<RowChoices>((choices, key) => withChoice(choices, key, { ticked: true }), {});

describe("which issues can be ticked", () => {
	test("one with a worktree, someone else's, a blocked one, and one in line cannot, and each says why", () => {
		const blocker = { key: "12", title: "First", url: `https://github.com/${HERE}/issues/12` };
		expect(whyNotTickable(issue("51"), sources())).toBeNull();
		expect(whyNotTickable(issue("51", { assignee: "octo-sam", assignedToMe: true }), sources())).toBeNull();
		expect(whyNotTickable(issue("51", { worktree: { path: "/w/51", branch: "GH-51" } as unknown as SuggestedIssue["worktree"] }), sources())).toBe("Has a worktree");
		// Made since the tracker was read.
		expect(whyNotTickable(issue("51"), sources({ worktrees: [linkedTo("51")] }))).toBe("Has a worktree");
		expect(whyNotTickable(issue("51", { assignee: "jo-park" }), sources())).toBe("Assigned to jo-park");
		expect(whyNotTickable(issue("51", { blocked: true, blockedBy: [blocker] }), sources())).toBe("Blocked by #12");
		expect(whyNotTickable(issue("51", { blocked: true, blockedBy: [] }), sources())).toBe("Labeled blocked");
		expect(whyNotTickable(issue("51"), sources({ starting: [{ tracker: "github", key: "51" }] }))).toBe("Being dispatched");
		expect(whyNotTickable(issue("51"), sources({ githubRepository: "someone/else" }))).toContain("another GitHub repository");
	});

	test("a tick on a row that cannot be ticked any more counts for nothing", () => {
		const rows = dispatchRows([issue("51", { assignee: "jo-park" }), issue("52"), issue("53")], tick("github:51", "github:52"), sources());
		expect(rows.map(row => [row.label, row.ticked, row.note])).toEqual([["#51", false, "Assigned to jo-park"], ["#52", true, "Starts now"], ["#53", false, "Left out"]]);
		expect(dispatchedIssues(rows)).toHaveLength(1);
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
			const start = startWorkRequest(TIMBER, `${one.tracker}:${one.key}`, { branch: "", base: "" }, { closed: null, others: null, reassign: false }, one.workflow);
			expect(newWorktreeArguments(dispatchWorktreeRequest(TIMBER, one)!, "/r")).toEqual(newWorktreeArguments(start, "/r"));
		}
	});

	test("each follow-up command shows once, with the issues it is for", () => {
		const choices = withChoice(withChoice(tick("github:51", "github:52", "github:53"), "github:53", { workflow: "implement" }), "github:53", { agent: "Codex" });
		const lines = dispatchFollowUps(dispatchRows([issue("51"), issue("52"), issue("53")], choices, sources()), { agent: false, workflows: {} });
		expect(lines.map(line => line.command)).toEqual([expect.stringContaining("timber open --setup"), expect.stringContaining("--workflow implement"), "claude", "codex", "/implement"]);
		expect(lines[2]!.note).toBe("And starts Claude Code in the worktree of #51 and #52, without waiting for setup:");
	});

	test("the button counts", () => {
		expect([0, 1, 3].map(dispatchSubmitLabel)).toEqual(["Dispatch", "Dispatch 1", "Dispatch 3"]);
	});
});

describe("the list", () => {
	const list = (workflows: DispatchSources["workflows"], truncated = false) => {
		const from = sources({ workflows });
		return renderToStaticMarkup(<DispatchList rows={dispatchRows([issue("51"), issue("52")], tick("github:51"), from)} tracker="github" truncated={truncated} workflows={workflows} agents={AGENTS} locations={found} signIns={null} onChange={() => {}} onWorkflow={() => {}} />);
	};
	test("heads the issues with their count, and a row left out has its fields off", () => {
		const markup = list(sources().workflows);
		expect(markup).toContain("Open issues, 2");
		expect(markup).toContain('aria-label="Workflow for #51"');
		expect(markup.match(/<select[^>]* disabled=""/g)).toHaveLength(2);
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

describe("the board's words", () => {
	const at = (kind: "stopped" | "setup" | "agent" | "held-back" | "not-assigned", message: string): DispatchFailure => ({ tracker: "github", key: "51", kind, message, worktree: "/w/51" });
	test("name the issue with Timber's reason", () => {
		const worktrees = [linkedTo("51")];
		expect(describeDispatchFailure({ tracker: "jira", key: "TIM-91", kind: "not-created", message: "Jira is not reachable." }, [])).toBe("TIM-91 was not dispatched: Jira is not reachable.");
		expect(describeDispatchFailure({ tracker: "github", key: "51", kind: "not-created", message: "Use --reassign", assignees: ["jo", "sam"] }, [])).toBe("#51 was not dispatched: it is assigned to jo and sam in GitHub. Nothing was created or assigned.");
		expect(describeDispatchFailure(at("agent", "Codex is gone."), worktrees)).toBe("#51: the agent did not start in GH-51: Codex is gone.");
		expect(describeDispatchFailure(at("stopped", "Disk full."), worktrees)).toContain("Choose Run setup in the worktree's menu");
		expect(describeDispatchFailure(at("held-back", "setup ended with exit code 2"), worktrees)).toContain("wait_for_setup");
	});
	test("a failure is over once the issue has a worktree, or its worktree is gone", () => {
		const failures: DispatchFailure[] = [{ tracker: "github", key: "52", kind: "not-created", message: "x" }, at("agent", "y")];
		expect(standingFailures({ failures }, [linkedTo("51")])).toEqual(failures);
		expect(standingFailures({ failures }, [linkedTo("52")])).toEqual([]);
	});
	test("say which worktree is being made", () => {
		expect(describeStarting(undefined)).toBeNull();
		expect(describeStarting({ starting: [{ tracker: "github", key: "51" }, { tracker: "jira", key: "TIM-91" }] })).toBe("Creating the worktree for #51. Next: TIM-91.");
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
		expect(state.dispatches[TIMBER]!.workers.map(worker => worker.key)).toEqual(expect.arrayContaining(["TIM-91", "42"]));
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

	test("a dismissed failure stays off the board until it happens again", async () => {
		const { engine, store } = await setUp();
		const agent = store.getState().preferences.agents[0]!.name;
		const dispatch = async (key: string) => {
			await store.dispatchIssues({ repository: TIMBER, issues: [{ tracker: "github", key, workflow: null, agent }] });
			await settle();
		};
		const failed = () => store.getState().dispatches[TIMBER]!.failures.map(failure => failure.key);
		engine.endCommands("refused");
		await dispatch("42");
		store.dismissDispatchFailure(TIMBER, store.getState().dispatches[TIMBER]!.failures[0]!);
		expect(failed()).toEqual([]);
		// What the main process tells next still has it.
		await dispatch("51");
		expect(failed()).toEqual(["51"]);
		await dispatch("42");
		expect(failed()).toEqual(["51", "42"]);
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
		expect(renderToStaticMarkup(<App store={store} />)).toContain("Dispatch issues in timber");
		store.closeDialog();
		await settle();
		expect(listedIssues(store)).toEqual(before);
	});
});
