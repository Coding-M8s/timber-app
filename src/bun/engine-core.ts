import { rowArrangementOf } from "../shared/sidebar-state";
import type { Computers } from "../shared/computers";
import { roleFor } from "../shared/crews";
import { type OrchestratorOffer, orchestratorOffer } from "../shared/orchestrator-start";
import { type Attention, assumedAttention, openedSession } from "../shared/attention";
import { dispatchAgentsOf } from "../shared/dispatch";
import { chopOptionsOf } from "../shared/chop-options";
import type { Engine } from "../shared/engine";
import type { BunHandlers } from "../shared/rpc";
import type { BranchSuggestion, Repository, SavePreferencesResult, TimberStatus } from "../shared/model";
import type { PhoneEngineMethod } from "../shared/phone/methods";
import type { Preferences } from "../shared/preferences";
import type { SessionWakes } from "../shared/session-wakes";
import { sleepingWorktrees } from "../shared/sleeping-sessions";
import type { CrewAsks } from "./crew";
import type { CrewPlanRunner } from "../shared/crew-plan-runner";
import { samePersonalChops } from "../shared/chops";
import type { TerminalChange } from "../shared/terminal";
import type { ArenaCommands } from "./arenas";
import type { BackupCommands } from "./backups";
import type { BranchDelete } from "./branch-delete";
import type { PhoneReportStore } from "./phone-reports";
import type { BaseRefs } from "./base-refs";
import type { BotOverviews } from "./bot-overviews";
import type { WatchRunner } from "./watch-runner";
import type { CommitHistory } from "./commit-history";
import type { DispatchRunner } from "../shared/dispatch-runner";
import type { FollowUpRunner } from "../shared/follow-up-runner";
import type { Orchestration } from "../shared/orchestration-wiring";
import type { OrchestratorSwitchRunner } from "../shared/orchestrator-switch-runner";
import type { ScorecardRunner } from "../shared/scorecard-runner";
import type { ReviewLoopRunner } from "../shared/review-loop-runner";
import type { ReviewArtifacts } from "./review-artifacts";
import { type ReviewSend, createReviewSend } from "../shared/review-send";
import { createRepositoryTurns } from "./repository-turns";
import { findListedWorktree } from "./listed-worktree";
import type { WorkerLimitRunner } from "../shared/worker-limit-runner";
import type { KeyPlaces } from "../shared/key-places";
import type { LandingRunner } from "./landing";
import type { SpeechService } from "../shared/speech-service";
import type { EventHub } from "./event-hub";
import type { FileChanges } from "./file-changes";
import type { FileOverlaps } from "./file-overlaps";
import { type PhoneCore, type PhoneRuleParts, phoneCore } from "./phone-handlers";
import { withoutDoneMessage } from "./phone-push";
import type { SavedPreferences } from "./preferences";
import type { UsageReader } from "./agent-usage";
import type { RepositoryList, WhyNot } from "./repository-list";
import type { SessionLayout } from "./session-layout";
import type { SidebarTagStore } from "./sidebar-tags";
import type { TerminalRecordings } from "./terminal-recordings";
import type { TerminalSessions } from "./terminals";
import type { RepositoryFacts } from "./repository-facts";
import type { WindowPick } from "./window-pick";
import type { WorktreeCommands } from "./worktree-commands";
import { editPlaceOf } from "./worktree-edits";
import type { WorktreeFileList } from "./worktree-file-list";
import type { WorktreeFiles } from "./worktree-files";
import type { WorktreeTextReplace } from "./worktree-text-replace";
import type { WorktreeFolders } from "./worktree-folders";
import type { WorktreeTextSearch } from "./worktree-text-search";

/** Who a built handler set answers: the window, or the paired phones (see docs/phone.md). */
export type By = "window" | "phone";

/**
 * The requests of the `Engine` contract the core answers: every one a phone may
 * ask (`PhoneEngineMethod`), and the few the window alone asks that the engine
 * contract suites check.
 */
