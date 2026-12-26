import { type ReactNode, useRef, useState } from "react";
import type { Repository } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import type { PullRequestList } from "../../shared/pull-requests";
import type { TerminalSession } from "../../shared/terminal";
import { WORKER_GROUP_NAMES } from "../../shared/worker-groups";
import { NotStartedGlyph, StatusGlyph } from "../../mainview/components/StatusGlyph";
import { DISPATCH_LABEL } from "../../mainview/dispatch-format";
import { type QueuedRow, REMOVE_FROM_QUEUE, startLabel } from "../../mainview/dispatch-queue-format";
import { NO_WORKERS_TEXT, ORCHESTRATION_LABEL, type WorkerTile, describeWorkerDetail, describeWorkerIssue, openPullRequestLabel } from "../../mainview/orchestration-format";
import { sendQueueChange } from "../dispatch-send";
import { taskRef } from "../../shared/dispatch";
import { type PhoneBoardGroup, type PhoneBoardView, type PhoneWorkerSources, boardLayout, describeCardFoot, describeMergedPull, describeQueuedWait, phoneBoard, queuedCardKey, workerCardKey } from "../orchestration";
import type { PhoneOrchestration } from "../orchestration-reads";
import { SIDEWAYS_QUERY } from "../sideways";
import { useCardPlace } from "../use-card-place";
import { useMedia } from "../use-media";
import { useOrchestration, useScreens } from "../use-orchestration";
import { Chevron, ConnectionStatus, type Status } from "./parts";

/** Where a card's button goes: the worker's session, its worktree when it has none or is merged, or its pull request. */
export type OpenWorker = (worktreeId: string, to: { session: string } | { tab: "sessions" | "pull-request" }) => void;

export interface OrchestrationScreenProps {
	engine: PhoneEngine | null;
	repository: Repository;
	/** What the board reads beyond the workspace, kept while the desktop is the same. */
	board: PhoneOrchestration;
	workspace: Pick<PhoneWorkerSources, "arenas" | "sleeping"> & { pullRequests: PullRequestList | undefined; sessions: readonly TerminalSession[] };
	status: Status;
	onBack: () => void;
	onOpen: OpenWorker;
	/** Open the Dispatch screen (issue 1094). */
	onDispatch: () => void;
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

/**
 * A repository's Orchestration board on the phone (issue 1093): the desktop's groups, order, and words, each worker a
 * square card with the last lines of its agent's screen. Dispatch, and a queued issue's Start now and Remove (issue
 * 1094), are the desktop's own; nothing here changes a worker. Upright the cards are stacked and the board scrolls down,
 * with Dispatch at the foot; sideways the same cards are one row that scrolls along, and Dispatch is in the header.
 */
export function OrchestrationScreen({ engine, repository, board, workspace, status, onBack, onOpen, onDispatch }: OrchestrationScreenProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const live = status === "not-connected" ? null : engine;
	const read = useOrchestration(board, live, repository, workspace.pullRequests);
	const view = phoneBoard(repository, { ...workspace, ...read });
	const layout = boardLayout(view.groups);
	const screens = useScreens(scroller, live, layout);
	useCardPlace(scroller, board.place, layout);
	const sideways = useMedia(SIDEWAYS_QUERY);
	const changeQueue = useQueueChange(live, repository.path, board);
	const dispatch = <button type="button" className={sideways ? "button-small worker-dispatch" : "button-main"} data-dispatch="true" disabled={live === null} onClick={onDispatch}>{DISPATCH_LABEL}</button>;
	const back = () => {
		board.tell(null);
		onBack();
	};
	return (
		<main className="screen" data-screen="orchestration">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back to Workspace" onClick={back}><Chevron back size={20} /></button>
				<div className="worktree-title">
					<h1>{ORCHESTRATION_LABEL}</h1>
					<span className="row-detail">{repository.name}</span>
				</div>
				<ConnectionStatus status={status} />
				{sideways && dispatch}
			</header>
			<BoardLines view={view} />
			{read.notice !== null && <p className="field-error worker-notice" role="alert" data-worker-notice="true">{read.notice}</p>}
			<div ref={scroller} className="scroller worker-board">
				{view.groups.map(group => <Group key={group.group} group={group} screens={screens} onOpen={onOpen} changeQueue={changeQueue} />)}
				<NoWorkers view={view} />
			</div>
			{!sideways && <div className="form-foot">{dispatch}</div>}
		</main>
	);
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
	screens: Readonly<Record<string, string>>;
	onOpen: OpenWorker;
	changeQueue: ChangeQueue;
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

function cardsOf({ group, screens, onOpen, changeQueue }: GroupProps): ReactNode {
	if (group.group === "queued") return group.queued.map(row => <QueuedCard key={queuedCardKey(row)} row={row} changeQueue={changeQueue} />);
	if (group.group === "merged") return group.workers.map(worker => <MergedCard key={worker.worktree.id} worker={worker} onOpen={onOpen} />);
	return group.workers.map(worker => <WorkerCard key={worker.worktree.id} worker={worker} lines={worker.session === null ? undefined : screens[worker.session.id]} onOpen={onOpen} />);
}

/** A worker's state, with the mark the arena screen has. */
function WorkerState({ worker: { status, seen, words } }: { worker: WorkerTile }) {
	if (status === null) return <span className="arena-status">{words === "Not started" && <NotStartedGlyph />}{words}</span>;
	return <span className={`arena-status status-${status.kind}${seen ? " seen" : ""}`}><StatusGlyph status={status} seen={seen} />{words}</span>;
}

/** A worker: its issue and state, the last lines of its agent's screen, its changes or its pull request, and where it opens. */
function WorkerCard({ worker, lines, onOpen }: { worker: WorkerTile; lines: string | undefined; onOpen: OpenWorker }) {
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
			{session === null
				? <p className="worker-note">{worker.note}</p>
				: <div className="worker-screen" data-screen-of={session.id} aria-hidden="true"><pre>{lines}</pre></div>}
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
