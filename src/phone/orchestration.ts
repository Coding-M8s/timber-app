import type { ArenaList } from "../shared/arenas";
import type { CrewQuestion } from "../shared/crew";
import type { OrchestratorOffer } from "../shared/orchestrator-start";
import { isRunningOrchestrator } from "../shared/orchestrator";
import type { ShownStatus } from "../shared/session-status";
import { type DispatchState, isFix, taskKey } from "../shared/dispatch";
import type { Repository, Worktree } from "../shared/model";
import type { PullRequestList } from "../shared/pull-requests";
import type { TerminalSession } from "../shared/terminal";
import { type BoardGroup, WORKER_GROUP_ORDER, describeWorkerSummary } from "../shared/worker-groups";
import { describeStarting } from "../mainview/dispatch-format";
import { HELD_ON_PHONE, HELD_RACE_ON_PHONE, PLAN_UNKNOWN, type QueuedRow, STARTS_WITH_PLACE, describeLimit, describeWait, limitOf, limitWords, queuedRows } from "../mainview/dispatch-queue-format";
import { type WorkerTile, needsYouCount, orchestrates, questionsIn, workersOf } from "../mainview/orchestration-format";
import { ORCHESTRATOR_TEXT, describeRunningOrchestrator, orchestratorTarget } from "../mainview/orchestrator-format";
import { seenIn } from "../mainview/seen-status";
import { describeWaiting } from "../mainview/waiting";
import type { OrchestrationReads } from "./orchestration-reads";
import { sessionsIn } from "./phone-format";
import { lastLinesRow } from "./terminal-place";

/**
 * The phone's Orchestration row and board (issue 1093), as plain decisions so they are tested without a page. Who is
 * a worker, its group, and its words are the desktop's own (src/mainview/orchestration-format.ts and
 * src/shared/worker-groups.ts), from what the phone reads, so the two boards group the same way. The desktop also puts
 * a worker in Needs you for a review, a message, or a merge that waits, which the phone does not read into its board
 * yet (issue 1657).
 */

/** The switch on the Settings screen. It is this phone's own: nothing is sent to the desktop. */
export const ORCHESTRATION_SWITCH_TEXT = {
	title: "Orchestration",
	note: "Shows an Orchestration row in each repository on this phone. It must be on at the desktop too.",
	desktopOff: "Orchestration is off at the desktop. Turn it on there, in Settings, Orchestration.",
	queueUnread: "Where the queue stands could not be read.",
	notConnected: "Not connected to Timber, so the workers cannot be shown.",
} as const;

/** What the board says while it waits for a read. */
export const BOARD_READING = { queue: "Reading the queue.", pullRequests: "Reading the pull requests." } as const;

/** Off until the person turns it on: only the kept "on" counts. */
export const readOrchestrationChoice = (value: string | null): boolean => value === "on";
/** The choice as it is kept. */
export const writeOrchestrationChoice = (on: boolean): string => on ? "on" : "off";

/** Whether the row and the board show: this phone's switch and the desktop's are both on. The desktop's is null until it was read. */
export const orchestrationOn = (phone: boolean, desktop: boolean | null): boolean => phone && desktop === true;

/** What the workers are read from: the workspace as the phone has it, and what the board read. */
export interface PhoneWorkerSources {
	arenas: ArenaList | undefined;
	pullRequests: PullRequestList | undefined;
	sessions: readonly TerminalSession[];
	/** The worktrees (`Worktree.id`) where an agent sleeps. */
	sleeping?: readonly string[] | undefined;
	issues?: OrchestrationReads["issues"];
	/** Null when it could not be read, undefined before. */
	dispatches?: DispatchState | null | undefined;
	/** The questions that wait for an answer (issue 1236). */
	questions?: readonly CrewQuestion[] | undefined;
}

/** What `workersOf` reads, from what the phone has. */
function workerSources(repository: Repository, { arenas, pullRequests, sessions, sleeping = [], issues = {}, dispatches: read, questions }: PhoneWorkerSources) {
	return {
		arenas, pullRequests, issues, questions, dispatches: read ?? undefined,
		sessionsOf: (worktree: Worktree) => sessionsIn(sessions, worktree),
		asleep: (worktree: Worktree) => sleeping.includes(worktree.id),
		// The orchestrator's card holds the primary checkout's conversation, running or asleep, as the desktop's tile does (issue 1243).
		held: (worktree: Worktree) => worktree.path === repository.path && (orchestratorTarget(sessionsIn(sessions, worktree), []) !== null || sleeping.includes(worktree.id)),
		seen: seenIn(sessions),
	};
}

