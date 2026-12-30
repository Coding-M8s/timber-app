import { choiceOf } from "./agent-model";
import type { ReviewLoopRecord } from "./review-loop";
import type { ScorecardEntry } from "./scorecard";
import type { CrewPlanSaved } from "./crew-plan";
import type { CheckReturn } from "./check-return";
import type { SavedMerges } from "./crew-merge";
import type { FollowUp } from "./follow-up";
import { type DispatchFix, type DispatchIssue, type DispatchTask, type DispatchedWorker, type TaskRef, isFix, isWorkerLimit, plannedOf, readSavedTask, sameTask } from "./dispatch";
import type { LeadRecord } from "./orchestrator-switch";
import type { SwitchRecord } from "./worker-limit";
import { ISSUE_TRACKERS, issueLinkSelector } from "./issue-trackers";
import type { Blocker, SuggestedIssue } from "./issue-search";
import type { IssueTracker } from "./model";
import { fixBranchProblem } from "./quick-fix";
import { racersOf } from "./racers";
import { type StackFrom, sameAddress } from "./stacked-start";

/**
 * The queue of dispatched issues and quick fixes that wait for a place, or for an issue that
 * blocks them (issue 1092). Pure: what an issue waits for, which of them may
 * start, and the queue as the settings file keeps it. The work itself is
 * ./dispatch-runner.ts.
 */

/** Workers at once, until the person changes it. */
export const WORKERS_AT_ONCE = 3;

/**
 * What the tracker says an issue waits for: the open issues linked as
 * blocking it (`blockers`), its `blocked` label (`label`), or something the
 * tracker did not name (`tracker`), when the links could not be read.
 */
export type IssueWait =
	| { on: "blockers"; blockers: Pick<Blocker, "key" | "url">[] }
	| { on: "label" }
	| { on: "tracker" };

/** One issue in the queue, with what the tracker last said about it. */
export interface QueuedIssue extends DispatchIssue {
	/** Its title and address, or null until the tracker was read. */
	title: string | null;
	url: string | null;
	/** What it waits for, as last read, or null for nothing. */
	wait: IssueWait | null;
	/** Why its blockers could not be read the last time, or null when they were. It waits meanwhile. */
	unread: string | null;
}

/** A quick fix in the queue (issue 1233). No tracker is read for it, so it waits for nothing but a place. */
export type QueuedFix = DispatchFix & Pick<QueuedIssue, "delegated" | "title" | "url" | "wait" | "unread">;

export type QueuedTask = QueuedIssue | QueuedFix;

/** What Dispatch keeps for a repository: its workers, its queue, and its limit. */
export interface SavedDispatches {
	workers: DispatchedWorker[];
	queue: QueuedTask[];
	limit: number;
	/** The orchestrator's plan (issue 1238), kept with the queue so a task is handed out and queued in one write. Left out with none. */
	crewPlan?: CrewPlanSaved;
	/** The follow-ups that wait for a worker (issue 1239), kept here so a place and a delivery are saved in one write. Left out with none. */
	followUps?: FollowUp[];
	/** The workers whose agent was switched (issue 1247, ./worker-limit.ts). Left out with none. */
	switches?: SwitchRecord[];
	/** What was sent for each worker's failing checks (issue 1246). */
	checkReturns?: CheckReturn[];
	/** What is kept of each worker's pull request the plan merges (issue 1554, ./crew-merge.ts). Left out with none. */
	merges?: SavedMerges;
	/** Who led the orchestrator's run (issue 1249, ./orchestrator-switch.ts). Left out with none. */
	lead?: LeadRecord;
	/** Where each worker's review rounds stand (issue 1245, ./review-loop.ts). Left out with none. */
	reviews?: ReviewLoopRecord[];
	/** The pull requests of dispatched workers, and what became of them (issue 1248, ./scorecard.ts). Left out with none. */
	scorecard?: ScorecardEntry[];
}

/** One change to a repository's queue. `recheck` reads again what the waiting issues wait for. `agent` gives an issue Dispatch holds back another saved agent (issue 1232). */
export type DispatchQueueChange =
	| { kind: "limit"; limit: number }
	| { kind: "start" | "remove"; issue: TaskRef }
	| { kind: "agent"; issue: TaskRef; agent: string }
	| { kind: "recheck" };

export interface DispatchQueueRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	change: DispatchQueueChange;
}

/** Whether the queue was changed, or why not. */
export type DispatchQueueAnswer = { outcome: "changed" } | { outcome: "refused"; message: string };

const isFields = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** The task a change names: a quick fix by its branch, or an issue by its tracker and key. */
function readTaskRef(value: unknown): TaskRef | null {
	if (!isFields(value)) return null;
	const { tracker, key, branch } = value;
	if (branch !== undefined) return typeof branch === "string" && fixBranchProblem(branch) === null ? { branch } : null;
	if (typeof key !== "string" || !(ISSUE_TRACKERS as readonly unknown[]).includes(tracker) || issueLinkSelector(tracker as IssueTracker, key) === null) return null;
	return { tracker: tracker as IssueTracker, key };
}

