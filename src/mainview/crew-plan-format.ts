import type { AgentSetting } from "../shared/agent";
import { choiceOf } from "../shared/agent-model";
import { OUTSIDE_PLAN, type CrewAddRequest, type CrewPlanView, type CrewRow, type RowIssue, delegatedLine, issueWorker, parseWorker, rowWorker } from "../shared/crew-plan";
import { type DispatchState, type DispatchTask, dispatchWorktreeRequest, isFix, notStartedWorkers } from "../shared/dispatch";
import { issueCreateCommand } from "../shared/issue-create";
import type { IssueTracker } from "../shared/model";
import { describeTaskCount } from "../shared/session-status";
import { raceCommands } from "../shared/race";
import { isRacing } from "../shared/race-attempt";
import type { Racer } from "../shared/racers";
import { RACE_CARD_TEXT } from "./orchestration-format";
import { MEMBERSHIP_TEXT } from "./plan-membership-format";
import { RACE_TEXT } from "./race-format";
import { newWorktreeCommand } from "./base-read-format";

/** What the orchestrator's plan card says (issue 1238), and the commands it shows. Pure. */

/** The person's edits and comment, before a decision. */
export interface PlanDraft {
	rows: CrewRow[];
	comment: string;
	/** "Merge when ready" (issue 1554), off until the person ticks it. */
	merge?: boolean;
}

/** What the person has written on a request to add (issue 1343), before a decision. */
export type AddDraft = Pick<CrewAddRequest, "brief" | "agent" | "model" | "effort" | "fallback"> & { reason: string; /** "Do not merge this one" (issue 1554), for one that runs already. */ hold?: boolean };

/** What its draft is kept by: a request that turned into the other kind is looked at afresh. */
export const addDraftKey = ({ id, running }: Pick<CrewAddRequest, "id" | "running">) => `${id} ${running === true}`;

/** A request's draft: what the person wrote, else what was asked. */
export function addDraft({ brief, agent, model, effort, fallback }: CrewAddRequest, kept: AddDraft | undefined): AddDraft {
	return kept ?? { brief, agent, ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }), ...(fallback === undefined ? {} : { fallback }), reason: "" };
}

/** A draft, with the rows it was made from: it is left behind when the plan changes. */
export interface KeptPlanDraft {
	base: string;
	draft: PlanDraft;
}

export const PLAN_TEXT = {
	proposed: "Proposed plan",
	approved: "Approved plan",
	asks: OUTSIDE_PLAN.heading,
	nothingYet: "Nothing is made or started until you approve.",
	unheard: "The orchestrator's session ended, so it will not hear your decision. An orchestrator started later reads an approved plan with timber crew status.",
	approve: "Approve",
	approving: "Approving…",
	sendBack: "Send back",
	comment: "Comment for the orchestrator",
	remove: "Remove",
	up: "Move up",
	down: "Move down",
	use: "Use an issue",
	create: "Create an issue first",
	none: "No issue",
	createAgain: "Create it again",
	pickTracker: "Pick a tracker",
	unmade: "The issue's number is known once it is made, and the worktree is made for it.",
	paused: "Paused: nothing the orchestrator hands out starts. Running workers go on, and what you dispatch yourself still starts.",
	pause: "Pause",
	resume: "Resume",
	clear: "Clear plan",
	start: OUTSIDE_PLAN.start,
	refuse: "Refuse",
	added: "Added while it ran: nothing is run for it.",
	briefLine: "The agent is sent this line first, then the brief:",
	briefEnd: "What every agent is sent after its brief",
	adds: "Asked to add",
	addToPlan: MEMBERSHIP_TEXT.add,
	askedBy: (session: string, path: string) => `Asked by ${session} in ${path}`,
	askerEnded: "The session that asked ended, so it will not hear your decision.",
	runsAlready: "It runs already: nothing is started for it, and nothing is typed.",
	reason: "Reason, if you refuse",
} as const;

