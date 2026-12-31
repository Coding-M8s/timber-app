/*
 * What the sidebar's Agents view lists (issue 1656): for each repository, its
 * orchestrator's chat, its workers' chats, and its other chats. Which chat
 * orchestrates and which worktree is a worker are the Orchestration board's
 * own answers, and a chat's mark is the one its chip and row show. Pure, so
 * it is tested without a window.
 */
import type { Repository, Worktree } from "../shared/model";
import { shownOrder } from "../shared/repository-groups";
import { isSavedAgent } from "../shared/saved-sessions";
import { sessionInitials } from "../shared/session-status";
import { sleepingAgentName, sleepingChipName } from "../shared/sleeping-sessions";
import { type TerminalSession, agentRuns, isResolveSession } from "../shared/terminal";
import { worktreeLabel } from "./format";
import { onScreen, workspaceShown } from "./on-screen";
import type { WorkerTile } from "./orchestration-format";
import { orchestratorChatIn, orchestratorSources, workersIn } from "./orchestration-state";
import { ORCHESTRATOR_TEXT } from "./orchestrator-format";
import { sleepingChipBrand } from "./sleeping-chip";
import { type AppState, type Chip, chipId, chipsOf, shownChip } from "./store/state";
import { type RowSession, type RowSessionMark, chipBrand, markUrgency, sessionMark } from "./terminal-format";

export const AGENTS_TEXT = {
	view: "Sidebar view",
	worktrees: "Worktrees",
	agents: "Agents",
	filter: "Filter chats",
	others: "Other chats",
	noChats: "No chats yet.",
	nothing: "Nothing matches.",
	noOrchestrator: "No orchestrator yet",
	offer: "One chat that plans the work and starts other chats for each task.",
	start: "Start orchestrator",
	runs: (command: string) => `Runs: ${command}`,
	sent: "The agent is sent the orchestrator's starting prompt.",
	in: (name: string, worktree: string) => `${name} in ${worktree}`,
} as const;

export interface AgentChat {
	/** The session's id, or the sleeping chip's. */
	id: string;
	title: string;
	/** The second line: its worktree, and for the orchestrator its chat's name too. */
	detail: string;
	mark: RowSessionMark;
}

export interface AgentRepository {
	path: string;
	name: string;
	available: boolean;
	/** The orchestrator's chat, or null with none, and while Settings hides Orchestration. */
	lead: AgentChat | null;
	/** Whether it offers to start an orchestrator. */
	offer: boolean;
	workers: AgentChat[];
	others: AgentChat[];
}

/** A chat as it is found on its worktree's chips, before it has a place in the list. */
interface Found {
	id: string;
	worktree: Worktree;
	/** What its chip says. */
	name: string;
	row: RowSession;
	brand: RowSessionMark["brand"];
	reviewer: boolean;
}

/**
 * Whether a session is a chat: an agent's, also one that exited, one typed into
 * a terminal, or Timber's while it runs an agent, as its resolve does. A shell
 * an agent left behind is one no more.
 */
function isChat(session: TerminalSession): boolean {
	if (agentRuns(session)) return true;
	return session.kind === "timber" && session.state.kind === "running" && (isResolveSession(session) || chipBrand(session) !== null);
}

function found(state: AppState, worktree: Worktree, chip: Chip): Found | null {
	if (chip.kind === "session") {
		const { session } = chip;
		return isChat(session) ? { id: session.id, worktree, name: session.name, row: session, brand: chipBrand(session), reviewer: session.reviewer === true } : null;
	}
	const { saved } = chip.chip;
	if (!isSavedAgent(saved)) return null;
	const id = chipId(chip);
	const name = sleepingChipName(saved);
	const brand = sleepingChipBrand(saved, state.preferences.agents);
	// One typed into a terminal is called "Terminal" on its chip, so its mark names the agent.
	return { id, worktree, name, row: { sleeping: true, id, name: saved.kind === "terminal" ? sleepingAgentName(saved) ?? name : name, brand }, brand, reviewer: false };
}

const chatsOf = (state: AppState, repository: Repository): Found[] =>
	repository.worktrees.flatMap(worktree => chipsOf(state, worktree.id).flatMap(chip => found(state, worktree, chip) ?? []));

/** The repository's workers by their worktree, a race's each on its own. */
function workersByWorktree(state: AppState, repository: string): Map<string, WorkerTile> {
	const tiles = workersIn(state, repository).flatMap(tile => tile.race === undefined ? [tile] : tile.race.members.map(member => member.worker));
	return new Map(tiles.map(tile => [tile.worktree.id, tile]));
}

