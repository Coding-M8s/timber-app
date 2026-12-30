import { type CrewCommandRequest, crewRefusalFile, crewReplyFile } from "./crew";
import { ADD_REQUEST_TEXT, type AddAnswer, addChanges, requestRow } from "./crew-add";
import { type AddJudgment, NOT_ADDED } from "./crew-added";
import {
	CREW_ASK_LIMIT, CREW_PLAN_BYTE_LIMIT, CREW_ROW_LIMIT, type CrewAddRequest, type CrewDecisionAnswer, type CrewPlanSaved, type CrewRow, type RowRules,
	approvedPlanText, crewBranchProblem, issueWorker, noCrewPlan, parseWorker, readRows, rowProblem, rowTask, rowWorker, sameWorker, withCrewReply,
} from "./crew-plan";
import { withWorkerHandedOut } from "./crew-news";
import { workerOfTask } from "./crew-outside-plan";
import { worktreeOfIssue } from "./dispatch";
import type { SavedDispatches } from "./dispatch-queue";
import type { DispatchParts, DispatchRunner } from "./dispatch-runner";
import type { Repository } from "./model";
import { briefProblem } from "./quick-fix";
import type { TerminalSession } from "./terminal";

/**
 * What `timber crew add` and the person's answer to it do (issue 1343), for
 * ./crew-plan-runner.ts, which runs both in the repository's turn. Nothing
 * starts and nothing joins the plan before the person approves. A worker that
 * runs already is then added as "Add to plan" adds it; a task with none goes
 * into the plan and Dispatch's queue.
 */
export interface CrewAddParts {
	saved: DispatchParts["saved"];
	dispatch: Pick<DispatchRunner, "delegate">;
	find(repository: string): Promise<Repository | null>;
	terminals(): readonly TerminalSession[];
	/** Whether the app still holds a session, so a reply can reach it. */
	has(session: string): boolean;
	/** The session of the repository's running orchestrator, or null. */
	orchestrator(repository: string): Promise<string | null>;
	elsewhere(): string | null;
	newId(): string;
	rules(): Promise<RowRules>;
	/** Who a task with no agent named starts on, and who takes over at its limit. */
	startOf(repository: string): Promise<Pick<CrewRow, "agent" | "model" | "effort" | "fallback">>;
	/** Whether a listed worktree's worker can be added to the plan. */
	judge(repository: string, worktree: string): Promise<AddJudgment>;
	/** Add a running worker, saving `also`'s change in the same write. Its reason saves nothing. */
	addRunning(repository: string, worktree: string, brief: string, also: (saved: SavedDispatches) => SavedDispatches | string, hold?: true): Promise<CrewDecisionAnswer>;
	readPlan(repository: string): Promise<CrewPlanSaved>;
	change(repository: string, next: (plan: CrewPlanSaved) => CrewPlanSaved): Promise<unknown>;
	tell(repository: string): Promise<void>;
}

type AddCommand = Extract<CrewCommandRequest, { command: "add" }>;
type Asked = Omit<CrewAddRequest, "id" | "session" | "from" | "path">;
type Made = { ok: true; value: Asked } | { ok: false; reason: string };

const no = (reason: string): { ok: false; reason: string } => ({ ok: false, reason });
const refused = (message: string): CrewDecisionAnswer => ({ outcome: "refused", message });
const DONE: CrewDecisionAnswer = { outcome: "done" };

const isWorker = (worker: string) => (row: Pick<CrewRow, "issue">) => {
	const named = rowWorker(row);
	return named !== null && sameWorker(named, worker);
};

/** A plan without one request, with no empty list left. */
function without({ adds = [], ...plan }: CrewPlanSaved, id: string): CrewPlanSaved {
	const kept = adds.filter(add => add.id !== id);
	return kept.length === 0 ? plan : { ...plan, adds: kept };
}

