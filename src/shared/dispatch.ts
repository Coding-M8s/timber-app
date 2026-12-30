import { type AgentSetting, findAgent } from "./agent";
import { type AgentLocation, type AgentLookup, lookupOf } from "./agent-lookup";
import { type ModelChoice, applyModelChoice, choiceOf, hasChoice, readModelChoice } from "./agent-model";
import { type NotOffered, dispatchedCommand } from "./dispatch-offer";
import type { LabelRule, Role } from "./crews";
import { ISSUE_TRACKERS, issueLinkSelector } from "./issue-trackers";
import { type DispatchFix, type FixRef, briefProblem, readDispatchFix } from "./quick-fix";
import type { IssueTracker, NewWorktreeRequest, Worktree } from "./model";
import type { QueuedTask } from "./dispatch-queue";
import { type RaceAttempt, readRaceAttempt } from "./race-attempt";
import { type Racer, racersOf, readRacers } from "./racers";
import { type StackFrom, type WorkerStack, readStackFrom, readWorkerStack } from "./stacked-start";
import type { OpenTerminalRequest } from "./terminal";
import { type Workflow, type WorkflowList, isWorkflowName, workflowPromptOf } from "./workflows";
import { isTaggablePath } from "./worktree-tags";

/**
 * Dispatch (issue 1091): one press makes a worktree for each of several
 * issues, one after another, and starts one agent in each. Pure: what a
 * request may say, the `timber new` request and the agent each issue comes
 * to, and the dispatched workers as the settings file keeps them. The work
 * itself is ./dispatch-runner.ts. A task is an issue, or a quick fix without
 * one (issue 1233, ./quick-fix.ts).
 */

/** An issue, by its tracker and its key as the tracker lists it. */
export interface IssueRef {
	tracker: IssueTracker;
	key: string;
}

/**
 * One issue to dispatch, with what the person chose for it. Only names: the
 * main process makes the commands. `workflow` is null for none. `agent` is
 * the name of a saved agent, or null for the workflow's own. `model` and
 * `effort` (issue 1226) are left out for the agent's own. `from` (issue 1241)
 * is set only when the person chose to start it from its blocker's branch.
 */
export interface DispatchIssue extends IssueRef, ModelChoice {
	workflow: string | null;
	agent: string | null;
	from?: StackFrom;
	/** What the orchestrator's plan has its agent sent (issue 1238). No request sets it. */
	brief?: string;
	/** The worker's name in that plan (./crew-plan.ts), so the app started it and judges it as such. No request sets it. */
	delegated?: string;
	/** The person approved this task outside the plan (issue 1529), which covers the orchestrator's messages to its worker. No request sets it. */
	approvedAlone?: true;
	/** A race (issue 1244): these agents try it, each in an attempt of a Timber arena. `agent` and `workflow` are then null. */
	racers?: Racer[];
}

/** A quick fix as it is queued and kept: a person's own, or one of the orchestrator's plan. */
type KeptFix = DispatchFix & Pick<DispatchIssue, "delegated" | "approvedAlone">;

export type { DispatchFix };

/** What is queued, started, and failed: an issue, or a quick fix. */
export type TaskRef = IssueRef | FixRef;
export type DispatchTask = DispatchIssue | KeptFix;

export const isFix = (task: TaskRef): task is FixRef => "branch" in task;

export interface DispatchRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** In the order they were ticked, which is the order they start in. */
	issues: (DispatchIssue & {
		/** A phone alone: the digest of what it showed this issue starting (./phone/dispatch-shown.ts). Compared, never run or kept. */
		shown?: string;
	})[];
	/** Quick fixes (issue 1233), which start after the issues. Left out with none, and a phone sends none. */
	fixes?: DispatchFix[];
	/** Workers at once from now on (issue 1092). Left out, the repository's limit stays. */
	limit?: number;
}