/** The workers of a repository, as the desktop's board has them. */
export const phoneWorkers = (repository: Repository, sources: PhoneWorkerSources): WorkerTile[] => workersOf(repository, workerSources(repository, sources));

/**
 * The crew questions of the primary checkout while the orchestrator holds it, so that it has no worker's card (issue
 * 1236), as the desktop's orchestrator tile shows them.
 */
export function orchestratorQuestions(repository: Repository, sources: PhoneWorkerSources): readonly CrewQuestion[] {
	const primary = repository.worktrees.find(worktree => worktree.path === repository.path);
	return primary !== undefined && orchestrates(primary, workerSources(repository, sources)) ? questionsIn(primary, sources.questions) : [];
}

/** What the orchestrator's card shows (issue 1243), first on the board whether or not one runs. */
export interface PhoneOrchestrator {
	/** The running conversation it stands for, or null. */
	running: { session: TerminalSession; typed: boolean } | null;
	asleep: boolean;
	words: string;
	status: ShownStatus | null;
	seen: boolean;
	/** The agent's name, or empty while none is known. */
	agent: string;
	/** The primary checkout's worktree, by id, or null when it is not listed. */
	worktree: string | null;
}

/**
 * The desktop tile's choice, from what a phone has: the marked orchestrator
 * running, else one asleep, else the newest agent running in the primary
 * checkout, else any agent asleep there.
 */
export function phoneOrchestrator(repository: Repository, sources: PhoneWorkerSources, offer: OrchestratorOffer | null | undefined): PhoneOrchestrator {
	const primary = repository.worktrees.find(worktree => worktree.path === repository.path);
	const sessions = primary === undefined ? [] : sessionsIn(sources.sessions, primary);
	const target = orchestratorTarget(sessions, []);
	const running = target?.kind === "running" && (isRunningOrchestrator(target.session) || offer?.asleep !== true) ? target : null;
	const card = { running, asleep: false, status: null, seen: false, agent: "", worktree: primary?.id ?? null };
	if (running !== null) {
		const { agent, status, seen, words } = describeRunningOrchestrator(running, seenIn(sources.sessions));
		return { ...card, agent, status, seen, words };
	}
	const asleep = offer?.asleep === true || (primary !== undefined && (sources.sleeping ?? []).includes(primary.id));
	if (asleep) return { ...card, asleep, words: ORCHESTRATOR_TEXT.asleep };
	return { ...card, agent: offer?.start?.agent ?? "", words: ORCHESTRATOR_TEXT.notStarted };
}

/**
 * What the row says after its name: "1 needs you", or empty when no worker does. Empty too until the arenas were read,
 * since an arena's attempt is no worker and would count until then.
 */
export const describeRowCount = (repository: Repository, sources: PhoneWorkerSources): string =>
	sources.arenas === undefined ? "" : describeWaiting(needsYouCount(phoneWorkers(repository, sources)));

/** One group of the board with what is in it. The queued issues have no worker yet. */
export type PhoneBoardGroup =
	| { group: Exclude<BoardGroup, "queued">; workers: WorkerTile[] }
	| { group: "queued"; queued: QueuedRow[] };

export interface PhoneBoardView {
	/** The desktop's summary line: "1 needs you, 2 working, 1 queued". */
	summary: string;
	/** The workers-at-once line: the one workflow every dispatched worker runs, if any, and the words around the count. Null until it was read, or when it could not be. */
	limit: { workflow: string | null; before: string; count: number } | null;
	/** The lines under the summary: what is being made, what is still being read, and what could not be. */
	notes: string[];
	/** The groups with something in them, in the desktop's order. */
	groups: PhoneBoardGroup[];
	/** The questions that wait on the orchestrator's card, over the groups (issue 1236). Counted in no group, as on the desktop. */
	orchestrator: readonly CrewQuestion[];
}