/** The approved plan's heading: collapsed, the one line that stands for it (issue 1513). */
export const approvedHeading = (tasks: number, open: boolean): string => open ? PLAN_TEXT.approved : `${PLAN_TEXT.approved}: ${describeTaskCount(tasks)}`;

/** The line the app puts above a row's brief (see `delegatedLine`). A new issue has no number yet. */
export function briefLine(issue: RowIssue): string {
	const line = delegatedLine(issue.kind === "use" ? issue : null);
	return issue.kind === "new" ? `${line} It is for issue <the new issue>.` : line;
}

const worktreeCommand = (repository: string, task: Parameters<typeof dispatchWorktreeRequest>[1]) => {
	const request = dispatchWorktreeRequest(repository, task);
	return request === null ? [] : [newWorktreeCommand(request, null)];
};

/** Who a row goes to: its agent with its model and effort, or its race's agents with theirs (issue 1244). */
export function describeRowWho(row: Pick<CrewRow, "agent" | "model" | "effort" | "racers">): string {
	const asked = ({ agent, model, effort }: { agent: string; model?: string | undefined; effort?: string | undefined }) => [agent, model, effort].filter(Boolean).join(" \u00b7 ");
	return row.racers === undefined ? asked(row) : `${RACE_TEXT.race}: ${row.racers.map(asked).join("; ")}`;
}

/** Stand in for the number of an issue that is not made yet: the command is built with it, and it is then taken out. */
const UNMADE = "NEW-0";

/** A raced row's agents (issue 1244), and the saved agents that say each one's tool. */
export interface RowRacing {
	racers: readonly Racer[];
	agents: readonly AgentSetting[];
}

/** What makes a row's worktree, or with `racing` its arena and what follows it. */
function madeCommands(repository: string, task: DispatchTask, racing: RowRacing | null): string[] {
	return racing === null ? worktreeCommand(repository, task) : raceCommands({ ...task, agent: null, racers: [...racing.racers] }, racing.agents);
}

/** The same for an issue that is not made yet: built with a number standing in, which is then taken out. */
function unmadeCommands(repository: string, tracker: IssueTracker, racing: RowRacing | null): string[] {
	const made = madeCommands(repository, { tracker, key: tracker === "github" ? "1" : UNMADE, workflow: null, agent: null }, racing);
	// The first names it as `tracker:key`, and a race's assignee command by its key alone.
	return made.map((command, at) => command.replace(/\S+$/, at === 0 ? `${tracker}:<the new issue>` : "<the new issue>"));
}

/** The commands a row runs, in order: its issue's when it asks for one, then what makes its worktree, or its race's arena, as Dispatch runs it. */
export function rowCommands(repository: string, issue: RowIssue, racing: RowRacing | null = null): string[] {
	if (issue.kind === "new") {
		const { tracker, title, body } = issue;
		return [issueCreateCommand({ tracker, title, body }), ...(tracker === null ? [] : unmadeCommands(repository, tracker, racing))];
	}
	return madeCommands(repository, issue.kind === "none" ? { branch: issue.branch, agent: null, workflow: null, brief: "" } : { tracker: issue.tracker, key: issue.key, agent: null, workflow: null }, racing);
}

/** The command of a worker named as `delegate` names it. */
export function workerCommands(repository: string, worker: string): string[] {
	const selector = parseWorker(worker);
	if (selector === null) return [];
	if ("name" in selector) return worktreeCommand(repository, { branch: selector.name });
	return selector.tracker === null ? [] : worktreeCommand(repository, { tracker: selector.tracker, key: selector.key, workflow: null });
}

/** A row's issue after another choice was picked, keeping the tracker where it can. */
export function changedIssue(issue: RowIssue, kind: RowIssue["kind"], title: string): RowIssue {
	if (kind === issue.kind) return issue;
	const tracker = issue.kind === "none" ? "github" : issue.tracker;
	if (kind === "use") return { kind, tracker: tracker ?? "github", key: "" };
	if (kind === "new") return { kind, tracker, title, body: "" };
	return { kind, branch: "" };
}

const workerOf = (task: DispatchTask) => task.delegated ?? (isFix(task) ? `worker:${task.branch}` : issueWorker(task.tracker, task.key));

