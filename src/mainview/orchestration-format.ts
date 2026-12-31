import { isRunningOrchestrator } from "../shared/orchestrator";
import { agentById } from "../shared/agent-registry";
import type { CrewQuestion } from "../shared/crew";
import type { MergeCard } from "../shared/crew-merge";
import type { FollowUpView } from "../shared/follow-up";
import type { ArenaList } from "../shared/arenas";
import { type RaceAttempt, type Recommendation, isRacing } from "../shared/race-attempt";
import { type DispatchState, type TaskRef, isFix } from "../shared/dispatch";
import { briefTitle } from "../shared/quick-fix";
import type { Repository, Worktree } from "../shared/model";
import { type PullRequestList, type PullRequestState, pullRequestOf } from "../shared/pull-requests";
import { type ShownStatus, alertStatus, describeShownStatus } from "../shared/session-status";
import type { TerminalSession } from "../shared/terminal";
import type { ReviewLoopCard } from "../shared/review-loop";
import { type WorkerGroup, workerGroup } from "../shared/worker-groups";
import type { OrchestrationPlace } from "../shared/preferences";
import { newestAgent } from "./arena-dashboard-format";
import { arenaTitle, groupArenaRows } from "./arena-format";
import { describeBaseCounts } from "./base-format";
import { describeChanges, worktreeLabel } from "./format";
import { issueKeyLabel } from "./issue-format";
import { joinNames } from "./start-work-format";
import { dispatchedWorkerOf } from "./dispatch-format";
import { describePullRequestMarkers } from "./pull-request-format";
import { type SeenStatuses, isSeen } from "./seen-status";
import type { IssueEntry } from "./store/state";

/**
 * What the Orchestration board (issue 1090) shows of each worker, in words.
 * Pure, so it is tested without a window. A worker is a worktree Timber
 * lists as linked to an issue, or one Dispatch made for a quick fix (issue
 * 1233), unless it is an arena's attempt, or the primary checkout while the
 * orchestrator's tile holds its conversation. A worktree whose agent asks a
 * question (issue 1235) has a card too, linked or not, so it can be answered.
 * Everything
 * here comes from what the window already reads: the worktree list, the
 * linked issues' titles, the pull requests, the sessions, and the questions.
 */

/** The sidebar row's name, and the board's title. */
export const ORCHESTRATION_LABEL = "Orchestration";

/** The dashboard, its tabs, and the way back to them (issue 1654). */
export const DASHBOARD_TEXT = {
	allRepositories: "All repositories",
	rowTitle: "What waits for you in every repository, and each one's orchestrator and workers",
	tab: "Dashboard",
	tabs: "Which repository",
	openBoard: "Open board",
	openBoardOf: (name: string) => `Open the Orchestration board of ${name}`,
	quiet: "No agents running:",
	nothing: "No agents running in any repository.",
	back: "Back to Orchestration",
} as const;

export const describeWaitingForYou = (count: number) => `${count} waiting for you`;

export const describeWorkerCount = (count: number) => count === 1 ? "1 worker" : `${count} workers`;

/** The line beside the title: "2 waiting for you \u00b7 6 workers in 3 repositories", with no repositories on one's own board. */
export function describeOrchestrationSummary(waiting: number, workers: number, repositories: number | null): string {
	const among = repositories === null ? "" : ` in ${repositories === 1 ? "1 repository" : `${repositories} repositories`}`;
	return `${describeWaitingForYou(waiting)} \u00b7 ${describeWorkerCount(workers)}${among}`;
}

/** Settings, Orchestration: what is kept of a plan (issue 1230). */
export const PLAN_HOLD_TEXT = {
	group: "Plan limits",
	description: "Dispatch keeps an issue or quick fix in the queue while the plan its agent uses has too little left. An agent whose limits the app cannot read starts as before.",
	floor: "Keep back of each plan",
	floorHint: "No worker starts while a limit has less than this left.",
	reserve: "Keep back more for the orchestrator",
	reserveHint: "Added to the amount above on the plan an orchestrator uses, so workers cannot use up what it needs to finish.",
} as const;

/** One choice of an amount kept back. */
export const planAmountLabel = (percent: number) => percent === 0 ? "Nothing" : `${percent}%`;

