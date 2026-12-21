import type { AgentSetting } from "../shared/agent";
import { type AgentLocation, type RepositoryPick, describeNoDefaultAgent, whyNoDefaultAgent } from "../shared/agent-lookup";
import {
	type DispatchFailure, type DispatchIssue, type DispatchState, type DispatchedWorker, type IssueRef,
	dispatchWorktreeRequest, sameIssue, worktreeOfIssue,
} from "../shared/dispatch";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTracker, Worktree } from "../shared/model";
import { type SetupWait, waitsForSetup } from "../shared/setup-wait";
import { newWorktreeCommand } from "./base-read-format";
import { type AgentPlan, plannedAgent, setupCommand, startingAgent } from "./components/worktree-modes/agent-choice";
import { type WorkflowOptions, chosenWorkflow } from "./components/worktree-modes/workflow-choice";
import { worktreeLabel } from "./format";
import { TRACKER_NAMES, issueKeyLabel } from "./issue-format";
import { agentAfterSetupNote, describeAgentHeldBack } from "./setup-format";
import { describeBlock, joinNames, otherAssignee, startWorkChoice } from "./start-work-format";

/**
 * Dispatch (issue 1091) in the window: the dialog's rows, what each would
 * start, the commands, and the board's words about how it went. Pure, so it
 * is tested without a window.
 */

export const DISPATCH_LABEL = "Dispatch\u2026";
export const dispatchTitle = (repository: string) => `Dispatch issues in ${repository}`;
export const DISPATCH_TEXT = "Each issue gets its own worktree and one agent, which runs the workflow you choose.";
export const STARTS_NOW = "Starts now";
export const LEFT_OUT = "Left out";
export const HAS_WORKTREE = "Has a worktree";
/** Where the command goes while no issue is ticked. */
export const NOTHING_TICKED = "Tick an issue to see the command it runs.";

/** The Dispatch button's words: how many issues it starts. */
export const dispatchSubmitLabel = (count: number) => count === 0 ? "Dispatch" : `Dispatch ${count}`;

/** What the person chose for one issue. `agent` is a saved agent's name, or undefined for the workflow's own or the default agent. */
export interface RowChoice {
	ticked: boolean;
	workflow: string | null;
	agent: string | undefined;
}

/** A row nobody touched: not ticked, and, as Start work begins, no workflow. */
export const UNTOUCHED: RowChoice = { ticked: false, workflow: null, agent: undefined };

/** The dialog's choices, by `rowKey`. */
export type RowChoices = Readonly<Record<string, RowChoice>>;

export const rowKey = (issue: IssueRef) => `${issue.tracker}:${issue.key}`;

/** What every row is read against. */
export interface DispatchSources {
	/** This repository's github.com "owner/name", or null. */
	githubRepository: string | null;
	worktrees: readonly Worktree[];
	/** The issues already in line. */
	starting: readonly IssueRef[];
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	repositoryAgent: RepositoryPick;
	workflows: WorkflowOptions;
}

export interface DispatchRow {
	key: string;
	issue: SuggestedIssue;
	/** The issue's key as the app writes it: "#41", "TIM-88". */
	label: string;
	/** Whether it can be ticked. When not, `note` says why. */
	open: boolean;
	ticked: boolean;
	note: string;
	workflow: string | null;
	plan: AgentPlan;
	/** Why a ticked row has no agent to start, or null when it has one. Dispatch is off meanwhile. */
	problem: string | null;
}

/** Why an issue cannot be ticked, or null when it can. */
export function whyNotTickable(issue: SuggestedIssue, sources: Pick<DispatchSources, "githubRepository" | "worktrees" | "starting">): string | null {
	const choice = startWorkChoice(issue, sources.githubRepository);
	if (choice === null || worktreeOfIssue(sources.worktrees, issue) !== undefined) return HAS_WORKTREE;
	if (sources.starting.some(other => sameIssue(other, issue))) return "Being dispatched";
	const other = otherAssignee(issue);
	if (other !== null) return `Assigned to ${other}`;
	const block = describeBlock(issue);
	if (block !== null) return block.mark;
	return choice.ok ? null : choice.reason;
}

