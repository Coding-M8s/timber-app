import { type AgentSetting, findAgent } from "../shared/agent";
import { type ModelChoice, choiceOf } from "../shared/agent-model";
import { type AgentLocation, type RepositoryPick, describeNoDefaultAgent, whyNoDefaultAgent } from "../shared/agent-lookup";
import {
	type DispatchFailure, type DispatchIssue, type DispatchState, type DispatchedWorker, type Implementer, type IssueRef,
	dispatchWorktreeRequest, sameIssue, worktreeOfIssue,
} from "../shared/dispatch";
import { type NotOffered, programByName, whyCommandNotOffered } from "../shared/dispatch-offer";
import { describeNotDispatched } from "../shared/agent-rules";
import { issueWait, saysBlocked } from "../shared/dispatch-queue";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTracker, Worktree } from "../shared/model";
import { type SetupWait, waitsForSetup } from "../shared/setup-wait";
import type { ArenaModelSuggestions } from "./arena-models-format";
import { newWorktreeCommand } from "./base-read-format";
import { type AgentPlan, plannedAgent, setupCommand, startingAgent } from "./components/worktree-modes/agent-choice";
import { type WorkflowOptions, chosenWorkflow } from "./components/worktree-modes/workflow-choice";
import { deletedRole, whyRoleAgentMissing } from "./crew-role-format";
import { type ModelFields, type ModelPick, modelAsked, whyChoiceDropped } from "./dispatch-models";
import { PLAN_UNKNOWN, STARTS_WITH_PLACE, describeWait } from "./dispatch-queue-format";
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
export const PICK_ANOTHER_AGENT = "Pick another agent.";
export const PICK_ANOTHER_WORKFLOW = "Pick another workflow.";
export const DISPATCH_TEXT = "Each issue gets its own worktree and one agent, which runs the workflow you choose.";
export const STARTS_NOW = "Starts now";
export const LEFT_OUT = "Left out";
export const HAS_WORKTREE = "Has a worktree";
/** Where the command goes while no issue is ticked. */
export const NOTHING_TICKED = "Tick an issue to see the command it runs.";

/** The Dispatch button's words: how many issues it starts. */
export const dispatchSubmitLabel = (count: number) => count === 0 ? "Dispatch" : `Dispatch ${count}`;

/**
 * What the person chose for one issue. `agent` is a saved agent's name, null
 * for the workflow's own, or undefined while untouched: the crew's
 * implementer (issue 1231), else the workflow's own or the default agent.
 */
export interface RowChoice {
	ticked: boolean;
	/** Which tick it was, counted up: the issues start in this order. */
	turn?: number;
	workflow: string | null;
	agent: string | null | undefined;
	/** The Model and Effort fields, once one was touched. */
	fields?: ModelFields;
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
	/** The issues whose worktree is being made or comes next. */
	starting: readonly IssueRef[];
	/** The issues already in the queue, those in `starting` too. */
	queue: readonly IssueRef[];
	/** How many more issues can start at once, with the limit in the dialog. */
	free: number;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	repositoryAgent: RepositoryPick;
	workflows: WorkflowOptions;
	/** The saved agents Dispatch does not offer (issue 1232), as the desktop judged them. */
	notOffered: readonly NotOffered[];
	/** The implementer of the repository's crew (issue 1231), as the desktop judged it. */
	implementer?: Implementer | undefined;
	/** Each arena tool's models as read so far, by `--tool` value. A phone reads none. */
	models?: Readonly<Record<string, ArenaModelSuggestions>>;
}

export interface DispatchRow {
	key: string;
	issue: SuggestedIssue;
	/** The issue's key as the app writes it: "#41", "TIM-88". */
	label: string;
	/** Whether it can be ticked. When not, `note` says why. */
	open: boolean;
	ticked: boolean;
	/** Which tick it was, for the order they start in. */
	turn: number;
	note: string;
	workflow: string | null;
	plan: AgentPlan;
	/** The Model and Effort fields of a ticked row whose agent takes a model, or null (issue 1226). */
	model: ModelPick | null;
	/** What those come to: nothing for the agent's own. */
	choice: ModelChoice;
	/** The agent's command with the choice, or null without one. */
	command: string | null;
	/** Why Dispatch does not start the agent a ticked row would start, or null (issue 1232). */
	barred: string | null;
	/** What a ticked row says of the crew's implementer when it is not used as the crew has it, or null. */
	crewNote: string | null;
	/** Why a ticked row has no agent to start as chosen, or null when it has one. Dispatch is off meanwhile. */
	problem: string | null;
}

