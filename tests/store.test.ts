import { createMockAgentSkill } from "../src/mainview/engine/mock-agent-skill";
import { describe, expect, test } from "bun:test";
import { createMockStatusHooks } from "../src/mainview/engine/mock-status-hooks";
import { createMockSignIns } from "../src/mainview/engine/mock-sign-in";
import { createMockSidebarTags } from "../src/mainview/engine/mock-sidebar-tags";
import { DEFAULT_TAGS } from "../src/shared/worktree-tags";
import { createMockPortAddresses } from "../src/mainview/engine/mock-port-addresses";
import { createMockSidebarIcons } from "../src/mainview/engine/mock-sidebar-icons";
import { createMockThemeFiles } from "../src/mainview/engine/mock-theme-files";
import { createMockSlack } from "../src/mainview/engine/mock-slack";
import { createEngineEventHub } from "../src/shared/engine-events";
import { createMockTerminals } from "../src/mainview/engine/mock-terminals";
import { createMockTimberConfig } from "../src/mainview/engine/mock-timber-config";
import { createMockWorkflows } from "../src/mainview/engine/mock-workflows";
import { createMockIssues } from "../src/mainview/engine/mock-issues";
import { createMockIssueLists } from "../src/mainview/engine/mock-issue-lists";
import { createMockIssueDetails } from "../src/mainview/engine/mock-issue-details";
import { createMockIssueMoves } from "../src/mainview/engine/mock-issue-moves";
import { createMockIssueStatuses } from "../src/mainview/engine/mock-issue-statuses";
import { createMockArenas } from "../src/mainview/engine/mock-arenas";
import { createMockBots } from "../src/mainview/engine/mock-bots";
import { listsOnly } from "./support/listed-worktree";
import { createMockBackups } from "../src/mainview/engine/mock-backups";
import { createMockPullRequests } from "../src/mainview/engine/mock-pull-requests";
import { createMockPullRequestComments } from "../src/mainview/engine/mock-pull-request-comments";
import type { Engine } from "../src/shared/engine";
import type { SidebarState } from "../src/shared/sidebar-state";
import type { RepositoryGroups } from "../src/shared/repository-groups";
import { emptySidebarTags } from "../src/shared/worktree-tags";
import { type Layout, defaultLayout } from "../src/shared/layout";
import { defaultPreferences } from "../src/shared/preferences";
import type { AddRepositoryResult, RemoveRepositoryResult, ReorderRepositoriesResult, ReorderWorktreesResult, Repository, RepositoryGroupsResult, TimberStatus, WorktreeCommandResult } from "../src/shared/model";
import type { DoneApplyRequest, DoneApplyResult, DonePreviewRequest, DonePreviewResult } from "../src/shared/timber-done";
import { createMockEngine, mockTimberFor, sampleChanges, samplePickableRepository, sampleRepositories, sampleTimberStatuses, sampleUnavailableRepository } from "../src/mainview/engine/mock";
import { isRunning, selectedWorktree } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import { nestedRowsOf } from "../src/mainview/agent-worktree-rows";

const settle = () => Bun.sleep(0);
const TIMBER = "/work/timber";
const API_SERVER = "/work/api-server";
const FEATURE = "/work/timber-worktrees/feat-github-issue-lookup";

/** The identity of the sample worktree at `path`, which is what the store selects by. */
function idOf(path: string): string {
	for (const repository of [...sampleRepositories, samplePickableRepository]) {
		const worktree = repository.worktrees.find(candidate => candidate.path === path);
		if (worktree) return worktree.id;
	}
	throw new Error(`No sample worktree at ${path}`);
}
const TIMBER_ID = idOf(TIMBER);
const FEATURE_ID = idOf(FEATURE);

const counts = (worktree: Repository["worktrees"][number] | undefined) =>
	worktree?.changes.kind === "known" ? { modified: worktree.changes.modified.length, untracked: worktree.changes.untracked.length } : undefined;

/** A copy of the sample data in which the worktree at `path` has this many modified files. */
function withModified(path: string, modified: number): Repository[] {
	const copy = structuredClone(sampleRepositories);
	for (const repository of copy) {
		for (const worktree of repository.worktrees) {
			if (worktree.path === path) worktree.changes = sampleChanges(modified, counts(worktree)?.untracked ?? 0);
		}
	}
	return copy;
}

function repositoryIn(repositories: Repository[], path: string): Repository {
	return repositories.find(repository => repository.path === path)!;
}

function modifiedCount(store: { getState(): { repositories: readonly Repository[] } }, path: string): number | undefined {
	for (const repository of store.getState().repositories) {
		const worktree = repository.worktrees.find(candidate => candidate.path === path);
		if (worktree) return counts(worktree)?.modified;
	}
	return undefined;
}

interface Pending<Value> {
	path: string | null;
	resolve: (value: Value) => void;
	reject: (error: Error) => void;
}

