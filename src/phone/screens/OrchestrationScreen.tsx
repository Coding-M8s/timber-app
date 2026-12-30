import { type ReactNode, useEffect, useRef, useState } from "react";
import { askedOf } from "../../shared/agent-question";
import type { Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PullRequestList } from "../../shared/pull-requests";
import type { TerminalSession } from "../../shared/terminal";
import { WORKER_GROUP_NAMES } from "../../shared/worker-groups";
import { NotStartedGlyph, StatusGlyph } from "../../mainview/components/StatusGlyph";
import { DISPATCH_LABEL } from "../../mainview/dispatch-format";
import { type QueuedRow, REMOVE_FROM_QUEUE, startLabel } from "../../mainview/dispatch-queue-format";
import { NO_WORKERS_TEXT, ORCHESTRATION_LABEL, type WorkerTile, describeWorkerDetail, describeWorkerIssue, openPullRequestLabel } from "../../mainview/orchestration-format";
import type { CrewQuestion } from "../../shared/crew";
import { hasPlanToShow } from "../../mainview/crew-plan-format";
import { sendQueueChange } from "../dispatch-send";
import { taskRef } from "../../shared/dispatch";
import { type PhoneBoardGroup, type PhoneBoardView, type PhoneWorkerSources, boardLayout, describeCardFoot, describeMergedPull, describeQueuedWait, phoneBoard, phoneOrchestrator, queuedCardKey, workerCardKey } from "../orchestration";
import type { OrchestrationReads, PhoneOrchestration } from "../orchestration-reads";
import type { LineScreen } from "../screen-pool";
import { SIDEWAYS_QUERY } from "../sideways";
import { useCardPlace } from "../use-card-place";
import { useMedia } from "../use-media";
import { type FollowedScreens, useOrchestration, useScreens } from "../use-orchestration";
import { CardMerge, type CardMerges } from "./CardMerge";
import type { WaitingMessages } from "./CardFollowUps";
import { CARD_LOST, type CardAsking, WorkerScreen } from "./CardQuestions";
import { useClearPlan } from "./ClearPlanSheet";
import { OrchestratorCard, type OrchestratorCardProps } from "./OrchestratorCard";
import { ScreenHeader, type Status } from "./parts";
import { PlanCard, type PlanFolds } from "./PlanCard";
import { RaceCard } from "./RaceCard";

/** Where a card's button goes: the worker's session, its worktree when it has none or is merged, or its pull request. */
export type OpenWorker = (worktreeId: string, to: { session: string } | { tab: "sessions" | "pull-request" }) => void;

export interface OrchestrationScreenProps {
	engine: PhoneEngine | null;
	repository: Repository;
	/** What the board reads beyond the workspace, kept while the desktop is the same. */
	board: PhoneOrchestration;
	workspace: Pick<PhoneWorkerSources, "arenas" | "sleeping" | "questions"> & { pullRequests: PullRequestList | undefined; sessions: readonly TerminalSession[] };
	status: Status;
	onBack: () => void;
	onOpen: OpenWorker;
	/** Open a race's arena (issue 1324). */
	onOpenArena: (arena: string) => void;
	/** Open the Dispatch screen (issue 1094). */
	onDispatch: () => void;
	/** Open the screen that plans work with the orchestrator, and the one that reviews its plan (issue 1243). */
	onPlan: () => void;
	onReview: () => void;
	planFolds: PlanFolds;
}

/** What a queued issue's two buttons do, or null while they are off: not connected, or another press still runs. */
type ChangeQueue = ((kind: "start" | "remove", row: QueuedRow) => void) | null;

/** Start now and Remove (issue 1094), one at a time, each sent once. What went wrong shows over the cards. */
function useQueueChange(engine: PhoneEngine | null, repository: string, board: PhoneOrchestration): ChangeQueue {
	const [running, setRunning] = useState(false);
	if (engine === null || running) return null;
	return (kind, { line }) => {
		setRunning(true);
		board.tell(null);
		void sendQueueChange(engine, { repository, change: { kind, issue: taskRef(line) } }).then(sent => {
			setRunning(false);
			if (sent.outcome !== "done") board.tell(sent.message);
		});
	};
}

/** How a card's questions are answered, and where an answer that did not arrive is said: over the cards, so it stays when its card moves. */
function useAsking(engine: PhoneEngine | null, board: PhoneOrchestration, sessions: readonly TerminalSession[]): CardAsking {
	const now = useRef(sessions);
	now.current = sessions;
	const failed = (issue: string, problem: string) => {
		const before = board.getState().notice;
		board.tell(before === null ? `${issue}: ${problem}` : `${before} ${issue}: ${problem}`);
	};
	return {
		engine, board, crewFailed: failed,
		agentFailed(id, issue, problem) {
			const session = now.current.find(each => each.id === id);
			// One answered elsewhere meanwhile is over. Nobody hearing is said either way.
			if (problem === CARD_LOST || (session !== undefined && askedOf(session, true) !== null)) failed(issue, problem);
		},
	};
}

