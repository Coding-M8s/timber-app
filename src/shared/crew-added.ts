import { agentRuns } from "./terminal";
import { type ArenaList, attemptPaths } from "./arenas";
import { type AddAnswer, readAddAnswer } from "./crew-add";
import { CREW_COMMENT_LIMIT, type CrewPlanSaved, type CrewPlanView, type CrewRow, CREW_ROW_LIMIT, type RowIssue, isBody, issueWorker, noCrewPlan, parseWorker, rowWorker, sameWorker, withoutPulls } from "./crew-plan";
import { workerOfTask } from "./crew-outside-plan";
import { type DispatchedWorker, isFix } from "./dispatch";
import type { SavedDispatches } from "./dispatch-queue";
import { isRunningOrchestrator } from "./orchestrator";
import type { PullRequest } from "./pull-requests";
import { briefTitle } from "./quick-fix";
import { failingChecks, queued, recordOf, withRecord } from "./check-return";
import type { Worktree } from "./model";
import type { TerminalSession } from "./terminal";
import { isFields } from "./timber-record";
import { typedAgentIn } from "./worker-limit";

/**
 * Adding a worker that already runs to the orchestrator's plan (issue 1341),
 * and taking it out again. Pure: who may be added and why not, and what is
 * saved. Both only write what the app saves: nothing is typed, started or
 * closed, and no worktree is touched. The work itself is
 * ./crew-plan-runner.ts.
 */

/** The brief of an added task that has none of its own. */
export const ADDED_BRIEF = "Added to the plan while it ran. The plan gave it no brief.";
/** What an added row holds in place of a `delegate` request's id. */
export const ADDED_BY = "added";

/** Why a worker is not offered. */
export const NOT_ADDED = {
	primary: "It is the orchestrator's own checkout.",
	orchestrator: "The orchestrator runs in this worktree.",
	arena: "It is an arena's attempt.",
	arenas: "Timber could not say which worktrees are arena attempts.",
	none: "No agent runs in this worktree.",
	asleep: "Its agent is asleep. Wake it to add it.",
	several: "More than one agent runs in this worktree.",
	typed: "Its agent was typed into a terminal. Start it from the app to add it.",
	notWorker: "It is not a worker: it is linked to no issue, and Dispatch did not make it.",
	unnamed: "Its branch name cannot name it to the orchestrator.",
	inPlan: "It is in the plan already.",
	full: `A plan holds at most ${CREW_ROW_LIMIT} tasks.`,
	gone: "That worktree is not there any more.",
} as const;

/** What the app says before the press. */
export const ADD_EXPLANATION = "From then on the orchestrator treats it as a worker it handed out: it hears its results and questions, answers its questions where Settings, Orchestration lets it, and sends it follow-ups, which go by themselves where the agent's provider allows that. As for every task of the plan, the app also sends it the pull request's later failing checks, and where the plan has a reviewer, reviews its pull request, which can start soon.";

/** What one repository has saved and runs, as far as adding a worker reads it. */
export interface AddSources {
	/** The repository's primary checkout. */
	repository: string;
	saved: Pick<SavedDispatches, "workers" | "queue">;
	/** The approved plan's rows. */
	rows: readonly CrewRow[];
	sessions: readonly TerminalSession[];
	/** Whether an agent sleeps in the worktree. */
	asleep: boolean;
	/** The repository's arenas, or undefined while they are not read. */
	arenas: ArenaList | undefined;
}

/** A worker that can be added. */
export interface Addable {
	worktree: string;
	/** As `delegate` and `send` name it. */
	worker: string;
	issue: RowIssue;
	/** Dispatch's record of it, or null for one it did not make. */
	record: DispatchedWorker | null;
}

export type AddJudgment = { ok: true; value: Addable } | { ok: false; why: string };

type Judged = Pick<Worktree, "path" | "issue">;

const no = (why: string): { ok: false; why: string } => ({ ok: false, why });

/** The agents that run in a worktree, a reviewer left out. */
const runningIn = (sessions: readonly TerminalSession[], worktree: string) => sessions.filter(session =>
	session.path === worktree && session.state.kind === "running" && session.reviewer !== true && (agentRuns(session) || typedAgentIn(session, worktree)));

/** Why the agents there keep it from being added, or null. */
function agentProblem({ sessions, asleep }: AddSources, path: string): string | null {
	const running = runningIn(sessions, path);
	if (running.length > 1) return NOT_ADDED.several;
	const [only] = running;
	if (only === undefined) return asleep ? NOT_ADDED.asleep : NOT_ADDED.none;
	return only.kind === "agent" && only.endedAgent === undefined ? null : NOT_ADDED.typed;
}