export type CoreRequest = Exclude<PhoneEngineMethod, "writeTerminal" | "reviewSeen"> | "readLocalBranches" | "readStashes" | "stashFiles" | "stashAction" | "readRemoteBranches" | "saveTerminalRecording" | "shareBotOverview" | "readWatchJobs" | "runWatchJob" | "savePreferences" | "readBase" | "fetchBaseBranch" | "syncBase" | "undoSyncBase" | "readAlign" | "readForcePush" | "downloadSpeechModel" | "cancelSpeechDownload" | "removeSpeechModel" | "transcribeClip" | "cancelTranscription" | "keyPlaces" | "unlockKeys" | "listComputers" | "addComputer" | "renameComputer" | "removeComputer" | "checkComputer" | "readBackups" | "deleteBackup" | "previewBranchDelete" | "deleteBranch" | "listPhoneReports" | "readFileOverlaps" | "planWithOrchestrator" | "readOrchestrator" | "readCrewPlan" | "decideCrewPlan" | "decideCrewTask" | "changeCrewWorkers" | "pauseCrew" | "readFollowUps" | "changeFollowUp" | "readWorkerLimits" | "changeWorkerLimit" | "readReviewLoops" | "changeReviewLoop" | "readScorecard" | "clearScorecard" | "readSleepingSaved" | "readOrchestratorSwitch" | "changeOrchestrator" | "pickOrchestrator" | "planLanding" | "readLanding" | "startLanding" | "changeLanding" | "approveLanding" | "readLandingMerge" | "suggestLandingCheck" | "replaceWorktreeText";

/**
 * The window's build: the core's requests with `Engine`'s signatures, and the
 * glue of the window's own messages that is a decision and not a send: typing,
 * `attend`, and where a terminal change goes.
 */
export type WindowCore = Pick<Engine, CoreRequest | "writeTerminal" | "reviewSeen"> & {
	/** How the window is, and which worktree is selected (see `Engine.attend`). */
	attend(next: Attention): void;
	/** The window's attention as it last said. */
	attention(): Attention;
	/** A terminal session changed: the window, the saved sessions, and the alerts of the desktop and the phones hear it. */
	terminalChanged(change: TerminalChange): void;
};

/** The requests the core passes to a part as they are: the window's and a phone's are the same call. */
const PLAIN_REQUESTS = [
	"listTags", "readPullSetting", "readShowIgnoredFiles", "listStartableAgents", "readSetupWait", "listWorkflows",
	"readIssueTrackers", "listIssues", "searchIssues", "readMoveSupport", "readIssueStatuses", "updateIssue", "listIssuePeople", "createIssue",
	"readIssue", "readIssueDetails", "readPullRequests", "readPullRequestComments", "fetchStatuses", "fetchNow",
	"listHostFolders", "listSleepingAgents", "listChops",
] as const satisfies readonly CoreRequest[];
type PlainRequest = typeof PLAIN_REQUESTS[number];

/**
 * Everything the core answers from. Built for the app in ./index.ts, partly by
 * ./engine-parts.ts, which builds the parts the engine contract suites build too
 * (tests/engine-contract/engines.ts); the suites give the others inert stand-ins.
 */