/** Whether the work began. It goes on after this answer, and `dispatchesChanged` tells how. Refused, nothing was started. */
export type DispatchAnswer =
	| { outcome: "started" }
	| { outcome: "refused"; message: string };

/** A worker Dispatch made: its worktree's registered path, its issue or quick fix, and what was chosen for it. Timber does not keep a worktree's workflow, so the app does. */
export type DispatchedWorker = DispatchTask & {
	worktree: string;
	/** Set while the worker was given a place (issue 1092) that nothing ended yet. Left out once its agent ended or it has a pull request, and for one made before places. `starting` until its agent started, so a place no agent ever took is freed at the next launch. */
	place?: true | "starting";
	/** Set while a worker sent back with a follow-up (issue 1239) holds a place, pull request or not: `sent` until its agent starts on it. */
	back?: "sent" | "working";
	/** Set for one that started from its blocker's branch (issue 1241), with what was heard of it since. */
	from?: WorkerStack;
	/** The worker's own report (issue 1242), as it last wrote it. */
	report?: string;
	/** The last question of its that was answered, and by whom (issue 1242). */
	lastAnswer?: WorkerAnswer;
	/** Set for one that is an attempt of a race (issue 1244). */
	attempt?: RaceAttempt;
	/** When it was made, as ISO 8601: a pull request opened before is not its own (issue 1248). Left out for one made before it was kept. */
	since?: string;
	/**
	 * Set for one the person added to the plan while it ran (issue 1341).
	 * `dispatch` was Dispatch's already. `outside` was not: it never takes a
	 * place, and its record goes when it is removed from the plan.
	 */
	added?: "dispatch" | "outside";
};

/** An answered question as its card says it, each part cut short. */
export interface WorkerAnswer {
	/** The question's id. */
	id: string;
	by: "person" | "orchestrator";
	question: string;
	text: string;
}

/** The most of a question and of its answer a worker keeps, in characters. */
const ANSWER_KEPT = 300;

const short = (text: string) => text.length <= ANSWER_KEPT ? text : `${text.slice(0, ANSWER_KEPT)}…`;

export const workerAnswer = ({ id, by, question, text }: WorkerAnswer): WorkerAnswer => ({ id, by, question: short(question), text: short(text) });

/** A saved answer, or null. */
function readWorkerAnswer(value: unknown): WorkerAnswer | null {
	if (typeof value !== "object" || value === null) return null;
	const { id, by, question, text } = value as Record<string, unknown>;
	if (typeof id !== "string" || (by !== "person" && by !== "orchestrator") || typeof question !== "string" || typeof text !== "string") return null;
	return workerAnswer({ id, by, question, text });
}

/** What a worker said, each part left out when it said nothing. */
const saidBy = ({ report, lastAnswer }: Pick<DispatchedWorker, "report" | "lastAnswer">) => ({
	...(report === undefined ? {} : { report }),
	...(lastAnswer === undefined ? {} : { lastAnswer }),
});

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
 *   issue was not assigned (`not-assigned`), the worker could not be saved
 *   (`not-saved`), or `gh` was not told the branch to open the pull request
 *   into (`merge-base`), and then the agent started.
 * - `closed` and `linked`: it left the queue (issue 1092) with nothing
 *   started, because it was closed or got a worktree some other way.
 *
 * A quick fix is carried whole: its brief is kept nowhere else once it left
 * the queue, so the board can offer it again.
 */
export type DispatchFailure = (IssueRef | DispatchFix) & Pick<DispatchIssue, "delegated"> & (
	| { kind: "closed" }
	| { kind: "linked" }
	| { kind: "not-created"; message: string; assignees?: string[] }
	| { kind: "stopped" | "setup" | "agent" | "held-back" | "not-assigned" | "not-saved" | "merge-base"; message: string; worktree: string }
);