/** The review loop's Settings words (issue 1245). */
export const REVIEW_LOOP_SETTINGS_TEXT = {
	group: "Review loop",
	description: "When a worker of an approved plan opens its pull request, the crew's reviewer, or the default agent, reviews it and sends it back until it passes. The review itself merges nothing, and no agent is switched without your press.",
	rounds: "Review rounds",
	roundsHint: "After this many reviews Timber stops and asks what to do. Off reviews nothing.",
	publishes: "The reviewer publishes its Timber review without asking.",
	asks: "The reviewer asks you in its terminal before it publishes, so each round waits for you. Publish agent reviews without asking, under Agents, changes that.",
	/** For a plan with "Merge when ready" (issue 1554). */
	mergeUnreviewed: "Merge commits the reviewer has not seen",
	mergeUnreviewedHint: "For a plan you ticked Merge when ready on: passing checks alone may merge a pull request that got commits after its review. Off, it waits for you.",
} as const;

/** The Settings section's words (issue 1090). */
export const ORCHESTRATION_SETTINGS_TEXT = {
	description: "A board of each repository's workers, the worktrees linked to an issue and Dispatch's quick fixes, with every agent's live screen.",
	group: "Orchestration board",
	groupDescription: "Turning it off hides the row and the board, agents can then use no timber crew command, and nothing that waits in the queue starts; it stops no agent and removes no worktree.",
	label: "Show Orchestration",
	hint: "Adds an Orchestration row at the top of the sidebar, for every repository.",
	place: "Orchestration row",
	placeHint: "Beside Issues puts the two rows on one line. Off while Show Orchestration is off.",
} as const;

/** The choices of where the Orchestration row sits. */
export const ORCHESTRATION_PLACE_LABELS: Readonly<Record<OrchestrationPlace, string>> = {
	beside: "Beside Issues",
	below: "Under Issues",
};

/** Settings, Orchestration: who answers workers' questions (issue 1242). */
export const CREW_ANSWERERS_TEXT = {
	group: "Workers' questions",
	description: "A worker asks with timber crew ask. The orchestrator can never answer a permission prompt: only you can.",
	legend: "Who answers workers' questions",
	orchestrator: "Orchestrator",
	person: "You",
	hint: "With both, the first answer wins. With the orchestrator only, a question still comes to you when no orchestrator is running, when it is outside the approved plan, and when the orchestrator leaves it to you.",
} as const;

/** What the board says with no workers. */
export const NO_WORKERS_TEXT = {
	title: "No workers yet",
	text: "A worker is a worktree linked to an issue, or a quick fix. Use Dispatch to start several, or Start work on an issue on the Issues board to start one.",
} as const;

/** A worker's pull request, in the words of its worktree's row in the sidebar. */
export interface WorkerPullRequest {
	number: number;
	url: string;
	/** Whether it is open or a draft, so the tile shows its checks and review, and "Open pull request" beside Open. */
	open: boolean;
	/** Its number and state, then its checks and review while open, as the row's flags say them: "#38", "checks fail", "changes requested". */
	flags: string[];
	/** The flags' sentences, for a tooltip. */
	sentence: string;
}

/** A tile's words while its agent waits for an answer on the card (issue 1235). */
export const ASKS_WORDS = "Asks a question";

/** Why a worker waits for the person (issue 1654): the words its dashboard row shows, and what it waits about. */
export interface WorkerWait {
	word: string;
	text: string | null;
}

/** The words of a wait that no agent's status says. */
export const WAIT_WORDS = { review: "Review waits", message: "Message waits", merge: "Merge waits" } as const;

