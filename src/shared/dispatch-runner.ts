import { type AgentSetting, findAgent } from "./agent";
import { choiceOf, commandModels } from "./agent-model";
import { CREW_FAILED_KINDS, PAUSED, rowAgentProblem, delegatedBrief, noCrewPlan, withCrewEvent, withWorkerAgain } from "./crew-plan";
import { type ArenaList, type ArenaToolList, type NewArenaRequest, type NewArenaResult, type OfferedArenaTool, offeredArenaTools } from "./arenas";
import type { IssueUpdate, IssueUpdateResult } from "./bots";
import { type RaceHere, judgeRace, raceCommands } from "./race";
import { attemptAfterTurn, isRacing, stoppedAttempt } from "./race-attempt";
import { type QueuedRace, type RaceHost, makeRace } from "./race-runner";
import { settledRaces, withSettledRaces } from "./race-settle";
import { placesOf, racersOf, whyRaceTooWide } from "./racers";
import { type AgentSignInKinds, whyAgentMayNot } from "./agent-rules";
import { modelsApart } from "./agent-usage";
import { describeCommandLine } from "./command-line";
import { type Crew, type CrewSettings, type Role, crewFor } from "./crews";
import {
	type DispatchAnswer, type DispatchCrew, type DispatchFailure, type DispatchFix, type DispatchRequest, type DispatchState, type DispatchTask, type DispatchedWorker, type Implementer, type IssueRef, type PlanLimit, type QueueLine, type TaskRef,
	dispatchAgentRequest, dispatchWorktreeRequest, isFix, readDispatchRequest, sameTask, taskKey, taskName, taskRef, whyNotDispatched, withDispatchedWorker, worktreeOfIssue,
} from "./dispatch";
import { type DispatchCommand, type ProgramOf, dispatchedCommand, dispatchedName, notOfferedAgents, whyNotOffered, whySettingNotInRole } from "./dispatch-offer";
import {
	type DispatchQueueAnswer, type DispatchQueueChange, type DispatchQueueRequest, type QueuedTask, type SavedDispatches,
	QUEUE_LIMIT, readDispatchQueueRequest, waitsForNothing, withQueued,
} from "./dispatch-queue";
import { type QueueReadParts, type QueueReading, readQueue, withReadings } from "./dispatch-queue-reads";
import { messageOf } from "./error-message";
import type { AgentTurn } from "./follow-up";
import { type WorkerStack, heardIssue, heardPulls, mergeBaseFor, sameAddress, savedOnBlocker, workerStack } from "./stacked-start";
import type { NewWorktreeRequest, ReportedWorktree, Repository, WorktreeCommandResult } from "./model";
import { type PlanAmounts, type PlanReading, judgePlan, reserveOn } from "./plan-hold";
import type { Preferences } from "./preferences";
import type { KnownPulls } from "./known-pulls";
import type { PullRequestList } from "./pull-requests";
import { type SetupWait, afterSetup, setupExitOf, setupThenAgent, waitsForSetup } from "./setup-wait";
import { type OpenTerminalRequest, type OpenTerminalResult, type TerminalChange, type TerminalSession, WORKTREE_SETUP_SESSION_NAME } from "./terminal";
import type { Workflow, WorkflowList } from "./workflows";
import { assigneeRefusal } from "./worktree-commands";

/** What Dispatch reads of Settings. */
export type DispatchPreferences = Pick<Preferences, "agents" | "agentSignInKinds" | "crews" | "showOrchestration" | "planHoldPercent" | "orchestratorReservePercent">;

/**
 * What Dispatch does (issues 1091 and 1092). Every dispatched issue, and
 * every quick fix (issue 1233), joins its repository's saved queue. While a place is free, the first one that
 * waits for nothing starts: `timber new`, then setup and the agent in the
 * background, as Start work does when the issues board stays open. One that
 * fails never stops the rest. The main process and the mock engine run this
 * same code over their own parts, as they do the alerts (./status-notices.ts).
 *
 * An issue whose plan has too little left (issue 1230, ./plan-hold.ts) stays
 * queued, and others pass it. It is judged when its turn comes.
 *
 * An issue leaves the saved queue in the same write that saves its worker,
 * so a quit at any moment starts nothing twice. Something heard (a session's
 * end, pull requests, a fetch, a press) makes it look again. The only timer
 * runs while an issue waits for its plan, which nothing else tells of.
 *
 * Every rule stays Timber's: whether an issue may start, its branch, its
 * assignee, and its setup scripts.
 */
export interface DispatchParts extends QueueReadParts {
	/** The last known pull requests (./known-pulls.ts). */
	pulls: Pick<KnownPulls, "of" | "drop">;
	/** The repositories in the app's list, by path. */
	repositories(): Promise<readonly string[]>;
	/** Whether a repository is in the app's list. */
	includes(repository: string): Promise<boolean>;
	/** The repository as Timber lists it now, or null when it cannot be read. */
	find(repository: string): Promise<Repository | null>;
	/** The settings as saved now. */
	preferences(): Promise<DispatchPreferences>;
	/** The registry agent a command runs, following the file its executable leads to. */
	programOf: ProgramOf;
	workflows(repository: string): Promise<WorkflowList>;
	/** What Timber's settings say about waiting for setup, or null when they cannot be read. */
	setupWait(repository: string): Promise<SetupWait | null>;
	/** Run `timber new`. */
	create(request: NewWorktreeRequest): Promise<WorktreeCommandResult>;
	/** Open a session. `brief` is sent to the new agent once it is ready, with Enter (a quick fix's). */
	open(request: OpenTerminalRequest, brief?: string): Promise<OpenTerminalResult>;
	/** The sessions there are now. */
	sessions(): readonly TerminalSession[];
	/** The worktrees where an agent sleeps, by `Worktree.id`. */
	sleeping(): readonly string[];
	/** The repository as it was last listed, or null when it was not. */
	known(repository: string): Promise<Repository | null>;
	/** What Dispatch keeps, over a restart. */
	saved: {
		read(repository: string): Promise<SavedDispatches>;
		change(repository: string, next: (saved: SavedDispatches) => SavedDispatches): Promise<void>;
	};
	/** Whether the sessions are known and stay: false while the app starts and quits, when nothing starts and no place is freed. */
	ready(): boolean;
	/** Why another running copy of the app has the queue, or null when this one does. */
	elsewhere(): string | null;
	/** Where Dispatch stands in a repository changed. */
	tell(state: DispatchState): void;
	/** `timber new` ended, so the repository should be read again. */
	changed(repository: string): void;
	/**
	 * Set the branch `gh pr create` opens a branch's pull request into
	 * (`gh-merge-base`, issue 1241), or unset it with null, only where it is
	 * `onlyIf` (null for unset) or `next` already. Answers false where it is
	 * another value, which stays.
	 */
	setMergeBase(repository: string, branch: string, next: string | null, onlyIf: string | null): Promise<boolean>;
	/** The plan limits of the account a saved row, or a workflow's command as a row, runs on, or null when they are not read. */
	planFor(row: AgentSetting): Promise<PlanReading | null>;
	/** The account a row runs on, or null when it cannot be told. */
	accountFor(row: AgentSetting): string | null;
	/** The saved agents of the orchestrators that run or sleep, in every repository. */
	orchestrators(): readonly string[];
	/** Timber's arenas, which a race (issue 1244) runs as. */
	arenas: {
		list(repository: string): Promise<ArenaList>;
		tools(repository: string): Promise<ArenaToolList>;
		create(request: NewArenaRequest): Promise<NewArenaResult>;
	};
	/** Run `__app-issue-update`: a raced issue is assigned by it, since `arena new` assigns none. */
	updateIssue(repository: string, key: string, update: IssueUpdate): Promise<IssueUpdateResult>;
	/** Send the follow-ups that can go (issue 1239): a worker sent back takes a free place before a queued issue does. */
	sendBacks?(repository: string): Promise<void>;
	/** Start the reviews that can go (issue 1245): a reviewer takes a free place before a queued issue does. */
	reviews?(repository: string): Promise<void>;
	/** The time, and the timer that looks at a held plan again. The system's by default; tests stand in. */
	clock?: DispatchClock;
}

export interface DispatchClock {
	now(): number;
	/** Run once after so many milliseconds. Answers what calls it off. */
	later(milliseconds: number, run: () => void): () => void;
}

export const SYSTEM_CLOCK: DispatchClock = {
	now: Date.now,
	later(milliseconds, run) {
		const timer = setTimeout(run, milliseconds);
		return () => clearTimeout(timer);
	},
};

/** The mark of the orchestrator's worker on the queued task of this issue, when it has one. */
function delegatedMark(queue: readonly QueuedTask[], issue: TaskRef): Pick<DispatchTask, "delegated"> {
	const worker = queue.find(task => sameTask(task, issue))?.delegated;
	return worker === undefined ? {} : { delegated: worker };
}

/** What is saved after the person removed a queued task, unless its turn began. `wait` is told of one the orchestrator handed out. */
function removed(saved: SavedDispatches, task: QueuedTask, current: boolean): SavedDispatches {
	if (current) return saved;
	const next = { ...saved, queue: without(saved.queue, task) };
	const { delegated: worker } = task;
	if (worker === undefined || saved.crewPlan === undefined) return next;
	return { ...next, crewPlan: withCrewEvent(saved.crewPlan, { type: "failed", worker, text: "The person removed it from the queue." }) };
}

/** How often a held plan is read again, at most: as often as its client may be asked. */
export const PLAN_RECHECK_MILLISECONDS = 5 * 60_000;

/** What an issue's plan says: the limit that holds it, or that none can be read. */
interface PlanFound {
	limit?: PlanLimit;
	unknown?: true;
}

/** What judging a plan reads, however many issues are judged. `workflows` is null where none of them runs a workflow's own agent. */
interface PlanSources {
	agents: readonly AgentSetting[];
	kinds: AgentSignInKinds;
	workflows: WorkflowList | null;
	amounts: PlanAmounts;
}