/** The failures that leave no agent at work. `setup`, `not-assigned` and `not-saved` are said while one starts. */
export const CREW_FAILED_KINDS: readonly DispatchFailure["kind"][] = ["closed", "linked", "not-created", "stopped", "agent", "held-back"];

/** The plan's workers that did not start, by name: from the failures, and from the names a phone is told in their place. */
export const notStartedWorkers = ({ failures, notStarted = [] }: Pick<DispatchState, "failures" | "notStarted">): string[] =>
	[...notStarted, ...failures.flatMap(failure => failure.delegated !== undefined && CREW_FAILED_KINDS.includes(failure.kind) ? [failure.delegated] : [])];

/** Where Dispatch stands in a repository. */
export interface DispatchState {
	repository: string;
	/** The tasks whose worktree is not made yet, in turn; the first one is being made. */
	starting: TaskRef[];
	/** What went wrong since the app started. Kept until the issue is dispatched again, or what did not start runs after all. */
	failures: DispatchFailure[];
	/** Told to a phone alone, whose `failures` are empty (issue 1560): the plan's workers that did not start. Left out with none. */
	notStarted?: string[];
	/** The dispatched workers whose worktree was there when last listed. Kept over a restart. */
	workers: DispatchedWorker[];
	/** Every task with no worktree yet, in the order they were ticked, those in `starting` too (issue 1092). Kept over a restart. */
	queue: QueueLine[];
	/** Workers at once. Kept over a restart. */
	limit: number;
	/** How many places are taken, by workers and by the worktree being made. */
	taken: number;
	/** The saved agents Dispatch does not offer, and why (issue 1232). */
	notOffered: NotOffered[];
	/** Every saved crew (issues 1231 and 1237), left out when there is none. */
	crews?: DispatchCrew[];
	/** The name of the repository's own crew, left out when it uses none. */
	crew?: string;
}

/** A saved crew, with its implementer and label rules as the desktop judged them. */
export interface DispatchCrew {
	name: string;
	implementer?: Implementer;
	/** That crew's label rules in order (issue 1240), judged as the implementer is, left out when it has none. */
	labelRules?: ImplementerRule[];
}

/**
 * The crew a Dispatch starts on: the one picked for it, "" for none, else the
 * repository's own, which also stands for a picked one that is no longer
 * saved. "" when it is on none.
 */
export function crewOfDispatch(state: Pick<DispatchState, "crews" | "crew"> | null | undefined, pick: string | undefined): string {
	const own = state?.crew ?? "";
	if (pick === undefined) return own;
	return pick === "" || state?.crews?.some(crew => crew.name === pick) ? pick : own;
}

/** The implementer and label rules of the crew a Dispatch starts on, each left out when it sets none. */
export function crewRolesOf(state: Pick<DispatchState, "crews" | "crew"> | null | undefined, pick: string | undefined): Omit<DispatchCrew, "name"> {
	const name = crewOfDispatch(state, pick);
	return state?.crews?.find(crew => crew.name === name) ?? {};
}

/** A crew's implementer as the desktop judged it. */
export interface Implementer extends Role {
	/** Its saved agent is not in Settings, Agents any more, so the default agent is used. */
	deleted?: true;
	/** Why its provider's rules keep it out of the role. */
	why?: string;
}

/** A label rule of the crew as the desktop judged it: who builds the issues with its label. */
export type ImplementerRule = LabelRule & Implementer;

/**
 * A saved agent as the Dispatch screen reads it (issue 1237): what it runs,
 * and whether it is there to start. Where it was found is left out.
 */
export interface DispatchAgent extends Pick<AgentSetting, "name" | "command" | "agent"> {
	lookup: AgentLookup;
	/** Set where the saved agent has a config folder of its own, which keeps it out of a race (issue 1324). The folder stays on the desktop. */
	ownFolder?: true;
}

/**
 * The agents as the rules of ./race.ts and ./dispatch-offer.ts read them, from
 * what the Dispatch screen is told. The screen and the desktop's check of what
 * it showed both judge through this, so the two cannot come apart. An own
 * config folder is marked, never named.
 */
