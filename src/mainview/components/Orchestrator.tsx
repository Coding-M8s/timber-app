import { type ReactNode, useEffect, useState } from "react";
import type { CrewQuestion } from "../../shared/crew";
import { roleFor } from "../../shared/crews";
import { orchestratorPrompt } from "../../shared/orchestrator";
import { ASKS_WORDS, orchestrates, questionsIn } from "../orchestration-format";
import { ORCHESTRATOR_TEXT, type OrchestratorTarget, type OrchestratorTile, orchestratorHolds, orchestratorTile } from "../orchestrator-format";
import { useAppState, useStore } from "../store/react";
import { type AppState, repositoryPick, sessionsOf, sleepingOf } from "../store/state";
import type { AppStore } from "../store/store";
import { CrewQuestions } from "./card-addons/CrewQuestion";
import { useOrchestratorSwitch } from "./OrchestratorSwitch";
import { ScreenTile, SessionScreen } from "./ScreenTile";

/** The orchestrator's tile of one repository, as the store holds it now. */
export function orchestratorIn(state: AppState, repository: string): OrchestratorTile {
	const listed = state.repositories.find(candidate => candidate.path === repository);
	const primary = listed?.worktrees.find(worktree => worktree.path === repository);
	return orchestratorTile({
		listed: listed?.available === true && primary?.pathExists === true,
		sessions: primary === undefined ? [] : sessionsOf(state, primary.id),
		sleeping: primary === undefined ? [] : sleepingOf(state, primary.id),
		agents: state.preferences.agents,
		locations: state.agentLocations,
		pick: repositoryPick(state, repository),
		signInKinds: state.preferences.agentSignInKinds,
		role: roleFor(state.preferences.crews, repository, "orchestrator"),
		seen: state.seenStatuses,
	});
}

/** The questions of the primary checkout while the tile holds it, and so it has no worker's card (issue 1235). */
function orchestratorQuestions(state: AppState, repository: string): readonly CrewQuestion[] {
	const primary = state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(worktree => worktree.path === repository);
	const holds = primary !== undefined && orchestrates(primary, { sessionsOf: worktree => sessionsOf(state, worktree.id), held: orchestratorHolds(state, repository) });
	return holds ? questionsIn(primary, state.crewQuestions) : [];
}

export interface OrchestratorViewProps {
	tile: OrchestratorTile;
	/** A press is on its way, so the buttons wait. */
	busy: boolean;
	/** Why the last press did nothing, or null. */
	failure: string | null;
	/** The live screen of a running conversation, drawn only in a window. */
	screen: ReactNode | null;
	onStart: (target: OrchestratorTarget) => void;
	onOpen: (session: string) => void;
	onStop: (session: string) => void;
	onPlan: () => void;
	/** The questions that wait on the tile (issue 1235), oldest first. */
	questions?: readonly CrewQuestion[];
	/** Switching to another agent (issue 1249): its button among the tile's, and what shows under it. */
	switcher?: { button: ReactNode; panel: ReactNode };
}

/** What the tile's buttons do, by where its conversation stands. */
function ownActions({ tile, busy, onStart, onOpen, onStop, onPlan }: OrchestratorViewProps) {
	const { target } = tile;
	const button = (label: string, press: () => void, disabled = false) => (
		<button key={label} type="button" className="text-button" aria-label={`${label.replace("…", "")} orchestrator`} disabled={disabled} onClick={press}>{label}</button>
	);
	const plan = button(ORCHESTRATOR_TEXT.plan, onPlan, busy || target === null || tile.planBlocked !== null);
	if (target === null) return [button(ORCHESTRATOR_TEXT.start, () => {}, true), plan];
	if (target.kind === "new") return [button(ORCHESTRATOR_TEXT.start, () => onStart(target), busy), plan];
	const id = target.kind === "running" ? target.session.id : target.chip.id;
	const first = target.kind === "running" ? button(ORCHESTRATOR_TEXT.open, () => onOpen(id)) : button(ORCHESTRATOR_TEXT.start, () => onStart(target), busy);
	return [first, button(ORCHESTRATOR_TEXT.stop, () => onStop(id)), plan];
}