/** An issue's command as a saved row: its agent's, or its workflow's own. */
function rowOf(issue: DispatchTask, agents: readonly AgentSetting[], { executable, arguments: args, chosen }: DispatchCommand): AgentSetting | null {
	if (issue.agent !== null) return findAgent(agents, issue.agent);
	return { name: dispatchedName(issue), command: describeCommandLine([executable, ...args]), ...(chosen === undefined ? {} : { agent: chosen }) };
}

export interface DispatchRunner {
	/** Check the request and queue its issues. The work goes on after the answer. */
	dispatch(request: DispatchRequest): Promise<DispatchAnswer>;
	/** Queue a task of the orchestrator's plan, in the same write as `mark` (issue 1238). Answers why not, or null. */
	delegate(repository: string, task: DispatchTask, mark: (saved: SavedDispatches) => SavedDispatches): Promise<string | null>;
	/** What `delegate` would hold a race to now (issue 1325), so a plan is judged by it before approval. */
	raceHere(repository: string): Promise<RaceHere>;
	/** Change the limit, start or remove a queued issue, or read again what they wait for. */
	changeQueue(request: DispatchQueueRequest): Promise<DispatchQueueAnswer>;
	/** Where Dispatch stands, or null for a repository not in the list. */
	read(repository: string): Promise<DispatchState | null>;
	/** Hear every change of a session: a setup that ended lets its agent start, an agent that ended frees its place, and a session that runs after all ends the word that it did not start. */
	terminalChanged(change: TerminalChange): void;
	/** Hear a read of a repository's pull requests that was taken: its entries move the stacks. */
	pullRequestsRead(repository: string, list: Extract<PullRequestList, { ok: true }>): void;
	/** A fetch of the repository ended. */
	fetched(repository: string): void;
	/** Hear every listing that worked: a queued issue that has a worktree by now leaves the queue. */
	listed(repositories: readonly Repository[]): void;
	/** The queues may go on, or an agent went to sleep or was let go: look at every repository again. With `reread`, also at what the waiting issues wait for. */
	resume(reread: boolean): void;
	/** The saved workers changed outside a dispatch, as when a worktree was removed. */
	workersChanged(repository: string): void;
	/** Keep on the worker of a worktree what it reported, or the answer it got (issue 1242). Nothing for a worktree with no worker. */
	said(repository: string, worktree: string, said: Pick<DispatchedWorker, "report" | "lastAnswer">): Promise<void>;
	/**
	 * Give the worker of a worktree a place for a follow-up (issue 1239), when
	 * it gave its own up with its pull request or its agent's end. Answers
	 * what takes it back when nothing was typed, or null with no place free.
	 */
	sendBack(repository: string, worktree: string): Promise<{ undo(): Promise<void> } | null>;
	/**
	 * Hold the place of the worker of a worktree while another agent takes it
	 * over (issue 1247), taking one where it gave its own up. Until one of the
	 * two is called, ending its agent neither frees the place nor says it
	 * finished, and a quit leaves one that the next launch frees and names.
	 * Answers null with no place free. A worktree with no worker holds none.
	 */
	takeOver(repository: string, worktree: string): Promise<TakeOverPlace | null>;
	/** Claim a place for a worktree's reviewer (issue 1245). Answers what gives the claim up, or null when none is free. */
	review(repository: string, worktree: string): Promise<(() => void) | null>;
	/** A worker's agent started a turn or ended one: one sent back gives its place up at the end of its turn. */
	turn(repository: string, worktree: string, turn: AgentTurn): void;
	/** Read what became of the races of a repository (issue 1244), as after a pick. */
	settle(repository: string): Promise<void>;
	/** Drop what is remembered of a repository that left the list. Nothing queued in it is started. */
	forget(repository: string): void;
}

/** A worker's place while another agent takes it over. */
export interface TakeOverPlace {
	/** The new agent runs: the worker is its, with its old report gone. */
	started(agent: { agent: string; model?: string; effort?: string }): Promise<void>;
	/** No agent started: the place is freed, and why is said as a start that failed is. */
	failed(message: string): Promise<void>;
	/** Nothing was closed: the worker is as it was. */
	undo(): Promise<void>;
}

/** What is remembered of one repository while the app runs. */
interface Line {
	repository: string;
	failures: DispatchFailure[];
	/** The issue whose worktree is being made. */
	current: QueuedTask | null;
	/** The issues Start now was pressed on, in turn. */
	now: TaskRef[];
	/** Issues that left the queue though the file could not be saved, so none starts again. */
	dropped: TaskRef[];
	/** Workers that could not be saved. */
	unsaved: DispatchedWorker[];
	/** The worktrees whose merge was heard, so each sets off one read of what waits for it. */
	merged: Set<string>;
	/** The worktrees whose agent was seen, so its end is known from one that did not come back after a restart. */
	seen: Set<string>;
	/** The worktrees whose agent is about to start, maybe after setup. */
	pending: Set<string>;
	/** The workers being given a place for a follow-up, until it is saved. */
	claims: Set<string>;
	/** The worktrees being given a place for a reviewer (issue 1245), until its session is open. */
	reviewing: Set<string>;
	/** What the waiting issues wait for should be read again. */
	due: boolean;
	/** Why each queued issue Dispatch does not start is held (issue 1232), by `taskKey`, or null to judge the queue again. */
	held: Promise<Map<string, string>> | null;
	/** The queued issues whose plan had too little left when last judged (issue 1230), by `taskKey`. */
	low: Map<string, PlanLimit>;
	/** The queued issues whose plan limits could not be read when last judged, by `taskKey`. */
	unknown: Set<string>;
	/** Calls off the timer that looks at a held plan again, or null when none runs. */
	wake: (() => void) | null;
	working: boolean;
	again: boolean;
	/** The repository left the list while an issue's worktree was made. Dispatching in it again, once added back, joins the same line. */
	gone: boolean;
	/** The state last told, as text, so only a change is told. */
	told: string;
	/** The last reading of its races, so two never write at once. */
	settling: Promise<void>;
}

/** Where a repository's queue stands at one moment. */
interface View extends SavedDispatches {
	taken: number;
	/** What would start now, in turn. */
	next: QueuedTask[];
	/** A race (issue 1244) that waits for more places, which the tasks after it may not take, or null. */
	waits: QueuedTask | null;
	/** Why each issue of the queue that is held is, by `taskKey`. */
	held: Map<string, string>;
}

/** The failures that are over once a session runs in their worktree: setup was run again, or an agent started after all. */
function endedBy({ kind, name }: TerminalSession): readonly DispatchFailure["kind"][] {
	if (kind === "agent") return ["agent", "held-back"];
	// Other Timber commands run in a session of this kind too.
	return kind === "timber" && name.startsWith(WORKTREE_SETUP_SESSION_NAME) ? ["setup", "stopped"] : [];
}

const refused = (message: string): DispatchAnswer => ({ outcome: "refused", message: `${message} Nothing was started.` });
const unchanged = (message: string): DispatchQueueAnswer => ({ outcome: "refused", message });
const without = <Ref extends TaskRef>(tasks: readonly Ref[], task: TaskRef) => tasks.filter(other => !sameTask(other, task));
const has = (tasks: readonly TaskRef[], task: TaskRef) => tasks.some(other => sameTask(other, task));

/** Whether a task has its worktree already: an issue one linked to it, a quick fix one on its branch. */
const hasWorktree = (worktrees: Repository["worktrees"], task: TaskRef) => isFix(task) ? worktrees.some(worktree => worktree.branch === task.branch) : worktreeOfIssue(worktrees, task) !== undefined;

/** What a failure says it is about: an issue by its name, a quick fix whole, so its brief is not lost. */
function about(task: DispatchTask): (IssueRef | DispatchFix) & Pick<DispatchTask, "delegated"> {
	const delegated = task.delegated === undefined ? {} : { delegated: task.delegated };
	if (!isFix(task)) return { tracker: task.tracker, key: task.key, ...delegated };
	const { branch, brief, agent, workflow } = task;
	return { branch, brief, agent, workflow, ...choiceOf(task), ...racersOf(task), ...delegated };
}

/** What the new agent is sent: a quick fix's brief, or for a task of the orchestrator's plan its brief with the app's line on top. */
function briefToSend(task: DispatchTask): string | undefined {
	if (task.delegated === undefined || task.brief === undefined) return isFix(task) ? task.brief : undefined;
	return delegatedBrief(isFix(task) ? null : task, task.brief);
}

/** A worker as it is once its place is free. */
function withoutPlace({ place: _place, back: _back, ...worker }: DispatchedWorker): DispatchedWorker {
	return worker;
}

/** What `timber new` said went wrong, when it made no worktree. */
function notCreated(task: DispatchTask, result: Exclude<WorktreeCommandResult, { outcome: "succeeded" }>): DispatchFailure {
	const message = result.outcome === "cancelled" ? "timber new was cancelled." : result.failure.diagnostic;
	const assignees = assigneeRefusal(result);
	return { ...about(task), kind: "not-created", message, ...(assignees === null ? {} : { assignees }) };
}

/** That the worktree is there but the issue is not the person's, or null when it is or was not asked about. */
function notAssigned(task: DispatchTask, result: Extract<WorktreeCommandResult, { outcome: "succeeded" }>): DispatchFailure | null {
	// A quick fix asks for no assignee.
	if (isFix(task)) return null;
	const { tracker, key } = task;
	const { assignment, worktree } = result;
	if (assignment !== undefined && assignment.result !== "failed" && assignment.result !== "not-attempted") return null;
	const message = assignment === undefined ? "Timber did not say whether it was." : assignment.diagnostic ?? "Timber gave no reason.";
	return { tracker, key, kind: "not-assigned", message, worktree: worktree.path };
}

/** The model picked for an issue, else the one its command sets, or null for the agent's own. */
const modelOf = ({ model }: DispatchTask, { executable, arguments: args, chosen }: DispatchCommand): string | null =>
	model ?? commandModels(executable, args, chosen)?.fixedModel ?? null;

