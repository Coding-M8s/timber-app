import type { AgentSetting } from "../shared/agent";
import { roleFor } from "../shared/crews";
import { defaultAgent } from "../shared/agent-lookup";
import { type CrewPlanParts, type CrewPlanRunner, createCrewPlanRunner } from "../shared/crew-plan-runner";
import type { TerminalSession } from "../shared/terminal";
import { isRunningOrchestrator } from "../shared/orchestrator";
import { type OrchestratorSwitchParts, type OrchestratorSwitchRunner, createOrchestratorSwitchRunner } from "../shared/orchestrator-switch-runner";
import { type WorkerLimitParts, type WorkerLimitRunner, createWorkerLimitRunner } from "../shared/worker-limit-runner";
import { publishesUnasked } from "../shared/review-loop";
import { createReviewLoopRunner, type ReviewLoopParts, type ReviewLoopRunner } from "../shared/review-loop-runner";
import { createScorecardRunner, type ScorecardParts, type ScorecardRunner } from "../shared/scorecard-runner";
import { typedAgentIn } from "../shared/worker-limit";
import { createHandoverChanges } from "./handover-changes";
import { type DispatchParts, type DispatchRunner, createDispatchRunner } from "../shared/dispatch-runner";
import { type FollowUpParts, type FollowUpRunner, createFollowUpRunner } from "../shared/follow-up-runner";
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
import { type CrewAsks, type CrewAsksDependencies, type CrewSession, createCrewAsks } from "./crew";
import { type TrialSections, createTrialSections } from "./trial-sections";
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
	const { settingsFile, settings, pickFolder, timber, environment = process.env, configuredBase, fetchedReviews, listings, warn, bots } = options;
	const reader = createRecentListings(createRepositoryReader(timber, environment, configuredBase, undefined, fetchedReviews), listings);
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
	trialSections: TrialSections;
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
export function crewSessionOf(session: TerminalSession): CrewSession {
	const orchestrator = isRunningOrchestrator(session) && session.path === session.repository;
	return { repository: session.repository, worktree: session.worktree, path: session.path, name: session.name, orchestrator };
}