export interface EngineCoreParts extends PhoneRuleParts {
	repositories: Pick<RepositoryList, "includes" | "agentOf" | "listGroups" | "reorder" | "reorderWorktrees" | "place" | "moveGroup">;
	/**
	 * The list as the window shows it: in the app, with the force-push marks, the tags of worktrees gone forgotten, and
	 * the reviews seen marked (see ./index.ts). A phone is answered the same list.
	 */
	shown: { list(): Promise<Repository[]>; reload(path: string): Promise<Repository | null> };
	/** The branches of a repository, local and remote, as Git lists them (`readBranches` of ./git-engine.ts). Asked only for one in the list. */
	readBranches(path: string): Promise<BranchSuggestion[] | null>;
	/** Timber's recovery backups: the list, and deleting one or a leftover (see ./backups.ts). The window's alone. */
	backups: Pick<BackupCommands, "list" | "remove">;
	/** Deleting a local branch that has no worktree (see ./branch-delete.ts). The window's alone. */
	branchDelete: BranchDelete;
	/** The problem reports phones sent (issue 1188, see ./phone-reports.ts). The window's alone. */
	phoneReports: Pick<PhoneReportStore, "list">;
	/** What a typed "Start from" base names, its fetch, and Sync base (see ./base-refs.ts). */
	baseRefs: BaseRefs;
	preferences: Pick<SavedPreferences, "load" | "save">;
	/** Uses one of an account's free resets (see ./agent-usage.ts). */
	usage: Pick<UsageReader, "useReset">;
	fileChanges: Pick<FileChanges, "read" | "diff" | "image" | "readChangedFile" | "stage" | "unstage" | "commit" | "resolveConflict" | "finishOperation" | "discard" | "stash" | "stashAction">;
	terminals: Pick<TerminalSessions, "list" | "read" | "write" | "answer" | "paste" | "rename" | "close" | "sessionStarts" | "locateAgents" | "plan" | "chopsSaved">;
	/** The window's own instances; the phones' are in `phone` (see ./engine-parts.ts). */
	commitHistory: CommitHistory;
	textSearch: Pick<WorktreeTextSearch, "search">;
	/** The Search view's replace (see ./worktree-text-replace.ts). The window's alone. */
	textReplace: Pick<WorktreeTextReplace, "replace">;
	fileOverlaps: Pick<FileOverlaps, "read">;
	phone: { commitHistory: CommitHistory; textSearch: Pick<WorktreeTextSearch, "search"> };
	repositoryFacts: RepositoryFacts;
	botOverviews: Pick<BotOverviews, "share" | "read">;
	/** The jobs of watch bots (see ./watch-runner.ts). */
	watchRunner: Pick<WatchRunner, "jobs" | "runNow">;
	/** A bot's switch, as each side may press it (see ./bot-overviews.ts). */
	botSwitch: {
		byWindow(repository: string, name: string, on: boolean): ReturnType<Engine["setBotEnabled"]>;
		byPhone(repository: string, name: string, on: boolean, whyGone: WhyNot): ReturnType<Engine["setBotEnabled"]>;
	};
	sidebarTags: Pick<SidebarTagStore, "list" | "setWorktreeTag" | "setHeaderColor">;
	worktrees: Pick<WorktreeCommands, "create" | "open" | "rebase" | "merge" | "headSubject">;
	/** Where Timber is, as of the last look (see ./timber.ts). A phone asks, to say what needs a newer one. */
	timber(): Promise<TimberStatus>;
	/** The runners of Orchestration hear every terminal change (../shared/orchestration-wiring.ts). */
	orchestration: Pick<Orchestration, "terminalChanged">;
	/** Dispatch (issue 1091, see ../shared/dispatch-runner.ts). */
	dispatches: Pick<DispatchRunner, "dispatch" | "read" | "changeQueue">;
	/** The questions agents ask with `timber crew ask` (issue 1235, ./crew.ts). */
	crew: Pick<CrewAsks, "questions" | "answer">;
	/** The orchestrator's plan (issue 1238, ../shared/crew-plan-runner.ts). */
	crewPlans: Pick<CrewPlanRunner, "read" | "decide" | "decideAsk" | "changeWorkers" | "pause" | "changeMerge">;
	/** The follow-ups that wait for workers (issue 1239, ../shared/follow-up-runner.ts). */
	followUps: Pick<FollowUpRunner, "read" | "change">;
	workerLimits: Pick<WorkerLimitRunner, "read" | "change">;
	orchestratorSwitches: Pick<OrchestratorSwitchRunner, "read" | "change" | "pick">;
	/** The review loop over the workers of an approved plan (issue 1245, ../shared/review-loop-runner.ts). */
	reviewLoops: Pick<ReviewLoopRunner, "read" | "change">;
	/** A branch's review, its decisions, and its syncs (issue 662, ./review-artifacts.ts). */
	reviews: Pick<ReviewArtifacts, "read" | "decide" | "sync" | "readRound" | "readShot">;
	/** What each model did in a repository (issue 1248, ../shared/scorecard-runner.ts). */
	scorecard: Pick<ScorecardRunner, "read" | "clear">;
	/** Landing finished branches (issue 1537, ./landing.ts). The window's alone. */
	landings: Pick<LandingRunner, "plan" | "read" | "start" | "change" | "approve" | "readMerge" | "suggestCheck">;
	/** Turning a clip into words (issue 922, ../shared/speech-service.ts). */
	speech: Pick<SpeechService, "status" | "download" | "cancelDownload" | "remove" | "transcribe" | "cancel">;
	/** The window's own pull request and Pull or Push, which tell who did it (see ./pull-request-changes.ts). */
	createPullRequest(request: Parameters<Engine["createPullRequest"]>[0], by: By): ReturnType<Engine["createPullRequest"]>;
	runSyncAction(request: Parameters<Engine["runSyncAction"]>[0], by: By): ReturnType<Engine["runSyncAction"]>;
	/** What the Align dialog shows before it runs (see ./align.ts). The window's alone. */
	readAlign: Engine["readAlign"];
	readForcePush: Engine["readForcePush"];
	/** The containers of a repository's worktrees, and the strays (see ./containers.ts). */
	readContainers(request: Parameters<Engine["readContainers"]>[0], by: By): ReturnType<Engine["readContainers"]>;
	/** The names of the containers marked Expected in the window's saved layout, which a phone is told. */
	expectedContainers(): Promise<readonly string[]>;
	/** Whether this desktop runs Windows, which a phone cannot tell. */
	windows: boolean;
	/** Start, stop, restart, or remove containers of that read. */
	actOnContainers: Engine["actOnContainers"];
	files: Pick<WorktreeFiles, "read" | "readImage" | "stamp">;
	folders: Pick<WorktreeFolders, "list">;
	fileList: Pick<WorktreeFileList, "list">;
	/** The arenas as the window lists them, remembering which can take a header color (see ./sidebar-tags.ts). */
	listArenas: Engine["listArenas"];
	arenas: Pick<ArenaCommands, "inspect" | "pick" | "models" | "tools">;
	/** The window's own pick, which a phone's pick runs through (see ./window-pick.ts). */
	windowPick: Pick<WindowPick, "pick" | "whyNot">;
	/** The confined add of a folder, with what follows it. `whyNot` is asked right before the save. */
	addRepositoryFolder(request: { folder: string }, whyNot?: WhyNot): ReturnType<Engine["addRepositoryFolder"]>;
	/** The removal of a repository from the list, with what follows it. `whyNot` is asked right before the save. */
	removeRepository(path: string, whyNot?: WhyNot): ReturnType<Engine["removeRepository"]>;
	/** Where the app's keys are (see ./secret-store.ts). The window's alone. */
	keyPlaces(): Promise<KeyPlaces>;
	/** Ask the keyring again for the keys it did not give. The window's alone. */
	unlockKeys(): Promise<KeyPlaces>;
	/** My computers (issue 1648, ../shared/computers.ts). The window's alone. */
	computers: Computers;
	/** The plain reads and writes of other parts, as the window calls them. */
	reads: Pick<Engine, PlainRequest>;
	/** What hears the window's attention and the terminal changes. */
	sessionLayout: Pick<SessionLayout, "changed" | "attend" | "sleepingOrchestratorWorktrees" | "asleep">;
	/** Starts sessions, and saved ones once, for the window and the phones alike (issue 1164). One for the whole app. */
	wakes: Pick<SessionWakes, "open" | "list" | "wake" | "duringPick">;
	events: Pick<EventHub, "tell" | "tellPhone">;
	alerts: { changed(change: TerminalChange): void; review(): void };
	phoneAlerts: { changed(change: TerminalChange): void; review(): void };
	phoneBells: { changed(change: TerminalChange): void };
	/** A session came forward in the window: its alerts are seen, on the desktop and on the phones. */
	seeSession(id: string): void;
	/** What is watched and fetched follows what the window shows (see ./watching.ts). */
	watching: { window(attention: Attention): void };
	/** What the sessions printed, recorded while the setting is on (issue 900). */
	recordings: Pick<TerminalRecordings, "save">;
	worktreeEdits: { want(owner: string, place: ReturnType<typeof editPlaceOf>): Promise<void> };
	/** What the app does after a save of the preferences, besides the phones' `agentsChanged`: Timber, fetching, zoom, alerts. */
	afterPreferencesSaved(before: Preferences, after: Preferences): void;
}

