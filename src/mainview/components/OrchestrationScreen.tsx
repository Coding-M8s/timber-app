/*
 * Orchestration for every repository (issue 1654): its row at the top of the
 * sidebar, and the screen it opens, a header with tabs over the dashboard or
 * one repository's board.
 */
import { useEffect, useRef, useState } from "react";
import { DISPATCH_LABEL } from "../dispatch-format";
import { onScreen } from "../on-screen";
import { DASHBOARD_TEXT, ORCHESTRATION_LABEL, describeOrchestrationSummary, describeWaitingForYou, describeWorkerCount } from "../orchestration-format";
import { type OrchestratorRow, type RepositoryOrchestration, type RowShown, type WorkerRow, allOrchestration, waitingIn } from "../orchestration-state";
import { SCORECARD_TEXT } from "../scorecard-format";
import { useAppState, useStore } from "../store/react";
import type { AppStore } from "../store/store";
import { GlobalHeader, GlobalRow, RepositoryCard } from "./GlobalView";
import { OrchestrationBoard, openWorker } from "./OrchestrationBoard";
import { OrchestrationIcon } from "./OrchestrationIcon";
import { Scorecard } from "./Scorecard";
import { NotStartedGlyph, StatusGlyph } from "./StatusGlyph";
import { SessionMark } from "./WorktreeRow";

/** The one Orchestration row, above the sidebar's filter, while Settings shows Orchestration. */
export function OrchestrationRow() {
	const store = useStore();
	const state = useAppState();
	const waiting = waitingIn(allOrchestration(state));
	return (
		<GlobalRow
			name={ORCHESTRATION_LABEL}
			icon={<OrchestrationIcon className="orchestration-row-icon" />}
			title={DASHBOARD_TEXT.rowTitle}
			count={waiting}
			countLabel={describeWaitingForYou(waiting)}
			selected={onScreen(state).kind === "orchestration"}
			onClick={() => store.openOrchestration(null)}
		/>
	);
}

/** One agent on a card: its mark, what it is and why it waits, and its state. It opens with one click. */
function agentRow(key: string, row: RowShown, open: () => void) {
	const color = row.waits ? " status-needs-you" : row.status === null ? "" : ` status-${row.status.kind}${row.seen ? " seen" : ""}`;
	return (
		<li key={key}>
			<button type="button" className="dashboard-row" onClick={open}>
				<span className="dashboard-row-mark" title={row.mark?.words}>
					{row.mark !== null ? <SessionMark mark={row.mark} /> : <span className={`screen-tile-status${color}`}>{row.status === null ? <NotStartedGlyph /> : <StatusGlyph status={row.status} seen={row.seen} />}</span>}
				</span>
				<span className="dashboard-row-text">
					<span className="dashboard-row-title">{row.title}</span>
					<span className="dashboard-row-subtitle">{row.subtitle}</span>
				</span>
				<span className={`dashboard-row-words${color}`}>{row.words}</span>
			</button>
		</li>
	);
}

/** A plan is decided only on the board, so its row opens that; otherwise the row opens the orchestrator's conversation. */
function openOrchestrator(store: AppStore, repository: string, { opens }: OrchestratorRow): void {
	if (opens === null) store.openOrchestration(repository);
	else store.revealSession(opens);
}

/** A race's one row opens its board, where the arena is; any other opens its worktree. */
function openRow(store: AppStore, repository: string, { worker }: WorkerRow): void {
	if (worker.race === undefined) openWorker(store, worker);
	else store.openOrchestration(repository);
}

function card(store: AppStore, repository: RepositoryOrchestration) {
	const { path, name, waiting, workers, orchestrator, note } = repository;
	return (
		<RepositoryCard
			key={path}
			repository={path}
			name={name}
			summary={describeWorkerCount(workers.length)}
			count={waiting}
			countLabel={describeWaitingForYou(waiting)}
			openText={DASHBOARD_TEXT.openBoard}
			openLabel={DASHBOARD_TEXT.openBoardOf(name)}
			onOpen={() => store.openOrchestration(path)}
		>
			{note !== null && <p className="dashboard-note">{note}</p>}
			{(orchestrator !== null || workers.length > 0) && (
				<ul className="dashboard-rows">
					{orchestrator !== null && agentRow("orchestrator", orchestrator, () => openOrchestrator(store, path, orchestrator))}
					{workers.map(row => agentRow(row.worker.worktree.id, row, () => openRow(store, path, row)))}
				</ul>
			)}
		</RepositoryCard>
	);
}