/** Where an approved row stands. `queued` has the queue's words for it, and `unmade` neither waits nor has a worker. */
export type RowStanding =
	| { kind: "not-handed-out" | "racing" | "pick" | "failed" | "unmade" | "finished" | "running" }
	| { kind: "queued"; held: string | undefined };

/** An approved row's standing, read by its words and by what a phone's clear counts (issue 1560). */
export function rowStanding(row: CrewRow, dispatches: DispatchState | undefined): RowStanding {
	if (row.delegatedBy === undefined) return { kind: "not-handed-out" };
	const worker = rowWorker(row)!;
	const is = (task: DispatchTask) => workerOf(task) === worker;
	const queued = dispatches?.queue.find(is);
	if (queued !== undefined) return { kind: "queued", held: queued.held };
	// A race (issue 1244) has a worker for each agent until the person picks, and one that did not start is not the row's failure.
	const made = dispatches?.workers.find(is);
	const racing = dispatches?.workers.filter(worker => is(worker) && isRacing(worker)) ?? [];
	if (racing.length > 0) return { kind: racing.every(worker => worker.attempt!.stopped === true) ? "pick" : "racing" };
	if (dispatches !== undefined && notStartedWorkers(dispatches).includes(worker)) return { kind: "failed" };
	if (made === undefined) return { kind: "unmade" };
	return { kind: made.place === undefined ? "finished" : "running" };
}

const ROW_STATE_TEXT: Record<Exclude<RowStanding["kind"], "queued">, string> = {
	"not-handed-out": "Not handed out yet", racing: "Racing", pick: RACE_CARD_TEXT.pick, failed: "Did not start", unmade: "Not queued or running", finished: "Finished", running: "Running",
};

/** Where an approved row stands, in words. */
export function describeRowState(row: CrewRow, dispatches: DispatchState | undefined): string {
	const standing = rowStanding(row, dispatches);
	return standing.kind === "queued" ? standing.held ?? "Queued" : ROW_STATE_TEXT[standing.kind];
}

/** Whether a repository's plan has anything to show on the board. */
export function hasPlanToShow(view: CrewPlanView | undefined, dispatches: DispatchState | undefined): view is CrewPlanView {
	if (view === undefined) return false;
	const handedOut = [...dispatches?.queue ?? [], ...dispatches?.workers ?? []].some(task => task.delegated !== undefined);
	return view.proposed !== null || view.approved !== null || view.asks.length > 0 || view.adds !== undefined || view.paused || handedOut;
}

/** What the person changes of a row. An undefined model, effort or unsure takes it off. */
export type RowChange = Partial<Pick<CrewRow, "title" | "brief" | "issue" | "agent">> & { model?: string | undefined; effort?: string | undefined; unsure?: string | undefined; fallback?: CrewRow["fallback"] | undefined; racers?: Racer[] | undefined };

/** A row with the person's change. A new agent leaves the model and effort picked for the old one behind. */
export function editedRow(row: CrewRow, change: RowChange): CrewRow {
	const next = { ...row, ...change };
	const { model, effort, unsure, fallback, racers, ...rest } = next;
	const choice = change.agent !== undefined && change.agent !== row.agent ? {} : choiceOf({ model, effort });
	// A task changed to another issue choice has nothing unsure left to decide.
	const open = change.issue !== undefined && change.issue.kind !== row.issue.kind ? undefined : unsure;
	// A race (issue 1244) has no one agent for another to take over from.
	const who = racers === undefined ? (fallback === undefined ? {} : { fallback }) : { racers };
	return { ...rest, ...choice, ...who, ...(open === undefined ? {} : { unsure: open }) };
}

/** The rows with one moved a place up or down. */
export function movedRow(rows: readonly CrewRow[], at: number, by: -1 | 1): CrewRow[] {
	const to = at + by;
	if (to < 0 || to >= rows.length) return [...rows];
	const next = [...rows];
	[next[at], next[to]] = [next[to]!, next[at]!];
	return next;
}
