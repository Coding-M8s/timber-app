import { type AgentSetting, findAgent } from "./agent";
import { choiceOf } from "./agent-model";
import { type AgentSignInKinds, whyAgentMayNot } from "./agent-rules";
import type { AgentId } from "./agent-registry";
import { type CrewCommandRequest, type CrewQuestion, crewRefusalFile, crewReplyFile } from "./crew";
import {
	CREW_ASK_LIMIT, CREW_FAILED_KINDS, CREW_PLAN_BYTE_LIMIT, type CrewAsk, type CrewAskDecision, type CrewDecisionAnswer, type CrewEvent, type CrewPauseRequest, type CrewPlanSaved, type CrewPlanView, type CrewRow, type Delegation,
	type PlanTask, type ProposedPlan, type RowRules, type WorkerSelector,
	rowAgentProblem, approvedPlanText, crewBranchProblem, issueWorker, matchDelegation, noCrewPlan, parsePlanFile, parseWorker, readPlanDecision, readRows, rowProblem, rowTask, rowWorker, rowsChanged, sameWorker, keptLast, withCrewEvent, withCrewReply, withWorkerAgain,
} from "./crew-plan";
import { handedOutRow, whyOutsidePlan, workerOfTask } from "./crew-outside-plan";
import type { Role } from "./crews";
import { type DispatchFailure, type DispatchState, type DispatchTask, worktreeOfIssue } from "./dispatch";
import { type ProgramOf, savedCommand } from "./dispatch-offer";
import type { DispatchRunner, DispatchParts } from "./dispatch-runner";
import type { SavedDispatches } from "./dispatch-queue";
import { messageOf } from "./error-message";
import { type FollowUpSession, followUpTextProblem } from "./follow-up";
import type { FollowUpRunner } from "./follow-up-runner";
import type { IssueCreateFailureReason, IssueCreateRequest, IssueCreateResult } from "./issue-create";
import type { IssueTrackers } from "./issue-trackers";
import type { IssueTracker, Repository } from "./model";
import type { TerminalChange } from "./terminal";
import type { PlanReading } from "./plan-hold";
import type { PullRequest, PullRequestList } from "./pull-requests";
import { briefProblem } from "./quick-fix";
import { createTurns } from "./turns";

/**
 * What the orchestrator's commands and the person's decisions do (issue 1238).
 * `propose` puts a plan on the board; nothing is made or started until the
 * person approves it. `delegate` then queues a task through Dispatch
 * (./dispatch-runner.ts), and one outside the approved plan waits for the
 * person. `wait` and `status` are answered from what the board knows. The main
 * process and the mock engine run this same code over their own parts.
 *
 * Every change to one repository's plan takes its turn, so a second press or a
 * newer plan never lands while issues are being made. Pause alone does not
 * wait.
 */
export interface CrewPlanParts {
	saved: DispatchParts["saved"];
	dispatch: Pick<DispatchRunner, "delegate" | "read" | "resume">;
	includes(repository: string): Promise<boolean>;
	/** The repository as Timber lists it now, or null when it cannot be read. */
	find(repository: string): Promise<Repository | null>;
	/** Why another running copy of the app has the queue, or null when this one does. */
	elsewhere(): string | null;
	agents(): Promise<readonly AgentSetting[]>;
	programOf: ProgramOf;
	signInKinds(): Promise<AgentSignInKinds>;
	/** The agents with automatic follow-ups off. */
	followUpsOff(): Promise<readonly AgentId[]>;
	/** The repository's crew's implementer, or null. */
	implementer(repository: string): Promise<Role | null>;
	/** The name of the repository's default agent, or null when there is none. */
	defaultAgent(repository: string): Promise<string | null>;
	trackers(repository: string): Promise<IssueTrackers>;
	createIssue(repository: string, request: IssueCreateRequest): Promise<IssueCreateResult>;
	planFor(row: AgentSetting): Promise<PlanReading | null>;
	questions(): readonly CrewQuestion[];
	/** Where a `send` goes (issue 1239, ./follow-up-runner.ts). */
	followUps: Pick<FollowUpRunner, "fromOrchestrator">;
	/** The agents running in a worktree, the newest first. */
	sessions(worktree: string): FollowUpSession[];
	/** Whether an agent sleeps in the worktree. */
	asleep(repository: string, worktree: string): Promise<boolean>;
	/** Whether the app still holds a session, so a reply can reach it. */
	has(session: string): boolean;
	tell(view: CrewPlanView): void;
}

/** The session that sent a command: the orchestrator of its repository. */
interface Caller {
	session: string;
	repository: string;
}

