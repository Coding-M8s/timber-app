import { choiceOf } from "../shared/agent-model";
import { CREW_FAILED_KINDS, type CrewPlanView, type CrewRow, type RowIssue, delegatedLine, issueWorker, parseWorker, rowWorker } from "../shared/crew-plan";
import { type DispatchState, type DispatchTask, dispatchWorktreeRequest, isFix } from "../shared/dispatch";
import { issueCreateCommand } from "../shared/issue-create";
import { newWorktreeCommand } from "./base-read-format";

/** What the orchestrator's plan card says (issue 1238), and the commands it shows. Pure. */

/** The person's edits and comment, before a decision. */
export interface PlanDraft {
	rows: CrewRow[];
	comment: string;
}

/** A draft, with the rows it was made from: it is left behind when the plan changes. */
export interface KeptPlanDraft {
	base: string;
	draft: PlanDraft;
}

export const PLAN_TEXT = {
	proposed: "Proposed plan",
	approved: "Approved plan",
	asks: "Outside the plan",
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
	start: "Start it",
	refuse: "Refuse",
	briefLine: "The agent is sent this line first, then the brief:",
	briefEnd: "What every agent is sent after its brief",
} as const;

/** The line the app puts above a row's brief (see `delegatedLine`). A new issue has no number yet. */
export function briefLine(issue: RowIssue): string {
	const line = delegatedLine(issue.kind === "use" ? issue : null);
	return issue.kind === "new" ? `${line} It is for issue <the new issue>.` : line;
}

const worktreeCommand = (repository: string, task: Parameters<typeof dispatchWorktreeRequest>[1]) => {
	const request = dispatchWorktreeRequest(repository, task);
	return request === null ? [] : [newWorktreeCommand(request, null)];
};

/** Stand in for the number of an issue that is not made yet: the command is built with it, and it is then taken out. */
const UNMADE = "NEW-0";

/** The commands a row runs, in order: its issue's when it asks for one, then `timber new` as Dispatch runs it. */
export function rowCommands(repository: string, issue: RowIssue): string[] {
	if (issue.kind === "new") {
		const { tracker, title, body } = issue;
		const after = tracker === null ? [] : worktreeCommand(repository, { tracker, key: tracker === "github" ? "1" : UNMADE, workflow: null });
		return [issueCreateCommand({ tracker, title, body }), ...after.map(command => command.replace(/\S+$/, `${tracker}:<the new issue>`))];
	}
	return worktreeCommand(repository, issue.kind === "none" ? { branch: issue.branch } : { tracker: issue.tracker, key: issue.key, workflow: null });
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

/** Where an approved row stands. */
export function describeRowState(row: CrewRow, dispatches: DispatchState | undefined): string {
	if (row.delegatedBy === undefined) return "Not handed out yet";
	const worker = rowWorker(row);
	const is = (task: DispatchTask) => workerOf(task) === worker;
	const queued = dispatches?.queue.find(is);
	if (queued !== undefined) return queued.held ?? "Queued";
	if (dispatches?.failures.some(failure => failure.delegated === worker && CREW_FAILED_KINDS.includes(failure.kind))) return "Did not start";
	const made = dispatches?.workers.find(is);
	if (made === undefined) return "Not queued or running";
	return made.place === undefined ? "Finished" : "Running";
}

/** Whether a repository's plan has anything to show on the board. */
export function hasPlanToShow(view: CrewPlanView | undefined, dispatches: DispatchState | undefined): view is CrewPlanView {
	if (view === undefined) return false;
	const handedOut = [...dispatches?.queue ?? [], ...dispatches?.workers ?? []].some(task => task.delegated !== undefined);
	return view.proposed !== null || view.approved !== null || view.asks.length > 0 || view.paused || handedOut;
}

/** What the person changes of a row. An undefined model, effort or unsure takes it off. */
export type RowChange = Partial<Pick<CrewRow, "title" | "brief" | "issue" | "agent">> & { model?: string | undefined; effort?: string | undefined; unsure?: string | undefined; fallback?: CrewRow["fallback"] | undefined };

/** A row with the person's change. A new agent leaves the model and effort picked for the old one behind. */
export function editedRow(row: CrewRow, change: RowChange): CrewRow {
	const next = { ...row, ...change };
	const { model, effort, unsure, fallback, ...rest } = next;
	const choice = change.agent !== undefined && change.agent !== row.agent ? {} : choiceOf({ model, effort });
	// A task changed to another issue choice has nothing unsure left to decide.
	const open = change.issue !== undefined && change.issue.kind !== row.issue.kind ? undefined : unsure;
	return { ...rest, ...choice, ...(fallback === undefined ? {} : { fallback }), ...(open === undefined ? {} : { unsure: open }) };
}

/** The rows with one moved a place up or down. */
export function movedRow(rows: readonly CrewRow[], at: number, by: -1 | 1): CrewRow[] {
	const to = at + by;
	if (to < 0 || to >= rows.length) return [...rows];
	const next = [...rows];
	[next[at], next[to]] = [next[to]!, next[at]!];
	return next;
}
