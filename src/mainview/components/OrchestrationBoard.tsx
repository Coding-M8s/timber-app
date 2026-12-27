import { type ReactNode, useState } from "react";
import { PAUSED } from "../../shared/crew-plan";
import { type DispatchFailure, isFix, taskKey, taskRef } from "../../shared/dispatch";
import type { DispatchFix } from "../../shared/quick-fix";
import { WORKER_GROUP_NAMES, WORKER_GROUP_ORDER, type BoardGroup, type WorkerGroup, describeWorkerSummary } from "../../shared/worker-groups";
import { describeWaiting } from "../waiting";
import {
	BRIEF_COPIED, COPY_BRIEF, NO_WORKERS_TEXT, ORCHESTRATION_LABEL, RACE_CARD_TEXT, type RaceCard, type WorkerTile,
	describeWorkerDetail, describeWorkerIssue, needsYouCount, openPullRequestLabel, workersOf,
} from "../orchestration-format";
import { GIVE_AGENT, LIMIT_CHOICES, LIMIT_LABEL, NO_OTHER_AGENT, PICK_AGENT, type QueuedRow, REMOVE_FROM_QUEUE, limitOf, limitWords, queuedRows, startLabel } from "../dispatch-queue-format";
import { DISPATCH_AGAIN, DISPATCH_LABEL, describeDispatchFailure, describeStarting, standingFailures } from "../dispatch-format";
import { onScreen, orchestrationShown } from "../on-screen";
import { SCORECARD_TEXT } from "../scorecard-format";
import { orchestratorHolds } from "../orchestrator-format";
import { useAppState, useStore } from "../store/react";
import { type AppState, sessionsOf, sleepsAnAgent } from "../store/state";
import type { AppStore } from "../store/store";
import { CardAddOns } from "./card-addons";
import { CrewPlanCard } from "./CrewPlanCard";
import type { CardScreen } from "./card-addons/card-addon";
import { OrchestrationIcon } from "./OrchestrationIcon";
import { OrchestratorSection } from "./Orchestrator";
import { Scorecard } from "./Scorecard";
import { agentOptionLabel } from "./worktree-modes/agent-choice";
import { ScreenTile, SessionScreen } from "./ScreenTile";
import { StatusGlyph } from "./StatusGlyph";

/** The workers of one repository, as the store holds them now. */
export function workersIn(state: AppState, repository: string): WorkerTile[] {
	const listed = state.repositories.find(candidate => candidate.path === repository);
	if (listed === undefined) return [];
	return workersOf(listed, {
		held: orchestratorHolds(state, repository),
		arenas: state.arenas[repository],
		pullRequests: state.pullRequests[repository],
		issues: state.issues,
		dispatches: state.dispatches[repository],
		sessionsOf: worktree => sessionsOf(state, worktree.id),
		asleep: worktree => sleepsAnAgent(state, worktree.id),
		seen: state.seenStatuses,
		questions: state.crewQuestions,
		reviews: state.reviewLoops[repository],
	});
}

/**
 * The Orchestration row in the sidebar (issue 1090), under the Issues row of
 * each repository while Settings shows Orchestration. It says how many
 * workers need you, and nothing when none does.
 */
