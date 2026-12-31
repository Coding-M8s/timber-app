/*
 * What Orchestration shows of each repository, from what the store holds
 * (issue 1654): the sidebar row, the tabs, the dashboard's cards, the header,
 * and each board all read it here, so they agree on who is there and on what
 * waits for the person. Pure, so it is tested without a window.
 */
import type { CrewQuestion } from "../shared/crew";
import type { CrewPlanView } from "../shared/crew-plan";
import { roleFor } from "../shared/crews";
import type { Repository } from "../shared/model";
import { shownOrder } from "../shared/repository-groups";
import { type ShownStatus, alertStatus, describeTaskCount } from "../shared/session-status";
import { WORKER_GROUP_ORDER } from "../shared/worker-groups";
import { ASKS_WORDS, type WorkerTile, type WorkerWait, describeWorkerIssue, needsYouCount, orchestrates, questionsIn, workersOf } from "./orchestration-format";
import { ORCHESTRATOR_TEXT, type OrchestratorTile, orchestratorHolds, orchestratorTarget, orchestratorTile, type OrchestratorSources } from "./orchestrator-format";
import { type AppState, repositoryPick, rowSessionsOf, sessionsOf, sleepingOf, sleepsAnAgent } from "./store/state";
import { type RowSessionMark, describeRowSessions } from "./terminal-format";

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
		followUps: state.followUps[repository],
		merges: state.crewPlans[repository]?.merge?.cards,
	});
}

/** The primary checkout of a repository, where its orchestrator works. */
const primaryOf = (state: AppState, repository: string) =>
	state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(worktree => worktree.path === repository);

/** What the orchestrator of one repository is judged from. */
export function orchestratorSources(state: AppState, repository: string): OrchestratorSources {
	const listed = state.repositories.find(candidate => candidate.path === repository);
	const primary = primaryOf(state, repository);
	return {
		listed: listed?.available === true && primary?.pathExists === true,
		sessions: primary === undefined ? [] : sessionsOf(state, primary.id),
		sleeping: primary === undefined ? [] : sleepingOf(state, primary.id),
		agents: state.preferences.agents,
		locations: state.agentLocations,
		pick: repositoryPick(state, repository),
		signInKinds: state.preferences.agentSignInKinds,
		role: roleFor(state.preferences.crews, repository, "orchestrator"),
		seen: state.seenStatuses,
	};
}

/** The id of the chat the board shows as the orchestrator, running or asleep, or null. */
export function orchestratorChatIn(state: AppState, repository: string): string | null {
	const { sessions, sleeping } = orchestratorSources(state, repository);
	const target = orchestratorTarget(sessions, sleeping);
	if (target === null) return null;
	return target.kind === "running" ? target.session.id : target.chip.id;
}

/** The orchestrator's tile of one repository, as the store holds it now. */
export function orchestratorIn(state: AppState, repository: string): OrchestratorTile {
	return orchestratorTile(orchestratorSources(state, repository));
}

/** The questions of the primary checkout while the tile holds it, and so it has no worker's card (issue 1235). */
export function tileQuestions(state: AppState, repository: string): readonly CrewQuestion[] {
	const primary = primaryOf(state, repository);
	const holds = primary !== undefined && orchestrates(primary, { sessionsOf: worktree => sessionsOf(state, worktree.id), held: orchestratorHolds(state, repository) });
	return holds ? questionsIn(primary, state.crewQuestions) : [];
}

/** Why the orchestrator itself waits for the person, or null: its question, or its agent. */
export function orchestratorWaits(tile: Pick<OrchestratorTile, "status" | "words">, questions: readonly CrewQuestion[]): WorkerWait | null {
	const question = questions.find(candidate => !candidate.held);
	if (question !== undefined) return { word: ASKS_WORDS, text: question.text };
	return tile.status?.kind === "needs-you" ? { word: tile.words, text: null } : null;
}

export const PLAN_WAIT_WORDS = { plan: "Plan waits", ask: "Asks to start a task", add: "Asks to add an issue" } as const;

/** What a repository's plan card waits on, one for each decision. A plan no decision reaches waits on nobody, as for its notification. */
export function planWaits(view: CrewPlanView | undefined): { word: string; text: string }[] {
	if (view === undefined) return [];
	const { proposed, asks, adds = [] } = view;
	return [
		...proposed?.heard === true ? [{ word: PLAN_WAIT_WORDS.plan, text: `A plan with ${describeTaskCount(proposed.rows.length)} waits for you` }] : [],
		...asks.map(ask => ({ word: PLAN_WAIT_WORDS.ask, text: `${ask.worker}: ${ask.reason}` })),
		...adds.map(add => ({ word: PLAN_WAIT_WORDS.add, text: `${add.from} asks for ${add.worker}.` })),
	];
}

/** How a dashboard row shows its agent. */
export interface RowShown {
	title: string;
	subtitle: string;
	/** The state, in words. */
	words: string;
	status: ShownStatus | null;
	seen: boolean;
	waits: boolean;
	/** The agent's mark, or null when no agent runs or sleeps there. */
	mark: RowSessionMark | null;
}