const queuedProblem = (saved: SavedDispatches, worker: string) => saved.queue.some(task => sameWorker(workerOfTask(task), worker)) ? `${worker} is queued already.` : null;

/** Why a task with no worker is in a plan already, or waits to be, or null. */
function planProblem({ approved, proposed, asks }: CrewPlanSaved, worker: string): string | null {
	if (approved?.rows.some(isWorker(worker))) return `${worker} is in the plan already.`;
	if (proposed?.rows.some(isWorker(worker))) return `${worker}: ${ADD_REQUEST_TEXT.proposed}`;
	return asks.some(ask => sameWorker(ask.worker, worker)) ? `${worker}: ${ADD_REQUEST_TEXT.asked}` : null;
}

const tooLong = (goal: string, rows: CrewRow[]) => new TextEncoder().encode(approvedPlanText({ goal, rows })).length > CREW_PLAN_BYTE_LIMIT;

const nextRowId = (rows: readonly CrewRow[]) => rows.reduce((most, row) => Math.max(most, row.id), 0) + 1;

export function createCrewAdds(parts: CrewAddParts) {
	/** The paths of the worktrees a worker has: Dispatch's, else the listed ones with its branch or issue. Null when they cannot be listed. */
	async function worktreesOf(repository: string, saved: SavedDispatches, worker: string): Promise<string[] | null> {
		const dispatched = saved.workers.filter(task => sameWorker(workerOfTask(task), worker)).map(task => task.worktree);
		if (dispatched.length > 0) return dispatched;
		const listed = await parts.find(repository).catch(() => null);
		if (listed === null) return null;
		const selector = parseWorker(worker)!;
		return listed.worktrees.filter(worktree => "name" in selector
			? worktree.branch === selector.name
			: (selector.tracker === null ? ["linear", "jira"] as const : [selector.tracker]).some(tracker => worktreeOfIssue([worktree], { tracker, key: selector.key }) !== undefined))
			.map(worktree => worktree.path);
	}

	/** The first of the worktrees whose worker can be added, or why the first cannot. */
	async function addableAt(repository: string, worktrees: readonly string[]): Promise<{ ok: true; path: string; worker: string } | { ok: false; reason: string }> {
		let why: string | null = null;
		for (const path of worktrees) {
			const judged = await parts.judge(repository, path);
			if (judged.ok) return { ok: true, path, worker: judged.value.worker };
			why ??= judged.why;
		}
		return no(why ?? NOT_ADDED.gone);
	}

	/** A request for a worker that runs already: it is added as it is, so nothing is picked for it. */
	async function runningRequest(repository: string, worktrees: readonly string[], worker: string, brief: string): Promise<Made> {
		const found = await addableAt(repository, worktrees);
		return found.ok ? { ok: true, value: { worker: found.worker, brief, agent: "", running: true } } : no(`${worker}: ${found.reason}`);
	}

	/** A request for a task with no worker, on the agent it would start on. */
	async function newRequest(repository: string, plan: CrewPlanSaved, worker: string, brief: string): Promise<Made> {
		const why = planProblem(plan, worker);
		if (why !== null) return no(why);
		if ((plan.approved?.rows.length ?? 0) >= CREW_ROW_LIMIT) return no(NOT_ADDED.full);
		const selector = parseWorker(worker)!;
		if (!("name" in selector) && selector.tracker === null) return no(`Write ${worker} as linear:${worker} or jira:${worker}.`);
		const written = "name" in selector ? worker : issueWorker(selector.tracker!, selector.key);
		return { ok: true, value: { worker: written, brief, ...await parts.startOf(repository) } };
	}

	/** Why a request's words are not taken, whatever the repository holds, or null. */
	function wordsProblem(worker: string, brief: string | undefined): string | null {
		const selector = parseWorker(worker);
		if (selector === null) return `${worker} is not a worker. Write GH-12, linear:ENG-12, jira:ENG-12 or worker:<name>.`;
		return ("name" in selector ? crewBranchProblem(selector.name) : null) ?? (brief === undefined ? null : briefProblem(brief));
	}

	async function requestFor(repository: string, plan: CrewPlanSaved, { worker, text }: AddCommand): Promise<Made> {
		const why = parts.elsewhere() ?? wordsProblem(worker, text);
		if (why !== null) return no(why);
		const saved = await parts.saved.read(repository);
		const queued = queuedProblem(saved, worker);
		if (queued !== null) return no(queued);
		const worktrees = await worktreesOf(repository, saved, worker);
		if (worktrees === null) return no(ADD_REQUEST_TEXT.unlisted);
		return worktrees.length > 0 ? runningRequest(repository, worktrees, worker, text ?? "") : newRequest(repository, plan, worker, text ?? "");
	}

	/** Why a request cannot wait beside the others, or null. One of the same session, or of one that ended, is replaced. */
	function waitProblem(adds: readonly CrewAddRequest[], earlier: CrewAddRequest | undefined, session: string): string | null {
		if (earlier === undefined) return adds.length >= CREW_ASK_LIMIT ? "Too many requests to add wait for the person already." : null;
		return earlier.session !== session && parts.has(earlier.session) ? `${earlier.worker} waits for the person's approval already, asked by ${earlier.from}.` : null;
	}

	/** Keep a session's `add` for the person, or answer why it is refused. Null while it waits. */
	async function ask({ session, repository }: { session: string; repository: string }, command: AddCommand): Promise<string | null> {
		const { id } = command;
		const plan = await parts.readPlan(repository);
		if (plan.adds?.some(add => add.id === id)) return null;
		if (await parts.orchestrator(repository) === null) return crewRefusalFile(id, ADD_REQUEST_TEXT.noOrchestrator);
		const made = await requestFor(repository, plan, command);
		if (!made.ok) return crewRefusalFile(id, made.reason);
		const earlier = plan.adds?.find(add => sameWorker(add.worker, made.value.worker));
		const why = waitProblem(plan.adds ?? [], earlier, session);
		if (why !== null) return crewRefusalFile(id, why);
		const asker = parts.terminals().find(each => each.id === session);
		const request: CrewAddRequest = { id, session, from: asker?.name ?? "A session", path: asker?.path ?? repository, ...made.value };
		await parts.change(repository, current => {
			const next = earlier === undefined ? current : withCrewReply(without(current, earlier.id), earlier, crewRefusalFile(earlier.id, ADD_REQUEST_TEXT.replaced), true);
			return { ...next, adds: [...next.adds ?? [], request] };
		});
		await parts.tell(repository);
		return null;
	}

	/** A plan with a request answered: gone, with the reply its session reads. */
	const answered = (plan: CrewPlanSaved, request: CrewAddRequest, decision: "approved" | "changed" | "rejected", text: string) =>
		withCrewReply(without(plan, request.id), request, crewReplyFile(request.id, { decision, text }), true);

	/** The card showed a task that now has a worker, or a worker that is gone: keep it as it is now, to be looked at again. */
	async function changedSince(repository: string, request: CrewAddRequest, running: boolean): Promise<CrewDecisionAnswer> {
		// Who it starts on is picked again, with none of the old one's model or fallback.
		const { running: _was, model: _model, effort: _effort, fallback: _fallback, ...asked } = request;
		const next: CrewAddRequest = running ? { ...asked, running: true } : { ...asked, ...await parts.startOf(repository) };
		await parts.change(repository, plan => ({ ...plan, adds: (plan.adds ?? []).map(add => add.id === request.id ? next : add) }));
		return refused(`${request.worker} ${running ? "has a worker" : "has no worker"} now. Look at the request again.`);
	}

	/** Add the running worker, and answer the asking session in the same write. */
	async function addWorker(repository: string, request: CrewAddRequest, worktrees: readonly string[], hold?: true): Promise<CrewDecisionAnswer> {
		const found = await addableAt(repository, worktrees);
		if (!found.ok) return refused(`${request.worker}: ${found.reason}`);
		return parts.addRunning(repository, found.path, request.brief, saved => {
			const plan = saved.crewPlan ?? noCrewPlan();
			if (tooLong(plan.approved?.goal ?? "", plan.approved?.rows ?? [])) return ADD_REQUEST_TEXT.long;
			return { ...saved, crewPlan: answered(plan, request, "approved", `${request.worker} is in the plan.`) };
		}, hold);
	}

	/** Why the task cannot start as the person has it, or the task. */
	async function startable(saved: SavedDispatches, request: CrewAddRequest, edited: Extract<AddAnswer, { running: false }>): Promise<{ ok: true; row: CrewRow } | { ok: false; reason: string }> {
		const plan = saved.crewPlan ?? noCrewPlan();
		const why = queuedProblem(saved, request.worker) ?? planProblem(plan, request.worker);
		if (why !== null) return no(why);
		const rows = plan.approved?.rows ?? [];
		const read = readRows([requestRow(request, edited, nextRowId(rows))]);
		if (!read.ok) return no(read.reason);
		const row = read.value[0]!;
		const problem = rowProblem(row, await parts.rules());
		if (problem !== null) return no(problem);
		if (rows.length >= CREW_ROW_LIMIT) return no(NOT_ADDED.full);
		return tooLong(plan.approved?.goal ?? "", [...rows, row]) ? no(ADD_REQUEST_TEXT.long) : { ok: true, row };
	}

	/** Put the task in the plan and in Dispatch's queue, and answer the asking session, in one write. */
	async function start(repository: string, saved: SavedDispatches, request: CrewAddRequest, edited: Extract<AddAnswer, { running: false }>): Promise<CrewDecisionAnswer> {
		const found = await startable(saved, request, edited);
		if (!found.ok) return refused(found.reason);
		const { row } = found;
		const task = rowTask(row)!;
		const changes = addChanges(request, row);
		const why = await parts.dispatch.delegate(repository, task, current => {
			const plan = withWorkerHandedOut(current.crewPlan ?? noCrewPlan(), task.delegated!);
			const approved = plan.approved ?? { id: parts.newId(), goal: "", rows: [] };
			const added = { ...row, id: nextRowId(approved.rows), delegatedBy: request.id };
			const next = { ...plan, approved: { ...approved, rows: [...approved.rows, added] } };
			const text = changes === "" ? `${request.worker} is in the plan and in Dispatch's queue.` : changes;
			return { ...current, crewPlan: answered(next, request, changes === "" ? "approved" : "changed", text) };
		});
		return why === null ? DONE : refused(why);
	}

	async function answer(repository: string, id: string, decision: AddAnswer): Promise<CrewDecisionAnswer> {
		const plan = await parts.readPlan(repository);
		const request = plan.adds?.find(add => add.id === id);
		if (request === undefined) return refused(ADD_REQUEST_TEXT.gone);
		if (!decision.approve) {
			await parts.change(repository, current => answered(current, request, "rejected", decision.reason));
			return DONE;
		}
		const saved = await parts.saved.read(repository);
		const worktrees = await worktreesOf(repository, saved, request.worker);
		if (worktrees === null) return refused(ADD_REQUEST_TEXT.unlisted);
		if (worktrees.length === 0 && decision.running) return changedSince(repository, request, false);
		if (worktrees.length > 0 && !decision.running) {
			// A worktree is a worker only when its agent can be added.
			const found = await addableAt(repository, worktrees);
			return found.ok ? changedSince(repository, request, true) : refused(`${request.worker}: ${found.reason}`);
		}
		return decision.running ? addWorker(repository, request, worktrees, decision.hold) : start(repository, saved, request, decision);
	}

	return { ask, answer };
}
