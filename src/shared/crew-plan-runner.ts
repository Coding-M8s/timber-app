import { type CrewMergeRequest, mergeView, readCrewMergeRequest, withPlanMerge, withWorkerMerge } from "./crew-merge";
import { type AgentSetting, findAgent } from "./agent";
import type { ArenaList } from "./arenas";
import { createCrewAdds } from "./crew-add-runner";
import { type Addable, type AddJudgment, type Adding, NOT_ADDED, addedWorkers, judgeAdd, keepingAdded, readCrewWorkersRequest, withAdded, withoutAdded } from "./crew-added";
import { reviewPlanNote, reviewerCommand, snapshotOf, whyNoReviewer } from "./review-loop";
import { choiceOf } from "./agent-model";
import { type AgentSignInKinds, whyAgentMayNot } from "./agent-rules";
import type { AgentId } from "./agent-registry";
import { MOVED_ORCHESTRATOR, type Waiting, whyNotCommanding } from "./orchestrator";
import { planUnderWay } from "./plan-standing";
import { CREW_OFF, CREW_RECORD_LIMIT, type CrewAnswerRequest, type CrewAnswerResult, type CrewAnswerer, type CrewCommandRequest, type CrewQuestion, type CrewQuestionJudgment, answeredAlready, crewRefusalFile, crewReplyFile, waitingReason } from "./crew";
import { type CrewAnswerers, PASS_WORDS, readAnswer, whyOrchestratorMayNotAnswer } from "./crew-answers";
import {
	CREW_ASK_LIMIT, CREW_PLAN_BYTE_LIMIT, CREW_ROW_LIMIT, NO_RESULT, PLAN_CHANGED, type CrewAsk, type CrewAskDecision, type CrewDecisionAnswer, type CrewEvent, type CrewPauseRequest, type CrewPlanSaved, type CrewPlanView, type CrewResult, type CrewRow, type Delegation,
	type HandedOnPlan, type PlanTask, type ProposedPlan, type RowRules, type WorkerPull, type WorkerSelector,
	OUTSIDE_PLAN, rowAgentProblem, approvedPlanText, crewBranchProblem, issueWorker, matchDelegation, noCrewPlan, parsePlanFile, parseWorker, readPlanDecision, readRows, rowProblem, rowTask, rowWorker, planFileOf, rowsChanged, sameWorker, keptLast, withCrewReply, eachWorkerOnce, namesWorker, requestOf, samePlanTasks,
} from "./crew-plan";
import { isRunning, toldOf, withEventGiven, withEventReceived, withNewsCleared, withPlaceHeld, withPullNews, withQuestionUntold, withWorkerEnded, withWorkerHandedOut } from "./crew-news";
import { meantNames, whyMessageOutsidePlan, workerOfTask } from "./crew-outside-plan";
import { isOpen as isOpenPull } from "./check-return";
import { fallbackProblem, takenOverBy } from "./worker-limit";
import type { CrewRole, Role } from "./crews";
import { CREW_FAILED_KINDS, type DispatchFailure, type DispatchState, type DispatchTask, type DispatchedWorker, workerAnswer, worktreeOfIssue } from "./dispatch";
import { type ProgramOf, savedCommand } from "./dispatch-offer";
import { type DispatchClock, type DispatchParts, type DispatchRunner, SYSTEM_CLOCK } from "./dispatch-runner";
import type { SavedDispatches } from "./dispatch-queue";
import { messageOf } from "./error-message";
import { type FollowUpSession, SEND_WORDS, followUpTextProblem, reasonForOrchestrator } from "./follow-up";
import type { FollowUpRunner } from "./follow-up-runner";
import type { IssueCreateFailureReason, IssueCreateRequest, IssueCreateResult } from "./issue-create";
import type { IssueTrackers } from "./issue-trackers";
import type { LeadFacts, LeadTask } from "./orchestrator-switch";
import type { IssueTracker, Repository } from "./model";
import type { TerminalChange, TerminalSession } from "./terminal";
import type { PlanReading } from "./plan-hold";
import type { KnownPullsRead } from "./known-pulls";
import type { PullRequestList } from "./pull-requests";
import { allStopped, isRacing } from "./race-attempt";
import { shownStatus, stillWorking } from "./session-status";
import type { PersonsQuestion } from "./crew-watch";
import { readRecommend } from "./race";
import { briefProblem } from "./quick-fix";
import { createTurns } from "./turns";

/**
 * What the orchestrator's commands and the person's decisions do (issue 1238).
 * `propose` puts a plan on the board; nothing is made or started until the
 * person approves it. `delegate` then queues a task through Dispatch
 * (./dispatch-runner.ts), and one outside the approved plan waits for the
 * person. `wait` and `status` are answered from what the board knows, and any
 * session's `add` (issue 1343) is ./crew-add-runner.ts's. The main process and
 * the mock engine run this same code over their own parts.
 *
 * Every change to one repository's plan takes its turn, so a second press or a
 * newer plan never lands while issues are being made. Pause alone does not
 * wait.
 */
export interface CrewPlanParts {
	/** The last known pull requests (./known-pulls.ts). */
	pulls: KnownPullsRead;
	saved: DispatchParts["saved"];
	dispatch: Pick<DispatchRunner, "delegate" | "raceHere" | "read" | "resume" | "workersChanged">;
	/** The repository's arenas, whose attempts are never added to a plan (issue 1341). */
	arenas(repository: string): Promise<ArenaList>;
	/** The sessions there are now. */
	terminals(): readonly TerminalSession[];
	/** Read a repository's pull requests, telling every runner that needs them. */
	readPullRequests(repository: string): Promise<PullRequestList>;
	/** The last report written in a worktree's sessions since the app started. */
	reportOf(worktree: string): string | undefined;
	newId(): string;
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
	implementer(repository: string): Promise<CrewRole | null>;
	/** The review loop's limit and whether its reviewer publishes without asking (issue 1245). */
	reviewing(): Promise<{ rounds: number; unasked: boolean }>;
	/** The repository's crew's reviewer, or null. */
	reviewer(repository: string): Promise<Role | null>;
	/** The name of the repository's default agent, or null when there is none. */
	defaultAgent(repository: string): Promise<string | null>;
	trackers(repository: string): Promise<IssueTrackers>;
	createIssue(repository: string, request: IssueCreateRequest): Promise<IssueCreateResult>;
	planFor(row: AgentSetting): Promise<PlanReading | null>;
	questions(): readonly CrewQuestion[];
	/** Who may answer them, as saved (issue 1242). */
	answerers(): Promise<CrewAnswerers>;
	/** The session of the repository's running orchestrator, or null. */
	orchestrator(repository: string): Promise<string | null>;
	/** Answer a question, unless it was answered. */
	answer(request: CrewAnswerRequest, from: CrewAnswerer): Promise<CrewAnswerResult>;
	/** Where a `send` goes (issue 1239, ./follow-up-runner.ts). */
	followUps: Pick<FollowUpRunner, "read" | "fromOrchestrator" | "dropFromOrchestrator">;
	/** The agents running in a worktree, the newest first. */
	sessions(worktree: string): FollowUpSession[];
	/** Whether an agent sleeps in the worktree. */
	asleep(repository: string, worktree: string): Promise<boolean>;
	/** Whether the app still holds a session, so a reply can reach it. */
	has(session: string): boolean;
	/** Whether Orchestration is on. A failed read is thrown, so the command is asked again. */
	enabled(): Promise<boolean>;
	tell(view: CrewPlanView): void;
	/** Why the repository's pull requests cannot be merged by the app (issue 1554), or null. */
	mergeUnavailable?(repository: string): Promise<string | null>;
	/** The person approved, paused or changed what is merged (issue 1554). */
	mergeDecided?(repository: string): void;
	/** The system's by default; tests stand in. */
	clock?: DispatchClock;
}

/** The session that sent a command, in its repository: the orchestrator, or for `add` any one. */
interface Caller {
	session: string;
	repository: string;
}