export function createDispatchRunner(parts: DispatchParts): DispatchRunner {
	const clock = parts.clock ?? SYSTEM_CLOCK;
	/** When a worker made now was made (issue 1248). */
	const since = () => new Date(clock.now()).toISOString();
	const lines = new Map<string, Line>();
	/** Who waits for a setup session to end, by its id. */
	const waiting = new Map<string, (exit: number | null) => void>();
	/** The repository of each agent session heard running. */
	const agents = new Map<string, string>();

	const lineOf = (repository: string): Line => {
		const line = lines.get(repository) ?? {
			repository, failures: [], current: null, now: [], dropped: [], unsaved: [], merged: new Set(), seen: new Set(), pending: new Set(), claims: new Set(), reviewing: new Set(), due: false, held: null, low: new Map(), unknown: new Set(), wake: null, working: false, again: false, gone: false, told: "", settling: Promise.resolve(),
		};
		lines.set(repository, line);
		return line;
	};

	const hasPull = ({ repository }: Line, worktree: string) => Boolean(parts.pulls.of(repository, worktree).pull);

	/** A worktree made at this path: what was known of one there before is another's. */
	function madeAnew(repository: string, worktree: string): void {
		const line = lineOf(repository);
		parts.pulls.drop(repository, worktree);
		line.merged.delete(worktree);
		line.seen.delete(worktree);
	}

	/** Whether a worker holds a place: it has no pull request, or was sent back, and it was given one that nothing ended yet, or an agent runs or sleeps there. */
	const holds = (line: Line, live: ReadonlySet<string>, { worktree, place, back, added }: DispatchedWorker) =>
		// One added to the plan that Dispatch did not make never counted (issue 1341). Its place only notices its end.
		added !== "outside" && (line.claims.has(worktree) || ((back !== undefined || !hasPull(line, worktree)) && (place !== undefined || live.has(worktree) || line.pending.has(worktree))));

	/** Whether a worker may work again now: it holds a place, needs none, or one is free. */
	const fits = (line: Line, live: ReadonlySet<string>, worker: DispatchedWorker, repository: string, { limit, workers }: SavedDispatches) =>
		worker.added === "outside" || holds(line, live, worker) || takenBy(repository, line, live, workers) < limit;

	/** The worktrees a reviewer has a place in: one that runs, or is being started. */
	const reviewersIn = (repository: string, line: Line) => new Set([
		...line.reviewing,
		...parts.sessions().filter(session => session.repository === repository && session.reviewer === true && session.state.kind === "running" && session.endedAgent === undefined).map(({ path }) => path),
	]);

	/** How many places are taken, by workers, by reviewers, and by the worktree being made. */
	const takenBy = (repository: string, line: Line, live: ReadonlySet<string>, workers: readonly DispatchedWorker[]) =>
		[...workers, ...line.unsaved].filter(worker => holds(line, live, worker)).length + reviewersIn(repository, line).size + (line.current === null ? 0 : placesOf(line.current));

	/** The workflow an issue names, as listed now, or null. */
	const workflowNamed = (list: WorkflowList | null, name: string | null): Workflow | null => list?.ok ? list.workflows.find(candidate => candidate.name === name) ?? null : null;

	/** Why Dispatch does not start an issue, or null. With a workflow's own agent and the list not read, what it would start is not known: it keeps waiting. */
	function barredBy(issue: DispatchTask, agents: readonly AgentSetting[], kinds: AgentSignInKinds, workflows: WorkflowList | null, tools: readonly OfferedArenaTool[] | null): string | null {
		// A race is held whole when any one of its agents may not race.
		if (issue.racers !== undefined) {
			const judged = judgeRace(issue.racers, agents, { programOf: parts.programOf, kinds, tools, by: issue.delegated === undefined ? "dispatch" : "app" });
			return judged.ok ? null : judged.why;
		}
		// One the orchestrator hands out is started by the app, not picked by a person: its provider's rule says whether it may be.
		if (issue.delegated !== undefined) return rowAgentProblem({ agent: issue.agent ?? "", ...choiceOf(issue) }, { agents, kinds, programOf: parts.programOf });
		if (issue.agent === null && issue.workflow !== null && workflows?.ok === false) return workflows.message;
		return whyNotOffered(issue, agents, workflowNamed(workflows, issue.workflow), parts.programOf, kinds);
	}

	/** A crew's implementer, or a label rule's agent, with whether it is still saved and may hold the role. */
	function judgedImplementer<Held extends Role>(role: Held, agents: readonly AgentSetting[], kinds: AgentSignInKinds): Held & Implementer {
		const setting = findAgent(agents, role.agent);
		if (setting === null) return { ...role, deleted: true };
		const why = whySettingNotInRole("implementer", setting, parts.programOf, kinds);
		return why === null ? role : { ...role, why };
	}

	/** What Dispatch is told of one crew: its implementer and its label rules, each judged. */
	function judgedCrew(crew: Crew, agents: readonly AgentSetting[], kinds: AgentSignInKinds): Omit<DispatchCrew, "name"> {
		const judged = <Held extends Role>(role: Held) => judgedImplementer(role, agents, kinds);
		return {
			...(crew.implementer === undefined ? {} : { implementer: judged(crew.implementer) }),
			...(crew.rules === undefined ? {} : { labelRules: crew.rules.map(judged) }),
		};
	}

	/** Why Dispatch does not start each of these issues, from the agents and workflows as they are now. */
	async function judge(repository: string, issues: readonly DispatchTask[]): Promise<(string | null)[]> {
		// Workflows run Timber to be listed: only an issue with a workflow's own agent needs them.
		const own = issues.some(issue => issue.agent === null && issue.workflow !== null);
		const [{ agents, agentSignInKinds: kinds }, workflows, tools] = await Promise.all([parts.preferences(), own ? parts.workflows(repository) : null, arenaToolsFor(repository, issues)]);
		return issues.map(issue => barredBy(issue, agents, kinds, workflows, tools));
	}

	/** The tools the Timber found runs in an arena, read only where one of the tasks is a race. */
	const arenaToolsFor = async (repository: string, tasks: readonly DispatchTask[]): Promise<OfferedArenaTool[] | null> =>
		tasks.some(task => task.racers !== undefined) ? offeredArenaTools(await parts.arenas.tools(repository)) : null;

	/** Why each queued issue is held, judged once until something may have changed it. */
	function heldIn(repository: string): Promise<Map<string, string>> {
		const line = lineOf(repository);
		return line.held ??= (async () => {
			const { queue } = await parts.saved.read(repository);
			const reasons = await judge(repository, queue);
			return new Map(queue.flatMap((issue, index) => reasons[index] === null ? [] : [[taskKey(issue), reasons[index]!] as const]));
		})().catch((error: unknown) => {
			line.held = null;
			throw error;
		});
	}

	/** Hold an issue from now on. Added to what was judged, so it is not picked again at once. */
	async function hold(repository: string, issue: TaskRef, why: string): Promise<void> {
		const held = new Map(await heldIn(repository)).set(taskKey(issue), why);
		lineOf(repository).held = Promise.resolve(held);
	}

	/** Read what judging the plans of these issues needs, once for all of them. */
	async function planSources(repository: string, issues: readonly DispatchTask[]): Promise<PlanSources> {
		// Workflows run Timber to be listed: only a workflow's own agent needs them.
		const own = issues.some(issue => issue.agent === null && issue.workflow !== null);
		const [{ agents, agentSignInKinds: kinds, planHoldPercent: floor, orchestratorReservePercent: reserve }, workflows] = await Promise.all([parts.preferences(), own ? parts.workflows(repository) : null]);
		return { agents, kinds, workflows, amounts: { floor, reserve } };
	}

	/** What the plan of a task's agent says now: for a race, of each of its agents, and one that is low holds it all. */
	async function planOf(sources: PlanSources, issue: DispatchTask): Promise<PlanFound> {
		if (issue.racers === undefined) return agentPlan(sources, issue);
		const found = await Promise.all(issue.racers.map(racer => agentPlan(sources, { ...issue, ...racer, workflow: null })));
		return { ...found.find(each => each.limit !== undefined), ...(found.some(each => each.unknown) ? { unknown: true as const } : {}) };
	}

	/** What the plan of one agent says now. */
	async function agentPlan({ agents, kinds, workflows, amounts }: PlanSources, issue: DispatchTask): Promise<PlanFound> {
		const command = dispatchedCommand(issue, agents, workflowNamed(workflows, issue.workflow));
		const row = command === null ? null : rowOf(issue, agents, command);
		if (row === null || (amounts.floor === 0 && amounts.reserve === 0)) return {};
		const plan = await parts.planFor(row);
		if (plan === null) return { unknown: true };
		const model = modelOf(issue, command!);
		const judged = judgePlan(plan, { model, apart: modelsApart(plan.agent), floor: amounts.floor, reserve: reserveOn(plan, parts.orchestrators(), agents, row => parts.accountFor(row), amounts.reserve) }, clock.now());
		if (judged.state !== "low") return judged.state === "unknown" ? { unknown: true } : {};
		const why = whyAgentMayNot({ agent: plan.agent, name: plan.name, act: "start", by: "dispatch", inApprovedPlan: false, plan: judged }, { agentFollowUpsOff: [], agentSignInKinds: kinds });
		return why === null ? {} : { limit: { why, resetsAt: judged.resetsAt } };
	}

	/** Judge one issue's plan, and keep what it said. A read that fails says nothing of it, so it is never held by it. */
	async function judgePlanOf(repository: string, issue: DispatchTask, sources = planSources(repository, [issue])): Promise<void> {
		const { limit, unknown } = await sources.then(read => planOf(read, issue)).catch((): PlanFound => ({ unknown: true }));
		const { low, unknown: unread } = lineOf(repository);
		const key = taskKey(issue);
		if (limit === undefined) low.delete(key);
		else low.set(key, limit);
		if (unknown) unread.add(key);
		else unread.delete(key);
	}

	/** Forget what an issue's plan said, as it leaves the queue or gets another agent. */
	function forgetPlan({ low, unknown }: Line, issue: TaskRef): void {
		low.delete(taskKey(issue));
		unknown.delete(taskKey(issue));
	}

	/** Ask again about every issue its plan holds, which stays held until the answer is in. Answers those asked. */
	async function judgeHeldPlans(repository: string, line: Line): Promise<TaskRef[]> {
		// One Start now was pressed on waits for no client: the others are asked once it started.
		if (line.low.size === 0 || line.now.length > 0 || !await enabled() || !parts.ready()) return [];
		const again = (await parts.saved.read(repository)).queue.filter(issue => line.low.has(taskKey(issue)));
		if (again.length === 0) return [];
		const sources = planSources(repository, again);
		await Promise.all(again.map(issue => judgePlanOf(repository, issue, sources)));
		return again.map(taskRef);
	}

	/** While an issue waits for nothing but its plan, look again when it resets, and no later than it may have changed. */
	async function setWake(repository: string, line: Line): Promise<void> {
		const on = line.low.size > 0 && await enabled();
		const queue = on ? (await parts.saved.read(repository)).queue : [];
		// Nothing is awaited from here, so one timer at most is left.
		line.wake?.();
		line.wake = null;
		if (line.gone || !parts.ready()) return;
		const waiting = queue.filter(issue => waitsForNothing(issue)).flatMap(issue => line.low.get(taskKey(issue)) ?? []);
		if (waiting.length === 0) return;
		const now = clock.now();
		const resets = waiting.map(({ resetsAt }) => Date.parse(resetsAt ?? "")).filter(time => time > now);
		line.wake = clock.later(Math.min(now + PLAN_RECHECK_MILLISECONDS, ...resets) - now, () => {
			line.wake = null;
			pump(repository);
		});
	}

	async function look(repository: string): Promise<View> {
		const saved = await parts.saved.read(repository);
		const on = await enabled();
		const live = await liveIn(repository);
		let held = await heldIn(repository);
		// Nothing is awaited from here, so what is counted is of one moment.
		const line = lineOf(repository);
		// Pause (issue 1238) holds only what still waits: a worktree already made gets its agent.
		if (saved.crewPlan?.paused) held = new Map([...held, ...saved.queue.filter(task => task.delegated !== undefined).map(task => [taskKey(task), PAUSED] as const)]);
		for (const path of live) line.seen.add(path);
		const { current } = line;
		const queue = saved.queue.filter(issue => !has(line.dropped, issue));
		// A held issue takes no place, and Start now on it is over.
		line.now = line.now.filter(issue => !held.has(taskKey(issue)));
		// One its plan holds takes no place either, until Start now is pressed on it.
		const rest = (current === null ? queue : without(queue, current)).filter(issue => !held.has(taskKey(issue)) && (!line.low.has(taskKey(issue)) || has(line.now, issue)));
		const now = on ? line.now.flatMap(ref => rest.find(issue => sameTask(issue, ref)) ?? []) : [];
		const taken = takenBy(repository, line, live, saved.workers);
		const free = saved.limit - taken - now.reduce((sum, issue) => sum + placesOf(issue), 0);
		const { ready, waits } = inTurn(on ? rest.filter(issue => !has(now, issue) && waitsForNothing(issue)) : [], free, saved.limit);
		return { ...saved, queue, taken, next: [...now, ...ready], waits, held };
	}

	/**
	 * The queued tasks that fit in the free places, in turn. A race (issue
	 * 1244) that could run at this limit and does not fit yet keeps those
	 * after it from taking its places; one wider than the limit is passed.
	 */
	function inTurn(queue: readonly QueuedTask[], free: number, limit: number): { ready: QueuedTask[]; waits: QueuedTask | null } {
		const ready: QueuedTask[] = [];
		let left = free;
		for (const task of queue) {
			const takes = placesOf(task);
			if (takes <= left) {
				ready.push(task);
				left -= takes;
			} else if (takes > 1 && takes <= limit) return { ready, waits: task };
		}
		return { ready, waits: null };
	}

	/** The crews as `DispatchState` has them, with the name of the one the repository uses, and nothing when none is saved. */
	function judgedCrews(settings: CrewSettings, repository: string, agents: readonly AgentSetting[], kinds: AgentSignInKinds): Pick<DispatchState, "crews" | "crew"> {
		if (settings.list.length === 0) return {};
		const crews = settings.list.map(crew => ({ name: crew.name, ...judgedCrew(crew, agents, kinds) }));
		const own = crewFor(settings, repository)?.name;
		return { crews, ...(own === undefined ? {} : { crew: own }) };
	}

	/** Whether queued issues may start by themselves: Orchestration is on. */
	const enabled = async () => (await parts.preferences()).showOrchestration;

	/** The paths of a repository's worktrees where an agent runs or sleeps. */
	async function liveIn(repository: string): Promise<Set<string>> {
		const listed = (await parts.known(repository))?.worktrees ?? [];
		// Nothing is awaited between the two reads: a session put to sleep or woken is in one of them throughout.
		const asleep = new Set(parts.sleeping());
		const running = parts.sessions().filter(session => session.repository === repository && session.kind === "agent" && session.reviewer !== true && session.state.kind === "running");
		return new Set([...running, ...listed.filter(worktree => asleep.has(worktree.id))].map(({ path }) => path));
	}

	async function stateOf(repository: string): Promise<DispatchState> {
		const { agents, agentSignInKinds: kinds, crews } = await parts.preferences();
		const notOffered = notOfferedAgents(agents, parts.programOf, kinds);
		const { workers, queue, limit, taken, next, held } = await look(repository);
		const line = lineOf(repository);
		const { failures, current, now } = line;
		// A quick fix that could not be saved still has its card while the app runs.
		const unsaved = line.unsaved.filter(worker => isFix(worker) && !workers.some(other => other.worktree === worker.worktree));
		return structuredClone({
			repository, starting: current === null ? [] : [current, ...next].map(taskRef), failures, workers: [...workers, ...unsaved],
			queue: queue.map(issue => ({ ...lineFor(line, issue, held, has(now, issue), limit), ...(issue.racers === undefined ? {} : { commands: raceCommands(issue, agents) }) })), limit, taken, notOffered,
			...judgedCrews(crews, repository, agents, kinds),
		});
	}

	/** A queued issue with what the board says of it. What its plan said matters no more once Start now was pressed. */
	function lineFor(line: Line, issue: QueuedTask, held: ReadonlyMap<string, string>, now: boolean, places: number): QueueLine {
		const key = taskKey(issue);
		const why = held.get(key) ?? (now ? undefined : whyTooWide(issue, places));
		if (held.has(key)) return { ...issue, now, held: held.get(key)! };
		// A race too wide for the limit waits as one its plan holds does: Start anyway starts it.
		const limit = why !== undefined ? { why, resetsAt: null } : now ? undefined : line.low.get(key);
		return { ...issue, now, ...(limit === undefined ? {} : { limit }), ...(line.unknown.has(key) ? { limitUnknown: true } : {}) };
	}

	// One at a time, so a state read earlier is never told after a later one.
	let telling: Promise<void> = Promise.resolve();
	const tell = (repository: string) => {
		telling = telling.then(async () => {
			if (!await parts.includes(repository)) return;
			const state = await stateOf(repository);
			const line = lineOf(repository);
			const text = JSON.stringify(state);
			if (text === line.told) return;
			line.told = text;
			parts.tell(state);
		}).catch(() => {
			// The next change tells the whole state again.
		});
		return telling;
	};

	function fail(repository: string, failure: DispatchFailure): void {
		// The repository left the list meanwhile: nothing shows it any more.
		const line = lines.get(repository);
		if (line === undefined || line.gone) return;
		line.failures = [...line.failures, failure];
		void tell(repository);
	}

	/** How a setup session ended: its exit code, or null when it was closed or a signal stopped it. */
	async function setupEnded(id: string): Promise<number | null> {
		const session = parts.sessions().find(candidate => candidate.id === id);
		const exit = session === undefined ? null : setupExitOf(session);
		// Nothing is awaited between the read and the wait, so one that ends meanwhile is still heard.
		return exit === undefined ? new Promise(resolve => waiting.set(id, resolve)) : exit;
	}

	/** Open a session in the worktree, and answer its id, or why it did not start. */
	async function open(request: OpenTerminalRequest, brief?: string): Promise<{ id: string } | { problem: string }> {
		try {
			const result = await (brief === undefined ? parts.open(request) : parts.open(request, brief));
			return result.outcome === "opened" ? { id: result.session.id } : { problem: result.message };
		} catch (error) {
			return { problem: messageOf(error) };
		}
	}

	/** Setup in a session of its own when Timber left it to the app, then the agent beside it, or after it when Timber's settings say `wait_for_setup`. Setup that does not start holds no agent back (issue 1406). Answers whether the agent started. */
	async function startSessions(repository: string, issue: DispatchTask, chosen: Workflow | null, worktree: ReportedWorktree, setupSkipped: boolean): Promise<boolean> {
		const { workflow } = issue;
		const problem = (kind: "setup" | "agent" | "held-back", message: string) => fail(repository, { ...about(issue), kind, message, worktree: worktree.path });
		// The pane gives each session its real size once it shows.
		const request = { repository, worktree: worktree.path, cols: 80, rows: 24 };
		let started = false;
		const start = async () => {
			// Setup can take minutes, and the agent is found by its name as it opens: its command may be another by now.
			const barred = await judge(repository, [issue]).then(([why]) => why ?? null, messageOf);
			if (barred !== null) return problem("agent", barred);
			const agent = await open({ ...request, ...dispatchAgentRequest(issue, chosen) }, briefToSend(issue));
			if ("problem" in agent) problem("agent", agent.problem);
			else started = true;
		};
		await setupThenAgent({
			openSetup: !setupSkipped ? null : async () => {
				const setup = await open({ ...request, timberWorktreeSetup: workflow === null ? {} : { workflow } });
				// Held in an object, so that answering does not wait for setup to end.
				if ("id" in setup) return { ended: setupEnded(setup.id) };
				problem("setup", setup.problem);
				return null;
			},
			hold: {
				waits: async () => {
					const rule = await parts.setupWait(repository).catch(() => null);
					return rule !== null && waitsForSetup(rule, workflow);
				},
				until: async ({ ended }) => afterSetup(await ended, { start, heldBack: async reason => problem("held-back", reason) }),
			},
			start,
		});
		return started;
	}

	/** Start the worker's sessions with `start`, and free its place when no agent started. The next issue's worktree is made meanwhile. */
	async function follow(repository: string, path: string, start: () => Promise<boolean>): Promise<void> {
		const line = lineOf(repository);
		line.pending.add(path);
		const started = await start().catch(() => false);
		if (started) {
			line.seen.add(path);
			const keep = (list: readonly DispatchedWorker[]) => list.map(worker => worker.worktree === path && worker.place === "starting" ? { ...worker, place: true as const } : worker);
			line.unsaved = keep(line.unsaved);
			// Not saved, the place still ends with the agent.
			await parts.saved.change(repository, saved => ({ ...saved, workers: keep(saved.workers) })).catch(() => {});
		}
		// With none started, the place is freed at the next look, or at the next launch when the app is quitting.
		line.pending.delete(path);
		pump(repository);
	}

	/** Why a quick fix's branch cannot be queued: a worktree is on it, or another fix waits for it. The same fix again keeps its place. */
	async function whyBranchTaken(repository: string, fixes: readonly DispatchFix[], queue: readonly QueuedTask[]): Promise<string | null> {
		const listed = await parts.find(repository).catch(() => null);
		for (const fix of fixes) {
			if (listed !== null && hasWorktree(listed.worktrees, fix)) return `A worktree is on the branch ${fix.branch} already.`;
			if (queue.some(other => isFix(other) && other.branch === fix.branch && other.brief !== fix.brief)) return `A quick fix on the branch ${fix.branch} is queued already.`;
		}
		return null;
	}

	/** Take an issue out of the queue, in the same write as its workers when it has any. Answers whether it was still in it, and why the change could not be saved, or null. */
	async function leave(repository: string, issue: TaskRef, added: readonly DispatchedWorker[] = []): Promise<{ left: boolean; unsaved: string | null }> {
		const line = lineOf(repository);
		line.now = without(line.now, issue);
		forgetPlan(line, issue);
		let left = !has(line.dropped, issue);
		try {
			await parts.saved.change(repository, saved => {
				left &&= has(saved.queue, issue);
				return { ...saved, queue: without(saved.queue, issue), workers: added.reduce(withDispatchedWorker, saved.workers) };
			});
			return { left, unsaved: null };
		} catch (error) {
			line.dropped = [...without(line.dropped, issue), taskRef(issue)];
			line.unsaved = added.reduce(withDispatchedWorker, line.unsaved);
			return { left, unsaved: messageOf(error) };
		}
	}

	/** Take an issue out of the queue and say why, unless something else took it out first. */
	async function leaveWith(repository: string, failure: DispatchFailure): Promise<void> {
		if ((await leave(repository, failure)).left) fail(repository, failure);
	}

	/** Why the issue is held (`barred`) or cannot start as it was chosen (`why`), from the agents and workflows as they are now, and the workflow. */
	async function checked(repository: string, issue: DispatchTask): Promise<{ barred: string | null; why: string | null; workflow: Workflow | null }> {
		const [{ agents: saved, agentSignInKinds: kinds }, workflows] = await Promise.all([parts.preferences(), issue.workflow === null ? null : parts.workflows(repository)]);
		return { barred: barredBy(issue, saved, kinds, workflows, await arenaToolsFor(repository, [issue])), why: whyNotDispatched(issue, saved, workflows), workflow: workflowNamed(workflows, issue.workflow) };
	}

	/** Whether the issue whose turn it is may still start: it was not removed, and its place was not taken meanwhile. */
	async function stillNext(repository: string, issue: QueuedTask): Promise<boolean> {
		const { queue, taken, limit, held } = await look(repository);
		const line = lineOf(repository);
		if (!parts.ready() || line.gone || !has(queue, issue) || held.has(taskKey(issue))) return false;
		// Its own turn is counted among those taken.
		return (has(line.now, issue) || taken <= limit) && await enabled() && parts.ready() && !line.gone;
	}

	/** One issue's worktree, unless it may not start any more, and what follows it. */
	async function make(repository: string, issue: QueuedTask): Promise<void> {
		const request = dispatchWorktreeRequest(repository, issue);
		const [listed, { barred, why, workflow }] = await Promise.all([parts.find(repository).catch(() => null), checked(repository, issue)]);
		// Start work, the command line, or a turn the last quit cut short made one since it was queued.
		if (listed !== null && hasWorktree(listed.worktrees, issue)) {
			return leaveWith(repository, { ...about(issue), kind: "linked" });
		}
		if (!await stillNext(repository, issue)) return;
		// Held, it stays in the queue: every other reason takes it out.
		if (barred !== null) return hold(repository, issue, barred);
		if (request === null || why !== null) {
			return leaveWith(repository, { ...about(issue), kind: "not-created", message: why ?? "Timber cannot be given its key." });
		}
		if (issue.racers !== undefined) return makeRace(raceHost, repository, issue as QueuedRace, listed);
		const result = await parts.create(request).catch((error: unknown): WorktreeCommandResult => ({
			outcome: "failed", failure: { command: null, diagnostic: messageOf(error), output: null }, worktree: null, created: false, setupSkipped: false,
		}));
		// Read again after every outcome, because even a failure can leave a worktree behind.
		parts.changed(repository);
		if (!lineOf(repository).gone) await made(repository, issue, workflow, result, listed);
	}

	/** Tell `gh` the blocker's branch to open the new branch's pull request into. A failure says the command, and the agent still starts. */
	async function writeMergeBase(repository: string, task: QueuedTask, { path, branch }: ReportedWorktree): Promise<void> {
		if (branch === null || isFix(task) || task.from === undefined) return;
		const base = task.from.branch;
		try {
			await parts.setMergeBase(repository, branch, base, null);
		} catch (error) {
			const command = describeCommandLine(["git", "config", `branch.${branch}.gh-merge-base`, base]);
			fail(repository, { ...about(task), kind: "merge-base", message: `${messageOf(error)} Run ${command} there.`, worktree: path });
		}
	}

	/** The worker of a worktree just made, with what `gh` is told saved on it first, so a quit in between leaves nothing to guess. */
	function workerOf(issue: QueuedTask, worktree: ReportedWorktree, listed: Repository | null, stopped: boolean): DispatchedWorker {
		// A quick fix is kept by the branch Timber made.
		const task = isFix(issue) ? { ...issue, branch: worktree.branch ?? issue.branch } : issue;
		const from = isFix(issue) || issue.from === undefined ? undefined : { ...workerStack(issue.from, listed), mergeBase: issue.from.branch };
		return { ...task, worktree: worktree.path, since: since(), ...(stopped ? {} : { place: "starting" }), ...(from === undefined ? {} : { from }) };
	}

	/** What follows an issue's `timber new`: the worker is saved and its sessions start, or the board says what went wrong. */
	async function made(repository: string, issue: QueuedTask, workflow: Workflow | null, result: WorktreeCommandResult, listed: Repository | null): Promise<void> {
		if (result.outcome !== "succeeded" && (result.outcome === "cancelled" || !result.created || result.worktree === null)) {
			// A quit can end `timber new` too: the issue stays queued, for the next launch.
			return parts.ready() ? leaveWith(repository, notCreated(issue, result)) : undefined;
		}
		const worktree = result.worktree!;
		// Found, not made: it is someone's worktree already, so no agent of Dispatch's starts in it. A quick fix says so, or its brief would be gone.
		if (!result.created) {
			if (!isFix(issue) && issue.delegated === undefined) return void await leave(repository, issue);
			return leaveWith(repository, { ...about(issue), kind: "linked" });
		}
		madeAnew(repository, worktree.path);
		const stopped = result.outcome === "failed";
		const { unsaved } = await leave(repository, issue, [workerOf(issue, worktree, listed, stopped)]);
		// The worker's tile only loses its workflow then, so its setup and agent still start.
		if (unsaved !== null) fail(repository, { ...about(issue), kind: "not-saved", message: unsaved, worktree: worktree.path });
		await writeMergeBase(repository, issue, worktree);
		if (stopped) return fail(repository, { ...about(issue), kind: "stopped", message: result.failure.diagnostic, worktree: worktree.path });
		const unassigned = notAssigned(issue, result);
		if (unassigned !== null) fail(repository, unassigned);
		void follow(repository, worktree.path, () => startSessions(repository, issue, workflow, worktree, result.setupSkipped));
	}

	/** What a race (./race-runner.ts) does through this runner. */
	const raceHost: RaceHost = {
		parts,
		since,
		about,
		fail: (repository, failure) => fail(repository, failure),
		leaveWith: (repository, failure) => leaveWith(repository, failure),
		hold: (repository, task, why) => hold(repository, task, why),
		stillNext: (repository, task) => stillNext(repository, task),
		leave: (repository, task, workers) => leave(repository, task, workers),
		async follow(repository, task, worker, start) {
			madeAnew(repository, worker.worktree);
			const branch = (await parts.find(repository).catch(() => null))?.worktrees.find(tree => tree.path === worker.worktree)?.branch ?? null;
			await writeMergeBase(repository, task, { path: worker.worktree, branch } as ReportedWorktree);
			if (start !== null) void follow(repository, worker.worktree, start);
		},
	};

	/** Free the places of the workers that have a pull request, whose agent was seen in this run and neither runs nor sleeps now, or whose agent never started, as when the app quit during setup. */
	async function freePlaces(repository: string): Promise<void> {
		const { workers } = await parts.saved.read(repository);
		const live = await liveIn(repository);
		const line = lineOf(repository);
		for (const path of live) line.seen.add(path);
		// Read before anything else is awaited: quitting ends every session.
		if (!parts.ready()) return;
		const ended = ({ worktree, place, back }: DispatchedWorker) => (back !== undefined || place === "starting" || line.seen.has(worktree)) && !live.has(worktree) && !line.pending.has(worktree);
		// One sent back keeps its place beside its pull request, until its turn or its agent ends.
		// A racer with no place, restarted by hand, has stopped again once that session ends too.
		const restarted = (worker: DispatchedWorker) => worker.place === undefined && isRacing(worker) && !worker.attempt!.stopped && ended(worker);
		const over = [...workers, ...line.unsaved].filter(worker => restarted(worker) || (worker.place !== undefined && ((worker.back === undefined && hasPull(line, worker.worktree)) || ended(worker))));
		if (over.length === 0) return;
		const freed = new Set(over.map(worker => worker.worktree));
		// A racer (issue 1244) whose agent ended has stopped.
		const given = (worker: DispatchedWorker): DispatchedWorker => worker.attempt === undefined ? withoutPlace(worker) : { ...withoutPlace(worker), attempt: stoppedAttempt(worker.attempt) };
		const free = (list: readonly DispatchedWorker[]) => list.map(worker => freed.has(worker.worktree) ? given(worker) : worker);
		line.unsaved = free(line.unsaved);
		await parts.saved.change(repository, saved => ({ ...saved, workers: free(saved.workers) }));
		// One that failed in this run was named then.
		const named = (worktree: string) => line.seen.has(worktree) || hasPull(line, worktree) || line.failures.some(failure => "worktree" in failure && failure.worktree === worktree);
		for (const worker of over) {
			const { place, worktree } = worker;
			if (place === "starting" && !named(worktree)) fail(repository, { ...about(worker), kind: "agent", message: "The app closed before it started.", worktree });
		}
	}

	/** The worker of a worktree, with what says whether it holds a place. */
	async function workerAt(repository: string, worktree: string) {
		const [saved, live] = await Promise.all([parts.saved.read(repository), liveIn(repository)]);
		const line = lineOf(repository);
		return { saved, live, line, worker: [...saved.workers, ...line.unsaved].find(candidate => candidate.worktree === worktree) };
	}

	/** Change one worktree's worker, saved or not. */
	async function changeWorker(repository: string, worktree: string, next: (worker: DispatchedWorker) => DispatchedWorker, plan: (saved: SavedDispatches) => SavedDispatches = saved => saved): Promise<void> {
		const change = (list: readonly DispatchedWorker[]) => list.map(worker => worker.worktree === worktree ? next(worker) : worker);
		const line = lineOf(repository);
		line.unsaved = change(line.unsaved);
		await parts.saved.change(repository, saved => plan({ ...saved, workers: change(saved.workers) }));
	}

	async function sendBack(repository: string, worktree: string): Promise<{ undo(): Promise<void> } | null> {
		// Nothing is awaited from here until the place is claimed, so two never take the last one.
		const { saved, live, line, worker } = await workerAt(repository, worktree);
		const keeps = worker === undefined || worker.back !== undefined || (worker.place !== undefined && !hasPull(line, worktree));
		if (keeps) return { undo: async () => {} };
		if (!fits(line, live, worker, repository, saved)) return null;
		line.claims.add(worktree);
		const again = (kept: SavedDispatches) => worker.delegated === undefined ? kept : { ...kept, crewPlan: withWorkerAgain(kept.crewPlan ?? noCrewPlan(), worker.delegated) };
		try {
			await changeWorker(repository, worktree, current => ({ ...current, place: true, back: "sent" }), again);
		} finally {
			line.claims.delete(worktree);
		}
		void tell(repository);
		return {
			async undo() {
				await changeWorker(repository, worktree, current => worker.place === undefined ? withoutPlace(current) : { ...withoutPlace(current), place: worker.place });
				void tell(repository);
			},
		};
	}

	/** Claim a place for a worktree's reviewer. Answers what gives the claim up, or null when none is free. */
	async function review(repository: string, worktree: string): Promise<(() => void) | null> {
		// Nothing is awaited from here until the place is claimed, so two never take the last one.
		const { saved, live, line } = await workerAt(repository, worktree);
		if (takenBy(repository, line, live, saved.workers) >= saved.limit) return null;
		line.reviewing.add(worktree);
		void tell(repository);
		return () => {
			line.reviewing.delete(worktree);
			pump(repository);
		};
	}

	async function takeOver(repository: string, worktree: string): Promise<TakeOverPlace | null> {
		// Nothing is awaited from here until the place is claimed, so two never take the last one.
		const { saved, live, line, worker } = await workerAt(repository, worktree);
		if (worker === undefined) return { started: async () => {}, failed: async () => {}, undo: async () => {} };
		if (!fits(line, live, worker, repository, saved)) return null;
		// One beside its pull request holds its place as a worker sent back does.
		const back = hasPull(line, worktree) ? { back: "sent" as const } : {};
		line.claims.add(worktree);
		line.pending.add(worktree);
		const delegated = worker.delegated;
		const again = (kept: SavedDispatches) => delegated === undefined ? kept : { ...kept, crewPlan: withWorkerAgain(kept.crewPlan ?? noCrewPlan(), delegated) };
		const release = () => {
			line.claims.delete(worktree);
			line.pending.delete(worktree);
		};
		// An earlier start that failed is over, before the plan can hear of it as this one.
		line.failures = line.failures.filter(failure => !("worktree" in failure) || failure.worktree !== worktree);
		try {
			await changeWorker(repository, worktree, current => ({ ...withoutPlace(current), place: "starting", ...back }), again);
		} catch (error) {
			release();
			throw error;
		}
		void tell(repository);
		const settle = async (next: (current: DispatchedWorker) => DispatchedWorker) => {
			await changeWorker(repository, worktree, next).finally(release);
			await tell(repository);
			pump(repository);
		};
		return {
			async started({ agent, model, effort }) {
				line.seen.add(worktree);
				// The report was the old agent's, and went with the handover.
				await settle(({ model: _model, effort: _effort, report: _report, ...current }) => ({ ...current, agent, ...choiceOf({ model, effort }), place: true }));
			},
			async failed(message) {
				// Said before the place is freed, so the orchestrator hears that it failed, not that it finished.
				line.failures = [...line.failures, { ...about(worker), kind: "agent", message, worktree }];
				await settle(withoutPlace);
			},
			undo: () => settle(current => worker.place === undefined ? withoutPlace(current) : { ...withoutPlace(current), place: worker.place, ...(worker.back === undefined ? {} : { back: worker.back }) }),
		};
	}

	/** A worker sent back is at work once its turn starts, and gives its place up when it ends. One found at its prompt at launch ended it meanwhile. A racer (issue 1244) has stopped once a turn of its own ends. */
	async function heardTurn(repository: string, worktree: string, turn: AgentTurn): Promise<void> {
		const next = (worker: DispatchedWorker): DispatchedWorker => {
			if (isRacing(worker)) return { ...worker, attempt: attemptAfterTurn(worker.attempt!, turn) };
			if (worker.back === undefined) return worker;
			if (turn === "working") return { ...worker, back: "working" };
			return turn === "ready" && worker.back === "sent" ? worker : withoutPlace(worker);
		};
		const { workers } = await parts.saved.read(repository);
		const heard = workers.find(worker => worker.worktree === worktree);
		if (heard === undefined || JSON.stringify(next(heard)) === JSON.stringify(heard)) return;
		await changeWorker(repository, worktree, next);
		pump(repository);
	}

	async function said(repository: string, worktree: string, told: Pick<DispatchedWorker, "report" | "lastAnswer">): Promise<void> {
		// Another running copy has what is saved: this one would put an old list back.
		if (parts.elsewhere() !== null) return;
		const next = (worker: DispatchedWorker): DispatchedWorker => ({ ...worker, ...told });
		const { workers } = await parts.saved.read(repository);
		const worker = [...workers, ...lineOf(repository).unsaved].find(candidate => candidate.worktree === worktree);
		if (worker === undefined || JSON.stringify(next(worker)) === JSON.stringify(worker)) return;
		await changeWorker(repository, worktree, next);
		void tell(repository);
	}

	/** Read what the queued issues wait for, keep it, and drop those that were closed. Answers the issues read. */
	async function readWaits(repository: string): Promise<readonly IssueRef[]> {
		const { queue } = await parts.saved.read(repository);
		// Only a start from a blocker's branch is judged against the worktrees.
		const stacked = queue.some(issue => !isFix(issue) && issue.from !== undefined);
		const readings: QueueReading[] = await readQueue(parts, repository, queue, stacked ? await parts.find(repository).catch(() => null) : null);
		const { current } = lineOf(repository);
		let closed: IssueRef[] = readings.filter(reading => reading.closed && (current === null || !sameTask(reading, current)));
		const next = (saved: readonly QueuedTask[]) => withReadings(saved, readings).filter(issue => !has(closed, issue));
		if (JSON.stringify(next(queue)) !== JSON.stringify(queue)) {
			await parts.saved.change(repository, saved => {
				const after = next(saved.queue);
				// One removed meanwhile left by itself.
				closed = closed.filter(issue => has(saved.queue, issue));
				return { ...saved, queue: after };
			});
		}
		const line = lineOf(repository);
		// Start now was pressed on the command with the blocker's branch. While the blocker is open, no other one starts in its place.
		const waits = readings.filter(reading => reading.dropped === "unoffered");
		line.now = line.now.filter(issue => !has(closed, issue) && !has(waits, issue));
		for (const issue of closed) forgetPlan(line, issue);
		for (const { tracker, key } of closed) fail(repository, { tracker, key, kind: "closed", ...delegatedMark(queue, { tracker, key }) });
		// Told before anything starts, so the command shown is the one that runs.
		await tell(repository);
		return readings;
	}

	/** Read what became of a repository's races (./race-settle.ts), keep it, and tell the orchestrator's plan in the same write. */
	async function settleNow(repository: string): Promise<void> {
		// Another running copy has what is saved: this one would put an old list back.
		if (parts.elsewhere() !== null) return;
		const [{ workers }, known] = await Promise.all([parts.saved.read(repository), parts.known(repository)]);
		if (known === null) return;
		const listed = new Set(known.worktrees.map(worktree => worktree.path));
		// A kept one is read again only when its folder is gone, as a rename run again moves it.
		if (!workers.some(worker => worker.attempt !== undefined && (isRacing(worker) || !listed.has(worker.worktree)))) return;
		const list = await parts.arenas.list(repository);
		const read = settledRaces(workers, list, listed);
		// A race saved while the list was read is not in it, and waits for the next one.
		const judged = new Set(workers.flatMap(worker => worker.attempt?.arena ?? []));
		const isJudged = (worker: DispatchedWorker) => worker.attempt === undefined || judged.has(worker.attempt.arena);
		if (JSON.stringify(read.workers) === JSON.stringify(workers)) return;
		const [now, live] = await Promise.all([parts.find(repository).catch(() => null), liveIn(repository)]);
		const line = lineOf(repository);
		for (const worker of read.kept) line.seen.add(worker.worktree);
		// A racer that did not start is nothing to say once the person picked.
		const picked = new Set(read.kept.flatMap(worker => worker.delegated ?? []));
		line.failures = line.failures.filter(failure => !CREW_FAILED_KINDS.includes(failure.kind) || failure.delegated === undefined || !picked.has(failure.delegated));
		const branchOf = (path: string) => now?.worktrees.find(tree => tree.path === path)?.branch ?? null;
		// One whose agent ended with the pick gives its place up.
		const placed = (worker: DispatchedWorker) => worker.attempt?.kept === true && !live.has(worker.worktree) ? withoutPlace(worker) : worker;
		await parts.saved.change(repository, saved => {
			const settled = settledRaces(saved.workers.filter(isJudged), list, listed);
			const next = { ...saved, workers: [...settled.workers.map(placed), ...saved.workers.filter(worker => !isJudged(worker))] };
			return saved.crewPlan === undefined ? next : { ...next, crewPlan: withSettledRaces(saved.crewPlan, settled, branchOf) };
		});
		await tell(repository);
		pump(repository);
	}

	function settle(repository: string): Promise<void> {
		const line = lineOf(repository);
		// What could not be read or saved is tried again at the next listing.
		return line.settling = line.settling.then(() => settleNow(repository)).catch(() => {});
	}

	/** Change what the workers that started from a blocker's branch are known by, and tell it. */
	async function changeStacks(repository: string, next: (stack: WorkerStack, worktree: string) => WorkerStack): Promise<void> {
		const change = (workers: readonly DispatchedWorker[]) => workers.map(worker => worker.from === undefined ? worker : { ...worker, from: next(worker.from, worker.worktree) });
		// Another running copy has what is saved: this one would put an old list back.
		if (parts.elsewhere() !== null) return;
		const { workers } = await parts.saved.read(repository);
		if (JSON.stringify(change(workers)) === JSON.stringify(workers)) return;
		lineOf(repository).unsaved = change(lineOf(repository).unsaved);
		await parts.saved.change(repository, saved => ({ ...saved, workers: change(saved.workers) }));
		await tell(repository);
	}

	/** Ask the tracker whether the blockers were closed, for the workers still on a blocker's branch whose pull request said nothing. */
	async function readBlockers(repository: string): Promise<void> {
		const { workers } = await parts.saved.read(repository);
		const stacked = workers.filter(({ from }) => from !== undefined && from.state !== "merged" && from.state !== "unmerged");
		if (stacked.length === 0) return;
		const listed = await parts.find(repository);
		const waiting = stacked.filter(({ worktree, from }) => savedOnBlocker(listed?.worktrees.find(candidate => candidate.path === worktree)?.base ?? null, from!));
		for (const worker of new Map(waiting.map(one => [one.from!.url, one])).values()) {
			const { tracker, from } = worker as DispatchedWorker & IssueRef & { from: WorkerStack };
			const read = await parts.readIssueDetails({ repository, tracker, key: from.key });
			if (!read.ok || read.outcome !== "found" || !sameAddress(read.details.url, from.url)) continue;
			const closed = read.details.status.category === "closed";
			await changeStacks(repository, stack => sameAddress(stack.url, from.url) ? heardIssue(stack, closed) : stack);
		}
	}

	/** Keep `gh-merge-base` as the saved base of each worker that started from a blocker's branch, also after a rebase in a terminal. */
	async function followBases({ path, worktrees, failure }: Repository): Promise<void> {
		if (failure !== null || parts.elsewhere() !== null) return;
		const { workers } = await parts.saved.read(path);
		for (const { worktree, from } of workers) {
			const listed = worktrees.find(candidate => candidate.path === worktree);
			// A rebase paused on conflicts leaves no branch: a later listing does it.
			if (from?.mergeBase === undefined || !listed?.branch) continue;
			const next = mergeBaseFor(listed.base, from);
			if (next === undefined || next === from.mergeBase) continue;
			const ours = await parts.setMergeBase(path, listed.branch, next, from.mergeBase);
			// One someone else set, or one unset, is not touched again.
			await changeStacks(path, ({ mergeBase, ...stack }, other) => {
				const kept = other !== worktree ? mergeBase : ours ? next : null;
				return { ...stack, ...(kept == null ? {} : { mergeBase: kept }) };
			});
		}
	}

	/** Once something made it due, read what the queued issues wait for. Answers those read, or null for none. */
	async function readDue(repository: string, line: Line): Promise<readonly TaskRef[] | null> {
		if (!line.due || !await enabled()) return null;
		line.due = false;
		// Beside the queue, which waits for none of it.
		void readBlockers(repository).catch(() => {});
		const { queue } = await look(repository);
		// A held issue is never read right before it starts, so one closed leaves here. Nor is one the orchestrator's Pause holds.
		const held = await heldIn(repository);
		const unread = (issue: QueuedTask) => held.has(taskKey(issue)) || line.low.has(taskKey(issue)) || issue.delegated !== undefined;
		const stays = (issue: QueuedTask) => !isFix(issue) && (!waitsForNothing(issue) || issue.title === null || unread(issue));
		return queue.some(stays) ? readWaits(repository) : null;
	}

	/** Start what may start, one worktree after another, until nothing may. */
	async function work(repository: string, line: Line): Promise<void> {
		line.held = null;
		await freePlaces(repository);
		// An issue is read right before it starts, so one closed since it was queued never does.
		let read: readonly TaskRef[] = [];
		// And its plan is judged then, once.
		let judged: readonly TaskRef[] = await judgeHeldPlans(repository, line);
		while (parts.ready() && !line.gone) {
			// Before the next queued issue, also with a place freed while the last one was made.
			await parts.sendBacks?.(repository).catch(() => {});
			await parts.reviews?.(repository).catch(() => {});
			read = await readDue(repository, line) ?? read;
			const { next: [issue], waits } = await look(repository);
			// A race that waits for places has its plans judged now, so none are kept empty for one they hold.
			if (waits !== null && !has(judged, waits) && !has(line.now, waits)) {
				await judgePlanOf(repository, waits);
				judged = [...judged, waits];
				void tell(repository);
				continue;
			}
			if (issue === undefined || !parts.ready() || line.gone) return;
			if (!isFix(issue) && !has(read, issue)) {
				read = await readWaits(repository);
				continue;
			}
			// Before it is being made, so Start now pressed while its client answers still counts.
			if (!has(line.now, issue) && !has(judged, issue)) {
				await judgePlanOf(repository, issue);
				judged = [...judged, issue];
				void tell(repository);
				continue;
			}
			line.current = issue;
			void tell(repository);
			try {
				await make(repository, issue);
			} finally {
				line.current = null;
				read = without(read, issue);
				judged = without(judged, issue);
			}
			await tell(repository);
		}
	}

	/** Look at a repository's queue again. One at a time: a call while it works makes it look once more after. */
	function pump(repository: string): void {
		const line = lineOf(repository);
		line.again = true;
		if (line.working || line.gone || parts.elsewhere() !== null) return;
		line.working = true;
		void (async () => {
			while (line.again && !line.gone) {
				line.again = false;
				// What could not be read or saved is tried again at the next change.
				await work(repository, line).catch(() => {});
				await tell(repository);
				await setWake(repository, line).catch(() => {});
			}
			line.working = false;
			if (line.gone && lines.get(repository) === line) lines.delete(repository);
		})();
	}

	async function pumpAll(reread: boolean): Promise<void> {
		for (const repository of await parts.repositories()) {
			if (reread) lineOf(repository).due = true;
			pump(repository);
		}
	}

	/** Give a held issue another saved agent, in its place in the queue. A model and effort belong to the agent's program, so they go. Answers why not, or null. */
	async function reassign(repository: string, queued: QueuedTask, agent: string): Promise<string | null> {
		if (queued.racers !== undefined) return "A race keeps its agents. Remove it and dispatch it again.";
		const [held] = await judge(repository, [queued]);
		if (held === null) return `${taskName(queued)} is not held back, so its agent stays.`;
		const given = ({ model: _model, effort: _effort, ...kept }: QueuedTask): QueuedTask => ({ ...kept, agent });
		const { barred, why } = await checked(repository, given(queued));
		if (barred !== null || why !== null) return barred ?? why;
		const line = lineOf(repository);
		let refusal: string | null = `${taskName(queued)} is not in the queue any more.`;
		// Built from the entry as it is saved now, so a title or blocker read meanwhile stays.
		await parts.saved.change(repository, saved => ({
			...saved,
			queue: saved.queue.map(issue => {
				if (!sameTask(issue, queued)) return issue;
				const making = line.current !== null && sameTask(line.current, issue);
				refusal = making ? `The worktree for ${taskName(queued)} is being made already.` : null;
				return making ? issue : given(issue);
			}),
		}));
		line.held = null;
		if (refusal === null) forgetPlan(line, queued);
		return refusal;
	}

	/** Start now: refused for a task the orchestrator's Pause holds, or while its agent's plan is short. */
	async function startNow(repository: string, line: Line, queued: DispatchTask, issue: TaskRef): Promise<string | null> {
		if (queued.delegated !== undefined && (await parts.saved.read(repository)).crewPlan?.paused) return PAUSED;
		const [held] = await judge(repository, [queued]);
		if (held != null) {
			await hold(repository, queued, held);
			return held;
		}
		if (!has(line.now, issue)) line.now = [...line.now, taskRef(issue)];
		return null;
	}

	/** Make one change to a queue. Answers why not, or null. */
	async function applyChange(repository: string, change: DispatchQueueChange): Promise<string | null> {
		const line = lineOf(repository);
		if (change.kind === "recheck") {
			line.due = true;
			line.held = null;
			return null;
		}
		if (change.kind === "limit") {
			await parts.saved.change(repository, saved => ({ ...saved, limit: change.limit }));
			return null;
		}
		const { issue } = change;
		const queued = (await look(repository)).queue.find(other => sameTask(other, issue));
		if (queued === undefined) return `${taskName(issue)} is not in the queue any more.`;
		if (line.current !== null && sameTask(line.current, issue)) return change.kind === "start" ? null : `The worktree for ${taskName(issue)} is being made already.`;
		if (change.kind === "agent") return reassign(repository, queued, change.agent);
		if (change.kind === "start") return startNow(repository, line, queued, issue);
		line.now = without(line.now, issue);
		forgetPlan(line, issue);
		await parts.saved.change(repository, saved => removed(saved, queued, line.current !== null && sameTask(line.current, issue)));
		return null;
	}

	/** Why the queue cannot take these: a quick fix's branch is in use, or it would hold too many. */
	async function whyNoRoom(repository: string, fixes: readonly DispatchFix[], tasks: readonly DispatchTask[]): Promise<string | null> {
		const { queue } = await parts.saved.read(repository);
		const taken = fixes.length === 0 ? null : await whyBranchTaken(repository, fixes, queue);
		if (taken !== null) return taken;
		return withQueued(queue, tasks).length > QUEUE_LIMIT ? `A queue holds at most ${QUEUE_LIMIT} issues and quick fixes.` : null;
	}

	/** Why a task wider than the limit cannot start by itself, or undefined. */
	const whyTooWide = (task: DispatchTask, limit: number) => whyRaceTooWide(placesOf(task), limit) ?? undefined;

	/** Why the Timber found runs no race, or null. */
	async function whyNoArenas(repository: string): Promise<string | null> {
		const list = await parts.arenas.list(repository);
		if (list.state === "listed") return null;
		return list.state === "unsupported" ? "The Timber found has no arenas for apps." : list.message;
	}

	async function raceHere(repository: string): Promise<RaceHere> {
		const [{ limit }, noArenas] = await Promise.all([parts.saved.read(repository), whyNoArenas(repository)]);
		const tools = noArenas === null ? offeredArenaTools(await parts.arenas.tools(repository)) : null;
		return { limit, tools, noArenas };
	}

	/** Why these races (issue 1244) cannot be queued: too wide, a Timber without arenas, or an agent that may not race. */
	async function whyNoRace(repository: string, tasks: readonly DispatchTask[], limit: number): Promise<string | null> {
		const races = tasks.filter(task => task.racers !== undefined);
		if (races.length === 0) return null;
		const wide = races.map(task => whyTooWide(task, limit)).find(why => why !== undefined);
		if (wide !== undefined) return `${wide} Raise it or pick fewer agents.`;
		return await whyNoArenas(repository) ?? (await judge(repository, races)).find(reason => reason !== null) ?? null;
	}

	/** A new task in the queue is no longer a failed or dropped one, and is judged and read afresh. */
	function joined(repository: string, tasks: readonly DispatchTask[]): void {
		const line = lineOf(repository);
		line.gone = false;
		line.dropped = line.dropped.filter(task => !has(tasks, task));
		line.failures = line.failures.filter(failure => !has(tasks, failure));
		line.due = true;
		line.held = null;
		void tell(repository);
		pump(repository);
	}

	return {
		raceHere,
		async delegate(repository, task, mark) {
			const other = parts.elsewhere();
			if (other !== null) return other;
			const full = await whyNoRoom(repository, isFix(task) ? [task] : [], [task])
				?? await whyNoRace(repository, [task], (await parts.saved.read(repository)).limit);
			if (full !== null) return full;
			try {
				await parts.saved.change(repository, saved => mark({ ...saved, queue: withQueued(saved.queue, [task]) }));
			} catch (error) {
				return `The queue could not be saved (${messageOf(error)}).`;
			}
			joined(repository, [task]);
			return null;
		},
		async dispatch(asked) {
			const request = readDispatchRequest(asked);
			if (request === null) return refused("The request names no issues or quick fixes this app can dispatch.");
			const { repository, issues, fixes = [], limit } = request;
			const tasks = [...issues, ...fixes];
			if (!await parts.includes(repository)) return refused(`${repository} is not a repository in this app's list.`);
			const other = parts.elsewhere();
			if (other !== null) return refused(other);
			const [{ agents: saved, agentSignInKinds: kinds }, workflows] = await Promise.all([parts.preferences(), issues.some(issue => issue.workflow !== null) ? parts.workflows(repository) : null]);
			const why = tasks.map(task => whyNotOffered(task, saved, workflowNamed(workflows, task.workflow), parts.programOf, kinds) ?? whyNotDispatched(task, saved, workflows)).find(reason => reason !== null);
			if (why !== undefined) return refused(why);
			const full = await whyNoRoom(repository, fixes, tasks)
				?? await whyNoRace(repository, tasks, limit ?? (await parts.saved.read(repository)).limit);
			if (full !== null) return refused(full);
			try {
				// One already in line keeps its place, so two devices dispatching the same issue make one worktree.
				await parts.saved.change(repository, kept => ({ ...kept, queue: withQueued(kept.queue, tasks), limit: limit ?? kept.limit }));
			} catch (error) {
				return refused(`The queue could not be saved (${messageOf(error)}).`);
			}
			joined(repository, tasks);
			return { outcome: "started" };
		},
		async changeQueue(asked) {
			const request = readDispatchQueueRequest(asked);
			if (request === null) return unchanged("The request names no change to a queue this app knows.");
			const { repository, change } = request;
			if (!await parts.includes(repository)) return unchanged(`${repository} is not a repository in this app's list.`);
			const why = parts.elsewhere() ?? await applyChange(repository, change).catch(error => `The queue could not be saved (${messageOf(error)}).`);
			if (why !== null) return unchanged(why);
			void tell(repository);
			pump(repository);
			return { outcome: "changed" };
		},
		read: async repository => await parts.includes(repository) ? stateOf(repository) : null,
		workersChanged: repository => pump(repository),
		settle,
		said,
		sendBack,
		takeOver,
		review,
		turn(repository, worktree, turn) {
			// What could not be saved is put right when the agent ends.
			void heardTurn(repository, worktree, turn).catch(() => {});
		},
		terminalChanged({ id, session }) {
			const exit = session === null ? null : setupExitOf(session);
			if (exit !== undefined) {
				waiting.get(id)?.(exit);
				waiting.delete(id);
			}
			if (session?.state.kind !== "running") {
				// One taken over from the session host at launch was never heard running: any repository can be its own.
				const repository = agents.get(id) ?? session?.repository;
				agents.delete(id);
				if (repository !== undefined) pump(repository);
				else void pumpAll(false);
				return;
			}
			if (session.kind === "agent" && !agents.has(id)) {
				agents.set(id, session.repository);
				pump(session.repository);
			}
			// A reviewer beside a worker is not the agent its failure waits for.
			const over = session.reviewer === true ? [] : endedBy(session);
			const line = lines.get(session.repository);
			if (line === undefined) return;
			const kept = line.failures.filter(failure => !("worktree" in failure) || failure.worktree !== session.path || !over.includes(failure.kind));
			if (kept.length === line.failures.length) return;
			line.failures = kept;
			void tell(session.repository);
		},
		pullRequestsRead(repository, list) {
			const line = lineOf(repository);
			for (const entry of list.worktrees) {
				if (entry.outcome === "failed") continue;
				if (entry.outcome !== "found" || entry.pullRequest.state !== "merged") line.merged.delete(entry.path);
				else if (!line.merged.has(entry.path)) {
					line.merged.add(entry.path);
					line.due = true;
				}
			}
			void changeStacks(repository, (stack, worktree) => heardPulls(stack, worktree, list.worktrees)).catch(() => {});
			pump(repository);
		},
		fetched(repository) {
			lineOf(repository).due = true;
			pump(repository);
		},
		listed(repositories) {
			for (const repository of repositories) {
				const { path, worktrees } = repository;
				// What could not be written is tried again at the next listing.
				void followBases(repository).catch(() => {});
				void settle(path);
				void (async () => {
					const { queue } = await look(path);
					const { current } = lineOf(path);
					for (const issue of queue) {
						// The one being made is linked because of its own `timber new`.
						if ((current !== null && sameTask(issue, current)) || !hasWorktree(worktrees, issue)) continue;
						await leaveWith(path, { ...about(issue), kind: "linked" });
					}
				})().catch(() => {});
			}
		},
		resume(reread) {
			// The agents or their sign-ins may have changed, also while nothing may start.
			for (const line of lines.values()) line.held = null;
			void pumpAll(reread).then(() => Promise.all([...lines.keys()].map(tell)));
		},
		forget(repository) {
			const line = lines.get(repository);
			if (line === undefined) return;
			line.wake?.();
			line.wake = null;
			line.low.clear();
			line.unknown.clear();
			if (!line.working) return void lines.delete(repository);
			// The turn that runs ends first, so two worktrees are never made at once in one repository.
			Object.assign(line, { failures: [], now: [], due: false, gone: true });
		},
	};
}