/** An engine whose reads answer only when the test says so, in whatever order it likes. */
function manualEngine(timber: TimberStatus = sampleTimberStatuses.ready) {
	const lists: Pending<Repository[]>[] = [];
	const loads: Pending<Repository | null>[] = [];
	const adds: Pending<AddRepositoryResult>[] = [];
	const removes: Pending<RemoveRepositoryResult>[] = [];
	const reorders: (Pending<ReorderRepositoriesResult> & { order: string[] })[] = [];
	const worktreeReorders: (Pending<ReorderWorktreesResult> & { order: string[] })[] = [];
	const commands: (Pending<WorktreeCommandResult> & { kind: "new" | "open"; request: object })[] = [];
	const previews: (Pending<DonePreviewResult> & { request: DonePreviewRequest })[] = [];
	const applies: (Pending<DoneApplyResult> & { request: DoneApplyRequest })[] = [];
	const listeners = new Set<(path: string) => void>();
	const sidebarListeners = new Set<(state: SidebarState) => void>();
	const engine: Engine = {
		// Every event's subscription, heard from nobody unless a test below hears one itself.
		...createEngineEventHub().subscriptions,
		// No orchestrator plan. Its own tests are in crew-plan.test.tsx.
		readCrewPlan: async () => null,
		readOrchestrator: async () => null,
		decideCrewPlan: async () => ({ outcome: "done" }),
		decideCrewTask: async () => ({ outcome: "done" }),
		changeCrewWorkers: async () => ({ outcome: "done" }),
		pauseCrew: async () => ({ outcome: "done" }),
		changeCrewMerge: async () => ({ outcome: "done" }),
		readFollowUps: async () => null,
		changeFollowUp: async () => ({ outcome: "done" }),
		readWorkerLimits: async () => null,
		changeWorkerLimit: async () => ({ outcome: "done" }),
		readOrchestratorSwitch: async () => null,
		changeOrchestrator: async () => ({ outcome: "done" }),
		pickOrchestrator: async () => ({ outcome: "refused", message: "" }),
		onOrchestratorSwitchChanged: () => () => {},
		readReviewLoops: async () => null,
		changeReviewLoop: async () => ({ outcome: "done" }),
		readScorecard: async () => null,
		clearScorecard: async () => ({ outcome: "cleared" }),
		planLanding: async () => ({ outcome: "failed", message: "" }),
		readLanding: async () => null,
		startLanding: async () => ({ outcome: "refused", message: "" }),
		changeLanding: async () => ({ outcome: "refused", message: "" }),
		approveLanding: async () => ({ outcome: "refused", message: "" }),
		readLandingMerge: async () => ({ outcome: "failed", message: "" }),
		suggestLandingCheck: async () => null,
		// Theme files as the mock acts them out. Their own tests are in theme-files.test.ts.
		...createMockThemeFiles(),
		// Slack as the mock acts it out. Its own tests are in slack-setup.test.ts.
		...createMockSlack(),
		// The agent skill as the mock acts it out. Its own tests are in agent-skill-ui.test.tsx.
		...createMockAgentSkill(),
		// No repository names a default agent. Their own tests are in repository-agents.test.tsx.
		listRepositoryAgents: async () => ({}),
		// No agent made a worktree. Their own tests are in agent-worktrees-store.test.ts.
		agentWorktreeParents: async () => ({}),
		// No agent gives plan limits. Their own tests are in plan-limits.test.tsx.
		agentUsage: async () => [],
		useUsageReset: async () => "failed",
		refreshPlanLimits: async () => {},
		agentUsageKeys: async () => ({ agents: [], problem: null }),
		setAgentUsageKey: async () => ({ agents: [], problem: null }),
		// Icons as the mock acts them out. Their own tests are in sidebar-icons-ui.test.tsx.
		...createMockSidebarIcons({ knows: () => true }),
		// Port addresses as the mock acts them out. Their own tests are in port-addresses-ui.test.tsx.
		...(({ forgetPortAddress: _f, ...addresses }) => addresses)(createMockPortAddresses(() => true)),
		// Tags as the mock acts them out, with the default tags. Their own tests are in worktree-tags-ui.test.tsx.
		...(({ forgetWorktree: _w, forgetTarget: _t, keepOnly: _k, ...tags }) => tags)(createMockSidebarTags({ knows: () => true, savedTags: () => DEFAULT_TAGS })),
		listTags: async () => [...DEFAULT_TAGS],
		// Status hooks as the mock acts them out, with no agents. Their own tests are in status-hooks-ui.test.tsx.
		...createMockStatusHooks(() => []),
		// Sign-in states as the mock acts them out, with no agents. Their own tests are in agent-sign-in.test.tsx.
		...createMockSignIns(() => [], async () => []),
		// Terminals as the mock acts them out. Their own tests are in terminal-store.test.ts.
		...createMockTerminals(listsOnly()),
		onShowSession: () => () => {},
		onWorktreeHandedOff: () => () => {},
		appUpdate: async () => ({ kind: "idle" }),
		checkForAppUpdate: async () => ({ kind: "idle" }),
		onAppUpdateChanged: () => () => {},
		installAppUpdate: async () => ({ outcome: "failed", message: "Not acted out here." }),
		phoneBridgeStatus: async () => ({ enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false } }),
		setPhoneBridge: async () => ({ enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false } }),
		setPhoneNotify: async () => ({ enabled: false, running: false, address: null, problem: null, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false } }),
		testPhoneNotify: async () => {},
		newPhoneOffer: async () => { throw new Error("Not acted out here."); },
		endPhoneOffer: async () => {},
		answerPhoneAsk: async () => {},
		checkPhoneAway: async () => ({ installed: false, signedIn: false, certificates: false, phoneOnline: false }),
		listPhones: async () => [],
		listPhoneReports: async () => [],
		revokePhone: async () => [],
		onPhonesChanged: () => () => {},
		onPhoneStatusChanged: () => () => {},
		chooseSoundFile: async () => ({ outcome: "cancelled" }),
		playSound: async () => ({ outcome: "played" }),
		// Timber's settings as the mock acts them out. Their own tests are in timber-settings.test.tsx.
		...createMockTimberConfig(() => false),
		// Workflows as the mock acts them out. Their own tests are in workflows.test.ts.
		...createMockWorkflows(() => false, () => timber),
		// Issue trackers as the mock acts them out. Their own tests are in new-worktree-tracker.test.tsx.
		readIssueTrackers: async () => ({ ok: false, message: "Not read in these tests." }),
		readReviewers: async () => ({ ok: false, message: "Not read in these tests." }),
		listReviews: async () => ({ ok: false, message: "Not read in these tests." }),
		deleteReview: async () => ({ ok: false, message: "Not run in these tests." }),
		readReview: async () => ({ ok: false, reason: null, message: "Not read in these tests.", unsupported: false }),
		decideReview: async () => ({ ok: false, reason: null, message: "Not read in these tests.", unsupported: false }),
		syncReview: async () => ({ ok: false, reason: null, message: "Not read in these tests.", unsupported: false }),
		readReviewRound: async () => ({ ok: false, message: "Not read in these tests." }),
		readReviewShot: async () => ({ ok: false, message: "Not read in these tests." }),
		readReviewSend: async () => ({ ok: false, message: "Not read in these tests." }),
		sendReviewDecisions: async () => ({ outcome: "refused", message: "Not read in these tests." }),
		// Pull requests as the mock acts them out. Their own tests are in pull-requests.test.ts.
		...createMockPullRequests(() => undefined, () => timber),
		...createMockPullRequestComments(() => undefined, () => timber, () => null, listsOnly()),
		...createMockIssues(() => undefined, () => timber),
		...createMockIssueLists(() => undefined, () => timber),
		...createMockIssueStatuses(() => undefined, () => timber),
		readMoveSupport: createMockIssueMoves(() => undefined, () => timber, () => []).readMoveSupport,
		readIssueDetails: createMockIssueDetails(() => undefined, () => timber, () => null, () => true).readIssueDetails,
		// Backups as the mock acts them out. Their own tests are in backups.test.ts.
		...createMockBackups({ listed: () => undefined, listedWorktree: listsOnly(), timber: () => timber, addWorktree: () => {}, delay: () => 0 }),
		// Arenas as the mock acts them out. Their own tests are in arenas.test.ts and arenas-view.test.tsx.
		...createMockArenas({ listed: () => undefined, timber: () => timber, addWorktree: () => {}, removeWorktree: () => {}, endSessionsIn: async () => [], runningIn: async () => [], hasBranch: () => false, delay: () => 0 }),
		// Bots as the mock acts them out, for no listed repository. Their own tests are in bots.test.ts.
		...createMockBots({ listed: () => undefined, listedWorktree: listsOnly(), timber: () => timber, addWorktree: () => {}, delay: () => 0 }),
		appInfo: async () => ({ version: "1.2.3", rendering: { applies: false } }),
		uninstallPlan: async () => ({ available: false, reason: "Not installed." }),
		keyPlaces: async () => ({ folder: "/settings", phone: "none", agents: "none", slack: "none", computers: "none" }),
		listComputers: async () => ({ computers: [], problem: null }),
		addComputer: async () => ({ computers: [], problem: null }),
		renameComputer: async () => ({ computers: [], problem: null }),
		removeComputer: async () => ({ computers: [], problem: null }),
		checkComputer: async () => ({ state: "unreachable" }),
		unlockKeys: async () => ({ folder: "/settings", phone: "none", agents: "none", slack: "none", computers: "none" }),
		uninstall: async () => ({ outcome: "unavailable", message: "Not installed." }),
		restartPlan: async () => ({ available: false, reason: "Runs from source." }),
		restart: async () => ({ outcome: "unavailable", message: "Runs from source." }),
		timberStatus: async () => timber,
		recheckTimber: async () => timber,
		onTimberChanged: () => () => {},
		listRemotes: async () => [],
		takeReviewLink: async () => null,
		onReviewLinkArrived: () => () => {},
		listRepositories: () => new Promise((resolve, reject) => {
			lists.push({ path: null, resolve, reject });
		}),
		loadRepository: path => new Promise((resolve, reject) => {
			loads.push({ path, resolve, reject });
		}),
		addRepository: () => new Promise((resolve, reject) => {
			adds.push({ path: null, resolve, reject });
		}),
		removeRepository: path => new Promise((resolve, reject) => {
			removes.push({ path, resolve, reject });
		}),
		reorderRepositories: order => new Promise((resolve, reject) => {
			reorders.push({ path: null, order, resolve, reject });
		}),
		reorderWorktrees: (repository, order) => new Promise((resolve, reject) => {
			worktreeReorders.push({ path: repository, order, resolve, reject });
		}),
		// Groups have their own tests in "repository groups" below, on the mock engine.
		listRepositoryGroups: async () => ({ groups: [], membership: {} }),
		createRepositoryGroup: async () => ({ outcome: "saved", groups: { groups: [], membership: {} } }),
		renameRepositoryGroup: async () => ({ outcome: "saved", groups: { groups: [], membership: {} } }),
		deleteRepositoryGroup: async () => ({ outcome: "saved", groups: { groups: [], membership: {} } }),
		moveRepositoryGroup: async () => ({ outcome: "saved", groups: { groups: [], membership: {} } }),
		placeRepository: async () => ({ outcome: "saved", groups: { groups: [], membership: {} } }),
		listBranches: async () => null,
		readBase: async () => null,
		fetchBaseBranch: async () => ({ outcome: "failed", message: "Not acted out here." }),
		syncBase: async () => ({ outcome: "refused", message: "Not acted out here." }),
		undoSyncBase: async () => ({ outcome: "refused", message: "Not acted out here." }),
		// Dispatch has its own tests, in dispatch-dialog.test.tsx.
		dispatchIssues: async () => ({ outcome: "started" }),
		readDispatches: async () => null,
		readCrewQuestions: async () => [],
		answerCrewQuestion: async () => ({ outcome: "sent" }),
		changeDispatchQueue: async () => ({ outcome: "changed" }),
		// Speech to text has its own tests, in speech-service.test.ts and speech-section.test.tsx.
		speechStatus: async () => ({ kind: "off", model: false }),
		downloadSpeechModel: async () => ({ kind: "off", model: false }),
		cancelSpeechDownload: async () => ({ kind: "off", model: false }),
		removeSpeechModel: async () => ({ kind: "off", model: false }),
		transcribeClip: async () => ({ outcome: "cancelled" }),
		cancelTranscription: async () => {},
		newWorktree: request => new Promise((resolve, reject) => {
			commands.push({ kind: "new", request, path: request.repository, resolve, reject });
		}),
		openWorktree: request => new Promise((resolve, reject) => {
			commands.push({ kind: "open", request, path: request.repository, resolve, reject });
		}),
		// Rebasing through a result file has its own tests in rebase-result.test.tsx.
		rebaseWorktree: async () => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic: "Not acted out here.", output: null } }),
		mergeInBase: async () => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic: "Not acted out here.", output: null } }),
		readAlign: async () => ({ outcome: "failed", message: "Not acted out here." }),
		readForcePush: async () => ({ outcome: "failed", message: "Not acted out here." }),
		runSyncAction: async request => ({ outcome: "failed", action: request.action, ran: false, failure: { command: null, diagnostic: "Not acted out here.", output: null } }),
		setWorktreeBase: async () => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic: "Not acted out here.", output: null } }),
		createPullRequest: async () => ({ outcome: "failed", ran: false, published: false, failure: { command: null, diagnostic: "Not acted out here.", output: null } }),
		readHeadSubject: async () => null,
		previewDone: request => new Promise((resolve, reject) => {
			previews.push({ path: request.path, request, resolve, reject });
		}),
		applyDone: request => new Promise((resolve, reject) => {
			applies.push({ path: request.path, request, resolve, reject });
		}),
		attend: () => {},
		windowReady: () => {},
		// Fetching has its own tests in fetch-store.test.ts.
		fetchStatuses: async () => [],
		fetchNow: async repository => ({ outcome: "not-listed", message: `${repository} is not listed.` }),
		onFetchChanged: () => () => {},
		onSidebarChanged(listener) {
			sidebarListeners.add(listener);
			return () => void sidebarListeners.delete(listener);
		},
		// Adding and removing from a phone has its own tests in phone-repositories.test.ts.
		listHostFolders: async () => ({ outcome: "failed", message: "Not acted out here." }),
		addRepositoryFolder: async () => ({ outcome: "failed", message: "Not acted out here." }),
		onPullRequestsChanged: () => () => {},
		shareBotOverview: async () => {},
		readBotOverview: async () => ({ state: "failed", message: "Not acted out here." }),
		// No watch bot. Its own tests are in watch-runner.test.ts.
		readWatchJobs: async () => ({}),
		runWatchJob: async () => ({ ok: false, message: "Not acted out here." }),
		onBotsChanged: () => () => {},
		forcePushSeen: () => {},
		statusSeen: () => {},
		reviewSeen: () => {},
		onRepositoryChanged(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		loadLayout: async () => defaultLayout(),
		saveLayout: async () => ({ outcome: "saved" }),
		loadPreferences: async () => defaultPreferences(),
		savePreferences: async change => ({ outcome: "saved", preferences: { ...defaultPreferences(), ...change } }),
		openInEditor: async () => ({ outcome: "not-configured" }),
		showInFileManager: async () => ({ outcome: "shown" }),
		// The Changes tab has its own tests in file-changes-store.test.ts.
		readFileOverlaps: async () => ({ ok: true, overlaps: [], unread: [] }),
		readFileChanges: async () => ({ outcome: "read", files: [], more: false, compared: "uncommitted", base: { usable: false, reason: "No base." }, hasCommit: true, operation: null, detached: false }),
		readFileDiff: async () => ({ outcome: "read", file: null, diff: { kind: "unchanged" } }),
		readFileImage: async () => ({ outcome: "absent" }),
		readChangedFile: async () => ({ outcome: "unavailable", message: "Nothing was read." }),
		readCommitHistory: async () => ({ outcome: "empty" }),
		readCommitFiles: async () => ({ outcome: "failed", message: "Nothing was read." }),
		readCommitFileDiff: async () => ({ outcome: "failed", message: "Nothing was read." }),
		readCommitImage: async () => ({ outcome: "absent" }),
		readLocalBranches: async () => ({ outcome: "failed", message: "Nothing was read." }),
		readStashes: async () => ({ outcome: "failed", message: "Nothing was read." }),
		readRemoteBranches: async () => ({ outcome: "failed", message: "Nothing was read." }),
		stageFiles: async () => ({ outcome: "refused", message: "Nothing was staged." }),
		unstageFiles: async () => ({ outcome: "refused", message: "Nothing was unstaged." }),
		discardFiles: async () => ({ outcome: "refused", message: "Nothing was discarded." }),
		stashFiles: async () => ({ outcome: "refused", message: "Nothing was stashed." }),
		stashAction: async () => ({ outcome: "refused", message: "Nothing was changed." }),
		previewBranchDelete: async () => ({ outcome: "failed", failure: { command: null, diagnostic: "Nothing was run.", output: null } }),
		deleteBranch: async () => ({ outcome: "failed", ran: false, failure: { command: null, diagnostic: "Nothing was run.", output: null } }),
		resolveConflict: async () => ({ outcome: "refused", message: "Nothing was resolved." }),
		finishOperation: async () => ({ outcome: "refused", message: "Nothing was continued." }),
		setPhonePermission: async () => { throw new Error("not used"); },
		commitStaged: async () => ({ outcome: "refused", message: "Nothing was committed." }),
		generateText: async () => ({ outcome: "refused", message: "Nothing was generated." }),
		stopGenerating: async () => false,
		readWorktreeFile: async request => ({ outcome: "missing", path: request.path, message: `${request.path} is not in this worktree.` }),
		readFileOutside: async request => ({ outcome: "missing", path: request.path, message: `${request.path} is not there.` }),
		readFileStamp: async () => "missing",
		readImageFile: async request => ({ outcome: "missing", path: request.path, message: `${request.path} is not there.` }),
		writeWorktreeFile: async request => ({ outcome: "missing", path: request.path, message: `${request.path} is not in this worktree.` }),
		createWorktreeFile: async request => ({ outcome: "created", path: request.path }),
		listWorktreeFolder: async request => ({ outcome: "listed", folder: request.folder, entries: [], more: 0 }),
		listWorktreeFiles: async () => ({ outcome: "listed", files: [], complete: true }),
		searchWorktreeText: async () => ({ outcome: "found", matches: [], cut: null }),
		replaceWorktreeText: async () => ({ outcome: "replaced", files: [], skipped: [] }),
		blameLine: async () => ({ outcome: "uncommitted" }),
		stopWorktreeTextSearch: () => {},
		watchWorktreeFolders: () => {},
		onWorktreeFolderChanged: () => () => {},
		watchShownFiles: () => {},
		onShownFileNews: () => () => {},
		reportUnsavedFiles: () => {},
		reportRemovals: () => {},
		listChops: async () => ({ outcome: "listed", file: { state: "missing" }, path: "/work/app/.timber/chops.json", chops: [], overridden: [] }),
		onChopsChanged: () => () => {},
		readChopOptions: async () => null,
		runChop: async () => ({ outcome: "no-chop", message: "No chops here." }),
		readPullSetting: async () => ({ ask: true, skip: [] }),
		readShowIgnoredFiles: async () => false,
		readShowOrchestration: async () => false,
		readMergedName: async () => "purple",
		readRowArrangement: async () => ({ groupByTag: true, sort: "my-order" }),
		readPlanLimits: async () => ({ accounts: null, colors: {} }),
		listStartableAgents: async () => [],
		readDispatchAgents: async () => [],
		listSessionStarts: async () => ({ agents: [], multiplexers: [] }),
		readSetupWait: async () => null,
		readContainers: async () => ({ outcome: "read", worktrees: [], strays: [], unread: [] }),
		actOnContainers: async ({ ids }) => ({ outcome: "ran", done: [...ids], message: null }),
		readPorts: async () => ({ outcome: "read", docker: { state: "read", ports: [] }, sessions: { state: "read", ports: [] }, clashes: [] }),
	};
	const push = (path: string) => {
		for (const listener of [...listeners]) listener(path);
	};
	/** Tell the store a sidebar state, as the engine does when a phone changed the settings. */
	const hear = (state: SidebarState) => {
		for (const listener of [...sidebarListeners]) listener(state);
	};
	return { engine, lists, loads, adds, removes, reorders, worktreeReorders, commands, previews, applies, push, listeners, hear };
}

/** A store on a manual engine, started and past its first load of the sample data. */
async function loadedStore() {
	const manual = manualEngine();
	const store = createAppStore(manual.engine);
	store.start();
	await settle();
	manual.lists.shift()!.resolve(structuredClone(sampleRepositories));
	await settle();
	return { store, ...manual };
}