export interface CrewPlanRunner {
	/** Act on a session's command: the reply file's text, or null while there is none yet. */
	command(caller: Caller, request: CrewCommandRequest): Promise<string | null>;
	/** Why a `send` or `delegate` with no reply waits for the person, for the note beside it (issue 1555), or null. */
	note(caller: Caller, request: CrewCommandRequest): Promise<string | null>;
	/** The requests a session's folder holds now: a `wait` that is gone has delivered its event. */
	present(caller: Caller, ids: ReadonlySet<string>): Promise<void>;
	/** Run with no command and no decision of this repository's in between, as a switch of its orchestrator does (issue 1249). */
	inTurn<T>(repository: string, run: () => Promise<T>): Promise<T>;
	/** How the run stands, for the orchestrator that takes over from the session `left` (issue 1249). */
	facts(repository: string, left: string | null): Promise<LeadFacts>;
	/** Whether an approved plan's work is not finished, so no chat can be picked (issue 1557, ./plan-standing.ts). */
	underWay(repository: string): Promise<boolean>;
	/** What waits with the person, which a chat picked as the orchestrator is told of (issue 1557). */
	waiting(repository: string): Promise<Waiting>;
	/** A chat was picked: a plan that waits is its to propose again. Call in the repository's turn (`inTurn`). */
	handOn(repository: string, session: string): Promise<void>;
	/** A switch told the new orchestrator what was decided. */
	decisionsTold(repository: string): Promise<void>;
	/** A repository's plan, or null for a repository not in the list. */
	read(repository: string): Promise<CrewPlanView | null>;
	/**
	 * `whyNot` is asked once the decision's turn comes, and again before each
	 * issue it creates: its reason stops it there (a phone removed meanwhile).
	 */
	decide(decision: unknown, whyNot?: () => string | null): Promise<CrewDecisionAnswer>;
	/**
	 * Add running workers to the plan, or take one out (issue 1341), which types,
	 * starts and closes nothing; or answer a request to add (issue 1343), whose
	 * approval may put a task in Dispatch's queue.
	 */
	changeWorkers(request: unknown): Promise<CrewDecisionAnswer>;
	/** Who may answer a question now, as its card shows it (issue 1242). */
	judge(question: CrewQuestion): Promise<CrewQuestionJudgment>;
	/** Whether a question waits on the person, for its notification (issue 1514). */
	personsQuestion(question: CrewQuestion): Promise<PersonsQuestion>;
	decideAsk(decision: CrewAskDecision, whyNot?: () => string | null): Promise<CrewDecisionAnswer>;
	pause(request: CrewPauseRequest): Promise<CrewDecisionAnswer>;
	/** The person's tick "Merge when ready", or "Do not merge this one" (issue 1554). */
	changeMerge(request: unknown, whyNot?: () => string | null): Promise<CrewDecisionAnswer>;
	/** What is saved of merging changed: tell where the plan stands. */
	mergesChanged(repository: string): void;
	/** Tell where the plan stands again: whether its session hears a decision is known once the sessions are (issue 1654). */
	retell(repository: string): void;
	/** Hear where Dispatch stands, for what `wait` tells. */
	dispatchTold(state: DispatchState): void;
	/** Hear every change of a session: a plan whose orchestrator ended says that no decision reaches it. */
	terminalChanged(change: TerminalChange): void;
	/** A read of the repository's pull requests was taken. Answers once what the read says of each worker is saved. */
	pullRequestsRead(repository: string): Promise<void>;
	/** A review loop moved on, which decides when a pull request is ready (issue 1376). */
	reviewsChanged(repository: string): void;
}

/** How long a worker's end waits for a read of the pull requests, before it is told without one (issue 1376). */
export const FINISHED_WAIT_MILLISECONDS = 10 * 60_000;

/** The most of a racer's report the orchestrator is sent with its race's end, in characters. */
const RACE_REPORT_LIMIT = 600;

const refused = (message: string): CrewDecisionAnswer => ({ outcome: "refused", message });
const DONE: CrewDecisionAnswer = { outcome: "done" };
const NOT_LISTED = "That repository is not in this app's list.";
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
const notAWorker = (worker: string) => `${worker} is not a worker. Write GH-12, linear:ENG-12, jira:ENG-12 or worker:<name>.`;
const usedRows = (rows: readonly CrewRow[], id: number, request: string) => rows.map(row => row.id === id ? { ...row, delegatedBy: request } : row);

/** What the reply to a plan another one replaced says. */
const REPLACED = "A newer plan replaced this one.";
/** What a plan's command is answered when the chat that sent it is picked again before the next one proposed it. */
const PROPOSE_AGAIN = "Propose the plan again, so that you hear the decision.";

/** The task an outside-plan `delegate` comes to. */
function askTask({ worker, brief, agent, ...ask }: CrewAsk): DispatchTask | null {
	const selector = parseWorker(worker);
	if (selector === null) return null;
	const shared = { agent, workflow: null, brief, delegated: worker, approvedAlone: true as const, ...choiceOf(ask) };
	if ("name" in selector) return { branch: selector.name, ...shared };
	return selector.tracker === null ? null : { tracker: selector.tracker, key: selector.key, ...shared };
}