/** Sending a review's decisions to an agent, from the core's own parts (../shared/review-send.ts). */
function reviewSendOf(parts: EngineCoreParts): ReviewSend {
	return createReviewSend({
		find: request => findListedWorktree(parts.find, request.repository, request.worktree, "Nothing was sent."),
		review: request => parts.reviews.read(request),
		// The default agent is looked for as a prompt chop looks for it when it runs (see ./chops.ts).
		agents: async repository => {
			const [{ agents }, locations, pick] = await Promise.all([parts.preferences.load(), parts.terminals.locateAgents(), parts.repositories.agentOf(repository)]);
			return { saved: agents, locations, pick };
		},
		sessions: () => parts.terminals.list(),
		paste: (id, text) => parts.terminals.paste(id, text),
		open: (request, gate) => parts.wakes.open(request, gate),
		removing: ({ repository, worktree }) => parts.removals.holds(repository, worktree),
		inTurn: createRepositoryTurns().inTurn,
	});
}

/** The core's requests, as the window and a phone both ask them. */
function sharedRequests(parts: EngineCoreParts, reviewSend: ReviewSend): Omit<WindowCore, "attend" | "attention" | "terminalChanged" | "savePreferences"> {
	const { repositories, fileChanges, terminals, reads } = parts;
	// Each asked of `reads` when called, so a part may be given late.
	const plain = Object.fromEntries(PLAIN_REQUESTS.map(name => [name, (...args: unknown[]) => (reads[name] as (...given: unknown[]) => unknown)(...args)])) as Pick<Engine, PlainRequest>;
	return {
		...plain,
		runChop: request => parts.chops.run(request),
		listRepositories: () => parts.shown.list(),
		// Only a repository in the list, so a request cannot read Git, or run Timber, anywhere else.
		loadRepository: async path => await repositories.includes(path) ? parts.shown.reload(path) : null,
		listBranches: async repository => await repositories.includes(repository) ? parts.readBranches(repository) : null,
		listPhoneReports: async () => parts.phoneReports.list(),
		readBackups: repository => parts.backups.list(repository),
		// Deletes only as the person confirmed it: Timber checks the digest, or that the leftover is still one.
		deleteBackup: request => parts.backups.remove(request),
		previewBranchDelete: request => parts.branchDelete.preview(request),
		// Deletes only as previewed: Timber refuses once the branch or what keeps its commits changed.
		deleteBranch: request => parts.branchDelete.remove(request),
		readBase: request => parts.baseRefs.read(request),
		fetchBaseBranch: request => parts.baseRefs.fetchRemote(request),
		syncBase: request => parts.baseRefs.sync(request),
		undoSyncBase: request => parts.baseRefs.undo(request),
		readAlign: request => parts.readAlign(request),
		readForcePush: request => parts.readForcePush(request),
		readContainers: request => parts.readContainers(request, "window"),
		actOnContainers: request => parts.actOnContainers(request),
		listRepositoryGroups: () => repositories.listGroups(),
		reorderRepositories: order => repositories.reorder(order),
		reorderWorktrees: (repository, order) => repositories.reorderWorktrees(repository, order),
		// The window sends a missing order as null.
		placeRepository: (path, group, order) => repositories.place(path, group, order ?? undefined),
		moveRepositoryGroup: (id, parent, before) => repositories.moveGroup(id, parent, before),
		addRepositoryFolder: request => parts.addRepositoryFolder(request),
		removeRepository: path => parts.removeRepository(path),
		previewDone: request => parts.done.preview(request),
		applyDone: request => parts.removals.run(request, "window", () => parts.done.apply(request)),
		listSidebarTags: () => parts.sidebarTags.list(),
		setWorktreeTag: request => parts.sidebarTags.setWorktreeTag(request),
		setHeaderColor: (target, color) => parts.sidebarTags.setHeaderColor(target, color),
		readFileChanges: request => fileChanges.read(request),
		readFileOverlaps: request => parts.fileOverlaps.read(request),
		readFileDiff: request => fileChanges.diff(request),
		readFileImage: request => fileChanges.image(request),
		readChangedFile: request => fileChanges.readChangedFile(request),
		stageFiles: request => fileChanges.stage(request),
		unstageFiles: request => fileChanges.unstage(request),
		commitStaged: request => fileChanges.commit(request),
		discardFiles: request => fileChanges.discard(request),
		stashFiles: request => fileChanges.stash(request),
		stashAction: request => fileChanges.stashAction(request),
		resolveConflict: request => fileChanges.resolveConflict(request),
		finishOperation: request => fileChanges.finishOperation(request),
		readCommitHistory: request => parts.commitHistory.read(request),
		readCommitFiles: request => parts.commitHistory.files(request),
		readCommitFileDiff: request => parts.commitHistory.fileDiff(request),
		readCommitImage: request => parts.commitHistory.image(request),
		readLocalBranches: request => parts.repositoryFacts.branches(request),
		readStashes: request => parts.repositoryFacts.stashes(request),
		readRemoteBranches: request => parts.repositoryFacts.remoteBranches(request),
		listTerminals: async () => terminals.list(),
		// A saved session opened again, by whoever asks, starts once, and the quit save hears what came of it (see ../shared/session-wakes.ts).
		openTerminal: request => parts.wakes.open(request),
		listSleepingSessions: request => parts.wakes.list(request),
		listSleepingWorktrees: async () => sleepingWorktrees(parts.sessionLayout.asleep()),
		readSleepingSaved: async () => parts.sessionLayout.asleep(),
		wakeSession: request => parts.wakes.wake(request, () => null),
		readTerminal: async id => terminals.read(id),
		writeTerminal: (id, data) => terminals.write(id, data),
		// The Review tab's calls, the window's and a phone's (issue 1520).
		readReview: request => parts.reviews.read(request),
		decideReview: request => parts.reviews.decide(request),
		syncReview: request => parts.reviews.sync(request),
		readReviewRound: request => parts.reviews.readRound(request),
		// Issue 1521. A phone's send is its own rule, which asks whether it may still go (./phone-handlers.ts).
		readReviewSend: request => reviewSend.read(request),
		sendReviewDecisions: request => reviewSend.send(request),
		readReviewShot: request => parts.reviews.readShot(request),
		reviewSeen: seen => parts.reviewSeen(seen),
		answerTerminal: async request => terminals.answer(request),
		planWithOrchestrator: request => terminals.plan(request),
		readOrchestrator: repository => readOrchestrator(parts, repository),
		saveTerminalRecording: async id => parts.recordings.save(id),
		renameTerminal: async (id, name) => terminals.rename(id, name),
		closeTerminal: id => terminals.close(id),
		listSessionStarts: () => terminals.sessionStarts(),
		readDispatchAgents: async () => {
			const [{ agents }, locations] = await Promise.all([parts.preferences.load(), terminals.locateAgents()]);
			return dispatchAgentsOf(agents, locations);
		},
		// The default agent is looked for as a prompt chop looks for it when it runs (see ./chops.ts).
		readChopOptions: async repository => {
			if (!await repositories.includes(repository)) return null;
			const [saved, locations, pick] = await Promise.all([parts.preferences.load(), terminals.locateAgents(), repositories.agentOf(repository)]);
			return chopOptionsOf(saved, repository, saved.agents, locations, pick);
		},
		readShowOrchestration: async () => (await parts.preferences.load()).showOrchestration,
		readMergedName: async () => (await parts.preferences.load()).mergedName,
		readRowArrangement: async () => rowArrangementOf(await parts.preferences.load()),
		// Answered from memory: a phone's read asks no vendor (see ./shown-limits.ts).
		readPlanLimits: async () => ({ accounts: parts.planLimits.accounts(), colors: (await parts.preferences.load()).planLimitsColors }),
		useUsageReset: ({ name, attempt }) => parts.usage.useReset(name, attempt),
		refreshPlanLimits: ({ name }) => parts.readLimitsAgain(name),
		readHeadSubject: request => parts.worktrees.headSubject(request),
		newWorktree: request => parts.worktrees.create(request),
		openWorktree: request => parts.worktrees.open(request),
		rebaseWorktree: request => parts.worktrees.rebase(request),
		mergeInBase: request => parts.worktrees.merge(request),
		timberStatus: () => parts.timber(),
		dispatchIssues: request => parts.dispatches.dispatch(request),
		readDispatches: repository => parts.dispatches.read(repository),
		changeDispatchQueue: request => parts.dispatches.changeQueue(request),
		speechStatus: () => parts.speech.status(),
		downloadSpeechModel: () => parts.speech.download(),
		cancelSpeechDownload: () => parts.speech.cancelDownload(),
		removeSpeechModel: () => parts.speech.remove(),
		transcribeClip: request => parts.speech.transcribe(request),
		cancelTranscription: async id => parts.speech.cancel(id),
		keyPlaces: () => parts.keyPlaces(),
		unlockKeys: () => parts.unlockKeys(),
		listComputers: () => parts.computers.list(),
		addComputer: request => parts.computers.add(request),
		renameComputer: request => parts.computers.rename(request),
		removeComputer: request => parts.computers.remove(request),
		checkComputer: request => parts.computers.check(request),
		createPullRequest: request => parts.createPullRequest(request, "window"),
		runSyncAction: request => parts.runSyncAction(request, "window"),
		listWorktreeFolder: request => parts.folders.list(request),
		listWorktreeFiles: request => parts.fileList.list(request),
		readWorktreeFile: request => parts.files.read(request),
		readImageFile: request => parts.files.readImage(request),
		readFileStamp: request => parts.files.stamp(request),
		searchWorktreeText: request => parts.textSearch.search(request),
		replaceWorktreeText: request => parts.textReplace.replace(request),
		listArenas: repository => parts.listArenas(repository),
		inspectArena: request => parts.arenas.inspect(request),
		listArenaTools: repository => parts.arenas.tools(repository),
		// Timber may run the tool to ask it; it never starts a task (see ./arenas.ts).
		listArenaModels: request => parts.arenas.models(request),
		pickArena: request => parts.wakes.duringPick(request.repository, () => parts.arenas.pick(request, parts.windowPick.whyNot(request))),
		shareBotOverview: (repository, overview) => parts.botOverviews.share(repository, overview),
		readBotOverview: repository => parts.botOverviews.read(repository),
		setBotEnabled: (repository, name, on) => parts.botSwitch.byWindow(repository, name, on),
		readWatchJobs: repository => parts.watchRunner.jobs(repository),
		runWatchJob: (repository, bot, job) => parts.watchRunner.runNow(repository, bot, job),
		readCrewQuestions: async () => parts.crew.questions(),
		answerCrewQuestion: request => parts.crew.answer(request),
		readCrewPlan: repository => parts.crewPlans.read(repository),
		decideCrewPlan: decision => parts.crewPlans.decide(decision),
		decideCrewTask: decision => parts.crewPlans.decideAsk(decision),
		changeCrewWorkers: request => parts.crewPlans.changeWorkers(request),
		pauseCrew: request => parts.crewPlans.pause(request),
		changeCrewMerge: request => parts.crewPlans.changeMerge(request),
		readFollowUps: repository => parts.followUps.read(repository),
		changeFollowUp: request => parts.followUps.change(request),
		readWorkerLimits: repository => parts.workerLimits.read(repository),
		changeWorkerLimit: request => parts.workerLimits.change(request),
		readOrchestratorSwitch: (repository, offers) => parts.orchestratorSwitches.read(repository, offers),
		changeOrchestrator: request => parts.orchestratorSwitches.change(request),
		pickOrchestrator: request => parts.orchestratorSwitches.pick(request),
		readReviewLoops: repository => parts.reviewLoops.read(repository),
		changeReviewLoop: request => parts.reviewLoops.change(request),
		readScorecard: repository => parts.scorecard.read(repository),
		clearScorecard: repository => parts.scorecard.clear(repository),
		planLanding: request => parts.landings.plan(request),
		readLanding: repository => parts.landings.read(repository),
		startLanding: request => parts.landings.start(request),
		changeLanding: request => parts.landings.change(request),
		approveLanding: request => parts.landings.approve(request),
		readLandingMerge: request => parts.landings.readMerge(request),
		suggestLandingCheck: repository => parts.landings.suggestCheck(repository),
	};
}