describe("starting", () => {
	test("finds Timber, then loads the repositories and selects the first worktree", async () => {
		const store = createAppStore(createMockEngine());
		expect(store.getState().timber).toBeNull();
		expect(store.getState().loaded).toBe(false);
		store.start();
		expect(isRunning(store.getState(), "find-timber")).toBe(true);
		await settle();
		const state = store.getState();
		expect(state.timber).toEqual({ known: true, status: mockTimberFor({ kind: "bundled" }) });
		expect(state.loaded).toBe(true);
		expect(state.repositories.map(repository => repository.name)).toEqual(["timber", "api-server"]);
		expect(state.selection).toEqual({ repository: TIMBER, worktree: TIMBER_ID });
		expect(state.operations).toEqual([]);
		expect(state.error).toBeNull();
	});

	test("does not read repositories until Timber is ready, and reads them after a retry finds it", async () => {
		let installed = false;
		const engine = createMockEngine(sampleRepositories, () => installed ? sampleTimberStatuses.ready : sampleTimberStatuses["not-found"]);
		const store = createAppStore(engine);
		store.start();
		await settle();
		expect(store.getState().timber).toEqual({ known: true, status: sampleTimberStatuses["not-found"] });
		expect(store.getState().loaded).toBe(false);

		installed = true;
		await store.retryTimber();
		await settle();
		expect(store.getState().loaded).toBe(true);
		expect(store.getState().repositories.length).toBe(2);
	});

	test("records why looking for Timber failed", async () => {
		const engine = createMockEngine();
		engine.timberStatus = async () => {
			throw new Error("bridge closed");
		};
		const store = createAppStore(engine);
		store.start();
		await settle();
		expect(store.getState().timber).toEqual({ known: false, message: "bridge closed" });
		expect(store.getState().loaded).toBe(false);
	});

	test("tells subscribers about changes until they stop listening", async () => {
		const store = createAppStore(createMockEngine());
		let calls = 0;
		const stop = store.subscribe(() => calls++);
		store.start();
		await settle();
		expect(calls).toBeGreaterThan(0);
		stop();
		const before = calls;
		await store.refresh();
		expect(calls).toBe(before);
	});
});

describe("a pushed change", () => {
	test("reloads only the repository it names", async () => {
		const { store, lists, loads, push } = await loadedStore();
		const untouched = store.getState().repositories.find(repository => repository.path === API_SERVER);

		push(TIMBER);
		expect(loads.map(load => load.path)).toEqual([TIMBER]);
		// The file watch starts it, so nothing shows it as the person's refresh (see tests/changes-tab.test.tsx).
		expect(store.getState().operations).toEqual([]);

		loads[0]!.resolve(repositoryIn(withModified(FEATURE, 9), TIMBER));
		await settle();
		expect(modifiedCount(store, FEATURE)).toBe(9);
		// No full reload happened, and the other repository is the very same data as before.
		expect(lists.length).toBe(0);
		expect(store.getState().repositories.find(repository => repository.path === API_SERVER)).toBe(untouched);
		expect(store.getState().operations).toEqual([]);
	});

	test("is ignored for a repository that is not on screen", async () => {
		const { lists, loads, push } = await loadedStore();
		push("/work/unknown");
		await settle();
		expect(loads.length).toBe(0);
		expect(lists.length).toBe(0);
	});

	test("is no longer heard after the store is stopped", async () => {
		const manual = manualEngine();
		const stop = createAppStore(manual.engine).start();
		expect(manual.listeners.size).toBe(1);
		stop();
		expect(manual.listeners.size).toBe(0);
	});
});

describe("overlapping reloads", () => {
	test("of the same repository are merged into one follow-up", async () => {
		const { store, loads, push } = await loadedStore();
		push(TIMBER);
		push(TIMBER);
		push(TIMBER);
		void store.reloadRepository(TIMBER);
		expect(loads.length).toBe(1);

		loads[0]!.resolve(repositoryIn(withModified(FEATURE, 4), TIMBER));
		await settle();
		// One more read, because the first may have started before the later changes.
		expect(loads.length).toBe(2);
		expect(modifiedCount(store, FEATURE)).toBe(4);
		expect(isRunning(store.getState(), "reload-repository")).toBe(true);

		loads[1]!.resolve(repositoryIn(withModified(FEATURE, 5), TIMBER));
		await settle();
		expect(loads.length).toBe(2);
		expect(modifiedCount(store, FEATURE)).toBe(5);
		expect(store.getState().operations).toEqual([]);
	});

	test("of different repositories run side by side", async () => {
		const { loads, push } = await loadedStore();
		push(TIMBER);
		push(API_SERVER);
		expect(loads.map(load => load.path)).toEqual([TIMBER, API_SERVER]);
	});

	test("of everything are merged too", async () => {
		const { store, lists } = await loadedStore();
		void store.refresh();
		void store.refresh();
		const last = store.refresh();
		expect(lists.length).toBe(1);
		lists[0]!.resolve(withModified(FEATURE, 1));
		await settle();
		expect(lists.length).toBe(2);
		lists[1]!.resolve(withModified(FEATURE, 2));
		await last;
		expect(lists.length).toBe(2);
		expect(modifiedCount(store, FEATURE)).toBe(2);
	});
});

describe("stale responses", () => {
	test("a full list that answers late does not overwrite a newer reload of one repository", async () => {
		const { store, lists, loads, push } = await loadedStore();
		void store.refresh();
		push(TIMBER);
		// The single reload was asked for later and answers first.
		loads[0]!.resolve(repositoryIn(withModified(FEATURE, 7), TIMBER));
		await settle();
		expect(modifiedCount(store, FEATURE)).toBe(7);

		const olderList = withModified(FEATURE, 1);
		repositoryIn(olderList, API_SERVER).worktrees[0]!.changes = sampleChanges(0, 6);
		lists[0]!.resolve(olderList);
		await settle();
		// The reloaded repository keeps its newer data. The rest of the list is still applied.
		expect(modifiedCount(store, FEATURE)).toBe(7);
		expect(counts(repositoryIn([...store.getState().repositories], API_SERVER).worktrees[0])?.untracked).toBe(6);
		expect(store.getState().error).toBeNull();
	});

	test("a reload of one repository that answers after a newer full list is dropped", async () => {
		const { store, lists, loads, push } = await loadedStore();
		push(TIMBER);
		void store.refresh();
		lists[0]!.resolve(withModified(FEATURE, 8));
		await settle();
		expect(modifiedCount(store, FEATURE)).toBe(8);

		loads[0]!.resolve(repositoryIn(withModified(FEATURE, 1), TIMBER));
		await settle();
		expect(modifiedCount(store, FEATURE)).toBe(8);
	});

	test("a late failure of an older reload is dropped as well", async () => {
		const { store, lists, loads, push } = await loadedStore();
		push(TIMBER);
		void store.refresh();
		lists[0]!.resolve(withModified(FEATURE, 8));
		await settle();
		loads[0]!.reject(new Error("too late to matter"));
		await settle();
		expect(store.getState().error).toBeNull();
		expect(modifiedCount(store, FEATURE)).toBe(8);
	});

	test("a reload that answers for a repository no longer in the list is dropped", async () => {
		const { store, lists, loads, push } = await loadedStore();
		void store.refresh();
		push(API_SERVER);
		lists[0]!.resolve(structuredClone(sampleRepositories).filter(repository => repository.path !== API_SERVER));
		await settle();
		loads[0]!.resolve(repositoryIn(structuredClone(sampleRepositories), API_SERVER));
		await settle();
		expect(store.getState().repositories.map(repository => repository.path)).toEqual([TIMBER]);
	});
});

describe("selection", () => {
	test("stays on the selected worktree across a full refresh and a single reload", async () => {
		const { store, lists, loads, push } = await loadedStore();
		store.select(FEATURE_ID);
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: FEATURE_ID });

		void store.refresh();
		lists[0]!.resolve(withModified(FEATURE, 2));
		await settle();
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: FEATURE_ID });
		// The selection points at the refreshed data, not a copy from before.
		expect(counts(selectedWorktree(store.getState())?.worktree)?.modified).toBe(2);

		push(TIMBER);
		loads[0]!.resolve(repositoryIn(withModified(FEATURE, 3), TIMBER));
		await settle();
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: FEATURE_ID });
		expect(counts(selectedWorktree(store.getState())?.worktree)?.modified).toBe(3);
	});

	test("moves to the primary checkout when a reload shows the selected worktree is gone", async () => {
		const { store, loads, push } = await loadedStore();
		store.select(FEATURE_ID);
		push(TIMBER);
		const reloaded = repositoryIn(structuredClone(sampleRepositories), TIMBER);
		reloaded.worktrees = reloaded.worktrees.filter(worktree => worktree.path !== FEATURE);
		loads[0]!.resolve(reloaded);
		await settle();
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: TIMBER_ID });
	});

	test("moves to the first worktree when a refresh shows the whole repository is gone", async () => {
		const { store, lists } = await loadedStore();
		store.select(idOf("/work/api-server-worktrees/feat-rate-limit-headers"));
		void store.refresh();
		lists[0]!.resolve(structuredClone(sampleRepositories).filter(repository => repository.path !== API_SERVER));
		await settle();
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: TIMBER_ID });
	});

	test("ignores a path that no repository has", async () => {
		const { store } = await loadedStore();
		store.select("/nowhere");
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: TIMBER_ID });
	});
});

describe("a failed reload", () => {
	test("of everything keeps the last good data and selection, and records the error", async () => {
		const { store, lists } = await loadedStore();
		store.select(FEATURE_ID);
		const before = store.getState().repositories;

		void store.refresh();
		lists[0]!.reject(new Error("Git is busy"));
		await settle();
		const state = store.getState();
		expect(state.error).toEqual({ repository: null, message: "Git is busy" });
		expect(state.repositories).toBe(before);
		expect(state.loaded).toBe(true);
		expect(state.selection).toEqual({ repository: TIMBER, worktree: FEATURE_ID });
		expect(state.operations).toEqual([]);
	});

	test("of one repository names that repository, whether the engine fails or cannot read it", async () => {
		const { store, loads, push } = await loadedStore();
		const before = store.getState().repositories;
		push(TIMBER);
		loads[0]!.reject(new Error("bridge timed out"));
		await settle();
		expect(store.getState().error).toEqual({ repository: TIMBER, message: "bridge timed out" });
		expect(store.getState().repositories).toBe(before);

		push(API_SERVER);
		loads[1]!.resolve(null);
		await settle();
		expect(store.getState().error).toEqual({ repository: API_SERVER, message: `Git could not read ${API_SERVER}` });
		expect(store.getState().repositories).toBe(before);
	});

	test("is cleared by the next reload of the same thing that works", async () => {
		const { store, lists, loads, push } = await loadedStore();
		push(TIMBER);
		loads[0]!.reject(new Error("first try failed"));
		await settle();

		// Another repository reloading fine says nothing about the one that failed.
		push(API_SERVER);
		loads[1]!.resolve(repositoryIn(structuredClone(sampleRepositories), API_SERVER));
		await settle();
		expect(store.getState().error?.repository).toBe(TIMBER);

		push(TIMBER);
		loads[2]!.resolve(repositoryIn(structuredClone(sampleRepositories), TIMBER));
		await settle();
		expect(store.getState().error).toBeNull();

		void store.refresh();
		lists[0]!.reject(new Error("list failed"));
		await settle();
		expect(store.getState().error).toEqual({ repository: null, message: "list failed" });
		void store.refresh();
		lists[1]!.resolve(structuredClone(sampleRepositories));
		await settle();
		expect(store.getState().error).toBeNull();
	});

	test("on the very first load leaves an empty list and the error", async () => {
		const engine = createMockEngine();
		engine.failReads("no repositories could be read");
		const store = createAppStore(engine);
		store.start();
		await settle();
		expect(store.getState().loaded).toBe(false);
		expect(store.getState().repositories).toEqual([]);
		expect(store.getState().error).toEqual({ repository: null, message: "no repositories could be read" });

		engine.failReads(null);
		await store.refresh();
		expect(store.getState().loaded).toBe(true);
		expect(store.getState().error).toBeNull();
	});
});

describe("the mock engine", () => {
	test("acts out a change the way the main process would", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		expect(modifiedCount(store, FEATURE)).toBe(3);

		engine.setRepositories(withModified(FEATURE, 11));
		expect(modifiedCount(store, FEATURE)).toBe(3);
		engine.announceChange(TIMBER);
		await settle();
		expect(modifiedCount(store, FEATURE)).toBe(11);
		expect(await engine.loadRepository("/work/unknown")).toBeNull();
	});
});

describe("phone notifications", () => {
	test("a failed change throws, so Settings keeps the status it shows and says why", async () => {
		const { store, engine } = await loadedStore();
		engine.setPhoneNotify = async () => {
			throw new Error("no answer");
		};
		await expect(store.setPhoneNotify({ trigger: "done", enabled: true })).rejects.toThrow("no answer");
	});
});

