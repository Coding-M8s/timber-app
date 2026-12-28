import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { PRIMARY_NO_SETUP } from "../src/mainview/setup-format";
import { StartWorkflowDialogView, type StartWorkflowDialogViewProps, chosenOf, startWorkflowPlan, workflowSessionAgent } from "../src/mainview/components/StartWorkflowDialog";
import { AGENTS_NOT_KNOWN, WORKFLOW_SETUP_NOTE } from "../src/mainview/workflow-start-format";
import { WORKFLOWS_EMPTY } from "../src/mainview/workflows-panel-format";
import type { Worktree } from "../src/shared/model";
import type { Workflow, WorkflowList } from "../src/shared/workflows";

const PATH = "/work/timber-worktrees/feat-x";
const worktree: Worktree = {
	id: "id:feat", path: PATH, canonicalPath: PATH, branch: "feat/x", head: null, primary: false, detached: false, locked: false, prunable: false, pathExists: true,
	changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
};
const review: Workflow = { name: "review", description: "Review a pull request", agent: { kind: "command", command: "claude", args: ["--permission-mode", "plan"] } };
const triage: Workflow = { name: "triage", description: null, agent: { kind: "none" } };
const explore: Workflow = { name: "explore", description: null, agent: { kind: "not-set" } };
const list: WorkflowList = { ok: true, workflows: [review, triage, explore] };
const claude = { name: "Claude Code", command: "claude" };
const facts = { setup: true, fallback: { name: "Claude Code" }, agents: [claude], wait: undefined } satisfies StartWorkflowDialogViewProps["facts"];
const SETUP = `timber open --setup --workflow review --no-editor --no-agent -- ${PATH}`;

function render(change: Partial<StartWorkflowDialogViewProps> = {}) {
	return renderToStaticMarkup(
		<StartWorkflowDialogView
			worktree={worktree}
			path={PATH}
			list={list}
			pick={null}
			onPick={() => {}}
			onRetry={() => {}}
			facts={facts}
			onSetup={() => {}}
			agentLook="looking"
			onLookAgain={() => {}}
			submission={{ running: false, failure: null }}
			onSubmit={() => {}}
			onClose={() => {}}
			{...change}
		/>,
	);
}
const startOff = (markup: string) => /<button type="submit"[^>]*disabled/.test(markup);

describe("Start workflow's plan (issue 1415)", () => {
	test("shows the setup command, then the workflow's own agent", () => {
		expect(startWorkflowPlan(worktree, review, facts).steps.map(step => step.command)).toEqual([SETUP, "claude --permission-mode plan"]);
		expect(startWorkflowPlan(worktree, review, { ...facts, setup: false }).steps).toEqual([{ note: "Starts the review workflow's agent in the worktree:", command: "claude --permission-mode plan" }]);
	});

	test("shows the default agent's command for a workflow that sets none, and says what Timber's wait rule is", () => {
		const note = (wait: StartWorkflowDialogViewProps["facts"]["wait"]) => startWorkflowPlan(worktree, explore, { ...facts, wait }).steps[1]!;
		expect(note(undefined).command).toBe("claude");
		expect(note(undefined).note).toContain("or once setup succeeds if");
		expect(note({ agent: true, workflows: {} }).note).toContain("once setup succeeds, as wait_for_setup asks");
		expect(note({ agent: true, workflows: { explore: false } }).note).toContain("without waiting for setup");
	});

	test("a primary checkout runs no setup", () => {
		const primary = { ...worktree, primary: true };
		expect(startWorkflowPlan(primary, review, facts).steps.map(step => step.command)).toEqual(["claude --permission-mode plan"]);
		expect(startWorkflowPlan(primary, triage, facts).blocker).not.toBeNull();
	});

	test("with no default agent, setup still runs and says why no agent starts; without setup it cannot start", () => {
		const none = { ...facts, fallback: { reason: "None of the agents in Settings, Agents was found." } };
		const withSetup = startWorkflowPlan(worktree, explore, none);
		expect(withSetup.blocker).toBeNull();
		expect(withSetup.notes).toContain("Starts no agent. None of the agents in Settings, Agents was found.");
		expect(startWorkflowPlan(worktree, explore, { ...none, setup: false }).blocker).toBe("Nothing to start: setup is off and no agent starts.");
	});

	test("waits to know the agents only for a workflow that sets none", () => {
		const unknown = { ...facts, fallback: null };
		expect(startWorkflowPlan(worktree, explore, unknown).blocker).toBe(AGENTS_NOT_KNOWN);
		expect(startWorkflowPlan(worktree, review, unknown).blocker).toBeNull();
		expect(startWorkflowPlan(worktree, triage, unknown).blocker).toBeNull();
	});

	test("asks for the agent as it was shown", () => {
		expect(workflowSessionAgent(review, facts.fallback)).toEqual({ kind: "workflow", workflow: "review", shown: "claude --permission-mode plan" });
		expect(workflowSessionAgent(explore, facts.fallback)).toEqual({ kind: "workflow", workflow: "explore", agent: "Claude Code", shown: null });
		expect(workflowSessionAgent(triage, facts.fallback)).toBeNull();
	});

	test("picks the first workflow until another is picked", () => {
		expect(chosenOf(list, null)).toBe(review);
		expect(chosenOf(list, "explore")).toBe(explore);
		expect(chosenOf(list, "gone")).toBe(review);
		expect(chosenOf({ ok: true, workflows: [] }, null)).toBeNull();
		expect(chosenOf(undefined, null)).toBeNull();
	});
});