/** Why an issue cannot be ticked, or null when it can. */
export function whyNotTickable(issue: SuggestedIssue, sources: Pick<DispatchSources, "githubRepository" | "worktrees" | "starting" | "queue">): string | null {
	// A blocked issue can be ticked: it waits in the queue.
	const choice = startWorkChoice({ ...issue, blocked: false }, sources.githubRepository);
	if (choice === null || worktreeOfIssue(sources.worktrees, issue) !== undefined) return HAS_WORKTREE;
	if (sources.starting.some(other => sameIssue(other, issue))) return "Being dispatched";
	if (sources.queue.some(other => sameIssue(other, issue))) return "Queued";
	const other = otherAssignee(issue);
	if (other !== null) return `Assigned to ${other}`;
	return choice.ok ? null : choice.reason;
}

/** Why a plan starts no agent, or null when it starts one: the workflow turns it off, or there is no default agent. */
function whyNoAgent(plan: AgentPlan, sources: Pick<DispatchSources, "agents" | "locations" | "repositoryAgent">): string | null {
	if (startingAgent(plan) !== null) return null;
	if (plan.source === "workflow") return `The ${plan.workflow} workflow turns the agent off. Pick an agent.`;
	const why = describeNoDefaultAgent(whyNoDefaultAgent(sources.agents, sources.locations, sources.repositoryAgent));
	return sources.agents.length === 0 ? why : `${why} Pick an agent.`;
}

const planOf = ({ workflow, agent }: { workflow: string | null; agent: string | undefined }, sources: DispatchSources) =>
	plannedAgent(sources.agents, sources.locations, agent, sources.workflows, workflow, sources.repositoryAgent, [], agent);

/**
 * What a row starts. A pick wins, then the workflow's own agent when it was
 * asked for. `crew` is the implementer when the agent comes from it
 * untouched, and `filled` whenever the row starts that agent, picked by name
 * too, at the role's model and effort. A deleted implementer counts as none.
 */
function rowPlan({ agent }: RowChoice, workflow: string | null, sources: DispatchSources): { plan: AgentPlan; crew: Implementer | null; filled: Implementer | null } {
	const own = planOf({ workflow, agent: undefined }, sources);
	if (agent === null && own.source === "workflow") return { plan: own, crew: null, filled: null };
	const implementer = sources.implementer === undefined || sources.implementer.deleted ? null : sources.implementer;
	const picked = agent ?? undefined;
	const crew = picked === undefined ? implementer : null;
	const name = picked ?? implementer?.agent;
	return { plan: name === undefined ? own : planOf({ workflow, agent: name }, sources), crew, filled: name === implementer?.agent ? implementer : null };
}

/** Why the crew's implementer cannot start as it is, as a sentence, or null. Another agent never takes its place by itself. */
function whyNotImplementer({ agent, why }: Implementer, { agents, locations }: DispatchSources): string | null {
	if (why !== undefined) return `${why} ${PICK_ANOTHER_AGENT}`;
	const saved = findAgent(agents, agent);
	if (saved === null) return `${agent}, the crew's implementer, is not an agent the desktop can start. ${PICK_ANOTHER_AGENT}`;
	const missing = whyRoleAgentMissing("implementer", saved, locations);
	return missing === null ? null : `${missing} ${PICK_ANOTHER_AGENT}`;
}

/** That the crew's implementer is deleted, or that its model or effort is left out, for a ticked row. */
function crewNote(choice: RowChoice, plan: AgentPlan, filled: Implementer | null, sent: ModelChoice, { implementer }: DispatchSources): string | null {
	if (implementer?.deleted && choice.agent === undefined) {
		return `${deletedRole("implementer", implementer.agent)}, so ${plan.source === "workflow" ? "the workflow's choice stands" : "the default agent is used"}.`;
	}
	if (filled === null || choice.fields !== undefined) return null;
	const dropped = whyChoiceDropped(plan, choiceOf(filled), sent);
	return dropped === null ? null : `The crew's model or effort is left out for ${filled.agent}: ${dropped}.`;
}