export interface CrewPlanRunner {
	/** Act on one of the orchestrator's commands: the reply file's text, or null while there is none yet. */
	command(caller: Caller, request: CrewCommandRequest): Promise<string | null>;
	/** The requests the orchestrator's folder holds now: a `wait` that is gone has delivered its event. */
	present(caller: Caller, ids: ReadonlySet<string>): void;
	/** A repository's plan, or null for a repository not in the list. */
	read(repository: string): Promise<CrewPlanView | null>;
	/**
	 * `whyNot` is asked once the decision's turn comes, and again before each
	 * issue it creates: its reason stops it there (a phone removed meanwhile).
	 */
	decide(decision: unknown, whyNot?: () => string | null): Promise<CrewDecisionAnswer>;
	decideAsk(decision: CrewAskDecision, whyNot?: () => string | null): Promise<CrewDecisionAnswer>;
	pause(request: CrewPauseRequest): Promise<CrewDecisionAnswer>;
	/** Hear where Dispatch stands, for what `wait` tells. */
	dispatchTold(state: DispatchState): void;
	/** Hear every change of a session: a plan whose orchestrator ended says that no decision reaches it. */
	terminalChanged(change: TerminalChange): void;
	pullRequestsRead(repository: string, list: PullRequestList): void;
}

const refused = (message: string): CrewDecisionAnswer => ({ outcome: "refused", message });
const DONE: CrewDecisionAnswer = { outcome: "done" };
const NOT_LISTED = "That repository is not in this app's list.";
const PLAN_CHANGED = "The plan changed. Look at it again before you decide.";
/** The tracker's answers that say it made no issue. After any other the issue may exist. */
const NOTHING_MADE: readonly IssueCreateFailureReason[] = ["refused", "sign-in-needed", "not-configured", "not-found", "forbidden"];

type SendRequest = Extract<CrewCommandRequest, { command: "send" }>;

/** A request's worker as the app writes it. */
type DelegateRequest = Extract<CrewCommandRequest, { command: "delegate" }>;

const written = (selector: WorkerSelector, tracker: "linear" | "jira" | "github") => "name" in selector ? `worker:${selector.name}` : issueWorker(selector.tracker ?? tracker, selector.key);

const failureText = (failure: DispatchFailure) => {
	if (failure.kind === "closed") return "The issue was closed before it started.";
	if (failure.kind === "linked") return "It has a worktree already, so nothing was started.";
	return failure.message;
};

const accepted = (id: string) => crewReplyFile(id, {});
const usedRows = (rows: readonly CrewRow[], id: number, request: string) => rows.map(row => row.id === id ? { ...row, delegatedBy: request } : row);

/** The task an outside-plan `delegate` comes to. */
function askTask({ worker, brief, agent, ...ask }: CrewAsk): DispatchTask | null {
	const selector = parseWorker(worker);
	if (selector === null) return null;
	const shared = { agent, workflow: null, brief, delegated: worker, ...choiceOf(ask) };
	if ("name" in selector) return { branch: selector.name, ...shared };
	return selector.tracker === null ? null : { tracker: selector.tracker, key: selector.key, ...shared };
}

