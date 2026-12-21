import { type AgentSetting, findAgent } from "./agent";
import { ISSUE_TRACKERS, issueLinkSelector } from "./issue-trackers";
import type { IssueTracker, NewWorktreeRequest, Worktree } from "./model";
import type { OpenTerminalRequest } from "./terminal";
import { type Workflow, type WorkflowList, isWorkflowName, workflowPromptOf } from "./workflows";
import { isTaggablePath } from "./worktree-tags";

/**
 * Dispatch (issue 1091): one press makes a worktree for each of several
 * issues, one after another, and starts one agent in each. Pure: what a
 * request may say, the `timber new` request and the agent each issue comes
 * to, and the dispatched workers as the settings file keeps them. The work
 * itself is ./dispatch-runner.ts.
 */

/** An issue, by its tracker and its key as the tracker lists it. */
export interface IssueRef {
	tracker: IssueTracker;
	key: string;
}

/**
 * One issue to dispatch, with what the person chose for it. Only names: the
 * main process makes the commands. `workflow` is null for none. `agent` is
 * the name of a saved agent, or null for the workflow's own.
 */
export interface DispatchIssue extends IssueRef {
	workflow: string | null;
	agent: string | null;
}

export interface DispatchRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	issues: DispatchIssue[];
}

/** Whether the work began. It goes on after this answer, and `dispatchesChanged` tells how. Refused, nothing was started. */
export type DispatchAnswer =
	| { outcome: "started" }
	| { outcome: "refused"; message: string };

/** A worker Dispatch made: its worktree's registered path, its issue, and what was chosen for it. Timber does not keep a worktree's workflow, so the app does. */
export interface DispatchedWorker extends DispatchIssue {
	worktree: string;
}

/**
 * What went wrong for one issue. `message` is Timber's or the app's own
 * reason, as it was given.
 *
 * - `not-created`: `timber new` made no worktree, so the issue can be
 *   dispatched again. `assignees` names whoever else has the issue, when
 *   that is why Timber refused.
 * - The others name the worktree that is there: Timber stopped before setup
 *   (`stopped`), setup did not start (`setup`), the agent did not (`agent`),
 *   the agent waits for a setup that did not succeed (`held-back`), or the
 *   issue was not assigned (`not-assigned`) or the worker could not be saved
 *   (`not-saved`), and then the agent started.
 */
export type DispatchFailure = IssueRef & (
	| { kind: "not-created"; message: string; assignees?: string[] }
	| { kind: "stopped" | "setup" | "agent" | "held-back" | "not-assigned" | "not-saved"; message: string; worktree: string }
);

/** Where Dispatch stands in a repository. */
export interface DispatchState {
	repository: string;
	/** The issues whose worktree is not made yet, in turn; the first one is being made. */
	starting: IssueRef[];
	/** What went wrong since the app started. Kept until the issue is dispatched again, or what did not start runs after all. */
	failures: DispatchFailure[];
	/** The dispatched workers whose worktree was there when last listed. Kept over a restart. */
	workers: DispatchedWorker[];
}

/** Whether two name the same issue. A Jira or Linear key is the same in any case, as Timber reads it. */
export const sameIssue = (one: IssueRef, other: IssueRef) => one.tracker === other.tracker && one.key.toUpperCase() === other.key.toUpperCase();

/** The worktree linked to an issue, or undefined. */
export function worktreeOfIssue(worktrees: readonly Worktree[], issue: IssueRef): Worktree | undefined {
	return worktrees.find(worktree => worktree.issue?.kind === "linked" && sameIssue(worktree.issue, issue));
}

/**
 * The `timber new` request for a dispatched issue, or null for a key Timber
 * cannot be given exactly. The dialog shows its command and the runner runs
 * it, both from here: the whole selector, Timber's own base and branch name,
 * and `--assign`, as Start work asks for an open issue nobody else has.
 */
export function dispatchWorktreeRequest(repository: string, issue: IssueRef & { workflow: string | null }): NewWorktreeRequest | null {
	const selector = issueLinkSelector(issue.tracker, issue.key);
	if (selector === null) return null;
	return { repository, name: selector, base: null, ...(issue.workflow === null ? {} : { workflow: issue.workflow }), assign: "assign" };
}