/**
 * A repository's Orchestration board on the phone (issue 1093): the desktop's groups, order, and words, each worker a
 * square card with the last lines of its agent's screen. Dispatch, and a queued issue's Start now and Remove (issue
 * 1094), are the desktop's own, and a card answers what its worker asks (issue 1236). Upright the cards are stacked and the board scrolls down,
 * with Dispatch at the foot; sideways the same cards are one row that scrolls along, and Dispatch is in the header.
 * The orchestrator's card is first, and its plan's, while there is one, after it (issue 1243).
 */
export function OrchestrationScreen({ engine, repository, board, workspace, status, onBack, onOpen, onOpenArena, onDispatch, onPlan, onReview, planFolds }: OrchestrationScreenProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const live = liveEngine(engine, status);
	const read = useOrchestration(board, live, repository, workspace.pullRequests);
	const view = phoneBoard(repository, { ...workspace, ...read });
	const head = headCards(repository, { ...workspace, ...read }, read);
	const layout = boardLayout(view.groups, head.session?.id, head.plan !== null);
	const screens = useScreens(scroller, live, layout);
	const asking = useAsking(live, board, workspace.sessions);
	useCardPlace(scroller, board.place, layout);
	const { changeQueue, clearPlan } = useBoardPresses(live, repository.path, board, read);
	const dispatch = useDispatchPlaces(live, onDispatch);
	const back = () => {
		board.tell(null);
		onBack();
	};
	return (
		<main className="screen" data-screen="orchestration">
			<ScreenHeader title={ORCHESTRATION_LABEL} detail={repository.name} status={status} back="Back to Workspace" onBack={back}>{dispatch.header}</ScreenHeader>
			<BoardLines view={view} />
			<BoardNotice notice={read.notice} />
			<div ref={scroller} className="scroller worker-board">
				<HeadCards head={head} offer={read.offer} questions={view.orchestrator} screens={screens} board={board} engine={live} asking={asking} onOpen={onOpen} onPlan={onPlan} onReview={onReview} onClear={clearPlan.open} planFolds={planFolds} />
				<Groups groups={view.groups} screens={screens} asking={asking} waiting={waitingIn(repository, read)} merges={{ engine: live, board, view: read.plan }} onOpen={onOpen} onOpenArena={onOpenArena} changeQueue={changeQueue} />
				<NoWorkers view={view} />
			</div>
			{dispatch.foot}
			{clearPlan.sheet}
		</main>
	);
}

/** The messages that wait for the repository's workers, as last read. */
const waitingIn = (repository: Repository, { followUps }: OrchestrationReads): WaitingMessages => ({ repository: repository.path, followUps: followUps?.followUps ?? [] });

/** What the board sends the desktop beside its cards' own: the queue's presses, and the sheet that clears the plan. */
function useBoardPresses(live: PhoneEngine | null, repository: string, board: PhoneOrchestration, { plan, dispatches }: OrchestrationReads) {
	return { changeQueue: useQueueChange(live, repository, board), clearPlan: useClearPlan({ engine: live, board, repository, view: plan, dispatches }) };
}

/** The engine while the desktop can be asked. */
const liveEngine = (engine: PhoneEngine | null, status: Status): PhoneEngine | null => status === "not-connected" ? null : engine;

/** Dispatch: at the foot upright, and in the header sideways. */
const dispatchButton = (sideways: boolean, live: PhoneEngine | null, onDispatch: () => void) =>
	<button type="button" className={sideways ? "button-small worker-dispatch" : "button-main"} data-dispatch="true" disabled={live === null} onClick={onDispatch}>{DISPATCH_LABEL}</button>;

/** Dispatch where the phone is held now: in the header, or under the board. */
function useDispatchPlaces(live: PhoneEngine | null, onDispatch: () => void) {
	const sideways = useMedia(SIDEWAYS_QUERY);
	const button = dispatchButton(sideways, live, onDispatch);
	return { header: sideways && button, foot: <BoardFoot sideways={sideways}>{button}</BoardFoot> };
}

/** Upright, Dispatch is at the foot of the board. */
const BoardFoot = ({ sideways, children }: { sideways: boolean; children: ReactNode }) => sideways ? null : <div className="form-foot">{children}</div>;

