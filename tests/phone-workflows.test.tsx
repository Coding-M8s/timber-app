import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Worktree } from "../src/shared/model";
import type { PhoneEngine } from "../src/shared/phone/methods";
import { readOpenTerminalParams } from "../src/shared/phone/action-params";
import type { SetupWait } from "../src/shared/setup-wait";
import type { TerminalSession } from "../src/shared/terminal";
import type { Workflow } from "../src/shared/workflows";
import { PRIMARY_NO_SETUP } from "../src/mainview/setup-format";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { sampleWorkflows } from "../src/mainview/engine/mock-workflows";
import { setupCommand as desktopSetupCommand } from "../src/mainview/components/worktree-modes/agent-choice";
import { worktreeLabel } from "../src/mainview/format";
import { WORKFLOWS_EMPTY } from "../src/mainview/workflows-panel-format";
import { newWorktreeCommand, openBranchCommand, runNewWorktree, startNote, startOf } from "../src/phone/action-plan";
import { createDemoEngine } from "../src/phone/demo-engine";
import { WorkflowPick } from "../src/phone/screens/NewWorktreeScreen";
import { WorkflowRows, WorkflowSheet, WorkflowsPanel } from "../src/phone/screens/WorkflowsPanel";
import { WORKFLOW_SETUP_NOTE, workflowStart } from "../src/mainview/workflow-start-format";
import { pickProblem, pickedWorkflow, readRepositoryWorkflows, runWorkflow, workflowOptions, workflowSheet } from "../src/phone/workflow-plan";

/** Workflows on the phone (issue 918): the list, the start sheet, the run, and the commands shown. */

const repository = sampleRepositories.find(each => each.name === "timber")!;
const worktree: Worktree = { ...repository.worktrees.find(each => !each.primary)!, pathExists: true };
const primary: Worktree = { ...worktree, primary: true };
const [review, triage, explore] = sampleWorkflows as [Workflow, Workflow, Workflow];
/** The sample review workflow's agent, as the sheet shows it and the request says it. */
const REVIEW_COMMAND = "claude --permission-mode plan";
const claude = { name: "Claude Code" };
const none = { reason: "None of the agents in Settings, Agents was found." };
const ignore = () => {};

/** An engine that records what it is asked to open, each request read as the bridge reads it. */
function fake(options: { rule?: SetupWait | null; refuse?: "setup" | "agent" | "both" } = {}) {
	const asked: unknown[] = [];
	const engine = {
		async openTerminal(request: unknown) {
			const { repository: _repository, worktree: _worktree, cols: _cols, rows: _rows, ...start } = readOpenTerminalParams(request);
			asked.push(start);
			const what = start.timberWorktreeSetup === undefined ? "agent" : "setup";
			if (options.refuse === what || options.refuse === "both") return { outcome: "not-configured" as const, message: "Timber said no." };
			return { outcome: "opened" as const, session: { id: what } as TerminalSession };
		},
		readSetupWait: async () => options.rule ?? null,
	} as unknown as PhoneEngine;
	return { engine, asked };
}
const input = (workflow: Workflow, setup = true, fallback: { name: string } | { reason: string } = claude) => ({ repository: repository.path, worktree, workflow, fallback, setup });

describe("what a workflow starts", () => {
	test("its own agent, the default agent when it sets none, or nothing", () => {
		expect(workflowStart(review, claude)).toEqual({ kind: "workflow", workflow: "review", command: "claude --permission-mode plan" });
		expect(workflowStart(triage, claude)).toEqual({ kind: "none" });
		expect(workflowStart(explore, claude)).toEqual({ kind: "agent", name: "Claude Code" });
		expect(workflowStart(explore, none)).toEqual({ kind: "none" });
	});

	test("a saved agent is asked for with the workflow, with what was shown of it, so the desktop starts nothing once it sets something else", () => {
		expect(startOf({ kind: "agent", name: "Codex" }, "explore")).toEqual({ name: "Codex", start: { workflowAgent: { workflow: "explore", agent: "Codex", shown: null } } });
		expect(startOf({ kind: "agent", name: "Codex" })).toEqual({ name: "Codex", start: { agent: "Codex" } });
		expect(startOf({ kind: "shell" }, "explore").start).toBeNull();
	});
});