/** Why the worktree can never be added, whatever runs there, or null. */
function placeProblem({ repository, sessions, arenas }: AddSources, path: string, record: DispatchedWorker | null): string | null {
	if (path === repository) return NOT_ADDED.primary;
	if (sessions.some(session => session.path === path && isRunningOrchestrator(session))) return NOT_ADDED.orchestrator;
	if (record?.attempt !== undefined) return record.attempt.kept === true ? null : NOT_ADDED.arena;
	if (arenas?.state === "failed") return NOT_ADDED.arenas;
	return arenas !== undefined && attemptPaths(arenas).has(path) ? NOT_ADDED.arena : null;
}

/** The worker a worktree is, by name, or null for one that is no worker. */
function workerAt({ issue }: Judged, record: DispatchedWorker | null): { worker: string; issue: RowIssue } | null {
	if (record === null) {
		return issue?.kind === "linked" ? { worker: issueWorker(issue.tracker, issue.key), issue: { kind: "use", tracker: issue.tracker, key: issue.key } } : null;
	}
	return { worker: workerOfTask(record), issue: isFix(record) ? { kind: "none", branch: record.branch } : { kind: "use", tracker: record.tracker, key: record.key } };
}

const rowFor = (rows: readonly CrewRow[], worker: string) => rows.find(row => {
	const named = rowWorker(row);
	return named !== null && sameWorker(named, worker);
});

/** Why the name is taken, or null: two workers of one name would be told apart by nothing. */
function nameProblem({ saved, rows }: AddSources, path: string, worker: string, record: DispatchedWorker | null): string | null {
	if (saved.queue.some(task => sameWorker(workerOfTask(task), worker))) return `${worker} is queued already.`;
	const other = saved.workers.find(task => task.worktree !== path && sameWorker(workerOfTask(task), worker));
	if (other !== undefined) return `${worker} is the worker in ${other.worktree} already.`;
	return record?.delegated !== undefined && rowFor(rows, worker)?.delegatedBy !== undefined ? NOT_ADDED.inPlan : null;
}

/** Whether a worktree's worker can be added to the plan, or why not. */
export function judgeAdd(sources: AddSources, worktree: Judged): AddJudgment {
	const { path } = worktree;
	const record = sources.saved.workers.find(worker => worker.worktree === path) ?? null;
	const placed = placeProblem(sources, path, record);
	if (placed !== null) return no(placed);
	const named = workerAt(worktree, record);
	if (named === null) return no(NOT_ADDED.notWorker);
	if (parseWorker(named.worker) === null) return no(NOT_ADDED.unnamed);
	const why = nameProblem(sources, path, named.worker, record) ?? agentProblem(sources, path);
	return why === null ? { ok: true, value: { worktree: path, record, ...named } } : no(why);
}

/** What is known of a worker as it is added. */
export interface Adding extends Addable {
	/** The saved agent that runs there, or "" for one with none. */
	agent: string;
	/** Its open pull request, as last read. */
	pull: PullRequest | undefined;
	/** The report it wrote before it was added. */
	report: string | undefined;
	/** The brief its `add` sent (issue 1343), for a worker that has none of its own. */
	brief?: string;
}

const nextRowId = (rows: readonly CrewRow[]) => rows.reduce((most, row) => Math.max(most, row.id), 0) + 1;

/** The task an added worker is in the plan. */
function addedRow(rows: readonly CrewRow[], { worker, issue, record, agent, brief: asked }: Adding): CrewRow {
	const old = rowFor(rows, worker);
	const brief = record?.brief ?? (asked || ADDED_BRIEF);
	const title = record !== null && isFix(record) ? briefTitle(record.brief) : worker;
	// A task the plan held, started by hand: it keeps its words, and nothing of who was to run it or take over.
	const before = old === undefined ? undefined : old.added === undefined ? old : old.added.before;
	return {
		id: old?.id ?? nextRowId(rows), title: old?.title ?? title, brief: old?.brief ?? brief, issue: old?.issue ?? issue, agent,
		delegatedBy: ADDED_BY, added: before === undefined ? {} : { before },
	};
}