/** What Start would start as a repository's orchestrator, read as the window decides it (../shared/orchestrator-start.ts). */
async function readOrchestrator(parts: EngineCoreParts, repository: string): Promise<OrchestratorOffer | null> {
	if (!await parts.repositories.includes(repository)) return null;
	const [listed, saved, locations, pick] = await Promise.all([parts.find.known(repository), parts.preferences.load(), parts.terminals.locateAgents(), parts.repositories.agentOf(repository)]);
	const primary = listed?.worktrees.find(worktree => worktree.path === repository);
	return orchestratorOffer(primary !== undefined && parts.sessionLayout.sleepingOrchestratorWorktrees().includes(primary.id), {
		listed: listed?.available === true && primary?.pathExists === true,
		agents: saved.agents, locations, pick, signInKinds: saved.agentSignInKinds,
		role: roleFor(saved.crews, repository, "orchestrator"),
	});
}

/** A save of the preferences; a phone that lists the agents, or the multiplexers beside them (issue 950), reads them again. */
async function savePreferences(parts: Pick<EngineCoreParts, "preferences" | "events" | "terminals" | "afterPreferencesSaved">, ...[change, repositoryAgents]: Parameters<Engine["savePreferences"]>): Promise<SavePreferencesResult> {
	const before = await parts.preferences.load();
	const result = await parts.preferences.save(change, repositoryAgents);
	if (result.outcome !== "saved") return result;
	// A running chop saved under another name is still the one its session runs (issue 1455).
	if (!samePersonalChops(before.chops, result.preferences.chops)) parts.terminals.chopsSaved(before.chops, result.preferences.chops);
	parts.afterPreferencesSaved(before, result.preferences);
	if (JSON.stringify([before.agents, before.multiplexers]) !== JSON.stringify([result.preferences.agents, result.preferences.multiplexers])) parts.events.tellPhone("agentsChanged", {});
	return result;
}