describe("the start sheet", () => {
	test("shows setup's command as the desktop words it, then the agent's command", () => {
		const sheet = workflowSheet(worktree, review, claude, true);
		expect(sheet.steps.map(step => step.command)).toEqual([desktopSetupCommand(worktree.path, "review"), "claude --permission-mode plan"]);
		expect(sheet.steps[0]!.command).toContain("--workflow review");
		expect(sheet.steps[1]!.note).toContain("only while this page stays open and connected");
		expect(sheet.notes).toEqual(["Check out a pull request to review", WORKFLOW_SETUP_NOTE]);
		expect(sheet.blocker).toBeNull();
		expect(workflowSheet(worktree, review, claude, false)).toMatchObject({ notes: ["Check out a pull request to review"], steps: [{ command: "claude --permission-mode plan" }] });
	});

	test("names the default agent, whose command only the desktop knows", () => {
		expect(workflowSheet(worktree, explore, claude, false).steps).toEqual([{ note: "Starts Claude Code in the worktree.", command: null }]);
	});

	test("says in the desktop's words why no agent starts, and is off when nothing would run or the folder is missing", () => {
		expect(workflowSheet(worktree, triage, claude, true).notes).toContain("No agent.");
		const without = workflowSheet(worktree, explore, none, false);
		expect(without.notes).toEqual([`Starts no agent. ${none.reason}`]);
		expect(without.blocker).toContain("Nothing to start");
		expect(workflowSheet(worktree, explore, none, true).blocker).toBeNull();
		expect(workflowSheet({ ...worktree, pathExists: false }, review, claude, true).blocker).toBe("The worktree's folder is missing.");
	});
});

describe("running a workflow on a worktree", () => {
	test("setup first and then its agent, whose session opens", async () => {
		const { engine, asked } = fake();
		expect(await runWorkflow(engine, input(review))).toMatchObject({ outcome: "started", session: { id: "agent" }, waiting: null });
		expect(asked).toEqual([{ timberWorktreeSetup: { workflow: "review" } }, { workflowAgent: { workflow: "review", shown: REVIEW_COMMAND } }]);
	});

	test("an agent that waits for setup by the workflow's own rule is handed back", async () => {
		const { engine, asked } = fake({ rule: { agent: false, workflows: { review: true } } });
		const run = await runWorkflow(engine, input(review));
		expect(run).toMatchObject({ outcome: "started", session: { id: "setup" }, waiting: { agent: "the review workflow's agent", start: { workflowAgent: { workflow: "review", shown: REVIEW_COMMAND } }, worktree: worktree.path } });
		expect(asked).toHaveLength(1);
		const beside = fake({ rule: { agent: true, workflows: { review: false } } });
		expect(await runWorkflow(beside.engine, input(review))).toMatchObject({ waiting: null });
	});

	test("with setup off only the agent, and with no agent only setup", async () => {
		const agent = fake({ rule: { agent: true, workflows: {} } });
		expect(await runWorkflow(agent.engine, input(explore, false))).toMatchObject({ session: { id: "agent" }, waiting: null });
		expect(agent.asked).toEqual([{ workflowAgent: { workflow: "explore", agent: "Claude Code", shown: null } }]);
		const setup = fake();
		expect(await runWorkflow(setup.engine, input(triage))).toMatchObject({ session: { id: "setup" } });
		expect(setup.asked).toEqual([{ timberWorktreeSetup: { workflow: "triage" } }]);
		expect(await runWorkflow(fake().engine, input(triage, false))).toMatchObject({ outcome: "not-started" });
	});

	test("a primary checkout runs no setup, with the switch's value on", async () => {
		expect(workflowSheet(primary, review, claude, true)).toEqual(workflowSheet(primary, review, claude, false));
		const { engine, asked } = fake({ rule: { agent: true, workflows: {} } });
		expect(await runWorkflow(engine, { ...input(review), worktree: primary })).toMatchObject({ session: { id: "agent" }, waiting: null });
		expect(asked).toEqual([{ workflowAgent: { workflow: "review", shown: REVIEW_COMMAND } }]);
		expect(workflowSheet(primary, triage, claude, true)).toMatchObject({ steps: [], blocker: "Nothing to start: setup is off and no agent starts." });
		const none = fake();
		expect(await runWorkflow(none.engine, { ...input(triage), worktree: primary })).toMatchObject({ outcome: "not-started" });
		expect(none.asked).toEqual([]);
	});

	test("setup that does not start still starts the agent, with a note, also when it would wait (issue 1406)", async () => {
		const setup = fake({ refuse: "setup", rule: { agent: true, workflows: {} } });
		expect(await runWorkflow(setup.engine, input(review))).toMatchObject({ outcome: "started", session: { id: "agent" }, waiting: null, notes: [`Setup did not start in ${worktreeLabel(worktree)}: Timber said no.`] });
		expect(setup.asked).toHaveLength(2);
		expect(await runWorkflow(fake({ refuse: "setup" }).engine, input(triage))).toEqual({ outcome: "not-started", message: "Setup did not start: Timber said no.", setupStarted: false });
	});

	test("an agent that does not start says setup still runs, or that it did not start either", async () => {
		expect(await runWorkflow(fake({ refuse: "agent" }).engine, input(review))).toEqual({ outcome: "not-started", message: "The agent did not start: Timber said no. Setup is running in its own terminal.", setupStarted: true });
		const neither = fake({ refuse: "both" });
		expect(await runWorkflow(neither.engine, input(review))).toEqual({ outcome: "not-started", message: "Setup did not start: Timber said no.\nThe agent did not start: Timber said no.", setupStarted: false });
	});
});