/** What the board says under its summary. An issue whose worktree is being made is in no group yet, so it is named here, as on the desktop. */
function boardNotes({ dispatches, pullRequests }: PhoneWorkerSources): string[] {
	const queue = dispatches === undefined ? BOARD_READING.queue : dispatches === null ? ORCHESTRATION_SWITCH_TEXT.queueUnread : describeStarting(dispatches);
	return [queue, pullRequests === undefined ? BOARD_READING.pullRequests : null].filter(note => note !== null);
}

/** What a card is found by while the board changes: its group and its worktree or issue. */
export const workerCardKey = ({ group, worktree }: Pick<WorkerTile, "group" | "worktree">): string => `${group}\0${worktree.id}`;
export const queuedCardKey = ({ line }: Pick<QueuedRow, "line">): string => `queued\0${taskKey(line)}`;

/** What the orchestrator's card is found by. */
export const ORCHESTRATOR_CARD_KEY = "orchestrator";
export const PLAN_CARD_KEY = "plan";

/** Changes whenever a card was added, moved, or removed, or shows another session. `session` is the orchestrator's card's, and `plan` whether the plan's card shows. */
export const boardLayout = (groups: readonly PhoneBoardGroup[], session: string = "", plan = false): string => [
	`${ORCHESTRATOR_CARD_KEY}\0${session}`,
	...(plan ? [PLAN_CARD_KEY] : []),
	...groups.flatMap(each => each.group === "queued" ? each.queued.map(queuedCardKey) : each.workers.map(worker => `${workerCardKey(worker)}\0${worker.session?.id ?? ""}`)),
].join("\n");

/** The whole board: its lines, and its groups in the desktop's order without the empty ones. */
export function phoneBoard(repository: Repository, sources: PhoneWorkerSources): PhoneBoardView {
	const workers = phoneWorkers(repository, sources);
	const dispatches = sources.dispatches ?? undefined;
	const queued = queuedRows(dispatches);
	const groups = WORKER_GROUP_ORDER.flatMap((group): PhoneBoardGroup[] => {
		if (group === "queued") return queued.length === 0 ? [] : [{ group, queued }];
		const inGroup = workers.filter(worker => worker.group === group);
		return inGroup.length === 0 ? [] : [{ group, workers: inGroup }];
	});
	return {
		summary: describeWorkerSummary([...workers.map(worker => worker.group), ...queued.map(() => "queued" as const)]),
		limit: dispatches === undefined ? null : { ...limitWords(dispatches), count: limitOf(dispatches) },
		notes: boardNotes(sources),
		groups,
		orchestrator: orchestratorQuestions(repository, sources),
	};
}

/** What a queued issue waits for: what blocks it, a free place, its plan's limit, or nothing any more once Start now was pressed. A held one says why, and what to do. */
export const describeQueuedWait = ({ line, note, starting }: Pick<QueuedRow, "line" | "note" | "starting">): string => {
	if (line.held !== undefined) return `${line.held} ${line.racers === undefined ? HELD_ON_PHONE : HELD_RACE_ON_PHONE}`;
	if (starting) return note;
	const blocked = isFix(line) ? null : describeWait(line);
	if (line.limit !== undefined) return [describeLimit(line.limit), blocked].filter(part => part !== null).join(" ");
	const wait = blocked ?? STARTS_WITH_PLACE;
	return line.limitUnknown === true ? `${wait}. ${PLAN_UNKNOWN}` : wait;
};

/** A merged worker's words: "PR #57, merged". */
export const describeMergedPull = ({ pull }: Pick<WorkerTile, "pull">): string => pull === null ? "Merged" : `PR #${pull.number}, merged`;

/** The foot of a card: its open pull request's number, checks, and review, or else its changes, in the desktop tile's words. */
export const describeCardFoot = ({ pull, changes }: Pick<WorkerTile, "pull" | "changes">): string =>
	pull?.open ? pull.flags.join(" \u00b7 ") : changes.join(", ");

/** The last lines of an agent's screen as text: its rows down to the cursor or the last one with text, without the blank rows above. */
export function lastLines(cursorRow: number, rowTexts: readonly string[]): string {
	const rows = rowTexts.slice(0, lastLinesRow(cursorRow, rowTexts) + 1);
	const first = rows.findIndex(row => row.trim() !== "");
	return first === -1 ? "" : rows.slice(first).join("\n");
}