/** The chat that goes by its worker's title: the agent the board shows, else the first asleep, else the first that reviews nothing. */
function titledChat(worker: WorkerTile, chats: readonly Found[]): string | undefined {
	const here = chats.filter(chat => chat.worktree.id === worker.worktree.id);
	const own = here.find(chat => chat.id === worker.session?.id) ?? here.find(chat => "sleeping" in chat.row) ?? here.find(chat => !chat.reviewer);
	return own?.id;
}

/** The worker's title, or its key. A card kept for a question alone has only the worktree's name, which the second line says already. */
const workerTitle = (worker: WorkerTile): string | null => worker.title ?? (worker.key === worker.name ? null : worker.key);

function shownAs(state: AppState, chat: Found, title: string, detail: string): AgentChat {
	const initial = chat.brand === null ? sessionInitials([chat.row.name])[0]! : "";
	return { id: chat.id, title, detail, mark: sessionMark(chat.row, chat.brand, initial, state.seenStatuses) };
}

/** The most urgent first, as the Orchestration views sort; equals stay in their chips' order. */
const byNeed = (chats: AgentChat[]): AgentChat[] => chats.sort((one, other) => markUrgency(one.mark) - markUrgency(other.mark));

/** What one repository's chats are placed by. */
interface Placing {
	state: AppState;
	repository: Repository;
	leadId: string | null;
	/** The repository's workers by their worktree. */
	workers: ReadonlyMap<string, WorkerTile>;
	/** The worker each chat that goes by a worker's title is titled by. */
	titled: ReadonlyMap<string | undefined, WorkerTile>;
}

const titleOf = ({ leadId, titled }: Placing, chat: Found): string => {
	if (chat.id === leadId) return ORCHESTRATOR_TEXT.heading;
	const worker = titled.get(chat.id);
	return (worker === undefined ? null : workerTitle(worker)) ?? chat.name;
};

/** Whether the filter's `query`, which is lowercase, finds a chat: by its names, its worktree, its repository, or its issue's key. */
function matches({ repository, titled }: Placing, chat: Found, title: string, query: string): boolean {
	const searched = [title, chat.name, chat.row.name, worktreeLabel(chat.worktree), repository.name, titled.get(chat.id)?.key ?? ""];
	return query === "" || searched.some(text => text.toLowerCase().includes(query));
}

/** Puts a chat where it is listed: at the head, under the orchestrator, or with the other chats. */
function place(placing: Placing, list: AgentRepository, chat: Found, title: string): void {
	const { state, leadId, workers } = placing;
	const worktree = worktreeLabel(chat.worktree);
	if (chat.id === leadId) list.lead = shownAs(state, chat, title, AGENTS_TEXT.in(chat.name, worktree));
	else {
		const under = state.preferences.showOrchestration && workers.has(chat.worktree.id);
		(under ? list.workers : list.others).push(shownAs(state, chat, title, worktree));
	}
}

/** What one repository lists, and of it only what matches `query`, which is lowercase. */
function agentRepository(state: AppState, repository: Repository, query: string): AgentRepository {
	const { path, name, available } = repository;
	const orchestration = state.preferences.showOrchestration;
	const leadId = orchestration ? orchestratorChatIn(state, path) : null;
	const chats = chatsOf(state, repository);
	const workers = workersByWorktree(state, path);
	const titled = new Map([...workers.values()].map(worker => [titledChat(worker, chats), worker]));
	const placing: Placing = { state, repository, leadId, workers, titled };
	const list: AgentRepository = { path, name, available, lead: null, offer: false, workers: [], others: [] };
	for (const chat of chats) {
		const title = titleOf(placing, chat);
		if (matches(placing, chat, title, query)) place(placing, list, chat, title);
	}
	byNeed(list.workers);
	byNeed(list.others);
	// A filter searches chats, so it offers nothing.
	list.offer = orchestration && query === "" && leadId === null && orchestratorSources(state, path).listed;
	return list;
}

const holdsSomething = ({ lead, offer, workers, others }: AgentRepository) => lead !== null || offer || workers.length > 0 || others.length > 0;

/**
 * The repositories the Agents view draws, in the order the sidebar shows them.
 * One with nothing to list is left out, and `filter` is what was typed.
 */
export function agentRepositories(state: AppState, filter: string): AgentRepository[] {
	const query = filter.trim().toLowerCase();
	const listed = new Map(state.repositories.map(repository => [repository.path, repository]));
	return shownOrder([...listed.keys()], state.repositoryGroups)
		.map(path => agentRepository(state, listed.get(path)!, query))
		.filter(holdsSomething);
}

/** The id of the chat on screen, running or asleep, or null while something else shows. */
export function chatShown(state: AppState): string | null {
	const worktree = workspaceShown(onScreen(state));
	// A file or diff tab shows in place of the chosen chip.
	if (worktree === null || state.shownDocs[worktree] !== undefined) return null;
	const chip = shownChip(state, worktree);
	return chip === null ? null : chipId(chip);
}
