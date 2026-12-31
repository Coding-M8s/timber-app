import { dirname, join } from "node:path";
import { type Orchestration, type OrchestrationMachine, createOrchestration } from "../shared/orchestration-wiring";
import type { TerminalSession } from "../shared/terminal";
import { leadsRepository, movedFrom } from "../shared/orchestrator";
import { createHandoverChanges } from "./handover-changes";
import type { UsageReader } from "./agent-usage";
import type { TimberStatus } from "../shared/model";
import { type SessionWakes, type SessionWakesDependencies, createSessionWakes } from "../shared/session-wakes";
import { type BotOverviews, createBotOverviews } from "./bot-overviews";
import { type CommitHistory, createCommitHistory } from "./commit-history";
import type { ConfiguredBaseReader } from "./configured-base";
import { type FileChanges, createFileChanges } from "./file-changes";
import { type FileOverlaps, createFileOverlaps } from "./file-overlaps";
import { type GitWrites, createGitWrites } from "./git-writes";
import { type LaunchFinders, findListedWorktree } from "./listed-worktree";
import { type SavedPreferences, createSavedPreferences } from "./preferences";
import { type RecentListings, type RecentListingsOptions, createRecentListings } from "./recent-listings";
import { type RepositoryList, createRepositoryList } from "./repository-list";
import { createRepositoryReader } from "./repository-reader";
import { type RepositoryTurns, createRepositoryTurns } from "./repository-turns";
import type { SettingsHolder } from "./settings";
import { type TerminalDependencies, type TerminalSessions, createTerminalSessions } from "./terminals";
import { type LandingRunner, type LandingRunnerOptions, createLandingRunner, createLandingStore } from "./landing";
import { createLandingMerge } from "./landing-merge";
import { createLandingSetUp } from "./landing-setup";
import { type CrewAsks, type CrewAsksDependencies, type CrewSession, createCrewAsks } from "./crew";
import { type RepositoryFacts, createRepositoryFacts } from "./repository-facts";
import { type WorktreeTextSearch, createWorktreeTextSearch } from "./worktree-text-search";

/*
 * The parts the engine core answers from (see ./engine-core.ts), built in one
 * place for the app (./index.ts) and for the engine contract suites
 * (tests/engine-contract/engines.ts). What differs between the two is an
 * option here, never a second way of building a part.
 *
 * Two stages, since the app makes other parts between them that these need,
 * or that need these: the list first (`createListParts`), then the sessions
 * and what reads a worktree's Git (`createSessionParts`).
 */

export interface ListPartsOptions {
	settingsFile: string;
	settings: SettingsHolder;
	/** Open the native folder picker. Null when the person cancelled. */
	pickFolder: () => Promise<string | null>;
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** The environment Git, Timber, and the saved preferences are read with. The app's own by default. */
	environment?: Record<string, string | undefined>;
	/** One reader of Timber's base and remote settings, shared with the fetcher. A reader of its own by default. */
	configuredBase?: ConfiguredBaseReader;
	/** Whether background fetching is on, so the copies of reviews count. On by default. */
	fetchedReviews?: () => boolean;
	/** What the fetcher was told of each remote's default branch (see ./repository-reader.ts). Nothing by default. */
	askedDefaults?: (repository: string) => ReadonlyMap<string, string>;
	/** The pace of the listings and which watch hears a repository (see ./recent-listings.ts). Left out, every read reads again. */
	listings?: RecentListingsOptions;
	warn?: (message: string) => void;
	/** Who hears that the bots of a repository changed (see ./bot-overviews.ts). */
	bots: { tellPhones(repository: string): void; tellWindow(repository: string): void };
}

export interface ListParts {
	/** The listings the list reads through, kept for the read-only views (see ./recent-listings.ts). */
	listings: RecentListings;
	repositories: RepositoryList;
	preferences: SavedPreferences;
	botOverviews: BotOverviews;
}

export function createListParts(options: ListPartsOptions): ListParts {
	const { settingsFile, settings, pickFolder, timber, environment = process.env, configuredBase, fetchedReviews, askedDefaults, listings, warn, bots } = options;
	const reader = createRecentListings(createRepositoryReader(timber, environment, configuredBase, undefined, fetchedReviews, askedDefaults), listings);
	const repositories = createRepositoryList({ settingsFile, settings, pickFolder, reader, environment, ...warn && { warn } });
	const preferences = createSavedPreferences(settings, environment);
	const botOverviews = createBotOverviews({ includes: path => repositories.includes(path), ...bots });
	return { listings: reader, repositories, preferences, botOverviews };
}