describe("the mock engine's repository groups", () => {
	const listed = async (engine: Engine) => (await engine.listRepositories()).map(repository => repository.path);

	test("start with none, and a group is made, named, and refused a name as the main process does", async () => {
		const engine = createMockEngine();
		expect(await engine.listRepositoryGroups()).toEqual({ groups: [], membership: {} });
		expect(await engine.createRepositoryGroup(" Work ")).toEqual({ outcome: "saved", groups: { groups: [{ id: "group-1", name: "Work" }], membership: {} } });
		expect(await engine.createRepositoryGroup("Personal", TIMBER)).toEqual({ outcome: "saved", groups: { groups: [{ id: "group-1", name: "Work" }, { id: "group-2", name: "Personal" }], membership: { [TIMBER]: "group-2" } } });
		expect(await engine.createRepositoryGroup("  ")).toEqual({ outcome: "name-empty" });
		expect(await engine.createRepositoryGroup("WORK")).toEqual({ outcome: "name-taken", name: "Work" });
		expect(await engine.renameRepositoryGroup("group-1", "Job")).toEqual({ outcome: "saved", groups: { groups: [{ id: "group-1", name: "Job" }, { id: "group-2", name: "Personal" }], membership: { [TIMBER]: "group-2" } } });
		expect(await engine.renameRepositoryGroup("group-1", "personal")).toEqual({ outcome: "name-taken", name: "Personal" });
		expect(await engine.listRepositoryGroups()).toEqual({ groups: [{ id: "group-1", name: "Job" }, { id: "group-2", name: "Personal" }], membership: { [TIMBER]: "group-2" } });
	});

	test("deleting a group keeps its repositories listed, and forgets that it was folded", async () => {
		const engine = createMockEngine();
		await engine.createRepositoryGroup("Work", TIMBER);
		await engine.saveLayout({ ...defaultLayout(), collapsedGroups: ["group-1"] });
		expect(await engine.deleteRepositoryGroup("group-1")).toEqual({ outcome: "saved", groups: { groups: [], membership: {} } });
		expect((await listed(engine)).sort()).toEqual([API_SERVER, TIMBER].sort());
		expect((await engine.loadLayout()).collapsedGroups).toEqual([]);
	});

	test("a repository is placed in a group and out, and with an order the list answers in it", async () => {
		const engine = createMockEngine();
		await engine.createRepositoryGroup("Work");
		expect(await engine.placeRepository(TIMBER, "group-1")).toEqual({ outcome: "saved", groups: { groups: [{ id: "group-1", name: "Work" }], membership: { [TIMBER]: "group-1" } } });
		expect(await listed(engine)).toEqual([TIMBER, API_SERVER]);
		expect(await engine.placeRepository(TIMBER, "group-1", [API_SERVER, TIMBER])).toEqual({ outcome: "saved", groups: { groups: [{ id: "group-1", name: "Work" }], membership: { [TIMBER]: "group-1" } } });
		expect(await listed(engine)).toEqual([API_SERVER, TIMBER]);
		expect((await engine.placeRepository(TIMBER, null)).outcome).toBe("saved");
		expect(await engine.listRepositoryGroups()).toEqual({ groups: [{ id: "group-1", name: "Work" }], membership: {} });
		// An unknown group or repository changes nothing.
		expect(await engine.placeRepository(TIMBER, "gone")).toEqual({ outcome: "saved", groups: { groups: [{ id: "group-1", name: "Work" }], membership: {} } });
		expect(await engine.placeRepository("/work/never-listed", "group-1")).toEqual({ outcome: "saved", groups: { groups: [{ id: "group-1", name: "Work" }], membership: {} } });
	});

	test("groups are reordered, and removing a grouped repository keeps its group", async () => {
		const engine = createMockEngine();
		await engine.createRepositoryGroup("Work", TIMBER);
		await engine.createRepositoryGroup("Personal");
		expect(await engine.moveRepositoryGroup("group-2", null, "group-1")).toEqual({ outcome: "saved", groups: { groups: [{ id: "group-2", name: "Personal" }, { id: "group-1", name: "Work" }], membership: { [TIMBER]: "group-1" } } });
		await engine.removeRepository(TIMBER);
		expect(await engine.listRepositoryGroups()).toEqual({ groups: [{ id: "group-2", name: "Personal" }, { id: "group-1", name: "Work" }], membership: {} });
	});
});

describe("adding a repository", () => {
	test("puts it in the list and selects its primary checkout", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		store.select(FEATURE_ID);

		const adding = store.addRepository();
		expect(isRunning(store.getState(), "add-repository")).toBe(true);
		await adding;
		const state = store.getState();
		expect(isRunning(state, "add-repository")).toBe(false);
		expect(state.repositories.map(repository => repository.name)).toEqual(["timber", "api-server", "docs-site"]);
		expect(state.selection).toEqual({ repository: samplePickableRepository.path, worktree: idOf(samplePickableRepository.path) });
		expect(state.notice).toBeNull();
	});

	test("a second time, or through one of its worktrees, adds nothing and says so", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		await store.addRepository();

		store.select(TIMBER_ID);
		await store.addRepository();
		expect(store.getState().repositories.length).toBe(3);
		expect(store.getState().notice).toEqual({ kind: "already-listed", repository: samplePickableRepository.path });
		expect(store.getState().selection?.repository).toBe(samplePickableRepository.path);

		engine.pickFolder(FEATURE);
		await store.addRepository();
		expect(store.getState().repositories.length).toBe(3);
		expect(store.getState().notice).toEqual({ kind: "already-listed", repository: TIMBER });
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: TIMBER_ID });
	});

	test("refuses a folder that is not a Git repository and leaves everything as it was", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		store.select(FEATURE_ID);
		engine.pickFolder("/home/sam/Documents");
		await store.addRepository();
		const state = store.getState();
		expect(state.notice).toEqual({ kind: "not-a-repository", folder: "/home/sam/Documents" });
		expect(state.repositories.length).toBe(2);
		expect(state.selection?.worktree).toBe(FEATURE_ID);
	});

	test("a closed picker changes nothing and keeps an earlier note", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		engine.pickFolder("/nowhere");
		await store.addRepository();
		const before = store.getState();
		engine.pickFolder(null);
		await store.addRepository();
		expect(store.getState().repositories).toBe(before.repositories);
		expect(store.getState().notice).toEqual({ kind: "not-a-repository", folder: "/nowhere" });
	});

	test("only one picker is open at a time", async () => {
		const { store, adds, lists } = await loadedStore();
		const first = store.addRepository();
		const second = store.addRepository();
		await settle();
		expect(adds.length).toBe(1);
		adds.shift()!.resolve({ outcome: "cancelled" });
		await Promise.all([first, second]);
		expect(lists.length).toBe(0);
		expect(isRunning(store.getState(), "add-repository")).toBe(false);
	});

	test("reads the list again after adding, so the screen shows what was saved", async () => {
		const { store, adds, lists } = await loadedStore();
		const adding = store.addRepository();
		await settle();
		adds.shift()!.resolve({ outcome: "added", repository: structuredClone(samplePickableRepository) });
		await settle();
		expect(lists.length).toBe(1);
		lists.shift()!.resolve(structuredClone([...sampleRepositories, samplePickableRepository]));
		await adding;
		expect(store.getState().repositories.map(repository => repository.name)).toEqual(["timber", "api-server", "docs-site"]);
		expect(store.getState().selection?.repository).toBe(samplePickableRepository.path);
	});

	test("records the override, a failed save, and an engine that throws", async () => {
		const { store, adds } = await loadedStore();
		let adding = store.addRepository();
		await settle();
		adds.shift()!.resolve({ outcome: "overridden" });
		await adding;
		expect(store.getState().notice).toEqual({ kind: "overridden" });

		adding = store.addRepository();
		await settle();
		adds.shift()!.resolve({ outcome: "failed", message: "disk full" });
		await adding;
		expect(store.getState().notice).toEqual({ kind: "failed", action: "add", message: "disk full" });

		adding = store.addRepository();
		await settle();
		adds.shift()!.reject(new Error("bridge closed"));
		await adding;
		expect(store.getState().notice).toEqual({ kind: "failed", action: "add", message: "bridge closed" });
		expect(store.getState().repositories.length).toBe(2);

		store.dismissNotice();
		expect(store.getState().notice).toBeNull();
	});
});

describe("a repository added or removed by a phone (issue 914)", () => {
	test("the sidebar's own event shows an added repository and drops a removed one, with no toast and the selection left alone", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		store.select(FEATURE_ID);
		const selected = store.getState().selection;

		// As the main process does when a phone adds one: the window's own add did not run.
		expect(await engine.addRepositoryFolder({ folder: samplePickableRepository.path })).toMatchObject({ outcome: "added" });
		await settle();
		expect(store.getState().repositories.map(repository => repository.path)).toContain(samplePickableRepository.path);
		expect(store.getState().selection).toEqual(selected);
		expect(store.getState().toasts).toEqual([]);

		expect(await engine.removeRepository(samplePickableRepository.path)).toEqual({ outcome: "removed" });
		await settle();
		expect(store.getState().repositories.map(repository => repository.path)).not.toContain(samplePickableRepository.path);
		expect(store.getState().selection).toEqual(selected);
		expect(store.getState().toasts).toEqual([]);
	});

	test("removing the repository that is selected moves the selection to one that is still listed", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		store.select(FEATURE_ID);
		await engine.removeRepository(TIMBER);
		await settle();
		expect(store.getState().repositories.map(repository => repository.path)).toEqual([API_SERVER]);
		expect(JSON.stringify(store.getState().selection)).not.toContain(`${TIMBER}/`);
		expect(store.getState().selection).not.toBe(FEATURE_ID);
	});

	test("a removed repository's remembered settings are dropped with it", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		store.toggleGroup(API_SERVER);
		expect(store.getState().layout.collapsed).toContain(API_SERVER);
		await engine.removeRepository(API_SERVER);
		await settle();
		expect(store.getState().repositories.map(repository => repository.path)).toEqual([TIMBER]);
		expect(store.getState().layout.collapsed).not.toContain(API_SERVER);
	});

	test("a change of order alone is shown without reading the list again", async () => {
		const engine = createMockEngine();
		let reads = 0;
		const list = engine.listRepositories;
		engine.listRepositories = () => (reads++, list());
		const store = createAppStore(engine);
		store.start();
		await settle();
		const before = reads;
		expect(before).toBeGreaterThan(0);
		await engine.reorderRepositories([API_SERVER, TIMBER]);
		await settle();
		expect(store.getState().repositories.map(repository => repository.path)).toEqual([API_SERVER, TIMBER]);
		expect(reads).toBe(before);
	});
});

describe("removing a repository", () => {
	test("takes it off the list and moves the selection on", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		store.select(FEATURE_ID);

		const removing = store.removeRepository(TIMBER);
		expect(store.getState().operations).toContainEqual({ kind: "remove-repository", repository: TIMBER });
		await removing;
		const state = store.getState();
		expect(state.repositories.map(repository => repository.name)).toEqual(["api-server"]);
		expect(state.selection).toEqual({ repository: API_SERVER, worktree: idOf(API_SERVER) });
		expect(state.operations).toEqual([]);
	});

	test("works for a repository that is unavailable", async () => {
		const engine = createMockEngine([...sampleRepositories, sampleUnavailableRepository]);
		const store = createAppStore(engine);
		store.start();
		await settle();
		expect(store.getState().repositories.map(repository => repository.available)).toEqual([true, true, false]);
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: TIMBER_ID });

		await store.removeRepository(sampleUnavailableRepository.path);
		expect(store.getState().repositories.map(repository => repository.name)).toEqual(["timber", "api-server"]);
	});

	test("removing the last one leaves an empty list and no selection", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		await store.removeRepository(TIMBER);
		await store.removeRepository(API_SERVER);
		expect(store.getState().repositories).toEqual([]);
		expect(store.getState().selection).toBeNull();
		expect(store.getState().loaded).toBe(true);
	});

	test("asks once per repository, and records a failure without touching the list", async () => {
		const { store, removes, lists } = await loadedStore();
		const first = store.removeRepository(TIMBER);
		const second = store.removeRepository(TIMBER);
		await settle();
		expect(removes.map(pending => pending.path)).toEqual([TIMBER]);
		removes.shift()!.resolve({ outcome: "failed", message: "read-only file system" });
		await Promise.all([first, second]);
		expect(lists.length).toBe(0);
		expect(store.getState().notice).toEqual({ kind: "failed", action: "remove", message: "read-only file system" });
		expect(store.getState().repositories.length).toBe(2);

		const third = store.removeRepository(TIMBER);
		await settle();
		removes.shift()!.reject(new Error("bridge closed"));
		await third;
		expect(store.getState().notice).toEqual({ kind: "failed", action: "remove", message: "bridge closed" });
	});
});