/** The record of an added worker. `place` is what notices its end; one of Dispatch's keeps what it had. */
function addedRecord({ worktree, worker, record, issue, agent, report }: Adding): DispatchedWorker {
	const place = record?.place ?? true;
	if (record !== null) {
		// From now on the plan's row says what covers it, so Remove leaves no approval behind (issue 1529).
		const { approvedAlone: _alone, ...kept } = record;
		return { ...kept, delegated: worker, added: record.added ?? "dispatch", place };
	}
	const task = issue as Extract<RowIssue, { kind: "use" }>;
	return { tracker: task.tracker, key: task.key, agent: agent === "" ? null : agent, workflow: null, delegated: worker, worktree, added: "outside", place, ...(report === undefined ? {} : { report }) };
}

/** With the failing checks its pull request has now noted, so adding types nothing. The card keeps its button. */
function withChecksNoted(saved: SavedDispatches, { worktree, pull }: Adding): SavedDispatches {
	if (pull?.headCommit === undefined || failingChecks(pull).length === 0) return saved;
	const records = saved.checkReturns ?? [];
	return { ...saved, checkReturns: withRecord(records, queued(recordOf(records, worktree, pull.number), pull.headCommit)) };
}

function withOneAdded(saved: SavedDispatches, adding: Adding, newId: () => string): SavedDispatches {
	const plan = saved.crewPlan ?? noCrewPlan();
	const approved = plan.approved ?? { id: newId(), goal: "", rows: [] };
	// The record as it is now: a report, an answer, or a freed place may be newer than the one judged.
	const held = saved.workers.find(task => task.worktree === adding.worktree) ?? adding.record;
	const row = addedRow(approved.rows, { ...adding, record: held });
	const rows = approved.rows.some(each => each.id === row.id) ? approved.rows.map(each => each.id === row.id ? row : each) : [...approved.rows, row];
	const record = addedRecord({ ...adding, record: held });
	const workers = saved.workers.some(each => each.worktree === record.worktree) ? saved.workers.map(each => each.worktree === record.worktree ? record : each) : [...saved.workers, record];
	// Seen with a place, so the loss of it means it finished.
	const running = [...plan.running.filter(each => each !== adding.worker), adding.worker];
	// An end told of before was another worker's by this name, unless this one was handed out itself.
	const reported = held?.delegated === undefined ? plan.reported.filter(each => !sameWorker(each, adding.worker)) : plan.reported;
	const crewPlan = { ...plan, approved: { ...approved, rows }, running, reported };
	return withChecksNoted({ ...saved, workers, crewPlan: held?.delegated === undefined ? withoutPulls(crewPlan, adding.worker) : crewPlan }, adding);
}

/** Add every one of them, or none. */
export function withAdded(saved: SavedDispatches, adding: readonly Adding[], newId: () => string): { ok: true; value: SavedDispatches } | { ok: false; reason: string } {
	let next = saved;
	for (const one of adding) {
		const held = next.crewPlan?.approved?.rows ?? [];
		if (next.workers.some(task => task.worktree !== one.worktree && sameWorker(workerOfTask(task), one.worker))) return { ok: false, reason: `${one.worker} has two worktrees here.` };
		next = withOneAdded(next, one, newId);
		if (next.crewPlan!.approved!.rows.length > Math.max(CREW_ROW_LIMIT, held.length)) return { ok: false, reason: NOT_ADDED.full };
	}
	return { ok: true, value: next };
}

const isWorker = (worker: string) => (task: Parameters<typeof workerOfTask>[0]) => sameWorker(workerOfTask(task), worker);

/** The rows without an added worker's, or with the task it had before. */
function rowsWithout(rows: readonly CrewRow[], worker: string): CrewRow[] {
	return rows.flatMap(row => {
		const named = rowWorker(row);
		if (row.added === undefined || named === null || !sameWorker(named, worker)) return [row];
		return row.added.before === undefined ? [] : [row.added.before];
	});
}

/** What `wait` still holds, without anything of one worker. `asks` are the ids of its open questions. */
function planWithout(plan: CrewPlanSaved, worker: string, asks: ReadonlySet<string>): CrewPlanSaved {
	const other = (name: string) => !sameWorker(name, worker);
	const { approved, sent, ...rest } = plan;
	const events = plan.events.filter(event => other(event.worker));
	// The one on its way went with it, so its `wait` cannot take the next one.
	const sentStays = sent !== undefined && plan.events[0] !== undefined && other(plan.events[0].worker);
	const rows = approved === undefined ? [] : rowsWithout(approved.rows, worker);
	return {
		...rest, events,
		...(sentStays ? { sent } : {}),
		...(approved === undefined || rows.length === 0 ? {} : { approved: { ...approved, rows } }),
		running: plan.running.filter(other), reported: plan.reported.filter(other), pulls: plan.pulls.filter(each => other(each.worker)), asked: plan.asked.filter(each => !asks.has(each.id)),
	};
}

