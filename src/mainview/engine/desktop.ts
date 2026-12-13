import type { SessionsSlept } from "../../shared/sleep";
import type { WorktreeHandoff } from "../../shared/handoff";
import { Electroview } from "electrobun/view";
import type { Engine } from "../../shared/engine";
import type { AppUpdateState } from "../../shared/app-update";
import type { RepositoryFetch } from "../../shared/git-fetch";
import type { PairedPhone, PhoneBridgeStatus } from "../../shared/phone/settings";
import type { AppRPC } from "../../shared/rpc";
import type { SidebarState } from "../../shared/sidebar-state";
import type { SlackActivity } from "../../shared/slack";
import type { SlackCall } from "../../shared/slack-events";
import type { QuitRequest, TerminalChange, TerminalOutput } from "../../shared/terminal";
import type { WorktreeFolderChange } from "../../shared/worktree-folders";

/** A set of listeners, and the function that adds one and returns how to take it away. */
function listeners<Value>() {
	const all = new Set<(value: Value) => void>();
	return {
		call: (value: Value) => {
			for (const listener of [...all]) listener(value);
		},
		size: () => all.size,
		add: (listener: (value: Value) => void) => {
			all.add(listener);
			return () => void all.delete(listener);
		},
	};
}

/** The real engine: every call crosses the typed bridge to the Bun main process. */
export function createDesktopEngine(): Engine {
	const changes = listeners<string>();
	const terminalOutput = listeners<TerminalOutput>();
	const terminalChanges = listeners<TerminalChange>();
	const quitRequests = listeners<QuitRequest>();
	const sleeps = listeners<SessionsSlept>();
	const fetches = listeners<RepositoryFetch>();
	const sidebarChanges = listeners<SidebarState>();
	const pullRequestChanges = listeners<string>();
	const timberChanges = listeners<void>();
	const appUpdates = listeners<AppUpdateState>();
	const phoneChanges = listeners<PairedPhone[]>();
	const phoneStatusChanges = listeners<PhoneBridgeStatus>();
	const shownSessions = listeners<string>();
	const handoffs = listeners<WorktreeHandoff>();
	const reviewLinks = listeners<void>();
	const chopChanges = listeners<string>();
	const folderChanges = listeners<WorktreeFolderChange>();
	const slackCalls = listeners<SlackCall>();
	const slackActivities = listeners<SlackActivity>();
	const rpc = Electroview.defineRPC<AppRPC>({
		maxRequestTime: 15_000,
		handlers: {
			requests: {
				// The question shows only when the interface listens. Without it, nobody can be asked, and the app quits.
				askQuit: request => {
					if (quitRequests.size() === 0) return false;
					quitRequests.call(request);
					return true;
				},
			},
			messages: {
				repositoryChanged: ({ path }) => changes.call(path),
				chopsChanged: ({ repository }) => chopChanges.call(repository),
				worktreeFolderChanged: change => folderChanges.call(change),
				terminalOutput: output => terminalOutput.call(output),
				terminalChanged: change => terminalChanges.call(change),
				sessionsSlept: slept => sleeps.call(slept),
				showSession: ({ id }) => shownSessions.call(id),
				worktreeHandedOff: handoff => handoffs.call(handoff),
				fetchChanged: status => fetches.call(status),
				sidebarChanged: state => sidebarChanges.call(state),
				pullRequestsChanged: ({ repository }) => pullRequestChanges.call(repository),
				timberChanged: () => timberChanges.call(),
				reviewLinkArrived: () => reviewLinks.call(),
				appUpdateChanged: state => appUpdates.call(state),
				phonesChanged: ({ phones }) => phoneChanges.call(phones),
				phoneStatusChanged: status => phoneStatusChanges.call(status),
				slackCall: call => slackCalls.call(call),
				slackActivity: activity => slackActivities.call(activity),
			},
		},
	});
	new Electroview({ rpc });
	return {
		appInfo: () => rpc.request.appInfo({}),
		timberStatus: () => rpc.request.timberStatus({}),
		recheckTimber: () => rpc.request.recheckTimber({}),
		onTimberChanged: timberChanges.add,
		listRepositories: () => rpc.request.listRepositories({}),
		// The folder picker stays open for as long as the person likes.
		addRepository: () => rpc.request.addRepository({}, { maxRequestTime: Infinity }),
		removeRepository: path => rpc.request.removeRepository({ path }),
		reorderRepositories: order => rpc.request.reorderRepositories({ order }),
		reorderWorktrees: (repository, order) => rpc.request.reorderWorktrees({ repository, order }),
		listRepositoryGroups: () => rpc.request.listRepositoryGroups({}),
		createRepositoryGroup: (name, repository, parent) => rpc.request.createRepositoryGroup({ name, repository: repository ?? null, parent: parent ?? null }),
		renameRepositoryGroup: (id, name) => rpc.request.renameRepositoryGroup({ id, name }),
		deleteRepositoryGroup: id => rpc.request.deleteRepositoryGroup({ id }),
		moveRepositoryGroup: (id, parent, before) => rpc.request.moveRepositoryGroup({ id, parent, before }),
		placeRepository: (path, group, order) => rpc.request.placeRepository({ path, group, order: order ?? null }),
		listRepositoryAgents: () => rpc.request.listRepositoryAgents({}),
		listSidebarIcons: () => rpc.request.listSidebarIcons({}),
		readRemoteIconSource: path => rpc.request.readRemoteIconSource({ path }),
		listRemotes: path => rpc.request.listRemotes({ path }),
		takeReviewLink: () => rpc.request.takeReviewLink({}),
		onReviewLinkArrived: reviewLinks.add,
		// The file picker stays open for as long as the person likes.
		setSidebarIcon: (target, choice) => rpc.request.setSidebarIcon({ target, choice }, { maxRequestTime: Infinity }),
		listSidebarTags: () => rpc.request.listSidebarTags({}),
		listTags: () => rpc.request.listTags({}),
		readPullSetting: () => rpc.request.readPullSetting({}),
		readShowIgnoredFiles: () => rpc.request.readShowIgnoredFiles({}),
		setWorktreeTag: request => rpc.request.setWorktreeTag(request),
		setHeaderColor: (target, color) => rpc.request.setHeaderColor({ target, color }),
		listPortAddresses: () => rpc.request.listPortAddresses({}),
		setPortAddress: (repository, template) => rpc.request.setPortAddress({ repository, template }),
		loadRepository: path => rpc.request.loadRepository({ path }),
		listBranches: repository => rpc.request.listBranches({ repository }),
		// Setup scripts take as long as they take.
		newWorktree: request => rpc.request.newWorktree(request, { maxRequestTime: Infinity }),
		openWorktree: request => rpc.request.openWorktree(request, { maxRequestTime: Infinity }),
		// A fetch and Git hooks take as long as they take.
		rebaseWorktree: request => rpc.request.rebaseWorktree(request, { maxRequestTime: Infinity }),
		// A fetch, a fast-forward, and Git hooks take as long as they take.
		runSyncAction: request => rpc.request.runSyncAction(request, { maxRequestTime: Infinity }),
		setWorktreeBase: request => rpc.request.setWorktreeBase(request, { maxRequestTime: Infinity }),
		// A push and GitHub take as long as they take. Timber stops each GitHub request after ten seconds.
		createPullRequest: request => rpc.request.createPullRequest(request, { maxRequestTime: Infinity }),
		readHeadSubject: request => rpc.request.readHeadSubject(request),
		// The main process reads the list first, and stops a stuck preview after 30 seconds.
		previewDone: request => rpc.request.previewDone(request, { maxRequestTime: 60_000 }),
		// Scripts that run before deletion take as long as they take.
		applyDone: request => rpc.request.applyDone(request, { maxRequestTime: Infinity }),
		onRepositoryChanged: changes.add,
		attend: attention => rpc.send.attend(attention),
		windowReady: () => rpc.send.windowReady({}),
		reportUnsavedFiles: count => rpc.send.unsavedFiles({ count }),
		fetchStatuses: () => rpc.request.fetchStatuses({}),
		// A large fetch takes as long as it takes; the main process stops one after ten minutes.
		fetchNow: repository => rpc.request.fetchNow({ repository }, { maxRequestTime: Infinity }),
		onFetchChanged: fetches.add,
		onSidebarChanged: sidebarChanges.add,
		onPullRequestsChanged: pullRequestChanges.add,
		forcePushSeen: seen => rpc.send.forcePushSeen(seen),
		reviewSeen: seen => rpc.send.reviewSeen(seen),
		loadLayout: () => rpc.request.loadLayout({}),
		saveLayout: layout => rpc.request.saveLayout({ layout }),
		loadPreferences: () => rpc.request.loadPreferences({}),
		savePreferences: (change, repositoryAgents) => rpc.request.savePreferences({ change, repositoryAgents: repositoryAgents ?? null }),
		locateAgents: () => rpc.request.locateAgents({}),
		listStartableAgents: () => rpc.request.listStartableAgents({}),
		readSetupWait: repository => rpc.request.readSetupWait({ repository }),
		// The main process gives each status command a few seconds; this leaves it time to end them.
		agentSignIns: () => rpc.request.agentSignIns({}, { maxRequestTime: 30_000 }),
		// Each client may take 20 seconds, after its status command.
		agentUsage: (request = {}) => rpc.request.agentUsage(request, { maxRequestTime: 60_000 }),
		useUsageReset: request => rpc.request.useUsageReset(request, { maxRequestTime: 60_000 }),
		agentUsageKeys: () => rpc.request.agentUsageKeys({}),
		setAgentUsageKey: request => rpc.request.setAgentUsageKey(request),
		statusHooks: () => rpc.request.statusHooks({}),
		installStatusHook: request => rpc.request.installStatusHook(request),
		removeStatusHook: request => rpc.request.removeStatusHook(request),
		// Timber runs once per Claude Code Config folder, one after another, each allowed 30 seconds (issue 776).
		agentSkill: () => rpc.request.agentSkill({}, { maxRequestTime: 120_000 }),
		changeAgentSkill: action => rpc.request.changeAgentSkill({ action }, { maxRequestTime: 240_000 }),
		// Both wait for the person to pick in a file dialog.
		exportTheme: theme => rpc.request.exportTheme({ theme }, { maxRequestTime: Infinity }),
		importTheme: () => rpc.request.importTheme({}, { maxRequestTime: Infinity }),
		// The person may take their time in the file dialog.
		chooseSoundFile: () => rpc.request.chooseSoundFile({}, { maxRequestTime: Infinity }),
		playSound: choice => rpc.request.playSound({ choice }),
		// The main process reads the list first, and waits a moment to hear whether the editor stopped right away.
		openInEditor: request => rpc.request.openInEditor(request, { maxRequestTime: 60_000 }),
		showInFileManager: request => rpc.request.showInFileManager(request, { maxRequestTime: 60_000 }),
		// The main process stops a stuck read after 30 seconds.
		readTimberSettings: request => rpc.request.readTimberSettings(request, { maxRequestTime: 60_000 }),
		// Timber may wait on its lock, so a save takes as long as it takes.
		saveTimberSettings: request => rpc.request.saveTimberSettings(request, { maxRequestTime: Infinity }),
		// The main process stops a stuck check after 30 seconds.
		checkTimberConnection: request => rpc.request.checkTimberConnection(request, { maxRequestTime: 60_000 }),
		listWorkflows: repository => rpc.request.listWorkflows({ repository }),
		// The main process stops Timber after 30 seconds and Git after 10.
		readIssueTrackers: repository => rpc.request.readIssueTrackers({ repository }, { maxRequestTime: 60_000 }),
		// The main process stops a stuck read after 30 seconds.
		readPullRequests: repository => rpc.request.readPullRequests({ repository }, { maxRequestTime: 60_000 }),
		readPullRequestComments: request => rpc.request.readPullRequestComments(request, { maxRequestTime: 60_000 }),
		readIssue: request => rpc.request.readIssue(request, { maxRequestTime: 60_000 }),
		// The main process stops a stuck read after 30 seconds.
		readReviewers: request => rpc.request.readReviewers(request, { maxRequestTime: 60_000 }),
		listReviews: request => rpc.request.listReviews(request, { maxRequestTime: 180_000 }),
		deleteReview: request => rpc.request.deleteReview(request, { maxRequestTime: 180_000 }),
		// The main process stops a read after 30 seconds, and a decision or a sync after five minutes.
		readReview: request => rpc.request.readReview(request, { maxRequestTime: 60_000 }),
		decideReview: request => rpc.request.decideReview(request, { maxRequestTime: 6 * 60_000 }),
		syncReview: request => rpc.request.syncReview(request, { maxRequestTime: 6 * 60_000 }),
		readReviewRound: request => rpc.request.readReviewRound(request, { maxRequestTime: 60_000 }),
		readReviewShot: request => rpc.request.readReviewShot(request, { maxRequestTime: 60_000 }),
		searchIssues: request => rpc.request.searchIssues(request, { maxRequestTime: 60_000 }),
		listIssues: request => rpc.request.listIssues(request, { maxRequestTime: 60_000 }),
		listBoardFilters: request => rpc.request.listBoardFilters(request, { maxRequestTime: 60_000 }),
		listSavedFilters: request => rpc.request.listSavedFilters(request, { maxRequestTime: 60_000 }),
		listIssuePeople: request => rpc.request.listIssuePeople(request, { maxRequestTime: 60_000 }),
		listMilestones: request => rpc.request.listMilestones(request, { maxRequestTime: 60_000 }),
		readIssueStatuses: request => rpc.request.readIssueStatuses(request, { maxRequestTime: 60_000 }),
		readMoveSupport: (repository, tracker) => rpc.request.readMoveSupport({ repository, tracker }, { maxRequestTime: 30_000 }),
		readIssueDetails: request => rpc.request.readIssueDetails(request, { maxRequestTime: 60_000 }),
		// The main process stops a stuck list after 30 seconds.
		readBackups: repository => rpc.request.readBackups({ repository }, { maxRequestTime: 60_000 }),
		// Copying every file back, and deleting, take as long as they take.
		restoreBackup: request => rpc.request.restoreBackup(request, { maxRequestTime: Infinity }),
		backupPausedRebase: request => rpc.request.backupPausedRebase(request, { maxRequestTime: Infinity }),
		deleteBackup: request => rpc.request.deleteBackup(request, { maxRequestTime: Infinity }),
		// The main process stops a stuck read after 30 seconds.
		listArenas: repository => rpc.request.listArenas({ repository }, { maxRequestTime: 60_000 }),
		// Never fails in the main process; a timeout here names no parent either.
		agentWorktreeParents: repository => rpc.request.agentWorktreeParents({ repository }, { maxRequestTime: 60_000 }).catch(() => ({})),
		listArenaPresets: repository => rpc.request.listArenaPresets({ repository }, { maxRequestTime: 60_000 }),
		listArenaTools: repository => rpc.request.listArenaTools({ repository }, { maxRequestTime: 60_000 }),
		listArenaModels: request => rpc.request.listArenaModels(request, { maxRequestTime: 60_000 }),
		inspectArena: request => rpc.request.inspectArena(request, { maxRequestTime: 60_000 }),
		// Creating every attempt's worktree and setup, and archiving and removing attempts, take as long as they take.
		newArena: request => rpc.request.newArena(request, { maxRequestTime: Infinity }),
		pickArena: request => rpc.request.pickArena(request, { maxRequestTime: Infinity }),
		// Each is longer than the main process waits for Timber (BOT_TIMEOUTS_MS in src/bun/bots.ts).
		listBots: repository => rpc.request.listBots({ repository }, { maxRequestTime: 60_000 }),
		checkBot: (repository, name, skip) => rpc.request.checkBot({ repository, name, skip }, { maxRequestTime: 90_000 }),
		// A take waits for the repository's turn, behind setup that takes as long as it takes.
		takeBot: (repository, name, key, options) => rpc.request.takeBot({ repository, name, key, ...(options === undefined ? {} : { options }) }, { maxRequestTime: Infinity }),
		verifyBot: (repository, name, worktree) => rpc.request.verifyBot({ repository, name, worktree }, { maxRequestTime: 360_000 }),
		updateIssue: (repository, key, update) => rpc.request.updateIssue({ repository, key, update }, { maxRequestTime: 90_000 }),
		// The main process waits up to 120 seconds for Timber (src/bun/issue-create.ts).
		createIssue: (repository, request) => rpc.request.createIssue({ repository, request }, { maxRequestTime: 150_000 }),
		newBot: (repository, template, name) => rpc.request.newBot({ repository, template, name }, { maxRequestTime: 60_000 }),
		approveBot: (repository, name, digest, workflowDigest) => rpc.request.approveBot({ repository, name, digest, workflowDigest }),
		setBotEnabled: (repository, name, on) => rpc.request.setBotEnabled({ repository, name, on }),
		botRecords: repository => rpc.request.botRecords({ repository }),
		retryBotKey: (repository, name, key) => rpc.request.retryBotKey({ repository, name, key }),
		// An agent starts as openTerminal's does, after the list is read with Timber.
		startBotAgent: request => rpc.request.startBotAgent(request, { maxRequestTime: 120_000 }),
		notifyBot: notice => rpc.request.notifyBot(notice),
		// `timber pr` waits for the repository's turn; a verify and an update after it each stay under their limits.
		openBotPullRequest: request => rpc.request.openBotPullRequest(request, { maxRequestTime: Infinity }),
		finishBot: request => rpc.request.finishBot(request, { maxRequestTime: 420_000 }),
		// Each chains a few Slack calls (15 seconds each at most) and Timber's bot list (30 seconds), and finish waits for the repository's turn.
		slackConnectStart: (repository, bot, config) => rpc.request.slackConnectStart(config === undefined ? { repository, bot } : { repository, bot, config }, { maxRequestTime: 120_000 }),
		slackConnectFinish: (repository, bot, botToken, appToken) => rpc.request.slackConnectFinish({ repository, bot, botToken, appToken }, { maxRequestTime: Infinity }),
		slackDisconnect: (repository, bot) => rpc.request.slackDisconnect({ repository, bot }),
		slackState: (repository, bot, app, owner) => rpc.request.slackState({ repository, bot, app, owner }, { maxRequestTime: 30_000 }),
		// Ten pages of members, 15 seconds each at most; adding callers lists the bots twice and waits for the repository's turn.
		slackMembers: (repository, bot) => rpc.request.slackMembers({ repository, bot }, { maxRequestTime: 180_000 }),
		slackAddCallers: (repository, bot, members) => rpc.request.slackAddCallers({ repository, bot, members: [...members] }, { maxRequestTime: Infinity }),
		onSlackCall: slackCalls.add,
		// A reply reads the thread first (up to 10 pages) and posts, 15 seconds each at most, one reply at a time per bot.
		slackReply: (repository, bot, thread, text) => rpc.request.slackReply({ repository, bot, thread, text }, { maxRequestTime: Infinity }),
		slackItems: repository => rpc.request.slackItems({ repository }),
		putSlackItem: (repository, item) => rpc.request.putSlackItem({ repository, item }),
		removeSlackItem: (repository, bot, key) => rpc.request.removeSlackItem({ repository, bot, key }),
		onSlackActivity: slackActivities.add,
		// The main process reads the list first, then Git, which it stops after 20 seconds.
		readFileChanges: request => rpc.request.readFileChanges(request, { maxRequestTime: 60_000 }),
		readFileDiff: request => rpc.request.readFileDiff(request, { maxRequestTime: 60_000 }),
		readChangedFile: request => rpc.request.readChangedFile(request, { maxRequestTime: 60_000 }),
		// The main process waits its turn in the repository, then stops Git after 20 seconds.
		stageFiles: request => rpc.request.stageFiles(request, { maxRequestTime: 120_000 }),
		unstageFiles: request => rpc.request.unstageFiles(request, { maxRequestTime: 120_000 }),
		discardFiles: request => rpc.request.discardFiles(request, { maxRequestTime: 120_000 }),
		// The main process waits its turn, then lets the hooks run for up to ten minutes before it stops Git.
		commitStaged: request => rpc.request.commitStaged(request, { maxRequestTime: 15 * 60_000 }),
		// The main process reads Git first, then lets the agent run for up to five minutes before it stops it.
		generateText: request => rpc.request.generateText(request, { maxRequestTime: 10 * 60_000 }),
		stopGenerating: id => rpc.request.stopGenerating({ id }, { maxRequestTime: 30_000 }),
		readWorktreeFile: request => rpc.request.readWorktreeFile(request, { maxRequestTime: 60_000 }),
		readFileOutside: request => rpc.request.readFileOutside(request, { maxRequestTime: 60_000 }),
		readFileStamp: request => rpc.request.readFileStamp(request, { maxRequestTime: 60_000 }),
		readImageFile: request => rpc.request.readImageFile(request, { maxRequestTime: 60_000 }),
		writeWorktreeFile: request => rpc.request.writeWorktreeFile(request, { maxRequestTime: 60_000 }),
		createWorktreeFile: request => rpc.request.createWorktreeFile(request, { maxRequestTime: 60_000 }),
		listWorktreeFolder: request => rpc.request.listWorktreeFolder(request, { maxRequestTime: 60_000 }),
		listWorktreeFiles: request => rpc.request.listWorktreeFiles(request, { maxRequestTime: 60_000 }),
		// Past the main process's own time limit for a search (TEXT_SEARCH_MILLISECONDS) and the reading of the list before it.
		searchWorktreeText: request => rpc.request.searchWorktreeText(request, { maxRequestTime: 60_000 }),
		// Past the main process's own time limit (LINE_BLAME_MILLISECONDS) and the reading of the list before it.
		blameLine: request => rpc.request.blameLine(request, { maxRequestTime: 60_000 }),
		stopWorktreeTextSearch: () => rpc.send.stopWorktreeTextSearch({}),
		watchWorktreeFolders: folders => rpc.send.watchWorktreeFolders({ folders }),
		onWorktreeFolderChanged: folderChanges.add,
		readPorts: request => rpc.request.readPorts(request, { maxRequestTime: 30_000 }),
		listChops: request => rpc.request.listChops(request, { maxRequestTime: 60_000 }),
		onChopsChanged: chopChanges.add,
		// The main process reads the chops and the list first.
		runChop: request => rpc.request.runChop(request, { maxRequestTime: 60_000 }),
		listTerminals: () => rpc.request.listTerminals({}),
		takeSavedSessions: () => rpc.request.takeSavedSessions({}),
		forgetSavedSessions: worktrees => rpc.request.forgetSavedSessions({ worktrees }),
		dropSavedSession: tag => rpc.request.dropSavedSession({ tag }),
		sleepable: sessions => rpc.request.sleepable({ sessions }),
		sleepSessions: request => rpc.request.sleepSessions(request),
		setSnoozed: (worktree, snoozed) => rpc.request.setSnoozed({ worktree, snoozed }),
		moveSavedSessions: (from, to) => rpc.request.moveSavedSessions({ from, to }),
		onSessionsSlept: sleeps.add,
		// The main process reads the list first.
		openTerminal: request => rpc.request.openTerminal(request, { maxRequestTime: 60_000 }),
		readTerminal: id => rpc.request.readTerminal({ id }),
		renameTerminal: (id, name) => rpc.request.renameTerminal({ id, name }),
		drawnTerminal: (id, seq) => rpc.send.terminalDrawn({ id, seq }),
		writeTerminal: (id, data) => rpc.send.writeTerminal({ id, data }),
		resizeTerminal: (id, cols, rows) => rpc.send.resizeTerminal({ id, cols, rows }),
		pasteTerminal: (id, text) => rpc.request.pasteTerminal({ id, text }),
		closeTerminal: id => rpc.request.closeTerminal({ id }),
		onTerminalOutput: terminalOutput.add,
		onTerminalChanged: terminalChanges.add,
		onShowSession: shownSessions.add,
		onWorktreeHandedOff: handoffs.add,
		onQuitRequested: quitRequests.add,
		// Ending every session can take a moment, and the app quits right after.
		confirmQuit: options => rpc.request.confirmQuit({ ...(options?.stopKept ? { stopKept: true } : {}) }, { maxRequestTime: 30_000 }),
		keptSessionsPlan: () => rpc.request.keptSessionsPlan({}),
		// Each session gets two seconds to end, all at once.
		stopKeptSessions: () => rpc.request.stopKeptSessions({}, { maxRequestTime: 30_000 }),
		writeClipboard: text => rpc.request.writeClipboard({ text }),
		readClipboard: () => rpc.request.readClipboard({}),
		openLink: url => rpc.request.openLink({ url }),
		uninstallPlan: () => rpc.request.uninstallPlan({}),
		// The main process stops a stuck uninstaller after a minute.
		uninstall: request => rpc.request.uninstall(request, { maxRequestTime: 120_000 }),
		restartPlan: () => rpc.request.restartPlan({}),
		// Ending every session can take a moment, like confirmQuit, and the app quits right after.
		restart: () => rpc.request.restart({}, { maxRequestTime: 30_000 }),
		appUpdate: () => rpc.request.appUpdate({}),
		checkForAppUpdate: () => rpc.request.checkForAppUpdate({}),
		onAppUpdateChanged: appUpdates.add,
		// Ending every session can take a moment, like restart, and the app quits right after.
		installAppUpdate: request => rpc.request.installAppUpdate(request, { maxRequestTime: 30_000 }),
		phoneBridgeStatus: () => rpc.request.phoneBridgeStatus({}),
		setPhoneBridge: request => rpc.request.setPhoneBridge(request),
		setPhoneNotify: request => rpc.request.setPhoneNotify(request),
		// The push service may take its 15 seconds to answer, longer than the default limit.
		testPhoneNotify: request => rpc.request.testPhoneNotify(request, { maxRequestTime: 30_000 }),
		newPhoneOffer: () => rpc.request.newPhoneOffer({}),
		listPhones: () => rpc.request.listPhones({}),
		revokePhone: request => rpc.request.revokePhone(request),
		onPhonesChanged: phoneChanges.add,
		onPhoneStatusChanged: phoneStatusChanges.add,
	};
}