describe("moving a repository", () => {
	const paths = (store: { getState(): { repositories: readonly { path: string }[] } }) => store.getState().repositories.map(repository => repository.path);

	test("shows the new order at once, saves it, and a restart keeps it", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		const selection = store.getState().selection;

		const moving = store.moveRepository(API_SERVER, 0);
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		await moving;
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		expect(store.getState().selection).toEqual(selection);
		expect(store.getState().notice).toBeNull();

		const again = createAppStore(engine);
		again.start();
		await settle();
		expect(paths(again)).toEqual([API_SERVER, TIMBER]);
	});

	test("a move to where it already is, or of a repository not in the list, asks nothing", async () => {
		const { store, reorders } = await loadedStore();
		await store.moveRepository(TIMBER, 0);
		await store.moveRepository("/work/never-listed", 1);
		expect(reorders).toEqual([]);
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);
	});

	test("a list read while the save runs keeps the new order", async () => {
		const { store, reorders, lists } = await loadedStore();
		const moving = store.moveRepository(TIMBER, 1);
		await settle();
		const refreshing = store.refresh();
		await settle();
		lists.shift()!.resolve(structuredClone(sampleRepositories));
		await refreshing;
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		reorders.shift()!.resolve({ outcome: "saved" });
		await moving;
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
	});

	test("saves one move after another, and only the last order when moves overlap", async () => {
		const { store, reorders } = await loadedStore();
		const first = store.moveRepository(TIMBER, 1);
		await settle();
		// The second move waits for the first save, and is overtaken by the third before its turn comes.
		const second = store.moveRepository(TIMBER, 0);
		const third = store.moveRepository(API_SERVER, 0);
		expect(reorders.map(pending => pending.order)).toEqual([[API_SERVER, TIMBER]]);
		reorders.shift()!.resolve({ outcome: "saved" });
		await settle();
		expect(reorders.map(pending => pending.order)).toEqual([[API_SERVER, TIMBER]]);
		reorders.shift()!.resolve({ outcome: "saved" });
		await Promise.all([first, second, third]);
		expect(reorders).toEqual([]);
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
	});

	test("a save that fails puts the saved order back and says why", async () => {
		const { store, reorders, lists } = await loadedStore();
		const moving = store.moveRepository(TIMBER, 1);
		await settle();
		reorders.shift()!.resolve({ outcome: "failed", message: "read-only file system" });
		await settle();
		expect(store.getState().notice).toEqual({ kind: "failed", action: "reorder", message: "read-only file system" });
		lists.shift()!.resolve(structuredClone(sampleRepositories));
		await moving;
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);

		const thrown = store.moveRepository(TIMBER, 1);
		await settle();
		reorders.shift()!.reject(new Error("bridge closed"));
		await settle();
		lists.shift()!.resolve(structuredClone(sampleRepositories));
		await thrown;
		expect(store.getState().notice).toEqual({ kind: "failed", action: "reorder", message: "bridge closed" });
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);
	});

	test("with the override, the order goes back and the notice says why", async () => {
		const { store, reorders, lists } = await loadedStore();
		const moving = store.moveRepository(API_SERVER, 0);
		await settle();
		reorders.shift()!.resolve({ outcome: "overridden" });
		await settle();
		lists.shift()!.resolve(structuredClone(sampleRepositories));
		await moving;
		expect(store.getState().notice).toEqual({ kind: "overridden" });
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);
	});
});

describe("a repository whose worktrees Timber could not list", () => {
	const diagnostic = "Not a Git repository: /work/timber";

	test("keeps its last good worktrees and the selection, and shows the diagnostic, on a pushed change", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		store.select(FEATURE_ID);
		const before = repositoryIn([...store.getState().repositories], TIMBER).worktrees;

		engine.failTimber(TIMBER, diagnostic);
		engine.announceChange(TIMBER);
		await settle();
		const failed = repositoryIn([...store.getState().repositories], TIMBER);
		expect(failed.failure).toBe(diagnostic);
		expect(failed.worktrees).toBe(before);
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: FEATURE_ID });
		// It is not a failed reload of the app: the other repositories are as fresh as ever.
		expect(store.getState().error).toBeNull();
	});

	test("keeps them across a refresh of everything, and takes the new list once Timber answers again", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.start();
		await settle();
		engine.failTimber(TIMBER, diagnostic);
		await store.refresh();
		await store.refresh();
		expect(repositoryIn([...store.getState().repositories], TIMBER)).toMatchObject({ failure: diagnostic });
		expect(repositoryIn([...store.getState().repositories], TIMBER).worktrees.length).toBe(4);
		expect(repositoryIn([...store.getState().repositories], API_SERVER).failure).toBeNull();

		engine.failTimber(TIMBER, null);
		engine.setRepositories(withModified(FEATURE, 6));
		await store.refresh();
		expect(repositoryIn([...store.getState().repositories], TIMBER).failure).toBeNull();
		expect(modifiedCount(store, FEATURE)).toBe(6);
	});

	test("shows no worktrees when there was never a good list", async () => {
		const engine = createMockEngine();
		engine.failTimber(TIMBER, diagnostic);
		const store = createAppStore(engine);
		store.start();
		await settle();
		expect(repositoryIn([...store.getState().repositories], TIMBER)).toMatchObject({ failure: diagnostic, worktrees: [] });
		// The selection starts on the first worktree there is.
		expect(store.getState().selection).toEqual({ repository: API_SERVER, worktree: idOf(API_SERVER) });
	});
});

describe("creating and opening a worktree", () => {
	const NEW_PATH = "/work/timber-worktrees/feat-login";
	const created = { id: `/work/timber/.git\0verified\0${NEW_PATH}`, path: NEW_PATH, branch: "feat/login" };
	const failure = { command: "timber new shown", diagnostic: "Base branch nope is missing or ambiguous. Select an exact branch.", output: { text: "error\n", truncated: false } };
	const request = { repository: TIMBER, name: "feat/login", base: null };

	/** The sample data after Timber made the new worktree. */
	function withCreated(): Repository {
		const repository = structuredClone(repositoryIn(sampleRepositories, TIMBER));
		repository.worktrees.push({ ...structuredClone(repository.worktrees[1]!), ...created, canonicalPath: NEW_PATH });
		return repository;
	}

	const outcomes: [string, WorktreeCommandResult, boolean][] = [
		["succeeded", { outcome: "succeeded", worktree: created, created: true, setupSkipped: false }, true],
		["created, but Timber stopped before setup", { outcome: "failed", failure, worktree: created, created: true, setupSkipped: false }, true],
		["failed before creation", { outcome: "failed", failure, worktree: null, created: false, setupSkipped: false }, false],
		["cancelled", { outcome: "cancelled" }, false],
	];

	for (const [name, result, selects] of outcomes) {
		test(`${name}: asks once, reads the repository again, and ${selects ? "selects the reported worktree" : "keeps the selection"}`, async () => {
			const { store, commands, loads, lists } = await loadedStore();
			store.select(FEATURE_ID);
			const answer = store.newWorktree(request);
			await settle();
			expect(commands.map(command => [command.kind, command.request])).toEqual([["new", request]]);
			// Nothing is read again before the command has ended.
			expect(loads.length).toBe(0);

			commands[0]!.resolve(result);
			await settle();
			expect(loads.map(load => load.path)).toEqual([TIMBER]);
			loads.shift()!.resolve(result.outcome !== "cancelled" && result.worktree ? withCreated() : structuredClone(repositoryIn(sampleRepositories, TIMBER)));

			expect(await answer).toEqual(result);
			expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: selects ? created.id : FEATURE_ID });
			// Once, and only that repository.
			await settle();
			expect(commands.length).toBe(1);
			expect(loads.length).toBe(0);
			expect(lists.length).toBe(0);
		});
	}

	test("a request that throws is a failed result, and the repository is still read again", async () => {
		const { store, commands, loads } = await loadedStore();
		const answer = store.newWorktree(request);
		await settle();
		commands[0]!.reject(new Error("bridge closed"));
		await settle();
		expect(loads.map(load => load.path)).toEqual([TIMBER]);
		loads.shift()!.resolve(withCreated());
		const result = await answer;
		expect(result).toMatchObject({ outcome: "failed", worktree: null, created: false, failure: { command: null, output: null } });
		expect(result.outcome === "failed" && result.failure.diagnostic).toContain("bridge closed");
		expect(result.outcome === "failed" && result.failure.diagnostic).toContain("What it did is unknown");
		// The list shows what is there, even though nobody said what happened.
		expect(repositoryIn([...store.getState().repositories], TIMBER).worktrees.length).toBe(5);
		expect(commands.length).toBe(1);
	});

	test("a reported worktree that the list does not have leaves the selection alone", async () => {
		const { store, commands, loads } = await loadedStore();
		const answer = store.newWorktree(request);
		await settle();
		commands[0]!.resolve({ outcome: "succeeded", worktree: created, created: true, setupSkipped: false });
		await settle();
		loads.shift()!.resolve(structuredClone(repositoryIn(sampleRepositories, TIMBER)));
		await answer;
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: TIMBER_ID });
	});

	test("a reload that fails afterwards still answers with the result, and records the error", async () => {
		const { store, commands, loads } = await loadedStore();
		const answer = store.newWorktree(request);
		await settle();
		commands[0]!.resolve({ outcome: "succeeded", worktree: created, created: true, setupSkipped: false });
		await settle();
		loads.shift()!.reject(new Error("Git is busy"));
		expect(await answer).toMatchObject({ outcome: "succeeded" });
		expect(store.getState().error).toEqual({ repository: TIMBER, message: "Git is busy" });
	});

	test("open: asks once with the request, reads the repository again, and selects the worktree", async () => {
		const { store, commands, loads } = await loadedStore();
		const open = { repository: TIMBER, selector: FEATURE };
		const answer = store.openWorktree(open);
		await settle();
		expect(commands.map(command => [command.kind, command.request])).toEqual([["open", open]]);
		const result: WorktreeCommandResult = { outcome: "failed", failure, worktree: { id: FEATURE_ID, path: FEATURE, branch: "feat/github-issue-lookup" }, created: false, setupSkipped: false };
		commands[0]!.resolve(result);
		await settle();
		expect(loads.map(load => load.path)).toEqual([TIMBER]);
		loads.shift()!.resolve(structuredClone(repositoryIn(sampleRepositories, TIMBER)));
		expect(await answer).toEqual(result);
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: FEATURE_ID });
		expect(commands.length).toBe(1);
	});

	test("the reported worktree is found by its registered path when the list gives it another identity", async () => {
		const { store, commands, loads } = await loadedStore();
		const answer = store.openWorktree({ repository: TIMBER, selector: "feat/login" });
		await settle();
		// Timber could not verify the folder when it wrote the record, and could when it listed.
		commands[0]!.resolve({ outcome: "failed", failure, worktree: { ...created, id: `/work/timber/.git\0registered\0${NEW_PATH}` }, created: false, setupSkipped: false });
		await settle();
		loads.shift()!.resolve(withCreated());
		await answer;
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: created.id });
	});

	test("a reported path that only another repository has is not selected", async () => {
		const { store, commands, loads } = await loadedStore();
		const answer = store.openWorktree({ repository: API_SERVER, selector: "x" });
		await settle();
		commands[0]!.resolve({ outcome: "succeeded", worktree: { id: "unknown", path: FEATURE, branch: "feat/github-issue-lookup" }, created: false, setupSkipped: false });
		await settle();
		loads.shift()!.resolve(structuredClone(repositoryIn(sampleRepositories, API_SERVER)));
		await answer;
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: TIMBER_ID });
	});

	test("with the mock engine: the new worktree is listed in Timber's order and selected", async () => {
		const store = createAppStore(createMockEngine());
		store.start();
		await settle();
		const result = await store.newWorktree({ repository: API_SERVER, name: "Add retry budget", base: null });
		expect(result).toMatchObject({ outcome: "succeeded", created: true, worktree: { branch: "add-retry-budget" } });
		const state = store.getState();
		expect(repositoryIn([...state.repositories], API_SERVER).worktrees.map(worktree => worktree.branch))
			.toEqual(["main", "add-retry-budget", "feat/rate-limit-headers", "old/removed-folder"]);
		expect(selectedWorktree(state)?.worktree.branch).toBe("add-retry-budget");
	});
});

describe("the dialog that is open", () => {
	test("is none at first, opens one at a time, and closes", async () => {
		const { store } = await loadedStore();
		expect(store.getState().dialog).toBeNull();
		let heard = 0;
		store.subscribe(() => heard++);
		store.openDialog({ kind: "new-worktree", repository: TIMBER });
		expect(store.getState().dialog).toEqual({ kind: "new-worktree", repository: TIMBER });
		store.openDialog({ kind: "new-worktree", repository: API_SERVER });
		expect(store.getState().dialog).toEqual({ kind: "new-worktree", repository: API_SERVER });
		store.closeDialog();
		expect(store.getState().dialog).toBeNull();
		expect(heard).toBe(3);
		store.closeDialog();
		expect(heard).toBe(3);
	});
});

describe("the branches to pick from", () => {
	test("come from the engine, for the repository asked about", async () => {
		const store = createAppStore(createMockEngine());
		const branches = await store.listBranches(TIMBER);
		expect(branches).toContainEqual({ selector: "chore/update-deps", kind: "local" });
		expect(branches).toContainEqual({ selector: "origin/feat/config-reload", kind: "remote" });
	});

	test("are null, not an error, when they cannot be read", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		engine.setBranches(TIMBER, null);
		expect(await store.listBranches(TIMBER)).toBeNull();
		engine.failReads("Git is busy");
		expect(await store.listBranches(API_SERVER)).toBeNull();
	});
});