export interface WorkerTile {
	worktree: Worktree;
	/** The questions its agents wait on, oldest first (issue 1235). */
	questions: readonly CrewQuestion[];
	/** The linked issue's key, as the app writes it: "#41", "TIM-88". `QUICK_FIX_LABEL` for a quick fix, and the worktree's name for one that is neither. */
	key: string;
	/** The issue's title, or null when it could not be read, or not yet: the key shows alone then. A quick fix's brief, on one line. */
	title: string | null;
	/** A quick fix's brief as it was typed (issue 1233), or the orchestrator's for an issue it handed out, or null. */
	brief: string | null;
	/** The newest agent session, running or ended, whose screen the tile shows, or null. */
	session: TerminalSession | null;
	/** The status's shape and color, or null with no agent session. */
	status: ShownStatus | null;
	/** Whether the person has seen this Done, Error, or crash, so it shows quiet as in the sidebar. */
	seen: boolean;
	/** The agent's state in the arena dashboard's words: "Working", "Needs you: approval", "Asleep", "Not started". */
	words: string;
	/** The agent's name: its session's, or, with no session, the one Dispatch was given. Null when neither says. */
	agent: string | null;
	/** The workflow Dispatch started it with, in words: "implement workflow". Null for none, and for a worker made another way. */
	workflow: string | null;
	/** The worktree's name, as the sidebar says it. */
	name: string;
	/** For a tile with no screen to show: why, in a sentence. */
	note: string | null;
	/** Its changes in the sidebar's words: commits ahead of its base, then its modified and untracked files. */
	changes: string[];
	/** Its pull request, or null when it has none or it could not be read. */
	pull: WorkerPullRequest | null;
	group: WorkerGroup;
	/** Why it waits for the person: set exactly while the group is Needs you (`waitOf`). */
	waits: WorkerWait | null;
	/** What its agent last reported about itself, or null. */
	said: string | null;
	/**
	 * Set on a race's one card (issue 1244), which stands for all its agents
	 * until the person picks. Its `worktree` is the first one's.
	 */
	race?: RaceCard;
}

/** A race as its card shows it: its arena, each agent's own tile, and what the orchestrator recommends. */
export interface RaceCard {
	arena: string;
	members: readonly { label: string; worker: WorkerTile }[];
	recommended: Recommendation | null;
}

export const RACE_CARD_TEXT = {
	open: "Open arena",
	pick: "Pick a winner",
	recommends: ({ label, reason }: Recommendation) => `The orchestrator recommends ${label}: ${reason}`,
} as const;

/** What the workers are read from: what the store already holds. */
export interface WorkerSources {
	arenas: ArenaList | undefined;
	pullRequests: PullRequestList | undefined;
	issues: Readonly<Record<string, IssueEntry>>;
	/** Where Dispatch stands, once read. */
	dispatches: DispatchState | undefined;
	sessionsOf: (worktree: Worktree) => readonly TerminalSession[];
	/** Whether an agent's chip sleeps in the worktree. */
	asleep: (worktree: Worktree) => boolean;
	seen: SeenStatuses;
	/** Whether the orchestrator's tile (issue 1229) holds the worktree's conversation, so it is no worker. */
	held?: (worktree: Worktree) => boolean;
	/** The questions that wait for an answer (issue 1235). */
	questions?: readonly CrewQuestion[] | undefined;
	/** The review loops as told (issue 1245): one that waits for the person needs you. */
	reviews?: readonly ReviewLoopCard[] | undefined;
	/** The messages that wait (issue 1654): an orchestrator's that asks for Send or Remove needs you. */
	followUps?: readonly FollowUpView[] | undefined;
	/** The plan's merge lines (issue 1654): one that waits for the person needs you. */
	merges?: readonly MergeCard[] | undefined;
}

/** The questions asked from a worktree, oldest first. */
export const questionsIn = (worktree: Worktree, questions: readonly CrewQuestion[] = []): readonly CrewQuestion[] =>
	questions.filter(question => question.worktree === worktree.id);

/** The issue title Timber read for the worktree's link, while it still links that issue. */
function issueTitle(worktree: Worktree, entry: IssueEntry | undefined): string | null {
	if (worktree.issue?.kind !== "linked" || entry === undefined) return null;
	if (entry.tracker !== worktree.issue.tracker || entry.key !== worktree.issue.key) return null;
	const { lookup } = entry;
	return lookup.ok && lookup.outcome === "found" && lookup.issue.title.trim() !== "" ? lookup.issue.title : null;
}