const actions = (props: OrchestratorViewProps) => [...ownActions(props), props.switcher?.button];

/** Under the tile: what a press would run and send, and why something did not happen. */
function under({ tile, failure, screen, questions = [], switcher }: OrchestratorViewProps) {
	// With no screen the tile's note says it already.
	const problem = failure ?? (screen === null ? null : tile.note);
	// With no target the note says why nothing can start.
	const blocked = tile.target === null ? null : tile.planBlocked;
	return (
		<>
			{questions.length > 0 && <CrewQuestions questions={questions} shown={tile.target?.kind === "running" ? tile.target.session.id : null} />}
			{tile.command !== null && <pre className="orchestrator-command" aria-label="Command that Start runs">{tile.command}</pre>}
			{tile.target?.kind === "new" && (
				<details className="orchestrator-prompt">
					<summary>{ORCHESTRATOR_TEXT.prompt}</summary>
					<pre>{orchestratorPrompt(null)}</pre>
				</details>
			)}
			{blocked !== null && <p className="orchestrator-note">{blocked}</p>}
			{problem !== null && <p className="orchestrator-problem" role="alert">{problem}</p>}
			{switcher?.panel}
		</>
	);
}

/** The first tile of the Orchestration board (issue 1229). Holds no state; `OrchestratorSection` gives it what the store has. */
export function OrchestratorView(props: OrchestratorViewProps) {
	const { tile, screen, onOpen, questions = [] } = props;
	const { target } = tile;
	const asks = questions.length > 0;
	const words = asks ? ASKS_WORDS : tile.words;
	const open = () => {
		if (target?.kind === "running") onOpen(target.session.id);
	};
	return (
		<section className="orchestration-group group-orchestrator" aria-labelledby="orchestration-group-orchestrator">
			<h3 id="orchestration-group-orchestrator" className="orchestration-group-title">{ORCHESTRATOR_TEXT.heading}</h3>
			<ul className="orchestration-tiles">
				<li>
					<ScreenTile
						label={`${ORCHESTRATOR_TEXT.heading}: ${words}`}
						name={ORCHESTRATOR_TEXT.heading}
						words={words}
						status={asks ? { kind: "needs-you", reason: null } : tile.status}
						seen={!asks && tile.seen}
						notStarted={!asks && tile.status === null && tile.words === ORCHESTRATOR_TEXT.notStarted}
						detail={[tile.agent, ORCHESTRATOR_TEXT.mainCheckout].filter(Boolean).join(" \u00b7 ")}
						screen={screen}
						onScreenClick={open}
						screenTitle="Open the orchestrator"
						note={tile.note}
						changes={[]}
						actions={actions(props)}
						after={under(props)}
						highlighted={asks || tile.status?.kind === "needs-you"}
					/>
				</li>
			</ul>
		</section>
	);
}

/** Start or wake the orchestrator from its tile, and hold why it did not happen. */
function useStart(store: AppStore, repository: string) {
	const [busy, setBusy] = useState(false);
	const [failure, setFailure] = useState<string | null>(null);
	const start = async (target: OrchestratorTarget) => {
		setBusy(true);
		setFailure(null);
		setFailure(await store.runOrchestrator(repository, target, null));
		setBusy(false);
	};
	return { busy, failure, start };
}

export function OrchestratorSection({ repository }: { repository: string }) {
	const store = useStore();
	const state = useAppState();
	const tile = orchestratorIn(state, repository);
	const { busy, failure, start } = useStart(store, repository);
	const switcher = useOrchestratorSwitch(repository);
	// Which agents are installed decides the one that starts.
	useEffect(() => {
		void store.locateAgents();
	}, [store]);
	const { target } = tile;
	return (
		<OrchestratorView
			tile={tile}
			busy={busy}
			failure={failure}
			switcher={switcher}
			questions={orchestratorQuestions(state, repository)}
			screen={target?.kind === "running" ? <SessionScreen key={target.session.id} store={store} id={target.session.id} /> : null}
			onStart={pressed => void start(pressed)}
			onOpen={session => store.revealSession(session, true)}
			onStop={session => void store.closeTerminal(session)}
			onPlan={() => store.openDialog({ kind: "plan-orchestrator", repository })}
		/>
	);
}