describe("the dialog that is open, for Done", () => {
	test("is none at first, then the one that was opened, then none again", async () => {
		const { store } = await loadedStore();
		expect(store.getState().dialog).toBeNull();
		let heard = 0;
		store.subscribe(() => heard++);
		const request = { kind: "done-worktree", repository: TIMBER, worktree: FEATURE_ID } as const;
		store.openDialog(request);
		expect(store.getState().dialog).toEqual(request);
		store.closeDialog();
		expect(store.getState().dialog).toBeNull();
		store.closeDialog();
		expect(heard).toBe(2);
	});

	test("opening does not ask the engine for anything", async () => {
		const { store, previews, applies, loads } = await loadedStore();
		store.openDialog({ kind: "done-worktree", repository: TIMBER, worktree: FEATURE_ID });
		await settle();
		expect([previews.length, applies.length, loads.length]).toEqual([0, 0, 0]);
	});
});

describe("removing a worktree", () => {
	const request = { repository: TIMBER, path: FEATURE, preview: "preview-1" };
	const failure = { command: "timber __ide-done apply", diagnostic: "Worktree, files, settings or repository changed. Review the updated preview before removing.", output: null };

	/** The sample data without the worktree at `path`. */
	const without = (path: string): Repository => {
		const repository = structuredClone(repositoryIn(sampleRepositories, TIMBER));
		return { ...repository, worktrees: repository.worktrees.filter(worktree => worktree.path !== path) };
	};

	test("a preview is passed on as it is, and reads nothing again", async () => {
		const { store, previews, loads } = await loadedStore();
		const asked = store.previewDone({ repository: TIMBER, path: FEATURE, options: { keepBranch: true, keepIgnored: false, base: null, review: "keep" } });
		expect(previews[0]!.request).toEqual({ repository: TIMBER, path: FEATURE, options: { keepBranch: true, keepIgnored: false, base: null, review: "keep" } });
		previews[0]!.resolve({ outcome: "failed", failure });
		expect(await asked).toEqual({ outcome: "failed", failure });
		expect(loads.length).toBe(0);
	});

	test("a preview that the engine could not answer is a failed preview, not an error", async () => {
		const { store, previews } = await loadedStore();
		const asked = store.previewDone({ repository: TIMBER, path: FEATURE, options: { keepBranch: false, keepIgnored: false, base: null, review: "keep" } });
		previews[0]!.reject(new Error("The request timed out"));
		expect(await asked).toEqual({ outcome: "failed", failure: { command: null, diagnostic: "The preview did not answer: The request timed out", output: null } });
	});

	test("after a removal that worked, the repository is read again before the answer, and the selection moves on", async () => {
		const { store, applies, loads, lists } = await loadedStore();
		store.select(FEATURE_ID);
		let answer: unknown = null;
		const asked = store.applyDone(request).then(result => (answer = result));
		expect(applies.map(apply => apply.request)).toEqual([request]);
		expect(loads.length).toBe(0);

		applies[0]!.resolve({ outcome: "removed", review: null });
		await settle();
		// The list is asked for, and the answer waits for it.
		expect(loads.map(load => load.path)).toEqual([TIMBER]);
		expect(answer).toBeNull();
		loads[0]!.resolve(without(FEATURE));
		await asked;
		expect(answer).toEqual({ outcome: "removed", review: null });
		expect(repositoryIn([...store.getState().repositories], TIMBER).worktrees.some(worktree => worktree.path === FEATURE)).toBe(false);
		expect(store.getState().selection).toEqual({ repository: TIMBER, worktree: TIMBER_ID });
		// One removal and one reload of that repository, and nothing else.
		expect([applies.length, loads.length, lists.length]).toEqual([1, 1, 0]);
	});

	test("after a removal that failed, the repository is read again all the same, and nothing is tried again", async () => {
		const { store, applies, loads } = await loadedStore();
		const asked = store.applyDone(request);
		applies[0]!.resolve({ outcome: "failed", ran: true, failure });
		await settle();
		expect(loads.map(load => load.path)).toEqual([TIMBER]);
		// The folder is gone although the command failed: the list says so.
		loads[0]!.resolve(without(FEATURE));
		expect(await asked).toEqual({ outcome: "failed", ran: true, failure });
		expect(repositoryIn([...store.getState().repositories], TIMBER).worktrees.some(worktree => worktree.path === FEATURE)).toBe(false);
		await settle();
		expect([applies.length, loads.length]).toEqual([1, 1]);
	});

	test("a removal that was refused before it ran is still followed by a reload", async () => {
		const { store, applies, loads } = await loadedStore();
		const asked = store.applyDone(request);
		applies[0]!.resolve({ outcome: "failed", ran: false, failure });
		await settle();
		expect(loads.length).toBe(1);
		loads[0]!.resolve(structuredClone(repositoryIn(sampleRepositories, TIMBER)));
		expect(await asked).toMatchObject({ outcome: "failed", ran: false });
	});

	test("a removal that the engine could not answer is a failure of unknown extent, followed by a reload and no second try", async () => {
		const { store, applies, loads } = await loadedStore();
		const asked = store.applyDone(request);
		applies[0]!.reject(new Error("The window lost its connection"));
		await settle();
		expect(loads.map(load => load.path)).toEqual([TIMBER]);
		loads[0]!.resolve(without(FEATURE));
		expect(await asked).toEqual({
			outcome: "failed",
			ran: true,
			failure: { command: null, diagnostic: "The removal did not answer, so what it did is unknown: The window lost its connection", output: null },
		});
		expect(repositoryIn([...store.getState().repositories], TIMBER).worktrees.some(worktree => worktree.path === FEATURE)).toBe(false);
		expect(applies.length).toBe(1);
	});

	test("a reload that fails after the removal does not hide how the removal ended", async () => {
		const { store, applies, loads } = await loadedStore();
		const asked = store.applyDone(request);
		applies[0]!.resolve({ outcome: "removed", review: null });
		await settle();
		loads[0]!.reject(new Error("Git is busy"));
		expect(await asked).toEqual({ outcome: "removed", review: null });
		expect(store.getState().error).toEqual({ repository: TIMBER, message: "Git is busy" });
	});
});

describe("telling the engine what the window attends to", () => {
	test("says nothing before start, then the window and the selected worktree, and every change of either", async () => {
		const engine = createMockEngine();
		const store = createAppStore(engine);
		store.windowChanged({ visible: true, focused: false });
		expect(engine.attention()).toBeNull();

		const stop = store.start();
		// Timber is not known yet, so nothing is selected.
		expect(engine.attention()).toEqual({ visible: true, focused: false, selected: null, session: null, cover: null });
		await settle();
		const first = store.getState().selection;
		expect(first).not.toBeNull();
		expect(engine.attention()?.selected).toEqual({ repository: TIMBER, worktree: TIMBER, id: TIMBER_ID });

		store.select(FEATURE_ID);
		expect(engine.attention()).toEqual({ visible: true, focused: false, selected: { repository: TIMBER, worktree: FEATURE, id: FEATURE_ID }, session: null, cover: null });

		store.windowChanged({ visible: false, focused: false });
		expect(engine.attention()).toEqual({ visible: false, focused: false, selected: { repository: TIMBER, worktree: FEATURE, id: FEATURE_ID }, session: null, cover: null });

		stop();
		store.windowChanged({ visible: true, focused: true });
		expect(engine.attention()?.visible).toBe(false);
	});

	test("tells the engine only when something it hears about changed", async () => {
		const engine = createMockEngine();
		const told: unknown[] = [];
		engine.attend = attention => void told.push(attention);
		const store = createAppStore(engine);
		store.start();
		await settle();
		const count = told.length;
		store.select(TIMBER_ID);
		store.windowChanged({ visible: true, focused: true });
		store.showToast("Something else changed");
		expect(told.length).toBe(count);
	});
});

describe("repository groups", () => {
	const paths = (store: { getState(): { repositories: readonly { path: string }[] } }) => store.getState().repositories.map(repository => repository.path);

	/** A started store on the mock engine, with counts of every repository read, and of every layout save. */
	async function groupedStore(change: (mock: Engine) => Partial<Engine> = () => ({})) {
		const mock = createMockEngine();
		const reads = { lists: 0, loads: 0 };
		const layouts: Layout[] = [];
		const engine: Engine = {
			...mock,
			listRepositories: () => {
				reads.lists++;
				return mock.listRepositories();
			},
			loadRepository: path => {
				reads.loads++;
				return mock.loadRepository(path);
			},
			saveLayout: layout => {
				layouts.push(structuredClone(layout));
				return mock.saveLayout(layout);
			},
			...change(mock),
		};
		const store = createAppStore(engine);
		store.start();
		await settle();
		await settle();
		return { store, engine, mock, reads, layouts };
	}

	test("start with none, and are read with the list", async () => {
		const mock = createMockEngine();
		await mock.createRepositoryGroup("Work", TIMBER);
		const store = createAppStore(mock);
		expect(store.getState().repositoryGroups).toEqual({ groups: [], membership: {} });
		store.start();
		await settle();
		await settle();
		expect(store.getState().repositoryGroups).toEqual({ groups: [{ id: "group-1", name: "Work" }], membership: { [TIMBER]: "group-1" } });
		expect(store.getState().groupNameProblem).toBeNull();
	});

	test("a group is made, renamed, moved, and deleted, and no repository is read again for any of it", async () => {
		const { store, reads, layouts } = await groupedStore();
		const before = { ...reads };
		expect(await store.createGroup("Work")).toBe(true);
		expect(await store.createGroup("Personal", API_SERVER)).toBe(true);
		expect(store.getState().repositoryGroups).toEqual({ groups: [{ id: "group-1", name: "Work" }, { id: "group-2", name: "Personal" }], membership: { [API_SERVER]: "group-2" } });
		expect(await store.renameGroup("group-1", "Job")).toBe(true);
		expect(store.getState().repositoryGroups.groups[0]).toEqual({ id: "group-1", name: "Job" });
		await store.moveGroup("group-2", null, "group-1");
		expect(store.getState().repositoryGroups.groups.map(group => group.id)).toEqual(["group-2", "group-1"]);
		await store.placeRepository(TIMBER, "group-1");
		expect(store.getState().repositoryGroups.membership).toEqual({ [API_SERVER]: "group-2", [TIMBER]: "group-1" });
		await store.stepRepository(TIMBER, -1);
		await store.placeRepository(TIMBER, null, API_SERVER);
		store.toggleRepositoryGroup("group-2");
		await settle();
		await store.deleteGroup("group-2");
		expect(store.getState().repositoryGroups).toEqual({ groups: [{ id: "group-1", name: "Job" }], membership: {} });
		expect(paths(store).sort()).toEqual([API_SERVER, TIMBER].sort());
		expect(reads).toEqual(before);
		expect(layouts.length).toBe(1);
	});

	test("a name problem is set and cleared, and the action answers false", async () => {
		const { store } = await groupedStore();
		expect(await store.createGroup("  ")).toBe(false);
		expect(store.getState().groupNameProblem).toEqual({ kind: "empty" });
		store.clearGroupNameProblem();
		expect(store.getState().groupNameProblem).toBeNull();
		await store.createGroup("Work");
		expect(await store.createGroup("work")).toBe(false);
		expect(store.getState().groupNameProblem).toEqual({ kind: "taken", name: "Work" });
		expect(await store.renameGroup("group-1", "")).toBe(false);
		expect(store.getState().groupNameProblem).toEqual({ kind: "empty" });
		// A save that works clears the problem.
		expect(await store.createGroup("Personal")).toBe(true);
		expect(store.getState().groupNameProblem).toBeNull();
	});

	test("placing a repository shows the new order at once, before the engine answers", async () => {
		let answer: (value: RepositoryGroupsResult) => void = () => {};
		const { store, mock } = await groupedStore(mock => ({
			placeRepository: (path, group, order) => new Promise(resolve => {
				answer = result => resolve(result);
				void mock.placeRepository(path, group, order);
			}),
		}));
		await store.createGroup("Work");
		const placing = store.placeRepository(TIMBER, "group-1");
		// The group first, then the loose ones: the repository moved to the group shows before the loose one (issue 759).
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);
		expect(store.getState().repositoryGroups.membership).toEqual({ [TIMBER]: "group-1" });
		await settle();
		answer({ outcome: "saved", groups: await mock.listRepositoryGroups() });
		await placing;
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);
	});

	test("with no groups, a step is the same as moving the repository one place", async () => {
		const { store } = await groupedStore();
		await store.stepRepository(TIMBER, 1);
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		await store.stepRepository(TIMBER, 1);
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		await store.stepRepository(TIMBER, -1);
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);
	});

	test("with the override, every action says so and changes nothing", async () => {
		const overridden = async () => ({ outcome: "overridden" as const });
		const { store, reads } = await groupedStore(() => ({
			createRepositoryGroup: overridden, renameRepositoryGroup: overridden, deleteRepositoryGroup: overridden,
			moveRepositoryGroup: overridden, placeRepository: overridden,
		}));
		const before = { ...reads };
		expect(await store.createGroup("Work")).toBe(false);
		expect(store.getState().notice).toEqual({ kind: "overridden" });
		expect(store.getState().groupNameProblem).toBeNull();
		store.dismissNotice();
		await store.placeRepository(TIMBER, null);
		expect(store.getState().notice).toEqual({ kind: "overridden" });
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);
		expect(store.getState().repositoryGroups).toEqual({ groups: [], membership: {} });
		expect(reads).toEqual(before);
	});

	test("a refusal the engine answers puts back the groups last saved, and says why", async () => {
		let answer: RepositoryGroupsResult | null = null;
		const { store } = await groupedStore(mock => ({
			moveRepositoryGroup: (id, parent, before) => answer ? Promise.resolve(answer) : mock.moveRepositoryGroup(id, parent, before),
			createRepositoryGroup: (name, repository, parent) => answer ? Promise.resolve(answer) : mock.createRepositoryGroup(name, repository, parent),
		}));
		await store.createGroup("Work");
		await store.createGroup("Personal");
		const saved = structuredClone(store.getState().repositoryGroups);
		for (const refusal of [{ outcome: "inside-itself" as const }, { outcome: "too-deep" as const }]) {
			answer = refusal;
			await store.moveGroup("group-2", "group-1", null);
			expect(store.getState().notice).toEqual({ kind: "group-refused", reason: refusal.outcome });
			expect(store.getState().repositoryGroups).toEqual(saved);
		}
		// A move has no name field, so a taken name is said in the notice, not under a field.
		answer = { outcome: "name-taken", name: "Personal" };
		await store.moveGroup("group-2", "group-1", null);
		expect(store.getState().notice).toEqual({ kind: "group-refused", reason: "name-taken", name: "Personal" });
		expect(store.getState().groupNameProblem).toBeNull();
		expect(store.getState().repositoryGroups).toEqual(saved);
		// A subgroup made where the engine says it is too deep.
		answer = { outcome: "too-deep" };
		store.dismissNotice();
		expect(await store.createGroup("Deep", undefined, "group-1")).toBe(false);
		expect(store.getState().notice).toEqual({ kind: "group-refused", reason: "too-deep" });
		expect(store.getState().repositoryGroups).toEqual(saved);
	});

	test("a save that fails puts back the groups and the order last saved, and says why", async () => {
		let failing = false;
		const { store, reads } = await groupedStore(mock => ({
			placeRepository: (path, group, order) => failing ? Promise.resolve({ outcome: "failed", message: "read-only file system" }) : mock.placeRepository(path, group, order),
			moveRepositoryGroup: (id, parent, before) => failing ? Promise.reject(new Error("bridge closed")) : mock.moveRepositoryGroup(id, parent, before),
		}));
		await store.createGroup("Work", TIMBER);
		await store.createGroup("Personal");
		const saved = structuredClone(store.getState().repositoryGroups);
		const order = paths(store);
		const before = { ...reads };
		failing = true;

		await store.placeRepository(TIMBER, null);
		expect(store.getState().notice).toEqual({ kind: "failed", action: "group", message: "read-only file system" });
		expect(store.getState().repositoryGroups).toEqual(saved);
		expect(paths(store)).toEqual(order);

		await store.moveGroup("group-2", null, "group-1");
		expect(store.getState().notice).toEqual({ kind: "failed", action: "group", message: "bridge closed" });
		expect(store.getState().repositoryGroups).toEqual(saved);
		expect(reads).toEqual(before);
	});

	test("folding a group saves the layout, and deleting the group forgets it without another save", async () => {
		const { store, layouts } = await groupedStore();
		await store.createGroup("Work");
		store.toggleRepositoryGroup("group-1");
		await settle();
		expect(store.getState().layout.collapsedGroups).toEqual(["group-1"]);
		expect(layouts.map(layout => layout.collapsedGroups)).toEqual([["group-1"]]);
		await store.deleteGroup("group-1");
		expect(store.getState().layout.collapsedGroups).toEqual([]);
		await settle();
		expect(layouts).toHaveLength(1);
		store.toggleRepositoryGroup("gone");
		store.toggleRepositoryGroup("gone");
		await settle();
		await settle();
		expect(store.getState().layout.collapsedGroups).toEqual([]);
	});

	test("an action on a group deleted meanwhile changes nothing and is safe to ask again", async () => {
		const { store } = await groupedStore();
		await store.createGroup("Work");
		await store.deleteGroup("group-1");
		expect(await store.renameGroup("group-1", "Job")).toBe(true);
		await store.deleteGroup("group-1");
		await store.placeRepository(TIMBER, "group-1");
		expect(store.getState().repositoryGroups).toEqual({ groups: [], membership: {} });
		expect(store.getState().notice).toBeNull();
	});
});