/** Why Dispatch does not start a plan's agent, or null: the saved agent picked, or the workflow's own command, judged here by its name. */
function whyBarred(plan: AgentPlan, notOffered: readonly NotOffered[]): string | null {
	if (plan.source !== "workflow") {
		const found = notOffered.find(({ name }) => name === plan.agent?.name);
		return found === undefined ? null : describeNotDispatched(found.name, found.why);
	}
	if (plan.kind !== "command") return null;
	const why = whyCommandNotOffered({ executable: plan.executable, arguments: plan.args, chosen: undefined }, programByName, {});
	return why === null ? null : describeNotDispatched(`the ${plan.workflow} workflow's agent`, why);
}

/** One line for each reason, naming the saved agents it keeps out of the list. */
export function describeNotOffered(notOffered: readonly NotOffered[]): string[] {
	return [...new Set(notOffered.map(({ why }) => why))].map(why => describeNotDispatched(joinNames(notOffered.filter(agent => agent.why === why).map(agent => agent.name)), why));
}

type AskedOfRow = Pick<DispatchRow, "model" | "choice" | "command" | "barred" | "crewNote" | "problem">;

/** A row that is not ticked asks for nothing. */
const NOT_ASKED: AskedOfRow = { model: null, choice: {}, command: null, barred: null, crewNote: null, problem: null };

/** What a ticked row asks of its agent, and what stands in its way. */
function askedOfRow(choice: RowChoice, { plan, crew, filled }: ReturnType<typeof rowPlan>, sources: DispatchSources): AskedOfRow {
	const asked = modelAsked(plan, choice.fields, sources.models ?? {}, filled === null ? {} : choiceOf(filled));
	const barred = whyBarred(plan, sources.notOffered);
	const problem = barred !== null
		? `${barred} ${PICK_ANOTHER_AGENT}`
		: (crew === null ? null : whyNotImplementer(crew, sources)) ?? whyNoAgent(plan, sources) ?? asked.problem;
	return { model: asked.pick, choice: asked.choice, command: asked.command, barred, crewNote: crewNote(choice, plan, filled, asked.choice, sources), problem };
}

/** The dialog's rows, in the tracker's order. */
export function dispatchRows(issues: readonly SuggestedIssue[], choices: RowChoices, sources: DispatchSources): DispatchRow[] {
	const listSays = saysBlocked(issues);
	const waitOf = (issue: SuggestedIssue) => describeWait({ ...issue, ...issueWait(issue, listSays) });
	const rows = issues.map((issue): DispatchRow => {
		const key = rowKey(issue);
		const choice = choices[key] ?? UNTOUCHED;
		const closed = whyNotTickable(issue, sources);
		const ticked = closed === null && choice.ticked;
		const workflow = chosenWorkflow(sources.workflows, choice.workflow);
		const planned = rowPlan(choice, workflow, sources);
		const { plan } = planned;
		const asked = ticked ? askedOfRow(choice, planned, sources) : NOT_ASKED;
		return { key, issue, label: issueKeyLabel(issue.tracker, issue.key), open: closed === null, ticked, turn: choice.turn ?? 0, note: closed ?? describeBlock(issue)?.mark ?? LEFT_OUT, workflow, plan, ...asked };
	});
	// Only the ticked ones that wait for nothing take the free places, in the order they were ticked.
	const ready = tickedRows(rows).filter(row => waitOf(row.issue) === null);
	return rows.map(row => row.ticked ? { ...row, note: waitOf(row.issue) ?? (ready.indexOf(row) < sources.free ? STARTS_NOW : STARTS_WITH_PLACE) } : row);
}

/** The ticked rows, in the order they were ticked. */
export const tickedRows = (rows: readonly DispatchRow[]) => rows.filter(row => row.ticked).sort((one, other) => one.turn - other.turn);

/** The choices with one row changed. A new tick comes after those before it. */
export function withChoice(choices: RowChoices, key: string, change: Partial<RowChoice>): RowChoices {
	const turn = change.ticked === true ? { turn: 1 + Math.max(0, ...Object.values(choices).map(choice => choice.turn ?? 0)) } : {};
	return { ...choices, [key]: { ...choices[key] ?? UNTOUCHED, ...change, ...turn } };
}

/** What picking a workflow changes: a workflow that sets the agent starts its own, until another is picked in its place. */
export function workflowPicked(workflow: string | null, sources: DispatchSources): Partial<RowChoice> {
	return planOf({ workflow, agent: undefined }, sources).source === "workflow" ? { workflow, agent: undefined } : { workflow };
}