/** The workflow's prompt an agent picked in place of its own is sent, or "" for none. */
export function dispatchPrompt(workflow: Workflow | null): string {
	return workflow?.agent.kind === "command" ? workflowPromptOf(workflow.agent.args) : "";
}

/**
 * The part of a session request that names the issue's agent, as Start work
 * names it: a saved agent, the workflow's own, or a saved one in place of
 * what the workflow sets, which then gets the workflow's prompt.
 */
export function dispatchAgentRequest(issue: Pick<DispatchIssue, "workflow" | "agent">, workflow: Workflow | null): Pick<OpenTerminalRequest, "agent" | "workflowAgent"> {
	if (issue.workflow === null) return issue.agent === null ? {} : { agent: issue.agent };
	if (issue.agent === null) return { workflowAgent: { workflow: issue.workflow } };
	const named = { workflow: issue.workflow, agent: issue.agent };
	if (workflow === null || workflow.agent.kind === "not-set") return { workflowAgent: named };
	const prompt = dispatchPrompt(workflow);
	return { workflowAgent: { ...named, override: true, ...(prompt.trim() === "" ? {} : { prompt }) } };
}

const isName = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

function readIssue(value: unknown): DispatchIssue | null {
	if (typeof value !== "object" || value === null) return null;
	const { tracker, key, workflow, agent } = value as Record<string, unknown>;
	if (typeof key !== "string" || !(ISSUE_TRACKERS as readonly unknown[]).includes(tracker) || issueLinkSelector(tracker as IssueTracker, key) === null) return null;
	if ((workflow !== null && !isWorkflowName(workflow)) || (agent !== null && !isName(agent))) return null;
	return { tracker: tracker as IssueTracker, key, workflow, agent };
}

/** The request as it crossed the bridge, checked: its shape is never assumed. Null when it is not whole, or names no issue, or one twice. */
export function readDispatchRequest(value: unknown): DispatchRequest | null {
	if (typeof value !== "object" || value === null) return null;
	const { repository, issues } = value as Record<string, unknown>;
	if (typeof repository !== "string" || !Array.isArray(issues) || issues.length === 0) return null;
	const read = issues.map(readIssue);
	if (!read.every(issue => issue !== null)) return null;
	const twice = read.some((issue, index) => read.findIndex(other => sameIssue(issue, other)) !== index);
	return twice ? null : { repository, issues: read };
}

/** Why an issue's workflow and agent cannot start as chosen, from the saved agents and the workflows as read now, or null when they can. */
export function whyNotDispatched(issue: DispatchIssue, agents: readonly AgentSetting[], workflows: WorkflowList | null): string | null {
	if (issue.agent !== null && findAgent(agents, issue.agent) === null) return `There is no agent named ${issue.agent} in Settings, Agents.`;
	if (issue.workflow === null) return issue.agent === null ? `No agent was picked for ${issue.key}.` : null;
	if (workflows?.ok !== true) return workflows?.message ?? "The workflows were not read.";
	const workflow = workflows.workflows.find(candidate => candidate.name === issue.workflow);
	if (workflow === undefined) return `This repository has no workflow named ${issue.workflow}.`;
	if (issue.agent === null && workflow.agent.kind !== "command") return `The ${issue.workflow} workflow sets no agent, and none was picked for ${issue.key}.`;
	return null;
}

/** The most dispatched workers kept for one repository. The oldest go first. */
const WORKER_LIMIT = 200;

/** The workers with one more, in place of an earlier one of the same worktree. */
export function withDispatchedWorker(workers: readonly DispatchedWorker[], { worktree, tracker, key, workflow, agent }: DispatchedWorker): DispatchedWorker[] {
	return [...workers.filter(worker => worker.worktree !== worktree), { worktree, tracker, key, workflow, agent }].slice(-WORKER_LIMIT);
}

/** A repository's dispatched workers from the settings file. One that cannot be read is dropped on its own. */
export function readDispatchedWorkers(value: unknown): DispatchedWorker[] {
	if (!Array.isArray(value)) return [];
	return value.reduce<DispatchedWorker[]>((workers, entry) => {
		const issue = readIssue(entry);
		const worktree: unknown = issue === null ? null : (entry as { worktree?: unknown }).worktree;
		return issue !== null && isTaggablePath(worktree) ? withDispatchedWorker(workers, { ...issue, worktree }) : workers;
	}, []);
}