/** Why a plan starts no agent, or null when it starts one: the workflow turns it off, or there is no default agent. */
function whyNoAgent(plan: AgentPlan, sources: Pick<DispatchSources, "agents" | "locations" | "repositoryAgent">): string | null {
	if (startingAgent(plan) !== null) return null;
	if (plan.source === "workflow") return `The ${plan.workflow} workflow turns the agent off. Pick an agent.`;
	const why = describeNoDefaultAgent(whyNoDefaultAgent(sources.agents, sources.locations, sources.repositoryAgent));
	return sources.agents.length === 0 ? why : `${why} Pick an agent.`;
}

const planOf = ({ workflow, agent }: Pick<RowChoice, "workflow" | "agent">, sources: DispatchSources) =>
	plannedAgent(sources.agents, sources.locations, agent, sources.workflows, workflow, sources.repositoryAgent, [], agent);

/** The dialog's rows, in the tracker's order. */
export function dispatchRows(issues: readonly SuggestedIssue[], choices: RowChoices, sources: DispatchSources): DispatchRow[] {
	return issues.map(issue => {
		const key = rowKey(issue);
		const choice = choices[key] ?? UNTOUCHED;
		const closed = whyNotTickable(issue, sources);
		const ticked = closed === null && choice.ticked;
		const workflow = chosenWorkflow(sources.workflows, choice.workflow);
		const plan = planOf({ workflow, agent: choice.agent }, sources);
		const problem = ticked ? whyNoAgent(plan, sources) : null;
		return { key, issue, label: issueKeyLabel(issue.tracker, issue.key), open: closed === null, ticked, note: closed ?? (ticked ? STARTS_NOW : LEFT_OUT), workflow, plan, problem };
	});
}

/** The choices with one row changed. */
export const withChoice = (choices: RowChoices, key: string, change: Partial<RowChoice>): RowChoices => ({ ...choices, [key]: { ...choices[key] ?? UNTOUCHED, ...change } });

/** What picking a workflow changes: a workflow that sets the agent starts its own, until another is picked in its place. */
export function workflowPicked(workflow: string | null, sources: DispatchSources): Partial<RowChoice> {
	return planOf({ workflow, agent: undefined }, sources).source === "workflow" ? { workflow, agent: undefined } : { workflow };
}

/** The ticked rows, as the request names them: only names, what the row shows. */
export function dispatchedIssues(rows: readonly DispatchRow[]): DispatchIssue[] {
	return rows.filter(row => row.ticked).map(({ issue: { tracker, key }, workflow, plan }) => ({ tracker, key, workflow, agent: plan.source === "workflow" ? null : plan.agent?.name ?? null }));
}

/** The commands Dispatch runs, one line per ticked issue in the order they run, from the same request and argument builder the runner uses. */
export function dispatchCommands(repository: string, issues: readonly DispatchIssue[]): string[] {
	return issues.flatMap(issue => {
		const request = dispatchWorktreeRequest(repository, issue);
		return request === null ? [] : [newWorktreeCommand(request, null)];
	});
}

/** What starts after the worktrees: each command once, with the issues it starts for. */
export function dispatchFollowUps(rows: readonly DispatchRow[], wait: SetupWait | undefined): { note: string; command: string }[] {
	const lines = new Map<string, { command: string; labels: string[]; note: (issues: string) => string }>();
	const add = (id: string, label: string, command: string, note: (issues: string) => string) => {
		const line = lines.get(id) ?? { command, labels: [], note };
		line.labels.push(label);
		lines.set(id, line);
	};
	const ticked = rows.filter(row => row.ticked);
	for (const { label, workflow } of ticked) {
		add(`setup ${workflow ?? ""}`, label, setupCommand(null, workflow), issues => `Then, if Timber left setup scripts to run, runs them in a terminal in the worktree of ${issues}:`);
	}
	for (const { label, workflow, plan } of ticked) {
		const agent = startingAgent(plan);
		if (agent === null) continue;
		const waits = wait === undefined ? null : waitsForSetup(wait, workflow);
		add(`agent ${agent.label} ${waits} ${agent.command}`, label, agent.command, issues => agentAfterSetupNote(agent.label, `in the worktree of ${issues}`, waits));
		if (agent.prompt !== undefined) add(`prompt ${workflow} ${agent.label}`, label, agent.prompt, issues => `Then sends the ${workflow} workflow's prompt to ${agent.label} for ${issues} once it is ready, with Enter:`);
	}
	return [...lines.values()].map(({ command, labels, note }) => ({ note: note(joinNames(labels)), command }));
}

