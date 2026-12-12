import type { AgentSetting } from "../shared/agent";
import { type AgentLocation, type RepositoryPick, defaultAgent, describeNoDefaultAgent, whyNoDefaultAgent } from "../shared/agent-lookup";
import type { TimberSettingsReadResult } from "../shared/timber-config";
import type { Workflow, WorkflowAgent, WorkflowList } from "../shared/workflows";
import type { AppState, DialogRequest } from "./store/state";

/**
 * Words and choices of the side panel's Workflows view (issue 831): the
 * named workflows of the selected worktree's repository, from
 * `.timber.toml` and the machine's defaults, in Timber's order. Pure, so
 * they are tested without a window.
 */

export const WORKFLOWS_CLOSE_LABEL = "Hide the workflows panel";
export const ADD_WORKFLOW_LABEL = "Add a workflow";
export const WORKFLOWS_NO_WORKTREE = "Pick a worktree in the sidebar to see its repository's workflows.";
export const WORKFLOWS_EMPTY = "None in this repository's .timber.toml or in the machine's defaults. A workflow names setup commands and an agent for new worktrees.";

/** The default agent a workflow that sets none starts: its name, why there is none, or null while the app has not looked for the agents yet. */
export type DefaultAgentWords = { name: string } | { reason: string } | null;

/** `DefaultAgentWords` of the repository's default agent (`defaultAgent`), with the reason in `describeNoDefaultAgent`'s words when there is none. */
export function defaultAgentWords(agents: readonly AgentSetting[], locations: readonly AgentLocation[] | null, pick: RepositoryPick): DefaultAgentWords {
	const found = defaultAgent(agents, locations, pick);
	if (found !== null) return { name: found.name };
	const why = whyNoDefaultAgent(agents, locations, pick);
	return why === "not-known" ? null : { reason: describeNoDefaultAgent(why) };
}

/**
 * The agent a workflow starts, in a few words. A command is named by its
 * program alone: its arguments can hold tokens, so they are never shown
 * here. A workflow that sets none starts the repository's default agent
 * (`fallback`), named when it is known, or says why none starts.
 */
export function describeWorkflowAgent(agent: WorkflowAgent, fallback: DefaultAgentWords): string {
	switch (agent.kind) {
		case "command": return `Starts ${agent.command.split(/[\\/]/).at(-1)}`;
		case "none": return "No agent";
		case "not-set":
			if (fallback === null) return "Starts the default agent";
			return "name" in fallback ? `Starts ${fallback.name}, the default agent` : `Starts no agent. ${fallback.reason}`;
	}
}

/** Whether a row's button may still open its dialog once a read it waited for answered: no dialog or quit question came up meanwhile. */
export function opensNow(state: Pick<AppState, "dialog" | "quitRequest">): boolean {
	return state.dialog === null && state.quitRequest === null;
}

/** What the view shows: grey rows while the list is read, Timber's reason when it could not be, none, or the workflows. */
export type WorkflowsPanelModel =
	| { kind: "reading" }
	| { kind: "failed"; message: string }
	| { kind: "empty"; message: string }
	| { kind: "listed"; workflows: readonly Workflow[] };

export function workflowsPanelModel(list: WorkflowList | undefined): WorkflowsPanelModel {
	if (list === undefined) return { kind: "reading" };
	if (!list.ok) return { kind: "failed", message: list.message };
	return list.workflows.length === 0 ? { kind: "empty", message: WORKFLOWS_EMPTY } : { kind: "listed", workflows: list.workflows };
}

/** New worktree from a row: the dialog, with the workflow picked, so the Timber command shows before it runs. */
export function newWorktreeWithWorkflow(repository: string, workflow: string): DialogRequest {
	return { kind: "new-worktree", repository, workflow };
}

/** Add a workflow: the repository's settings, at the form for a new workflow. */
export function addWorkflowRequest(repository: string): DialogRequest {
	return { kind: "settings", section: "repository", repository, group: "workflows", workflow: { kind: "new" } };
}

/** Where a workflow is set: in the repository's `.timber.toml`, or in the machine's defaults, which the repository takes. */
export type WorkflowScope = "repository" | "machine";

/** Edit from a row: the workflow's form, in the settings of the scope that sets it. */
export function editWorkflowRequest(repository: string, workflow: string, scope: WorkflowScope): DialogRequest {
	const target = { kind: "edit", name: workflow } as const;
	return scope === "repository"
		? { kind: "settings", section: "repository", repository, group: "workflows", workflow: target }
		: { kind: "settings", section: "machine", group: "workflows", workflow: target };
}

/**
 * The scope that sets a workflow, from a read of the repository's own
 * settings: the repository when its file names the workflow, else the
 * machine. When the read failed, the repository, whose section says why.
 */
export function workflowSettingsScope(read: { outcome: "read"; values: object } | { outcome: "failed" }, workflow: string): WorkflowScope {
	if (read.outcome === "failed") return "repository";
	const own: unknown = (read.values as { workflows?: unknown }).workflows;
	return typeof own === "object" && own !== null && Object.hasOwn(own, workflow) ? "repository" : "machine";
}

/** `workflowSettingsScope` of what `readTimberSettings` answered for the repository scope. */
export function workflowScopeOf(read: TimberSettingsReadResult, workflow: string): WorkflowScope {
	return workflowSettingsScope(read.outcome === "read" ? { outcome: "read", values: read.settings.values } : { outcome: "failed" }, workflow);
}