export function createSessionParts({ repositories }: Pick<ListParts, "repositories">, options: SessionPartsOptions): SessionParts {
	const { turns = createRepositoryTurns(), onWritten, attemptBase, terminals } = options;
	const crew = createCrewAsks({
		...options.crew,
		session: id => {
			const session = sessions.list().find(candidate => candidate.id === id && candidate.state.kind === "running");
			return session === undefined ? null : crewSessionOf(session);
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
		trialSections: createTrialSections({ findRepository: find }),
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
		start: (request, gate) => gate === undefined ? terminals.open(request) : terminals.open(request, undefined, undefined, gate),
		preview: request => terminals.preview(request),
		find: ({ repository, worktree }) => findListedWorktree(find, repository, worktree, "Nothing was started."),
		digest: text => new Bun.CryptoHasher("sha256").update(text).digest("hex"),
	});
}

/** The repositories in the list, as the runners over them ask. */
const listedRepositories = (repositories: ListParts["repositories"]) => ({
	repositories: async () => (await repositories.watchTargets()).map(target => target.path),
	includes: (repository: string) => repositories.includes(repository),
	find: (repository: string) => repositories.find(repository),
});

/** Whether an agent sleeps in the worktree at a path. `sleeping` names them by `Worktree.id`. */
const asleepIn = (repositories: ListParts["repositories"], sleeping: () => readonly string[]) => async (repository: string, path: string) => {
	const worktree = (await repositories.findKnown(repository))?.worktrees.find(each => each.path === path);
	return worktree !== undefined && sleeping().includes(worktree.id);
};

/**
 * Dispatch over the list, the preferences, and the sessions of the parts above (see ../shared/dispatch-runner.ts). `sleeping` names the worktrees where an agent sleeps, by `Worktree.id`, and
 * `sleepingOrchestrators` the saved agents of the orchestrators that sleep. `usage` reads the plan limits (./agent-usage.ts).
 */
export function createDispatches(
	{ repositories, preferences, terminals }: Pick<ListParts, "repositories" | "preferences"> & Pick<SessionParts, "terminals">,
	{ sleepingOrchestrators, usage, ...options }: Pick<DispatchParts, "sendBacks" | "reviews" | "saved" | "create" | "workflows" | "setupWait" | "tell" | "changed" | "setMergeBase" | "ready" | "elsewhere" | "listIssues" | "readIssueDetails" | "searchIssues" | "sleeping" | "arenas" | "updateIssue"> & {
		sleepingOrchestrators: () => readonly string[];
		usage: Pick<UsageReader, "planFor" | "accountFor">;
	},
): DispatchRunner {
	return createDispatchRunner({
		...options,
		...listedRepositories(repositories),
		known: repository => repositories.findKnown(repository),
		preferences: () => preferences.load(),
		programOf: (executable, args, chosen) => terminals.commandProgram(executable, args, chosen),
		open: (request, brief) => terminals.open(request, brief === undefined ? undefined : { kind: "prompt", text: brief, brief: true }),
		sessions: () => terminals.list(),
		planFor: row => usage.planFor(row),
		accountFor: row => usage.accountFor(row),
		orchestrators: () => [...terminals.orchestratorAgents(), ...sleepingOrchestrators()],
	});
}

/**
 * The follow-ups for workers over the list, the preferences, and the sessions of the parts above (see ../shared/follow-up-runner.ts).
 * `sleeping` names the worktrees where an agent sleeps, by `Worktree.id`.
 */
export function createFollowUps(
	{ repositories, preferences, terminals }: Pick<ListParts, "repositories" | "preferences"> & Pick<SessionParts, "terminals">,
	{ sleeping, ...options }: Pick<FollowUpParts, "saved" | "dispatch" | "ready" | "elsewhere" | "tell" | "checkLog" | "readAgain" | "tellStuck" | "clock"> & {
		sleeping: () => readonly string[];
	},
): FollowUpRunner {
	return createFollowUpRunner({
		...options,
		...listedRepositories(repositories),
		sessions: worktree => terminals.followUpSessions(worktree),
		type: (session, text, enter, settled) => terminals.followUp(session, text, enter, settled),
		asleep: asleepIn(repositories, sleeping),
		enabled: async () => (await preferences.load()).showOrchestration,
		reviewing: async () => (await preferences.load()).reviewRounds > 0,
		async rules() {
			const { agentSignInKinds, agentFollowUpsOff } = await preferences.load();
			return { agentSignInKinds, agentFollowUpsOff };
		},
		backgroundFetches: async () => (await preferences.load()).fetch.background,
		newId: () => crypto.randomUUID(),
	});
}

/** What both take-overs, a worker's and the orchestrator's, ask of the preferences, the terminals, and the plan limits. */
const takeOverParts = (preferences: ListParts["preferences"], terminals: TerminalSessions, usage: Pick<UsageReader, "planFor" | "accountFor">) => ({
	preferences: () => preferences.load(),
	programOf: ((executable, args, chosen) => terminals.commandProgram(executable, args, chosen)) as WorkerLimitParts["programOf"],
	installed: (setting: AgentSetting) => terminals.locateAgent(setting).state === "found",
	planFor: (row: AgentSetting) => usage.planFor(row),
	accountFor: (row: AgentSetting) => usage.accountFor(row),
});

/**
 * The workers stopped at a plan limit over the list, the preferences, and the sessions of the parts above (see ../shared/worker-limit-runner.ts).
 */
export function createWorkerLimits(
	{ repositories, preferences, terminals, crew }: Pick<ListParts, "repositories" | "preferences"> & Pick<SessionParts, "terminals" | "crew">,
	{ sleepingOrchestrators, usage, sleeping, ...options }: Pick<WorkerLimitParts, "saved" | "dispatch" | "followUps" | "workflows" | "readPullRequests" | "ready" | "elsewhere" | "tell"> & {
		sleeping: () => readonly string[];
		sleepingOrchestrators: () => readonly string[];
		usage: Pick<UsageReader, "planFor" | "accountFor">;
	},
): WorkerLimitRunner {
	return createWorkerLimitRunner({
		...options,
		...listedRepositories(repositories),
		known: async repository => await repositories.findKnown(repository) ?? repositories.find(repository),
		...takeOverParts(preferences, terminals, usage),
		orchestrators: () => [...terminals.orchestratorAgents(), ...sleepingOrchestrators()],
		sessions: worktree => terminals.followUpSessions(worktree),
		typedAgent: worktree => terminals.list().some(session => typedAgentIn(session, worktree)),
		reviewerIn: worktree => terminals.list().some(session => session.path === worktree && session.reviewer === true && session.state.kind === "running" && session.endedAgent === undefined),
		asleep: asleepIn(repositories, sleeping),
		close: session => terminals.close(session),
		open: (request, brief) => terminals.open(request, { kind: "prompt", text: brief, brief: true }),
		questions: () => crew.questions(),
		reportsSaved: () => crew.reportsSaved(),
		changes: createHandoverChanges(),
	});
}

/** The session of a repository's running orchestrator, or null. */
const orchestratorIn = (terminals: Pick<TerminalSessions, "list">, repository: string): string | null =>
	terminals.list().find(session => session.repository === repository && crewSessionOf(session).orchestrator === true)?.id ?? null;

/**
 * The switch of a repository's orchestrator over the list, the preferences, and the sessions of the parts above (see ../shared/orchestrator-switch-runner.ts).
 * `sleeping` names the worktrees where the orchestrator sleeps, by `Worktree.id`.
 */
export function createOrchestratorSwitches(
	{ repositories, preferences, terminals, crew }: Pick<ListParts, "repositories" | "preferences"> & Pick<SessionParts, "terminals" | "crew">,
	{ usage, sleeping, ...options }: Pick<OrchestratorSwitchParts, "saved" | "crewPlans" | "ready" | "elsewhere" | "tell"> & {
		sleeping: () => readonly string[];
		usage: Pick<UsageReader, "planFor" | "accountFor">;
	},
): OrchestratorSwitchRunner {
	const asleep = asleepIn(repositories, sleeping);
	return createOrchestratorSwitchRunner({
		...options,
		...listedRepositories(repositories),
		...takeOverParts(preferences, terminals, usage),
		orchestrator: async repository => {
			const id = orchestratorIn(terminals, repository);
			return id === null ? null : terminals.followUpSessions(repository).find(session => session.id === id) ?? null;
		},
		asleep: repository => asleep(repository, repository),
		close: session => terminals.close(session),
		open: (request, brief) => terminals.open(request, { kind: "prompt", text: brief, orchestrator: true }),
		questions: () => crew.questions(),
		leftSaved: () => crew.reportsSaved(),
	});
}

/**
 * The review loop over the list, the preferences, and the sessions of the parts above (see ../shared/review-loop-runner.ts).
 */
export function createReviewLoops(
	{ repositories, preferences, terminals, crew }: Pick<ListParts, "repositories" | "preferences"> & Pick<SessionParts, "terminals" | "crew">,
	{ sleepingOrchestrators, usage, ...options }: Pick<ReviewLoopParts, "saved" | "dispatch" | "followUps" | "workerLimits" | "readPullRequests" | "readReview" | "ready" | "elsewhere" | "tell"> & {
		sleepingOrchestrators: () => readonly string[];
		usage: Pick<UsageReader, "planFor" | "accountFor">;
	},
): ReviewLoopRunner {
	return createReviewLoopRunner({
		...options,
		...listedRepositories(repositories),
		known: async repository => await repositories.findKnown(repository) ?? repositories.find(repository),
		...takeOverParts(preferences, terminals, usage),
		orchestrators: () => [...terminals.orchestratorAgents(), ...sleepingOrchestrators()],
		sessions: worktree => terminals.followUpSessions(worktree),
		reviewers: () => terminals.list().filter(session => session.reviewer === true),
		close: session => terminals.close(session),
		open: (request, brief) => terminals.open(request, { kind: "prompt", text: brief, brief: true }),
		questions: () => crew.questions(),
		newId: () => crypto.randomUUID(),
	});
}

/**
 * The scorecard over the list and the preferences of the parts above (see ../shared/scorecard-runner.ts).
 */
export function createScorecard(
	{ repositories, preferences }: Pick<ListParts, "repositories" | "preferences">,
	options: Pick<ScorecardParts, "saved" | "workflows" | "history" | "elsewhere">,
): ScorecardRunner {
	return createScorecardRunner({
		...options,
		includes: path => repositories.includes(path),
		preferences: () => preferences.load(),
	});
}

/**
 * The orchestrator's plan over the list, the saved agents, and the sessions of the parts above (see ../shared/crew-plan-runner.ts). `usage` reads
 * the plan limits, as Dispatch does.
 */
export function createCrewPlans(
	{ repositories, preferences, terminals, crew }: Pick<ListParts, "repositories" | "preferences"> & Pick<SessionParts, "terminals" | "crew">,
	{ usage, sleeping, ...options }: Pick<CrewPlanParts, "saved" | "dispatch" | "elsewhere" | "createIssue" | "trackers" | "tell" | "followUps"> & {
		usage: Pick<UsageReader, "planFor">;
		sleeping: () => readonly string[];
	},
): CrewPlanRunner {
	return createCrewPlanRunner({
		...options,
		followUpsOff: async () => (await preferences.load()).agentFollowUpsOff,
		sessions: worktree => terminals.followUpSessions(worktree),
		asleep: asleepIn(repositories, sleeping),
		includes: repository => repositories.includes(repository),
		find: repository => repositories.find(repository),
		agents: async () => (await preferences.load()).agents,
		programOf: (executable, args, chosen) => terminals.commandProgram(executable, args, chosen),
		signInKinds: async () => (await preferences.load()).agentSignInKinds,
		implementer: async repository => roleFor((await preferences.load()).crews, repository, "implementer"),
		reviewer: async repository => roleFor((await preferences.load()).crews, repository, "reviewer"),
		async reviewing() {
			const { reviewRounds, agentReviews } = await preferences.load();
			return { rounds: reviewRounds, unasked: publishesUnasked(agentReviews) };
		},
		async defaultAgent(repository) {
			const [{ agents }, locations, pick] = await Promise.all([preferences.load(), terminals.locateAgents(), repositories.agentOf(repository)]);
			return defaultAgent(agents, locations, pick)?.name ?? null;
		},
		planFor: row => usage.planFor(row),
		questions: () => crew.questions(),
		has: session => crew.has(session),
		answerers: async () => (await preferences.load()).crewAnswerers,
		orchestrator: async repository => orchestratorIn(terminals, repository),
		answer: (request, from) => crew.answer(request, from),
	});
}
