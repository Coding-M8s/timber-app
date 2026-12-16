// First, before Electrobun loads: chooses how WebKitGTK draws (see webkit-rendering.ts).
import { renderingAtStart } from "./webkit-rendering-setup";
import { existsSync, rmSync } from "node:fs";
import { homedir, hostname, networkInterfaces, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Electrobun, { BrowserView, BrowserWindow, Screen, Updater, Utils } from "electrobun/main";
import type { AgentSetting } from "../shared/agent";
import { APP_IDENTIFIER, APP_NAME, APP_VERSION } from "../shared/app-info";
import { type Attention, assumedAttention, openedSession } from "../shared/attention";
import { type ForcePushMarks, withForcePushes } from "../shared/git-fetch";
import type { RemoveRepositoryResult, Repository } from "../shared/model";
import type { BotList } from "../shared/bots";
import { type Preferences, defaultPreferences } from "../shared/preferences";
import { sameTimberChoice } from "../shared/timber-choice";
import { readSoundChoice } from "../shared/sound-setting";
import { waitingCount } from "../shared/session-status";
import type { AppRPC, BunHandlers } from "../shared/rpc";
import { availableThemes, themeStyleSheet } from "../shared/theme";
import { DEFAULT_WINDOW_FRAME, type WindowFrame, fitWindowFrame } from "../shared/window-frame";
import { repositoryChanges } from "./changes";
import { createDone } from "./done";
import { createEditorLauncher } from "./editor";
import { createFileManagerOpener } from "./file-manager";
import { createGitRunner } from "./fetch-git";
import { createFetcher } from "./fetcher";
import { createSyncActions } from "./sync-actions";
import { forgetInheritedHandoff, openHandoffFolder } from "./handoffs";
import { type StatusFolder, openStatusFolder } from "./status-files";
import { type QuitEvent, createShutdown } from "./shutdown";
import { createStatusHookFiles } from "./status-hook-files";
import { STATUS_HOOK_NAME } from "../shared/status-hooks";
import { createSavedForcePushes } from "./force-pushes";
import { createChops } from "./chops";
import { chopOptionsDiffer } from "../shared/chop-options";
import { createSavedChopApprovals } from "./chop-approvals";
import { createChopsWatcher } from "./chops-watcher";
import { createFileChanges } from "./file-changes";
import { createTextGenerator } from "./generate-text";
import { createSignInReader } from "./agent-sign-in";
import { createAgentKeys, agentKeysFilePath } from "./agent-keys";
import { createUsageReader } from "./agent-usage";
import { createGitWrites } from "./git-writes";
import { foundNames, readSetupWaitWith } from "../shared/setup-wait";
import { createWorktreeFiles } from "./worktree-files";
import { createWorktreeFolders } from "./worktree-folders";
import { createShownFiles } from "./shown-files";
import { createWorktreeEdits, editPlaceOf } from "./worktree-edits";
import { createSidebarChanges } from "./sidebar-changes";
import { afterAnswer, createPullRequestChanges } from "./pull-request-changes";
import type { CreatePullRequestRequest } from "../shared/timber-pr";
import type { SyncActionRequest } from "../shared/sync-actions";
import { createWorktreeFileList } from "./worktree-file-list";
import { createLineBlame } from "./line-blame";
import { createCommitHistory } from "./commit-history";
import { createTrialSections } from "./trial-sections";
import { createWorktreeTextSearch } from "./worktree-text-search";
import { createPorts } from "./ports";
import { createWorktreePaths } from "./worktree-paths";
import { overrideRepositoryPaths, readBranches } from "./git-engine";
import { createSavedLayout } from "./layout";
import { createSavedPreferences } from "./preferences";
import { createIssueSearcher } from "./issue-search";
import { createIssueLister } from "./issue-lists";
import { createIssueDetailsReader } from "./issue-details";
import { createIssueCreator } from "./issue-create";
import { createIssueStatusReader } from "./issue-statuses";
import { createMoveSupportReader } from "./issue-moves";
import { createIssueReader } from "./issues";
import { createReviewArtifacts } from "./review-artifacts";
import { createReviewerReader } from "./reviewers";
import { createReviews } from "./reviews";
import { createPullRequestReader } from "./pull-requests";
import { createPullRequestCommentsReader } from "./pull-request-comments";
import { addConfinedFolder, createHostFolders } from "./host-folders";
import { type WhyNot, createRepositoryList } from "./repository-list";
import { createRepositoryReader } from "./repository-reader";
import { readReviewRemote } from "./review-rounds";
import type { FetchSetting } from "../shared/fetch-setting";
import { createConfiguredBaseReader } from "./configured-base";
import { readSetupState } from "./setup-state";
import { createReviewsSeen } from "./reviews-seen";
import { createSettingsHolder, settingsFilePath } from "./settings";
import { checkTimber, chooseTimber, createTimberLocator, describeTimberStatus, findBundledTimber } from "./timber";
import { atMost, createReleaseWatcher, lookUpLatestRelease, releaseFilePath, timberFinder } from "./timber-release";
import { openWebLink } from "./open-link";
import { createAppUpdates } from "./app-updates";
import { createQuitGuard, createTakeoverQuit } from "./quit-guard";
import { createRestarter } from "./restart";
import { createListingPace } from "./listing-pace";
import { createRecentListings } from "./recent-listings";
import { createRefreshPolicy } from "./refresh-policy";
import { type WatchTarget, createRepositoryWatcher } from "./repository-watcher";
import { createWorktreeStamps } from "./worktree-stamp";
import { createTerminalSessions } from "./terminals";
import { createHostClient } from "./kept-sessions";
import { findHostPaths, keptSessionsUnavailable } from "./host-paths";
import type { HostLaunch } from "../shared/host-protocol";
import type { WorktreeHandoff } from "../shared/handoff";
import { claudeConfigFolder, conversationExists, conversationFinders, conversationLists, conversationOfProcess, typedConversationFinders } from "./agent-conversations";
import { createForegroundWatch, readForeground } from "./foreground";
import { createTypedWatch } from "./typed-watch";
import { createSessionLayout, sessionsFilePath } from "./session-layout";
import { createSessionsOwner } from "./sessions-owner";
import { IDLE_CHECK_MILLISECONDS, createSessionSleep } from "./session-sleep";
import { createDesktopNotices } from "./desktop-notices";
import { type AlertSettings, botNoticeId, createAlertRunner, isBotNotice, isBotNoticeId } from "../shared/status-notices";
import { sessionBusAddress } from "./dbus";
import { connectNotificationServer } from "./notification-server";
import { bundledSoundsFolder, chooseSoundFile, createSoundPlayer } from "./sounds";
import { carryAlert } from "./alert-actions";
import { createThemeFiles } from "./theme-files";
import { themePreload } from "./theme-preload";
import { createTimberSettings } from "./timber-settings";
import { createAgentSkill } from "./agent-skill";
import { createUninstaller } from "./uninstall";
import { createWindowMemory } from "./window-memory";
import { applyWindowIcon, windowIconFile } from "./window-icon";
import { connectToastHost } from "./windows-toasts";
import { createWindowReveal } from "./window-reveal";
import { createWorktreeCommands } from "./worktree-commands";
import { createEngineCore } from "./engine-core";
import { createBackupCommands } from "./backups";
import { createArenaCommands } from "./arenas";
import { createAgentWorktreeParents, createAgentWorktreeReader } from "./agent-worktrees";
import { createSavedBotApprovals } from "./bot-approvals";
import { createSavedBotRecords } from "./bot-worktrees";
import { createBotCommands } from "./bots";
import { createBotOverviews, createBotSwitch } from "./bot-overviews";
import { createSlackApi } from "./slack-api";
import { createSlackAnswers, withAnswerModes } from "./slack-answer";
import { createSlackBots } from "./slack-bots";
import { createSavedSlackItems } from "./slack-items";
import { createSlackSetup } from "./slack-setup";
import { createSlackTokens, slackTokensFilePath } from "./slack-tokens";
import { createRepositoryTurns } from "./repository-turns";
import { createWorkflowReader } from "./workflows";
import { createIssueTrackerReader } from "./issue-trackers";
import { createSidebarIcons } from "./sidebar-icons";
import { arenasWithColors, createSidebarTags } from "./sidebar-tags";
import { createPortAddresses } from "./port-addresses";
import { createPhoneFileSaves } from "./phone-file-saves";
import { createPhoneUploads, phoneUploadsFolder } from "./phone-uploads";
import { type PhoneBridge, bridgeStatus, phoneHost, startPhoneBridge, startedBridge } from "./phone-bridge";
import { createPhonePairing, phoneFilePath, phonesNotified, setNotifyFor, setPermissionFor } from "./phone-pairing";
import { createBellLimiter, createPhonePush, phoneAlertSettings, withoutDoneMessage } from "./phone-push";
import { type SecureKeeper, afterSecureCheck, startSecureKeeper, wifiOrNone } from "./phone-secure";
import { createTailscale, phoneTlsFolder } from "./tailscale";
import { type PairedPhone, type PhoneBridgeStatus, type PhonePermission, type PhoneTrigger } from "../shared/phone/settings";
import type { PhoneBroadcast, PhoneEvents } from "../shared/phone/methods";
import { phoneHandlers } from "./phone-handlers";
import { WINDOW_PICK_TIME_LIMIT_MS, createWindowPick } from "./window-pick";
import { createWatching } from "./watching";
import { messageOf } from "../shared/error-message";
import { createReviewLinkInbox } from "./review-link-inbox";
import { listRemotes } from "./remotes";
import { TEST_CONTROL_VARIABLE, startTestControlFor } from "./test-control";

// A handoff folder inherited from the terminal the app was started in belongs to another run: no command the app runs gets it.
forgetInheritedHandoff(process.env);

// A clicked timber:// review link (issue 676; Electrobun hands these over on macOS only) can arrive as the app starts,
// so it is heard before anything else, and waits until the window takes it (see ./review-link-inbox.ts).
const reviewLinks = createReviewLinkInbox();
Electrobun.events.on("open-url", event => void reviewLinks.receive((event as { data?: { url?: unknown } }).data?.url as string));

const DEV_SERVER_URL = "http://localhost:5173";

/**
 * In development, prefer the Vite server so interface edits apply without a relaunch. Not under the desktop test
 * (./test-control.ts), which tests the interface it was built with, not one a Vite server elsewhere serves.
 */
async function mainViewUrl(): Promise<string> {
	if (await Updater.localInfo.channel() === "dev" && !process.env[TEST_CONTROL_VARIABLE]) {
		try {
			await fetch(DEV_SERVER_URL, { method: "HEAD" });
			return DEV_SERVER_URL;
		} catch {
			// No dev server: fall through to the bundled interface.
		}
	}
	return "views://mainview/index.html";
}

/**
 * The newest Timber release is required (see ./timber-release.ts). It is
 * looked up on start, waiting at most two seconds before the first look for
 * Timber, so a slow network never holds the window up; the release saved by
 * an earlier run stands in meanwhile, or offline.
 */
/** How often the newest Timber release is looked up again while the app runs. */
const TIMBER_RELEASE_INTERVAL_MS = 3 * 60 * 60 * 1000;
const timberRelease = createReleaseWatcher({ file: releaseFilePath(settingsFilePath()), lookUp: () => lookUpLatestRelease() });
const releaseAtStart = timberRelease.check();

/** The native folder picker. Null when it was closed without a choice. */
async function pickFolder(): Promise<string | null> {
	const [folder] = await Utils.openFileDialog({
		startingFolder: homedir(),
		canChooseFiles: false,
		canChooseDirectory: true,
		allowsMultipleSelection: false,
	});
	return folder || null;
}

/** The native file picker, for one file, offering every type or only those named, as "png,jpg". Null when it was closed without a choice. */
async function pickFile(types?: string): Promise<string | null> {
	const [file] = await Utils.openFileDialog({
		startingFolder: homedir(),
		canChooseFiles: true,
		canChooseDirectory: false,
		allowsMultipleSelection: false,
		...(types === undefined ? {} : { allowedFileTypes: types }),
	});
	return file || null;
}

const settingsFile = settingsFilePath();
console.log(`Settings at ${settingsFile}`);
// One holder for the file, so the repository list and the layout cannot save over each other.
const settings = createSettingsHolder(settingsFile);
// The phone bridge's keys, devices, and offer (see ./phone-pairing.ts).
const phonePairing = createPhonePairing({ file: phoneFilePath(settingsFile) });
// The files phones attach (issue 866, see ./phone-uploads.ts). Made once: the start wipes what an earlier run left unsent and sweeps old sent files, and a daily timer sweeps again: only time makes a sent file old, and no event says so.
const phoneUploads = createPhoneUploads({
	folder: phoneUploadsFolder(settingsFile),
	deliver: (session, paths, text) => terminals.sendAttachments(session, paths, text),
	warn: text => console.warn(text),
});
/*
 * Files edited on a phone, saved through the window's own write while Settings, Phone lets phones edit files (issue
 * 823, see ./phone-file-saves.ts). A file tab that shows the file hears the save through the watch of the shown files
 * (./shown-files.ts); the worktree's row follows as after any edit there, through the refresh policy.
 */
const phoneFileSaves = createPhoneFileSaves({
	allowed: () => phonePairing.permissions().edit,
	files: { writeIf: (request, refusal) => worktreeFiles.writeIf(request, refusal) },
	onSaved: file => refreshPolicy.changed(file.repository),
});
setInterval(() => phoneUploads.sweep(), 24 * 60 * 60 * 1000).unref();
/*
 * Every read of a repository's worktrees is paced (see ./listing-pace.ts), and the read-only views reuse the one the
 * sidebar just read (see ./recent-listings.ts), so a background change costs one `timber ls`, not one per view.
 * Opening a session or the external editor reuses the last listing for longer, while the watcher still hears the
 * repository as it did when that listing began.
 */
const pace = createListingPace({
	send: path => repositoryChanges.announce(path),
	resend: path => refreshPolicy.changed(path),
});
// Made before the listings, which ask it which watch hears a repository. It hears nothing until the first sync below.
const watcher = createRepositoryWatcher({ onChange: heard });
// One reader of Timber's base and remote settings, kept per repository, for the listings and the fetcher's review remote.
const configuredBase = createConfiguredBaseReader();
// Whether background fetching is on, as last configured: the app's copies of reviews count only then.
let backgroundFetching = false;
// The listings, the repository list, the file changes and their writes, and the terminals below are built again by the
// engine contract suites (tests/engine-contract/engines.ts): change both.
const listings = createRecentListings(createRepositoryReader(() => timber.current(), process.env, configuredBase, undefined, () => backgroundFetching), { listing: pace.listing, watching: path => watcher.watching(path) });
const repositories = createRepositoryList({ settingsFile, settings, pickFolder, reader: listings });
// The folders a phone may browse, and the window's own calls for them: the home folder and no higher (issue 914).
const hostFolders = createHostFolders();
const sidebarIcons = createSidebarIcons({ settings, pickFile });
const sidebarTags = createSidebarTags(settings);
const portAddresses = createPortAddresses(settings);
const layout = createSavedLayout(settings);
/*
 * The sessions that ran when the app last quit come back as sleeping chips (see ./session-layout.ts and docs/architecture.md, "After a
 * restart"). The file is read now and the window takes it once. It is written at quit, and while the app runs as sessions
 * change, held back to once every few seconds (issue 903), so a kill or an install over the running app loses little.
 * Only one running copy of the app owns it (see ./sessions-owner.ts); another is a guest until that copy quits, then
 * takes the sessions over and hands them to its window. `terminals` is made further down; no save runs before it is.
 */
const sessionsFile = sessionsFilePath(settingsFile);
const sessionLayout = createSessionLayout({
	file: sessionsFile,
	owner: createSessionsOwner({ file: sessionsFile }),
	handedOver: () => tell("the saved sessions handed over", () => rpc.send.savedSessionsHandedOver({})),
	running: () => terminals.running(),
	endedAgents: () => terminals.endedAgents(),
	// Each session is checked in the folder its agent kept its conversations in when it started (see ./terminals.ts).
	find: (store, options) => conversationFinders[store]?.(options) ?? null,
	exists: (store, id, folder) => conversationExists[store](id, folder),
	// An agent typed into a Terminal chip is read from the terminal's foreground, on Linux (see ./foreground.ts).
	foreground: (leaders, self, variables) => readForeground(leaders, variables, self),
	agents: () => terminals.knownAgents(),
	byProcess: (store, process, folder) => conversationOfProcess[store]?.(process, folder) ?? null,
	findTyped: (store, options) => typedConversationFinders[store]?.(options) ?? null,
	list: (store, options) => conversationLists[store]?.(options) ?? null,
	// Where an agent sleeps is what a phone shows an arena's attempt as asleep by (issue 920).
	sleepingChanged: worktrees => tellPhone("sleepingChanged", { worktrees }),
});
await sessionLayout.load();
const preferences = createSavedPreferences(settings);
/*
 * Which Timber runs: the development override, else the choice in Settings, Timber, Executable, which is the one
 * bundled with the app unless changed (see ./timber.ts). Read again on every look, so a saved choice counts at once.
 */
const bundledTimber = findBundledTimber();
const timber = createTimberLocator(timberFinder({
	choose: async () => chooseTimber(process.env, (await preferences.load()).timber, bundledTimber),
	look: (candidate, required) => checkTimber(candidate, process.env, required),
	latest: () => timberRelease.latest(),
	before: atMost(releaseAtStart, 2_000),
}));
void timber.current().then(status => console.log(describeTimberStatus(status)));
const themeFiles = createThemeFiles({ pickFolder, pickFile });
// New, open, rebase, and restoring or deleting a backup run one at a time in each repository.
const turns = createRepositoryTurns();
const worktrees = createWorktreeCommands({ timber: () => timber.current(), isListed: path => repositories.includes(path), findRepository: path => repositories.find(path), turns });
/*
 * A pull request created or a Push that worked changes a repository's pull requests (issue 867): every phone is told, whichever
 * side did it, and the window too when a phone did it, since the window reads them itself after its own (see ./pull-request-changes.ts).
 */
const pullRequestChanges = createPullRequestChanges({
	phones: repository => tellPhone("pullRequestsChanged", { repository }),
	window: repository => tell(`a change of the pull requests of ${repository}`, () => rpc.send.pullRequestsChanged({ repository })),
});
const createdByWindow = afterAnswer((request: CreatePullRequestRequest) => worktrees.pullRequest(request), (request, result) => pullRequestChanges.created(request, result, false));
const createdByPhone = afterAnswer((request: CreatePullRequestRequest) => worktrees.pullRequest(request), (request, result) => pullRequestChanges.created(request, result, true));
// Timber's recovery backups. Names and paths are the person's own, and what Timber printed is private: never log either (see ./backups.ts).
const backups = createBackupCommands({ timber: () => timber.current(), isListed: path => repositories.includes(path), findRepository: path => repositories.find(path), turns });
// Which session's worktree made an agent worktree, from Claude Code's transcripts, read only (see ./agent-worktrees.ts).
const agentWorktreeParents = createAgentWorktreeParents({
	isListed: path => repositories.includes(path),
	recent: path => listings.recent(path),
	reader: createAgentWorktreeReader({ configFolder: () => claudeConfigFolder(process.env, homedir()) }),
});
// Arenas (see ./arenas.ts). The task and what Timber printed are private: never log either. Before a pick, the
// sessions in the attempts it removes end, since Timber cannot see them; the winner's keep running, unless it takes the
// arena's name, when the window puts them to sleep first and starts them again in the new folder.
const arenas = createArenaCommands({
	timber: () => timber.current(),
	isListed: path => repositories.includes(path),
	endSessionsIn: async paths => {
		const inThem = () => terminals.list().filter(session => paths.includes(session.path));
		await Promise.all(inThem().map(session => terminals.close(session.id)));
		return inThem().filter(session => session.state.kind === "running").map(session => session.name);
	},
	runningIn: async paths => terminals.list().filter(session => paths.includes(session.path) && session.state.kind === "running").map(session => session.name),
	turns,
});
// An arena's header color follows its arena: the listings say which arenas are gone (see ./sidebar-tags.ts).
const coloredArenas = arenasWithColors(sidebarTags, arenas);

// A phone's pick is run by the window, whose store knows its sessions (issue 920, see ./window-pick.ts).
const windowPick = createWindowPick({
	ask: request => rpc.request.askPick(request, { maxRequestTime: WINDOW_PICK_TIME_LIMIT_MS }),
	unsavedWorktrees: () => unsavedWorktrees,
});

// Bots of a repository (see ./bots.ts), with approvals and the on switch kept in the settings file. A take runs in the
// repository's turn, as New worktree does, and never for a bot that is off or not approved here.
const botApprovals = createSavedBotApprovals(settings);
const bots = createBotCommands({
	timber: () => timber.current(),
	isListed: path => repositories.includes(path),
	approvals: () => botApprovals.load(),
	approve: (repository, bot, digests) => botApprovals.approve(repository, bot, digests),
	setEnabled: (repository, bot, on, whyNot) => botApprovals.setEnabled(repository, bot, on, whyNot),
	// The worktrees bots took and their skip lists, which a take keeps itself.
	records: createSavedBotRecords(settings),
	// A bot's agent starts as a prompt chop's does: from the saved Settings only, with the prompt read here.
	agents: async () => (await preferences.load()).agents,
	locate: agent => terminals.locateAgent(agent),
	repositoryAgent: checkout => repositories.agentOf(checkout),
	openTerminal: (request, chop) => terminals.open(request, chop),
	// A pr bot's pull request goes through `timber pr` in the repository's turn, as Create pull request's does.
	pullRequest: request => createdByWindow(request),
	findRepository: path => repositories.find(path),
	machine: () => hostname(),
	turns,
});
// Slack (see ./slack-setup.ts and ./slack-bots.ts). The tokens stay in this process: never sent to the window, never
// put in an agent's environment, never logged.
const slackTokens = createSlackTokens(slackTokensFilePath(settingsFile));
const slackApi = createSlackApi();
// Issue mode's items and their threads, kept in the settings file so a queue survives a restart (issue 673).
const slackItems = createSavedSlackItems(settings);
// The Slack bots this machine answers for, one socket each. Every list of a repository's bots opens and closes them.
const slackBots = createSlackBots({
	tokens: slackTokens,
	api: slackApi,
	// The file's `slack` block, as Timber's list carries it; a Timber older than `slack` blocks gives none, so no socket opens.
	slackOf: bot => bot.settings?.slack ?? null,
	ownerName: (repository, bot) => slackSetup.ownerName(repository, bot),
	relist: repository => listBots(repository),
	// The window makes the issue and replies in the call's thread, which only now may be written to (./slack-items.ts).
	onIssueCall: call => {
		slackItems.relayed(call);
		tell("a Slack call", () => rpc.send.slackCall(call));
	},
	// Answer mode stays in this process: a read-only agent answers in the thread (./slack-answer.ts).
	onAnswerCall: (call, bot) => void slackAnswers.answer(call, bot),
	onActivity: activity => tell("a Slack bot's activity", () => rpc.send.slackActivity(activity)),
	onStateChanged: repository => tell("a Slack bot's state", () => rpc.send.slackStateChanged({ repository })),
});
/** The agents an answer bot may run, read as a bot's agent is (./slack-answer.ts). */
const answerAgents = {
	agents: async () => (await preferences.load()).agents,
	locate: (agent: AgentSetting) => terminals.locateAgent(agent),
	repositoryAgent: (checkout: string) => repositories.agentOf(checkout),
};
// Answer mode's runs, one per bot at a time. The thread is read and the answer posted through the bot's socket manager.
const slackAnswers = createSlackAnswers({
	...answerAgents,
	isListed: path => repositories.includes(path),
	thread: call => slackBots.thread(call),
	reply: (call, text) => slackBots.reply(call.repository, call.bot, { channel: call.channel, threadTs: call.threadTs }, text),
});
/** Timber's list of a repository's bots, which also opens and closes their Slack sockets. */
async function listBots(repository: string): Promise<BotList> {
	// An answer bot whose agent has no read-only mode is listed invalid, so it gets no socket (./slack-answer.ts).
	const list = await withAnswerModes(repository, await bots.list(repository), answerAgents);
	slackBots.sync(repository, list);
	return list;
}
/** Have the window read a repository's bots again, for a phone (issue 917). */
const readBotsAgain = (repository: string) => tell(`a change of the bots of ${repository}`, () => rpc.send.botsChanged({ repository }));
/** The bots as the window shows them, for the phones, and a bot's switch from either side (see ./bot-overviews.ts). */
const botOverviews = createBotOverviews({
	includes: path => repositories.includes(path),
	tellPhones: repository => tellPhone("botsChanged", { repository }),
	tellWindow: readBotsAgain,
});
const botSwitch = createBotSwitch({
	listBots,
	setEnabled: (repository, name, on, whyNot) => bots.setEnabled(repository, name, on, whyNot),
	dropSlack: (repository, name) => slackBots.drop(repository, name),
	tellWindow: readBotsAgain,
});
const slackSetup = createSlackSetup({
	tokens: slackTokens,
	api: slackApi,
	isListed: path => repositories.includes(path),
	listBots,
	approvals: () => botApprovals.load(),
	approve: (repository, bot, digests) => botApprovals.approve(repository, bot, digests),
	lost: (repository, bot) => slackBots.lost(repository, bot),
	turns,
});

/*
 * Background refresh (see docs/architecture.md, "Watching for changes"). The watcher hears changes to the Git
 * metadata of every listed repository, the policy passes them on only while the window shows, and checks the
 * selected worktree for edits now and then. What they report goes out through `repositoryChanges`.
 */
let watchTargets: readonly WatchTarget[] = [];
const refreshPolicy = createRefreshPolicy({
	announce: path => pace.announce(path),
	readStamp: createWorktreeStamps({ targets: () => watchTargets }),
	onReturn: () => void watchRepositories(),
});
/** A change heard in a repository: listings read before it are not reused, and the policy decides when to tell the window. */
function heard(path: string): void {
	listings.forget(path);
	refreshPolicy.changed(path);
}
// The chops file of each main checkout, and nothing else in it (see ./chops-watcher.ts). The window lists the chops again.
const chopsWatcher = createChopsWatcher({
	onChange: repository => {
		tell(`a change to the chops of ${repository}`, () => rpc.send.chopsChanged({ repository }));
		tellPhone("chopsChanged", { repository });
	},
});

/*
 * Fetching (see docs/architecture.md, "Fetching"). Every repository in the list is fetched in the background on the
 * interval from the preferences, and when the person asks. A fetch writes only remote-tracking refs. What it moved
 * is reported like any other change, through the refresh policy, so a hidden window catches up when it returns.
 */
const savedForcePushes = createSavedForcePushes(settings);
const gitRunner = createGitRunner();
const fetcher = createFetcher({
	runGit: gitRunner,
	onChanged: heard,
	onStatus: status => {
		tell("where fetching stands", () => rpc.send.fetchChanged(status));
		tellPhone("fetchChanged", status);
	},
	marks: await savedForcePushes.load(),
	saveMarks: marks => void savedForcePushes.save(marks),
	reviewRemote: async target => {
		const status = await timber.current();
		const setup = await readSetupState(target.path);
		return readReviewRemote({ timber: status.state === "ready" ? status.path : null, commonGitDir: target.commonDir, primaryRoot: target.path, setup, configuredBase });
	},
});
/** Fetch in the background or not, as the preferences say, and count the app's review copies only while it does. */
function configureFetching(setting: FetchSetting): void {
	const changed = backgroundFetching !== setting.background;
	backgroundFetching = setting.background;
	fetcher.configure(setting);
	// The rows' review rounds count the copies or not from now on.
	if (changed) for (const target of watchTargets) refreshPolicy.changed(target.path);
}
// The review rounds the person saw (issue 731): a row is marked while its branch has a newer one.
const reviewsSeen = createReviewsSeen(settings, (await settings.current()).reviewsSeen ?? {});
/*
 * Sync actions, Pull and Push (see ./sync-actions.ts), for a listed worktree, in the repository's turn. Pull's fetch
 * runs as one fetch of the fetcher's, so it never runs beside another and a force-push it brings in is marked. Push
 * runs `timber publish` while no fetch runs, since it moves a remote-tracking ref too. What Git and Timber printed is
 * private: it goes back to the window and is never logged.
 */
const syncActions = createSyncActions({
	findRepository: path => repositories.find(path),
	turns,
	runGit: gitRunner,
	fetch: (repository, args, cwd) => fetcher.fetchWith(repository, args, cwd),
	whileNotFetching: (repository, task) => fetcher.whileNotFetching(repository, task),
	timber: () => timber.current(),
});
// A Push that worked changes the repository's pull requests: told as a created pull request is (see `pullRequestChanges`).
const syncedByWindow = afterAnswer((request: SyncActionRequest) => syncActions.run(request), (request, result) => pullRequestChanges.synced(request, result, false));
const syncedByPhone = afterAnswer((request: SyncActionRequest) => syncActions.run(request), (request, result) => pullRequestChanges.synced(request, result, true));
// The background refresh and fetching run while the window shows or a phone is paired (issue 452, see ./watching.ts).
const watching = createWatching({ attend: next => refreshPolicy.attend(next), setVisible: visible => fetcher.setVisible(visible) });
// Nothing is fetched in the background until the preferences say whether to.
void preferences.load().then(
	saved => configureFetching(saved.fetch),
	error => console.warn(`Could not read whether to fetch in the background, so nothing is fetched until Fetch now: ${messageOf(error)}`),
);

/**
 * A repository as read, with its branches marked force-pushed where a fetch found a rewrite nobody saw yet. `marks`
 * were taken before the read, so a mark that a fetch made while Git answered is never judged by an older read: it
 * shows on the next one, which that fetch asks for.
 */
function marked(repository: Repository, marks: ForcePushMarks[string] | undefined): Repository {
	const { repository: shown, stale } = withForcePushes(repository, marks);
	if (stale.length > 0) fetcher.forget(repository.path, stale);
	return reviewsSeen.mark(shown);
}

/** Every listed repository with its force-push marks: what the window's `listRepositories` answers, and a phone's too. */
async function listMarkedRepositories(): Promise<Repository[]> {
	const marks = fetcher.allMarks();
	const tagMark = sidebarTags.mark();
	const listed = await core.listRepositories();
	// The tags of worktrees this listing no longer names go before it answers, so the window never shows one on a new worktree at the same path.
	await sidebarTags.forgetRemoved(listed, tagMark);
	return listed.map(repository => marked(repository, marks[repository.path]));
}

/** One repository read again with its force-push marks: what the window's `loadRepository` answers, and a phone's too. */
async function loadMarkedRepository(path: string): Promise<Repository | null> {
	const marks = fetcher.marks(path);
	const tagMark = sidebarTags.mark();
	const repository = await core.loadRepository(path);
	if (repository) await sidebarTags.forgetRemoved([repository], tagMark);
	return repository && marked(repository, marks);
}

/**
 * Watch exactly the repositories in the list. Called on start, after adding or removing one, and when the window
 * returns. One runs at a time, so an older answer never replaces a newer one.
 */
let watchSync: Promise<void> = Promise.resolve();
function watchRepositories(): Promise<void> {
	watchSync = watchSync.then(async () => {
		try {
			watchTargets = await repositories.watchTargets();
			watcher.sync(watchTargets);
			chopsWatcher.sync(watchTargets.map(target => target.path));
			fetcher.sync(watchTargets);
		} catch (error) {
			console.warn(`Could not read which repositories to watch: ${messageOf(error)}`);
		}
	});
	return watchSync;
}
void watchRepositories();

/** What follows a repository added, from the window or a phone. */
async function afterRepositoryAdded(): Promise<void> {
	await watchRepositories();
}

/** What follows a repository removed, from the window or a phone: what watches and remembers it lets go. */
async function afterRepositoryRemoved(path: string): Promise<void> {
	fetcher.remove(path);
	reviewsSeen.remove(path);
	slackBots.forget(path);
	botOverviews.forget(path);
	await watchRepositories();
}

/** Forget a repository for the window, or for a phone, which brings `whyNot`. Nothing in the repository or its folder changes. */
async function removeListedRepository(path: string, whyNot?: WhyNot): Promise<RemoveRepositoryResult> {
	const result = await repositories.remove(path, whyNot);
	if (result.outcome === "removed") await afterRepositoryRemoved(path);
	// Also after a failure, as the window always did: what is watched is read from the list again.
	else await watchRepositories();
	return result;
}

const done = createDone({ timber: () => timber.current(), findRepository: path => repositories.find(path) });
// Staging, unstaging, and committing run in the repository's turn, and the window reads the repository again (see ./git-writes.ts).
const gitWrites = createGitWrites({ findRepository: path => repositories.find(path), turns, onWritten: heard });
// A read of the changes uses the last listing, so an edit does not run `timber ls` before it (issue 867); the writes keep their own finder.
const fileChanges = createFileChanges({
	// An attempt has no base saved: it is compared with its arena's, from the arenas last read (issue 920).
	attemptBase: (repository, path) => arenas.attemptBase(repository, path),
	findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
	writes: gitWrites,
});
const worktreeFiles = createWorktreeFiles({ findRepository: path => repositories.findRecent(path) });
// The folders the file explorer shows, each watched alone, never what is below (see ./worktree-folders.ts).
const worktreeFolders = createWorktreeFolders({
	findRepository: path => repositories.findRecent(path),
	onChange: change => tell(`a change in ${change.folder || "the folder"} of ${change.worktree}`, () => rpc.send.worktreeFolderChanged(change)),
});
// The folders of the files the file tabs show, so a change to one shows at once (see ./shown-files.ts).
const shownFiles = createShownFiles({
	onNews: news => tell("news of a file in a tab", () => rpc.send.shownFileNews(news)),
});
/*
 * The files of the worktrees the window and the phones show, watched for edits (see ./worktree-edits.ts and docs/architecture.md,
 * "Watching for changes"). An edit goes to the phones that show that worktree, and to the refresh policy, whose pace keeps the
 * listing rare. It never forgets the listings: only a change heard in the Git metadata does, as before.
 */
const worktreeEdits = createWorktreeEdits({
	find: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
	onEdited: place => {
		tellPhoneTerminal("an edit of a worktree", bridge => bridge.edited(place));
		refreshPolicy.changed(place.repository);
	},
	onCoverage: (place, covered) => refreshPolicy.cover(place, covered),
});
// Every file of a worktree at once, for quick open, from `git ls-files` (see ./worktree-file-list.ts).
const worktreeFileList = createWorktreeFileList({ findRepository: path => repositories.findRecent(path) });
// The text of every file of a worktree, for the search in files box, from `git grep`, one search at a time (see ./worktree-text-search.ts).
const worktreeTextSearch = createWorktreeTextSearch({
	findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
});
// The phones' own text search, the same finders. An instance runs one search at a time and a new search stops the one before, so a phone
// sharing the window's instance would stop the window's search (and the window would stop a phone's): phones get their own (issue 915).
const phoneTextSearch = createWorktreeTextSearch({
	findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
});
// Who last changed the line the editor's cursor is on, from `git blame` on the editor's text (see ./line-blame.ts).
const lineBlame = createLineBlame({
	findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
});
// The Changes view's commit graph and its trial sections (issue 836), from read-only Git with the last listing, as the changes are read.
const commitHistory = createCommitHistory({
	findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
});
// The phones' own commit history (issue 818), the same finders. A page read stops the one still running for the same worktree, so a
// phone sharing the window's instance would stop the window's graph: phones get their own, as for the text search.
const phoneCommitHistory = createCommitHistory({
	findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
});
const trialSections = createTrialSections({
	findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
});
// Personal chops come from the saved preferences only; the repository's are read from its main checkout's file on every request.
// A chop's text comes from that read only, never from the window; a repository chop runs once its text is approved (see ./chops.ts).
const chopApprovals = createSavedChopApprovals(settings);
const chops = createChops({
	findRepository: path => repositories.findRecent(path),
	personal: async () => (await preferences.load()).chops,
	approvals: () => chopApprovals.load(),
	approve: (repository, digest) => chopApprovals.approve(repository, digest),
	openTerminal: (request, chop) => terminals.open(request, chop),
	sendPrompt: (id, repository, worktree, text) => terminals.sendPrompt(id, repository, worktree, text),
	session: id => terminals.list().find(session => session.id === id) ?? null,
	// A prompt chop's agent comes from the saved Settings only, as any agent's does.
	agents: async () => (await preferences.load()).agents,
	// The default agent is the one the repository names, or the first saved one found, looked for as its session will look for it.
	locate: agent => terminals.locateAgent(agent),
	repositoryAgent: checkout => repositories.agentOf(checkout),
	// A chop's sound comes from the saved preferences only, never from the window.
	chopSounds: async () => {
		const saved = await preferences.load();
		return { play: saved.playChopSounds, file: saved.fileChopSounds };
	},
	// The alerts' player, so its rules hold: one sound at a time, at most 4 seconds. A missing file of one's own plays the chime, as an alert does.
	playSound: choice => void sounds.play(choice, { fallBackToChime: true }),
});
// Timber reads and writes its own settings and logins. The app never opens those files (see ./timber-settings.ts).
// Timber writes the agent skill's files; the app only runs `timber skills` and shows what it says (see ./agent-skill.ts).
// Each saved Claude Code row's Config folder gets the skill too, from the saved Settings only (issue 776).
const agentSkill = createAgentSkill({ timber: () => timber.current(), agents: async () => (await preferences.load()).agents });
const timberSettings = createTimberSettings({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
// Runs Timber's settings read and keeps only the workflows. What it prints is private: never log it (see ./workflows.ts).
const workflows = createWorkflowReader({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
// Timber's settings read (which checks the list), then the remote's URL. It says whether a login applies, never what it is.
const issueTrackers = createIssueTrackerReader({ readSettings: request => timberSettings.read(request) });
// Runs Timber's pull request read, with Timber's own GitHub login. Nothing it prints is logged (see ./pull-requests.ts).
const pullRequests = createPullRequestReader({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const pullRequestComments = createPullRequestCommentsReader({ timber: () => timber.current(), isListed: path => repositories.includes(path), findRepository: path => repositories.find(path) });
const issues = createIssueReader({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const reviewers = createReviewerReader({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const reviews = createReviews({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const reviewArtifacts = createReviewArtifacts({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const issueSearch = createIssueSearcher({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const issueLists = createIssueLister({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const issueStatuses = createIssueStatusReader({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const moveSupport = createMoveSupportReader({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const issueDetails = createIssueDetailsReader({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const issueCreator = createIssueCreator({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
// A terminal editor starts in a session of its own, so it reaches the terminals, which are made below.
const editor = createEditorLauncher({
	preferences: () => preferences.load(),
	findRepository: path => repositories.find(path),
	findKnownRepository: path => repositories.findKnown(path),
	openSession: (request, launch) => terminals.open(request, undefined, launch),
});

// Shows a listed worktree's folder, never through a shell (see ./file-manager.ts).
const fileManager = createFileManagerOpener({
	findRepository: path => repositories.find(path),
	findKnownRepository: path => repositories.findKnown(path),
});

/** Report to the window. It may not be connected yet, or be reloading; its first load reads everything anyway. */
function tell(what: string, send: () => void): void {
	try {
		send();
	} catch (error) {
		console.warn(`Could not report ${what} to the window: ${messageOf(error)}`);
	}
}

/*
 * A session whose status moves to Needs you, Done, Error, or crashed gets a desktop notification and a sound, as
 * Settings choose, when its worktree is not on screen in a focused window (see ../shared/status-notices.ts). A click
 * brings the window forward and shows it. A notification that no longer holds is withdrawn.
 */
let attention: Attention = assumedAttention;
/**
 * The phone bridge (see docs/phone.md and the end of this file), only while Let phones connect is on. Declared here,
 * before the terminal sessions that pass events on to it.
 */
let phoneBridge: PhoneBridge | null = null;
/** Pass an event on to the paired phones. Apart from `tell`, so a failure on either side never keeps the other from it. */
function tellPhone<Name extends PhoneBroadcast>(event: Name, data: PhoneEvents[Name]): void {
	if (phoneBridge === null) return;
	try {
		phoneBridge.send(event, data);
	} catch (error) {
		console.warn(`Could not pass ${event} on to the phones: ${messageOf(error)}`);
	}
}
/** Hand the phones following a terminal what it printed, or that its size may have changed (issue 450). Never stops the window's own. */
function tellPhoneTerminal(what: string, act: (bridge: PhoneBridge) => void): void {
	if (phoneBridge === null) return;
	try {
		act(phoneBridge);
	} catch (error) {
		console.warn(`Could not pass ${what} on to the phones: ${messageOf(error)}`);
	}
}
/** Where notifications and sounds look for programs. On Windows the variable may be named `Path`, as Electrobun starts the app. */
const searchPath = process.env.PATH ?? process.env.Path ?? "";
/** Windows: start the toast script with Windows PowerShell, for the app's identifier and the icon the build ships. */
async function connectWindowsToasts() {
	const warn = (message: string) => console.warn(`Windows notifications: ${message}`);
	try {
		const powershell = Bun.which("powershell.exe", { PATH: searchPath });
		if (powershell === null) throw new Error("Windows PowerShell was not found");
		const icon = windowIconFile(process.execPath);
		return await connectToastHost({ powershell, aumid: APP_IDENTIFIER, displayName: APP_NAME, iconFile: existsSync(icon) ? icon : null, onProblem: warn });
	} catch (error) {
		// Electrobun shows the notification instead; this is said at most once a minute (see ./desktop-notices.ts).
		warn(`${messageOf(error)}. Using Electrobun's notification instead.`);
		throw error;
	}
}
const desktopNotices = createDesktopNotices({
	path: searchPath,
	connect: () => (process.platform === "win32" ? connectWindowsToasts() : connectNotificationServer(sessionBusAddress(process.env))),
	fallback: notice => {
		try {
			Utils.showNotification({ title: notice.title, body: notice.body });
		} catch (error) {
			console.warn(`Could not show a notification: ${messageOf(error)}`);
		}
	},
	// The activation token is not handed on: the window is an X11 one under XWayland (see docs/architecture.md).
	onClick: id => {
		try {
			mainWindow.activate();
		} catch {
			// The session is still shown when the window cannot come forward.
		}
		// A bot's notice brings the window forward only: it has no session to show.
		if (!isBotNoticeId(id)) tell("a session to show", () => rpc.send.showSession({ id }));
	},
});
// Sounds play here, not in the window, so they play while it is hidden. The sounds made from notes are written to the
// cache folder the first time they play; the recorded ones play from the app's own sounds folder.
const sounds = createSoundPlayer({ path: searchPath, cacheFolder: join(Utils.paths.userCache, "sounds"), soundsFolder: bundledSoundsFolder() });

/*
 * Sessions kept running when the app quits (issue 171, docs/decision-kept-sessions.md): a small session host of the app's
 * own owns their pseudo terminals, and the app reattaches to it as it starts (see ./kept-sessions.ts). Linux x64 only so
 * far. With the setting off nothing here ever talks to the host.
 */
const hostChannel = await Updater.localInfo.channel().catch(() => "dev");
const hostFolderPaths = findHostPaths({ environment: process.env, channel: hostChannel, checkout: process.cwd(), settingsFolder: dirname(settingsFile) });
const keptUnavailable = keptSessionsUnavailable({ platform: process.platform, arch: process.arch, socket: hostFolderPaths.socket });
const hostClient = keptUnavailable === null ? createHostClient({ socketPath: hostFolderPaths.socket, tokenFile: hostFolderPaths.token }) : null;
/** How the installed app starts, for a click on a notice while it is closed. Null for a copy run from source: a click then does nothing. */
let hostLaunch: HostLaunch | null = null;
/** Tell the host what its alerts need while the app is away: the saved settings, where programs are, and how to start the app. */
function pushHostSettings(): void {
	hostClient?.settings({ alerts: alertSettings, searchPath, cacheFolder: join(Utils.paths.userCache, "sounds"), launch: hostLaunch });
}
/** The session whose notice was clicked while the app was closed, shown once the window took the saved sessions. */
let pendingShow: string | null = null;
/** Records `timber new` handed over while the app was closed, opened once the window took the saved sessions. */
let pendingHandoffs: WorktreeHandoff[] = [];

/** The saved settings, kept here so each change is decided at once, in the order the changes came. Read on start and after each save. */
let alertSettings: AlertSettings = settingsForAlerts(defaultPreferences());
function settingsForAlerts(saved: Preferences): AlertSettings {
	return { notify: saved.statusNotifications, notifyStates: saved.notifyStates, sounds: saved.sounds };
}
const alerts = createAlertRunner({
	attention: () => attention,
	settings: () => alertSettings,
	act: action => carryAlert(action, desktopNotices, sounds),
});
// Phones are pushed the same moments, for Needs you and Done by their own switches, whether or not the window shows that worktree (issue 460):
// a desktop left focused on it still has nobody watching. A phone is the exception when it shows the session itself
// (issue 826): it is asked at push time, and a phone that does not answer is pushed. Pushes go out with the bridge off too, if Let phones connect and a Notify phones setting are on.
const phonePush = createPhonePush({
	pairing: phonePairing,
	fetch: globalThis.fetch,
	now: Date.now,
	warn: text => console.warn(text),
	onChange: () => tellPhones(),
	shows: async (id, session) => (await phoneBridge?.shows(id, session)) ?? false,
	// The number on the phone's icon (issue 828): not known until the kept sessions were taken over.
	waiting: () => keptSessionsKnown ? waitingCount(terminals.list()) : null,
});
/** Set at quit: the runner's own withdrawals then take nothing back, since the sessions may live on in the session host. */
let phoneQuitting = false;
const phoneBells = createBellLimiter();
/** Take a session's notifications back from every phone, its bell's too (issue 827): a phone closes them by the session. */
function takeBackFromPhones(session: string): void {
	phoneBells.seen(session);
	tellPhone("noticeCleared", { session });
	void phonePush.clear(session).catch(error => console.warn(`Could not take back a phone's notification: ${messageOf(error)}`));
}
const phoneAlerts = createAlertRunner({
	attention: () => ({ ...attention, focused: false }),
	settings: () => phoneAlertSettings(phonePairing),
	act: action => {
		if (action.kind === "show") void phonePush.notify(action.notice).catch(error => console.warn(`Could not push the phones: ${messageOf(error)}`));
		// A notification that no longer holds, seen anywhere or not needing the person, goes from every phone (issue 827).
		if (action.kind === "withdraw" && !phoneQuitting) takeBackFromPhones(action.session);
	},
});
/** False until the sessions the host kept were taken over at launch: before that a phone must not take a waiting session's alert for an old one. */
let keptSessionsKnown = false;
/** The person looked at this session, on the desktop or on a phone: its notification goes from the desktop and from every phone (issue 827). */
function seeSession(id: string): void {
	alerts.seen(id);
	phoneAlerts.seen(id);
	// A bell is no status, so the runner knows nothing of it: one not taken back with an alert above goes here.
	if (phoneBells.seen(id)) takeBackFromPhones(id);
}
function applyAlertPreferences(saved: Preferences): void {
	alertSettings = settingsForAlerts(saved);
	alerts.review();
	pushHostSettings();
}
void preferences.load().then(applyAlertPreferences, () => {
	// The defaults stay: notifications on, no sound.
});

/*
 * What the app does as it quits, in order (see ./shutdown.ts). Made before the handoff and status folders, which it
 * closes at quit. Its steps reach constants made further down only when called, at quit, after everything is made.
 */
const shutdown = createShutdown({
	mayQuit: () => quitGuard.mayQuit(),
	save: () => sessionLayout.save(),
	killAll: () => terminals.killAll(),
	stopTextGeneration: () => textGenerator.stopAll(),
	stopSignIns: () => signIns.stopAll(),
	stopUsage: () => usage.stopAll(),
	stopAlerts: () => {
		alerts.stop();
		// First, so quitting takes nothing back: the sessions may live on in the session host.
		phonePush.stop();
		phoneQuitting = true;
		phoneAlerts.stop();
	},
	stopTypedWatch: () => stopTypedWatch(),
	stopNotices: () => desktopNotices.stopAll(),
	stopSounds: () => sounds.stopAll(),
	stopRefreshPolicy: () => refreshPolicy.stop(),
	stopPace: () => pace.stop(),
	stopWatcher: () => watcher.stop(),
	stopChopsWatcher: () => chopsWatcher.stop(),
	closeWorktreeFolders: () => worktreeFolders.close(),
	closeShownFiles: () => shownFiles.close(),
	closeWorktreeEdits: () => worktreeEdits.stop(),
	stopFetcher: () => fetcher.stop(),
	flushWindowMemory: () => windowMemory.flush(),
	stopPhoneBridge: () => stopPhoneBridgeNow(),
	stopSlack: () => {
		slackAnswers.stopAll();
		slackBots.stopAll();
	},
});

// Where `timber new` typed in one of the app's terminals hands over the worktree it created (see ./handoffs.ts).
// Each record goes to the window, which opens a session only in a worktree the app lists.
const handoffReady: Promise<string | null> = openHandoffFolder({
	parent: process.env.XDG_RUNTIME_DIR || tmpdir(),
	onHandoff: handoff => tell("a handed-off worktree", () => rpc.send.worktreeHandedOff(handoff)),
	onProblem: message => console.warn(message),
}).then(folder => shutdown.adopt(folder).path, error => {
	console.warn(`Could not make the handoff folder, so timber new in a terminal stays in that terminal: ${messageOf(error)}`);
	return null;
});

// Where status hooks leave what their agent did, one file per session (see ./status-files.ts and ../shared/status-hooks.ts).
// A line only ever sets the state of the session whose file it is in.
const statusReady: Promise<StatusFolder | null> = openStatusFolder({
	parent: process.env.XDG_RUNTIME_DIR || tmpdir(),
	onLine: (session, line) => terminals.hookLine(session, line),
	onProblem: message => console.warn(message),
}).then(folder => shutdown.adopt(folder), error => {
	console.warn(`Could not make the status folder, so status hooks report nothing: ${messageOf(error)}`);
	return null;
});

// What a terminal prints is private, like what a command prints: it goes to the window and is never logged.
const terminals = createTerminalSessions({
	host: hostClient,
	// Another window took the kept sessions, which run on there: this one shows why, then quits without ending them (see ./terminals.ts),
	// unless that would lose a session it runs itself or unsaved edits: then the person's own quit asks as usual.
	onHostTaken: createTakeoverQuit({
		delay: 1500,
		counts: () => ({ inApp: terminals.liveCount() - terminals.keptCount(), unsaved: unsavedFiles }),
		confirm: () => quitGuard.confirm(),
	}),
	// A host that went away, or an agent that was killed, leaves each agent found in its conversation asleep, to come back from its chip (issue 953).
	asleepInstead: (ids, cause) => sessionSleep.lost(ids, cause),
	keepSessions: async () => (await preferences.load()).keepSessions,
	handoffFolder: () => handoffReady,
	statusFolder: () => statusReady,
	findRepository: path => repositories.find(path),
	// Opening a session asks the last listing first; Setup and every refusal read again (see ./listed-worktree.ts).
	findKnownRepository: path => repositories.findKnown(path),
	// An agent's command comes from the saved preferences only (see ./terminals.ts).
	agents: async () => (await preferences.load()).agents,
	multiplexers: async () => (await preferences.load()).multiplexers,
	sessionNaming: async () => (await preferences.load()).sessionNames,
	// How agents review, told to each new session in variables (issue 775).
	agentReviews: async () => (await preferences.load()).agentReviews,
	// `timber rebase` runs the Timber that was found, never a command from the window.
	timber: () => timber.current(),
	// An arena attempt's command comes from Timber only (see ./arenas.ts).
	arenaLaunch: request => arenas.launch(request),
	// A workflow's agent comes from Timber's settings as read now, never from the window. Never log it (see ./workflows.ts).
	workflows: repository => workflows.list(repository),
	// An agent goes back to its own conversation only when that is still in the agent's own folder. Nothing there is written.
	conversations: {
		exists: (store, id, folder) => conversationExists[store](id, folder),
		newId: () => crypto.randomUUID(),
	},
	// A Terminal chip an agent was typed into comes back as that agent, from the saved file only (see ./session-layout.ts).
	typedAt: tag => sessionLayout.typedAt(tag),
	onOutput: output => tell("terminal output", () => rpc.send.terminalOutput(output)),
	// Every part, whether the window keeps up or not: a phone has its own back-pressure (see ./phone-bridge.ts).
	onPart: part => tellPhoneTerminal("terminal output", bridge => bridge.output(part)),
	onChange: change => {
		tell("a terminal change", () => rpc.send.terminalChanged(change));
		// A session started, ended, closed, or changed its status: the saved sessions are written again, held back.
		sessionLayout.changed();
		tellPhone("terminalChanged", change);
		alerts.changed(change);
		// A Done push never holds the program's own message; the desktop's notice above keeps it.
		phoneAlerts.changed(withoutDoneMessage(change));
		phoneBells.changed(change);
	},
	// A bell pushes phones on its own switch, for any session, a plain shell too, and also with the desktop in front (issue 825).
	onBell: session => {
		const notice = phoneBells.rang(session, phonePairing.enabled() && phonePairing.notifyBell(), Date.now());
		if (notice !== null) void phonePush.notify(notice, "bell").catch(error => console.warn(`Could not push the phones: ${messageOf(error)}`));
	},
});
// The requests answered from these parts alone, as the engine contract suites check them (see ./engine-core.ts).
const core = createEngineCore({ repositories, fileChanges, terminals, commitHistory, trialSections, preferences, botOverviews });
// An agent typed into a Terminal chip shows its mark on the chip while it runs, read from the terminal's foreground now and then (Linux; see ./typed-watch.ts).
// No environment variables are kept: the mark needs only the program's names. While nothing changes in front of a shell, a check reads only the shells' stat files.
const typedWatch = createTypedWatch({
	sessions: () => terminals.running().filter(session => session.kind === "terminal" && session.typed === null).map(({ id, pid }) => ({ id, pid })),
	foreground: createForegroundWatch(),
	agents: () => terminals.knownAgents(),
	mark: (id, typed) => terminals.markTyped(id, typed),
});
const stopTypedWatch = typedWatch.start();
// The script the hooks run sits beside the settings, so every install of the app that shares them shares one hook.
const statusHooks = createStatusHookFiles({
	home: homedir(),
	scriptPath: join(dirname(settingsFile), STATUS_HOOK_NAME),
	savedPrograms: () => terminals.savedPrograms(),
	// OpenCode's plugins folder moves with XDG_CONFIG_HOME; the app's own environment is what its sessions start with.
	xdgConfigHome: process.env.XDG_CONFIG_HOME,
});
// An agent that writes a commit message or a pull request's text, run once, outside every worktree (see ./generate-text.ts).
const textGenerator = createTextGenerator({
	findRepository: path => repositories.findRecent(path),
	changes: fileChanges,
	settings: async () => {
		const { agents, generateWith } = await preferences.load();
		return { agents, choice: generateWith };
	},
	locate: agent => terminals.locateAgent(agent),
});
// Asks the saved agents whether they are signed in, each with its own status command (see ./agent-sign-in.ts).
const signIns = createSignInReader({
	agents: async () => (await preferences.load()).agents,
	locate: agent => terminals.locateAgent(agent),
});
// The API keys pasted in Settings for plan limits read with a key, in a file only this user can read; never sent to the window or logged (see ./agent-keys.ts).
const agentKeys = createAgentKeys(agentKeysFilePath(settingsFile));
// Asks the saved agents' own clients for their plan limits, or Cursor with the person's key, at most once in 5 minutes each; never reads an agent's credentials (see ./agent-usage.ts).
const usage = createUsageReader({
	agents: async () => (await preferences.load()).agents,
	locate: agent => terminals.locateAgent(agent),
	signIn: setting => signIns.readOne(setting),
	key: agent => agentKeys.key(agent),
});
// Ports are read for the selected worktree on request only, never on a timer (see ./ports.ts).
/* Putting sessions to sleep, by the person or after a while idle (issue 533, see ./session-sleep.ts). */
const sessionSleep = createSessionSleep({
	layout: sessionLayout,
	terminals,
	tell: slept => tell("sessions put to sleep", () => rpc.send.sessionsSlept(slept)),
	idleMinutes: async () => (await preferences.load()).idleSleep,
	attention: () => attention,
});
/** The saved agents whose executable was found, by name only: no command or path leaves. The window's call and the phone's are this one. */
const startableAgents = async () => foundNames(await terminals.locateAgents());
/** What Timber's settings say about waiting for setup in a listed repository, as the window reads it. */
const readSetupWait = (repository: string) => readSetupWaitWith(request => timberSettings.read(request), repository);
const ports = createPorts({ listWorktrees: createWorktreePaths({ targets: () => watchTargets }), leaders: () => terminals.leaders(), attention: () => attention });


// Files with unsaved edits in a file tab, with review text and decisions not saved yet, as the window last said: each page says it as it starts, so a reload leaves nothing of the page before it. Quitting asks while there are any.
let unsavedFiles = 0;
// The folders of the worktrees those are in. A pick, a Done, or a Discard a phone asked for does not run while it would remove, move, or change files in one.
let unsavedWorktrees: readonly string[] = [];
const quitGuard = createQuitGuard({
	// Only the sessions that would end count: kept ones run on, so when only they run the app quits at once.
	liveCount: () => terminals.liveCount() - terminals.keptCount(),
	keptCount: () => terminals.keptCount(),
	unsavedCount: () => unsavedFiles,
	// The window answers at once whether it shows the question. One that is broken, or no longer drawn because
	// Electrobun's native side stopped it (as on SIGTERM), does not answer in time, and then the app quits.
	ask: (live, kept) => rpc.request.askQuit({ live, kept }, { maxRequestTime: 2000 }),
	// The kept sessions are let go and run on, unless the person chose to stop them too.
	endAll: options => options?.stopKept ? terminals.stopAll() : terminals.closeAll(),
	quit: () => Utils.quit(),
	// Which sessions run is saved before they end, so they open again on the next launch.
	save: () => sessionLayout.save(),
	resume: () => sessionLayout.resume(),
});

// Runs the uninstaller the installer left beside the app, and nothing else (see ./uninstall.ts).
const uninstaller = createUninstaller({
	settingsFolder: dirname(settingsFile),
	// The sessions file goes first: the settings folder is removed only when nothing else is in it.
	forgetSettings: async () => {
		sessionLayout.discard();
		stopPhoneBridgeNow();
		rmSync(phoneFilePath(settingsFile), { force: true });
		rmSync(phoneTlsFolder(settingsFile), { recursive: true, force: true });
		rmSync(phoneUploadsFolder(settingsFile), { recursive: true, force: true });
		await settings.discard();
	},
	// The person agreed to quit when they agreed to uninstall, so the terminals end without another question.
	quit: () => void quitGuard.confirm(),
});

// Starts the app again once it is gone, then quits (see ./restart.ts). The window asked first while terminals run.
const restarter = createRestarter({ quit: () => quitGuard.confirm() });

/*
 * Updating the app from its GitHub releases (see ./app-updates.ts). Electrobun's applyUpdate asks before quitting like
 * any quit, starts the swap, and quits; it says how that went only in its status history.
 */
const appUpdates = createAppUpdates({
	updater: {
		localBuild: async () => {
			const info = await Updater.getLocalInfo();
			return { channel: info.channel, baseUrl: info.baseUrl };
		},
		check: () => Updater.checkForUpdate(),
		download: () => Updater.downloadUpdate(),
		latest: () => Updater.updateInfo(),
		apply: async () => {
			await Updater.applyUpdate();
			return Updater.getStatusHistory().at(-1)?.status === "launching-new-version";
		},
	},
	// Kept sessions run on through the update: a host of the same protocol is attached again by the new app, and one of another is refused there, with Stop all in Settings.
	liveCount: () => terminals.liveCount() - terminals.keptCount(),
	// The person agreed, so the sessions are saved and end without another question, as for a restart.
	restartInto: apply => quitGuard.confirmWith(apply),
	onChange: state => tell("the app update", () => rpc.send.appUpdateChanged(state)),
});

const rpc = BrowserView.defineRPC<AppRPC>({
	maxRequestTime: 15_000,
	handlers: {
		requests: {
			appInfo: () => ({ version: APP_VERSION, rendering: renderingAtStart }),
			timberStatus: () => timber.current(),
			recheckTimber: () => timber.refresh(),
			listRepositories: () => listMarkedRepositories(),
			addRepository: async () => {
				const result = await repositories.add();
				if (result.outcome === "added") await afterRepositoryAdded();
				return result;
			},
			removeRepository: ([path]) => removeListedRepository(path),
			// Issue 914: the same confined calls a phone makes, which the window needs no permission for.
			listHostFolders: ([request]) => hostFolders.list(request),
			addRepositoryFolder: async ([{ folder }]) => {
				const result = await addConfinedFolder(hostFolders, repositories, folder);
				if (result.outcome === "added") await afterRepositoryAdded();
				return result;
			},
			reorderRepositories: ([order]) => repositories.reorder(order),
			reorderWorktrees: ([repository, order]) => repositories.reorderWorktrees(repository, order),
			// Grouping only changes the settings file: the set of repositories stays, so nothing is watched or fetched anew.
			listRepositoryGroups: () => repositories.listGroups(),
			createRepositoryGroup: ([name, repository, parent]) => repositories.createGroup(name, repository ?? undefined, parent ?? undefined),
			renameRepositoryGroup: ([id, name]) => repositories.renameGroup(id, name),
			deleteRepositoryGroup: ([id]) => repositories.deleteGroup(id),
			moveRepositoryGroup: ([id, parent, before]) => repositories.moveGroup(id, parent, before),
			placeRepository: ([path, group, order]) => repositories.place(path, group, order ?? undefined),
			// Icons only change the settings file too. Setting one waits on the file picker or the network, so it is not timed out.
			listRepositoryAgents: () => repositories.listAgents(),
			listSidebarIcons: () => sidebarIcons.list(),
			readRemoteIconSource: ([path]) => sidebarIcons.remoteSource(path),
			// Read-only; the URLs lose their credentials before they leave this process and are never logged.
			listRemotes: ([path]) => listRemotes(path, candidate => repositories.includes(candidate)),
			takeReviewLink: () => reviewLinks.take(),
			setSidebarIcon: ([target, choice]) => sidebarIcons.set(target, choice),
			// Tags and header colors only change the settings file too, never Timber's metadata.
			listSidebarTags: () => sidebarTags.list(),
			setWorktreeTag: ([request]) => sidebarTags.setWorktreeTag(request),
			setHeaderColor: ([target, color]) => sidebarTags.setHeaderColor(target, color),
			// Port address templates only change the settings file too, never Timber's config.
			listPortAddresses: () => portAddresses.listPortAddresses(),
			setPortAddress: ([repository, template]) => portAddresses.setPortAddress(repository, template),
			listTags: async () => (await preferences.load()).tags,
			readPullSetting: async () => (await preferences.load()).pull,
			readShowIgnoredFiles: async () => (await preferences.load()).showIgnoredFiles,
			loadRepository: ([path]) => loadMarkedRepository(path),
			// Read-only, and still only for a repository the app lists.
			listBranches: ([repository]) => core.listBranches(repository),
			// What these answer holds what the command printed, which is private: never log it.
			newWorktree: ([request]) => worktrees.create(request),
			openWorktree: ([request]) => worktrees.open(request),
			rebaseWorktree: ([request]) => worktrees.rebase(request),
			runSyncAction: ([request]) => syncedByWindow(request),
			setWorktreeBase: ([request]) => worktrees.setBase(request),
			createPullRequest: ([request]) => createdByWindow(request),
			// Read-only Git, and only for a worktree Timber lists in a repository the app lists.
			readHeadSubject: ([request]) => worktrees.headSubject(request),
			loadLayout: () => layout.load(),
			saveLayout: ([next]) => layout.save(next),
			loadPreferences: () => preferences.load(),
			savePreferences: async ([change, repositoryAgents]) => {
				const before = await preferences.load();
				const result = await preferences.save(change, repositoryAgents);
				if (result.outcome === "saved") {
					if (!sameTimberChoice(before.timber, result.preferences.timber)) void lookForTimberAgain();
					configureFetching(result.preferences.fetch);
					applyZoom(result.preferences.zoom);
					applyAlertPreferences(result.preferences);
					// A screen of a phone that lists the agents, or the multiplexers beside them (issue 950), reads them again.
					if (JSON.stringify([before.agents, before.multiplexers]) !== JSON.stringify([result.preferences.agents, result.preferences.multiplexers])) tellPhone("agentsChanged", {});
				}
				return result;
			},
			// Looks for the saved agents' executables only; nothing starts (see ./terminals.ts).
			locateAgents: () => terminals.locateAgents(),
			listStartableAgents: () => startableAgents(),
			listSessionStarts: () => core.listSessionStarts(),
			readSetupWait: ([repository]) => readSetupWait(repository),
			// Runs the saved agents' status commands from the registry. Their output can hold an email address: only the state leaves (see ./agent-sign-in.ts).
			agentSignIns: () => signIns.read(),
			// Runs the saved agents' own clients for their plan limits, or asks Cursor with the person's key. Their answers can hold an account's id: only the windows leave (see ./agent-usage.ts).
			agentUsage: ([request]) => usage.read(request ?? {}),
			// Runs the row's own client once to use one of its resets. Only the outcome leaves (see ./agent-usage.ts).
			useUsageReset: ([{ name, attempt }]) => usage.useReset(name, attempt),
			// Which agents have a key, never the key itself (see ./agent-keys.ts).
			agentUsageKeys: async () => ({ agents: agentKeys.agents(), problem: agentKeys.problem() }),
			setAgentUsageKey: async ([{ agent, key }]) => {
				const before = agentKeys.key(agent);
				const problem = agentKeys.set(agent, key);
				if (problem === null) {
					const after = agentKeys.key(agent);
					usage.keyChanged(agent, after !== null && after !== before);
				}
				return { agents: agentKeys.agents(), problem };
			},
			// Reads and writes only the app's entries in an agent's file the registry names, for an agent a saved row runs (see ./status-hook-files.ts).
			statusHooks: () => statusHooks.list(),
			installStatusHook: ([request]) => statusHooks.install(request),
			removeStatusHook: ([request]) => statusHooks.remove(request),
			agentSkill: () => agentSkill.read(),
			changeAgentSkill: ([action]) => agentSkill.change(action),
			exportTheme: ([theme]) => themeFiles.exportTheme(theme),
			importTheme: () => themeFiles.importTheme(),
			// Answers the path the person picked, which is private: never log it.
			chooseSoundFile: () => chooseSoundFile(pickFile),
			// A preview from Settings. A custom path is checked again before it plays (see ./sounds.ts).
			playSound: ([choice]) => {
				const read = readSoundChoice(choice);
				return read === undefined ? Promise.resolve({ outcome: "missing" as const }) : sounds.play(read);
			},
			// Starts the editor from the saved setting only. The request names the worktree, never the command (see ./editor.ts).
			openInEditor: ([request]) => editor.open(request),
			showInFileManager: ([request]) => fileManager.show(request),
			readTimberSettings: ([request]) => timberSettings.read(request),
			// A save request can hold a login typed in Settings: never log it, or what Timber printed (see ./timber-settings.ts).
			saveTimberSettings: ([request]) => timberSettings.save(request),
			checkTimberConnection: ([request]) => timberSettings.check(request),
			// An agent's arguments can hold tokens: never log the answer.
			listWorkflows: ([repository]) => workflows.list(repository),
			readIssueTrackers: ([repository]) => issueTrackers.read(repository),
			readPullRequests: ([repository]) => pullRequests.read(repository),
			// Read-only: comments are other people's text, so the answer is never logged (see ./pull-request-comments.ts).
			readPullRequestComments: ([request]) => pullRequestComments.read(request),
			readIssue: ([request]) => issues.read(request),
			// Read-only: Timber lists who can review with its own login and changes nothing (see ./reviewers.ts).
			readReviewers: ([request]) => reviewers.read(request),
			// Lists the reviews on the review remote; Timber deletes its scratch copies (see ./reviews.ts).
			listReviews: ([request]) => reviews.list(request),
			// Deletes a review for everyone. The interface asks first, and Timber refuses anyone but the pull request's author.
			deleteReview: ([request]) => reviews.delete(request),
			// A branch's review on refs/timber/reviews, through Timber; reviews and decisions are other people's text, never logged (see ./review-artifacts.ts).
			readReview: ([request]) => reviewArtifacts.read(request),
			decideReview: ([request]) => reviewArtifacts.decide(request),
			syncReview: ([request]) => reviewArtifacts.sync(request),
			readReviewRound: ([request]) => reviewArtifacts.readRound(request),
			readReviewShot: ([request]) => reviewArtifacts.readShot(request),
			searchIssues: ([request]) => issueSearch.search(request),
			// Read-only: Timber lists issues with its own login and changes nothing (see ./issue-lists.ts).
			listIssues: ([request]) => issueLists.list(request),
			// Read-only, as listIssues: the custom filters of the repository's Jira board (see ./issue-lists.ts).
			listBoardFilters: ([request]) => issueLists.boardFilters(request),
			// Read-only, as listIssues: the saved Jira filters the login can see (see ./issue-lists.ts).
			listSavedFilters: ([request]) => issueLists.savedFilters(request),
			// Read-only, as listIssues: who an issue can be assigned to, for the board's Assign to menu (see ./issue-lists.ts).
			listIssuePeople: ([request]) => issueLists.people(request),
			listMilestones: ([request]) => issueLists.milestones(request),
			// Read-only, as listIssues: the statuses an issue can move to, a GitHub Project's Status options (see ./issue-statuses.ts).
			readIssueStatuses: ([request]) => issueStatuses.read(request),
			// Changes nothing: Timber refuses --any-direction without --status before reading a login (see ./issue-moves.ts).
			readMoveSupport: ([repository, tracker]) => moveSupport.read(repository, tracker),
			// Read-only, as listIssues: one issue's description, comments, and priority for its details panel (see ./issue-details.ts).
			readIssueDetails: ([request]) => issueDetails.read(request),
			readBackups: ([repository]) => backups.list(repository),
			// Restores into a new folder and branch; Timber never changes the backup or its source (see ./backups.ts).
			restoreBackup: ([request]) => backups.restore(request),
			// Backs up a listed worktree's paused rebase before the app sends its conflicts to an agent (see ./backups.ts).
			backupPausedRebase: ([request]) => backups.create(request),
			// Deletes one backup, only as the person confirmed it: Timber checks its digest first.
			deleteBackup: ([request]) => backups.remove(request),
			// Arenas whose header can take a color are remembered, and the colors of those gone are dropped (see ./sidebar-tags.ts).
			listArenas: ([repository]) => coloredArenas.list(repository),
			// Read-only: the start of Claude Code's transcripts, never written (see ./agent-worktrees.ts).
			agentWorktreeParents: ([repository]) => agentWorktreeParents(repository),
			// Only names and tools leave the main process, never a preset's command (see ./arenas.ts).
			listArenaPresets: ([repository]) => arenas.presets(repository),
			listArenaTools: ([repository]) => arenas.tools(repository),
			// Timber may run the tool to ask it; it never starts a task (see ./arenas.ts).
			listArenaModels: ([request]) => arenas.models(request),
			inspectArena: ([request]) => arenas.inspect(request),
			// The request holds the task: never log it (see ./arenas.ts).
			newArena: ([request]) => coloredArenas.create(request),
			// Removes the attempts other than the winner, only while no session of the app runs in one (see ./arenas.ts).
			pickArena: ([request]) => arenas.pick(request, windowPick.whyNot(request)),
			// Bots (see ./bots.ts). Records, instructions, comments, and field values are never logged.
			listBots: ([repository]) => listBots(repository),
			checkBot: ([repository, name, skip]) => bots.check(repository, name, skip),
			// Runs nothing for a bot that is off or not approved here, read inside the repository's turn.
			takeBot: ([repository, name, key, options]) => bots.take(repository, name, key, options ?? undefined),
			verifyBot: ([repository, name, worktree]) => bots.verify(repository, name, worktree),
			updateIssue: ([repository, key, update]) => bots.updateIssue(repository, key, update),
			// Writes the tracker only; the body goes in a temporary file only this user can read (see ./issue-create.ts).
			createIssue: ([repository, request]) => issueCreator.create(repository, request),
			newBot: ([repository, template, name]) => bots.create(repository, template, name),
			approveBot: ([repository, name, digest, workflowDigest]) => bots.approve(repository, name, digest, workflowDigest),
			setBotEnabled: ([repository, name, on]) => botSwitch.byWindow(repository, name, on),
			// What the Bots view shows, kept for the phones (see ./bot-overviews.ts). Never logged.
			shareBotOverview: ([repository, overview]) => core.shareBotOverview(repository, overview),
			readBotOverview: ([repository]) => core.readBotOverview(repository),
			botRecords: ([repository]) => bots.records(repository),
			retryBotKey: ([repository, name, key]) => bots.retry(repository, name, key),
			// The prompt is read here from Timber's list and the saved take, never sent by the window (see ./bots.ts).
			startBotAgent: ([request]) => bots.startAgent(request),
			// What is sent is read here from Timber's list and the saved take, never sent by the window (see ./bots.ts).
			openBotPullRequest: ([request]) => bots.openPullRequest(request),
			finishBot: ([request]) => bots.finish(request),
			// Slack (see ./slack-setup.ts). The tokens given are never logged, and no answer holds one.
			slackConnectStart: ([repository, bot, config]) => slackSetup.start(repository, bot, config ?? undefined),
			slackConnectFinish: async ([repository, bot, botToken, appToken]) => {
				const result = await slackSetup.finish(repository, bot, botToken, appToken);
				// Its approval lands after finish's last list, so list again to open its socket.
				if (result.outcome === "connected") void listBots(repository).catch(error => console.warn(`Could not list the bots of ${repository}: ${messageOf(error)}`));
				return result;
			},
			slackDisconnect: async ([repository, bot]) => {
				const result = await slackSetup.disconnect(repository, bot);
				if (result.outcome === "disconnected") slackBots.drop(repository, bot);
				return result;
			},
			slackState: ([repository, bot, app, owner]) => slackSetup.state(repository, bot, app, owner),
			// Issue mode (see ./slack-items.ts): a reply only in a thread a call was handed on for, or an item holds.
			slackReply: async ([repository, bot, thread, text]) => await slackItems.knows(repository, bot, thread, text)
				? slackBots.reply(repository, bot, { channel: thread.channel, threadTs: thread.threadTs }, text)
				: { outcome: "failed", message: `${bot} was not called in that Slack thread, so nothing was posted.` },
			slackItems: ([repository]) => slackItems.load(repository),
			putSlackItem: ([repository, item]) => slackItems.put(repository, item),
			removeSlackItem: ([repository, bot, key]) => slackItems.remove(repository, bot, key),
			// Read with the bot's own token; no answer holds one.
			slackMembers: ([repository, bot]) => slackSetup.members(repository, bot),
			// The window lists the bots again once added, which gives the socket the new callers.
			slackAddCallers: ([repository, bot, members]) => slackSetup.addCallers(repository, bot, Array.isArray(members) ? members.filter(member => typeof member === "string") : []),
			notifyBot: async ([notice]) => {
				if (!isBotNotice(notice) || !alertSettings.notify) return;
				desktopNotices.show({ session: botNoticeId(notice), title: notice.title, body: notice.body }, { withSound: false });
			},
			previewDone: ([request]) => done.preview(request),
			// Removes a worktree. Only ever with a preview that `previewDone` handed out (see ./done.ts).
			applyDone: ([request]) => done.apply(request),
			// Read-only Git, only in a worktree Timber lists (see ./file-changes.ts). A diff holds file contents: never log it.
			readFileChanges: ([request]) => core.readFileChanges(request),
			readFileDiff: ([request]) => fileChanges.diff(request),
			// The text of a file of that list, for the unchanged lines of its diff, never any other file (see ./changed-file.ts).
			readChangedFile: ([request]) => fileChanges.readChangedFile(request),
			readCommitHistory: ([request]) => core.readCommitHistory(request),
			readCommitFiles: ([request]) => core.readCommitFiles(request),
			readCommitFileDiff: ([request]) => core.readCommitFileDiff(request),
			readTrialSections: ([request]) => core.readTrialSections(request),
			// The app's own index writes, only with paths from the status read again (see ./file-changes.ts and ./git-writes.ts).
			stageFiles: ([request]) => core.stageFiles(request),
			unstageFiles: ([request]) => core.unstageFiles(request),
			discardFiles: ([request]) => fileChanges.discard(request),
			resolveConflict: ([request]) => core.resolveConflict(request),
			finishOperation: ([request]) => core.finishOperation(request),
			commitStaged: ([request]) => fileChanges.commit(request),
			// Runs the agent picked in the saved Settings, never one the window names. It holds file contents: never log it (see ./generate-text.ts).
			generateText: ([request]) => textGenerator.generate(request),
			stopGenerating: async ([id]) => textGenerator.stop(id),
			// Reads one file, only inside a worktree Timber lists, links included (see ./worktree-files.ts). It holds file contents: never log it.
			readWorktreeFile: ([request]) => worktreeFiles.read(request),
			readFileOutside: ([request]) => worktreeFiles.readOutside(request),
			readFileStamp: ([request]) => worktreeFiles.stamp(request),
			readImageFile: ([request]) => worktreeFiles.readImage(request),
			// Writes only that file, in place, and only a file that is there (see ./worktree-files.ts). It holds file contents: never log it.
			writeWorktreeFile: ([request]) => worktreeFiles.write(request),
			// Makes one new, empty file and the folders missing on the way, never over anything (see ./create-worktree-file.ts). Runs no Git.
			createWorktreeFile: ([request]) => worktreeFiles.create(request),
			// Lists one folder, only inside a worktree Timber lists, never following a link (see ./worktree-folders.ts). Git runs only to ask what it ignores.
			listWorktreeFolder: ([request]) => worktreeFolders.list(request),
			listWorktreeFiles: ([request]) => worktreeFileList.list(request),
			searchWorktreeText: ([request]) => worktreeTextSearch.search(request),
			// Read-only Git, only on a file a read would open (see ./line-blame.ts). It holds file contents: never log it.
			blameLine: ([request]) => lineBlame.read(request),
			// Read-only Docker and process table, only in a worktree Timber lists, never while the window is hidden (see ./ports.ts).
			readPorts: ([request]) => ports.read(request),
			listChops: ([request]) => chops.list(request),
			// Starts the person's shell with a chop's text typed in, the text read here, never sent by the window (see ./chops.ts).
			runChop: ([request]) => chops.run(request),
			readChopOptions: ([repository]) => core.readChopOptions(repository),
			listTerminals: () => core.listTerminals(),
			// Answered once per run, so a reloaded window shows no sleeping chip twice. Each chip starts with openTerminal, when it is shown, which checks it.
			takeSavedSessions: async () => {
				// A host slow to say hello has the sessions already: they are taken over first, so no saved one starts a second time.
				await hostClient?.slow();
				const saved = sessionLayout.take();
				showKeptSession();
				return saved;
			},
			savedSessionsElsewhere: async () => sessionLayout.elsewhere(),
			forgetSavedSessions: ([worktrees]) => sessionLayout.forget(worktrees),
			// The person closed a sleeping chip: it is forgotten, so the save at quit does not carry it.
			dropSavedSession: ([tag]) => sessionLayout.drop(tag),
			// Read-only: whether each session could come back whole if it slept now (see ./session-layout.ts).
			sleepable: async ([sessions]) => sessionSleep.sleepable(sessions),
			// Ends only sessions that can come back in their conversations, after telling the window (see ./session-sleep.ts).
			sleepSessions: ([request]) => sessionSleep.sleep(request),
			// Read-only: the worktrees where an agent sleeps, for a phone (issue 920).
			listSleepingAgents: async () => sessionLayout.sleepingAgents(),
			// After an arena's winner took its name (issue 530): its sleeping chips go to the worktree at its new folder.
			moveSavedSessions: async ([from, to]) => sessionLayout.move(from, to),
			// The window's pane layout of a worktree, kept with its saved sessions (issue 840).
			reportPanes: async ([worktree, panes]) => sessionLayout.panes(worktree, panes),
			setSnoozed: async ([worktree, snoozed]) => {
				if (typeof worktree === "string" && worktree !== "") sessionLayout.snooze(worktree, snoozed === true);
			},
			// Starts a shell, an agent from the saved Settings, or timber rebase, only in a worktree Timber lists (see ./terminals.ts).
			async openTerminal([request]) {
				// What came of opening a saved session again tells the quit save whether to keep the saved one.
				try {
					const result = await core.openTerminal(request);
					sessionLayout.restored(request.restore, result.outcome);
					return result;
				} catch (error) {
					sessionLayout.restored(request.restore, "failed");
					throw error;
				}
			},
			readTerminal: ([id]) => core.readTerminal(id),
			renameTerminal: ([id, name]) => core.renameTerminal(id, name),
			closeTerminal: ([id]) => core.closeTerminal(id),
			confirmQuit: async ([options]) => {
				await quitGuard.confirm(options?.stopKept === true ? { stopKept: true } : undefined);
			},
			keptSessionsPlan: async () => {
				// A host that is there but was not attached to (the launch attach was too slow) is looked for now, so its sessions are counted and can be stopped.
				await hostClient?.look().catch(() => undefined);
				return { available: keptUnavailable === null, reason: keptUnavailable, kept: hostClient?.count() ?? 0, foreign: hostClient?.foreign() ?? 0 };
			},
			stopKeptSessions: () => terminals.stopKept(),
			writeClipboard: ([text]) => Utils.clipboardWriteText(text),
			readClipboard: () => Utils.clipboardReadText(),
			// Only web links, to the person's browser, never through a shell (see ./open-link.ts).
			openLink: ([url]) => openWebLink(url),
			fetchStatuses: async () => fetcher.statuses(),
			// Writes only remote-tracking refs, and never asks for credentials (see ./fetcher.ts).
			fetchNow: ([repository]) => fetcher.fetchNow(repository),
			uninstallPlan: () => uninstaller.plan(),
			// Removes the app, and its settings only when asked. Then the app quits (see ./uninstall.ts).
			uninstall: async ([request]) => {
				// Kept sessions end first, awaited: their host and its folders are the app's, and go with it.
				const stopped = await terminals.stopKept();
				if (stopped.outcome === "failed") return { outcome: "failed", message: `The sessions kept running in the background did not end, so nothing was removed: ${stopped.message}` };
				return uninstaller.uninstall(request);
			},
			restartPlan: () => restarter.plan(),
			// Quits, ending every terminal without asking again, and starts the same app again (see ./restart.ts).
			restart: () => restarter.restart(),
			appUpdate: () => appUpdates.current(),
			// Answers at once; the download that may follow is told through appUpdateChanged.
			checkForAppUpdate: () => {
				void appUpdates.check();
				return appUpdates.current();
			},
			// Restarts only when asked, and while sessions run only once the person agreed (see ./app-updates.ts).
			installAppUpdate: ([request]) => appUpdates.install(request),
			phoneBridgeStatus: async () => phoneStatus(),
			setPhoneBridge: async ([{ enabled }]) => setPhoneBridgeNow(enabled),
			setPhoneNotify: async ([{ trigger, enabled }]) => setPhoneNotifyNow(trigger, enabled),
			setPhonePermission: async ([{ permission, enabled }]) => setPhonePermissionNow(permission, enabled),
			testPhoneNotify: ([{ id }]) => phonePush.test(id),
			newPhoneOffer: async () => {
				if (phoneBridge === null) throw new Error("The phone bridge is not running. Turn on Let phones connect first.");
				return phoneBridge.newOffer();
			},
			listPhones: async () => phonesNow(),
			revokePhone: async ([{ id }]) => {
				// Its files not sent go in both cases: the bridge, when it runs, does it too.
				phoneUploads.forget(id);
				if (phoneBridge) phoneBridge.revoke(id);
				else if (phonePairing.revoke(id)) tellPhones();
				return phonesNow();
			},
			// Writes only the session's input, as one bracketed paste (see ./terminals.ts).
			pasteTerminal: async ([id, text]) => terminals.paste(id, text),
		},
		messages: {
			writeTerminal: ({ id, data }) => terminals.write(id, data),
			resizeTerminal: ({ id, cols, rows }) => {
				terminals.resize(id, cols, rows);
				// The window sizes a terminal's rows and its own columns; the phones following it draw at the size it has, lent columns included.
				tellPhoneTerminal("a terminal's size", bridge => bridge.resized(id));
			},
			terminalDrawn: ({ id, seq }) => terminals.drawn(id, seq),
			attend: next => {
				// Phones are pushed with the desktop in front too (issue 460), so only a session coming forward counts as seen.
				const opened = openedSession(attention, next);
				attention = next;
				// The selected worktree and its shown chip, for the save at quit.
				sessionLayout.attend(next);
				alerts.review();
				phoneAlerts.review();
				if (opened !== null) seeSession(opened);
				watching.window(next);
				// The selected worktree is event driven while the window shows, as a phone's is: no wait for the next check.
				void worktreeEdits.want("window", editPlaceOf(next));
			},
			windowReady: () => windowReveal.ready(),
			watchWorktreeFolders: ({ folders }) => void worktreeFolders.watch(folders),
			watchShownFiles: watch => void shownFiles.watch(watch).catch(error => console.warn(`Could not watch the files in tabs: ${messageOf(error)}`)),
			stopWorktreeTextSearch: () => worktreeTextSearch.stop(),
			unsavedFiles: ({ count, worktrees }) => {
				unsavedFiles = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
				unsavedWorktrees = worktrees;
			},
			forcePushSeen: ({ repository, branch, at }) => {
				if (fetcher.acknowledge(repository, branch, at)) refreshPolicy.changed(repository);
			},
			statusSeen: ({ id, kind }) => terminals.see(id, kind),
			reviewSeen: ({ repository, branch, round }) => {
				if (reviewsSeen.see(repository, branch, round)) refreshPolicy.changed(repository);
			},
		},
	} satisfies BunHandlers,
});

// Pass every reported change on to the interface, which reloads that repository.
repositoryChanges.subscribe(path => tell(`a change in ${path}`, () => rpc.send.repositoryChanged({ path })));

/**
 * A different newest Timber release, or another Timber chosen in Settings: look for Timber again, and tell the
 * window, which asks for the new answer.
 */
async function lookForTimberAgain(): Promise<void> {
	console.log(describeTimberStatus(await timber.refresh()));
	tell("the Timber status", () => rpc.send.timberChanged({}));
}
const checkTimberRelease = (check: Promise<boolean>) => void check.then(changed => changed ? lookForTimberAgain() : undefined);
checkTimberRelease(releaseAtStart);
// A timer: a new Timber release is published elsewhere and nothing tells this app, so it asks now and then.
setInterval(() => checkTimberRelease(timberRelease.check()), TIMBER_RELEASE_INTERVAL_MS);
// Agents idle for longer than Settings allow are put to sleep (issue 533). Off unless chosen in Settings, Agents. A timer: time passing is what it waits for, and with Never the tick returns at once.
setInterval(() => void sessionSleep.tick().catch(error => console.warn(`Could not put idle sessions to sleep: ${messageOf(error)}`)), IDLE_CHECK_MILLISECONDS);

/*
 * A newer release of the app is looked for a little after start, so it never competes with the first listing, and
 * then every six hours: a timer, since nothing tells the app that one was published. A look that fails, for example offline, only says so in Settings, About.
 */
const APP_UPDATE_FIRST_LOOK_MS = 30_000;
const APP_UPDATE_INTERVAL_MS = 6 * 60 * 60 * 1000;
setTimeout(() => void appUpdates.check(), APP_UPDATE_FIRST_LOOK_MS);
setInterval(() => void appUpdates.check(), APP_UPDATE_INTERVAL_MS);

// Quitting while terminals run waits for the person (see ./quit-guard.ts). When it goes ahead, the open sessions are saved,
// then every session ends with it, then everything else stops (see ./shutdown.ts).
// SIGINT and SIGTERM arrive here as the same request: the app's code runs in a Worker, where signal listeners never run,
// and Electrobun's native side turns the signal into a quit request. So they ask too.
Electrobun.events.on("before-quit", event => shutdown.beforeQuit(event as QuitEvent));

/*
 * The phone bridge (see docs/phone.md), only while phone.json says phones may connect (Settings, Phone). Otherwise
 * nothing listens. It serves the phone page the build copied beside the main process, and calls the same handlers as
 * the window. One that cannot start says why in the status, and the app runs on without it. It writes only
 * "Phone bridge on at host:port."; the pairing link, tokens, and keys are never logged.
 */
/** Why the bridge is off although phones may connect, for the status. */
let phoneProblem: string | null = null;

function phonesNow(): PairedPhone[] {
	const live = phoneBridge?.connectedIds() ?? new Set<string>();
	return phonePairing.list().map(phone => ({ ...phone, connected: live.has(phone.id) }));
}

const tellPhones = () => tell("the paired phones", () => rpc.send.phonesChanged({ phones: phonesNow() }));

/** Why there is no https address although Tailscale is on, for the status. */
let secureProblem: string | null = null;
/** Keeps the https listener in step with Tailscale while the bridge runs (see ./phone-secure.ts). */
let secureKeeper: SecureKeeper | null = null;

const phoneStatus = (): PhoneBridgeStatus => bridgeStatus(phonePairing, phoneBridge, phoneProblem, secureProblem);

const tellPhoneStatus = () => tell("the phone bridge's status", () => rpc.send.phoneStatusChanged(phoneStatus()));

/** A paired phone watches the workspace: while one is connected, changes reach it with the window hidden. */
const watchPhones = () => watching.phone((phoneBridge?.connectedIds().size ?? 0) > 0);

function stopPhoneBridgeNow(): void {
	secureKeeper?.stop();
	secureKeeper = null;
	secureProblem = null;
	phoneBridge?.stop();
	phoneBridge = null;
	watchPhones();
}

/** Applies what a finished secure check decided: with neither address working the bridge is off, for the Wi-Fi's reason. */
function applySecureCheck({ stop, phoneProblem: stopped, secureProblem: note }: ReturnType<typeof afterSecureCheck>): void {
	if (stop) {
		stopPhoneBridgeNow();
		phoneProblem = stopped;
	} else secureProblem = note;
	tellPhoneStatus();
}

function startPhoneBridgeNow(): void {
	phoneProblem = null;
	if (phoneBridge !== null || phonePairing.problem() !== null) return;
	const { host: lanHost, lanReason } = wifiOrNone(phoneHost(process.env, networkInterfaces()));
	// With no Wi-Fi address the bridge may still listen over https through Tailscale, so it starts with no http listener.
	const started = startedBridge(lanHost, host => startPhoneBridge({
		host,
		pageFolder: join(import.meta.dir, "..", "views", "phone"),
		handlers: phoneHandlers({
			listRepositories: () => listMarkedRepositories(),
			listTerminals: () => terminals.list(),
			listSidebarTags: () => sidebarTags.list(),
			listTags: async () => (await preferences.load()).tags,
			listStartableAgents: () => startableAgents(),
			listSessionStarts: () => core.listSessionStarts(),
			listWorkflows: path => workflows.list(path),
			readSetupWait: path => readSetupWait(path),
			worktrees: { ...worktrees, pullRequest: createdByPhone },
			sidebarTags,
			chops,
			readChopOptions: repository => core.readChopOptions(repository),
			readIssueTrackers: path => issueTrackers.read(path),
			listIssues: request => issueLists.list(request),
			searchIssues: request => issueSearch.search(request),
			readMoveSupport: (repository, tracker) => moveSupport.read(repository, tracker),
			readIssueStatuses: request => issueStatuses.read(request),
			updateIssue: (repository, key, update) => bots.updateIssue(repository, key, update),
			readBranches: path => readBranches(path),
			includes: path => repositories.includes(path),
			loadRepository: path => loadMarkedRepository(path),
			fileChanges,
			terminals,
			runSyncAction: request => syncedByPhone(request),
			readPullSetting: async () => (await preferences.load()).pull,
			readShowIgnoredFiles: async () => (await preferences.load()).showIgnoredFiles,
			files: worktreeFiles,
			find: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
			folders: worktreeFolders,
			fileList: worktreeFileList,
			textSearch: phoneTextSearch,
			commitHistory: phoneCommitHistory,
			listRepositoryGroups: () => repositories.listGroups(),
			reorderRepositories: order => repositories.reorder(order),
			reorderWorktrees: (repository, order) => repositories.reorderWorktrees(repository, order),
			placeRepository: (path, group, order) => repositories.place(path, group, order),
			moveRepositoryGroup: (id, parent, before) => repositories.moveGroup(id, parent, before),
			readPullRequests: repository => pullRequests.read(repository),
			readPullRequestComments: request => pullRequestComments.read(request),
			readIssue: request => issues.read(request),
			readIssueDetails: request => issueDetails.read(request),
			fetchStatuses: async () => fetcher.statuses(),
			fetchNow: repository => fetcher.fetchNow(repository),
			// Issue 914: the permission is read again at each write, and the folders, the add, and the removal are the window's own.
			mayChangeRepositories: () => phonePairing.permissions().repositories,
			listHostFolders: request => hostFolders.list(request),
			unsavedOnDesktop: () => unsavedFiles,
			addRepositoryFolder: async ({ folder }, whyNot) => {
				const result = await addConfinedFolder(hostFolders, repositories, folder, whyNot);
				if (result.outcome === "added") await afterRepositoryAdded();
				return result;
			},
			removeRepository: (path, whyNot) => removeListedRepository(path, whyNot),
			// Issue 920. A phone's pick is run by the window's own pick, so the winner's sessions sleep and wake as they do there.
			listArenas: repository => arenas.list(repository),
			inspectArena: request => arenas.inspect(request),
			listSleepingAgents: async () => sessionLayout.sleepingAgents(),
			pickArena: windowPick.pick,
			readBotOverview: repository => core.readBotOverview(repository),
			setBotEnabled: (repository, name, on, whyGone) => botSwitch.byPhone(repository, name, on, whyGone),
			// Issue 458: the permission and the window's unsaved text are asked again right before Timber or Git runs.
			done,
			mayRemove: () => phonePairing.permissions().removal,
			unsavedWorktrees: () => unsavedWorktrees,
			changed: heard,
		}),
		// Read once: whether a pseudo terminal can start is fixed for the platform while the app runs.
		terminals: {
			snapshot: id => terminals.read(id), size: id => terminals.size(id), unsupported: terminals.unsupported(),
			// A phone turned sideways lends columns: the window hears it through the session's record, every following phone through its size.
			lend: (id, cols) => {
				terminals.lend(id, cols);
				tellPhoneTerminal("a terminal's size", bridge => bridge.resized(id));
			},
		},
		log: text => console.log(text),
		pairing: phonePairing,
		onSeen: session => {
			seeSession(session);
			// Read on a phone is read on the desktop and on every other phone (issue 815).
			terminals.see(session);
		},
		held: () => keptSessionsKnown ? [...new Set([...phoneAlerts.held(), ...phoneBells.held()])] : null,
		uploads: phoneUploads,
		fileSaves: phoneFileSaves,
		edits: worktreeEdits,
		onChange: () => {
			tellPhones();
			watchPhones();
		},
	}), text => console.warn(text));
	if ("problem" in started) {
		phoneProblem = started.problem;
		return;
	}
	const bridge = started.bridge;
	phoneBridge = bridge;
	// Tailscale is asked in the background, so the Wi-Fi address is up at once.
	secureKeeper = startSecureKeeper({
		bridge,
		tailscale: createTailscale({ folder: phoneTlsFolder(settingsFile) }),
		onDone: ({ secured, problem }) => {
			if (phoneBridge !== bridge) return;
			applySecureCheck(afterSecureCheck({ secured, problem, wifiHost: bridge.host, lanReason }));
		},
	});
	void secureKeeper.check();
}

function setPhoneNotifyNow(trigger: PhoneTrigger, enabled: boolean): PhoneBridgeStatus {
	if (!setNotifyFor(phonePairing, trigger, enabled)) return phoneStatus();
	// What `readPush` answers as `enabled`, for a screen of a phone that shows it.
	tellPhone("pushChanged", { enabled: phonesNotified(phonePairing) });
	phoneAlerts.review();
	tellPhoneStatus();
	return phoneStatus();
}

function setPhonePermissionNow(permission: PhonePermission, enabled: boolean): PhoneBridgeStatus {
	if (!setPermissionFor(phonePairing, permission, enabled)) return phoneStatus();
	tellPhone("permissionsChanged", phonePairing.permissions());
	tellPhoneStatus();
	return phoneStatus();
}

function setPhoneBridgeNow(enabled: boolean): PhoneBridgeStatus {
	if (phonePairing.problem() !== null) return phoneStatus();
	phonePairing.setEnabled(enabled);
	phoneAlerts.review();
	if (enabled) startPhoneBridgeNow();
	else {
		stopPhoneBridgeNow();
		phoneProblem = null;
		tellPhones();
	}
	return phoneStatus();
}

repositoryChanges.subscribe(path => tellPhone("repositoryChanged", { path }));

// What the sidebar draws from the settings file: told to the window and the phones whenever a save changed it (issue 867).
// Nothing while TIMBER_APP_REPOS names the list, since the file does not decide it then.
settings.onSaved(createSidebarChanges({
	overridden: () => overrideRepositoryPaths(process.env) !== null,
	tellWindow: state => tell("a change of the sidebar", () => rpc.send.sidebarChanged(state)),
	tellPhones: state => tellPhone("sidebarChanged", state),
}));

// How a phone lists or runs chops (issue 916): told whenever a save changed it. The window reads its own preferences.
settings.onSaved((before, after) => {
	if (chopOptionsDiffer(before, after)) tellPhone("chopOptionsChanged", {});
});

// A repository that left the list ends the watches of its worktrees (issue 867). Nothing while TIMBER_APP_REPOS names the list.
settings.onSaved((before, after) => {
	if (overrideRepositoryPaths(process.env) !== null) return;
	const paths = after.repositories.map(entry => entry.path);
	if (before.repositories.map(entry => entry.path).join("\0") === paths.join("\0")) return;
	worktreeEdits.keepRepositories(paths);
});

if (phonePairing.problem() !== null) console.warn(`The phone bridge is off: ${phonePairing.problem()}`);
else if (phonePairing.enabled()) startPhoneBridgeNow();

/** A notice was clicked while the app was closed: once the window took the saved sessions, show that session. */
function showKeptSession(): void {
	const id = pendingShow;
	const handoffs = pendingHandoffs;
	pendingShow = null;
	pendingHandoffs = [];
	if (id === null && handoffs.length === 0) return;
	setTimeout(() => {
		for (const handoff of handoffs) tell("a handed-off worktree", () => rpc.send.worktreeHandedOff(handoff));
		if (id !== null) tell("a session to show", () => rpc.send.showSession({ id }));
	}, 100);
}

/** The usable area of each display, the primary one first. Empty when the displays cannot be read. */
function displayAreas(): WindowFrame[] {
	try {
		const displays = [...Screen.getAllDisplays()].sort((one, other) => Number(other.isPrimary) - Number(one.isPrimary));
		return displays.map(display => display.workArea.width > 0 && display.workArea.height > 0 ? display.workArea : display.bounds);
	} catch {
		return [];
	}
}

/*
 * The window opens where it was and as large as it was (see docs/architecture.md, "The saved window"). It is read
 * again once it has been still after a move or a resize, and that is saved.
 */
const windowMemory = createWindowMemory({
	settings,
	read: () => ({ frame: mainWindow.getFrame(), maximized: mainWindow.isMaximized(), fullScreen: mainWindow.isFullScreen() }),
});
const savedWindow = await windowMemory.load();

/*
 * Sessions the host kept while the app was away are taken over before the window opens, so the window lists them at once:
 * each takes the place of the saved chip it was (see ./session-layout.ts), with the output it kept.
 */
if (hostClient !== null) {
	// Sessions found by any later connect (a slow launch attach, a host that came back) are taken over and shown as these are.
	hostClient.onAttached(found => {
		terminals.adopt(found.sessions, session => sessionLayout.adopted(session));
		if (found.show !== null) pendingShow = found.show;
	});
	hostClient.onHandoff(handoff => tell("a handed-off worktree", () => rpc.send.worktreeHandedOff(handoff)));
	const attached = await hostClient.attach().catch(() => null);
	if (attached !== null) {
		terminals.adopt(attached.sessions, session => sessionLayout.adopted(session));
		// Records `timber new` handed over while the app was closed are opened once the window can take them, as when it was open.
		pendingHandoffs = attached.handoffs;
		pendingShow = attached.show;
	}
	// A host slow to answer has its sessions taken over first; with no host there is nothing to wait for.
	void hostClient.slow().finally(() => void (keptSessionsKnown = true));
	pushHostSettings();
	void restarter.launch().then(launch => {
		hostLaunch = launch;
		pushHostSettings();
	});
} else keptSessionsKnown = true;

/* The saved theme is on the page before it is first drawn (see docs/architecture.md, "Themes"). */
const startingPreferences = await preferences.load().catch(() => defaultPreferences());

const mainWindow = new BrowserWindow({
	title: APP_NAME,
	url: await mainViewUrl(),
	preload: themePreload(themeStyleSheet(startingPreferences.theme, availableThemes(startingPreferences.customThemes))),
	// Shown once the interface has drawn itself in the saved theme (see ./window-reveal.ts).
	hidden: true,
	frame: fitWindowFrame(savedWindow?.frame ?? DEFAULT_WINDOW_FRAME, displayAreas()),
	rpc,
	// Files dropped on the window never open in it, even when WebKitGTK goes to one whatever the page does,
	// as with a drop of several files on Linux; the interface pastes their paths instead (src/mainview/path-drop.ts).
	navigationRules: JSON.stringify(["^file://*"]),
});
applyWindowIcon(mainWindow.ptr);
const windowReveal = createWindowReveal(by => {
	mainWindow.show();
	// Maximized only once shown: on Linux a window maximized while hidden shows at its normal size while
	// still counting as maximized, so the first click on the maximize button did nothing visible.
	if (savedWindow?.maximized) mainWindow.maximize();
	if (by === "fallback") console.warn("The interface did not say it was drawn, so the window was shown anyway.");
});
// A review link that arrives brings the window forward, once it shows, and the interface takes it.
reviewLinks.connect(() => {
	if (windowReveal.shownBy() !== null) {
		try {
			mainWindow.activate();
		} catch {
			// The link still waits for the window.
		}
	}
	tell("a review link", () => rpc.send.reviewLinkArrived({}));
});
mainWindow.on("resize", () => windowMemory.changed());
mainWindow.on("move", () => windowMemory.changed());

/** Draw the interface at this zoom (see docs/architecture.md, "Interface zoom"). The window stays usable when it fails. */
function applyZoom(zoom: number): void {
	try {
		mainWindow.setPageZoom(zoom);
	} catch (error) {
		console.warn(`Could not set the zoom: ${messageOf(error)}`);
	}
}
applyZoom(startingPreferences.zoom);
// Closing the last window quits the app, so it asks the same question first.
mainWindow.on("will-close", event => {
	if (!quitGuard.mayQuit()) (event as QuitEvent).response = { allow: false };
});

/*
 * The desktop test's control channel (issue 926, ./test-control.ts): only in a development build started with
 * TIMBER_APP_TEST_CONTROL set. The channel is read again here with no fallback, so a build whose channel cannot be
 * read never starts it.
 */
startTestControlFor(await Updater.localInfo.channel().catch(() => null), process.env, {
	runInPage: script => (rpc.request as unknown as { evaluateJavascriptWithResponse: (params: { script: string }, options: { maxRequestTime: number }) => Promise<unknown> })
		.evaluateJavascriptWithResponse({ script }, { maxRequestTime: 2000 }),
	sessions: () => terminals.list(),
	read: id => terminals.read(id),
	write: (id, data) => terminals.write(id, data),
	quit: options => quitGuard.confirm(options.stopKept ? { stopKept: true } : undefined),
});