describe("a new worktree with a workflow", () => {
	test("the commands name it, and the note names its agent", () => {
		expect(newWorktreeCommand("/r", "idea", "review")).toContain("--workflow review");
		expect(openBranchCommand("/r", "feat", "review")).toContain("--workflow review");
		expect(startNote(workflowStart(review, claude), true)).toContain("the review workflow's agent");
	});

	test("the run passes it to timber new, setup, and the agent", async () => {
		const { engine, asked } = fake();
		const made: unknown[] = [];
		const desktop = Object.assign(engine, { newWorktree: async (request: unknown) => (made.push(request), { outcome: "succeeded", worktree: { id: "w", path: "/r-idea", branch: "idea" }, created: true, setupSkipped: true }) }) as PhoneEngine;
		const run = await runNewWorktree(desktop, { repository: "/r", name: "idea", tag: "work", start: workflowStart(review, claude), setup: true, workflow: "review" });
		expect(run).toMatchObject({ problem: null, notes: [], waiting: null });
		expect(made).toEqual([{ repository: "/r", name: "idea", base: null, workflow: "review" }]);
		expect(asked).toEqual([{ timberWorktreeSetup: { workflow: "review" } }, { workflowAgent: { workflow: "review", shown: REVIEW_COMMAND } }]);
	});
});