export interface OrchestratorRow extends RowShown {
	/** The session or sleeping chip the row opens, or null with none, when it opens the board. */
	opens: string | null;
}

export interface WorkerRow extends RowShown {
	worker: WorkerTile;
}

export interface RepositoryOrchestration {
	path: string;
	name: string;
	/** How many things wait for the person here: each worker in Needs you, the orchestrator, and each plan decision. */
	waiting: number;
	/** The workers that are not merged. */
	workers: WorkerRow[];
	orchestrator: OrchestratorRow | null;
	/** Whether it has a card and a tab. Without, it is named under the cards as having no agents running. */
	card: boolean;
	/** What a card with no rows says, or null. */
	note: string | null;
}

export const NOT_WORKERS_NOTE = "Its agents are in worktrees that are not workers.";

/** The mark of a session or sleeping chip of a worktree; with none named, of its first sleeping agent. */
export function markIn(state: AppState, worktree: string, id: string | null): RowSessionMark | null {
	const { marks } = describeRowSessions(rowSessionsOf(state, worktree), state.seenStatuses);
	return marks.find(mark => id === null ? mark.asleep : mark.id === id) ?? null;
}

function workerRow(state: AppState, worker: WorkerTile): WorkerRow {
	const { waits } = worker;
	return {
		worker,
		title: describeWorkerIssue(worker),
		subtitle: waits?.text ?? worker.said ?? worker.name,
		words: waits?.word ?? worker.words,
		status: worker.status,
		seen: worker.seen,
		waits: waits !== null,
		mark: worker.race === undefined ? markIn(state, worker.worktree.id, worker.session?.id ?? null) : null,
	};
}

/** The conversation the orchestrator has: its session or sleeping chip, and what it last said. Null before it has one. */
function conversationOf({ target }: Pick<OrchestratorTile, "target">): { id: string; said: string | null } | null {
	if (target === null || target.kind === "new") return null;
	if (target.kind !== "running") return { id: target.chip.id, said: null };
	const { session } = target;
	return { id: session.id, said: alertStatus(session).child?.message ?? session.status?.message ?? null };
}

/** The orchestrator's row: while it has a conversation, or a plan decision waits for the person. */
function orchestratorRow(state: AppState, repository: string, tile: OrchestratorTile, own: WorkerWait | null, decisions: ReturnType<typeof planWaits>): OrchestratorRow | null {
	const conversation = conversationOf(tile);
	if (conversation === null && decisions.length === 0) return null;
	const wait = decisions[0] ?? own;
	return {
		title: ORCHESTRATOR_TEXT.heading,
		subtitle: wait?.text ?? conversation?.said ?? (tile.agent || ORCHESTRATOR_TEXT.mainCheckout),
		words: wait?.word ?? tile.words,
		status: tile.status,
		seen: tile.seen,
		waits: wait !== null,
		mark: conversation === null ? null : markIn(state, primaryOf(state, repository)?.id ?? "", conversation.id),
		opens: conversation?.id ?? null,
	};
}

/** Whether an agent runs or sleeps in any worktree of the repository, one typed into a terminal too. */
function hasAgent(state: AppState, repository: Repository): boolean {
	return repository.worktrees.some(worktree => sleepsAnAgent(state, worktree.id)
		|| sessionsOf(state, worktree.id).some(session => session.state.kind === "running" && (session.kind === "agent" || session.typed !== undefined)));
}

const groupRank = ({ worker }: WorkerRow) => WORKER_GROUP_ORDER.indexOf(worker.group);

export function repositoryOrchestration(state: AppState, repository: Repository): RepositoryOrchestration {
	const { path, name } = repository;
	const all = workersIn(state, path);
	const tile = orchestratorIn(state, path);
	const own = orchestratorWaits(tile, tileQuestions(state, path));
	const decisions = planWaits(state.crewPlans[path]);
	const waiting = needsYouCount(all) + (own === null ? 0 : 1) + decisions.length;
	// A merged worker whose agent needs the person is in Needs you, not Merged, so it stays.
	const workers = all.filter(worker => worker.group !== "merged").map(worker => workerRow(state, worker)).sort((one, other) => groupRank(one) - groupRank(other));
	const orchestrator = orchestratorRow(state, path, tile, own, decisions);
	const queued = state.dispatches[path]?.queue.length ?? 0;
	const card = orchestrator !== null || workers.length > 0 || queued > 0 || waiting > 0 || hasAgent(state, repository);
	const note = !card || orchestrator !== null || workers.length > 0 ? null : queued > 0 ? `${describeTaskCount(queued)} queued.` : NOT_WORKERS_NOTE;
	return { path, name, waiting, workers, orchestrator, card, note };
}

/** Every repository in the list, in the order the sidebar shows them, folded ones too. */
export function allOrchestration(state: AppState): RepositoryOrchestration[] {
	const listed = new Map(state.repositories.map(repository => [repository.path, repository]));
	return shownOrder([...listed.keys()], state.repositoryGroups).map(path => repositoryOrchestration(state, listed.get(path)!));
}

export const waitingIn = (repositories: readonly Pick<RepositoryOrchestration, "waiting">[]): number =>
	repositories.reduce((sum, repository) => sum + repository.waiting, 0);