export const judgedAgents = (agents: readonly DispatchAgent[]): AgentSetting[] =>
	agents.map(({ name, command, agent, ownFolder }) => ({ name, command, ...(agent === undefined ? {} : { agent }), ...(ownFolder === undefined ? {} : { configFolder: "" }) }));

/** The saved agents for the Dispatch screen, each built by name, so no other setting of an agent goes along. */
export function dispatchAgentsOf(agents: readonly AgentSetting[], locations: readonly AgentLocation[]): DispatchAgent[] {
	return agents.map(setting => {
		const { name, command, agent, configFolder } = setting;
		const found = lookupOf(locations, setting) ?? { state: "not-found" as const };
		return { name, command, ...(agent === undefined ? {} : { agent }), ...(configFolder === undefined ? {} : { ownFolder: true as const }), lookup: found.state === "found" ? { state: "found" as const, path: "" } : found };
	});
}

/**
 * Where Dispatch stands as a phone is told it (issue 1093): without what went
 * wrong, which holds what commands printed (only the names of the plan's
 * workers that did not start go along, issue 1560), and without what workers reported
 * and were answered (issue 1242), none of which the phone's board shows. What
 * the orchestrator recommends of a race goes along: its card says it (issue
 * 1324).
 */
export function dispatchesForPhone(state: DispatchState): DispatchState {
	const notStarted = notStartedWorkers(state);
	return { ...state, failures: [], ...(notStarted.length === 0 ? {} : { notStarted }), workers: state.workers.map(({ report: _report, lastAnswer: _answer, since: _since, ...worker }) => worker) };
}

/** The plan limit that keeps a queued task from starting (issue 1230): why, and when it resets, or null when the client did not say. */
export interface PlanLimit {
	why: string;
	resetsAt: string | null;
}

/**
 * A queued task as the board shows it. `now` is set once Start now was
 * pressed, `held` is why it does not start with its agent (issue 1232),
 * `limit` is what keeps it until its plan has room, left out once Start now
 * was pressed, and `limitUnknown` says that its plan's limits could not be
 * read (issue 1230).
 */
export type QueueLine = QueuedTask & {
	now: boolean;
	held?: string;
	limit?: PlanLimit;
	limitUnknown?: true;
	/** What a race (issue 1244) will run, as the desktop says it: a phone does not know its agents' tools. */
	commands?: string[];
};

/** Whether two name the same issue. A Jira or Linear key is the same in any case, as Timber reads it. */
export const sameIssue = (one: IssueRef, other: IssueRef) => one.tracker === other.tracker && one.key.toUpperCase() === other.key.toUpperCase();

/** What tells tasks apart. A quick fix's can equal no issue's. */
export const taskKey = (task: TaskRef) => isFix(task) ? `fix ${task.branch}` : `${task.tracker}:${task.key.toUpperCase()}`;

/** Whether two name the same issue, or the same quick fix. */
export const sameTask = (one: TaskRef, other: TaskRef) => taskKey(one) === taskKey(other);

/** A task by its name alone. */
export const taskRef = (task: TaskRef): TaskRef => isFix(task) ? { branch: task.branch } : { tracker: task.tracker, key: task.key };

/** What a sentence calls a task: the issue's key, or the quick fix's branch. */
export const taskName = (task: TaskRef) => isFix(task) ? task.branch : task.key;

/** The worktree linked to an issue, or undefined. */
export function worktreeOfIssue(worktrees: readonly Worktree[], issue: IssueRef): Worktree | undefined {
	return worktrees.find(worktree => worktree.issue?.kind === "linked" && sameIssue(worktree.issue, issue));
}