/** A card for each repository that has agents, and the others named under them. */
function dashboard(store: AppStore, repositories: readonly RepositoryOrchestration[]) {
	const cards = repositories.filter(repository => repository.card);
	const quiet = repositories.filter(repository => !repository.card);
	return (
		<div className="orchestration-groups">
			{cards.length === 0 && <p className="dashboard-note" role="status">{DASHBOARD_TEXT.nothing}</p>}
			{cards.length > 0 && <div className="global-cards">{cards.map(repository => card(store, repository))}</div>}
			{quiet.length > 0 && (
				<p className="dashboard-quiet">
					{DASHBOARD_TEXT.quiet}
					{quiet.map(({ path, name }) => <button key={path} type="button" className="text-button" aria-label={DASHBOARD_TEXT.openBoardOf(name)} onClick={() => store.openOrchestration(path)}>{name}</button>)}
				</p>
			)}
		</div>
	);
}

/** The Orchestration screen: the dashboard, or with `repository`, its board. The header stays while the part under it changes, so the keyboard stays on its tab. */
export function OrchestrationScreen({ repository }: { repository: string | null }) {
	const store = useStore();
	const state = useAppState();
	const all = allOrchestration(state);
	const shown = all.find(candidate => candidate.path === repository) ?? null;
	const [scorecard, setScorecard] = useState<string | null>(null);
	const current = useRef<HTMLButtonElement>(null);
	useEffect(() => setScorecard(null), [repository]);
	// What was pressed to come here may be gone, as a card's Open board is: the chosen tab takes the keyboard.
	useEffect(() => {
		if (document.activeElement === document.body) current.current?.focus();
	}, [repository, scorecard]);
	if (shown !== null && scorecard === shown.path) return <Scorecard repository={shown.path} name={shown.name} onBack={() => setScorecard(null)} />;

	// A repository with no agents has its tab while its board shows.
	const tabbed = all.filter(candidate => candidate.card || candidate.path === repository);
	const tabs = [{ id: null, name: DASHBOARD_TEXT.tab, count: 0 }, ...tabbed.map(({ path, name, waiting }) => ({ id: path, name, count: waiting }))];
	const cards = all.filter(candidate => candidate.card);
	const summary = shown === null
		? describeOrchestrationSummary(waitingIn(all), cards.reduce((sum, candidate) => sum + candidate.workers.length, 0), cards.length)
		: describeOrchestrationSummary(shown.waiting, shown.workers.length, null);
	return (
		<main className="workspace orchestration-board" aria-label={shown === null ? ORCHESTRATION_LABEL : `${ORCHESTRATION_LABEL} of ${shown.name}`}>
			<GlobalHeader
				title={ORCHESTRATION_LABEL}
				summary={summary}
				tabsLabel={DASHBOARD_TEXT.tabs}
				tabs={tabs}
				current={shown?.path ?? null}
				currentRef={current}
				countLabel={describeWaitingForYou}
				onPick={id => store.openOrchestration(id)}
				actions={shown === null ? undefined : (
					<>
						<button type="button" className="button orchestration-scorecard" onClick={() => setScorecard(shown.path)}>{SCORECARD_TEXT.button}</button>
						<button type="button" className="button primary orchestration-dispatch" onClick={() => store.openDialog({ kind: "dispatch-issues", repository: shown.path })}>{DISPATCH_LABEL}</button>
					</>
				)}
			/>
			{shown === null ? dashboard(store, all) : <OrchestrationBoard key={shown.path} repository={shown.path} />}
		</main>
	);
}