export interface SessionPartsOptions {
	/** The turns shared with every command that changes a repository. Turns of their own by default. */
	turns?: RepositoryTurns;
	/** Told after Git wrote (see ./git-writes.ts). */
	onWritten?: (repository: string) => void;
	/** The base an arena's attempt is compared with (see ./file-changes.ts). */
	attemptBase?: Parameters<typeof createFileChanges>[0]["attemptBase"];
	/** Everything the terminal sessions take but the finders, which are the list's. */
	terminals: Omit<TerminalDependencies, "findRepository" | "findKnownRepository" | "crew">;
	/** The sessions' crew folders but the sessions themselves (see ./crew.ts). */
	crew: Omit<CrewAsksDependencies, "session">;
}

export interface SessionParts {
	writes: GitWrites;
	fileChanges: FileChanges;
	terminals: TerminalSessions;
	crew: CrewAsks;
	commitHistory: CommitHistory;
	repositoryFacts: RepositoryFacts;
	textSearch: WorktreeTextSearch;
	/** The files the workers of the Orchestration board both change (issue 1234). */
	fileOverlaps: FileOverlaps;
	/**
	 * The phones' own instances, the same finders. A page read of the history stops the one still running for the same
	 * worktree, and a new text search stops the one before, so a phone sharing the window's would stop the window's
	 * graph or search (issues 818 and 915).
	 */
	phone: { commitHistory: CommitHistory; textSearch: WorktreeTextSearch };
}

/** A session as the crew folder knows it. Only the orchestrator the app started, at work in the primary checkout, may hand out work. */
export function crewSessionOf(session: TerminalSession, others: readonly TerminalSession[] = []): CrewSession {
	const orchestrator = leadsRepository(session);
	// Which refusal it gets: another chat took over (issue 1557), or none orchestrates.
	const moved = !orchestrator && movedFrom(session, others.some(other => other.repository === session.repository && leadsRepository(other)));
	return { repository: session.repository, worktree: session.worktree, path: session.path, name: session.name, orchestrator, ...(moved ? { moved: true as const } : {}) };
}

export function createSessionParts({ repositories }: Pick<ListParts, "repositories">, options: SessionPartsOptions): SessionParts {
	const { turns = createRepositoryTurns(), onWritten, attemptBase, terminals } = options;
	const crew = createCrewAsks({
		...options.crew,
		session: id => {
			const all = sessions.list();
			const session = all.find(candidate => candidate.id === id && candidate.state.kind === "running");
			return session === undefined ? null : crewSessionOf(session, all);
		},
	});
	const find = { known: (path: string) => repositories.findKnown(path), fresh: (path: string) => repositories.findRecent(path) };
	const writes = createGitWrites({ findRepository: path => repositories.find(path), turns, ...onWritten && { onWritten } });
	const sessions = createTerminalSessions({
		...terminals,
		crew,
		findRepository: path => repositories.find(path),
		// Opening a session asks the last listing first; Setup and every refusal read again (see ./listed-worktree.ts).
		findKnownRepository: path => repositories.findKnown(path),
	});
	return {
		writes,
		crew,
		// A read of the changes uses the last listing, so an edit does not run `timber ls` before it (issue 867); the writes keep their own finder.
		fileChanges: createFileChanges({ ...attemptBase && { attemptBase }, findRepository: find, writes }),
		terminals: sessions,
		commitHistory: createCommitHistory({ findRepository: find }),
		repositoryFacts: createRepositoryFacts({ findRepository: find }),
		textSearch: createWorktreeTextSearch({ findRepository: find }),
		fileOverlaps: createFileOverlaps({ findRepository: find }),
		phone: { commitHistory: createCommitHistory({ findRepository: find }), textSearch: createWorktreeTextSearch({ findRepository: find }) },
	};
}

/**
 * What starts saved sessions again for the window and every phone (see ../shared/session-wakes.ts), over the saved
 * sessions, the terminals, and the last listing of a repository.
 */