/**
 * The `timber new` request for a dispatched task, or null for a key Timber
 * cannot be given exactly. The dialog shows its command and the runner runs
 * it, both from here: the whole selector, Timber's own branch name, and
 * `--assign`, as Start work asks for an open issue nobody else has. The base
 * is Timber's own, or the blocker's branch when that was chosen. A quick fix
 * is its branch name alone.
 */
export function dispatchWorktreeRequest(repository: string, issue: FixRef | (IssueRef & { workflow: string | null; from?: StackFrom })): NewWorktreeRequest | null {
	if (isFix(issue)) return { repository, name: issue.branch, base: null };
	const selector = issueLinkSelector(issue.tracker, issue.key);
	if (selector === null) return null;
	return { repository, name: selector, base: issue.from?.base ?? null, ...(issue.workflow === null ? {} : { workflow: issue.workflow }), assign: "assign" };
}

/** The workflow's prompt an agent picked in place of its own is sent, or "" for none. */
export function dispatchPrompt(workflow: Workflow | null): string {
	return workflow?.agent.kind === "command" ? workflowPromptOf(workflow.agent.args) : "";
}

/**
 * The part of a session request that names the issue's agent, as Start work
 * names it: a saved agent, the workflow's own, or a saved one in place of
 * what the workflow sets, which then gets the workflow's prompt. With it, the
 * model and effort chosen.
 */
export function dispatchAgentRequest(issue: Pick<DispatchIssue, "workflow" | "agent" | "model" | "effort">, workflow: Workflow | null): Pick<OpenTerminalRequest, "agent" | "workflowAgent" | "model" | "effort"> {
	return { ...namedAgentRequest(issue, workflow), ...choiceOf(issue) };
}

function namedAgentRequest(issue: Pick<DispatchIssue, "workflow" | "agent">, workflow: Workflow | null): Pick<OpenTerminalRequest, "agent" | "workflowAgent"> {
	if (issue.workflow === null) return issue.agent === null ? {} : { agent: issue.agent };
	if (issue.agent === null) return { workflowAgent: { workflow: issue.workflow } };
	const named = { workflow: issue.workflow, agent: issue.agent };
	if (workflow === null || workflow.agent.kind === "not-set") return { workflowAgent: named };
	const prompt = dispatchPrompt(workflow);
	return { workflowAgent: { ...named, override: true, ...(prompt.trim() === "" ? {} : { prompt }) } };
}

const isName = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";

/** A tracker's issue, its shape checked, or null. */
export function readIssueRef(value: unknown): IssueRef | null {
	if (typeof value !== "object" || value === null) return null;
	const { tracker, key } = value as Record<string, unknown>;
	if (typeof key !== "string" || !(ISSUE_TRACKERS as readonly unknown[]).includes(tracker) || issueLinkSelector(tracker as IssueTracker, key) === null) return null;
	return { tracker: tracker as IssueTracker, key };
}

/** One dispatched issue, its shape checked, or null. */
export function readDispatchIssue(value: unknown): DispatchIssue | null {
	const issue = readIssueRef(value);
	if (issue === null) return null;
	const { workflow, agent } = value as Record<string, unknown>;
	const choice = readModelChoice(value as Record<string, unknown>);
	if ((workflow !== null && !isWorkflowName(workflow)) || (agent !== null && !isName(agent)) || choice === null) return null;
	const stack = readFrom((value as Record<string, unknown>).from);
	const race = readRace(value as Record<string, unknown>, choice);
	return stack === null || race === null ? null : { ...issue, workflow, agent, ...choice, ...stack, ...race };
}

/** A request's `racers`: nothing when it has none, and null when they cannot be read or stand beside one agent or workflow. */
function readRace({ racers, agent, workflow }: Record<string, unknown>, choice: ModelChoice): { racers?: Racer[] } | null {
	if (racers === undefined) return {};
	const read = readRacers(racers);
	return read === null || agent !== null || workflow !== null || hasChoice(choice) ? null : { racers: read };
}