/** The ticked rows, as the request names them: only names, and the model and effort chosen, what the row shows. */
export function dispatchedIssues(rows: readonly DispatchRow[]): DispatchIssue[] {
	return tickedRows(rows).map(({ issue: { tracker, key }, workflow, plan, choice }) => ({ tracker, key, workflow, agent: plan.source === "workflow" ? null : plan.agent?.name ?? null, ...choice }));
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
	const ticked = tickedRows(rows);
	for (const { label, workflow } of ticked) {
		add(`setup ${workflow ?? ""}`, label, setupCommand(null, workflow), issues => `Then, if Timber left setup scripts to run, runs them in a terminal in the worktree of ${issues}:`);
	}
	for (const { label, workflow, plan, command: chosen, barred } of ticked) {
		const agent = barred === null ? startingAgent(plan) : null;
		if (agent === null) continue;
		const waits = wait === undefined ? null : waitsForSetup(wait, workflow);
		const command = chosen ?? agent.command;
		add(`agent ${agent.label} ${waits} ${command}`, label, command, issues => agentAfterSetupNote(agent.label, `in the worktree of ${issues}`, waits));
		if (agent.prompt !== undefined) add(`prompt ${workflow} ${agent.label}`, label, agent.prompt, issues => `Then sends the ${workflow} workflow's prompt to ${agent.label} for ${issues} once it is ready, with Enter:`);
	}
	return [...lines.values()].map(({ command, labels, note }) => ({ note: note(joinNames(labels)), command }));
}

/** The toast once Dispatch began. */
export const describeDispatching = (count: number) => `Dispatching ${count} ${count === 1 ? "issue" : "issues"}`;

/** The board's line while worktrees are made, or null when none is. */
export function describeStarting(state: Pick<DispatchState, "starting" | "queue"> | undefined): string | null {
	// One Start now was pressed on says so in its own line of the queue.
	const pressed = (issue: IssueRef) => state?.queue.some(line => line.now && sameIssue(line, issue)) === true;
	const shown = (state?.starting ?? []).filter(issue => !pressed(issue));
	const labels = shown.map(({ tracker, key }) => issueKeyLabel(tracker, key));
	if (labels.length === 0) return null;
	const [first, ...rest] = labels;
	if (state?.starting[0] !== undefined && pressed(state.starting[0])) return `Next: ${labels.join(", ")}.`;
	// One that starts though its plan's limits could not be read says so (issue 1230).
	const unknown = state?.queue.some(line => line.limitUnknown === true && sameIssue(line, shown[0]!)) === true;
	return `Creating the worktree for ${first}.${unknown ? ` ${PLAN_UNKNOWN}.` : ""}${rest.length === 0 ? "" : ` Next: ${rest.join(", ")}.`}`;
}

/** The failures that still say something: an issue that has a worktree by now, or whose worktree is gone, is past its failure. */
export function standingFailures(state: Pick<DispatchState, "failures"> | undefined, worktrees: readonly Worktree[]): DispatchFailure[] {
	return (state?.failures ?? []).filter(failure => failure.kind === "closed" || failure.kind === "linked" ? true : failure.kind === "not-created" ? worktreeOfIssue(worktrees, failure) === undefined : worktrees.some(worktree => worktree.path === failure.worktree));
}

/** Whether two say the same of the same issue. */
export const sameFailure = (one: DispatchFailure, other: DispatchFailure) => one.kind === other.kind && ("message" in one ? one.message : null) === ("message" in other ? other.message : null) && sameIssue(one, other);

/** What went wrong for an issue, in a sentence or two, with Timber's reason as it gave it. */
export function describeDispatchFailure(failure: DispatchFailure, worktrees: readonly Worktree[]): string {
	const label = issueKeyLabel(failure.tracker, failure.key);
	if (failure.kind === "closed") return `${label} left the queue: it was closed in ${TRACKER_NAMES[failure.tracker]}. Nothing was started.`;
	if (failure.kind === "linked") return `${label} left the queue: it has a worktree now. The queue started no agent in it.`;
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
export const fieldOf = (field: "Workflow" | "Agent" | "Model" | "Effort", tracker: IssueTracker, key: string) => `${field} for ${issueKeyLabel(tracker, key)}`;

export const DEFAULT_EFFORT = "Default effort";
export const describeFixedModel = (model: string) => `Model fixed by the command: ${model}`;
export const describeFixedEffort = (effort: string) => `Effort fixed by the command: ${effort}`;
/** Where the Model list has no match. Timber's arena checks a model; Dispatch passes it to the agent as typed. */
export const describeUnlisted = (name: string) => `No ${name} model Timber lists matches. What is typed goes to ${name}.`;