/** The worktree's pull request and its state, in the row's words: the same flags, from `describePullRequestMarkers`. Null when it has none or the list could not be read. */
function workerPullRequest(worktree: Worktree, list: PullRequestList | undefined): { pull: WorkerPullRequest; state: PullRequestState } | null {
	const entry = pullRequestOf(list, worktree.path);
	if (entry?.outcome !== "found") return null;
	const { pullRequest } = entry;
	const markers = describePullRequestMarkers(entry, list?.ok ? list.host : undefined);
	const open = pullRequest.state === "open" || pullRequest.state === "draft";
	return {
		pull: { number: pullRequest.number, url: pullRequest.url, open, flags: markers.map(marker => marker.text), sentence: markers.map(marker => marker.tooltip).join(" ") },
		state: pullRequest.state,
	};
}

/** The worktree's changes in the sidebar's words: "4 ahead of base", then "3 modified, 1 untracked" or "Clean". */
export function describeWorkerChanges(worktree: Worktree, remotes?: readonly string[]): string[] {
	const fromBase = describeBaseCounts(worktree.base, worktree.baseCounts, remotes);
	return [...fromBase === null ? [] : [fromBase.flag], describeChanges(worktree)];
}

/** The agent's name: the registry's for an agent it knows, else the session's own. */
function agentName(session: TerminalSession): string {
	return session.program === undefined ? session.name : agentById(session.program).label;
}

/** The agent part of a tile: its session, status, words, what it last said, and why it shows no screen. */
function agentPart(worktree: Worktree, sources: WorkerSources): Pick<WorkerTile, "session" | "status" | "seen" | "words" | "agent" | "note" | "said"> {
	// An orchestrator that ended and went on as a shell (issue 1229) is no worker's agent either.
	const session = newestAgent(sources.sessionsOf(worktree).filter(candidate => !candidate.orchestrator && !candidate.reviewer));
	if (session !== null) {
		// As the sidebar and the title bar count it: a subagent that needs you makes the session need you.
		const { status, child } = alertStatus(session);
		const reported = child ?? session.status;
		return { session, status, seen: isSeen(sources.seen, session), words: describeShownStatus(status), agent: agentName(session), note: null, said: reported?.message ?? reported?.title ?? null };
	}
	if (sources.asleep(worktree)) {
		return { session: null, status: null, seen: false, words: "Asleep", agent: null, note: "Its agent is asleep. Open the worktree and Start brings it back in its conversation.", said: null };
	}
	return { session: null, status: null, seen: false, words: "Not started", agent: null, note: "No agent runs in this worktree.", said: null };
}

export const COPY_BRIEF = "Copy brief";
export const BRIEF_COPIED = "Copied the brief.";

/** What a quick fix's card says where an issue's says its key. */
export const QUICK_FIX_LABEL = "Quick fix";

/** A tile's name: the linked issue's key and title, or a quick fix's brief. Null when the worktree is no worker. */
function workerName(worktree: Worktree, sources: WorkerSources, task: TaskRef & { brief?: string } | null): Pick<WorkerTile, "key" | "title" | "brief"> | null {
	// An issue has a brief when the orchestrator handed it out (issue 1238).
	if (worktree.issue?.kind === "linked") return { key: issueKeyLabel(worktree.issue.tracker, worktree.issue.key), title: issueTitle(worktree, sources.issues[worktree.id]), brief: task !== null && !isFix(task) ? task.brief ?? null : null };
	return task !== null && isFix(task) && task.brief !== undefined ? { key: QUICK_FIX_LABEL, title: briefTitle(task.brief), brief: task.brief } : null;
}

/** The agent part while a question waits: whatever its status says, it needs you to answer. */
const asking = (part: ReturnType<typeof agentPart>): ReturnType<typeof agentPart> =>
	({ ...part, status: { kind: "needs-you", reason: null }, seen: false, words: ASKS_WORDS });

/** What the app keeps of a worktree that waits for the person, whatever its agent does: a review, a message, or a merge, in that order. */
function keptWait(worktree: Worktree, sources: WorkerSources): WorkerWait | null {
	const review = sources.reviews?.find(card => card.worktree === worktree.path && card.needsYou === true);
	if (review !== undefined) return { word: WAIT_WORDS.review, text: review.words };
	const message = sources.followUps?.find(entry => entry.worktree === worktree.path && entry.asks === true);
	if (message !== undefined) return { word: WAIT_WORDS.message, text: message.text };
	const merge = sources.merges?.find(card => card.worktree === worktree.path && card.asks === true);
	return merge === undefined ? null : { word: WAIT_WORDS.merge, text: merge.words };
}

