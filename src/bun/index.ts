// First, before Electrobun loads: chooses how WebKitGTK draws (see webkit-rendering.ts).
import { renderingAtStart } from "./webkit-rendering-setup";
import { existsSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir, hostname, networkInterfaces, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import Electrobun, { ApplicationMenu, BrowserView, BrowserWindow, Screen, Session, Updater, Utils } from "electrobun/main";
import type { AgentSetting } from "../shared/agent";
import { APP_IDENTIFIER, APP_NAME, APP_VERSION } from "../shared/app-info";
import { type RepositoryFetch, fetchEnded } from "../shared/git-fetch";
import { commandStyleOn, setCommandStyle } from "../shared/command-style";
import type { BotList } from "../shared/bots";
import { type Preferences, defaultPreferences } from "../shared/preferences";
import { sameTimberChoice } from "../shared/timber-choice";
import { readSoundChoice } from "../shared/sound-setting";
import { waitingCount } from "../shared/session-status";
import { quitGroupsOf } from "../shared/terminal";
import type { AppRPC, BunHandlers } from "../shared/rpc";
import { availableThemes, themeStyleSheet } from "../shared/theme";
import { DEFAULT_WINDOW_FRAME, type WindowFrame, fitWindowFrame } from "../shared/window-frame";
import { repositoryChanges } from "./changes";
import { createDone } from "./done";
import { createEditorLauncher } from "./editor";
import { createFileManagerOpener } from "./file-manager";
import { createGitRunner } from "./fetch-git";
import { createMergeBaseWriter } from "./merge-base";
import { createFetcher } from "./fetcher";
import { createSyncActions } from "./sync-actions";
import { createMergeMachine } from "./auto-merge";
import { createAlignReader } from "./align";
import { createForcePushReader } from "./force-push";
import { createBaseRefs } from "./base-refs";
import { type HandoffFolder, forgetInheritedHandoff, openHandoffFolder } from "./handoffs";
import { CREW_VARIABLE } from "../shared/crew";
import { knowsKeptSessions } from "./crew";
import { type StatusFolder, openStatusFolder } from "./status-files";
import { type QuitEvent, createShutdown } from "./shutdown";
import { createStatusHookFiles } from "./status-hook-files";
import { statusHookName } from "../shared/status-hooks";
import { createSavedForcePushes } from "./force-pushes";
import { createChops } from "./chops";
import { chopOptionsDiffer } from "../shared/chop-options";
import { createSavedChopApprovals } from "./chop-approvals";
import { createChopsWatcher } from "./chops-watcher";
import { createTextGenerator } from "./generate-text";
import { createSignInReader } from "./agent-sign-in";
import { createAgentKeys, agentKeysFilePath } from "./agent-keys";
import { shakeHands } from "./computer-link";
import { computersFilePath, createComputerStore } from "./computers";
import { COMPUTER_NAME_LENGTH, computerPartition, createComputers } from "../shared/computers";
import { type ComputerWebview, createComputerViews, removeStorageFolders, storageBases } from "./computer-views";
import { createKeyPlaces, createKeyUnlock, createSecretKeeper, forgetSecretFiles, systemKeyring } from "./secret-store";
import { createUsageReader } from "./agent-usage";
import { createShownLimits, readAnew } from "./shown-limits";
import { foundNames, readSetupWaitWith } from "../shared/setup-wait";
import { createWorktreeFiles } from "./worktree-files";
import { createWorktreeTextReplace } from "./worktree-text-replace";
import { createWorktreeFolders } from "./worktree-folders";
import { createShownFiles } from "./shown-files";
import { createWorktreeEdits } from "./worktree-edits";
import { createEventHub } from "./event-hub";
import { afterAnswer, createPullRequestChanges } from "./pull-request-changes";
import type { EngineEventName } from "../shared/engine-events";
import { sameSidebarState, sidebarStateOf } from "../shared/sidebar-state";
import type { CreatePullRequestRequest } from "../shared/timber-pr";
import type { SyncActionRequest } from "../shared/sync-actions";
import { createWorktreeFileList } from "./worktree-file-list";
import { createLineBlame } from "./line-blame";
import { createPorts } from "./ports";
import { createContainers } from "./containers";
import { createWorktreePaths, listWorktreePaths } from "./worktree-paths";
import { overrideRepositoryPaths, readBranches } from "./git-engine";
import { createSavedLayout } from "./layout";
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
import { createCheckLogReader } from "./check-log";
import { createPullRequestReader } from "./pull-requests";
import { createPullRequestCommentsReader } from "./pull-request-comments";
import { createPullRequestHistoryReader } from "./pull-request-history";
import { createHostFolders } from "./host-folders";
import { readReviewRemote } from "./review-rounds";
import { ownEntry } from "../shared/review-artifact";
import type { ReviewSeen } from "../shared/review-rounds";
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
import { createRepositoryUpkeep } from "./repository-upkeep";
import { createShownListings } from "./shown-listings";
import { createHostClient } from "./kept-sessions";
import { findHostPaths, keptSessionsUnavailable } from "./host-paths";
import { removeHostFiles, windowsLaunch } from "./windows-host";
import { windowsSecurity } from "./windows-security";
import type { HostLaunch } from "../shared/host-protocol";
import type { WorktreeHandoff } from "../shared/handoff";
import { claudeConfigFolder, conversationExists, conversationFinders, conversationLists, conversationOfProcess, typedConversationFinders } from "./agent-conversations";
import { createForegroundWatch, readForeground } from "./foreground";
import { createWindowsForegroundWatch, readWindowsForeground } from "./windows-foreground";
import { createTerminalRecordings } from "./terminal-recordings";
import { createTypedWatch } from "./typed-watch";
import { createSessionLayout, sessionsFilePath } from "./session-layout";
import { createSessionsOwner } from "./sessions-owner";
import { IDLE_CHECK_MILLISECONDS, createSessionSleep } from "./session-sleep";
import { clickedSession, createDesktopNotices } from "./desktop-notices";
import { type AlertSettings, type Muting, botNoticeId, isBotNotice, stuckChecksNotice, clickedNoticeSession, crewNoticeRepository } from "../shared/status-notices";
import { createCrewAlertRunner } from "../shared/crew-notices";
import { orchestratorSession } from "../shared/orchestrator";
import { sessionBusAddress } from "./dbus";
import { connectNotificationServer } from "./notification-server";
import { bundledSoundsFolder, chooseSoundFile, createSoundPlayer } from "./sounds";
import { createDeskAlerts } from "./alert-actions";
import { createThemeFiles } from "./theme-files";
import { themePreload } from "./theme-preload";
import { createTimberSettings } from "./timber-settings";
import { createAgentSkill } from "./agent-skill";
import { createUninstaller } from "./uninstall";
import { SPEECH_MODEL } from "../shared/speech";
import { createSpeechService, followSpeechSwitch } from "../shared/speech-service";
import { createSpeechEngine } from "./speech-engine";
import { createSpeechModelStore, speechFolder } from "./speech-model";
import { createWindowMemory } from "./window-memory";
import { installMacAppMenu } from "./app-menu";
import { applyWindowIcon, windowIconFile } from "./window-icon";
import { connectToastHost } from "./windows-toasts";
import { createWindowReveal } from "./window-reveal";
import { createWorktreeCommands } from "./worktree-commands";
import { createDispatchedWorkers } from "./dispatched-workers";
import { dispatchesForPhone } from "../shared/dispatch";
import type { Orchestration } from "../shared/orchestration-wiring";
import { type EngineCoreParts, createEngineCore, windowRequests } from "./engine-core";
import { applyForPhone } from "./phone-removal";
import { createRemovals } from "./removals";
import { endWorktreeSessions } from "./worktree-sessions";
import { createAppOrchestration, createListParts, createSessionParts, createWakes, createLandingParts } from "./engine-parts";
import { createBackupCommands } from "./backups";
import { createBranchDelete } from "./branch-delete";
import { createArenaCommands } from "./arenas";
import { createAgentWorktreeParents, createAgentWorktreeReader } from "./agent-worktrees";
import { createSavedBotApprovals } from "./bot-approvals";
import { createSavedBotRecords } from "./bot-worktrees";
import { createBotCommands } from "./bots";
import { createBotSwitch } from "./bot-overviews";
import { createSlackApi } from "./slack-api";
import { createSlackAnswers, withAnswerModes } from "./slack-answer";
import { createSlackBots } from "./slack-bots";
import { createSavedSlackItems } from "./slack-items";
import { createSlackSetup } from "./slack-setup";
import { createSavedWatchRecords } from "./watch-records";
import { createWatchRunner } from "./watch-runner";
import { createSlackTokens, slackTokensFilePath } from "./slack-tokens";
import { createRepositoryTurns } from "./repository-turns";
import { createWorkflowReader } from "./workflows";
import { createIssueTrackerReader } from "./issue-trackers";
import { createSidebarIcons } from "./sidebar-icons";
import { arenasWithColors, createSidebarTags } from "./sidebar-tags";
import { createPortAddresses } from "./port-addresses";
import { createPhoneFileSaves } from "./phone-file-saves";
import { createPhoneAttempts } from "./phone-attempts";
import { hidesInput } from "./hidden-input";
import { createPhoneClips } from "./phone-clips";
import { createPhoneUploads, phoneUploadsFolder } from "./phone-uploads";
import { createPhoneReports, phoneReportsFolder } from "./phone-reports";
import { type PhoneBridge, phoneHost, startPhoneBridge } from "./phone-bridge";
import { createPhonePairing, phoneFilePath, phonesNotified, setNotifyFor, setPermissionFor } from "./phone-pairing";
import { createBellLimiter, createPhonePush, phoneAlertSettings } from "./phone-push";
import { createPhoneSwitch } from "./phone-switch";
import { createTailscale, phoneTlsFolder } from "./tailscale";
import { PERMISSION_REFUSED, type PairedPhone, type PhoneBridgeStatus, type PhonePermission, type PhoneTrigger } from "../shared/phone/settings";
import { phoneHandlers, phoneRemovalSources } from "./phone-handlers";
import { WINDOW_PICK_TIME_LIMIT_MS, createWindowPick } from "./window-pick";
import { createWatching } from "./watching";
import { messageOf } from "../shared/error-message";
import { createReviewLinkInbox } from "./review-link-inbox";
import { listRemotes } from "./remotes";
import { TEST_CONTROL_VARIABLE, startTestControlFor } from "./test-control";
import { applyLoginPath } from "./login-path";
import { WINDOW_PING_LIMIT_MS, WINDOW_PING_SCRIPT, createWindowRecovery } from "./window-recovery";

// A handoff folder inherited from the terminal the app was started in belongs to another run: no command the app runs gets it.
forgetInheritedHandoff(process.env);
// As is the crew folder of a session of another run.
delete process.env[CREW_VARIABLE];
// macOS: the Dock starts the app with a short PATH. Take the login shell's before anything looks for a program (issue 1053).
await applyLoginPath(process.env);

// Before anything writes a command: the window does the same, and a phone is told.
setCommandStyle(commandStyleOn(process.platform));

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
// The app's keys go into the system keyring (see ./secret-store.ts).
const keeper = createSecretKeeper(systemKeyring(process.env));
// The phone bridge's keys, devices, and offer (see ./phone-pairing.ts).
const phonePairing = createPhonePairing({ file: phoneFilePath(settingsFile), keeper });
// The Slack tokens (see ./slack-tokens.ts) and the API keys for plan limits (see ./agent-keys.ts). A key never reaches the window.
const slackTokens = createSlackTokens(slackTokensFilePath(settingsFile), keeper);
const agentKeys = createAgentKeys(agentKeysFilePath(settingsFile), keeper);
// My computers (issue 1648): the other computers this one can reach, and the keys of each pairing.
const computerStore = createComputerStore(computersFilePath(settingsFile), keeper);
const computers = createComputers({
	read: computerStore.read,
	write: computerStore.write,
	handshake: shakeHands,
	ownKey: () => {
		try {
			return phonePairing.problem() === null ? phonePairing.publicKey() : null;
		} catch {
			return null;
		}
	},
	ownName: hostname().slice(0, COMPUTER_NAME_LENGTH),
	newId: () => randomUUID(),
	// Its web view's storage holds the page's drafts and place, never a key.
	forget: id => {
		try {
			Session.fromPartition(computerPartition(id)).clearStorageData("all");
		} finally {
			removeStorageFolders(storageBases(Utils.paths), id);
		}
	},
});
// The web views of my computers (issue 1649, see ./computer-views.ts): each page gets its pairing from here, never through the window.
const computerViews = createComputerViews({ read: computerStore.read, handshake: shakeHands, zoom: () => pageZoom });
BrowserView.on("created", view => computerViews.created(view as unknown as ComputerWebview));
const keyFiles = { phone: phonePairing.secrets, agents: agentKeys.secrets, slack: slackTokens.secrets, computers: computerStore.secrets };
// Fetched while the rest is set up. The phone bridge starts once they are here; the window does not wait.
const keysLoaded = Promise.all(Object.values(keyFiles).map(file => file.load()));
// The files phones attach (issue 866, see ./phone-uploads.ts). Made once: the start wipes what an earlier run left unsent and sweeps old sent files, and a daily timer sweeps again: only time makes a sent file old, and no event says so.
const phoneUploads = createPhoneUploads({
	folder: phoneUploadsFolder(settingsFile),
	deliver: (session, paths, text, enter) => terminals.sendAttachments(session, paths, text, enter),
	warn: text => console.warn(text),
});
// The problem reports phones send (issue 1188, see ./phone-reports.ts), which Settings, Phone lists.
const phoneReports = createPhoneReports({
	folder: phoneReportsFolder(settingsFile),
	version: APP_VERSION,
	warn: text => console.warn(text),
	changed: reports => events.tell("phoneReportsChanged", { reports }),
});
/*
 * Files edited on a phone, saved through the window's own write while Settings, Phone lets phones edit files (issue
 * 823, see ./phone-file-saves.ts). A file tab that shows the file hears the save through the watch of the shown files
 * (./shown-files.ts); the worktree's row follows as after any edit there, through the refresh policy.
 */
const phoneFileSaves = createPhoneFileSaves({
	allowed: () => phonePairing.permissions().edit,
	files: { writeIf: (request, refusal) => worktreeFiles.writeIf(request, refusal) },
	onSaved: file => upkeep.passOn(file.repository),
});
setInterval(() => phoneUploads.sweep(), 24 * 60 * 60 * 1000).unref();
// One reader of Timber's base and remote settings, kept per repository, for the listings and the fetcher's review remote.
const configuredBase = createConfiguredBaseReader();
// Whether background fetching is on, as last configured: the app's copies of reviews count only then.
let backgroundFetching = false;
// The repository list, the saved preferences, and the bots kept for the phones, built as the engine contract suites build
// them (see ./engine-parts.ts). The file changes, the terminals, and what reads a worktree's Git follow below.
const { listings, repositories, preferences, botOverviews } = createListParts({
	settingsFile, settings, pickFolder, configuredBase,
	timber: () => timber.current(),
	fetchedReviews: () => backgroundFetching,
	// Each read goes through the upkeep made further down (see ./repository-upkeep.ts). Nothing reads a repository before it is,
	// nor before the fetcher, made before the upkeep, which holds what the remotes answered.
	askedDefaults: path => fetcher.askedDefaults(path),
	listings: { listing: (path, task) => upkeep.listing(path, task), watching: path => upkeep.watching(path) },
	// The bots as the window shows them, for the phones, and a bot's switch from either side (see ./bot-overviews.ts).
	bots: { tellPhones: repository => events.tellPhone("botsChanged", { repository }), tellWindow: repository => readBotsAgain(repository) },
});
// The folders a phone may browse, and the window's own calls for them: the home folder and no higher (issue 914).
const hostFolders = createHostFolders();
const sidebarIcons = createSidebarIcons({ settings, pickFile });
const sidebarTags = createSidebarTags(settings);
const portAddresses = createPortAddresses(settings);
const layout = createSavedLayout(settings);
/**
 * The phone bridge's on and off switch (see ./phone-switch.ts, docs/phone.md, and the end of this file): the bridge
 * runs only while Let phones connect is on. Made here, before the event hub and the terminal sessions that pass events
 * on to it. What it calls is made further down, and is reached only once it starts or stops.
 */
const tailscale = createTailscale({ folder: phoneTlsFolder(settingsFile) });
const phoneSwitch = createPhoneSwitch({
	pairing: phonePairing,
	host: () => phoneHost(process.env, networkInterfaces()),
	start: host => startPhoneBridge({
		host,
		pageFolder: join(import.meta.dir, "..", "views", "phone"),
		// The phone's build of the one handler set, a new one for each bridge (see ./engine-core.ts and ./phone-handlers.ts).
		handlers: phoneHandlers(createEngineCore(engineParts, { by: "phone" }), phoneAttempts),
		// Read once: whether a pseudo terminal can start is fixed for the platform while the app runs.
		terminals: {
			snapshot: id => terminals.read(id), size: id => terminals.size(id), unsupported: terminals.unsupported(), redraw: id => terminals.redraw(id), graphemes: () => graphemes,
			hidesInput: id => hidesInput(terminals.leaders().find(leader => leader.id === id)?.pid),
		},
		log: text => console.log(text),
		pairing: phonePairing,
		onSeen: session => {
			seeSession(session);
			// Read on a phone is read on the desktop and on every other phone (issue 815).
			terminals.see(session);
		},
		// Null until what waits in a crew run is known too, or a phone would close those notifications.
		held: () => keptSessionsKnown && madeOrchestration?.watch.looked() ? [...new Set([...phoneAlerts.held(), ...phoneBells.held()])] : null,
		uploads: phoneUploads,
		reports: phoneReports,
		fileSaves: phoneFileSaves,
		clips: createPhoneClips(speech),
		attempts: phoneAttempts,
		removals,
		edits: worktreeEdits,
		onChange: () => {
			tellPhones();
			watchPhones();
		},
		onAsks: asks => events.tell("phoneAsksChanged", asks),
	}),
	tailscale,
	warn: text => console.warn(text),
	onSwitch: () => phoneAlerts.review(),
	onOff: () => {
		// Let phones connect was turned off: what a phone had waiting does not start (issue 1346).
		removals.recheck();
		tellPhones();
	},
	onStop: () => watchPhones(),
	onCheck: () => tellPhoneStatus(),
});
/** Whether terminals count emoji as today's agents do, as last saved, for a phone that follows one (issue 1124). */
let graphemes = false;
/**
 * The main process's single event hub (issue 1034): each `tell` sends to the
 * window, the paired phones, or both according to `ENGINE_EVENTS`, and each
 * side runs in its own try/catch. Both `rpc` and the phone bridge are read when an
 * event fires, so they may finish starting below.
 */
const events = createEventHub({
	window: (name, wire) => (rpc.send as unknown as Record<EngineEventName, (payload: unknown) => void>)[name](wire),
	phones: (name, data) => phoneSwitch.bridge()?.send(name, data),
});
/*
 * The sessions that ran when the app last quit come back as sleeping chips (see ./session-layout.ts and docs/architecture.md, "After a
 * restart"). The file is read now and the window takes it once. It is written at quit, and while the app runs as sessions
 * change, held back to once every few seconds (issue 903), so a kill or an install over the running app loses little.
 * Only one running copy of the app owns it (see ./sessions-owner.ts); another is a guest until that copy quits, then
 * takes the sessions over and hands them to its window. `terminals` is made further down; no save runs before it is.
 */
const sessionsFile = sessionsFilePath(settingsFile);
/**
 * The runners of Orchestration, made further down (see ../shared/orchestration-wiring.ts). What is heard before then needs no
 * look: every queue is looked at once the kept sessions are known, and a crew command is asked again at the next beat.
 */
let madeOrchestration: Orchestration | null = null;
const sessionLayout = createSessionLayout({
	file: sessionsFile,
	owner: createSessionsOwner({ file: sessionsFile }),
	handedOver: () => events.tell("savedSessionsHandedOver", {}),
	running: () => terminals.running(),
	endedAgents: () => terminals.endedAgents(),
	// Each session is checked in the folder its agent kept its conversations in when it started (see ./terminals.ts).
	find: (store, options) => conversationFinders[store]?.(options) ?? null,
	exists: (store, id, folder) => conversationExists[store](id, folder),
	// An agent typed into a Terminal chip is read from the terminal's foreground: /proc on Linux (see ./foreground.ts), the shell's process tree on Windows (see ./windows-foreground.ts).
	foreground: (leaders, self, variables) => process.platform === "win32" ? readWindowsForeground(leaders, variables, self) : readForeground(leaders, variables, self),
	agents: () => terminals.knownAgents(),
	byProcess: (store, process, folder) => conversationOfProcess[store]?.(process, folder) ?? null,
	findTyped: (store, options) => typedConversationFinders[store]?.(options) ?? null,
	list: (store, options) => conversationLists[store]?.(options) ?? null,
	// Where an agent sleeps is what a phone shows an arena's attempt as asleep by (issue 920).
	sleepingChanged: worktrees => {
		events.tellPhone("sleepingChanged", { worktrees });
		// A sleeping chip that was closed frees its worker's place (issue 1092). Later, as this can be heard while a session is taken over.
		queueMicrotask(() => madeOrchestration?.placesFreed());
	},
	// A phone lists the sleeping sessions of a worktree (issue 1164).
	sleepingSessionsChanged: () => events.tellPhone("sleepingSessionsChanged", {}),
});
await sessionLayout.load();
// Only the copy that owns the sessions runs the dispatch queues (issue 1092). One that started as a guest never does, even once the
// owner quit: it read the settings, and so the queues, before that copy changed them.
const queuesElsewhere = sessionLayout.elsewhere();
let quitting = false;
let hostTaken = false;
const layoutUntilQuit = {
	save: () => {
		// Ending every session at quit frees no place and starts nothing.
		quitting = true;
		sessionLayout.save();
	},
	resume: () => {
		quitting = false;
		sessionLayout.resume();
		// Places freed meanwhile were not heard.
		madeOrchestration?.placesFreed();
	},
};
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
const pullRequestChanges = createPullRequestChanges(events);
const createdByWindow = afterAnswer((request: CreatePullRequestRequest) => worktrees.pullRequest(request), (request, result) => pullRequestChanges.created(request, result, false));
const createdByPhone = afterAnswer((request: CreatePullRequestRequest) => worktrees.pullRequest(request), (request, result) => pullRequestChanges.created(request, result, true));
// Timber's recovery backups. Names and paths are the person's own, and what Timber printed is private: never log either (see ./backups.ts).
const backups = createBackupCommands({ timber: () => timber.current(), isListed: path => repositories.includes(path), findRepository: path => repositories.find(path), turns });
const branchDelete = createBranchDelete({ timber: () => timber.current(), isListed: path => repositories.includes(path), turns });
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
	isListed: path => repositories.includes(path),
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
	// What holds a bot back from starting an agent by itself: its provider's rule, and a teammate's Slack request (issue 1254).
	programOf: (executable, args, chosen) => terminals.commandProgram(executable, args, chosen),
	agentRules: async () => {
		const { agentFollowUpsOff, agentSignInKinds } = await preferences.load();
		return { agentFollowUpsOff, agentSignInKinds };
	},
	askedByTeammate: (repository, bot, key) => slackItems.teammate(repository, bot, key),
	// A pr bot's pull request goes through `timber pr` in the repository's turn, as Create pull request's does.
	pullRequest: request => createdByWindow(request),
	findRepository: path => repositories.find(path),
	machine: () => hostname(),
	turns,
});
// Slack (see ./slack-setup.ts and ./slack-bots.ts). The tokens stay in this process: never sent to the window, never
// put in an agent's environment, never logged.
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
		events.tell("slackCall", call);
	},
	// Answer mode stays in this process: a read-only agent answers in the thread (./slack-answer.ts).
	onAnswerCall: (call, bot) => void slackAnswers.answer(call, bot),
	onActivity: activity => events.tell("slackActivity", activity),
	onStateChanged: repository => events.tell("slackStateChanged", { repository }),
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
// The jobs of watch bots (see ./watch-runner.ts), run while the app is open. Findings and messages are never logged.
const watchRunner = createWatchRunner({
	...answerAgents,
	listBots: repository => listBots(repository),
	isListed: path => repositories.includes(path),
	approvals: () => botApprovals.load(),
	tokens: slackTokens,
	api: slackApi,
	records: createSavedWatchRecords(settings),
	// What holds an agent back from a bot's own start holds it back here too (issue 1254).
	programOf: (executable, args, chosen) => terminals.commandProgram(executable, args, chosen),
	agentRules: async () => {
		const { agentFollowUpsOff, agentSignInKinds } = await preferences.load();
		return { agentFollowUpsOff, agentSignInKinds };
	},
	changed: repository => events.tell("watchJobsChanged", { repository }),
	outdated: repository => events.tellWindow("botsChanged", { repository }),
});
/** Timber's list of a repository's bots, which also opens and closes their Slack sockets and schedules watch bots' jobs. */
async function listBots(repository: string): Promise<BotList> {
	// An answer bot whose agent has no read-only mode is listed invalid, so it gets no socket (./slack-answer.ts).
	const list = await withAnswerModes(repository, await bots.list(repository), answerAgents);
	slackBots.sync(repository, list);
	watchRunner.sync(repository, list);
	return list;
}
/** Have the window read a repository's bots again, for a phone (issue 917). */
const readBotsAgain = (repository: string) => events.tellWindow("botsChanged", { repository });
const botSwitch = createBotSwitch({
	includes: path => repositories.includes(path),
	listBots,
	setEnabled: (repository, name, on, whyNot) => bots.setEnabled(repository, name, on, whyNot),
	// A bot turned off stops listening to Slack, and running its jobs, at once.
	dropSlack: (repository, name) => {
		slackBots.drop(repository, name);
		watchRunner.drop(repository, name);
	},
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

// What the window's own listings showed, so a newly selected worktree edited while not selected is announced (issue 1369).
const shownListings = createShownListings();
// The chops file of each main checkout, and nothing else in it (see ./chops-watcher.ts). The window lists the chops again.
const chopsWatcher = createChopsWatcher({ onChange: repository => events.tell("chopsChanged", { repository }) });

/*
 * Fetching (see docs/architecture.md, "Fetching"). Every repository in the list is fetched in the background on the
 * interval from the preferences, and when the person asks. A fetch writes only remote-tracking refs. What it moved
 * is reported like any other change, through the refresh policy, so a hidden window catches up when it returns.
 */
const savedForcePushes = createSavedForcePushes(settings);
const gitRunner = createGitRunner();
/** The last status told of each repository's fetches, to hear one end. */
const lastFetches = new Map<string, RepositoryFetch>();
const fetcher = createFetcher({
	runGit: gitRunner,
	onChanged: path => upkeep.heard(path),
	onStatus: status => {
		events.tell("fetchChanged", status);
		const before = lastFetches.get(status.repository);
		lastFetches.set(status.repository, status);
		if (fetchEnded(before, status)) madeOrchestration?.fetched(status.repository);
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
	if (changed) for (const target of upkeep.targets()) upkeep.passOn(target.path);
}
// The review rounds the person saw (issue 731): a row is marked while its branch has a newer one.
const reviewsSeen = createReviewsSeen(settings, (await settings.current()).reviewsSeen ?? {});
// The workers Dispatch made, on their repository's entry in the settings file (issue 1091).
const dispatchedWorkers = createDispatchedWorkers(settings);
/*
 * Background refresh (see docs/architecture.md, "Watching for changes"). The repository upkeep lists, adds, removes, and
 * watches the repositories in the list (see ./repository-upkeep.ts): it watches the Git metadata of each, passes a change
 * on only while the window shows, and checks the selected worktree for edits now and then. What it reports goes out
 * through `repositoryChanges`.
 */
const upkeep = createRepositoryUpkeep({
	repositories, hostFolders, listings, fetcher, chopsWatcher, sidebarTags, reviewsSeen, slackBots, watchRunner, botOverviews,
	workers: dispatchedWorkers,
	// Made further down.
	orchestration: () => orchestration,
	announce: path => repositoryChanges.announce(path),
	shownChanges: place => shownListings.changesOf(place),
});
/*
 * Sync actions, Pull, Push, and Align (see ./sync-actions.ts), for a listed worktree, in the repository's turn. Pull's fetch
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
/*
 * The "Start from" base of a new worktree, and Sync base (see ./base-refs.ts). Sync base and its Undo run in the
 * repository's turn; every fetch is one fetch of the fetcher's, as Pull's is.
 */
const baseRefs = createBaseRefs({
	includes: path => repositories.includes(path),
	runGit: gitRunner,
	turns,
	fetch: (repository, args, cwd) => fetcher.fetchWith(repository, args, cwd),
});
// The background refresh and fetching run while the window shows or a phone is paired (issue 452, see ./watching.ts).
const watching = createWatching({ attend: next => upkeep.attend(next), setVisible: visible => fetcher.setVisible(visible) });
// Nothing is fetched in the background until the preferences say whether to.
void preferences.load().then(
	saved => configureFetching(saved.fetch),
	error => console.warn(`Could not read whether to fetch in the background, so nothing is fetched until Fetch now: ${messageOf(error)}`),
);

void upkeep.watch();

/** The last listing of a repository when it is enough, and otherwise a read that whoever asks meanwhile shares. */
const listedFinders = { known: (path: string) => repositories.findKnown(path), fresh: (path: string) => repositories.findRecent(path) };
// A removal ends the worktree's sessions first, whoever asks: Windows cannot delete a folder a running process is in (issue 1367).
const done = createDone({
	timber: () => timber.current(),
	findRepository: path => repositories.find(path),
	previewFinders: listedFinders,
	endSessions: (repository, path) => endWorktreeSessions(terminals, repository, path),
});
const worktreeFiles = createWorktreeFiles({ findRepository: path => repositories.findRecent(path) });
// The folders the file explorer shows, each watched alone, never what is below (see ./worktree-folders.ts).
const worktreeFolders = createWorktreeFolders({
	findRepository: path => repositories.findRecent(path),
	onChange: change => events.tell("worktreeFolderChanged", change),
});
// The folders of the files the file tabs show, so a change to one shows at once (see ./shown-files.ts).
const shownFiles = createShownFiles({
	onNews: news => events.tell("shownFileNews", news),
});
/*
 * The files of the worktrees the window and the phones show, watched for edits (see ./worktree-edits.ts and docs/architecture.md,
 * "Watching for changes"). An edit goes to the phones that show that worktree, and to the upkeep, whose pace keeps the
 * listing rare. It never forgets the listings: only a change heard in the Git metadata does, as before.
 */
const worktreeEdits = createWorktreeEdits({
	find: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
	readStamp: upkeep.readStamp,
	onEdited: place => {
		tellPhoneTerminal("an edit of a worktree", bridge => bridge.edited(place));
		upkeep.passOn(place.repository);
	},
	onWatching: (place, active) => upkeep.watched(place, active),
});
// Every file of a worktree at once, for quick open, from `git ls-files` (see ./worktree-file-list.ts).
const worktreeFileList = createWorktreeFileList({ findRepository: path => repositories.findRecent(path) });
// Who last changed the line the editor's cursor is on, from `git blame` on the editor's text (see ./line-blame.ts).
const lineBlame = createLineBlame({
	findRepository: { known: path => repositories.findKnown(path), fresh: path => repositories.findRecent(path) },
});
// Personal chops come from the saved preferences only; the repository's are read from its main checkout's file on every request.
// A chop's text comes from that read only, never from the window; a repository chop runs once its text is approved (see ./chops.ts).
const chopApprovals = createSavedChopApprovals(settings);
const chops = createChops({
	findRepository: path => repositories.findRecent(path),
	personal: async () => (await preferences.load()).chops,
	approvals: () => chopApprovals.load(),
	approve: async (repository, digest) => {
		await chopApprovals.approve(repository, digest);
		// The list says which chops ask before their first run, and this one no longer does.
		events.tell("chopsChanged", { repository });
	},
	openTerminal: (request, chop, gate) => terminals.open(request, chop, undefined, gate),
	sendPrompt: (id, repository, worktree, text, chop) => terminals.sendPrompt(id, repository, worktree, text, chop),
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
	// The window keeps the recent chops, also those a phone ran (issue 1453).
	ran: (repository, chop) => events.tell("chopRan", { repository, chop }),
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
// One for the window and every phone, so their decisions on a worktree take turns (issue 1520).
const reviewArtifacts = createReviewArtifacts({
	timber: () => timber.current(),
	isListed: path => repositories.includes(path),
	savedLogin: async repository => ownEntry((await settings.current()).layout?.reviewLogins ?? {}, repository) ?? null,
	written: change => events.tell("reviewChanged", change),
});
/** A Review tab, in the window or on a phone, showed a round: the row's mark goes on both. */
function seeReview({ repository, branch, round }: ReviewSeen): void {
	if (reviewsSeen.see(repository, branch, round)) upkeep.passOn(repository);
}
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

/*
 * A session whose status moves to Needs you, Done, Error, or crashed gets a desktop notification and a sound, as
 * Settings choose, when its worktree is not on screen in a focused window (see ../shared/status-notices.ts)
 * and no phone shows it (issue 1342, see ./alert-actions.ts). A click
 * brings the window forward and shows it. A notification that no longer holds is withdrawn.
 */
/** Hand the phones following a terminal what it printed, or that its size may have changed (issue 450). Never stops the window's own. */
function tellPhoneTerminal(what: string, act: (bridge: PhoneBridge) => void): void {
	const phoneBridge = phoneSwitch.bridge();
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
/** A notification was clicked: bring the window forward and show its session. */
function showClickedNotice(id: string): void {
	try {
		mainWindow.activate();
	} catch {
		// The session is still shown when the window cannot come forward.
	}
	const repository = crewNoticeRepository(id);
	if (repository !== null) return events.tell("showOrchestration", { repository });
	// A bot's notice brings the window forward only: it has no session to show. One about a pull request's checks shows the agent in its worktree.
	const session = clickedNoticeSession(id, worktree => terminals.followUpSessions(worktree));
	if (session !== null) events.tell("showSession", { id: session });
}
const desktopNotices = createDesktopNotices({
	path: searchPath,
	connect: () => (process.platform === "win32" ? connectWindowsToasts() : connectNotificationServer(sessionBusAddress(process.env))),
	fallback: notice => {
		try {
			Utils.showNotification(notice);
		} catch (error) {
			console.warn(`Could not show a notification: ${messageOf(error)}`);
		}
	},
	// The activation token is not handed on: the window is an X11 one under XWayland (see docs/architecture.md).
	onClick: showClickedNotice,
});
// macOS: Electrobun shows the notification, so it reports the click too.
Utils.onNotificationClick(click => {
	const session = clickedSession(click);
	if (session !== null) showClickedNotice(session);
});
// Sounds play here, not in the window, so they play while it is hidden. The sounds made from notes are written to the
// cache folder the first time they play; the recorded ones play from the app's own sounds folder.
const sounds = createSoundPlayer({ path: searchPath, cacheFolder: join(Utils.paths.userCache, "sounds"), soundsFolder: bundledSoundsFolder() });

/**
 * On Windows the host's folder, with its copies in it, is outside the install and what the uninstaller removes, so an
 * uninstall removes it once the kept sessions ended, and only when the uninstall goes ahead.
 */
async function removeWindowsHostFiles(): Promise<void> {
	if (process.platform !== "win32" || !(await uninstaller.plan()).available) return;
	const left = await removeHostFiles([hostFolderPaths.folder]);
	if (left.length > 0) console.warn(`The session host's files could not all be removed: ${left.join(", ")}`);
}

/** On Windows, the person's SID, which names the host's pipe; or why it cannot be read, and sessions are not kept. */
function windowsHostUser(): { user: string | null; problem: string | null } {
	if (process.platform !== "win32") return { user: null, problem: null };
	try {
		return { user: windowsSecurity().user, problem: null };
	} catch (error) {
		return { user: null, problem: `Keeping sessions running needs to know who you are on Windows, and ${messageOf(error)}` };
	}
}

/*
 * Sessions kept running when the app quits (issue 171, docs/decision-kept-sessions.md): a small session host of the app's
 * own owns their pseudo terminals, and the app reattaches to it as it starts (see ./kept-sessions.ts). Linux and Windows
 * on x64 only so far (Windows: issue 1589, where its pipe is named for the person's SID). With the setting off nothing here
 * ever talks to the host.
 */
const hostChannel = await Updater.localInfo.channel().catch(() => "dev");
const hostUser = windowsHostUser();
const hostFolderPaths = findHostPaths({ environment: process.env, channel: hostChannel, checkout: process.cwd(), settingsFolder: dirname(settingsFile), platform: process.platform, ...(hostUser.user === null ? {} : { user: hostUser.user }) });
const keptUnavailable = hostUser.problem ?? keptSessionsUnavailable({ platform: process.platform, arch: process.arch, socket: hostFolderPaths.socket });
const hostClient = keptUnavailable === null ? createHostClient({ socketPath: hostFolderPaths.socket, tokenFile: hostFolderPaths.token, folder: hostFolderPaths.folder }) : null;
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
// A session a phone shows gets neither (issue 1342): the phones that follow its terminal are asked first.
const deskAlerts = createDeskAlerts({
	notices: desktopNotices,
	sounds,
	shownOnPhone: session => phoneSwitch.bridge()?.shownByAny(session) ?? null,
	standing: session => alerts.standing(session),
});
/** A crew's workers are muted while its orchestrator leads (issue 1514). Nothing is before Orchestration is built. */
const muting: Muting = {
	mutes: (session, state) => madeOrchestration?.watch.mutes(session, state) ?? false,
	leads: repository => madeOrchestration?.watch.leads(repository) ?? true,
};
const alerts = createCrewAlertRunner({
	attention: () => core.attention(),
	settings: () => alertSettings,
	act: deskAlerts,
	muting,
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
	shows: async (id, session) => (await phoneSwitch.bridge()?.shows(id, session)) ?? false,
	// The number on the phone's icon (issue 828): not known until the kept sessions were taken over.
	waiting: () => keptSessionsKnown ? waitingCount(terminals.list()) : null,
});
/** Set at quit: the runner's own withdrawals then take nothing back, since the sessions may live on in the session host. */
let phoneQuitting = false;
const phoneBells = createBellLimiter();
/** Take a session's notifications back from every phone, its bell's too (issue 827): a phone closes them by the session. */
function takeBackFromPhones(session: string): void {
	phoneBells.seen(session);
	events.tellPhone("noticeCleared", { session });
	void phonePush.clear(session).catch(error => console.warn(`Could not take back a phone's notification: ${messageOf(error)}`));
}
/** The session a tap on a crew notification opens: the repository's orchestrator, or the shell one left. */
function openedByTap(id: string): string | undefined {
	const repository = crewNoticeRepository(id);
	return repository === null ? undefined : orchestratorSession(terminals.list(), repository)?.id;
}
const phoneAlerts = createCrewAlertRunner({
	attention: () => ({ ...core.attention(), focused: false }),
	settings: () => phoneAlertSettings(phonePairing),
	muting,
	act: action => {
		if (action.kind === "show") void phonePush.notify(action.notice, undefined, openedByTap(action.notice.session)).catch(error => console.warn(`Could not push the phones: ${messageOf(error)}`));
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
	save: layoutUntilQuit.save,
	killAll: () => terminals.killAll(),
	stopTextGeneration: () => textGenerator.stopAll(),
	stopSpeech: () => speech.stop(),
	stopSignIns: () => signIns.stopAll(),
	stopUsage: () => {
		shownLimits.stop();
		usage.stopAll();
	},
	stopLandings: () => landings.close(),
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
	stopUpkeep: () => upkeep.stop(),
	stopChopsWatcher: () => chopsWatcher.stop(),
	closeWorktreeFolders: () => worktreeFolders.close(),
	closeShownFiles: () => shownFiles.close(),
	closeWorktreeEdits: () => worktreeEdits.stop(),
	stopFetcher: () => fetcher.stop(),
	flushWindowMemory: () => windowMemory.flush(),
	stopPhoneBridge: () => phoneSwitch.stop(),
	stopSlack: () => {
		slackAnswers.stopAll();
		slackBots.stopAll();
		watchRunner.stopAll();
	},
});

// Where `timber new` typed in one of the app's terminals hands over the worktree it created (see ./handoffs.ts).
// Each record goes to the window, which opens a session only in a worktree the app lists.
const handoffReady: Promise<HandoffFolder | null> = openHandoffFolder({
	parent: process.env.XDG_RUNTIME_DIR || tmpdir(),
	onHandoff: handoff => events.tell("worktreeHandedOff", handoff),
	onProblem: message => console.warn(message),
}).then(folder => shutdown.adopt(folder), error => {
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

// An agent typed into a Terminal chip shows its mark on the chip while it runs, read from the terminal's foreground when its shell printed or was typed into, and every 30 s (Linux and Windows; see ./typed-watch.ts).
// No environment variables are kept: the mark needs only the program's names. While nothing changes in front of a shell, a check reads only the shells' stat files on Linux, and one snapshot of the processes on Windows.
// Made before the sessions, which tell it their activity; it asks them only once a check runs.
const typedWatch = createTypedWatch({
	sessions: () => terminals.running().filter(session => session.kind === "terminal" && session.typed === null).map(({ id, pid }) => ({ id, pid })),
	foreground: process.platform === "win32" ? createWindowsForegroundWatch() : createForegroundWatch(),
	agents: () => terminals.knownAgents(),
	mark: (id, typed) => terminals.markTyped(id, typed),
});
// What a terminal prints is private, like what a command prints: it goes to the window and is never logged.
// Recorded only while the setting is on, and written to a file only when asked (issue 900). Made before the sessions, which it reads only later.
const recordings = createTerminalRecordings({ folder: join(dirname(settingsFile), "terminal-recordings"), sessions: () => terminals.list().map(session => session.id), read: id => terminals.read(id) });
/** Quits this window by itself once another took its sessions (see ./quit-guard.ts). */
const quitAfterTakeover = createTakeoverQuit({
	delay: 1500,
	counts: () => ({ inApp: terminals.liveCount() - terminals.keptCount(), unsaved: unsavedFiles }),
	confirm: () => quitGuard.confirm(),
});
/*
 * The file changes and their writes, the terminals, and what reads a worktree's Git, built as the engine contract suites
 * build them (see ./engine-parts.ts). Staging, unstaging, and committing run in the repository's turn, and the window
 * reads the repository again (see ./git-writes.ts). The Changes view's commit graph and the sections under it (issue 836),
 * and the search in files box, read Git with the last listing; the phones have their own history and search (issues 818 and 915).
 */
const { fileChanges, terminals, crew, commitHistory, repositoryFacts, textSearch: worktreeTextSearch, fileOverlaps, phone: phoneParts } = createSessionParts({ repositories }, {
	turns,
	onWritten: upkeep.heard,
	// An attempt has no base saved: it is compared with its arena's, from the arenas last read (issue 920).
	attemptBase: (repository, path) => arenas.attemptBase(repository, path),
	// The questions agents ask with `timber crew ask`, shown on the Orchestration board (issue 1235).
	crew: {
		mapFile: join(dirname(settingsFile), "crew-folders.json"),
		enabled: async () => (await preferences.load()).showOrchestration,
		command: async (caller, request) => madeOrchestration === null ? null : madeOrchestration.crew.command(caller, request),
		note: async (caller, request) => madeOrchestration === null ? null : madeOrchestration.crew.note(caller, request),
		present: (caller, ids) => madeOrchestration?.crew.present(caller, ids),
		// Who may answer each question, the answers given, and the workers' reports (issue 1242).
		judge: async question => madeOrchestration === null ? {} : madeOrchestration.crew.judge(question),
		answered: async (question, by, text) => madeOrchestration?.crew.answered(question, by, text),
		report: async (place, report) => madeOrchestration?.crew.report(place, report),
		onChange: questions => {
			events.tellWindow("crewQuestionsChanged", questions);
			madeOrchestration?.questionsChanged();
			// As for Dispatch: a phone hears only while Orchestration is on (issue 1236).
			if (orchestrationShown) events.tellPhone("crewQuestionsChanged", questions);
		},
	},
	terminals: {
		host: hostClient,
		// Another window took the kept sessions, which run on there: this one shows why, then quits without ending them (see ./terminals.ts),
		// unless that would lose a session it runs itself or unsaved edits: then the person's own quit asks as usual.
		onHostTaken: () => {
			// The other window runs those agents from now on, so this one no longer knows which places are free.
			hostTaken = true;
			quitAfterTakeover();
		},
		// A host that went away, or an agent that was killed, leaves each agent found in its conversation asleep, to come back from its chip (issue 953).
		asleepInstead: (ids, cause) => sessionSleep.lost(ids, cause),
		keepSessions: async () => (await preferences.load()).keepSessions,
		handoffFolder: () => handoffReady,
		statusFolder: () => statusReady,
		// An agent's command comes from the saved preferences only (see ./terminals.ts).
		agents: async () => (await preferences.load()).agents,
		multiplexers: async () => (await preferences.load()).multiplexers,
		sessionNaming: async () => (await preferences.load()).sessionNames,
		// How agents review, told to each new session in variables (issue 775).
		agentReviews: async () => (await preferences.load()).agentReviews,
		agentRules: async () => {
			const { agentFollowUpsOff, agentSignInKinds } = await preferences.load();
			return { agentFollowUpsOff, agentSignInKinds };
		},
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
		typedAt: (tag, peek) => sessionLayout.typedAt(tag, peek),
		onOutput: output => events.tell("terminalOutput", output),
		// Every part, whether the window keeps up or not: a phone has its own back-pressure (see ./phone-bridge.ts).
		onPart: part => {
			recordings.output(part);
			tellPhoneTerminal("terminal output", bridge => bridge.output(part));
		},
		onSize: (id, cols, rows) => recordings.size(id, cols, rows),
		// The window, the saved sessions, and the alerts of the desktop and the phones (see ./engine-core.ts).
		onChange: change => {
			if (change.session === null) recordings.forget(change.id);
			core.terminalChanged(change);
		},
		// A Terminal chip's shell that printed or was typed into has its foreground checked soon (issue 732).
		onActive: session => {
			if (session.kind === "terminal") typedWatch.active(session.id);
		},
		onTurn: (session, turn) => madeOrchestration?.turn(session, turn),
		// A bell pushes phones on its own switch, for any session, a plain shell too, and also with the desktop in front (issue 825).
		onBell: session => {
			const notice = phoneBells.rang(session, phonePairing.enabled() && phonePairing.notifyBell(), Date.now());
			if (notice !== null) void phonePush.notify(notice, "bell").catch(error => console.warn(`Could not push the phones: ${messageOf(error)}`));
		},
	},
});
// Asks the saved agents whether they are signed in, each with its own status command (see ./agent-sign-in.ts).
const signIns = createSignInReader({
	agents: async () => (await preferences.load()).agents,
	locate: agent => terminals.locateAgent(agent),
});
// Asks the saved agents' own clients for their plan limits, or Cursor and OpenCode Go with the person's key, at most once in 5 minutes each; never reads an agent's credentials (see ./agent-usage.ts).
const usage = createUsageReader({
	agents: async () => (await preferences.load()).agents,
	locate: agent => terminals.locateAgent(agent),
	signIn: setting => signIns.readOne(setting),
	key: agent => agentKeys.key(agent),
});
// What the window's readout was last given, which a paired phone shows (issue 1193): a phone's read never reaches `usage`.
// A phone's Refresh, or a reset used on it, reads anew (`readAnew`, issue 1357).
const shownLimits = createShownLimits(state => events.tellPhone("planLimitsChanged", state));
void preferences.load().then(({ planLimitsColors }) => shownLimits.colorsSaved(planLimitsColors));
/** Whether Orchestration is on, as last saved: only then a phone hears where Dispatch stands (issue 1093), and the crew questions. */
let orchestrationShown = false;
void preferences.load().then(({ showOrchestration }) => (orchestrationShown = showOrchestration));
const readPullRequestHistory = createPullRequestHistoryReader({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
const readCheckLog = createCheckLogReader({ timber: () => timber.current(), isListed: path => repositories.includes(path) });
// Dispatch and what works on its workers, linked in ../shared/orchestration-wiring.ts.
const orchestration = createAppOrchestration({ repositories, preferences, terminals, crew }, {
	saved: dispatchedWorkers,
	create: request => worktrees.create(request),
	workflows: repository => workflows.list(repository),
	setupWait: repository => readSetupWait(repository),
	changed: upkeep.heard,
	setMergeBase: createMergeBaseWriter(gitRunner),
	// The kept sessions are known before anything is counted as ended.
	copy: {
		sessionsKnown: () => keptSessionsKnown,
		quitting: () => quitting,
		hostTaken: () => hostTaken,
		sessionsElsewhere: () => sessionLayout.elsewhere(),
		openedElsewhere: () => queuesElsewhere,
	},
	sleeping: () => sessionLayout.sleepingAgents(),
	sleepingOrchestrators: () => sessionLayout.sleepingOrchestrators(),
	sleepingOrchestratorWorktrees: () => sessionLayout.sleepingOrchestratorWorktrees(),
	openPicked: (request, chop) => wakes.open(request, undefined, chop),
	unleadSleeping: worktree => sessionLayout.unleadSleeping(worktree),
	usage,
	listIssues: request => issueLists.list(request),
	readIssueDetails: request => issueDetails.read(request),
	searchIssues: request => issueSearch.search(request),
	// A race (issue 1244) runs as an arena, and its issue is assigned by the tracker's update.
	arenas: { list: repository => coloredArenas.list(repository), tools: repository => arenas.tools(repository), create: request => coloredArenas.create(request) },
	updateIssue: (repository, key, update) => bots.updateIssue(repository, key, update),
	createIssue: (repository, request) => issueCreator.create(repository, request),
	trackers: repository => issueTrackers.read(repository),
	readPullRequests: repository => pullRequests.read(repository),
	history: readPullRequestHistory,
	readReview: request => reviewArtifacts.read(request),
	checkLog: readCheckLog,
	// Merging when ready (issue 1554): the person's gh, and Timber for a pull request that fell behind.
	merging: createMergeMachine({
		rebase: request => worktrees.rebase(request),
		finishOperation: request => fileChanges.finishOperation(request),
		sync: request => syncActions.run(request),
		log: text => console.log(text),
	}),
	landing: async repository => landings.read(repository),
	// The window reads them again, also while it is hidden, and that read is heard.
	readAgain: repository => events.tellWindow("pullRequestsChanged", { repository }),
	tellStuck(_repository, worktree, pull) {
		if (!alertSettings.notify) return;
		desktopNotices.show(stuckChecksNotice(worktree, pull), { withSound: false });
	},
	tell: {
		dispatches: state => {
			events.tell("dispatchesChanged", state);
			if (orchestrationShown) events.tellPhone("dispatchesTold", dispatchesForPhone(state));
		},
		followUps: list => {
			events.tellWindow("followUpsChanged", list);
			if (orchestrationShown) events.tellPhone("followUpsChanged", list);
		},
		workerLimits: list => events.tell("workerLimitsChanged", list),
		reviewLoops: list => events.tell("reviewLoopsChanged", list),
		crewPlan: view => {
			events.tellWindow("crewPlanChanged", view);
			if (orchestrationShown) events.tellPhone("crewPlanChanged", view);
		},
		orchestratorSwitch: view => events.tell("orchestratorSwitchChanged", view),
		crew(items) {
			alerts.crew(items);
			phoneAlerts.crew(items);
		},
	},
});
madeOrchestration = orchestration;
// Turning a recorded clip into words on this computer (issue 922), off until the person turns it on in Settings, Speech.
// Neither the audio nor the words are ever logged.
const speechModel = createSpeechModelStore({ folder: speechFolder(settingsFile), model: SPEECH_MODEL });
// A part of the model that a killed app left is hundreds of megabytes nobody can use.
void speechModel.sweep().catch(() => undefined);
const speech = createSpeechService({
	enabled: async () => (await preferences.load()).speechToText,
	model: speechModel,
	engine: createSpeechEngine({ model: speechModel.path }),
	tell: status => events.tell("speechChanged", status),
});
// Landing finished branches as one tested stack (issue 1537). A check's output is private: never log it.
const landings = createLandingParts({
	settingsFile,
	repositories,
	worktrees,
	timber: () => timber.current(),
	turns,
	changed: (landing, repository) => {
		events.tell("landingChanged", { repository, landing });
		// What waits for a landing goes on (issue 1554).
		orchestration.landingChanged(repository);
	},
});
/**
 * What the one built handler set answers from (see ./engine-core.ts): the window's build below, and each phone bridge's
 * build (`by: "phone"`). Parts made further down are reached through a function, asked only once the app runs.
 */
const wakes = createWakes(sessionLayout, terminals, listedFinders);
const keyPlaces = createKeyPlaces(dirname(settingsFile), keyFiles);
const engineParts: EngineCoreParts = {
	timber: () => timber.current(),
	wakes,
	planLimits: shownLimits,
	usage,
	// The window asks again, without `fresh`, and is answered from this read.
	readLimitsAgain: name => readAnew(shownLimits, () => usage.read(name === undefined ? { fresh: true } : { fresh: true, name }), () => events.tell("agentUsageChanged", {})),
	reviews: reviewArtifacts,
	reviewSeen: seeReview,
	repositories, preferences, fileChanges, terminals, crew, recordings, commitHistory, repositoryFacts, botOverviews, botSwitch, watchRunner, sidebarTags, done, windowPick, sessionLayout, events, alerts, phoneAlerts, phoneBells, watching, worktreeEdits,
	shown: { list: upkeep.list, reload: upkeep.load },
	readBranches,
	baseRefs,
	backups,
	branchDelete,
	phoneReports,
	textSearch: worktreeTextSearch,
	fileOverlaps,
	phone: phoneParts,
	worktrees,
	orchestration,
	dispatches: orchestration.dispatches,
	crewPlans: orchestration.crewPlans,
	followUps: orchestration.followUps,
	workerLimits: orchestration.workerLimits,
	orchestratorSwitches: orchestration.orchestratorSwitches,
	reviewLoops: orchestration.reviewLoops,
	scorecard: orchestration.scorecard,
	speech,
	landings,
	keyPlaces,
	unlockKeys: createKeyUnlock(Object.values(keyFiles), keyPlaces, () => followLateKeys()),
	computers,
	createPullRequest: (request, by) => by === "phone" ? createdByPhone(request) : createdByWindow(request),
	runSyncAction: (request, by) => by === "phone" ? syncedByPhone(request) : syncedByWindow(request),
	readAlign: createAlignReader({ findRepository: path => repositories.find(path), runGit: gitRunner }),
	readForcePush: createForcePushReader({ findRepository: path => repositories.find(path), runGit: gitRunner }),
	readContainers: (request, by) => containers.read(request, by),
	expectedContainers: async () => (await layout.load()).expectedContainers,
	windows: process.platform === "win32",
	actOnContainers: request => containers.act(request),
	files: worktreeFiles,
	textReplace: createWorktreeTextReplace({ files: worktreeFiles }),
	find: listedFinders,
	folders: worktreeFolders,
	fileList: worktreeFileList,
	// Arenas whose header can take a color are remembered, and the colors of those gone are dropped (see ./sidebar-tags.ts).
	listArenas: repository => coloredArenas.list(repository),
	arenas,
	addRepositoryFolder: ({ folder }, whyNot) => upkeep.addFolder(folder, whyNot),
	removeRepository: upkeep.remove,
	// Starts the person's shell with a chop's text typed in, the text read here, never sent by the window (see ./chops.ts).
	chops,
	reads: {
		listTags: async () => (await preferences.load()).tags,
		readPullSetting: async () => (await preferences.load()).pull,
		readShowIgnoredFiles: async () => (await preferences.load()).showIgnoredFiles,
		listStartableAgents: () => startableAgents(),
		readSetupWait: repository => readSetupWait(repository),
		// An agent's arguments can hold tokens: never log the answer.
		listWorkflows: repository => workflows.list(repository),
		readIssueTrackers: repository => issueTrackers.read(repository),
		// Read-only: Timber lists issues with its own login and changes nothing (see ./issue-lists.ts).
		listIssues: request => issueLists.list(request),
		searchIssues: request => issueSearch.search(request),
		// Changes nothing: Timber refuses --any-direction without --status before reading a login (see ./issue-moves.ts).
		readMoveSupport: (repository, tracker) => moveSupport.read(repository, tracker),
		// Read-only, as listIssues: the statuses an issue can move to, a GitHub Project's Status options (see ./issue-statuses.ts).
		readIssueStatuses: request => issueStatuses.read(request),
		updateIssue: (repository, key, update) => bots.updateIssue(repository, key, update),
		// Read-only, as listIssues: who an issue can be assigned to, for the board's Assign to menu (see ./issue-lists.ts).
		listIssuePeople: request => issueLists.people(request),
		// Writes the tracker only; the body goes in a temporary file only this user can read (see ./issue-create.ts).
		createIssue: (repository, request) => issueCreator.create(repository, request),
		readIssue: request => issues.read(request),
		// Read-only, as listIssues: one issue's description, comments, and priority for its details panel (see ./issue-details.ts).
		readIssueDetails: request => issueDetails.read(request),
		readPullRequests: repository => orchestration.readPullRequests(repository),
		// Read-only: comments are other people's text, so the answer is never logged (see ./pull-request-comments.ts).
		readPullRequestComments: request => pullRequestComments.read(request),
		fetchStatuses: async () => fetcher.statuses(),
		// Writes only remote-tracking refs, and never asks for credentials (see ./fetcher.ts).
		fetchNow: repository => fetcher.fetchNow(repository),
		// Issue 914: the home folder and no higher.
		listHostFolders: request => hostFolders.list(request),
		// Read-only: the worktrees where an agent sleeps, for a phone (issue 920).
		listSleepingAgents: async () => sessionLayout.sleepingAgents(),
		listChops: request => chops.list(request),
	},
	seeSession: id => seeSession(id),
	afterPreferencesSaved: (before, after) => {
		if (!sameTimberChoice(before.timber, after.timber)) void lookForTimberAgain();
		configureFetching(after.fetch);
		shownLimits.agentsSaved(before.agents, after.agents);
		shownLimits.colorsSaved(after.planLimitsColors);
		pageZoom = after.zoom;
		applyZoom(after.zoom);
		applyAlertPreferences(after);
		orchestration.preferencesSaved(before, after);
		followSpeechSwitch(speech, before, after);
		recordings.turn(after.recordTerminals);
		graphemes = after.terminalGraphemes;
	},
	// Issues 458 and 914: the window's unsaved text is asked again right before Timber or Git runs; the bridge asks the phone and its permission again.
	unsavedOnDesktop: () => unsavedFiles,
	unsavedWorktrees: () => unsavedWorktrees,
	changed: upkeep.heard,
	// Made further down, and asked only once a removal, a review's send, or a phone's start of a session does.
	removals: {
		run: (request, by, work) => removals.run(request, by, work),
		holds: (repository, path) => removals.holds(repository, path),
	},
};
// The window's build of the one handler set, as the engine contract suites check it (see ./engine-core.ts).
const core = createEngineCore(engineParts, { by: "window" });
const stopTypedWatch = typedWatch.start();
// The script the hooks run sits beside the settings, so every install of the app that shares them shares one hook.
const statusHooks = createStatusHookFiles({
	home: homedir(),
	scriptPath: join(dirname(settingsFile), statusHookName(process.platform)),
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
// Ports are read for the selected worktree on request only, never on a timer (see ./ports.ts).
/* Putting sessions to sleep, by the person or after a while idle (issue 533, see ./session-sleep.ts). */
const sessionSleep = createSessionSleep({
	layout: sessionLayout,
	terminals,
	tell: slept => events.tell("sessionsSlept", slept),
	idleMinutes: async () => (await preferences.load()).idleSleep,
	attention: () => core.attention(),
});
/** The saved agents whose executable was found, by name only: no command or path leaves. The window's call and the phone's are this one. */
const startableAgents = async () => foundNames(await terminals.locateAgents());
/** What Timber's settings say about waiting for setup in a listed repository, as the window reads it. */
const readSetupWait = (repository: string) => readSetupWaitWith(request => timberSettings.read(request), repository);
// The Containers view's reads and actions: Docker and Git only, in the repositories of the app's list (see ./containers.ts).
const containers = createContainers({ repositories: () => upkeep.targets().map(target => target.path), listWorktrees: path => listWorktreePaths(path), attention: () => core.attention(), changed: () => ports.forget() });
const ports = createPorts({ listWorktrees: createWorktreePaths({ targets: upkeep.targets }), leaders: () => terminals.leaders(), attention: () => core.attention() });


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
	ask: (live, kept) => rpc.request.askQuit({ live, kept, ...quitGroupsOf(terminals.list()) }, { maxRequestTime: 2000 }),
	// The kept sessions are let go and run on, unless the person chose to stop them too.
	endAll: options => options?.stopKept ? terminals.stopAll() : terminals.closeAll(),
	quit: () => Utils.quit(),
	// Which sessions run is saved before they end, so they open again on the next launch.
	...layoutUntilQuit,
});

// Runs the uninstaller the installer left beside the app, and nothing else (see ./uninstall.ts).
const uninstaller = createUninstaller({
	settingsFolder: dirname(settingsFile),
	// The sessions file goes first: the settings folder is removed only when nothing else is in it.
	forgetSettings: async () => {
		sessionLayout.discard();
		phoneSwitch.stop();
		rmSync(phoneTlsFolder(settingsFile), { recursive: true, force: true });
		rmSync(phoneUploadsFolder(settingsFile), { recursive: true, force: true });
		rmSync(phoneReportsFolder(settingsFile), { recursive: true, force: true });
		await speech.remove();
		// The key files and their keyring entries, before the settings folder, which goes only when nothing else is in it.
		let keysLeft: unknown = null;
		await forgetSecretFiles(Object.values(keyFiles)).catch(error => (keysLeft = error));
		await settings.discard();
		if (keysLeft !== null) throw keysLeft;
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
	onChange: state => events.tell("appUpdateChanged", state),
});

const rpc = BrowserView.defineRPC<AppRPC>({
	maxRequestTime: 15_000,
	handlers: {
		requests: {
			// The core's requests, the ones a phone asks too, from the one built handler set (see ./engine-core.ts).
			...windowRequests(core),
			// The window's listings are kept as it was given them, for the first look at a new selection (see ./shown-listings.ts).
			listRepositories: () => shownListings.shown(() => core.listRepositories()),
			loadRepository: ([path]) => shownListings.shown(() => core.loadRepository(path)),
			appInfo: () => ({ version: APP_VERSION, rendering: renderingAtStart }),
			recheckTimber: () => timber.refresh(),
			addRepository: () => upkeep.add(),
			createRepositoryGroup: ([name, repository, parent]) => repositories.createGroup(name, repository ?? undefined, parent ?? undefined),
			renameRepositoryGroup: ([id, name]) => repositories.renameGroup(id, name),
			deleteRepositoryGroup: ([id]) => repositories.deleteGroup(id),
			// Icons only change the settings file too. Setting one waits on the file picker or the network, so it is not timed out.
			listRepositoryAgents: () => repositories.listAgents(),
			listSidebarIcons: () => sidebarIcons.list(),
			readRemoteIconSource: ([path]) => sidebarIcons.remoteSource(path),
			// Read-only; the URLs lose their credentials before they leave this process and are never logged.
			listRemotes: ([path]) => listRemotes(path, candidate => repositories.includes(candidate)),
			takeReviewLink: () => reviewLinks.take(),
			setSidebarIcon: ([target, choice]) => sidebarIcons.set(target, choice),
			// Port address templates only change the settings file too, never Timber's config.
			listPortAddresses: () => portAddresses.listPortAddresses(),
			setPortAddress: ([repository, template]) => portAddresses.setPortAddress(repository, template),
			setWorktreeBase: ([request]) => worktrees.setBase(request),
			loadLayout: () => layout.load(),
			saveLayout: ([next]) => layout.save(next),
			loadPreferences: () => preferences.load(),
			// Looks for the saved agents' executables only; nothing starts (see ./terminals.ts).
			locateAgents: () => terminals.locateAgents(),
			// Runs the saved agents' status commands from the registry. Their output can hold an email address: only the state leaves (see ./agent-sign-in.ts).
			agentSignIns: () => signIns.read(),
			// Runs the saved agents' own clients for their plan limits, or asks Cursor or OpenCode Go with the person's key. Their answers can hold an account's id: only the windows leave (see ./agent-usage.ts).
			agentUsage: ([request]) => shownLimits.heard(() => usage.read(request ?? {})),
			// Which agents have a key, never the key itself (see ./agent-keys.ts).
			agentUsageKeys: async () => ({ agents: agentKeys.agents(), problem: agentKeys.problem() }),
			setAgentUsageKey: async ([{ agent, key }]) => {
				const before = agentKeys.key(agent);
				const problem = agentKeys.set(agent, key);
				if (problem === null) {
					const after = agentKeys.key(agent);
					usage.keyChanged(agent, after !== null && after !== before);
					shownLimits.keySaved(agent);
				}
				return { agents: agentKeys.agents(), problem };
			},
			// Reads and writes only the app's entries in an agent's file the registry names, for an agent a saved row runs (see ./status-hook-files.ts).
			statusHooks: () => statusHooks.list(),
			installStatusHook: ([request]) => statusHooks.install(request),
			removeStatusHook: ([request]) => statusHooks.remove(request),
			retiredStatusHook: () => statusHooks.retired(),
			removeRetiredStatusHook: ([request]) => statusHooks.removeRetired(request),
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
			// Read-only: Timber lists who can review with its own login and changes nothing (see ./reviewers.ts).
			readReviewers: ([request]) => reviewers.read(request),
			// Lists the reviews on the review remote; Timber deletes its scratch copies (see ./reviews.ts).
			listReviews: ([request]) => reviews.list(request),
			// Deletes a review for everyone. The interface asks first, and Timber refuses anyone but the pull request's author.
			deleteReview: ([request]) => reviews.delete(request),
			// Read-only, as listIssues: the custom filters of the repository's Jira board (see ./issue-lists.ts).
			listBoardFilters: ([request]) => issueLists.boardFilters(request),
			// Read-only, as listIssues: the saved Jira filters the login can see (see ./issue-lists.ts).
			listSavedFilters: ([request]) => issueLists.savedFilters(request),
			listMilestones: ([request]) => issueLists.milestones(request),
			// Restores into a new folder and branch; Timber never changes the backup or its source (see ./backups.ts).
			restoreBackup: ([request]) => backups.restore(request),
			// Backs up a listed worktree's paused rebase before the app sends its conflicts to an agent (see ./backups.ts).
			backupPausedRebase: ([request]) => backups.create(request),
			// Read-only: the start of Claude Code's transcripts, never written (see ./agent-worktrees.ts).
			agentWorktreeParents: ([repository]) => agentWorktreeParents(repository),
			// Only names and tools leave the main process, never a preset's command (see ./arenas.ts).
			listArenaPresets: ([repository]) => arenas.presets(repository),
			// The request holds the task: never log it (see ./arenas.ts).
			newArena: ([request]) => coloredArenas.create(request),
			// Bots (see ./bots.ts). Records, instructions, comments, and field values are never logged.
			listBots: ([repository]) => listBots(repository),
			checkBot: ([repository, name, skip]) => bots.check(repository, name, skip),
			// Runs nothing for a bot that is off or not approved here, read inside the repository's turn.
			takeBot: ([repository, name, key, options]) => bots.take(repository, name, key, options ?? undefined),
			verifyBot: ([repository, name, worktree]) => bots.verify(repository, name, worktree),
			newBot: ([repository, template, name]) => bots.create(repository, template, name),
			approveBot: ([repository, name, digest, workflowDigest]) => bots.approve(repository, name, digest, workflowDigest),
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
				if (result.outcome === "disconnected") {
					slackBots.drop(repository, bot);
					watchRunner.drop(repository, bot);
				}
				return result;
			},
			slackState: ([repository, bot, app, owner, watch]) => slackSetup.state(repository, bot, app, owner, watch === true),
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
			// Runs the agent picked in the saved Settings, never one the window names. It holds file contents: never log it (see ./generate-text.ts).
			generateText: ([request]) => textGenerator.generate(request),
			stopGenerating: async ([id]) => textGenerator.stop(id),
			readFileOutside: ([request]) => worktreeFiles.readOutside(request),
			// Writes only that file, in place, and only a file that is there (see ./worktree-files.ts). It holds file contents: never log it.
			writeWorktreeFile: ([request]) => worktreeFiles.write(request),
			// Makes one new, empty file and the folders missing on the way, never over anything (see ./create-worktree-file.ts). Runs no Git.
			createWorktreeFile: ([request]) => worktreeFiles.create(request),
			// Read-only Git, only on a file a read would open (see ./line-blame.ts). It holds file contents: never log it.
			blameLine: ([request]) => lineBlame.read(request),
			// Read-only Docker and process table, only in a worktree Timber lists, never while the window is hidden (see ./ports.ts).
			readPorts: ([request]) => ports.read(request),
			// Answered once per run, so no sleeping chip shows twice; a reloaded window gets its chips from readSleepingSaved. Each chip starts with openTerminal, when it is shown, which checks it.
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
			// An arena's pick puts its winner's sessions to sleep before it moves their folder (issue 1164).
			sleepSessions: ([request]) => wakes.sleeping(request, () => sessionSleep.sleep(request)),
			// After an arena's winner took its name (issue 530): its sleeping chips go to the worktree at its new folder.
			moveSavedSessions: async ([from, to]) => sessionLayout.move(from, to),
			// The window's pane layout of a worktree, kept with its saved sessions (issue 840).
			reportPanes: async ([worktree, panes]) => sessionLayout.panes(worktree, panes),
			setSnoozed: async ([worktree, snoozed]) => {
				if (typeof worktree === "string" && worktree !== "") sessionLayout.snooze(worktree, snoozed === true);
			},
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
			uninstallPlan: () => uninstaller.plan(),
			// Removes the app, and its settings only when asked. Then the app quits (see ./uninstall.ts).
			uninstall: async ([request]) => {
				// Kept sessions end first, awaited: their host and its folders are the app's, and go with it.
				const stopped = await terminals.stopKept();
				if (stopped.outcome === "failed") return { outcome: "failed", message: `The sessions kept running in the background did not end, so nothing was removed: ${stopped.message}` };
				await removeWindowsHostFiles();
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
			setPhoneBridge: async ([{ enabled }]) => phoneSwitch.set(enabled),
			setPhoneNotify: async ([{ trigger, enabled }]) => setPhoneNotifyNow(trigger, enabled),
			setPhonePermission: async ([{ permission, enabled }]) => setPhonePermissionNow(permission, enabled),
			testPhoneNotify: ([{ id }]) => phonePush.test(id),
			newPhoneOffer: async ([request]) => {
				const phoneBridge = phoneSwitch.bridge();
				if (phoneBridge === null) throw new Error("The phone bridge is not running. Turn on Let phones connect first.");
				return phoneBridge.newOffer(request?.device);
			},
			endPhoneOffer: async () => phoneSwitch.bridge()?.endOffer(),
			answerPhoneAsk: async ([{ id, allow }]) => {
				const phoneBridge = phoneSwitch.bridge();
				if (phoneBridge === null) throw new Error("The phone bridge is not running.");
				phoneBridge.answerAsk(id, allow);
			},
			checkPhoneAway: async () => {
				phoneSwitch.checkSecure();
				return tailscale.away();
			},
			listPhones: async () => phonesNow(),
			revokePhone: async ([{ id }]) => {
				// Its files not sent go in both cases: the bridge, when it runs, does it too.
				phoneUploads.forget(id);
				const phoneBridge = phoneSwitch.bridge();
				if (phoneBridge) phoneBridge.revoke(id);
				else if (phonePairing.revoke(id)) {
					removals.recheck();
					tellPhones();
				}
				return phonesNow();
			},
			// Writes only the session's input, as one bracketed paste (see ./terminals.ts).
			pasteTerminal: async ([id, text]) => terminals.paste(id, text),
		},
		messages: {
			writeTerminal: ({ id, data }) => core.writeTerminal(id, data),
			resizeTerminal: ({ id, cols, rows }) => {
				terminals.resize(id, cols, rows);
				// The window sizes a terminal's rows and its own columns; the phones following it draw at the size it has.
				tellPhoneTerminal("a terminal's size", bridge => bridge.resized(id));
			},
			terminalDrawn: ({ id, seq }) => terminals.drawn(id, seq),
			// The saved sessions, the alerts, and what is watched follow the window (see ./engine-core.ts).
			attend: next => core.attend(next),
			windowReady: () => {
				windowReveal.ready();
				// A page that loaded again hears what the phones still have waiting (issue 1346).
				events.tell("phoneRemovalsChanged", removals.phoneRows());
			},
			watchWorktreeFolders: ({ folders }) => void worktreeFolders.watch(folders),
			watchShownFiles: watch => void shownFiles.watch(watch).catch(error => console.warn(`Could not watch the files in tabs: ${messageOf(error)}`)),
			stopWorktreeTextSearch: () => worktreeTextSearch.stop(),
			unsavedFiles: ({ count, worktrees }) => {
				unsavedFiles = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
				unsavedWorktrees = worktrees;
			},
			removing: ({ rows }) => removals.windowRemoving(rows),
			forcePushSeen: ({ repository, branch, at }) => {
				if (fetcher.acknowledge(repository, branch, at)) upkeep.passOn(repository);
			},
			statusSeen: ({ id, kind }) => terminals.see(id, kind),
			reviewSeen: seeReview,
		},
	} satisfies BunHandlers,
});

// Pass every reported change on to the window and the paired phones, which reload that repository.
repositoryChanges.subscribe(path => events.tell("repositoryChanged", { path }));

/**
 * A different newest Timber release, or another Timber chosen in Settings: look for Timber again, and tell the
 * window, which asks for the new answer.
 */
async function lookForTimberAgain(): Promise<void> {
	console.log(describeTimberStatus(await timber.refresh()));
	events.tell("timberChanged", {});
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
 * The phone bridge (see docs/phone.md), built by `phoneSwitch` above, only while phone.json says phones may connect
 * (Settings, Phone). Otherwise nothing listens. It serves the phone page the build copied beside the main process,
 * and calls the same handlers as the window. One that cannot start says why in the status, and the app runs on
 * without it. It writes only "Phone bridge on at host:port."; the pairing link, tokens, and keys are never logged.
 */
function phonesNow(): PairedPhone[] {
	const live = phoneSwitch.bridge()?.connectedIds() ?? new Set<string>();
	return phonePairing.list().map(phone => ({ ...phone, connected: live.has(phone.id) }));
}

const tellPhones = () => events.tell("phonesChanged", { phones: phonesNow() });

const phoneStatus = (): PhoneBridgeStatus => phoneSwitch.status();

const tellPhoneStatus = () => events.tell("phoneStatusChanged", phoneStatus());

/** A paired phone watches the workspace: while one is connected, changes reach it with the window hidden. */
const watchPhones = () => watching.phone((phoneSwitch.bridge()?.connectedIds().size ?? 0) > 0);

/*
 * Which worktrees are being removed, and the queue of the phones' Clean up merged (issue 1346, ./removals.ts). Kept over a
 * bridge that stops and starts, so a run goes on while no phone is connected. It stops only for what a person turned off.
 */
const removals = createRemovals({
	apply: (request, whyNot) => applyForPhone(phoneRemovalSources(engineParts), request, whyNot),
	mayDeleteReview: preview => done.mayDeleteReview(preview),
	paired: deviceId => phonePairing.device(deviceId) !== null,
	whyStopped: () => !phonePairing.enabled() ? "Let phones connect is off on the desktop." : phonePairing.permissions().removal ? null : PERMISSION_REFUSED.removal,
	describe: repository => repositories.find(repository),
	settled: upkeep.heard,
	tellWindow: () => events.tell("phoneRemovalsChanged", removals.phoneRows()),
	tellPhones: () => phoneSwitch.bridge()?.removalsChanged(),
});

// Kept over a bridge that stops and starts, so an issue a phone made before is not made again.
const phoneAttempts = createPhoneAttempts();

function setPhoneNotifyNow(trigger: PhoneTrigger, enabled: boolean): PhoneBridgeStatus {
	if (!setNotifyFor(phonePairing, trigger, enabled)) return phoneStatus();
	// What `readPush` answers as `enabled`, for a screen of a phone that shows it.
	events.tellPhone("pushChanged", { enabled: phonesNotified(phonePairing) });
	phoneAlerts.review();
	tellPhoneStatus();
	return phoneStatus();
}

function setPhonePermissionNow(permission: PhonePermission, enabled: boolean): PhoneBridgeStatus {
	if (!setPermissionFor(phonePairing, permission, enabled)) return phoneStatus();
	events.tellPhone("permissionsChanged", phonePairing.permissions());
	// Done and Discard turned off: what a phone had waiting does not start.
	removals.recheck();
	tellPhoneStatus();
	return phoneStatus();
}

// What the sidebar draws from the settings file: told to the window and the phones whenever a save changed it (issue 867).
// Nothing while TIMBER_APP_REPOS names the list, since the file does not decide it then.
settings.onSaved((before, after) => {
	if (overrideRepositoryPaths(process.env) !== null) return;
	const state = sidebarStateOf(after);
	if (!sameSidebarState(sidebarStateOf(before), state)) events.tell("sidebarChanged", state);
});

// How a phone lists or runs chops (issue 916): told whenever a save changed it. The window reads its own preferences.
settings.onSaved((before, after) => {
	if (chopOptionsDiffer(before, after)) events.tellPhone("chopOptionsChanged", {});
});

// Orchestration turned on or off (issue 1093): a phone shows its row and board only while it is on here.
settings.onSaved((before, after) => {
	orchestrationShown = after.preferences?.showOrchestration === true;
	if (orchestrationShown !== (before.preferences?.showOrchestration === true)) events.tellPhone("orchestrationChanged", { shown: orchestrationShown });
});

// A repository that left the list ends the watches of its worktrees (issue 867). Nothing while TIMBER_APP_REPOS names the list.
settings.onSaved((before, after) => {
	if (overrideRepositoryPaths(process.env) !== null) return;
	const paths = after.repositories.map(entry => entry.path);
	if (before.repositories.map(entry => entry.path).join("\0") === paths.join("\0")) return;
	worktreeEdits.keepRepositories(paths);
});

// A keyring that is slow, or asks to be unlocked, holds nothing up: the window opens, and what needs the keys follows once it answers.
if (Object.values(keyFiles).some(file => file.blocked() !== null)) void keysLoaded.then(followLateKeys);
else phoneSwitch.startIfOn();

/** The keyring answered late, or was unlocked from Settings: start what was waiting for the keys, and have the window read them again. */
function followLateKeys(): void {
	phoneSwitch.startIfOn();
	tellPhones();
	tellPhoneStatus();
	for (const agent of agentKeys.agents()) usage.keyChanged(agent, true);
	// The window reads each repository's bots again, which opens their Slack sockets.
	void repositories.list()
		.then(listed => listed.forEach(repository => readBotsAgain(repository.path)))
		.catch(error => console.warn(`The bots were not read again: ${messageOf(error)}`));
}

/** A notice was clicked while the app was closed: once the window took the saved sessions, show that session. */
function showKeptSession(): void {
	const id = pendingShow;
	const handoffs = pendingHandoffs;
	pendingShow = null;
	pendingHandoffs = [];
	if (id === null && handoffs.length === 0) return;
	setTimeout(() => {
		for (const handoff of handoffs) events.tell("worktreeHandedOff", handoff);
		if (id !== null) events.tell("showSession", { id });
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
	hostClient.onHandoff(handoff => events.tell("worktreeHandedOff", handoff));
	const attached = await hostClient.attach().catch(() => null);
	if (attached !== null) {
		terminals.adopt(attached.sessions, session => sessionLayout.adopted(session));
		// Records `timber new` handed over while the app was closed are opened once the window can take them, as when it was open.
		pendingHandoffs = attached.handoffs;
		pendingShow = attached.show;
	}
	// A host slow to answer has its sessions taken over first; with no host there is nothing to wait for.
	void hostClient.slow().finally(() => {
		// The crew folders of kept sessions that are gone. Only where the host's sessions are all known: it answered, or none listens.
		const seen = { elsewhere: queuesElsewhere, attached: attached !== null, hostListens: existsSync(hostFolderPaths.socket), otherVersion: hostClient.otherVersion(), foreign: hostClient.foreign() };
		if (knowsKeptSessions(seen)) crew.cleanup(new Set(terminals.list().map(session => session.id)));
		keptSessionsKnown = true;
		orchestration.launched();
	});
	pushHostSettings();
	// Windows has no restarter yet: a click while the app is closed runs the install's launcher.
	void (process.platform === "win32" ? Promise.resolve(windowsLaunch(process.execPath, process.env)) : restarter.launch()).then(launch => {
		hostLaunch = launch;
		pushHostSettings();
	});
} else {
	if (!queuesElsewhere) crew.cleanup(new Set());
	keptSessionsKnown = true;
	orchestration.launched();
}

/* The saved theme is on the page before it is first drawn (see docs/architecture.md, "Themes"). */
const startingPreferences = await preferences.load().catch(() => defaultPreferences());
/** The zoom the window last drew at, put back after the page is loaded again (see ./window-recovery.ts). */
let pageZoom = startingPreferences.zoom;
const windowUrl = await mainViewUrl();

const mainWindow = new BrowserWindow({
	title: APP_NAME,
	url: windowUrl,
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
// macOS shows only the app name until a menu is set (issue 1056). Other platforms keep the menu they have.
installMacAppMenu(process.platform, menu => ApplicationMenu.setApplicationMenu(menu));
const windowRecovery = process.platform === "darwin"
	? createWindowRecovery({
		ping: async () => {
			const answer = await (rpc.request as unknown as { evaluateJavascriptWithResponse: (params: { script: string }, options: { maxRequestTime: number }) => Promise<unknown> })
				.evaluateJavascriptWithResponse({ script: WINDOW_PING_SCRIPT }, { maxRequestTime: WINDOW_PING_LIMIT_MS });
			return answer === true;
		},
		reload: () => {
			mainWindow.webview.loadURL(windowUrl);
			applyZoom(pageZoom);
		},
	})
	: null;
mainWindow.webview.on("did-navigate", () => applyZoom(pageZoom));
const windowReveal = createWindowReveal(by => {
	mainWindow.show();
	// Maximized only once shown: on Linux a window maximized while hidden shows at its normal size while
	// still counting as maximized, so the first click on the maximize button did nothing visible.
	if (savedWindow?.maximized) mainWindow.maximize();
	if (by === "fallback") console.warn("The interface did not say it was drawn, so the window was shown anyway.");
	// macOS: WebKit can end the page and leave the window blank (see ./window-recovery.ts).
	windowRecovery?.start();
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
	events.tell("reviewLinkArrived", {});
});
mainWindow.on("resize", () => windowMemory.changed());
mainWindow.on("move", () => windowMemory.changed());

/** Draw the interface at this zoom (see docs/architecture.md, "Interface zoom"). The window stays usable when it fails. */
function applyZoom(zoom: number): void {
	try {
		mainWindow.setPageZoom(zoom);
		computerViews.zoomed(zoom);
	} catch (error) {
		console.warn(`Could not set the zoom: ${messageOf(error)}`);
	}
}
applyZoom(startingPreferences.zoom);
recordings.turn(startingPreferences.recordTerminals);
graphemes = startingPreferences.terminalGraphemes;
// Closing the last window quits the app, so it asks the same question first.
mainWindow.on("will-close", event => {
	if (!quitGuard.mayQuit()) (event as QuitEvent).response = { allow: false };
	else windowRecovery?.stop();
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