describe("Start workflow's dialog", () => {
	test("offers every workflow, and shows each command before it runs", () => {
		const markup = render();
		expect(markup).toContain("Start review in feat/x");
		for (const name of ["review", "triage", "explore"]) expect(markup).toContain(`<option value="${name}"`);
		expect(markup).toContain(`aria-label="Command that will run">${SETUP}</pre>`);
		expect(markup).toContain('aria-label="Command that will start next">claude --permission-mode plan</pre>');
		expect(markup).toContain(WORKFLOW_SETUP_NOTE);
		expect(startOff(markup)).toBe(false);
	});

	test("while the list is read, or when it cannot be or is empty, there is no command and nothing to start", () => {
		for (const [read, words] of [[undefined, "Reading the workflows"], [{ ok: false, message: "Timber was not found on PATH." }, "Timber was not found on PATH."], [{ ok: true, workflows: [] }, WORKFLOWS_EMPTY.replaceAll("'", "&#x27;")]] as const) {
			const markup = render({ list: read as WorkflowList | undefined });
			expect(markup).toContain(words);
			expect(markup).toContain("Start a workflow in feat/x");
			expect(markup).not.toContain("Command that will run");
			expect(startOff(markup)).toBe(true);
		}
		expect(render({ list: { ok: false, message: "No." } })).toContain(">Retry</button>");
	});

	test("says why it cannot start", () => {
		const missing = render({ worktree: { ...worktree, pathExists: false } });
		expect(missing).toContain("The worktree&#x27;s folder is missing.");
		expect(startOff(missing)).toBe(true);
		const removing = render({ removing: true });
		expect(removing).toContain("Timber is removing this worktree.");
		expect(startOff(removing)).toBe(true);
		const gone = render({ worktree: null });
		expect(gone).toContain(`${PATH} is no longer in the list`);
		expect(startOff(gone)).toBe(true);
		const primary = render({ worktree: { ...worktree, primary: true } });
		expect(primary).toContain(PRIMARY_NO_SETUP);
		expect(primary).toContain('<input type="checkbox" disabled="" name="setup"/>');
		expect(startWorkflowPlan({ ...worktree, primary: true }, review, facts).steps.map(step => step.command)).not.toContainEqual(expect.stringContaining("--setup"));
	});

	test("offers another look for the agents once one failed", () => {
		const unknown = { pick: "explore", facts: { ...facts, fallback: null } };
		expect(render(unknown)).toContain(AGENTS_NOT_KNOWN.replaceAll("'", "&#x27;"));
		expect(render(unknown)).not.toContain("Look again");
		expect(render({ ...unknown, agentLook: "failed" })).toContain("Look again");
		expect(render({ agentLook: "failed" })).not.toContain("Look again");
		// Another reason to be off is not one another look can change.
		expect(render({ agentLook: "failed", pick: "triage", facts: { ...facts, setup: false } })).not.toContain("Look again");
	});
});