export function OrchestrationRow({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const selected = orchestrationShown(onScreen(state)) === repository;
	const waiting = needsYouCount(workersIn(state, repository));
	return (
		<button
			type="button"
			className={selected ? "row orchestration-row selected" : "row orchestration-row"}
			aria-current={selected}
			title="The repository's workers, the worktrees linked to an issue and Dispatch's quick fixes, with every agent's live screen"
			onClick={() => store.openOrchestration(repository)}
		>
			<span className="row-line">
				<OrchestrationIcon className="orchestration-row-icon" />
				<span className="row-name">{ORCHESTRATION_LABEL}</span>
				{waiting > 0 && <span className="orchestration-row-count" title={describeWaiting(waiting)} aria-label={describeWaiting(waiting)}>{waiting}</span>}
			</span>
		</button>
	);
}

/** A saved agent in a held issue's list: its name, and the words the Dispatch dialog shows for it. */
export interface OfferedAgent {
	name: string;
	label: string;
}

export interface OrchestrationBoardViewProps {
	/** The repository's name. */
	name: string;
	workers: readonly WorkerTile[];
	/** That worktrees are being made, or null. */
	starting?: string | null;
	/** What went wrong for each issue or quick fix Dispatch could not start whole. `again` opens Dispatch with a quick fix that started nothing typed in. */
	failures?: readonly { text: string; dismiss: () => void; again?: () => void }[];
	/** The issues that wait, one line each. */
	queued?: readonly QueuedRow[];
	/** Workers at once, and the workflow every dispatched worker runs. */
	limit: number;
	limitText: ReturnType<typeof limitWords>;
	onLimit: (limit: number) => void;
	onStart: (row: QueuedRow) => void;
	onRemove: (row: QueuedRow) => void;
	/** The saved agents Dispatch offers, for an issue that is held. */
	agents?: readonly OfferedAgent[];
	onAgent: (row: QueuedRow, agent: string) => void;
	onDispatch: () => void;
	/** Show the scorecard in place of the groups (issue 1248). */
	onScorecard: () => void;
	onOpen: (worker: WorkerTile) => void;
	onOpenPullRequest: (url: string) => void;
	/** Put a quick fix's whole brief on the clipboard (issue 1233). */
	onCopyBrief: (brief: string) => void;
	/** Open a race's arena (issue 1244). */
	onOpenArena: (arena: string) => void;
	/** The live screen of a worker's session, drawn only in a window. It tells `onDrawing` what it shows. */
	screen?: (worker: WorkerTile, onDrawing: (drawing: CardScreen | null) => void) => ReactNode;
	/** The add-ons under a worker's tile, given what its screen shows. */
	addOns?: (worker: WorkerTile, screen: CardScreen | null) => ReactNode;
	/** The orchestrator's tile (issue 1229), the first on the board. */
	orchestrator?: ReactNode;
	/** The orchestrator's plan (issue 1238), under its tile. */
	plan?: ReactNode;
}

/** The changes under a worker's tile, then its open pull request's flags. */
const workerChanges = (worker: WorkerTile) => worker.pull?.open ? [...worker.changes, worker.pull.flags.join(" · ")] : worker.changes;

/** The buttons of a worker's tile: its open pull request, when it has one, and Open. */
function workerActions(props: OrchestrationBoardViewProps, worker: WorkerTile) {
	const open = worker.pull?.open ? worker.pull : null;
	const { brief } = worker;
	return (
		<>
			{brief !== null && <button type="button" className="text-button" title={brief} aria-label={`${COPY_BRIEF} of ${worker.name}`} onClick={() => props.onCopyBrief(brief)}>{COPY_BRIEF}</button>}
			{open !== null && <button type="button" className="text-button" title={open.sentence} aria-label={openPullRequestLabel(open.number)} onClick={() => props.onOpenPullRequest(open.url)}>{openPullRequestLabel(null)}</button>}
			<button type="button" className="text-button" aria-label={`Open ${worker.name}`} onClick={() => props.onOpen(worker)}>Open</button>
		</>
	);
}

/** A worker's tile, in Needs you, Pull request open, Working, or Idle, with its add-ons. It holds what the tile's screen shows, for them. */
function WorkerCard({ board: props, worker }: { board: OrchestrationBoardViewProps; worker: WorkerTile }) {
	const [drawing, setDrawing] = useState<CardScreen | null>(null);
	const issue = describeWorkerIssue(worker);
	return (
		<ScreenTile
			label={`${issue}: ${worker.words}`}
			name={<>{worker.key}{worker.title !== null && <span className="orchestration-title"> {worker.title}</span>}</>}
			words={worker.words}
			status={worker.status}
			seen={worker.seen}
			notStarted={worker.status === null && worker.words === "Not started"}
			detail={describeWorkerDetail(worker)}
			screen={worker.session !== null ? props.screen?.(worker, setDrawing) ?? false : null}
			onScreenClick={() => props.onOpen(worker)}
			screenTitle={`Open ${worker.name}`}
			note={worker.note}
			changes={workerChanges(worker)}
			actions={workerActions(props, worker)}
			after={props.addOns?.(worker, drawing)}
			highlighted={worker.group === "needs-you"}
		/>
	);
}

/** One agent of a race's card (issue 1244): its attempt, its state, and a way to it. */
function raceMember(props: OrchestrationBoardViewProps, { label, worker }: RaceCard["members"][number]) {
	return (
		<li key={label} className="orchestration-racer">
			<div className="orchestration-racer-line">
				<span className="orchestration-racer-name">{[label, worker.agent].filter(Boolean).join(" \u00b7 ")}</span>
				<span className={`screen-tile-status${worker.status ? ` status-${worker.status.kind}` : ""}${worker.seen ? " seen" : ""}`}>
					{worker.status !== null && <StatusGlyph status={worker.status} seen={worker.seen} />}
					{worker.words}
				</span>
				<button type="button" className="text-button" aria-label={`Open ${label} of ${worker.key}`} onClick={() => props.onOpen(worker)}>Open</button>
			</div>
			{props.addOns?.(worker, null)}
		</li>
	);
}

/** A race's one card (issue 1244): each agent's state, what the orchestrator recommends, and its arena, where the person picks. */
function RaceTileCard({ board: props, worker, race }: { board: OrchestrationBoardViewProps; worker: WorkerTile; race: RaceCard }) {
	const issue = describeWorkerIssue(worker);
	return (
		<article className={worker.group === "needs-you" ? "screen-tile highlighted" : "screen-tile"} aria-label={`${issue}: ${worker.words}`}>
			<div className="screen-tile-head">
				<span className="screen-tile-label">{worker.key}{worker.title !== null && <span className="orchestration-title"> {worker.title}</span>}</span>
				<span className={`screen-tile-status${worker.status ? ` status-${worker.status.kind}` : ""}`}>
					{worker.status !== null && <StatusGlyph status={worker.status} seen={false} />}
					{worker.words}
				</span>
			</div>
			<p className="screen-tile-detail">{worker.name}</p>
			<ul className="orchestration-racers">{race.members.map(member => raceMember(props, member))}</ul>
			{race.recommended !== null && <p className="screen-tile-note">{RACE_CARD_TEXT.recommends(race.recommended)}</p>}
			<div className="screen-tile-foot">
				<span className="screen-tile-changes" />
				<span className="screen-tile-actions">
					<button type="button" className="text-button" aria-label={`${RACE_CARD_TEXT.open}: ${issue}`} onClick={() => props.onOpenArena(race.arena)}>{RACE_CARD_TEXT.open}</button>
				</span>
			</div>
		</article>
	);
}

/** A merged worker: one line, with its issue and a way to its pull request. */
function mergedLine(props: OrchestrationBoardViewProps, worker: WorkerTile) {
	const { pull } = worker;
	return (
		<li key={worker.worktree.id} className="orchestration-merged">
			<span className="orchestration-merged-key">{worker.key}</span>
			{worker.title !== null && <span className="orchestration-merged-title">{worker.title}</span>}
			{pull !== null && <button type="button" className="text-button" title={pull.sentence} onClick={() => props.onOpenPullRequest(pull.url)}>{openPullRequestLabel(pull.number)}</button>}
		</li>
	);
}

/**
 * A held issue's other agent (issue 1232). Picking changes nothing until the
 * button is pressed: arrow keys change a list, and with a place free the
 * issue starts at once.
 */
function HeldAgent({ row, agents, onAgent }: { row: QueuedRow; agents: readonly OfferedAgent[]; onAgent: (row: QueuedRow, agent: string) => void }) {
	const [picked, setPicked] = useState("");
	if (agents.length === 0) return <span className="orchestration-queued-note">{NO_OTHER_AGENT}</span>;
	const agent = agents.some(({ name }) => name === picked) ? picked : "";
	return (
		<span className="orchestration-queued-agent">
			<select className="field-input" aria-label={`${PICK_AGENT} for ${row.label}`} value={agent} onChange={event => setPicked(event.target.value)}>
				<option value="">{PICK_AGENT}</option>
				{agents.map(({ name, label }) => <option key={name} value={name}>{label}</option>)}
			</select>
			<button type="button" className="text-button" aria-label={`${GIVE_AGENT}: ${row.label}`} disabled={agent === ""} onClick={() => onAgent(row, agent)}>{GIVE_AGENT}</button>
		</span>
	);
}

/** A queued issue: its key and title, what it waits for, the command it will run, and its two buttons. */
function queuedLine({ onStart, onRemove, onAgent, agents = [] }: OrchestrationBoardViewProps, row: QueuedRow) {
	return (
		<li key={taskKey(row.line)} className="orchestration-queued">
			<span className="orchestration-merged-key">{row.label}</span>
			<span className="orchestration-queued-text">
				{row.title !== null && <span className="orchestration-queued-title">{row.title}</span>}
				<span className="orchestration-queued-note" role="status">{row.note}</span>
				<code className="orchestration-queued-command">{row.command}</code>
				{row.line.held !== undefined && row.line.held !== PAUSED && row.line.racers === undefined && <HeldAgent row={row} agents={agents} onAgent={onAgent} />}
			</span>
			<button type="button" className="text-button" aria-label={`${startLabel(row.line)} ${row.label}`} disabled={row.starting || row.line.held !== undefined} onClick={() => onStart(row)}>{startLabel(row.line)}</button>
			<button type="button" className="text-button" aria-label={`${REMOVE_FROM_QUEUE} ${row.label} from the queue`} disabled={row.starting} onClick={() => onRemove(row)}>{REMOVE_FROM_QUEUE}</button>
		</li>
	);
}

/** The header's second line: how many workers run at once, which can be changed there. */
function limitLine({ limit, limitText: { workflow, before }, onLimit }: OrchestrationBoardViewProps) {
	return (
		<p className="orchestration-limit">
			{workflow !== null && <>Workers run <code>{workflow}</code>, </>}{before}{" "}
			<select aria-label={LIMIT_LABEL} value={limit} onChange={event => onLimit(Number(event.target.value))}>
				{LIMIT_CHOICES.map(choice => <option key={choice} value={choice}>{choice}</option>)}
			</select>
			{" "}at once
		</p>
	);
}

/** The Queued group, or null with nothing queued. */
function queuedGroup(props: OrchestrationBoardViewProps) {
	const { queued = [] } = props;
	return queued.length === 0 ? null : groupSection("queued", queued.length, <ul className="orchestration-merged-list">{queued.map(row => queuedLine(props, row))}</ul>);
}

function groupOf(props: OrchestrationBoardViewProps, group: WorkerGroup, workers: readonly WorkerTile[]) {
	return groupSection(group, workers.length, group === "merged"
		? <ul className="orchestration-merged-list">{workers.map(worker => mergedLine(props, worker))}</ul>
		: <ul className="orchestration-tiles">{workers.map(worker => <li key={worker.worktree.id}>{worker.race === undefined ? <WorkerCard board={props} worker={worker} /> : <RaceTileCard board={props} worker={worker} race={worker.race} />}</li>)}</ul>);
}

/** One group: its name, its count, and what is in it. */
function groupSection(group: BoardGroup, count: number, children: ReactNode) {
	const id = `orchestration-group-${group}`;
	return (
		<section key={group} className={`orchestration-group group-${group}`} aria-labelledby={id}>
			<h3 id={id} className="orchestration-group-title">
				{WORKER_GROUP_NAMES[group]}
				<span className="orchestration-group-count">{count}</span>
			</h3>
			{children}
		</section>
	);
}

/**
 * A repository's Orchestration board (issue 1090), in place of the selected
 * worktree: a header with a summary, then every worker in its group, the ones
 * that need you first. Only the groups scroll; the window never does.
 * `OrchestrationBoard` gives it what the store has.
 */
export function OrchestrationBoardView(props: OrchestrationBoardViewProps) {
	const { name, workers, starting = null, failures = [], queued = [] } = props;
	return (
		<main className="workspace orchestration-board" aria-label={`${ORCHESTRATION_LABEL} of ${name}`}>
			<header className="orchestration-header">
				<div className="orchestration-heading">
					<h2>{ORCHESTRATION_LABEL}</h2>
					<span className="orchestration-repository">{name}</span>
					<button type="button" className="button orchestration-scorecard" onClick={props.onScorecard}>{SCORECARD_TEXT.button}</button>
					<button type="button" className="button primary orchestration-dispatch" onClick={props.onDispatch}>{DISPATCH_LABEL}</button>
				</div>
				<p className="orchestration-summary" role="status">{describeWorkerSummary([...workers.map(worker => worker.group), ...queued.map(() => "queued" as const)])}</p>
				{limitLine(props)}
			</header>
			<div className="orchestration-groups">
				{props.orchestrator}
				{props.plan}
				{starting !== null && <p className="orchestration-starting" role="status">{starting}</p>}
				{failures.length > 0 && <ul className="orchestration-failures" role="alert">{failures.map(({ text, dismiss, again }) => (
					<li key={text}>
						<span>{text}</span>
						{again !== undefined && <button type="button" className="button quiet" onClick={again}>{DISPATCH_AGAIN}</button>}
						<button type="button" className="button quiet" onClick={dismiss}>Dismiss</button>
					</li>
				))}</ul>}
				{workers.length + queued.length === 0
					? (
						<div className="board-quiet" role="status">
							<p className="board-quiet-title">{NO_WORKERS_TEXT.title}</p>
							<p className="board-quiet-text">{NO_WORKERS_TEXT.text}</p>
						</div>
					)
					: WORKER_GROUP_ORDER.flatMap(group => {
						if (group === "queued") return [queuedGroup(props)];
						const inGroup = workers.filter(worker => worker.group === group);
						return inGroup.length === 0 ? [] : [groupOf(props, group, inGroup)];
					})}
			</div>
		</main>
	);
}

/** Open lands in the worker's newest agent session with the keyboard in it, or in its Workspace tab when it has none. */
function openWorker(store: AppStore, worker: WorkerTile): void {
	if (worker.session !== null) {
		store.revealSession(worker.session.id, true);
		return;
	}
	store.select(worker.worktree.id);
	store.showTab("workspace");
}

/** A quick fix's failure that started nothing, which the Dispatch dialog takes again, or null. */
function fixOf(failure: DispatchFailure): (DispatchFailure & DispatchFix) | null {
	// The dialog types no race (issue 1244), so a raced one is not taken again as a single agent's.
	return isFix(failure) && failure.racers === undefined && (failure.kind === "not-created" || failure.kind === "linked") ? failure : null;
}

/** What went wrong for Dispatch, as the board lists it. */
function failureLines(store: AppStore, state: AppState, repository: string): NonNullable<OrchestrationBoardViewProps["failures"]> {
	const worktrees = state.repositories.find(candidate => candidate.path === repository)?.worktrees ?? [];
	return standingFailures(state.dispatches[repository], worktrees).map(failure => {
		const again = fixOf(failure);
		return {
			text: describeDispatchFailure(failure, worktrees),
			dismiss: () => store.dismissDispatchFailure(repository, failure),
			...(again === null ? {} : { again: () => store.openDialog({ kind: "dispatch-issues", repository, again }) }),
		};
	});
}

/** A quick fix's brief on the clipboard, and a word that it is. */
function copyBrief(store: AppStore, brief: string): void {
	void store.copyText(brief).then(() => store.showToast(BRIEF_COPIED));
}

/** The Orchestration board of the repository the store shows. */
export function OrchestrationBoard({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const listed = state.repositories.find(candidate => candidate.path === repository);
	const barred = new Set(state.dispatches[repository]?.notOffered.map(agent => agent.name));
	// The board is keyed by repository, so another one opens on its groups.
	const [scorecard, setScorecard] = useState(false);
	if (scorecard) return <Scorecard repository={repository} name={listed?.name ?? repository} onBack={() => setScorecard(false)} />;
	return (
		<OrchestrationBoardView
			agents={state.preferences.agents.filter(({ name }) => !barred.has(name)).map(agent => ({ name: agent.name, label: agentOptionLabel(agent, state.agentLocations, state.agentSignIns) }))}
			onAgent={({ line }, agent) => void store.changeDispatchQueue(repository, { kind: "agent", issue: taskRef(line), agent })}
			name={listed?.name ?? repository}
			workers={workersIn(state, repository)}
			starting={describeStarting(state.dispatches[repository])}
			failures={failureLines(store, state, repository)}
			queued={queuedRows(state.dispatches[repository])}
			limit={limitOf(state.dispatches[repository])}
			limitText={limitWords(state.dispatches[repository])}
			onLimit={limit => void store.changeDispatchQueue(repository, { kind: "limit", limit })}
			onStart={({ line }) => void store.changeDispatchQueue(repository, { kind: "start", issue: taskRef(line) })}
			onRemove={({ line }) => void store.changeDispatchQueue(repository, { kind: "remove", issue: taskRef(line) })}
			onDispatch={() => store.openDialog({ kind: "dispatch-issues", repository })}
			onScorecard={() => setScorecard(true)}
			onOpen={worker => openWorker(store, worker)}
			onOpenPullRequest={url => void store.openLink(url)}
			onCopyBrief={brief => copyBrief(store, brief)}
			onOpenArena={arena => store.showArena(repository, arena)}
			screen={(worker, onDrawing) => worker.session && <SessionScreen key={worker.session.id} store={store} id={worker.session.id} onDrawing={onDrawing} />}
			addOns={(worker, screen) => <CardAddOns repository={repository} worker={worker} screen={screen} />}
			orchestrator={<OrchestratorSection repository={repository} />}
			plan={<CrewPlanCard repository={repository} />}
		/>
	);
}