/** The workers that were added: those with a mark on their row or their record. */
export function addedWorkers({ workers, crewPlan }: SavedDispatches): string[] {
	const rows = (crewPlan?.approved?.rows ?? []).flatMap(row => row.added === undefined ? [] : rowWorker(row) ?? []);
	const records = workers.filter(task => task.added !== undefined).map(workerOfTask);
	return [...rows, ...records].filter((worker, at, all) => all.findIndex(other => sameWorker(other, worker)) === at);
}

/** The records without an added worker's: one Dispatch made stays, as it was before. */
const recordsWithout = (workers: readonly DispatchedWorker[], worker: string): DispatchedWorker[] => workers.flatMap(task => {
	if (task.added === undefined || !isWorker(worker)(task)) return [task];
	if (task.added === "outside") return [];
	const { added: _added, delegated: _delegated, ...kept } = task;
	return [kept];
});

/** Take an added worker out of the plan. Nothing of it stops. `asks` are the ids of its open questions. */
export function withoutAdded(saved: SavedDispatches, worker: string, asks: ReadonlySet<string> = new Set()): SavedDispatches {
	return { ...saved, workers: recordsWithout(saved.workers, worker), crewPlan: planWithout(saved.crewPlan ?? noCrewPlan(), worker, asks) };
}

/** A newly approved plan's rows with the added workers kept: a proposed task for one of them is dropped. */
export function keepingAdded(proposed: readonly CrewRow[], approved: readonly CrewRow[]): { rows: CrewRow[]; kept: CrewRow[]; dropped: CrewRow[] } {
	const kept = approved.filter(row => row.added !== undefined);
	const taken = (row: CrewRow) => {
		const worker = rowWorker(row);
		return worker !== null && rowFor(kept, worker) !== undefined;
	};
	const dropped = proposed.filter(taken);
	const own = proposed.filter(row => !taken(row));
	const from = nextRowId(proposed);
	// The task it had before belongs to the plan replaced, so Remove puts none back.
	return { rows: [...own, ...kept.map((row, at) => ({ ...row, id: from + at, added: {} }))], kept, dropped };
}

/** What a proposed plan's card says of the added workers, or null with none. */
export function addedNote({ proposed, approved }: Pick<CrewPlanView, "proposed" | "approved">): string | null {
	const { kept, dropped } = keepingAdded(proposed?.rows ?? [], approved?.rows ?? []);
	if (kept.length === 0) return null;
	const note = `Approving keeps the workers you added: ${kept.map(row => rowWorker(row)).join(", ")}.`;
	return dropped.length === 0 ? note : `${note} It drops the proposed ${dropped.length === 1 ? "task" : "tasks"} for the same: ${dropped.map(row => row.title).join(", ")}.`;
}

/** A change of who is in the plan, as the person asks for it. */
export interface CrewWorkersRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	change: { kind: "add"; worktrees: string[] } | { kind: "remove"; worker: string }
		/** The person's answer to a `timber crew add` (issue 1343, ./crew-add.ts), by its request's id. */
		| { kind: "answer-add"; id: string; answer: AddAnswer };
}

function readChange(value: unknown): CrewWorkersRequest["change"] | null {
	if (!isFields(value)) return null;
	const { kind, worktrees, worker, id } = value;
	if (kind === "answer-add") {
		const answer = readAddAnswer(value.answer, (reason): reason is string => isBody(reason, CREW_COMMENT_LIMIT));
		return typeof id === "string" && answer !== null ? { kind, id, answer } : null;
	}
	if (kind === "remove") return typeof worker === "string" && parseWorker(worker) !== null ? { kind, worker } : null;
	const paths = kind === "add" && Array.isArray(worktrees) && worktrees.length > 0 && worktrees.length <= CREW_ROW_LIMIT && worktrees.every(path => typeof path === "string");
	return paths ? { kind: "add", worktrees: [...new Set(worktrees as string[])] } : null;
}

/** The request as it crossed the bridge, checked, or null. */
export function readCrewWorkersRequest(value: unknown): CrewWorkersRequest | null {
	if (!isFields(value) || typeof value.repository !== "string") return null;
	const change = readChange(value.change);
	return change === null ? null : { repository: value.repository, change };
}