function readChange(value: unknown): DispatchQueueChange | null {
	if (!isFields(value)) return null;
	const { kind, limit, issue, agent } = value;
	if (kind === "recheck") return { kind };
	if (kind === "limit") return isWorkerLimit(limit) ? { kind, limit } : null;
	if (kind !== "start" && kind !== "remove" && kind !== "agent") return null;
	const ref = readTaskRef(issue);
	if (ref === null) return null;
	if (kind !== "agent") return { kind, issue: ref };
	return typeof agent === "string" && agent.trim() !== "" ? { kind, issue: ref, agent } : null;
}

/** The request as it crossed the bridge, checked, or null. */
export function readDispatchQueueRequest(value: unknown): DispatchQueueRequest | null {
	if (!isFields(value) || typeof value.repository !== "string") return null;
	const change = readChange(value.change);
	return change === null ? null : { repository: value.repository, change };
}

export const UNREAD_BLOCKERS = "The tracker did not say what blocks it.";

/** Whether Timber says of any issue of a list whether it is blocked. One older than the field says it of none. */
export const saysBlocked = (issues: readonly Pick<SuggestedIssue, "blocked">[]) => issues.some(issue => issue.blocked !== null);

/**
 * What a listed issue waits for, as the issues board's Blocked mark reads
 * it. When the tracker could not tell, it keeps waiting for what it was
 * last known to wait for; one never known to wait does so too, except when
 * `listSays` is false, where nothing says it of any issue.
 */
export function issueWait(issue: Pick<SuggestedIssue, "blocked" | "blockedBy">, listSays: boolean, last: IssueWait | null = null): Pick<QueuedIssue, "wait" | "unread"> {
	if (issue.blocked === null) return { wait: last, unread: listSays || last !== null ? UNREAD_BLOCKERS : null };
	if (!issue.blocked) return { wait: null, unread: null };
	if (issue.blockedBy === null) return { wait: { on: "tracker" }, unread: null };
	const blockers = issue.blockedBy.map(({ key, url }) => ({ key, url }));
	return { wait: blockers.length === 0 ? { on: "label" } : { on: "blockers", blockers }, unread: null };
}

/** What an issue still waits for: its wait without the blocker it starts from the branch of (issue 1241). */
export function waitLeft(wait: IssueWait | null, from: StackFrom | undefined): IssueWait | null {
	if (wait?.on !== "blockers" || from === undefined) return wait;
	const blockers = wait.blockers.filter(blocker => !sameAddress(blocker.url, from.url));
	return blockers.length === 0 ? null : { on: "blockers", blockers };
}

/** Whether an issue waits for nothing but a place. */
export const waitsForNothing = ({ wait, unread, from }: Pick<QueuedIssue, "wait" | "unread" | "from">) => unread === null && waitLeft(wait, from) === null;

const UNREAD = { title: null, url: null, wait: null, unread: null };

/** A task as it joins the queue, before the tracker was read. */
export function asQueued(task: DispatchIssue): QueuedIssue;
export function asQueued(task: DispatchFix): QueuedFix;
export function asQueued(task: DispatchTask): QueuedTask;
export function asQueued(task: DispatchTask): QueuedTask {
	const { agent } = task;
	const own = { ...choiceOf(task), ...plannedOf(task), ...racersOf(task) };
	return isFix(task)
		? { branch: task.branch, brief: task.brief, agent: task.agent, workflow: null, ...own, ...UNREAD }
		: { tracker: task.tracker, key: task.key, workflow: task.workflow, agent, ...own, ...(task.from === undefined ? {} : { from: task.from }), ...UNREAD };
}

/** The most issues kept in one queue. */
export const QUEUE_LIMIT = 500;

/** The queue with more tasks at its end. One already in it keeps its place. */
export function withQueued(queue: readonly QueuedTask[], tasks: readonly DispatchTask[]): QueuedTask[] {
	return [...queue, ...tasks.filter(task => !queue.some(other => sameTask(other, task))).map(asQueued)];
}

function readWait(value: unknown): IssueWait | null | undefined {
	if (value === null || value === undefined) return null;
	if (!isFields(value)) return undefined;
	if (value.on === "label" || value.on === "tracker") return { on: value.on };
	if (value.on !== "blockers" || !Array.isArray(value.blockers) || value.blockers.length === 0) return undefined;
	const blockers = value.blockers.filter((blocker): blocker is { key: string; url: string } => isFields(blocker) && typeof blocker.key === "string" && typeof blocker.url === "string");
	return blockers.length === value.blockers.length ? { on: "blockers", blockers: blockers.map(({ key, url }) => ({ key, url })) } : undefined;
}

const textOrNull = (value: unknown) => typeof value === "string" ? value : null;

/** A repository's queue from the settings file. One task that cannot be read is dropped on its own; an issue whose wait cannot be read waits until it is read again. */
export function readDispatchQueue(value: unknown): QueuedTask[] {
	if (!Array.isArray(value)) return [];
	return value.reduce<QueuedTask[]>((queue, entry) => {
		const task = readSavedTask(entry);
		if (task === null || queue.some(other => sameTask(other, task))) return queue;
		if (isFix(task)) return [...queue, asQueued(task)];
		const { title, url, wait, unread } = entry as Record<string, unknown>;
		const read = readWait(wait);
		return [...queue, { ...task, title: textOrNull(title), url: textOrNull(url), wait: read ?? null, unread: read === undefined ? UNREAD_BLOCKERS : textOrNull(unread) }];
	}, []);
}