/** Why a worker waits for the person, or null: its question, then its agent, then what the app keeps. */
function waitOf(questions: readonly CrewQuestion[], agent: ReturnType<typeof agentPart>, kept: WorkerWait | null): WorkerWait | null {
	// One only the orchestrator answers (issue 1242) does not need you.
	const question = questions.find(candidate => !candidate.held);
	if (question !== undefined) return { word: ASKS_WORDS, text: question.text };
	return agent.status?.kind === "needs-you" ? { word: agent.words, text: agent.said } : kept;
}

/** One worker's tile: of a worker, or of a worktree that waits for the person, named by itself when it is none. */
export function workerTile(worktree: Worktree, sources: WorkerSources, remotes?: readonly string[]): WorkerTile | null {
	const dispatched = dispatchedWorkerOf(sources.dispatches, worktree);
	const questions = questionsIn(worktree, sources.questions);
	const kept = keptWait(worktree, sources);
	const named = workerName(worktree, sources, dispatched) ?? (questions.length > 0 || kept !== null ? { key: worktreeLabel(worktree), title: null, brief: null } : null);
	if (named === null) return null;
	const own = agentPart(worktree, sources);
	const agent = questions.some(question => !question.held) ? asking(own) : own;
	const waits = waitOf(questions, own, kept);
	const found = workerPullRequest(worktree, sources.pullRequests);
	return {
		worktree,
		questions,
		...named,
		...agent,
		agent: agent.agent ?? dispatched?.agent ?? null,
		workflow: dispatched?.workflow ? `${dispatched.workflow} workflow` : null,
		name: worktreeLabel(worktree),
		changes: describeWorkerChanges(worktree, remotes),
		pull: found?.pull ?? null,
		group: workerGroup({ agent: agent.status?.kind ?? null, pullRequest: found?.state ?? null, asks: waits !== null }),
		waits,
	};
}

/** A worktree whose agent races, undecided, with what Dispatch keeps of it. */
interface Racing {
	worktree: Worktree;
	attempt: RaceAttempt;
}

/** A race's card (issue 1244): it needs you while one of its agents does, and once all of them stopped. */
function raceTile(racing: readonly Racing[], sources: WorkerSources, remotes?: readonly string[]): WorkerTile | null {
	const members = racing.flatMap(({ worktree, attempt }) => {
		const worker = workerTile(worktree, sources, remotes);
		return worker === null ? [] : [{ label: attempt.label, worker }];
	});
	const first = members[0]?.worker;
	if (first === undefined) return null;
	const { arena } = racing[0]!.attempt;
	const stopped = racing.every(({ attempt }) => attempt.stopped === true);
	const waits = stopped ? { word: RACE_CARD_TEXT.pick, text: null } : members.find(({ worker }) => worker.waits !== null)?.worker.waits ?? null;
	const needs = waits !== null;
	return {
		worktree: first.worktree,
		questions: members.flatMap(({ worker }) => worker.questions),
		key: first.key,
		title: first.title,
		brief: first.brief,
		session: null,
		status: needs ? { kind: "needs-you", reason: null } : { kind: "working", progress: null },
		seen: false,
		words: stopped ? RACE_CARD_TEXT.pick : members.length === 1 ? "1 agent racing" : `${members.length} agents racing`,
		agent: joinNames(members.map(({ label }) => label)),
		workflow: null,
		name: arenaTitle(arena),
		note: null,
		changes: [],
		pull: null,
		group: needs ? "needs-you" : "working",
		waits,
		said: null,
		race: { arena, members, recommended: racing.find(({ attempt }) => attempt.recommended !== undefined)?.attempt.recommended ?? null },
	};
}

/** The repository's undecided races, by arena, each agent in the sidebar's order. */
function racesIn(repository: Pick<Repository, "worktrees">, dispatches: DispatchState | undefined): Map<string, Racing[]> {
	const races = new Map<string, Racing[]>();
	for (const worktree of repository.worktrees) {
		const worker = dispatchedWorkerOf(dispatches, worktree);
		const attempt = worker !== null && isRacing(worker) ? worker.attempt : undefined;
		if (attempt !== undefined) races.set(attempt.arena, [...races.get(attempt.arena) ?? [], { worktree, attempt }]);
	}
	return races;
}