export function createWakes(saved: SessionWakesDependencies["saved"], terminals: Pick<TerminalSessions, "list" | "open" | "close" | "preview">, find: LaunchFinders): SessionWakes {
	return createSessionWakes({
		saved,
		terminals: { list: () => terminals.list(), close: id => terminals.close(id) },
		start: (request, gate, chop) => terminals.open(request, chop, undefined, gate),
		preview: request => terminals.preview(request),
		find: ({ repository, worktree }) => findListedWorktree(find, repository, worktree, "Nothing was started."),
		digest: text => new Bun.CryptoHasher("sha256").update(text).digest("hex"),
	});
}

/** What the machine facts of Orchestration differ in between the app and the engine contract suites. */
export type OrchestrationOptions =
	Pick<OrchestrationMachine, "saved" | "create" | "workflows" | "setupWait" | "changed" | "setMergeBase" | "listIssues" | "readIssueDetails" | "searchIssues" | "arenas" | "updateIssue" | "readPullRequests" | "history" | "readReview" | "createIssue" | "trackers" | "checkLog" | "readAgain" | "tellStuck" | "sleeping" | "sleepingOrchestrators" | "sleepingOrchestratorWorktrees" | "openPicked" | "unleadSleeping" | "copy" | "tell" | "merging" | "landing">
	& { usage: Pick<UsageReader, "planFor" | "accountFor"> };

/**
 * The runners of Orchestration over the list, the preferences, the sessions,
 * and the crew folders of the parts above, linked as
 * ../shared/orchestration-wiring.ts links them. `usage` reads the plan limits
 * (./agent-usage.ts).
 */
export function createAppOrchestration(
	{ repositories, preferences, terminals, crew }: Pick<ListParts, "repositories" | "preferences"> & Pick<SessionParts, "terminals" | "crew">,
	{ usage, ...options }: OrchestrationOptions,
): Orchestration {
	return createOrchestration({
		...options,
		repositories: async () => (await repositories.watchTargets()).map(target => target.path),
		includes: repository => repositories.includes(repository),
		find: repository => repositories.find(repository),
		known: repository => repositories.findKnown(repository),
		preferences: () => preferences.load(),
		programOf: (executable, args, chosen) => terminals.commandProgram(executable, args, chosen),
		installed: setting => terminals.locateAgent(setting).state === "found",
		planFor: row => usage.planFor(row),
		accountFor: row => usage.accountFor(row),
		sessions: () => terminals.list(),
		agentsIn: worktree => terminals.followUpSessions(worktree),
		type: (session, text, enter, settled) => terminals.followUp(session, text, enter, settled),
		open: (request, prompt) => terminals.open(request, prompt),
		lead: (session, repository, message) => terminals.lead(session, repository, message),
		close: session => terminals.close(session),
		orchestratorAgents: () => terminals.orchestratorAgents(),
		locateAgents: () => terminals.locateAgents(),
		agentPick: repository => repositories.agentOf(repository),
		questions: () => crew.questions(),
		has: session => crew.has(session),
		answer: (request, from) => crew.answer(request, from),
		reportsSaved: () => crew.reportsSaved(),
		changes: createHandoverChanges(),
		newId: () => crypto.randomUUID(),
	});
}

export interface LandingPartsOptions {
	settingsFile: string;
	repositories: Pick<RepositoryList, "find">;
	worktrees: LandingRunnerOptions["timber"];
	timber: () => Promise<TimberStatus>;
	turns?: RepositoryTurns;
	environment?: Record<string, string | undefined>;
	changed: LandingRunnerOptions["changed"];
}

/** Landing finished branches (issue 1537, ./landing.ts), saved in `landings.json` beside the settings. */
export function createLandingParts({ settingsFile, repositories, worktrees, timber, turns, environment, changed }: LandingPartsOptions): LandingRunner {
	return createLandingRunner({
		timber: worktrees,
		repository: path => repositories.find(path),
		setUp: createLandingSetUp({ timber, ...environment && { environment } }),
		merge: createLandingMerge(),
		store: createLandingStore(join(dirname(settingsFile), "landings.json")),
		changed,
		...turns && { turns },
		...environment && { environment },
	});
}