describe("the Workflows view", () => {
	const rows = (listed: Parameters<typeof WorkflowRows>[0]["listed"]) => renderToStaticMarkup(<WorkflowRows listed={listed} onStart={ignore} onNewWorktree={ignore} onRetry={ignore} />);

	test("lists each workflow in Timber's order with its description and agent, never the agent's arguments", () => {
		const markup = rows({ list: { ok: true, workflows: sampleWorkflows }, fallback: claude });
		expect([...markup.matchAll(/data-workflow="([^"]+)"/g)].map(match => match[1])).toEqual(["review", "triage", "explore"]);
		for (const text of ["Check out a pull request to review", "Starts claude<", "No agent<", "Starts Claude Code, the default agent"]) expect(markup).toContain(text);
		expect(markup).not.toContain("--permission-mode");
		expect(markup.match(/data-action="start-here"/g)).toHaveLength(3);
		expect(markup.match(/data-action="new-worktree"/g)).toHaveLength(3);
	});

	test("says why there is none to show: Timber's reason with Retry, or the desktop's empty words", () => {
		const failed = rows({ list: { ok: false, message: "Invalid TOML" }, fallback: claude });
		expect(failed).toContain("Invalid TOML");
		expect(failed).toContain('data-action="retry"');
		expect(rows({ list: { ok: true, workflows: [] }, fallback: claude })).toContain(WORKFLOWS_EMPTY.replaceAll("'", "&#x27;"));
	});

	test("first draws as reading, and its sheet shows every command with setup on", () => {
		const engine = createMockEngine() as unknown as PhoneEngine;
		const workflows = { read: { result: null, problem: null, reading: true }, refresh: ignore, scrollTop: { current: 0 } };
		const panel = renderToStaticMarkup(<WorkflowsPanel engine={engine} repository={repository} worktree={worktree} workflows={workflows} onSession={ignore} onWorkflowStarted={ignore} onNewWorktree={ignore} />);
		expect(panel).toContain('data-panel="workflows"');
		const sheet = renderToStaticMarkup(<WorkflowSheet engine={engine} repository={repository} worktree={worktree} chosen={{ workflow: review, fallback: claude }} onSession={ignore} onWorkflowStarted={ignore} onCancel={ignore} onRunning={ignore} />);
		expect(sheet).toContain('data-sheet="workflow"');
		expect(sheet).toMatch(/data-switch="setup"><input type="checkbox" checked=""/);
		expect(sheet.match(/data-commands="sheet"/g)).toHaveLength(2);
	});

	test("on a primary checkout its sheet has setup off and disabled, says why, and shows the agent's command only", () => {
		const engine = createMockEngine() as unknown as PhoneEngine;
		const sheet = renderToStaticMarkup(<WorkflowSheet engine={engine} repository={repository} worktree={primary} chosen={{ workflow: review, fallback: claude }} onSession={ignore} onWorkflowStarted={ignore} onCancel={ignore} onRunning={ignore} />);
		expect(sheet).toMatch(/data-switch="setup"><input type="checkbox" disabled=""\/>/);
		expect(sheet).toContain(PRIMARY_NO_SETUP);
		expect(sheet.match(/data-commands="sheet"/g)).toHaveLength(1);
	});

	test("the default agent is the one the desktop names for a new agent, or its reason", async () => {
		const options = (newAgent: unknown) => ({ listWorkflows: async () => ({ ok: true, workflows: [] }), readChopOptions: async () => newAgent === null ? null : { newAgent } }) as unknown as PhoneEngine;
		expect((await readRepositoryWorkflows(options({ name: "Codex", reason: null }), "/r")).fallback).toEqual({ name: "Codex" });
		expect((await readRepositoryWorkflows(options({ name: null, reason: "None was found." }), "/r")).fallback).toEqual({ reason: "None was found." });
		expect((await readRepositoryWorkflows(options(null), "/r")).fallback).toHaveProperty("reason");
	});
});

describe("the demo", () => {
	test("lists the sample workflows and starts one on a worktree, as a session in the list", async () => {
		const engine = await createDemoEngine();
		const { list, fallback } = await readRepositoryWorkflows(engine, repository.path);
		expect(list.ok && list.workflows.map(each => each.name)).toEqual(["review", "triage", "explore"]);
		expect(fallback).toHaveProperty("name");
		const before = (await engine.listTerminals()).length;
		const run = await runWorkflow(engine, { repository: repository.path, worktree, workflow: review, fallback, setup: false });
		expect(run).toMatchObject({ outcome: "started" });
		expect(await engine.listTerminals()).toHaveLength(before + 1);
		// A workflow whose agent is another than the one shown starts nothing.
		const stale: Workflow = { ...review, agent: { kind: "command", command: "claude", args: [] } };
		expect(await runWorkflow(engine, { repository: repository.path, worktree, workflow: stale, fallback, setup: false })).toMatchObject({ outcome: "not-started", message: expect.stringContaining("changed after it was shown") });
		expect(await engine.listTerminals()).toHaveLength(before + 1);
	});
});

describe("the Workflow field of New worktree", () => {
	const listed = { list: { ok: true as const, workflows: sampleWorkflows }, fallback: claude };

	test("its list is undefined while read, the desktop's answer, or why there was none", () => {
		expect(workflowOptions({ result: null, problem: null })).toBeUndefined();
		expect(workflowOptions({ result: null, problem: "No answer." })).toEqual({ ok: false, message: "No answer." });
		expect(workflowOptions({ result: listed, problem: "No answer." })).toBe(listed.list);
	});

	test("a pick that is gone, or a list that could not be read, is said, never dropped in silence", () => {
		const failed = { ok: false as const, message: "Invalid TOML" };
		expect(pickProblem(undefined, "review")).toBeNull();
		expect(pickProblem(listed.list, "review")).toBeNull();
		expect(pickProblem(failed, null)).toBeNull();
		expect(pickProblem(listed.list, "gone")).toContain("gone is not in");
		const field = (options: Parameters<typeof pickProblem>[0], pick: string) => renderToStaticMarkup(<WorkflowPick workflows={{ options, workflow: pick, problem: pickProblem(options, pick), refresh: ignore, setPick: ignore }} disabled={false} />);
		expect(field(listed.list, "gone")).toContain("gone: no longer listed");
		expect(field(listed.list, "gone")).toContain('data-problem="workflow"');
		expect(field(failed, "review")).toContain("Invalid TOML");
		expect(field(failed, "review")).toContain('data-action="retry"');
		expect(field(listed.list, "review")).not.toContain("data-problem");
	});

	test("a pick is a workflow of the list, and any other is none", () => {
		expect(pickedWorkflow(listed, "review")).toEqual({ workflow: review, fallback: claude });
		expect(pickedWorkflow(listed, "gone")).toBeNull();
		expect(pickedWorkflow(listed, null)).toBeNull();
		expect(pickedWorkflow(null, "review")).toBeNull();
		expect(pickedWorkflow({ list: { ok: false, message: "x" }, fallback: claude }, "review")).toBeNull();
	});
});