export function createCrewPlanRunner(parts: CrewPlanParts): CrewPlanRunner {
	const turn = createTurns();
	const deciding = new Set<string>();
	const pulls = new Map<string, Map<string, PullRequest>>();

	const planOf = (saved: SavedDispatches) => saved.crewPlan ?? noCrewPlan();
	const readPlan = async (repository: string) => planOf(await parts.saved.read(repository));
	const change = (repository: string, next: (plan: CrewPlanSaved) => CrewPlanSaved) =>
		parts.saved.change(repository, saved => ({ ...saved, crewPlan: next(planOf(saved)) }));

	async function viewOf(repository: string): Promise<CrewPlanView> {
		const { proposed, approved, asks, paused } = await readPlan(repository);
		return structuredClone({
			repository, paused: paused === true, deciding: deciding.has(repository),
			proposed: proposed === undefined ? null : { ...proposed, heard: parts.has(proposed.session) },
			approved: approved ?? null, asks,
		});
	}

	/** The session of each repository's proposed plan, as last told. */
	const proposers = new Map<string, string>();

	async function tell(repository: string): Promise<void> {
		if (!await parts.includes(repository)) return;
		const view = await viewOf(repository);
		if (view.proposed === null) proposers.delete(repository);
		else proposers.set(repository, view.proposed.session);
		parts.tell(view);
	}

	const rules = async (): Promise<RowRules> => {
		const [agents, kinds] = await Promise.all([parts.agents(), parts.signInKinds()]);
		return { agents, kinds, programOf: parts.programOf };
	};

	/** The agent a task starts on when none is named: the crew's implementer while it is saved, else the default agent. */
	async function fallback(repository: string, agents: readonly AgentSetting[]): Promise<Pick<CrewRow, "agent" | "model" | "effort">> {
		const role = await parts.implementer(repository);
		if (role !== null && findAgent(agents, role.agent) !== null) return { agent: role.agent, ...choiceOf(role) };
		return { agent: await parts.defaultAgent(repository) ?? "" };
	}

	/** The rows of a plan file, each with the agent and the tracker it starts on filled in. */
	async function rowsOf(repository: string, tasks: readonly PlanTask[]): Promise<CrewRow[]> {
		const unfilled = tasks.some(({ issue }) => issue.kind === "new" && issue.tracker === null);
		const [agents, trackers] = await Promise.all([parts.agents(), unfilled ? parts.trackers(repository).catch(() => null) : null]);
		const usual = await fallback(repository, agents);
		const tracker = trackers?.ok ? trackers.defaultTracker : null;
		return tasks.map(({ agent, model, effort, issue, title, brief }, at) => ({
			id: at + 1, title, brief,
			issue: issue.kind === "new" && issue.tracker === null ? { ...issue, tracker } : issue,
			...(agent === undefined ? { ...usual, ...choiceOf({ model: model ?? usual.model, effort: effort ?? usual.effort }) } : { agent, ...choiceOf({ model, effort }) }),
		}));
	}

	async function propose(caller: Caller, id: string, text: string): Promise<string | null> {
		const plan = await readPlan(caller.repository);
		if (plan.proposed?.id === id) return null;
		const no = (reason: string) => crewRefusalFile(id, reason);
		const other = parts.elsewhere();
		if (other !== null) return no(other);
		const read = parsePlanFile(text);
		if (!read.ok) return no(read.reason);
		const rows = await rowsOf(caller.repository, read.value.tasks);
		const proposed: ProposedPlan = { id, session: caller.session, goal: read.value.goal, rows, revision: 0 };
		await change(caller.repository, saved => {
			const old = saved.proposed;
			const next = old === undefined ? saved : withCrewReply(saved, old, crewRefusalFile(old.id, "A newer plan replaced this one."));
			return { ...next, proposed };
		});
		await tell(caller.repository);
		return null;
	}

	/** Whether a worker is queued, running, or has its worktree already. */
	async function busy(repository: string, worker: string): Promise<string | null> {
		const [saved, listed] = await Promise.all([parts.saved.read(repository), parts.find(repository).catch(() => null)]);
		if (saved.queue.some(task => sameWorker(workerOfTask(task), worker))) return `${worker} is queued already.`;
		if (saved.workers.some(task => sameWorker(workerOfTask(task), worker))) return `${worker} has a worker already. Ask the person.`;
		const selector = parseWorker(worker);
		if (selector === null || listed === null) return null;
		const has = "name" in selector
			? listed.worktrees.some(worktree => worktree.branch === selector.name)
			: (selector.tracker === null ? ["linear", "jira"] as const : [selector.tracker]).some(tracker => worktreeOfIssue(listed.worktrees, { tracker, key: selector.key }) !== undefined);
		return has ? `${worker} has a worktree already.` : null;
	}

	/** The tracker an outside-plan worker's issue is in, or null when its bare key does not say. */
	function askedTracker(selector: WorkerSelector, row: CrewRow | null): IssueTracker | null {
		if ("name" in selector) return "github";
		return selector.tracker ?? (row?.issue.kind === "use" && row.issue.tracker !== "github" ? row.issue.tracker : null);
	}

	/** The agent, model and effort asked for, and those of the usual start where they are not. Another agent takes none of the usual one's. */
	function startOn(asked: Delegation, usual: { agent: string; model?: string; effort?: string }) {
		const agent = asked.agent ?? usual.agent;
		const same = agent === usual.agent;
		return { agent, ...choiceOf({ model: asked.model ?? (same ? usual.model : undefined), effort: same ? usual.effort : undefined }) };
	}

	/** Who an outside-plan task would start on, or why it cannot be asked for. */
	async function askFor(repository: string, asked: Delegation, row: CrewRow | null, from: RowRules): Promise<{ ok: true; ask: Omit<CrewAsk, "id" | "session" | "reason"> } | { ok: false; reason: string }> {
		const selector = parseWorker(asked.worker)!;
		const tracker = askedTracker(selector, row);
		if (tracker === null) return { ok: false, reason: `Write ${asked.worker} as linear:${asked.worker} or jira:${asked.worker}.` };
		const badName = "name" in selector ? crewBranchProblem(selector.name) : null;
		if (badName !== null) return { ok: false, reason: badName };
		const start = startOn(asked, row ?? await fallback(repository, from.agents));
		const problem = rowAgentProblem(start, from);
		return problem === null ? { ok: true, ask: { worker: written(selector, tracker), brief: asked.brief, ...start } } : { ok: false, reason: problem };
	}

	/** Why a `delegate` is refused whatever the plan says, or null. */
	async function whyNotDelegated(repository: string, { worker, role, text }: DelegateRequest): Promise<string | null> {
		const other = parts.elsewhere();
		if (other !== null) return other;
		if (parseWorker(worker) === null) return `${worker} is not a worker. Write GH-12, linear:ENG-12, jira:ENG-12 or worker:<name>.`;
		if (role !== undefined && role !== "implementer") return "Only the implementer role can be handed work.";
		return briefProblem(text) ?? await busy(repository, worker);
	}

	/** Put an approved task in Dispatch's queue, noting on its row that it was handed out. */
	async function handOut({ repository, session }: Caller, id: string, row: CrewRow, from: RowRules): Promise<string> {
		const no = (reason: string) => crewRefusalFile(id, reason);
		const problem = rowAgentProblem(row, from);
		if (problem !== null) return no(problem);
		const task = rowTask(row)!;
		const why = await parts.dispatch.delegate(repository, task, saved => {
			const current = withWorkerAgain(planOf(saved), task.delegated!);
			const approved = current.approved === undefined ? undefined : { ...current.approved, rows: usedRows(current.approved.rows, row.id, id) };
			return { ...saved, crewPlan: withCrewReply({ ...current, ...(approved === undefined ? {} : { approved }) }, { id, session }, accepted(id)) };
		});
		if (why !== null) return no(why);
		await tell(repository);
		return accepted(id);
	}

	/** Keep a task outside the plan for the person to decide. */
	async function askPerson(caller: Caller, id: string, asked: Delegation, row: CrewRow | null, reason: string, from: RowRules): Promise<string | null> {
		const made = await askFor(caller.repository, asked, row, from);
		if (!made.ok) return crewRefusalFile(id, made.reason);
		await change(caller.repository, saved => ({ ...saved, asks: [...saved.asks, { id, session: caller.session, reason, ...made.ask }] }));
		await tell(caller.repository);
		return null;
	}

	const delegationOf = ({ worker, text: brief, role, agent, model }: DelegateRequest): Delegation =>
		({ worker, brief, ...(role === undefined ? {} : { role }), ...(agent === undefined ? {} : { agent }), ...(model === undefined ? {} : { model }) });

	async function delegate(caller: Caller, request: DelegateRequest): Promise<string | null> {
		const { id } = request;
		const { repository } = caller;
		const plan = await readPlan(repository);
		// The app quit between queuing it and writing the reply.
		if (plan.approved?.rows.some(row => row.delegatedBy === id)) return accepted(id);
		if (plan.asks.some(ask => ask.id === id)) return null;
		const refusal = await whyNotDelegated(repository, request);
		if (refusal !== null) return crewRefusalFile(id, refusal);
		const asked = delegationOf(request);
		const { row, outside } = matchDelegation(plan.approved, asked);
		const from = await rules();
		if (outside === null) return handOut(caller, id, row!, from);
		if (plan.asks.length >= CREW_ASK_LIMIT) return crewRefusalFile(id, "Too many tasks outside the plan wait for the person already.");
		return askPerson(caller, id, asked, row, outside, from);
	}

	/** The worktree of a worker: Dispatch's, else a listed one with its issue or branch. Never the primary checkout, where the orchestrator itself runs. */
	async function worktreeOf(repository: string, worker: string): Promise<string | null> {
		const [saved, listed] = await Promise.all([parts.saved.read(repository), parts.find(repository).catch(() => null)]);
		const dispatched = saved.workers.find(task => sameWorker(workerOfTask(task), worker));
		if (dispatched !== undefined) return dispatched.worktree;
		const selector = parseWorker(worker)!;
		const found = (listed?.worktrees ?? []).find(worktree => "name" in selector
			? worktree.branch === selector.name
			: (selector.tracker === null ? ["linear", "jira"] as const : [selector.tracker]).some(tracker => worktreeOfIssue([worktree], { tracker, key: selector.key }) !== undefined));
		return found === undefined || found.path === repository ? null : found.path;
	}

	/** Why a `send` is refused whatever the worker does, or null. */
	function whyNotSend({ worker, text, questionId }: SendRequest): string | null {
		const other = parts.elsewhere();
		if (other !== null) return other;
		if (questionId !== undefined) return "This app does not take the orchestrator's answers yet. The person answers on the card.";
		if (parseWorker(worker) === null) return `${worker} is not a worker. Write GH-12, linear:ENG-12, jira:ENG-12 or worker:<name>.`;
		return followUpTextProblem(text);
	}

	/** Where a `send` goes, or why it goes nowhere. */
	async function sendTarget(repository: string, { worker }: SendRequest): Promise<{ worktree: string; agent: string | null } | { reason: string }> {
		const saved = await parts.saved.read(repository);
		if (saved.queue.some(task => sameWorker(workerOfTask(task), worker))) return { reason: `${worker} has not started yet. Send it once it runs.` };
		const worktree = await worktreeOf(repository, worker);
		if (worktree === null) return { reason: `${worker} has no worker here.` };
		const sessions = parts.sessions(worktree);
		if (sessions.length === 0 && !await parts.asleep(repository, worktree)) return { reason: `${worker}'s agent has ended. Ask the person to start it again, then send.` };
		// Where two agents run there, the plan's is the one meant.
		const planned = handedOutRow(saved, worktree)?.agent;
		return { worktree, agent: (sessions.find(each => each.name === planned) ?? sessions[0])?.name ?? null };
	}

	/** Queue a follow-up. Inside the approved plan it is accepted at once; outside it, the reply waits for the person. */
	async function send(caller: Caller, request: SendRequest): Promise<string | null> {
		const { id, text } = request;
		const { repository, session } = caller;
		const saved = await parts.saved.read(repository);
		if (saved.followUps?.some(entry => entry.id === id)) return null;
		const no = (reason: string) => crewRefusalFile(id, reason);
		const refusal = whyNotSend(request);
		if (refusal !== null) return no(refusal);
		const target = await sendTarget(repository, request);
		if ("reason" in target) return no(target.reason);
		const why = whyOutsidePlan(saved, target.worktree, target.agent) ?? await whyFollowUpNeedsPress(target.agent);
		const failed = await parts.followUps.fromOrchestrator(repository, { id, session, worktree: target.worktree, agent: target.agent, text, why });
		if (failed !== null) return no(failed);
		return why === null ? accepted(id) : null;
	}

	/** Why the provider rules keep a follow-up to this agent from going by itself, or null. */
	async function whyFollowUpNeedsPress(name: string | null): Promise<string | null> {
		const [agents, kinds, off] = await Promise.all([parts.agents(), parts.signInKinds(), parts.followUpsOff()]);
		const setting = name === null ? null : findAgent(agents, name);
		// One with no saved agent is judged when it is typed, by the program that runs.
		if (setting === null) return null;
		const command = savedCommand(setting);
		const agent = command === null ? null : parts.programOf(command.executable, command.arguments, command.chosen ?? null);
		return whyAgentMayNot({ agent, name: setting.name, act: "follow-up", by: "app", inApprovedPlan: true }, { agentSignInKinds: kinds, agentFollowUpsOff: off });
	}

	const eventReply = (id: string, event: CrewEvent) => crewReplyFile(id, { event });

	async function waitFor(caller: Caller, id: string): Promise<string | null> {
		const { events, sent } = await readPlan(caller.repository);
		if (events.length === 0) return null;
		// One event waits for one `wait` at a time, unless the session that got it ended without reading it.
		if (sent !== undefined && sent.id !== id && parts.has(sent.session)) return null;
		await change(caller.repository, plan => ({ ...plan, sent: { session: caller.session, id } }));
		return eventReply(id, events[0]!);
	}

	/** The share used of the fullest limit of each agent in use. */
	async function limitsOf(names: readonly string[]) {
		const agents = await parts.agents();
		const read = await Promise.all([...new Set(names)].map(async name => {
			const setting = findAgent(agents, name);
			const plan = setting === null ? null : await parts.planFor(setting).catch(() => null);
			if (plan?.reading.state !== "read" || plan.reading.windows.length === 0) return [];
			const fullest = plan.reading.windows.reduce((one, other) => other.percentUsed > one.percentUsed ? other : one);
			return [{ agent: name, usedPercent: fullest.percentUsed, resetsAt: fullest.resetsAt }];
		}));
		return read.flat();
	}

	/** What `timber crew status --json` prints: the contract's five lists, then what is approved and whether it is paused. */
	async function statusOf(repository: string) {
		const [state, plan, listed] = await Promise.all([parts.dispatch.read(repository), readPlan(repository), parts.find(repository).catch(() => null)]);
		const questions = parts.questions().filter(question => question.repository === repository);
		const list = pulls.get(repository);
		const workers = (state?.workers ?? []).flatMap(task => {
			const worker = workerOfTask(task);
			// A person's quick fix on a branch Timber's commands cannot name is left out.
			if (parseWorker(worker) === null) return [];
			const tree = listed?.worktrees.find(worktree => worktree.path === task.worktree);
			const question = questions.find(each => each.worktree === tree?.id);
			const failed = state!.failures.some(failure => "worktree" in failure && failure.worktree === task.worktree && CREW_FAILED_KINDS.includes(failure.kind));
			const at = question !== undefined ? "waiting" : failed ? "failed" : task.place === undefined ? "finished" : "running";
			return [{ worker, state: at, role: task.delegated === undefined ? null : "implementer", agent: task.agent, model: task.model ?? null, questionId: question?.id ?? null, pull: list?.get(task.worktree) }];
		});
		const queued = (state?.queue ?? []).flatMap(task => parseWorker(workerOfTask(task)) === null ? [] : [task]);
		const waiting = queued.map(task => ({ worker: workerOfTask(task), state: "queued", role: task.delegated === undefined ? null : "implementer", agent: task.agent, model: task.model ?? null, questionId: null }));
		const found = workers.flatMap(({ worker, pull }) => pull === undefined ? [] : [{ worker, pull }]);
		const approved = plan.approved?.rows ?? [];
		return {
			schemaVersion: 1,
			workers: [...workers.map(({ pull: _pull, ...worker }) => worker), ...waiting],
			queue: queued.map(task => ({ worker: workerOfTask(task) })),
			pullRequests: found.map(({ worker, pull }) => ({ worker, number: pull.number, url: pull.url, state: pull.state })),
			checks: found.flatMap(({ worker, pull }) => {
				const { summary } = pull.checks;
				return summary === "none" ? [] : [{ worker, state: summary === "passing" ? "passed" : summary === "failing" ? "failed" : "pending" }];
			}),
			limits: await limitsOf([...approved.map(row => row.agent), ...[...workers, ...waiting].flatMap(worker => worker.agent ?? [])]),
			// With the briefs, so an orchestrator started later can hand the tasks out.
			plan: approved.map(row => ({ worker: rowWorker(row), title: row.title, brief: row.brief, agent: row.agent, handedOut: row.delegatedBy !== undefined })),
			paused: plan.paused === true,
		};
	}

	async function act(caller: Caller, request: CrewCommandRequest): Promise<string | null> {
		const stored = (await readPlan(caller.repository)).replies.find(each => each.id === request.id);
		if (stored !== undefined) return stored.text;
		if (request.command === "propose") return propose(caller, request.id, request.text);
		if (request.command === "delegate") return delegate(caller, request);
		if (request.command === "send") return send(caller, request);
		if (request.command === "wait") return waitFor(caller, request.id);
		return crewReplyFile(request.id, { status: await statusOf(caller.repository) });
	}

	/** Make the issues of the rows that ask for one, saving after each step, so none is made twice. Answers why it stopped, or null. */
	async function makeIssues(repository: string, planId: string, rows: CrewRow[], whyNot: () => string | null): Promise<string | null> {
		const save = () => change(repository, plan => plan.proposed?.id === planId ? { ...plan, proposed: { ...plan.proposed, rows: structuredClone(rows), revision: plan.proposed.revision + 1 } } : plan);
		for (const [at, row] of rows.entries()) {
			if (row.issue.kind !== "new") continue;
			const { tracker, title, body } = row.issue;
			const stop = whyNot();
			if (stop !== null) return stop;
			rows[at] = { ...row, unsure: "The app stopped while it made this issue, so it may exist. Look in the tracker before you create it again." };
			await save();
			const result = await parts.createIssue(repository, { tracker, title, body }).catch((error: unknown): IssueCreateResult => ({ outcome: "failed", reason: "stopped", message: messageOf(error) }));
			const made = madeRow(row, result);
			rows[at] = made.row;
			await save();
			if (made.why !== null) return made.why;
		}
		return null;
	}

	/** A row after its issue was asked for, and why the approval stops there, or null. */
	function madeRow(row: CrewRow, result: IssueCreateResult): { row: CrewRow; why: string | null } {
		if (row.issue.kind !== "new") return { row, why: null };
		const { title, tracker } = row.issue;
		if (result.outcome === "created") return { row: { ...row, issue: { kind: "use", tracker: tracker!, key: result.key } }, why: null };
		if (result.outcome === "unsupported") return { row, why: "This Timber cannot create issues. Nothing was approved." };
		if (NOTHING_MADE.includes(result.reason)) return { row, why: `${title}: no issue was made. ${result.message} The plan is not approved yet.` };
		return { row: { ...row, unsure: `${result.message} Look in the tracker before you create it again.` }, why: `${title}: the issue was not confirmed. ${result.message} The plan is not approved yet.` };
	}

	/** Why the rows sent cannot be approved, or null with them read. */
	async function approvable(proposed: ProposedPlan, sent: unknown): Promise<{ ok: true; rows: CrewRow[] } | { ok: false; reason: string }> {
		const read = readRows(sent);
		if (!read.ok) return { ok: false, reason: read.reason };
		const from = await rules();
		for (const row of read.value) {
			const problem = rowProblem(row, from);
			if (problem !== null) return { ok: false, reason: `${row.title}: ${problem}` };
		}
		// Said before anything is made: the orchestrator could not read a longer one.
		const reply = crewReplyFile(proposed.id, { decision: "changed", text: approvedPlanText({ goal: proposed.goal, rows: read.value }) });
		if (new TextEncoder().encode(reply).length > CREW_PLAN_BYTE_LIMIT) return { ok: false, reason: "The plan is too long to send back to the orchestrator. Shorten the briefs." };
		return { ok: true, rows: read.value };
	}

	async function approve(proposed: ProposedPlan, repository: string, sent: unknown, whyNot: () => string | null): Promise<CrewDecisionAnswer> {
		const read = await approvable(proposed, sent);
		if (!read.ok) return refused(read.reason);
		const { rows } = read;
		const changed = proposed.changed === true || rowsChanged(proposed.rows, rows);
		const made = rows.some(row => row.issue.kind === "new");
		const next: ProposedPlan = { ...proposed, rows: structuredClone(rows), revision: proposed.revision + 1, ...(changed ? { changed: true as const } : {}) };
		await change(repository, plan => ({ ...plan, proposed: next }));
		await tell(repository);
		const why = await makeIssues(repository, proposed.id, rows, whyNot);
		if (why !== null) return refused(why);
		const approved = { id: proposed.id, goal: proposed.goal, rows };
		const text = crewReplyFile(proposed.id, { decision: changed || made ? "changed" : "approved", text: approvedPlanText(approved) });
		await change(repository, plan => {
			const { proposed: _done, ...rest } = plan;
			return withCrewReply({ ...rest, approved }, proposed, text);
		});
		return DONE;
	}

	async function decideNow(decision: NonNullable<ReturnType<typeof readPlanDecision>>, whyNot: () => string | null): Promise<CrewDecisionAnswer> {
		const { repository, planId } = decision;
		const other = parts.elsewhere();
		if (other !== null) return refused(other);
		const plan = await readPlan(repository);
		if (decision.decision === "clear") {
			if (plan.approved?.id !== planId) return refused(PLAN_CHANGED);
			// An event on its way goes with the rest, so its `wait` cannot take a newer one with it.
			await change(repository, ({ approved: _cleared, sent: _sent, ...rest }) => ({ ...rest, events: [] }));
			return DONE;
		}
		const { proposed } = plan;
		if (proposed?.id !== planId || proposed.revision !== decision.revision) return refused(PLAN_CHANGED);
		if (decision.decision === "approve") return approve(proposed, repository, decision.rows, whyNot);
		const text = crewReplyFile(planId, { decision: "rejected", text: decision.comment });
		await change(repository, ({ proposed: _done, ...rest }) => withCrewReply(rest, proposed, text));
		return DONE;
	}

	async function answerAsk({ repository, id, approve: yes }: CrewAskDecision): Promise<CrewDecisionAnswer> {
		const plan = await readPlan(repository);
		const ask = plan.asks.find(each => each.id === id);
		if (ask === undefined) return refused("This request is gone.");
		const settled = (current: CrewPlanSaved, text: string) => withCrewReply({ ...current, asks: current.asks.filter(each => each.id !== id) }, ask, text);
		if (!yes) {
			await change(repository, current => settled(current, crewRefusalFile(id, "The person refused it.")));
			return DONE;
		}
		const why = parts.elsewhere() ?? await busy(repository, ask.worker) ?? rowAgentProblem(ask, await rules());
		if (why !== null) return refused(why);
		const task = askTask(ask);
		if (task === null) return refused("The request cannot be read.");
		const failed = await parts.dispatch.delegate(repository, task, saved => {
			const current = withWorkerAgain(planOf(saved), ask.worker);
			const row = current.approved?.rows.find(each => rowWorker(each) !== null && sameWorker(rowWorker(each)!, ask.worker));
			const approved = row === undefined ? undefined : { ...current.approved!, rows: usedRows(current.approved!.rows, row.id, id) };
			return { ...saved, crewPlan: settled({ ...current, ...(approved === undefined ? {} : { approved }) }, accepted(id)) };
		});
		return failed === null ? DONE : refused(failed);
	}

	/** Run a decision of the person's in its turn, and tell where the plan stands after it. */
	async function decided(repository: string, run: () => Promise<CrewDecisionAnswer>, whyNot: () => string | null): Promise<CrewDecisionAnswer> {
		if (!await parts.includes(repository)) return refused(NOT_LISTED);
		return turn(repository, async () => {
			// Asked here, since the turn may have waited behind an approval that was making issues.
			const stop = whyNot();
			if (stop !== null) return refused(stop);
			deciding.add(repository);
			try {
				return await run();
			} catch (error) {
				return refused(`The plan could not be saved (${messageOf(error)}).`);
			} finally {
				deciding.delete(repository);
				await tell(repository).catch(() => {});
			}
		});
	}

	/** The workers Dispatch says did not start. */
	function heardFailures(plan: CrewPlanSaved, failures: DispatchState["failures"]): CrewPlanSaved {
		return failures.reduce((next, failure) => {
			const worker = failure.delegated;
			return worker === undefined || !CREW_FAILED_KINDS.includes(failure.kind) || next.reported.includes(worker) ? next : withCrewEvent(next, { type: "failed", worker, text: failureText(failure) });
		}, plan);
	}

	function finishedText(repository: string, worktree: string): string {
		const pull = pulls.get(repository)?.get(worktree);
		return pull === undefined ? "Its agent ended, or it has a pull request." : `Pull request #${pull.number} is ${pull.state}: ${pull.url}`;
	}

	/** One worker: noted while it starts or runs, and told of once it gave its place back. */
	function heardWorker(plan: CrewPlanSaved, repository: string, { delegated: worker, place, worktree }: DispatchState["workers"][number]): CrewPlanSaved {
		if (worker === undefined || plan.reported.includes(worker)) return plan;
		if (place !== undefined) return plan.running.includes(worker) ? plan : { ...plan, running: keptLast(plan.running, worker) };
		return plan.running.includes(worker) ? withCrewEvent(plan, { type: "finished", worker, text: finishedText(repository, worktree) }) : plan;
	}

	/** Add the events Dispatch's state tells of the plan's workers. */
	const heard = (plan: CrewPlanSaved, { repository, failures, workers }: DispatchState): CrewPlanSaved =>
		workers.reduce((next, worker) => heardWorker(next, repository, worker), heardFailures(plan, failures));

	/** A request gone from its folder was received: its reply is forgotten, and a `wait`'s event is delivered. */
	async function forgetReceived(caller: Caller, ids: ReadonlySet<string>): Promise<void> {
		const gone = ({ replies, sent }: CrewPlanSaved) => ({
			delivered: sent !== undefined && sent.session === caller.session && !ids.has(sent.id),
			// Another session's folder never holds these ids, and says nothing of them.
			replies: replies.filter(each => each.session !== caller.session || ids.has(each.id)),
		});
		const now = await readPlan(caller.repository);
		if (!gone(now).delivered && gone(now).replies.length === now.replies.length) return;
		await change(caller.repository, plan => {
			const { delivered, replies } = gone(plan);
			if (!delivered) return { ...plan, replies };
			const { sent: _sent, ...rest } = plan;
			return { ...rest, replies, events: rest.events.slice(1) };
		});
	}

	return {
		command: (caller, request) => request.command === "status" ? act(caller, request) : turn(caller.repository, () => act(caller, request)),
		present(caller, ids) {
			void forgetReceived(caller, ids).catch(() => {
				// The next beat looks again.
			});
		},
		read: async repository => await parts.includes(repository) ? viewOf(repository) : null,
		async decide(asked, whyNot = () => null) {
			const decision = readPlanDecision(asked);
			return decision === null ? refused("The request names no decision this app knows.") : decided(decision.repository, () => decideNow(decision, whyNot), whyNot);
		},
		decideAsk: (decision, whyNot = () => null) => decided(decision.repository, () => answerAsk(decision), whyNot),
		async pause({ repository, paused }) {
			if (!await parts.includes(repository)) return refused(NOT_LISTED);
			// The copy that has the queue would go on starting workers.
			const other = parts.elsewhere();
			if (other !== null) return refused(other);
			try {
				await change(repository, ({ paused: _was, ...plan }) => paused ? { ...plan, paused: true } : plan);
			} catch (error) {
				return refused(`The plan could not be saved (${messageOf(error)}).`);
			}
			parts.dispatch.resume(false);
			await tell(repository);
			return DONE;
		},
		dispatchTold(state) {
			if (!state.failures.some(failure => failure.delegated !== undefined) && !state.workers.some(worker => worker.delegated !== undefined)) return;
			void readPlan(state.repository).then(plan => {
				if (JSON.stringify(heard(plan, state)) === JSON.stringify(plan)) return;
				return change(state.repository, current => heard(current, state));
			}).catch(() => {
				// The next change of Dispatch tells the same again.
			});
		},
		terminalChanged({ id, session }) {
			if (session?.state.kind === "running") return;
			for (const [repository, proposer] of proposers) if (proposer === id) void tell(repository).catch(() => {});
		},
		pullRequestsRead(repository, list) {
			if (!list.ok) return;
			const found = list.worktrees.flatMap(entry => entry.outcome === "found" ? [[entry.path, entry.pullRequest] as const] : []);
			pulls.set(repository, new Map(found));
		},
	};
}