/** Why something on the board did not do what was asked. */
function BoardNotice({ notice }: { notice: string | null }) {
	if (notice === null) return null;
	return <p className="field-error worker-notice" role="alert" data-worker-notice="true">{notice}</p>;
}

/** The orchestrator's card, and its plan's while there is one. */
function HeadCards({ head: { orchestrator, session, plan, dispatches }, offer, questions, screens, board, engine, asking, onOpen, onPlan, onReview, onClear, planFolds }: {
	head: ReturnType<typeof headCards>;
	offer: OrchestrationReads["offer"];
	questions: readonly CrewQuestion[];
	screens: FollowedScreens;
	board: PhoneOrchestration;
	engine: PhoneEngine | null;
	asking: CardAsking;
	onOpen: OrchestratorCardProps["onOpen"];
	onPlan: () => void;
	onReview: () => void;
	onClear: (planId: string) => void;
	planFolds: PlanFolds;
}) {
	// A session that started or ended may change what would start.
	useEffect(() => void board.rereadOffer(), [board, session?.id]);
	return (
		<>
			<OrchestratorCard
				orchestrator={orchestrator} offer={offer} questions={questions} asking={asking} onOpen={onOpen} onPlan={onPlan}
				lines={session === null ? undefined : screens.texts[session.id]} drawing={(session === null ? null : screens.drawings[session.id]) ?? null}
			/>
			{plan !== null && <PlanCard engine={engine} board={board} view={plan} dispatches={dispatches} onReview={onReview} onClear={onClear} planFolds={planFolds} />}
		</>
	);
}

/** What the two cards over the groups show: the orchestrator's, always, and its plan's while there is one (issue 1243). */
function headCards(repository: Repository, sources: PhoneWorkerSources, { offer, plan, dispatches: read }: OrchestrationReads) {
	const orchestrator = phoneOrchestrator(repository, sources, offer);
	const dispatches = read ?? undefined;
	return { orchestrator, dispatches, session: orchestrator.running?.session ?? null, plan: hasPlanToShow(plan ?? undefined, dispatches) ? plan! : null };
}

/** What an empty board says, once nothing is being read. */
function NoWorkers({ view: { groups, notes } }: { view: PhoneBoardView }) {
	if (groups.length > 0 || notes.length > 0) return null;
	return (
		<div className="empty" data-no-workers="true">
			<p>{NO_WORKERS_TEXT.title}</p>
			<p>{NO_WORKERS_TEXT.text}</p>
		</div>
	);
}

/** The desktop's summary, its workers-at-once line, which only says it here, and what is being read or made. */
function BoardLines({ view: { summary, limit, notes } }: { view: PhoneBoardView }) {
	return (
		<div className="worker-lines">
			<p role="status" data-worker-summary="true">{summary}</p>
			{limit !== null && <p data-worker-limit="true">{limit.workflow !== null && <>Workers run <code>{limit.workflow}</code>, </>}{limit.before} {limit.count} at once</p>}
			{notes.map(note => <p key={note} role="status" data-worker-note="true">{note}</p>)}
		</div>
	);
}

interface GroupProps {
	group: PhoneBoardGroup;
	screens: FollowedScreens;
	asking: CardAsking;
	waiting: WaitingMessages;
	merges: CardMerges;
	onOpen: OpenWorker;
	onOpenArena: (arena: string) => void;
	changeQueue: ChangeQueue;
}

/** Each group with something in it, in the desktop's order. */
function Groups({ groups, ...props }: Omit<GroupProps, "group"> & { groups: readonly PhoneBoardGroup[] }) {
	return groups.map(group => <Group key={group.group} group={group} {...props} />);
}

function Group(props: GroupProps) {
	const { group } = props;
	const count = group.group === "queued" ? group.queued.length : group.workers.length;
	const id = `workers-${group.group}`;
	return (
		<section className="worker-group" data-worker-group={group.group} aria-labelledby={id}>
			<h2 id={id} className="worker-group-name">{WORKER_GROUP_NAMES[group.group]} <span className="worker-group-count">{count}</span></h2>
			<ul className="worker-cards">{cardsOf(props)}</ul>
		</section>
	);
}

function cardsOf({ group, screens, asking, waiting, merges, onOpen, onOpenArena, changeQueue }: GroupProps): ReactNode {
	if (group.group === "queued") return group.queued.map(row => <QueuedCard key={queuedCardKey(row)} row={row} changeQueue={changeQueue} />);
	if (group.group === "merged") return group.workers.map(worker => <MergedCard key={worker.worktree.id} worker={worker} onOpen={onOpen} />);
	return group.workers.map(worker => {
		if (worker.race !== undefined) return <RaceCard key={worker.worktree.id} worker={worker} race={worker.race} asking={asking} onOpen={onOpen} onOpenArena={onOpenArena} />;
		const id = worker.session?.id;
		return <WorkerCard key={worker.worktree.id} worker={worker} lines={id === undefined ? undefined : screens.texts[id]} drawing={(id === undefined ? null : screens.drawings[id]) ?? null} asking={asking} waiting={waiting} merges={merges} onOpen={onOpen} />;
	});
}