/**
 * The workers of one repository, in the sidebar's order: its worktrees
 * linked to an issue, the primary checkout too, and Dispatch's quick fixes,
 * less the attempts of an arena, matched as the sidebar matches them
 * (`groupArenaRows`). A worktree that asks a question or waits for the person is there either way. A race
 * (issue 1244) is one card where its first agent is, and the attempt the
 * person kept is a worker as any other.
 */
export function workersOf(repository: Pick<Repository, "worktrees" | "remotes">, sources: WorkerSources): WorkerTile[] {
	const plain = new Set(groupArenaRows(repository.worktrees, sources.arenas).plain);
	const cards = new Map<Worktree, Racing[]>();
	const racing = new Set<Worktree>();
	for (const members of racesIn(repository, sources.dispatches).values()) {
		cards.set(members[0]!.worktree, members);
		for (const { worktree } of members) racing.add(worktree);
	}
	const shown = (worktree: Worktree) => plain.has(worktree) || questionsIn(worktree, sources.questions).length > 0 || keptWait(worktree, sources) !== null || dispatchedWorkerOf(sources.dispatches, worktree)?.attempt?.kept === true;
	return repository.worktrees.flatMap(worktree => {
		const race = cards.get(worktree);
		if (race !== undefined) return raceTile(race, sources, repository.remotes) ?? [];
		if (racing.has(worktree) || orchestrates(worktree, sources) || !shown(worktree)) return [];
		return workerTile(worktree, sources, repository.remotes) ?? [];
	});
}

/** Whether a worktree is the orchestrator's (issue 1229): its orchestrator runs there, or the board's first tile holds it. */
export function orchestrates(worktree: Worktree, sources: Pick<WorkerSources, "sessionsOf" | "held">): boolean {
	return sources.sessionsOf(worktree).some(isRunningOrchestrator) || sources.held?.(worktree) === true;
}

/**
 * The workers whose changes are compared with each other's (issue 1234):
 * those whose folder is there and whose pull request is not merged. A merged
 * one can still have a card, while its agent needs you. What the
 * orchestrator's tile holds (`held`, issue 1229) is no worker.
 */
export function comparedWorktrees(repository: Pick<Repository, "worktrees">, arenas: ArenaList | undefined, pullRequests: PullRequestList | undefined, held: (worktree: Worktree) => boolean = () => false, dispatches?: DispatchState): Worktree[] {
	const plain = new Set(groupArenaRows(repository.worktrees, arenas).plain);
	// A race's kept attempt (issue 1244) is a worker, renamed or not.
	return repository.worktrees.filter(worktree => (plain.has(worktree) || dispatchedWorkerOf(dispatches, worktree)?.attempt?.kept === true) &&
		(worktree.issue?.kind === "linked" || dispatchedWorkerOf(dispatches, worktree) !== null) && worktree.pathExists && workerPullRequest(worktree, pullRequests)?.state !== "merged" && !held(worktree));
}

/** How many workers need you: the tiles in Needs you, and the count on the phone's Orchestration row. */
export function needsYouCount(workers: readonly Pick<WorkerTile, "group">[]): number {
	return workers.filter(worker => worker.group === "needs-you").length;
}

/** A worker's heading: the issue's key, then its title when it was read. */
export function describeWorkerIssue(worker: Pick<WorkerTile, "key" | "title">): string {
	return worker.title === null ? worker.key : `${worker.key} ${worker.title}`;
}

/** The button on a merged worker's line, and beside Open on a tile with an open pull request. */
export const openPullRequestLabel = (number: number | null) => number === null ? "Open pull request" : `Open pull request #${number}`;

/** The line under a worker's issue: its agent, its workflow, and the worktree's name, as far as they are known. */
export const describeWorkerDetail = (worker: Pick<WorkerTile, "agent" | "workflow" | "name">) => [worker.agent, worker.workflow, worker.name].filter(Boolean).join(" \u00b7 ");