describe("moving a worktree inside its repository", () => {
	const worktreePaths = (store: ReturnType<typeof createAppStore>, repository = TIMBER) =>
		store.getState().repositories.find(candidate => candidate.path === repository)!.worktrees.map(worktree => worktree.path);
	const first = sampleRepositories[0]!.worktrees.map(worktree => worktree.path);

	test("shows the move at once, saves the whole order of that repository, and leaves the others alone", async () => {
		const { store, worktreeReorders } = await loadedStore();
		const others = worktreePaths(store, API_SERVER);
		const moving = store.moveWorktree(TIMBER, first[0]!, null);
		expect(worktreePaths(store)).toEqual([...first.slice(1), first[0]!]);
		await settle();
		expect(worktreeReorders.map(pending => [pending.path, pending.order])).toEqual([[TIMBER, [...first.slice(1), first[0]!]]]);
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await moving;
		expect(worktreePaths(store)).toEqual([...first.slice(1), first[0]!]);
		expect(worktreePaths(store, API_SERVER)).toEqual(others);
	});

	test("a move to where it already is, or of a worktree the repository does not list, asks nothing", async () => {
		const { store, worktreeReorders } = await loadedStore();
		await store.moveWorktree(TIMBER, first[0]!, first[1]!);
		await store.moveWorktree(TIMBER, first[0]!, first[0]!);
		await store.moveWorktree(TIMBER, "/work/never-listed", null);
		await store.moveWorktree(TIMBER, first[0]!, "/work/never-listed");
		await store.moveWorktree("/work/never-listed", first[0]!, null);
		await store.stepWorktree(TIMBER, first[0]!, -1);
		await store.stepWorktree(TIMBER, first[first.length - 1]!, 1);
		expect(worktreeReorders).toEqual([]);
		expect(worktreePaths(store)).toEqual(first);
	});

	test("steps one place up or down", async () => {
		const { store, worktreeReorders } = await loadedStore();
		const stepping = store.stepWorktree(TIMBER, first[0]!, 1);
		expect(worktreePaths(store).slice(0, 2)).toEqual([first[1]!, first[0]!]);
		await settle();
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await stepping;
		const back = store.stepWorktree(TIMBER, first[0]!, -1);
		expect(worktreePaths(store)).toEqual(first);
		await settle();
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await back;
	});

	test("a list or a repository read while the save runs keeps the new order", async () => {
		const { store, worktreeReorders, lists, loads } = await loadedStore();
		const moving = store.moveWorktree(TIMBER, first[0]!, null);
		await settle();
		const refreshing = store.refresh();
		await settle();
		lists.shift()!.resolve(structuredClone(sampleRepositories));
		await refreshing;
		expect(worktreePaths(store)).toEqual([...first.slice(1), first[0]!]);
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await moving;
		expect(loads).toEqual([]);
	});

	test("a single read of the repository while the save runs keeps the new order", async () => {
		const { store, worktreeReorders, loads } = await loadedStore();
		const moving = store.moveWorktree(TIMBER, first[0]!, null);
		await settle();
		const reading = store.reloadRepository(TIMBER);
		await settle();
		loads.shift()!.resolve(structuredClone(sampleRepositories[0]!));
		await reading;
		expect(worktreePaths(store)).toEqual([...first.slice(1), first[0]!]);
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await moving;
	});

	test("a save that fails puts the saved order back and says why", async () => {
		const { store, worktreeReorders, loads } = await loadedStore();
		const moving = store.moveWorktree(TIMBER, first[0]!, null);
		await settle();
		worktreeReorders.shift()!.resolve({ outcome: "failed", message: "Could not save settings to /x." });
		await settle();
		expect(store.getState().notice).toEqual({ kind: "failed", action: "reorder", message: "Could not save settings to /x." });
		// The repository is read again, so it shows what is saved.
		expect(loads.map(pending => pending.path)).toEqual([TIMBER]);
		loads.shift()!.resolve(structuredClone(sampleRepositories[0]!));
		await moving;
		await settle();
		expect(worktreePaths(store)).toEqual(first);
	});
});