/**
 * The one built handler set (issue 1036): the requests the window and a phone
 * both ask, answered from the same parts, so a step added to one reaches the
 * other. `by` decides only what differs on purpose, written in ./phone-handlers.ts:
 * which pull request and Pull or Push tell a phone did it, the bot switch, the
 * add and removal of a repository, the arena pick, Done and Discard, the
 * phones' own history and text search instances, and the checks a phone's
 * reach is narrowed by.
 *
 * Left out on purpose, and kept in ./index.ts: the window's calls a phone
 * never makes and the suites do not check, which call one part each.
 */
export function createEngineCore(parts: EngineCoreParts, options: { by: "window" }): WindowCore;
export function createEngineCore(parts: EngineCoreParts, options: { by: "phone" }): PhoneCore;
export function createEngineCore(parts: EngineCoreParts, { by }: { by: By }): WindowCore | PhoneCore {
	const reviewSend = reviewSendOf(parts);
	const shared = sharedRequests(parts, reviewSend);
	if (by === "phone") return phoneCore(shared, parts, reviewSend);
	let attention: Attention = assumedAttention;
	return {
		...shared,
		savePreferences: (...args) => savePreferences(parts, ...args),
		attention: () => attention,
		attend(next) {
			// Phones are pushed with the desktop in front too (issue 460), so only a session coming forward counts as seen.
			const opened = openedSession(attention, next);
			attention = next;
			// The selected worktree and its shown chip, for the save at quit.
			parts.sessionLayout.attend(next);
			parts.alerts.review();
			parts.phoneAlerts.review();
			if (opened !== null) parts.seeSession(opened);
			parts.watching.window(next);
			// The selected worktree is event driven while the window shows, as a phone's is: no wait for the next check.
			void parts.worktreeEdits.want("window", editPlaceOf(next));
		},
		terminalChanged(change) {
			parts.events.tell("terminalChanged", change);
			// A session started, ended, closed, or changed its status: the saved sessions are written again, held back.
			parts.sessionLayout.changed();
			parts.alerts.changed(change);
			// A Done push never holds the program's own message; the desktop's notice above keeps it.
			parts.phoneAlerts.changed(withoutDoneMessage(change));
			parts.phoneBells.changed(change);
			parts.orchestration.terminalChanged(change);
		},
	};
}

/** The window's request handlers of the core's requests (see `BunHandlers` in src/shared/rpc.ts): each takes its `Engine` arguments as an array. */
export type WindowRequests = Pick<BunHandlers["requests"], CoreRequest>;

/** Each of the core's requests as the window's bridge calls it, with its arguments as an array. */
export function windowRequests(core: WindowCore): WindowRequests {
	const glue = new Set<string>(["attend", "attention", "terminalChanged", "writeTerminal", "reviewSeen"]);
	return Object.fromEntries(Object.entries(core).filter(([name]) => !glue.has(name)).map(([name, request]) => [name, (args: unknown[]) => (request as (...given: unknown[]) => unknown)(...args)])) as unknown as WindowRequests;
}