export function createCrewPlanRunner(parts: CrewPlanParts): CrewPlanRunner {
	const turn = createTurns();
	const deciding = new Set<string>();
	const pullOf = (repository: string, worktree: string) => parts.pulls.of(repository, worktree).pull ?? undefined;
	/** When each worker was first seen with no place, by its worktree. */
	const lostAt = new Map<string, number>();
	const clock = parts.clock ?? SYSTEM_CLOCK;
	/** The worktrees whose worker was taken out of the plan, so Dispatch's state from before says nothing of it. */
	const released = new Set<string>();

	const planOf = (saved: SavedDispatches) => saved.crewPlan ?? noCrewPlan();
	const readPlan = async (repository: string) => planOf(await parts.saved.read(repository));
	const change = (repository: string, next: (plan: CrewPlanSaved) => CrewPlanSaved) =>
		parts.saved.change(repository, saved => ({ ...saved, crewPlan: next(planOf(saved)) }));

	/** Where merging stands, left out when there is nothing to say of it. */
	async function mergeOf(repository: string, saved: SavedDispatches): Promise<Pick<CrewPlanView, "merge">> {
		const { proposed, approved } = planOf(saved);
		if (proposed === undefined && approved === undefined) return {};
		const unavailable = await parts.mergeUnavailable?.(repository) ?? null;
		const merge = mergeView(saved, worktree => parts.pulls.of(repository, worktree).pull ?? undefined);
		return merge.on || unavailable !== null ? { merge: { ...merge, ...(unavailable === null ? {} : { unavailable }) } } : {};
	}

	/** Where the pull requests of the approved plan's workers stand. */
	function workerPulls(repository: string, saved: SavedDispatches): WorkerPull[] {
		const plan = planOf(saved);
		if (plan.approved === undefined) return [];
		return saved.workers.flatMap(task => {
			const stands = task.delegated === undefined ? null : pullStateOf(repository, plan, task);
			return stands === null ? [] : [{ worker: task.delegated!, state: stands.state }];
		});
	}

	/** The proposed plan and a decision nobody heard, as a pick leaves them (issue 1557). */
	function handOnMarks(proposed: CrewPlanView["proposed"], handedOn: HandedOnPlan | undefined) {
		return {
			proposed: proposed === null || handedOn === undefined ? proposed : { ...proposed, handedOn: true as const },
			...(handedOn?.decided === undefined ? {} : { unheard: true as const }),
		};
	}

	async function viewOf(repository: string): Promise<CrewPlanView> {
		const saved = await parts.saved.read(repository);
		const { proposed, approved, asks, adds, paused, handedOn } = planOf(saved);
		const pulls = workerPulls(repository, saved);
		const review = proposed?.reviewer === undefined ? null : await reviewNote(proposed.reviewer);
		const shown = proposed === undefined ? null : { ...proposed, heard: parts.has(proposed.session), ...(review === null ? {} : { review }) };
		return structuredClone({
			repository, paused: paused === true, deciding: deciding.has(repository),
			...handOnMarks(shown, handedOn),
			...(pulls.length === 0 ? {} : { workerPulls: pulls }),
			approved: approved ?? null, asks,
			...(adds === undefined ? {} : { adds: adds.map(add => ({ ...add, heard: parts.has(add.session) })) }),
			...await mergeOf(repository, saved),
		});
	}

	/** The sessions each repository's card waits on, its proposed plan's and its requests to add, as last told. */
	const askers = new Map<string, string[]>();

	async function tell(repository: string): Promise<void> {
		if (!await parts.includes(repository)) return;
		const view = await viewOf(repository);
		const waited = [...view.proposed === null ? [] : [view.proposed.session], ...view.adds?.map(add => add.session) ?? []];
		if (waited.length === 0) askers.delete(repository);
		else askers.set(repository, waited);
		parts.tell(view);
	}

	const rules = async (): Promise<RowRules> => {
		const [agents, kinds] = await Promise.all([parts.agents(), parts.signInKinds()]);
		return { agents, kinds, programOf: parts.programOf };
	};

	/** Who reviews a proposed plan's tasks: the crew's reviewer while it is saved, else the default agent. Null with the loop off. */
	async function reviewerOf(repository: string): Promise<Role | null> {
		if ((await parts.reviewing()).rounds === 0) return null;
		const [role, agents] = await Promise.all([parts.reviewer(repository), parts.agents()]);
		if (role !== null && findAgent(agents, role.agent) !== null) return snapshotOf(role);
		const usual = await parts.defaultAgent(repository);
		return usual === null ? null : { agent: usual };
	}

	/** What a proposed plan's card says of its review, or null with the loop off. */
	async function reviewNote(reviewer: Role): Promise<string | null> {
		const [{ rounds, unasked }, from] = await Promise.all([parts.reviewing(), rules()]);
		if (rounds === 0) return null;
		const note = reviewPlanNote(reviewerCommand(reviewer, from.agents) ?? reviewer.agent, rounds, unasked);
		const why = whyNoReviewer(reviewer, from);
		return why === null ? note : `${note} Timber cannot start it by itself: ${why}`;
	}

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
		const rows = tasks.map(({ agent, model, effort, issue, title, brief }, at) => ({
			id: at + 1, title, brief,
			issue: issue.kind === "new" && issue.tracker === null ? { ...issue, tracker } : issue,
			...(agent === undefined ? { ...usual, ...choiceOf({ model: model ?? usual.model, effort: effort ?? usual.effort }) } : { agent, ...choiceOf({ model, effort }) }),
		}));
		return withFallbacks(repository, rows);
	}

	/** Each row with the crew's fallback, where it can take over from that row's agent. */
	async function withFallbacks(repository: string, rows: CrewRow[]): Promise<CrewRow[]> {
		const named = (await parts.implementer(repository))?.fallback;
		if (named === undefined) return rows;
		const from = await rules();
		return rows.map(row => row.racers === undefined && fallbackProblem(row.agent, named, from) === null ? { ...row, fallback: named } : row);
	}

	/**
	 * A plan handed on (issue 1557), proposed again by the chat that now
	 * orchestrates: kept as it shows, or answered with what was decided
	 * meanwhile. Undefined for any other plan.
	 */
	async function proposedAgain({ repository, session }: Caller, id: string, tasks: readonly PlanTask[]): Promise<string | null | undefined> {
		if ((await readPlan(repository)).handedOn === undefined) return undefined;
		let answer: string | null | undefined;
		await change(repository, saved => {
			const { handedOn, ...rest } = saved;
			const { proposed } = saved;
			const decided = handedOn?.decided;
			if (proposed !== undefined && samePlanTasks(proposed.rows, tasks)) {
				answer = null;
				return { ...rest, proposed: { ...proposed, session, request: id } };
			}
			if (proposed !== undefined || decided === undefined || !samePlanTasks(decided.rows, tasks)) return saved;
			answer = crewReplyFile(id, { decision: decided.decision, text: decided.text });
			return withCrewReply(rest, { id, session }, answer);
		});
		if (answer !== undefined) await tell(repository);
		return answer;
	}

	async function propose(caller: Caller, id: string, text: string): Promise<string | null> {
		const plan = await readPlan(caller.repository);
		if (plan.proposed !== undefined && requestOf(plan.proposed) === id) return null;
		const no = (reason: string) => crewRefusalFile(id, reason);
		const other = parts.elsewhere();
		if (other !== null) return no(other);
		const read = parsePlanFile(text);
		if (!read.ok) return no(read.reason);
		const again = await proposedAgain(caller, id, read.value.tasks);
		if (again !== undefined) return again;
		const rows = await rowsOf(caller.repository, read.value.tasks);
		const reviewer = await reviewerOf(caller.repository);
		const proposed: ProposedPlan = { id, session: caller.session, goal: read.value.goal, rows, revision: 0, ...(reviewer === null ? {} : { reviewer }) };
		await change(caller.repository, saved => {
			// One handed on has no command that waits: it was answered as it was handed on.
			const old = saved.handedOn === undefined ? saved.proposed : undefined;
			const { handedOn: _over, ...next } = old === undefined ? saved : withCrewReply(saved, { id: requestOf(old), session: old.session }, crewRefusalFile(requestOf(old), REPLACED));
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
		// A raced task names no one agent to fall back on.
		const start = startOn(asked, row === null || row.racers !== undefined ? await fallback(repository, from.agents) : row);
		const problem = rowAgentProblem(start, from);
		return problem === null ? { ok: true, ask: { worker: written(selector, tracker), brief: asked.brief, ...start } } : { ok: false, reason: problem };
	}

	/** Why a `delegate` is refused whatever the plan says, or null. */
	async function whyNotDelegated(repository: string, { worker, role, text }: DelegateRequest): Promise<string | null> {
		const other = parts.elsewhere();
		if (other !== null) return other;
		if (parseWorker(worker) === null) return notAWorker(worker);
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
			const current = withWorkerHandedOut(planOf(saved), task.delegated!);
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

	/** Why a task outside the plan waits, or null once it is decided. */
	async function askNote(repository: string, id: string): Promise<string | null> {
		const ask = (await readPlan(repository)).asks.find(each => each.id === id);
		if (ask === undefined) return null;
		// A press is refused in these, so no button is named.
		const stopped = parts.elsewhere() ?? (await parts.enabled() ? null : "Orchestration is off.");
		if (stopped !== null) return waitingReason(null, stopped);
		return waitingReason(`${OUTSIDE_PLAN.start} on ${ask.worker} under ${OUTSIDE_PLAN.heading}`, ask.reason);
	}

	/** Why a held message waits, from where it stands now as its card does, or null once nothing is asked. */
	async function messageNote(repository: string, id: string): Promise<string | null> {
		const shown = (await parts.followUps.read(repository))?.followUps.find(each => each.id === id);
		if (shown === undefined) return null;
		// Read after the card: a press of Send meanwhile leaves it queued with nothing asked.
		const saved = await parts.saved.read(repository);
		if (saved.followUps?.find(each => each.id === id)?.ask === undefined) return null;
		const press = shown.send === null ? null : `${SEND_WORDS[shown.send]} on the worker's card`;
		return waitingReason(press, reasonForOrchestrator(shown.reason));
	}

	async function note({ repository }: Caller, { command, id }: CrewCommandRequest): Promise<string | null> {
		if (command === "send") return messageNote(repository, id);
		return command === "delegate" ? askNote(repository, id) : null;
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
	function whyNotSend({ worker, text }: SendRequest): string | null {
		const other = parts.elsewhere();
		if (other !== null) return other;
		if (parseWorker(worker) === null) return notAWorker(worker);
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
		const planned = meantNames(saved, worktree);
		return { worktree, agent: (sessions.find(each => planned.includes(each.name)) ?? sessions[0])?.name ?? null };
	}

	/**
	 * A `send` to a race (issue 1244): `recommend <label> <reason>` is kept for
	 * the person's card, and nothing is typed into any racer. Answers its
	 * reply, or null for a `send` that is not for a race.
	 */
	async function recommend(repository: string, { id, worker, text }: SendRequest): Promise<string | null> {
		const { workers } = await parts.saved.read(repository);
		const attempts = workers.filter(task => task.attempt !== undefined && sameWorker(workerOfTask(task), worker));
		if (attempts.length === 0) return null;
		const said = readRecommend(text);
		const racing = attempts.filter(isRacing);
		if (racing.length === 0) return said === null ? null : crewRefusalFile(id, `The person picked in ${worker}'s race already.`);
		if (said === null) return crewRefusalFile(id, `${worker} is a race nobody picked in yet. Only \`recommend <label> <reason>\` goes to it.`);
		const labels = racing.map(task => task.attempt!.label);
		if (!labels.includes(said.label)) return crewRefusalFile(id, `${worker}'s racers are ${labels.join(", ")}.`);
		const trees = new Set(racing.map(task => task.worktree));
		await parts.saved.change(repository, saved => ({
			...saved, workers: saved.workers.map(task => trees.has(task.worktree) ? { ...task, attempt: { ...task.attempt!, recommended: said } } : task),
		}));
		parts.dispatch.resume(false);
		return accepted(id);
	}

	/** Queue a follow-up. Where the person's approval covers it, it is accepted at once; else the reply waits for them. */
	async function send(caller: Caller, request: SendRequest): Promise<string | null> {
		const { id, text } = request;
		const { repository, session } = caller;
		if (request.questionId !== undefined) return answerQuestion(repository, request, request.questionId);
		const saved = await parts.saved.read(repository);
		if (saved.followUps?.some(entry => entry.id === id)) return null;
		const no = (reason: string) => crewRefusalFile(id, reason);
		const refusal = whyNotSend(request);
		if (refusal !== null) return no(refusal);
		const recommended = await recommend(repository, request);
		if (recommended !== null) return recommended;
		const target = await sendTarget(repository, request);
		if ("reason" in target) return no(target.reason);
		const why = whyMessageOutsidePlan(saved, target.worktree, target.agent) ?? await whyFollowUpNeedsPress(target.agent);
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

	/** Why the orchestrator may not answer a question, or null. The agent judged is the one that asked. */
	async function whyNotAnswering(saved: SavedDispatches, question: CrewQuestion): Promise<string | null> {
		const [answerers, agentSignInKinds, agentFollowUpsOff] = await Promise.all([parts.answerers(), parts.signInKinds(), parts.followUpsOff()]);
		const asker = parts.sessions(question.path).find(session => session.id === question.session);
		return whyOrchestratorMayNotAnswer({ answerers, saved, worktree: question.path, name: asker?.name ?? null, agent: asker?.agent ?? null, rules: { agentSignInKinds, agentFollowUpsOff } });
	}

	/** A question is held from the person only while the orchestrator may answer it and runs, so none is ever stuck. */
	async function judge(question: CrewQuestion): Promise<CrewQuestionJudgment> {
		const saved = await parts.saved.read(question.repository);
		if (planOf(saved).passed.includes(question.id)) return { passed: true };
		if (parts.elsewhere() !== null || await parts.answerers() !== "orchestrator" || await parts.orchestrator(question.repository) === null) return {};
		return await whyNotAnswering(saved, question) === null ? { held: true } : {};
	}

	/**
	 * The person's when passed on, theirs alone to answer, a racer's, or one
	 * the orchestrator may not answer, its own among them. Else it is theirs
	 * only while no orchestrator is at work to answer it.
	 */
	async function personsQuestion(question: CrewQuestion): Promise<PersonsQuestion> {
		const saved = await parts.saved.read(question.repository);
		if (planOf(saved).passed.includes(question.id)) return "now";
		if (saved.workers.some(task => task.worktree === question.path && isRacing(task))) return "now";
		if (await whyNotAnswering(saved, question) !== null) return "now";
		const lead = await parts.orchestrator(question.repository);
		const session = parts.terminals().find(each => each.id === lead);
		return session !== undefined && (shownStatus(session).kind === "working" || stillWorking(session)) ? null : "unled";
	}

	/** Why a question that waits no more takes no answer, unless this same answer of the orchestrator's was written already. */
	function afterAnswer(saved: SavedDispatches, { id, worker, text }: SendRequest, questionId: string): string {
		const before = saved.workers.find(task => sameWorker(workerOfTask(task), worker))?.lastAnswer;
		if (before?.id !== questionId) return crewRefusalFile(id, "The agent no longer asks this question.");
		// The app quit between writing the answer and this reply.
		const same = before.by === "orchestrator" && before.text === workerAnswer({ ...before, text: text.trim() }).text;
		return same ? accepted(id) : crewRefusalFile(id, answeredAlready(before.by));
	}

	/** Leave a question to the person, who then has its answer controls again. */
	async function pass(repository: string, id: string, questionId: string): Promise<string> {
		await change(repository, plan => plan.passed.includes(questionId) ? plan : { ...plan, passed: keptLast(plan.passed, questionId) });
		return accepted(id);
	}

	/** Answer a worker's question for the orchestrator, or leave it to the person (issue 1242). */
	async function answerQuestion(repository: string, request: SendRequest, questionId: string): Promise<string> {
		const { id, text, worker } = request;
		const no = (reason: string) => crewRefusalFile(id, reason);
		const refusal = parts.elsewhere() ?? (parseWorker(worker) === null ? notAWorker(worker) : null);
		if (refusal !== null) return no(refusal);
		const saved = await parts.saved.read(repository);
		const question = parts.questions().find(each => each.id === questionId && each.repository === repository);
		if (question === undefined) {
			// Its command may run again, and it is then to be told again.
			await change(repository, plan => withQuestionUntold(plan, questionId));
			return afterAnswer(saved, request, questionId);
		}
		const asker = saved.workers.find(task => task.worktree === question.path && sameWorker(workerOfTask(task), worker));
		if (asker === undefined) return no(`That question is not from ${worker}.`);
		if (isRacing(asker)) return no("The person answers a race's questions.");
		const said = readAnswer(text);
		if (said === "unclear") return no(`To leave it to the person, send ${PASS_WORDS} and nothing else.`);
		if (said === "pass") return pass(repository, id, questionId);
		const why = planOf(saved).passed.includes(questionId) ? "You left this question to the person." : await whyNotAnswering(saved, question);
		if (why !== null) return no(why);
		const result = await parts.answer({ session: question.session, id: questionId, text }, "orchestrator");
		return result.outcome === "sent" ? accepted(id) : no(result.message);
	}

	/** How a worker's work stands now. */
	function resultOf(repository: string, worker: DispatchedWorker | undefined, listed: Repository | null): CrewResult {
		if (worker === undefined) return NO_RESULT;
		const pull = pullOf(repository, worker.worktree);
		const summary = pull?.checks.summary;
		return {
			report: worker.report ?? null,
			branch: listed?.worktrees.find(worktree => worktree.path === worker.worktree)?.branch ?? null,
			pullRequest: pull === undefined ? null : { number: pull.number, url: pull.url, state: pull.state },
			checks: summary === "passing" ? "passed" : summary === "failing" ? "failed" : summary === "pending" ? "pending" : null,
		};
	}

	/** An event as `wait` prints it: what is known of the worker by now, over what was known as it happened. */
	async function printed(repository: string, told: CrewEvent, pullStates: boolean): Promise<CrewEvent> {
		// A `failed` one never started, so it has nothing to report.
		if (told.type === "question" || told.type === "failed") return told;
		// An older Timber knows only `finished`, and is told that of an opened pull request.
		const event = pullStates || told.type !== "opened" ? told : { ...told, type: "finished" as const };
		const [{ workers }, listed] = await Promise.all([parts.saved.read(repository), parts.find(repository).catch(() => null)]);
		// A race's (issue 1244) says what each racer did: no one of them is its result.
		if (workers.some(task => isRacing(task) && sameWorker(workerOfTask(task), event.worker))) return event;
		const now = resultOf(repository, workers.find(task => sameWorker(workerOfTask(task), event.worker)), listed);
		const result: CrewResult = {
			report: now.report ?? event.report ?? null, branch: now.branch ?? event.branch ?? null,
			pullRequest: now.pullRequest ?? event.pullRequest ?? null, checks: now.checks ?? event.checks ?? null,
		};
		const silent = result.report === null && (event.type === "finished" || event.type === "opened");
		return { ...event, ...result, text: silent ? `${event.text} It left no report.` : event.text };
	}

	async function waitFor(caller: Caller, id: string, pullStates: boolean): Promise<string | null> {
		const { repository, session } = caller;
		const step = (saved: SavedDispatches) => withEventGiven(saved, { session, id }, parts.questions().filter(question => question.repository === repository), pullStates);
		// A worker's end that waits for a read is told after its time without one.
		await evaluate(repository);
		if (step(await parts.saved.read(repository)) === null) return null;
		let head: CrewEvent | undefined;
		// Worked out again inside the change: an event Dispatch adds meanwhile is kept.
		await parts.saved.change(repository, saved => {
			const given = step(saved);
			head = given?.head;
			return given === null ? saved : { ...saved, crewPlan: given.plan };
		});
		return head === undefined ? null : crewReplyFile(id, { event: await printed(repository, head, pullStates) });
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

	/** Each race (issue 1244) as one worker, with what each of its attempts did. */
	function racesOf(state: DispatchState | null, questions: readonly CrewQuestion[], listed: Repository | null, branchOf: (worktree: string) => string | null) {
		const racing = (state?.workers ?? []).filter(task => isRacing(task) && parseWorker(workerOfTask(task)) !== null);
		return [...new Set(racing.map(workerOfTask))].map(worker => {
			const mine = racing.filter(task => workerOfTask(task) === worker);
			const attempts = mine.map(task => {
				const tree = listed?.worktrees.find(candidate => candidate.path === task.worktree);
				const asks = questions.some(each => each.worktree === tree?.id);
				const state = asks ? "waiting" : task.attempt!.stopped ? "finished" : "running";
				return { label: task.attempt!.label, agent: task.agent, state, branch: branchOf(task.worktree), report: task.report ?? null };
			});
			const state = ["waiting", "running"].find(each => attempts.some(attempt => attempt.state === each)) ?? "finished";
			const recommended = mine.find(task => task.attempt!.recommended !== undefined)?.attempt!.recommended ?? null;
			return { worker, state, role: mine[0]!.delegated === undefined ? null : "implementer", agent: null, model: null, questionId: null, attempts, recommended };
		});
	}

	/**
	 * The status reply, with what waits to be approved and each worker's report
	 * (issue 1249) while the reply stays one Timber can read, and which of them
	 * it left out.
	 */
	async function statusReply(id: string, repository: string, pullStates: boolean): Promise<string> {
		const status = await statusOf(repository, pullStates);
		const [{ workers }, plan] = await Promise.all([parts.saved.read(repository), readPlan(repository)]);
		const reported = status.workers.map(each => {
			// A race has each attempt's report already (issue 1244).
			const report = "attempts" in each ? undefined : workers.find(task => sameWorker(workerOfTask(task), each.worker))?.report;
			return report === undefined ? each : { ...each, report };
		});
		const waits = plan.proposed ?? plan.handedOn?.decided;
		const extras = [
			// One handed on is printed until it is proposed again, also once it is decided.
			{ name: "proposed", add: waits === undefined ? null : { proposed: planFileOf(waits) } },
			{ name: "reports", add: { workers: reported } },
		];
		let kept: object = status;
		const omitted: string[] = [];
		for (const { name, add } of extras) {
			if (add === null) continue;
			const next = { ...kept, ...add };
			// The list of what is left out needs a little room too.
			if (new TextEncoder().encode(crewReplyFile(id, { status: next })).length > CREW_RECORD_LIMIT - 200) omitted.push(name);
			else kept = next;
		}
		return crewReplyFile(id, { status: omitted.length === 0 ? kept : { ...kept, omitted } });
	}

	/**
	 * Where a worker with no place stands by its pull request (issue 1376), or
	 * null where it has none. Before the first read of a run, as last saved.
	 */
	function pullStateOf(repository: string, plan: CrewPlanSaved, { delegated: worker, worktree }: DispatchedWorker) {
		// One the person dispatched has no record: only its pull request says how it stands.
		const record = worker === undefined ? undefined : plan.pulls.find(each => sameWorker(each.worker, worker) && each.worktree === worktree);
		const pull = pullOf(repository, worktree) ?? record?.pull;
		if (pull === undefined) {
			// Its end is not told yet, as a pull request may still turn up.
			return worker !== undefined && isRunning(plan, worker) && !toldOf(plan, worker) ? { state: "running" as const } : null;
		}
		if (!isOpenPull(pull)) return { state: pull.state as "merged" | "closed" };
		return { state: record?.standing ?? "opened" as const, ...(record?.reason === undefined ? {} : { reason: record.reason }) };
	}

	/** A worker's state in `status`, and why it is stuck. What it asks and a failed start come before its pull request. */
	function stateOf(repository: string, plan: CrewPlanSaved, task: DispatchState["workers"][number], { asks, failed, pullStates }: { asks: boolean; failed: boolean; pullStates: boolean }) {
		if (asks) return { state: "waiting" as const };
		if (failed) return { state: "failed" as const };
		if (task.place !== undefined) return { state: "running" as const };
		return (pullStates ? pullStateOf(repository, plan, task) : null) ?? { state: "finished" as const };
	}

	/** What `timber crew status --json` prints: the contract's five lists, then what is approved and whether it is paused. An older Timber reads no state of a pull request. */
	async function statusOf(repository: string, pullStates = true) {
		if (pullStates) await evaluate(repository);
		const [state, dispatched, listed] = await Promise.all([parts.dispatch.read(repository), parts.saved.read(repository), parts.find(repository).catch(() => null)]);
		const plan = planOf(dispatched);
		const questions = parts.questions().filter(question => question.repository === repository);
		const branchOf = (worktree: string) => listed?.worktrees.find(candidate => candidate.path === worktree)?.branch ?? null;
		const workers = (state?.workers ?? []).filter(task => !isRacing(task)).flatMap(task => {
			const worker = workerOfTask(task);
			// A person's quick fix on a branch Timber's commands cannot name is left out.
			if (parseWorker(worker) === null) return [];
			const tree = listed?.worktrees.find(worktree => worktree.path === task.worktree);
			const question = questions.find(each => each.worktree === tree?.id);
			const failed = state!.failures.some(failure => "worktree" in failure && failure.worktree === task.worktree && CREW_FAILED_KINDS.includes(failure.kind));
			const stands = stateOf(repository, plan, task, { asks: question !== undefined, failed, pullStates });
			// An added worker (issue 1341) may run another agent than the one Dispatch started.
			const given = task.added === undefined ? null : takenOverBy(dispatched.switches, task.worktree) ?? plan.approved?.rows.find(row => sameWorker(rowWorker(row) ?? "", worker))?.agent;
			const kept = plan.approved?.rows.some(row => row.noMerge === true && sameWorker(rowWorker(row) ?? "", worker)) === true;
			return [{ worker, ...stands, ...(kept ? { noMerge: true } : {}), role: task.delegated === undefined ? null : "implementer", branch: branchOf(task.worktree), agent: (given ?? task.agent) || null, model: task.model ?? null, questionId: question?.id ?? null, pull: pullOf(repository, task.worktree) }];
		});
		const races = racesOf(state, questions, listed, branchOf);
		const queued = (state?.queue ?? []).flatMap(task => parseWorker(workerOfTask(task)) === null ? [] : [task]);
		const waiting = queued.map(task => ({ worker: workerOfTask(task), state: "queued", role: task.delegated === undefined ? null : "implementer", agent: task.agent, model: task.model ?? null, questionId: null, ...(task.racers === undefined ? {} : { racers: task.racers.map(racer => racer.agent) }) }));
		const found = workers.flatMap(({ worker, pull }) => pull === undefined ? [] : [{ worker, pull }]);
		const approved = plan.approved?.rows ?? [];
		return {
			schemaVersion: 1,
			workers: [...workers.map(({ pull: _pull, ...worker }) => worker), ...races, ...waiting],
			queue: queued.map(task => ({ worker: workerOfTask(task) })),
			pullRequests: found.map(({ worker, pull }) => ({ worker, number: pull.number, url: pull.url, state: pull.state })),
			checks: found.flatMap(({ worker, pull }) => {
				const { summary } = pull.checks;
				return summary === "none" ? [] : [{ worker, state: summary === "passing" ? "passed" : summary === "failing" ? "failed" : "pending" }];
			}),
			limits: await limitsOf([...approved.flatMap(row => row.racers?.map(racer => racer.agent) ?? row.agent), ...[...workers, ...waiting].flatMap(worker => worker.agent ?? []), ...races.flatMap(race => race.attempts.map(attempt => attempt.agent ?? []).flat())]),
			// With the briefs, so an orchestrator started later can hand the tasks out.
			plan: approved.map(row => ({ worker: rowWorker(row), title: row.title, brief: row.brief, agent: row.agent, handedOut: row.delegatedBy !== undefined, ...(row.racers === undefined ? {} : { racers: row.racers.map(racer => racer.agent) }) })),
			paused: plan.paused === true,
			// The person has the app merge (issue 1554): a worker with `noMerge` is kept back.
			...(plan.approved?.merge === true ? { mergeWhenReady: true } : {}),
		};
	}

	/** Whether a command waits for the person's decision. */
	async function held(repository: string, id: string): Promise<boolean> {
		const saved = await parts.saved.read(repository);
		const { proposed, asks, adds = [], sent } = planOf(saved);
		// A `wait` whose event is saved as sent is owed that event.
		return (proposed !== undefined && requestOf(proposed) === id) || [...asks, ...adds, ...saved.followUps ?? [], ...sent === undefined ? [] : [sent]].some(each => each.id === id);
	}

	async function act(caller: Caller, request: CrewCommandRequest): Promise<string | null> {
		// Asked in the command's turn: one from before a switch changes nothing (issue 1249).
		if (request.command !== "add") {
			const lead = await parts.orchestrator(caller.repository);
			if (lead !== caller.session) return crewRefusalFile(request.id, whyNotCommanding(parts.terminals().find(session => session.id === caller.session), lead !== null));
		}
		const stored = (await readPlan(caller.repository)).replies.find(each => each.id === request.id);
		if (stored !== undefined) return stored.text;
		// One that waits for the person is kept while Orchestration is off, and answered once it is on.
		if (!await parts.enabled()) return await held(caller.repository, request.id) ? null : crewRefusalFile(request.id, CREW_OFF);
		if (request.command === "add") return adds.ask(caller, request);
		if (request.command === "propose") return propose(caller, request.id, request.text);
		if (request.command === "delegate") return delegate(caller, request);
		if (request.command === "send") return send(caller, request);
		if (request.command === "wait") return waitFor(caller, request.id, request.pullStates === true);
		return statusReply(request.id, caller.repository, request.pullStates === true);
	}

	/** What an unread reply of the orchestrator's before says was decided, or null for one that only accepted. */
	function decisionIn(reply: string): string | null {
		const read = JSON.parse(reply) as { decision?: string; text?: string; reason?: string };
		if (read.decision === "rejected") return `The person sent the plan back with: ${read.text}`;
		if (read.decision !== undefined) return "The person approved the plan.";
		// A newer plan of its own is nothing the person decided.
		return read.reason === undefined || read.reason === REPLACED || read.reason === MOVED_ORCHESTRATOR || read.reason === PROPOSE_AGAIN ? null : read.reason;
	}

	/** What an approved task or a dispatched worker is at. One with no worker was not handed out, or lost it. */
	const stateOfTask = (row: CrewRow | undefined, found: string | undefined) => found ?? (row !== undefined && row.delegatedBy === undefined ? "not handed out" : "handed out, with no worker now");

	type StatusWorker = Awaited<ReturnType<typeof statusOf>>["workers"][number];

	/** A race (issue 1244) stands as one worker with its attempts. */
	const isRace = (found: StatusWorker | undefined): found is ReturnType<typeof racesOf>[number] => found !== undefined && "attempts" in found;

	/** Who works on it: its agent, or for a race everyone in it. */
	function whoOf(row: CrewRow | undefined, found: StatusWorker | undefined): string | null {
		const racers = isRace(found) ? found.attempts : row?.racers;
		return racers === undefined ? found?.agent ?? row?.agent ?? null : `a race of ${racers.map(each => each.agent).join(" and ")}`;
	}

	/** What a worker said: its report, else the one its end still carries, and its last question with the answer. A race has what each attempt said. */
	function saidBy(found: StatusWorker | undefined, task: DispatchedWorker | undefined, event: CrewEvent | undefined): Pick<LeadTask, "report" | "answered"> {
		if (isRace(found)) {
			return { report: found.attempts.map(each => `${each.label} (${each.agent}): ${each.report ?? "It left no report."}`).join("\n"), answered: null };
		}
		const asked = task?.lastAnswer;
		return {
			report: task?.report ?? (event !== undefined && event.type !== "question" && event.type !== "failed" ? event.report ?? null : null),
			answered: asked === undefined ? null : `It asked: ${asked.question}\nThe answer was: ${asked.text}`,
		};
	}

	/** One worker or approved task, as it stands. */
	function taskFacts(worker: string, saved: SavedDispatches, now: Awaited<ReturnType<typeof statusOf>>): LeadTask {
		const plan = planOf(saved);
		const is = (other: string | null) => other !== null && sameWorker(other, worker);
		const row = plan.approved?.rows.find(each => is(rowWorker(each)));
		const found = now.workers.find(each => is(each.worker));
		const pull = now.pullRequests.find(each => is(each.worker));
		// A question is told with the open ones, and is no result.
		const event = plan.events.find(each => each.type !== "question" && is(each.worker));
		return {
			// A worker another agent took over (issue 1247) has that one, whatever the plan named.
			worker, title: row?.title ?? null, agent: whoOf(row, found),
			state: stateOfTask(row, found?.state),
			pull: pull === undefined ? null : `pull request #${pull.number} is ${pull.state}: ${pull.url}`,
			checks: now.checks.find(each => is(each.worker))?.state ?? null,
			...saidBy(found, saved.workers.find(each => is(workerOfTask(each))), event),
			...(event === undefined ? {} : { queued: true }),
		};
	}

	async function facts(repository: string, left: string | null): Promise<LeadFacts> {
		const [now, saved, { rounds }] = await Promise.all([statusOf(repository), parts.saved.read(repository), parts.reviewing()]);
		const plan = planOf(saved);
		const workers = [...(plan.approved?.rows ?? []).flatMap(row => rowWorker(row) ?? []), ...now.workers.map(each => each.worker)];
		const questions = parts.questions().filter(question => question.repository === repository).flatMap(question => {
			// The questions of workers a person dispatched are not the orchestrator's, and a racer's are the person's (issue 1244).
			const asker = saved.workers.find(task => task.worktree === question.path);
			const worker = asker === undefined || isRacing(asker) ? undefined : asker.delegated;
			return worker === undefined ? [] : [{ id: question.id, worker, text: question.text, ...(plan.passed.includes(question.id) ? { passed: true as const } : {}) }];
		});
		return {
			goal: plan.approved?.goal ?? plan.proposed?.goal ?? "",
			paused: plan.paused === true,
			proposed: plan.proposed !== undefined,
			reviewed: rounds > 0 && plan.approved?.reviewer !== undefined,
			questions,
			// With one decided for a chat picked before, which never heard it (issue 1557).
			decisions: [...plan.replies.filter(reply => reply.session === left && reply.add !== true).map(reply => reply.text), ...plan.handedOn?.decided === undefined ? [] : [JSON.stringify(plan.handedOn.decided)]].flatMap(text => decisionIn(text) ?? []),
			waiting: [
				...plan.asks.map(ask => `For the person: to start ${ask.worker} outside the plan (${ask.reason})`),
				...(plan.adds ?? []).map(add => `For the person: to add ${add.worker} to the plan, asked by ${add.from}`),
				...(saved.followUps ?? []).filter(each => each.from === "orchestrator")
					.map(each => `${each.ask === undefined ? "Queued, it goes by itself" : "For the person"}: a message to the worker in ${each.worktree}: ${each.text}`),
			],
			tasks: eachWorkerOnce(workers).map(worker => taskFacts(worker, saved, now)),
		};
	}

	async function underWay(repository: string): Promise<boolean> {
		const [saved, dispatches] = await Promise.all([parts.saved.read(repository), parts.dispatch.read(repository)]);
		return planUnderWay(planOf(saved).approved ?? null, dispatches ?? undefined, workerPulls(repository, saved));
	}

	async function waiting(repository: string): Promise<Waiting> {
		const { proposed, handedOn, asks } = await readPlan(repository);
		return { planWaits: proposed !== undefined || handedOn?.decided !== undefined, asks: asks.map(ask => ask.worker) };
	}

	async function handOn(repository: string, session: string): Promise<void> {
		const plan = await readPlan(repository);
		if (plan.proposed === undefined && plan.handedOn === undefined) return;
		await change(repository, saved => {
			const old = saved.proposed;
			if (old === undefined) return saved.handedOn === undefined ? saved : { ...saved, handedOn: { ...saved.handedOn, session } };
			// The command that waits for this plan is answered, so no decision goes to a chat that no longer leads.
			const request = requestOf(old);
			const next = withCrewReply(saved, { id: request, session: old.session }, crewRefusalFile(request, old.session === session ? PROPOSE_AGAIN : MOVED_ORCHESTRATOR));
			return { ...next, proposed: { ...old, session }, handedOn: { session } };
		});
		await tell(repository);
	}

	async function decisionsTold(repository: string): Promise<void> {
		if ((await readPlan(repository)).handedOn?.decided === undefined) return;
		await turn(repository, () => change(repository, ({ handedOn: _told, ...rest }) => rest));
		await tell(repository);
	}

	/**
	 * The saved plan once the proposed one is decided: answered to the command
	 * that waits, or kept for the chat it was handed to (issue 1557).
	 */
	function withDecision({ proposed: _done, handedOn, ...rest }: CrewPlanSaved, proposed: ProposedPlan, decided: { decision: "approved" | "changed" | "rejected"; text: string }): CrewPlanSaved {
		const request = requestOf(proposed);
		if (handedOn === undefined) return withCrewReply(rest, { id: request, session: proposed.session }, crewReplyFile(request, decided));
		// The new one never saw the plan, so an approval always comes with its text.
		const decision = decided.decision === "rejected" ? "rejected" : "changed";
		return { ...rest, handedOn: { session: handedOn.session, decided: { decision, text: decided.text, goal: proposed.goal, rows: proposed.rows } } };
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
	async function approvable(repository: string, proposed: ProposedPlan, sent: unknown): Promise<{ ok: true; rows: CrewRow[] } | { ok: false; reason: string }> {
		const read = readRows(sent);
		if (!read.ok) return { ok: false, reason: read.reason };
		// Judged before any issue is made: the added workers stay (issue 1341), and a longer plan could not be read back.
		const { approved } = await readPlan(repository);
		if (keepingAdded(read.value, approved?.rows ?? []).rows.length > CREW_ROW_LIMIT) return { ok: false, reason: `${NOT_ADDED.full} The workers you added count: remove some tasks.` };
		const raced = read.value.some(row => row.racers !== undefined);
		const from: RowRules = { ...await rules(), ...(raced ? { here: await parts.dispatch.raceHere(repository) } : {}) };
		for (const row of read.value) {
			const problem = rowProblem(row, from);
			if (problem !== null) return { ok: false, reason: `${row.title}: ${problem}` };
		}
		// Said before anything is made: the orchestrator could not read a longer one.
		const reply = crewReplyFile(proposed.id, { decision: "changed", text: approvedPlanText({ ...proposed, rows: read.value }) });
		if (new TextEncoder().encode(reply).length > CREW_PLAN_BYTE_LIMIT) return { ok: false, reason: "The plan is too long to send back to the orchestrator. Shorten the briefs." };
		return { ok: true, rows: read.value };
	}

	async function approve(proposed: ProposedPlan, repository: string, { rows: sent, merge }: { rows: unknown; merge?: true }, whyNot: () => string | null): Promise<CrewDecisionAnswer> {
		const read = await approvable(repository, proposed, sent);
		if (!read.ok) return refused(read.reason);
		const { rows } = read;
		const changed = proposed.changed === true || rowsChanged(proposed.rows, rows);
		const made = rows.some(row => row.issue.kind === "new");
		const next: ProposedPlan = { ...proposed, rows: structuredClone(rows), revision: proposed.revision + 1, ...(changed ? { changed: true as const } : {}) };
		await change(repository, plan => ({ ...plan, proposed: next }));
		await tell(repository);
		const why = await makeIssues(repository, proposed.id, rows, whyNot);
		if (why !== null) return refused(why);
		const approved = { id: proposed.id, goal: proposed.goal, rows, ...(proposed.reviewer === undefined ? {} : { reviewer: proposed.reviewer }), ...(merge === true ? { merge } : {}) };
		await change(repository, plan => {
			const merged = keepingAdded(rows, plan.approved?.rows ?? []);
			// The orchestrator is sent what it is to hand out: the added ones are handed out already.
			const own = { ...approved, rows: rows.filter(row => !merged.dropped.some(gone => gone.id === row.id)) };
			const decision = changed || made || merged.dropped.length > 0 ? "changed" : "approved";
			return withDecision({ ...plan, approved: { ...approved, rows: merged.rows } }, proposed, { decision, text: approvedPlanText(own) });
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
			// An added worker (issue 1341) goes back to what it was, as with Remove.
			await release(repository, addedWorkers(await parts.saved.read(repository)));
			await change(repository, ({ approved: _cleared, ...rest }) => {
				// What was decided of the plan cleared is no news to the next orchestrator.
				const { handedOn, ...others } = rest;
				return withNewsCleared(handedOn?.decided === undefined ? rest : others);
			});
			return DONE;
		}
		const { proposed } = plan;
		if (proposed?.id !== planId || proposed.revision !== decision.revision) return refused(PLAN_CHANGED);
		if (decision.decision === "approve") return approve(proposed, repository, decision, whyNot);
		await change(repository, plan => withDecision(plan, proposed, { decision: "rejected", text: decision.comment }));
		return DONE;
	}

	async function answerAsk({ repository, id, approve: yes }: CrewAskDecision): Promise<CrewDecisionAnswer> {
		const plan = await readPlan(repository);
		const ask = plan.asks.find(each => each.id === id);
		if (ask === undefined) return refused("This request is gone.");
		const settled = (current: CrewPlanSaved, text: string) => withCrewReply({ ...current, asks: current.asks.filter(each => each.id !== id) }, ask, text);
		if (!yes) {
			await change(repository, current => settled(current, crewRefusalFile(id, `The person refused it: ${ask.worker}.`)));
			return DONE;
		}
		const why = parts.elsewhere() ?? await busy(repository, ask.worker) ?? rowAgentProblem(ask, await rules());
		if (why !== null) return refused(why);
		const task = askTask(ask);
		if (task === null) return refused("The request cannot be read.");
		const failed = await parts.dispatch.delegate(repository, task, saved => {
			const current = withWorkerHandedOut(planOf(saved), ask.worker);
			const row = current.approved?.rows.find(each => rowWorker(each) !== null && sameWorker(rowWorker(each)!, ask.worker));
			const approved = row === undefined ? undefined : { ...current.approved!, rows: usedRows(current.approved!.rows, row.id, id) };
			return { ...saved, crewPlan: settled({ ...current, ...(approved === undefined ? {} : { approved }) }, accepted(id)) };
		});
		return failed === null ? DONE : refused(failed);
	}

	/** Take added workers out of the plan (issue 1341): nothing of them stops, and the orchestrator hears no more of them. */
	async function release(repository: string, workers: readonly string[]): Promise<void> {
		for (const worker of workers) {
			const before = await parts.saved.read(repository);
			const worktrees = before.workers.filter(task => task.added !== undefined && sameWorker(workerOfTask(task), worker)).map(task => task.worktree);
			for (const worktree of worktrees) released.add(worktree);
			const asks = new Set(parts.questions().filter(question => worktrees.includes(question.path)).map(question => question.id));
			await parts.saved.change(repository, saved => withoutAdded(saved, worker, asks));
			for (const worktree of worktrees) {
				await parts.followUps.dropFromOrchestrator(repository, worktree);
				parts.dispatch.workersChanged(repository);
			}
		}
	}

	/** What says whether each of a repository's worktrees can be added, read once. */
	async function judging(repository: string) {
		const [saved, listed, arenas] = await Promise.all([parts.saved.read(repository), parts.find(repository).catch(() => null), parts.arenas(repository).catch((error: unknown): ArenaList => ({ state: "failed", message: messageOf(error) }))]);
		return async (path: string): Promise<AddJudgment & { name: string }> => {
			const worktree = listed?.worktrees.find(each => each.path === path);
			if (worktree === undefined) return { ok: false, why: NOT_ADDED.gone, name: path };
			const asleep = await parts.asleep(repository, path);
			return { ...judgeAdd({ repository, saved, rows: planOf(saved).approved?.rows ?? [], sessions: parts.terminals(), asleep, arenas }, worktree), name: worktree.branch ?? path };
		};
	}

	/** Every one of the worktrees as it would be added, or why the first that cannot be is not. */
	async function addable(repository: string, worktrees: readonly string[]): Promise<{ ok: true; value: Adding[] } | { ok: false; reason: string }> {
		const judge = await judging(repository);
		const judged: Addable[] = [];
		for (const path of worktrees) {
			const one = await judge(path);
			if (!one.ok) return { ok: false, reason: one.why === NOT_ADDED.gone ? one.why : `${one.name}: ${one.why}` };
			judged.push(one.value);
		}
		// A pull request one has already is told of, and its failing checks are not typed by the add.
		if (parts.pulls.readAt(repository) === undefined) await parts.readPullRequests(repository).catch(() => {});
		return { ok: true, value: judged.map(one => ({ ...one, agent: parts.sessions(one.worktree)[0]?.name ?? "", pull: pullOf(repository, one.worktree), report: parts.reportOf(one.worktree) })) };
	}

	/** `asked` is for an `add` (issue 1343): its brief, and what is saved with the worker, or why nothing is. */
	async function addWorkers(repository: string, worktrees: readonly string[], asked?: { brief: string; also: (saved: SavedDispatches) => SavedDispatches | string }, hold?: true): Promise<CrewDecisionAnswer> {
		const found = await addable(repository, worktrees);
		if (!found.ok) return refused(found.reason);
		const adding = found.value.map(one => ({ ...one, ...(asked === undefined ? {} : { brief: asked.brief }), ...(hold === true ? { hold } : {}) }));
		let why: string | null = null;
		await parts.saved.change(repository, saved => {
			const next = withAdded(saved, adding, parts.newId);
			const done = next.ok ? asked?.also(next.value) ?? next.value : next.reason;
			why = typeof done === "string" ? done : null;
			return typeof done === "string" ? saved : done;
		});
		if (why !== null) return refused(why);
		for (const path of worktrees) released.delete(path);
		// Its look notices an agent that ended or a pull request, which `wait` is then told of.
		parts.dispatch.workersChanged(repository);
		return DONE;
	}

	const adds = createCrewAdds({
		saved: parts.saved,
		get dispatch() { return parts.dispatch; },
		find: parts.find,
		terminals: () => parts.terminals(),
		has: session => parts.has(session),
		orchestrator: repository => parts.orchestrator(repository),
		elsewhere: () => parts.elsewhere(),
		newId: () => parts.newId(),
		rules,
		async startOf(repository) {
			const usual = await fallback(repository, await parts.agents());
			const [row] = await withFallbacks(repository, [{ id: 1, title: "", brief: "", issue: { kind: "none", branch: "" }, ...usual }]);
			return { ...usual, ...(row!.fallback === undefined ? {} : { fallback: row!.fallback }) };
		},
		judge: async (repository, worktree) => (await judging(repository))(worktree),
		addRunning: (repository, worktree, brief, also, hold) => addWorkers(repository, [worktree], { brief, also }, hold),
		readPlan,
		change,
		tell,
	});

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

	async function mergeNow({ repository, planId, change: wanted }: CrewMergeRequest): Promise<CrewDecisionAnswer> {
		const other = parts.elsewhere();
		if (other !== null) return refused(other);
		let why: string | null = null;
		await parts.saved.change(repository, saved => {
			why = saved.crewPlan?.approved?.id !== planId ? PLAN_CHANGED : null;
			if (why !== null) return saved;
			if (wanted.kind === "plan") return withPlanMerge(saved, wanted.on);
			const next = withWorkerMerge(saved, wanted.worker, wanted.merge);
			if (next === null) why = `${wanted.worker} is not a worker of the plan.`;
			return next ?? saved;
		});
		return why === null ? DONE : refused(why);
	}

	/** The workers Dispatch says did not start. */
	function heardFailures(plan: CrewPlanSaved, failures: DispatchState["failures"]): CrewPlanSaved {
		return failures.reduce((next, failure) => {
			const worker = failure.delegated;
			return worker === undefined || !CREW_FAILED_KINDS.includes(failure.kind) || toldOf(next, worker) ? next : withWorkerEnded(next, { type: "failed", worker, text: failureText(failure) });
		}, plan);
	}

	/** Each worker's end as it is known right then, so a restart or a removed worktree loses none of it. */
	type Results = (worker: DispatchedWorker) => CrewResult;

	/** Whether a worker is known to have a pull request, now or as saved. */
	const hasPull = (plan: CrewPlanSaved, repository: string, worker: string, worktree: string) =>
		pullOf(repository, worktree) !== undefined || plan.pulls.some(each => each.pull !== undefined && each.worktree === worktree && sameWorker(each.worker, worker));

	/** Whether a read that began since `lost` looked the worktree's pull request up. A repository with no pull requests at all has been looked up. */
	function lookedSince(repository: string, worktree: string, lost: number): boolean {
		const { failed } = parts.pulls.of(repository, worktree);
		return (parts.pulls.readAt(repository) ?? -Infinity) >= lost && (failed === null || failed === "not-github");
	}

	/**
	 * One worker: noted while it starts or runs, and told of as finished once it
	 * gave its place back with no pull request (issue 1376). That waits for a
	 * read that began since, so one opened just before is not missed.
	 */
	function heardWorker(plan: CrewPlanSaved, repository: string, task: DispatchState["workers"][number], results: Results): CrewPlanSaved {
		const { delegated: worker, place, worktree } = task;
		if (worker === undefined || isRacing(task)) return plan;
		if (place !== undefined) {
			lostAt.delete(worktree);
			return withPlaceHeld(plan, worker);
		}
		const lost = lostAt.get(worktree) ?? clock.now();
		lostAt.set(worktree, lost);
		if (toldOf(plan, worker) || !isRunning(plan, worker) || hasPull(plan, repository, worker, worktree)) return plan;
		const looked = lookedSince(repository, worktree, lost);
		if (!looked && clock.now() - lost < FINISHED_WAIT_MILLISECONDS) return plan;
		const text = looked ? "Its agent ended without a pull request." : "Its agent ended. Timber could not check for a pull request.";
		return withWorkerEnded(plan, { type: "finished", worker, text, ...results(task) });
	}

	/** What the last read says of a worker's pull request (issue 1376, ./crew-pull.ts). */
	function heardPull(saved: SavedDispatches, plan: CrewPlanSaved, repository: string, task: DispatchedWorker, rounds: number, results: Results): CrewPlanSaved {
		const { delegated: worker, place, worktree } = task;
		const { pull, failed } = parts.pulls.of(repository, worktree);
		const at = parts.pulls.readAt(repository);
		// One kept past a failed lookup is not news of this read.
		if (worker === undefined || isRacing(task) || !pull || at === undefined || failed !== null) return plan;
		const lost = lostAt.get(worktree);
		return withPullNews(saved, plan, { worker, task, pull, readAt: at, rounds, idle: place === undefined, ended: place === undefined && lost !== undefined && at >= lost, result: results(task) });
	}

	/** What the orchestrator is told once every racer of a task stopped: what each did, for it to recommend one. */
	function racedText(worker: string, racers: readonly DispatchedWorker[], results: Results): string {
		const each = racers.map(task => {
			const { report, branch } = results(task);
			const said = report === null ? "It left no report." : report.slice(0, RACE_REPORT_LIMIT);
			return `${task.attempt!.label} (${task.agent})${branch === null ? "" : `, branch ${branch}`}: ${said}`;
		});
		return [`Every racer of ${worker} stopped. The person picks the winner. To recommend one, send \`recommend <label> <reason>\` to ${worker}.`, ...each].join("\n\n");
	}

	/** A race (issue 1244) is told of once, when the last of its racers stopped. */
	function heardRaces(plan: CrewPlanSaved, workers: DispatchState["workers"], results: Results): CrewPlanSaved {
		const racing = workers.filter(isRacing);
		return eachWorkerOnce(racing.flatMap(task => task.delegated ?? [])).reduce((next, worker) => {
			const racers = racing.filter(task => task.delegated !== undefined && sameWorker(task.delegated, worker));
			return toldOf(next, worker) || !allStopped(racers) ? next : withWorkerEnded(next, { type: "finished", worker, text: racedText(worker, racers, results) });
		}, plan);
	}

	/** Add the events Dispatch's state tells of the plan's workers. */
	const heard = (plan: CrewPlanSaved, { repository, failures, workers }: DispatchState, results: Results): CrewPlanSaved => {
		// One racer that did not start is told of with its race, not as the whole task's failure.
		const raced = workers.filter(isRacing).flatMap(task => task.delegated ?? []);
		const told = heardFailures(plan, failures.filter(failure => failure.delegated === undefined || !namesWorker(raced, failure.delegated)));
		return heardRaces(workers.reduce((next, worker) => heardWorker(next, repository, worker, results), told), workers, results);
	};

	/** The saved plan with what there is to tell of its workers now, from Dispatch's state where it just said it. */
	function assessed(saved: SavedDispatches, repository: string, rounds: number, results: Results, told?: () => DispatchState): CrewPlanSaved {
		const plan = told === undefined
			? saved.workers.reduce((next, task) => heardWorker(next, repository, task, results), planOf(saved))
			: heard(planOf(saved), told(), results);
		return saved.workers.reduce((next, task) => heardPull(saved, next, repository, task, rounds, results), plan);
	}

	/** Save what is new of the workers, writing nothing when nothing is. Takes no turn: the change is one write. */
	async function evaluate(repository: string, told?: () => DispatchState): Promise<void> {
		// The copy that has the queue says what is new: this one's settings are old.
		if (parts.elsewhere() !== null) return;
		const [{ rounds }, saved] = await Promise.all([parts.reviewing(), parts.saved.read(repository)]);
		if (JSON.stringify(assessed(saved, repository, rounds, () => NO_RESULT, told)) === JSON.stringify(planOf(saved))) return;
		const listed = await parts.find(repository).catch(() => null);
		let moved = false;
		await parts.saved.change(repository, current => {
			const next = assessed(current, repository, rounds, worker => resultOf(repository, worker, listed), told);
			// Also once an ended worker's wait for a pull request is over, which no saved pull says.
			const stands = (saved: SavedDispatches) => JSON.stringify([planOf(saved).pulls, workerPulls(repository, saved)]);
			moved = stands(current) !== stands({ ...current, crewPlan: next });
			return { ...current, crewPlan: next };
		});
		// Where a pull request stands decides whether another chat can be picked, which the window reads (issue 1557).
		if (moved) await tell(repository);
	}

	/** Add what Dispatch's state tells to the saved plan. */
	async function hear(told: DispatchState): Promise<void> {
		// A state from before a Remove would tell of the worker again (issue 1341). One delegated since, at the same path, has no mark.
		const held = () => {
			const stale = new Set(told.workers.filter(worker => worker.added !== undefined && released.has(worker.worktree)).map(worker => worker.worktree));
			// A failure has no mark: one at a released path is told only for a worker handed out there since.
			const handedOutSince = (path: string) => told.workers.some(worker => worker.worktree === path && worker.delegated !== undefined && worker.added === undefined);
			const muted = (path: string) => released.has(path) && !handedOutSince(path);
			return { ...told, workers: told.workers.filter(worker => !stale.has(worker.worktree)), failures: told.failures.filter(failure => !("worktree" in failure) || !muted(failure.worktree)) };
		};
		await evaluate(told.repository, held);
	}

	/** A request gone from its folder was received: its reply is forgotten, and a `wait`'s event is delivered. */
	async function forgetReceived(caller: Caller, ids: ReadonlySet<string>): Promise<void> {
		/** The same plan when there is nothing to forget. */
		const forgotten = (plan: CrewPlanSaved) => {
			const delivered = withEventReceived(plan, caller.session, ids);
			// Another session's folder never holds these ids, and says nothing of them.
			const replies = delivered.replies.filter(each => each.session !== caller.session || ids.has(each.id));
			return replies.length === delivered.replies.length ? delivered : { ...delivered, replies };
		};
		const now = await readPlan(caller.repository);
		if (forgotten(now) !== now) await change(caller.repository, forgotten);
	}

	return {
		judge,
		personsQuestion,
		command: (caller, request) => request.command === "status" ? act(caller, request) : turn(caller.repository, () => act(caller, request)),
		note,
		present: (caller, ids) => forgetReceived(caller, ids).catch(() => {
			// The next beat looks again.
		}),
		inTurn: (repository, run) => turn(repository, run),
		facts,
		underWay,
		waiting,
		handOn,
		decisionsTold,
		read: async repository => await parts.includes(repository) ? viewOf(repository) : null,
		async decide(asked, whyNot = () => null) {
			const decision = readPlanDecision(asked);
			if (decision === null) return refused("The request names no decision this app knows.");
			const answer = await decided(decision.repository, () => decideNow(decision, whyNot), whyNot);
			parts.mergeDecided?.(decision.repository);
			return answer;
		},
		decideAsk: (decision, whyNot = () => null) => decided(decision.repository, () => answerAsk(decision), whyNot),
		async changeMerge(asked, whyNot = () => null) {
			const request = readCrewMergeRequest(asked);
			if (request === null) return refused("The request names no change to merging this app knows.");
			const answer = await decided(request.repository, () => mergeNow(request), whyNot);
			parts.mergeDecided?.(request.repository);
			return answer;
		},
		mergesChanged(repository) {
			void tell(repository).catch(() => {});
		},
		retell(repository) {
			void tell(repository).catch(() => {});
		},
		async changeWorkers(asked) {
			const request = readCrewWorkersRequest(asked);
			if (request === null) return refused("The request names no change to a plan this app knows.");
			const { repository, change: wanted } = request;
			return decided(repository, async () => {
				const other = parts.elsewhere();
				if (other !== null) return refused(other);
				if (wanted.kind === "add") return addWorkers(repository, wanted.worktrees, undefined, wanted.hold);
				if (wanted.kind === "answer-add") return adds.answer(repository, wanted.id, wanted.answer);
				if (!addedWorkers(await parts.saved.read(repository)).some(each => sameWorker(each, wanted.worker))) return refused(`${wanted.worker} was not added to the plan.`);
				await release(repository, [wanted.worker]);
				return DONE;
			}, () => null);
		},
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
			parts.mergeDecided?.(repository);
			await tell(repository);
			return DONE;
		},
		dispatchTold(state) {
			if (!state.failures.some(failure => failure.delegated !== undefined) && !state.workers.some(worker => worker.delegated !== undefined)) return;
			void hear(state).catch(() => {
				// The next change of Dispatch tells the same again.
			});
		},
		terminalChanged({ id, session }) {
			if (session?.state.kind === "running") return;
			for (const [repository, waited] of askers) if (waited.includes(id)) void tell(repository).catch(() => {});
		},
		pullRequestsRead: repository => evaluate(repository).catch(() => {
			// The next read looks again.
		}),
		reviewsChanged(repository) {
			void evaluate(repository).catch(() => {});
		},
	};
}