/** A request's `from`: nothing when it has none, and null when it has one that cannot be read. */
function readFrom(value: unknown): { from?: StackFrom } | null {
	if (value === undefined) return {};
	const from = readStackFrom(value);
	return from === null ? null : { from };
}

/** The most workers at once that can be chosen. */
export const WORKERS_AT_ONCE_MOST = 20;

/** Whether a value is a limit a repository can have. */
export const isWorkerLimit = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= WORKERS_AT_ONCE_MOST;

/** One task, its shape checked, or null. One that names a branch is a quick fix. */
export function readDispatchTask(value: unknown): DispatchTask | null {
	if (typeof value !== "object" || value === null) return null;
	return "branch" in value ? readDispatchFix(value) : readDispatchIssue(value);
}

const eachRead = <Read>(values: readonly unknown[], read: (value: unknown) => Read | null): Read[] | null => {
	const all = values.map(read);
	return all.every(one => one !== null) ? all : null;
};

const namesTwice = (tasks: readonly TaskRef[]) => new Set(tasks.map(taskKey)).size !== tasks.length;

/** The request as it crossed the bridge, checked: its shape is never assumed. Null when it is not whole, or names no task, or one twice. */
export function readDispatchRequest(value: unknown): DispatchRequest | null {
	if (typeof value !== "object" || value === null) return null;
	const { repository, issues, fixes = [], limit } = value as Record<string, unknown>;
	if (typeof repository !== "string" || !Array.isArray(issues) || !Array.isArray(fixes) || (limit !== undefined && !isWorkerLimit(limit))) return null;
	const read = eachRead(issues, readDispatchIssue);
	const typed = eachRead(fixes, readDispatchFix);
	if (read === null || typed === null || read.length + typed.length === 0 || namesTwice(read) || namesTwice(typed)) return null;
	return { repository, issues: read, ...(typed.length === 0 ? {} : { fixes: typed }), ...(limit === undefined ? {} : { limit }) };
}

/** Why the agent that would start cannot take the model or effort level chosen, as its command is now, or null. */
function whyNotChosen(issue: DispatchTask, agents: readonly AgentSetting[], workflow: Workflow | null): string | null {
	if (!hasChoice(issue)) return null;
	const setting = issue.agent === null ? null : findAgent(agents, issue.agent);
	const command = dispatchedCommand(issue, agents, workflow);
	if (command === null) return null;
	const { problem } = applyModelChoice(command.executable, command.arguments, command.chosen, issue);
	return problem === null ? null : `${setting?.name ?? "The workflow's agent"} cannot start as chosen: ${problem}.`;
}

/** Why an issue's workflow and agent cannot start as chosen, from the saved agents and the workflows as read now, or null when they can. */
export function whyNotDispatched(issue: DispatchTask, agents: readonly AgentSetting[], workflows: WorkflowList | null): string | null {
	// The rest of what a race needs is judged with Timber's arena tools (./race.ts).
	if (issue.racers !== undefined) {
		const gone = issue.racers.find(racer => findAgent(agents, racer.agent) === null);
		return gone === undefined ? null : `There is no agent named ${gone.agent} in Settings, Agents.`;
	}
	if (issue.agent !== null && findAgent(agents, issue.agent) === null) return `There is no agent named ${issue.agent} in Settings, Agents.`;
	if (issue.workflow === null) return issue.agent === null ? `No agent was picked for ${taskName(issue)}.` : whyNotChosen(issue, agents, null);
	if (workflows?.ok !== true) return workflows?.message ?? "The workflows were not read.";
	const workflow = workflows.workflows.find(candidate => candidate.name === issue.workflow);
	if (workflow === undefined) return `This repository has no workflow named ${issue.workflow}.`;
	if (issue.agent === null && workflow.agent.kind !== "command") return `The ${issue.workflow} workflow sets no agent, and none was picked for ${taskName(issue)}.`;
	return whyNotChosen(issue, agents, workflow);
}