/** The toast once Dispatch began. */
export const describeDispatching = (count: number) => `Dispatching ${count} ${count === 1 ? "issue" : "issues"}`;

/** The board's line while worktrees are made, or null when none is. */
export function describeStarting(state: Pick<DispatchState, "starting"> | undefined): string | null {
	const labels = (state?.starting ?? []).map(({ tracker, key }) => issueKeyLabel(tracker, key));
	if (labels.length === 0) return null;
	const [first, ...rest] = labels;
	return `Creating the worktree for ${first}.${rest.length === 0 ? "" : ` Next: ${rest.join(", ")}.`}`;
}

/** The failures that still say something: an issue that has a worktree by now, or whose worktree is gone, is past its failure. */
export function standingFailures(state: Pick<DispatchState, "failures"> | undefined, worktrees: readonly Worktree[]): DispatchFailure[] {
	return (state?.failures ?? []).filter(failure => failure.kind === "not-created" ? worktreeOfIssue(worktrees, failure) === undefined : worktrees.some(worktree => worktree.path === failure.worktree));
}

/** Whether two say the same of the same issue. */
export const sameFailure = (one: DispatchFailure, other: DispatchFailure) => one.kind === other.kind && one.message === other.message && sameIssue(one, other);

/** What went wrong for an issue, in a sentence or two, with Timber's reason as it gave it. */
export function describeDispatchFailure(failure: DispatchFailure, worktrees: readonly Worktree[]): string {
	const label = issueKeyLabel(failure.tracker, failure.key);
	if (failure.kind === "not-created") {
		// Timber's own words offer --reassign, which Dispatch never passes: Start work asks for that.
		if (failure.assignees !== undefined) return `${label} was not dispatched: it is assigned to ${joinNames(failure.assignees)} in ${TRACKER_NAMES[failure.tracker]}. Nothing was created or assigned.`;
		return `${label} was not dispatched: ${failure.message}`;
	}
	const worktree = worktrees.find(candidate => candidate.path === failure.worktree);
	const name = worktree === undefined ? failure.worktree : worktreeLabel(worktree);
	switch (failure.kind) {
		case "stopped": return `${label}: Timber created ${name} but stopped before setup, so no agent started: ${failure.message} Choose Run setup in the worktree's menu, then start the agent from the + menu.`;
		case "setup": return `${label}: setup did not start in ${name}: ${failure.message}`;
		case "agent": return `${label}: the agent did not start in ${name}: ${failure.message}`;
		case "held-back": return `${label}: ${describeAgentHeldBack("the agent", name, failure.message)}`;
		case "not-saved": return `${label}: the app could not save the workflow and agent it was dispatched with, so its tile may not name them: ${failure.message}`;
		case "not-assigned": return `${label} was not assigned to you, but its agent starts in ${name}: ${failure.message}`;
	}
}

/** The worker Dispatch made in a worktree, while it still links the issue it was made for. */
export function dispatchedWorkerOf(state: Pick<DispatchState, "workers"> | undefined, worktree: Worktree): DispatchedWorker | null {
	const { issue } = worktree;
	if (issue?.kind !== "linked") return null;
	return state?.workers.find(worker => worker.worktree === worktree.path && sameIssue(worker, issue)) ?? null;
}

/** The dialog's heading over the list. */
export const openIssuesHeading = (count: number) => `Open issues, ${count}`;

/** A field's name for a screen reader, with its issue. */
export const fieldOf = (field: "Workflow" | "Agent", tracker: IssueTracker, key: string) => `${field} for ${issueKeyLabel(tracker, key)}`;