describe("a sidebar state heard from the engine (issue 913)", () => {
	const paths = (store: ReturnType<typeof createAppStore>) => store.getState().repositories.map(repository => repository.path);
	const worktreePaths = (store: ReturnType<typeof createAppStore>, repository = TIMBER) =>
		store.getState().repositories.find(candidate => candidate.path === repository)!.worktrees.map(worktree => worktree.path);
	const first = sampleRepositories[0]!.worktrees.map(worktree => worktree.path);
	const reversed = [...first].reverse();
	const WORK: RepositoryGroups = { groups: [{ id: "group-1", name: "Work" }], membership: { [API_SERVER]: "group-1" } };
	const OTHER: RepositoryGroups = { groups: [{ id: "group-2", name: "Home" }], membership: { [TIMBER]: "group-2" } };
	const stateOf = (change: Partial<SidebarState>): SidebarState => ({
		repositories: [TIMBER, API_SERVER], worktreeOrders: {}, groups: { groups: [], membership: {} }, sidebarTags: emptySidebarTags(), tags: [], mergedName: "purple", rowArrangement: { groupByTag: true, sort: "my-order" }, ...change,
	});

	test("changes the list order, a repository's worktree order, and the groups at once", async () => {
		const { store, hear } = await loadedStore();
		hear(stateOf({ repositories: [API_SERVER, TIMBER], worktreeOrders: { [TIMBER]: reversed }, groups: WORK }));
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		expect(worktreePaths(store)).toEqual(reversed);
		expect(store.getState().repositoryGroups).toEqual(WORK);
	});

	test("never drops or adds a repository, and leaves a worktree order that is absent alone", async () => {
		const { store, hear, lists } = await loadedStore();
		const others = worktreePaths(store, API_SERVER);
		// A state with other repositories has the list read again (issue 914), and only that read adds or drops one.
		const readAgain = async () => {
			lists.shift()!.resolve(structuredClone(sampleRepositories));
			await settle();
		};
		hear(stateOf({ repositories: ["/work/never-listed", API_SERVER] }));
		await readAgain();
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		hear(stateOf({ repositories: [], worktreeOrders: { "/work/never-listed": ["/x"] } }));
		await readAgain();
		expect(paths(store).sort()).toEqual([API_SERVER, TIMBER].sort());
		expect(worktreePaths(store, API_SERVER)).toEqual(others);
	});

	test("a state that changes nothing does not redraw", async () => {
		const { store, hear } = await loadedStore();
		hear(stateOf({ groups: WORK }));
		const before = store.getState().repositories;
		const groups = store.getState().repositoryGroups;
		hear(stateOf({ groups: structuredClone(WORK) }));
		expect(store.getState().repositories).toBe(before);
		expect(store.getState().repositoryGroups).toBe(groups);
	});

	const without = (path: string) => structuredClone(sampleRepositories).filter(repository => repository.path !== path);

	test("a repository removed here stays in its place and its group until the list is read without it (issue 914)", async () => {
		const { store, hear, removes, lists } = await loadedStore();
		const HOME: RepositoryGroups = { groups: OTHER.groups, membership: {} };
		hear(stateOf({ groups: OTHER }));
		const removing = store.removeRepository(TIMBER);
		await settle();
		// The save tells the state without it before the removal answers.
		hear(stateOf({ repositories: [API_SERVER], groups: HOME }));
		await settle();
		expect([paths(store), store.getState().repositoryGroups]).toEqual([[TIMBER, API_SERVER], OTHER]);
		expect(lists).toHaveLength(0);
		removes.shift()!.resolve({ outcome: "removed" });
		await settle();
		expect([paths(store), store.getState().repositoryGroups]).toEqual([[TIMBER, API_SERVER], OTHER]);
		lists.shift()!.resolve(without(TIMBER));
		await removing;
		expect([paths(store), store.getState().repositoryGroups]).toEqual([[API_SERVER], HOME]);
		expect(lists).toHaveLength(0);
	});

	test("what is heard while a removal here fails is shown once it failed (issue 914)", async () => {
		const { store, hear, removes } = await loadedStore();
		const removing = store.removeRepository(TIMBER);
		await settle();
		hear(stateOf({ repositories: [API_SERVER, TIMBER], groups: WORK }));
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);
		removes.shift()!.resolve({ outcome: "failed", message: "No disk." });
		await removing;
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		expect(store.getState().repositoryGroups).toEqual(WORK);
	});

	test("a repository a phone removed stays in its place, folded and in its group, until the list is read without it (issue 914)", async () => {
		const { store, hear, lists } = await loadedStore();
		const HOME: RepositoryGroups = { groups: OTHER.groups, membership: {} };
		hear(stateOf({ groups: OTHER }));
		store.toggleGroup(TIMBER);
		hear(stateOf({ repositories: [API_SERVER], groups: HOME }));
		await settle();
		expect([paths(store), store.getState().repositoryGroups]).toEqual([[TIMBER, API_SERVER], OTHER]);
		expect(store.getState().layout.collapsed).toContain(TIMBER);
		lists.shift()!.resolve(without(TIMBER));
		await settle();
		expect([paths(store), store.getState().repositoryGroups]).toEqual([[API_SERVER], HOME]);
		expect(store.getState().layout.collapsed).not.toContain(TIMBER);
		expect(store.getState().toasts).toEqual([]);
		expect(lists).toHaveLength(0);
	});

	test("is held while a move of the list is unsaved, and shown once it is saved", async () => {
		const { store, hear, reorders } = await loadedStore();
		const moving = store.moveRepository(API_SERVER, 0);
		await settle();
		hear(stateOf({ repositories: [TIMBER, API_SERVER], groups: WORK }));
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		expect(store.getState().repositoryGroups.groups).toEqual([]);
		reorders.shift()!.resolve({ outcome: "saved" });
		await moving;
		expect(paths(store)).toEqual([TIMBER, API_SERVER]);
		expect(store.getState().repositoryGroups).toEqual(WORK);
	});

	test("is held while a move of a worktree is unsaved, and shown once it is saved", async () => {
		const { store, hear, worktreeReorders } = await loadedStore();
		const moving = store.moveWorktree(TIMBER, first[0]!, null);
		await settle();
		hear(stateOf({ worktreeOrders: { [TIMBER]: reversed } }));
		expect(worktreePaths(store)).toEqual([...first.slice(1), first[0]!]);
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await moving;
		expect(worktreePaths(store)).toEqual(reversed);
	});

	test("is shown after a move made here that was not saved, whether the engine refused it or never answered", async () => {
		for (const answer of ["refused", "silent"]) {
			const { store, hear, reorders, lists } = await loadedStore();
			const moving = store.moveRepository(API_SERVER, 0);
			await settle();
			hear(stateOf({ worktreeOrders: { [TIMBER]: reversed }, groups: WORK }));
			expect(worktreePaths(store)).toEqual(first);
			if (answer === "refused") reorders.shift()!.resolve({ outcome: "failed", message: "No disk." });
			else reorders.shift()!.reject(new Error("No answer in time."));
			await settle();
			// The list is read again, so it shows the order that is saved, and then the heard state is shown too.
			lists.shift()!.resolve(structuredClone(sampleRepositories));
			await moving;
			expect(paths(store)).toEqual([TIMBER, API_SERVER]);
			expect(worktreePaths(store)).toEqual(reversed);
			expect(store.getState().repositoryGroups).toEqual(WORK);
		}
	});

	test("a move made here while one from a phone arrives ends with both, once this window's own is saved", async () => {
		const { store, hear, worktreeReorders } = await loadedStore();
		const moving = store.moveWorktree(TIMBER, first[0]!, null);
		await settle();
		const own = [...first.slice(1), first[0]!];
		// The phone's move of a repository and into a group was saved first, and is told without the move made here.
		hear(stateOf({ repositories: [API_SERVER, TIMBER], worktreeOrders: { [TIMBER]: first }, groups: WORK }));
		expect(worktreePaths(store)).toEqual(own);
		// Then the move made here is saved over the same list, which tells the two before it answers.
		hear(stateOf({ repositories: [API_SERVER, TIMBER], worktreeOrders: { [TIMBER]: own }, groups: WORK }));
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await moving;
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		expect(worktreePaths(store)).toEqual(own);
		expect(store.getState().repositoryGroups).toEqual(WORK);
	});

	test("is held while a change of the groups is unsaved, and shown once it is saved", async () => {
		const manual = manualEngine();
		let answer: (result: RepositoryGroupsResult) => void = () => {};
		const store = createAppStore({ ...manual.engine, createRepositoryGroup: () => new Promise(resolve => { answer = resolve; }) });
		store.start();
		await settle();
		manual.lists.shift()!.resolve(structuredClone(sampleRepositories));
		await settle();
		const creating = store.createGroup("Work");
		await settle();
		manual.hear(stateOf({ groups: OTHER }));
		expect(store.getState().repositoryGroups).toEqual({ groups: [], membership: {} });
		answer({ outcome: "saved", groups: WORK });
		await creating;
		expect(store.getState().repositoryGroups).toEqual(OTHER);
	});

	test("a failed change of the groups after a heard state puts back the heard groups", async () => {
		const manual = manualEngine();
		const store = createAppStore({ ...manual.engine, createRepositoryGroup: async () => ({ outcome: "failed", message: "No disk." }) });
		store.start();
		await settle();
		manual.lists.shift()!.resolve(structuredClone(sampleRepositories));
		await settle();
		manual.hear(stateOf({ groups: OTHER }));
		expect(store.getState().repositoryGroups).toEqual(OTHER);
		expect(await store.createGroup("Work")).toBe(false);
		expect(store.getState().repositoryGroups).toEqual(OTHER);
	});

	test("a failed change of the groups while a state is heard ends on the heard groups", async () => {
		const manual = manualEngine();
		let answer: (result: RepositoryGroupsResult) => void = () => {};
		const store = createAppStore({ ...manual.engine, createRepositoryGroup: () => new Promise(resolve => { answer = resolve; }) });
		store.start();
		await settle();
		manual.lists.shift()!.resolve(structuredClone(sampleRepositories));
		await settle();
		const creating = store.createGroup("Work");
		await settle();
		manual.hear(stateOf({ groups: OTHER }));
		answer({ outcome: "failed", message: "No disk." });
		await creating;
		expect(store.getState().repositoryGroups).toEqual(OTHER);
		expect(store.getState().notice).toEqual({ kind: "failed", action: "group", message: "No disk." });
	});

	test("a whole read asked before the state was heard does not put the old order back", async () => {
		const { store, hear, lists } = await loadedStore();
		const refreshing = store.refresh();
		await settle();
		hear(stateOf({ repositories: [API_SERVER, TIMBER], worktreeOrders: { [TIMBER]: reversed }, groups: WORK }));
		lists.shift()!.resolve(structuredClone(sampleRepositories));
		await refreshing;
		expect(paths(store)).toEqual([API_SERVER, TIMBER]);
		expect(worktreePaths(store)).toEqual(reversed);
		expect(store.getState().repositoryGroups).toEqual(WORK);
	});

	test("a single reload asked before the state was heard does not put the old order back", async () => {
		const { store, hear, loads } = await loadedStore();
		const reading = store.reloadRepository(TIMBER);
		await settle();
		hear(stateOf({ worktreeOrders: { [TIMBER]: reversed } }));
		loads.shift()!.resolve(structuredClone(sampleRepositories[0]!));
		await reading;
		expect(worktreePaths(store)).toEqual(reversed);
	});
});

describe("pinned worktrees and the sidebar's filters (issue 848)", () => {
	const first = sampleRepositories[0]!.worktrees.map(worktree => worktree.path);
	const topOf = (store: ReturnType<typeof createAppStore>) => {
		const state = store.getState();
		return nestedRowsOf(state, state.repositories.find(repository => repository.path === TIMBER)!).top.map(worktree => worktree.path);
	};

	test("a pinned row sits first, the pinned ones in their saved order, and unpinning puts it back", async () => {
		const { store } = await loadedStore();
		store.setPinned(TIMBER, first[3]!, true);
		store.setPinned(TIMBER, first[2]!, true);
		expect(store.getState().layout.pinnedWorktrees).toEqual({ [TIMBER]: [first[3]!, first[2]!] });
		expect(topOf(store)).toEqual([first[2]!, first[3]!, first[0]!, first[1]!]);
		store.setPinned(TIMBER, first[2]!, false);
		store.setPinned(TIMBER, first[3]!, false);
		expect(store.getState().layout.pinnedWorktrees).toEqual({});
		expect(topOf(store)).toEqual(first);
	});

	test("a pinned row moves only among the pinned ones, and only those change places in the saved order", async () => {
		const { store, worktreeReorders } = await loadedStore();
		store.setPinned(TIMBER, first[2]!, true);
		store.setPinned(TIMBER, first[3]!, true);
		// To the end of the pinned block: before the first row that is not pinned.
		const moving = store.moveWorktree(TIMBER, first[2]!, null);
		expect(topOf(store)).toEqual([first[3]!, first[2]!, first[0]!, first[1]!]);
		await settle();
		expect(worktreeReorders.map(pending => pending.order)).toEqual([[first[0]!, first[1]!, first[3]!, first[2]!]]);
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await moving;
		// Into the other block, or past either edge of its own, nothing moves.
		await store.moveWorktree(TIMBER, first[0]!, first[2]!);
		await store.stepWorktree(TIMBER, first[0]!, -1);
		await store.stepWorktree(TIMBER, first[2]!, 1);
		expect(worktreeReorders).toEqual([]);
		expect(topOf(store)).toEqual([first[3]!, first[2]!, first[0]!, first[1]!]);
	});

	test("a row that is not pinned goes to the end of its own block", async () => {
		const { store, worktreeReorders } = await loadedStore();
		store.setPinned(TIMBER, first[3]!, true);
		const moving = store.moveWorktree(TIMBER, first[0]!, null);
		expect(topOf(store)).toEqual([first[3]!, first[1]!, first[2]!, first[0]!]);
		await settle();
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await moving;
	});

	test("a drag in a tag group leaves the rows of other tags where the saved order has them (issue 1635)", async () => {
		const { store, worktreeReorders, hear } = await loadedStore();
		hear({ repositories: [TIMBER, API_SERVER], worktreeOrders: {}, groups: { groups: [], membership: {} }, sidebarTags: { ...emptySidebarTags(), worktrees: { [TIMBER]: { [first[1]!]: "review" } } }, tags: [...DEFAULT_TAGS], mergedName: "purple", rowArrangement: { groupByTag: true, sort: "my-order" } });
		const moving = store.moveWorktree(TIMBER, first[3]!, first[0]!);
		await settle();
		const saved = [first[3]!, first[1]!, first[0]!, first[2]!];
		expect(worktreeReorders.map(pending => pending.order)).toEqual([saved]);
		worktreeReorders.shift()!.resolve({ outcome: "saved" });
		await moving;
		await store.setRowArrangement({ groupByTag: false });
		expect(topOf(store)).toEqual(saved);
	});

	test("sorted rows are not moved, the selection stays, and My order brings the dragged one back (issue 1635)", async () => {
		const { store, worktreeReorders } = await loadedStore();
		const selected = store.getState().selection;
		await store.setRowArrangement({ sort: "name" });
		expect(store.getState().preferences.worktreeSort).toBe("name");
		expect(topOf(store)).not.toEqual(first);
		const sorted = topOf(store);
		await store.moveWorktree(TIMBER, sorted[0]!, null);
		await store.stepWorktree(TIMBER, sorted[0]!, 1);
		expect(worktreeReorders).toEqual([]);
		expect(store.getState().selection).toEqual(selected);
		await store.setRowArrangement({ sort: "my-order" });
		expect(topOf(store)).toEqual(first);
	});

	test("a removed worktree drops its pin, and a repository Timber could not read keeps its pins", async () => {
		const { store, lists } = await loadedStore();
		store.setPinned(TIMBER, first[1]!, true);
		store.setPinned(TIMBER, first[2]!, true);
		const failed = structuredClone(sampleRepositories);
		failed[0] = { ...failed[0]!, failure: "timber list failed", worktrees: [] };
		void store.refresh();
		await settle();
		lists.shift()!.resolve(failed);
		await settle();
		expect(store.getState().layout.pinnedWorktrees).toEqual({ [TIMBER]: [first[1]!, first[2]!] });
		const removed = structuredClone(sampleRepositories);
		removed[0] = { ...removed[0]!, worktrees: removed[0]!.worktrees.filter(worktree => worktree.path !== first[1]) };
		void store.refresh();
		await settle();
		lists.shift()!.resolve(removed);
		await settle();
		expect(store.getState().layout.pinnedWorktrees).toEqual({ [TIMBER]: [first[2]!] });
	});

	test("the filters are set and cleared in the layout, and the shortcut's toggle flips Hide snoozed", async () => {
		const { store } = await loadedStore();
		store.setSidebarFilters({ hideSnoozed: false, hidePrimary: true, onlyFromTimber: false, onlyDetached: true, tags: [] });
		expect(store.getState().layout.sidebarFilters).toEqual({ hideSnoozed: false, hidePrimary: true, onlyFromTimber: false, onlyDetached: true, tags: [] });
		store.toggleSnoozedFilter();
		expect(store.getState().layout.sidebarFilters.hideSnoozed).toBe(true);
		store.toggleSnoozedFilter();
		expect(store.getState().layout.sidebarFilters.hideSnoozed).toBe(false);
	});
});