const isPlace = (value: unknown): value is true | "starting" => value === true || value === "starting";

/** The most dispatched workers kept for one repository. The oldest go first. */
const WORKER_LIMIT = 200;

/** A worker's task, with its own fields alone. */
const taskOf = (task: DispatchTask): DispatchTask => {
	const own = { ...choiceOf(task), ...plannedOf(task), ...racersOf(task) };
	return isFix(task)
		? { branch: task.branch, brief: task.brief, agent: task.agent, workflow: null, ...own }
		: { tracker: task.tracker, key: task.key, workflow: task.workflow, agent: task.agent, ...own, ...(task.from === undefined ? {} : { from: task.from }) };
};

/** What the orchestrator's plan set on a task (issue 1238), each left out when it set none. */
export const plannedOf = ({ brief, delegated, approvedAlone }: Pick<DispatchIssue, "brief" | "delegated" | "approvedAlone">) => ({
	...(brief === undefined ? {} : { brief }),
	...(delegated === undefined ? {} : { delegated }),
	...(approvedAlone === undefined ? {} : { approvedAlone }),
});

/** A task as the settings file keeps it: what a request may hold, and what only the app sets. */
export function readSavedTask(value: unknown): DispatchTask | null {
	const task = readDispatchTask(value);
	if (task === null) return null;
	const { brief, delegated, approvedAlone } = value as Record<string, unknown>;
	if (typeof delegated !== "string") return task;
	return { ...task, delegated, ...(typeof brief === "string" && briefProblem(brief) === null ? { brief } : {}), ...(approvedAlone === true ? { approvedAlone } : {}) };
}

/** A worker's place as it is kept: `back` only beside one. */
function placeOf(place: unknown, back: unknown): Pick<DispatchedWorker, "place" | "back"> {
	if (!isPlace(place)) return {};
	return { place, ...(back === "sent" || back === "working" ? { back } : {}) };
}

/** The workers with one more, in place of an earlier one of the same worktree. */
export function withDispatchedWorker(workers: readonly DispatchedWorker[], added: DispatchedWorker): DispatchedWorker[] {
	const { worktree, place, back, from, attempt, since, added: mark } = added;
	return [...workers.filter(worker => worker.worktree !== worktree), { worktree, ...taskOf(added), ...placeOf(place, back), ...(from === undefined ? {} : { from }), ...saidBy(added), ...(attempt === undefined ? {} : { attempt }), ...(since === undefined ? {} : { since }), ...(mark === undefined ? {} : { added: mark }) }].slice(-WORKER_LIMIT);
}

/** A repository's dispatched workers from the settings file. One that cannot be read is dropped on its own. */
export function readDispatchedWorkers(value: unknown): DispatchedWorker[] {
	if (!Array.isArray(value)) return [];
	return value.reduce<DispatchedWorker[]>((workers, entry) => {
		const task = readSavedTask(entry);
		const { worktree, place, back, from, report, lastAnswer, attempt, since, added } = (task === null ? {} : entry) as { worktree?: unknown; place?: unknown; back?: unknown; from?: unknown; report?: unknown; lastAnswer?: unknown; attempt?: unknown; since?: unknown; added?: unknown };
		const mark = added === "dispatch" || added === "outside" ? { added } as const : {};
		const raced = readRaceAttempt(attempt);
		const stack = readWorkerStack(from);
		const answer = readWorkerAnswer(lastAnswer);
		const said = saidBy({ ...(typeof report === "string" ? { report } : {}), ...(answer === null ? {} : { lastAnswer: answer }) });
		return task !== null && isTaggablePath(worktree) ? withDispatchedWorker(workers, { ...task, worktree, ...placeOf(place, back), ...(stack === null ? {} : { from: stack }), ...said, ...(raced === null ? {} : { attempt: raced }), ...(typeof since === "string" ? { since } : {}), ...mark }) : workers;
	}, []);
}