/** A worker's state, with the mark the arena screen has. */
function WorkerState({ worker: { status, seen, words } }: { worker: WorkerTile }) {
	if (status === null) return <span className="arena-status">{words === "Not started" && <NotStartedGlyph />}{words}</span>;
	return <span className={`arena-status status-${status.kind}${seen ? " seen" : ""}`}><StatusGlyph status={status} seen={seen} />{words}</span>;
}

interface WorkerCardProps {
	worker: WorkerTile;
	lines: string | undefined;
	/** Its session's screen while it is followed. */
	drawing: LineScreen | null;
	asking: CardAsking;
	waiting: WaitingMessages;
	merges: CardMerges;
	onOpen: OpenWorker;
}

/** A worker: its issue and state, the last lines of its agent's screen or what it asks, its changes or its pull request, and where it opens. */
function WorkerCard({ worker, lines, drawing, asking, waiting, merges, onOpen }: WorkerCardProps) {
	const { worktree, session, words, pull, name } = worker;
	const issue = describeWorkerIssue(worker);
	const open = pull?.open ? pull : null;
	return (
		<li className={worker.group === "needs-you" ? "worker-card highlighted" : "worker-card"} data-card={workerCardKey(worker)} data-worker={worktree.path} data-buttons={open === null ? 1 : 2} aria-label={`${issue}: ${words}`}>
			<div className="worker-head">
				<span className="worker-issue">{issue}</span>
				<WorkerState worker={worker} />
				<span className="worker-detail">{describeWorkerDetail(worker)}</span>
			</div>
			<WorkerScreen worker={worker} lines={lines} drawing={drawing} asking={asking} waiting={waiting} />
			<CardMerge worker={worker} merges={merges} />
			<div className="worker-foot">
				<span className="worker-foot-text">{describeCardFoot(worker)}</span>
				{open !== null && <button type="button" className="button-small" data-open-pull={worktree.path} aria-label={openPullRequestLabel(open.number)} onClick={() => onOpen(worktree.id, { tab: "pull-request" })}>Pull request</button>}
				<button type="button" className="button-small" data-open-worker={worktree.path} aria-label={`Open ${name}`} onClick={() => onOpen(worktree.id, session === null ? { tab: "sessions" } : { session: session.id })}>Open</button>
			</div>
		</li>
	);
}

/** A queued issue: what it waits for, the command it runs, and Start now and Remove, which the desktop does. */
function QueuedCard({ row, changeQueue }: { row: QueuedRow; changeQueue: ChangeQueue }) {
	const off = changeQueue === null || row.starting;
	return (
		<li className="worker-card worker-line worker-queued" data-card={queuedCardKey(row)} data-queued={row.label}>
			<div className="worker-head">
				<span className="worker-issue">{describeWorkerIssue({ key: row.label, title: row.title })}</span>
				<span className="worker-detail">{describeQueuedWait(row)}</span>
			</div>
			<pre className="worker-command" data-commands="queued">{row.command}</pre>
			<div className="worker-foot">
				<button type="button" className="button-small" data-queue-start={row.label} aria-label={`${startLabel(row.line)}: ${row.label}`} disabled={off || row.line.held !== undefined} onClick={() => changeQueue?.("start", row)}>{startLabel(row.line)}</button>
				<button type="button" className="button-small" data-queue-remove={row.label} aria-label={`${REMOVE_FROM_QUEUE} ${row.label} from the queue`} disabled={off} onClick={() => changeQueue?.("remove", row)}>{REMOVE_FROM_QUEUE}</button>
			</div>
		</li>
	);
}

/** A merged worker: its pull request, and the worktree that is still there. */
function MergedCard({ worker, onOpen }: { worker: WorkerTile; onOpen: OpenWorker }) {
	const { worktree, name } = worker;
	return (
		<li className="worker-card worker-line" data-card={workerCardKey(worker)} data-worker={worktree.path}>
			<div className="worker-head">
				<span className="worker-issue">{describeWorkerIssue(worker)}</span>
				<span className="worker-detail">{describeMergedPull(worker)}</span>
			</div>
			<div className="worker-foot">
				<button type="button" className="button-small" data-open-worker={worktree.path} aria-label={`Open ${name}`} onClick={() => onOpen(worktree.id, { tab: "sessions" })}>Open</button>
			</div>
		</li>
	);
}
