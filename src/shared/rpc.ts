import type { SessionsSlept, SleepRequest } from "./sleep";
import type { WorktreeHandoff } from "./handoff";
import type { RPCSchema } from "electrobun/view";
import type { NewArenaRequest, PickArenaRequest } from "./arenas";
import type { BotWorktreeRequest, IssueUpdate, StartBotAgentRequest, TakeBotOptions } from "./bots";
import type { IssueCreateRequest } from "./issue-create";
import type { BotNotice } from "./status-notices";
import type { SlackActivity, SlackConfigTokens } from "./slack";
import type { SlackCall } from "./slack-events";
import type { SlackItem } from "./slack-items";
import type { ChopsRequest, RunChopRequest } from "./chops";
import type { Attention } from "./attention";
import type { BackupCreateRequest, BackupDeleteRequest, BackupRestoreRequest } from "./backups";
import type { AgentId } from "./agent-registry";
import type { Engine } from "./engine";
import type { ForcePushSeen, RepositoryFetch } from "./git-fetch";
import type { ReviewSeen } from "./review-rounds";
import type { FileChangesRequest, FileDiffRequest } from "./file-changes";
import type { IndexWriteRequest } from "./index-writes";
import type { CommitRequest } from "./commit-staged";
import type { GenerateTextRequest } from "./generate-text";
import type { DiscardRequest } from "./discard-files";
import type { OutsideFileRequest, WorktreeFileRequest, WorktreeFileWriteRequest } from "./worktree-files";
import type { WorktreeFileCreateRequest } from "./new-file";
import type { WorktreeFolderChange, WorktreeFolderRequest, WorktreeFolderWatch } from "./worktree-folders";
import type { WorktreeFilesRequest } from "./worktree-file-list";
import type { LineBlameRequest } from "./line-blame";
import type { WorktreeTextSearchRequest } from "./worktree-text-search";
import type { Layout } from "./layout";
import type { PortsRequest } from "./ports";
import type { RebaseRequest } from "./timber-rebase";
import type { RestoreTag } from "./saved-sessions";
import type { SyncActionRequest } from "./sync-actions";
import type { SetBaseRequest } from "./timber-base";
import type { SidebarState } from "./sidebar-state";
import type { CreatePullRequestRequest, HeadSubjectRequest } from "./timber-pr";
import type { PullRequestCommentsRequest } from "./pull-request-comments";
import type { IssueTracker, NewWorktreeRequest, OpenInEditorRequest, OpenWorktreeRequest, ShowInFileManagerRequest } from "./model";
import type { Preferences } from "./preferences";
import type { IconChoice, IconTarget } from "./sidebar-icons";
import type { HeaderTarget, SetWorktreeTagRequest, TagColor } from "./worktree-tags";
import type { IssueSearchRequest } from "./issue-search";
import type { IssueListRequest } from "./issue-lists";
import type { BoardFiltersRequest } from "./board-filters";
import type { SavedFiltersRequest } from "./saved-filters";
import type { IssuePeopleRequest } from "./issue-people";
import type { MilestonesRequest } from "./issue-milestones";
import type { IssueDetailsRequest } from "./issue-details";
import type { IssueStatusesRequest } from "./issue-statuses";
import type { IssueRequest } from "./issues";
import type { ReviewersRequest } from "./reviewers";
import type { ReviewDeleteRequest, ReviewListRequest } from "./timber-reviews";
import type { ReviewDecideRequest, ReviewRequest, ReviewRoundRequest, ReviewShotRequest } from "./review-artifact";
import type { Theme } from "./theme";
import type { SoundChoice } from "./sound-setting";
import type { RepositoryAgentChange } from "./repository-agents";
import type { StatusHookRequest } from "./status-hooks";
import type { AgentSkillAction } from "./agent-skill";
import type { OpenTerminalRequest, QuitRequest, TerminalChange, TerminalOutput } from "./terminal";
import type { TimberConnectionCheckRequest, TimberSettingsRequest, TimberSettingsSaveRequest } from "./timber-config";
import type { DoneApplyRequest, DonePreviewRequest } from "./timber-done";
import type { UninstallRequest } from "./uninstall";
import type { AppUpdateInstallRequest, AppUpdateState } from "./app-update";
import type { PairedPhone, PhoneBridgeStatus, PhoneTrigger } from "./phone/settings";

/** What the engine answers for a request, so the bridge and the contract cannot drift apart. */
type Answer<Name extends keyof Engine> = Awaited<ReturnType<Engine[Name]>>;

/**
 * The typed bridge between the Bun main process and the interface.
 * Types only: both sides import this file and it emits no runtime code.
 * Each response is what `Engine` in ./engine.ts answers. Keep the requests
 * and their params in step with it.
 */
export type AppRPC = {
	bun: RPCSchema<{
		requests: {
			appInfo: { params: {}; response: Answer<"appInfo"> };
			timberStatus: { params: {}; response: Answer<"timberStatus"> };
			recheckTimber: { params: {}; response: Answer<"recheckTimber"> };
			listRepositories: { params: {}; response: Answer<"listRepositories"> };
			/** Answers only when the folder picker closes, so the caller must not time it out. */
			addRepository: { params: {}; response: Answer<"addRepository"> };
			removeRepository: { params: { path: string }; response: Answer<"removeRepository"> };
			reorderRepositories: { params: { order: string[] }; response: Answer<"reorderRepositories"> };
			reorderWorktrees: { params: { repository: string; order: string[] }; response: Answer<"reorderWorktrees"> };
			listRepositoryGroups: { params: {}; response: Answer<"listRepositoryGroups"> };
			createRepositoryGroup: { params: { name: string; repository: string | null; parent: string | null }; response: Answer<"createRepositoryGroup"> };
			renameRepositoryGroup: { params: { id: string; name: string }; response: Answer<"renameRepositoryGroup"> };
			deleteRepositoryGroup: { params: { id: string }; response: Answer<"deleteRepositoryGroup"> };
			moveRepositoryGroup: { params: { id: string; parent: string | null; before: string | null }; response: Answer<"moveRepositoryGroup"> };
			placeRepository: { params: { path: string; group: string | null; order: string[] | null }; response: Answer<"placeRepository"> };
			listRepositoryAgents: { params: {}; response: Answer<"listRepositoryAgents"> };
			listSidebarIcons: { params: {}; response: Answer<"listSidebarIcons"> };
			readRemoteIconSource: { params: { path: string }; response: Answer<"readRemoteIconSource"> };
			listRemotes: { params: { path: string }; response: Answer<"listRemotes"> };
			takeReviewLink: { params: {}; response: Answer<"takeReviewLink"> };
			/** Answers only when the file picker closes or the fetch ends, so the caller must not time it out. */
			setSidebarIcon: { params: { target: IconTarget; choice: IconChoice | null }; response: Answer<"setSidebarIcon"> };
			listSidebarTags: { params: {}; response: Answer<"listSidebarTags"> };
			listTags: { params: {}; response: Answer<"listTags"> };
			readPullSetting: { params: {}; response: Answer<"readPullSetting"> };
			readShowIgnoredFiles: { params: {}; response: Answer<"readShowIgnoredFiles"> };
			setWorktreeTag: { params: SetWorktreeTagRequest; response: Answer<"setWorktreeTag"> };
			setHeaderColor: { params: { target: HeaderTarget; color: TagColor | null }; response: Answer<"setHeaderColor"> };
			listPortAddresses: { params: {}; response: Answer<"listPortAddresses"> };
			setPortAddress: { params: { repository: string; template: string | null }; response: Answer<"setPortAddress"> };
			loadRepository: { params: { path: string }; response: Answer<"loadRepository"> };
			listBranches: { params: { repository: string }; response: Answer<"listBranches"> };
			/** Answers only when Timber and its setup scripts have ended, so the caller must not time it out. */
			newWorktree: { params: NewWorktreeRequest; response: Answer<"newWorktree"> };
			/** As `newWorktree`: no time limit. */
			openWorktree: { params: OpenWorktreeRequest; response: Answer<"openWorktree"> };
			/** As `newWorktree`: Git hooks and a fetch take as long as they take, so the caller must not time it out. */
			rebaseWorktree: { params: RebaseRequest; response: Answer<"rebaseWorktree"> };
			/** As `newWorktree`: a fetch, a fast-forward, and Git hooks take as long as they take, so the caller must not time it out. */
			runSyncAction: { params: SyncActionRequest; response: Answer<"runSyncAction"> };
			/** As `newWorktree`: checking a remote base reaches the network, so the caller must not time it out. */
			setWorktreeBase: { params: SetBaseRequest; response: Answer<"setWorktreeBase"> };
			/** As `newWorktree`: a push and GitHub take as long as they take, so the caller must not time it out. */
			createPullRequest: { params: CreatePullRequestRequest; response: Answer<"createPullRequest"> };
			readHeadSubject: { params: HeadSubjectRequest; response: Answer<"readHeadSubject"> };
			loadLayout: { params: {}; response: Answer<"loadLayout"> };
			saveLayout: { params: { layout: Layout }; response: Answer<"saveLayout"> };
			loadPreferences: { params: {}; response: Answer<"loadPreferences"> };
			savePreferences: { params: { change: Partial<Preferences>; repositoryAgents: RepositoryAgentChange | null }; response: Answer<"savePreferences"> };
			locateAgents: { params: {}; response: Answer<"locateAgents"> };
			listStartableAgents: { params: {}; response: Answer<"listStartableAgents"> };
			readSetupWait: { params: { repository: string }; response: Answer<"readSetupWait"> };
			agentSignIns: { params: {}; response: Answer<"agentSignIns"> };
			agentUsage: { params: { fresh?: boolean; name?: string }; response: Answer<"agentUsage"> };
			useUsageReset: { params: { name: string; attempt: string }; response: Answer<"useUsageReset"> };
			agentUsageKeys: { params: {}; response: Answer<"agentUsageKeys"> };
			setAgentUsageKey: { params: { agent: AgentId; key: string | null }; response: Answer<"setAgentUsageKey"> };
			statusHooks: { params: {}; response: Answer<"statusHooks"> };
			installStatusHook: { params: StatusHookRequest; response: Answer<"installStatusHook"> };
			removeStatusHook: { params: StatusHookRequest; response: Answer<"removeStatusHook"> };
			agentSkill: { params: {}; response: Answer<"agentSkill"> };
			changeAgentSkill: { params: { action: AgentSkillAction }; response: Answer<"changeAgentSkill"> };
			/** Waits for the person to pick a folder, so the caller must not time it out. */
			exportTheme: { params: { theme: Theme }; response: Answer<"exportTheme"> };
			/** Waits for the person to pick a file, so the caller must not time it out. */
			importTheme: { params: {}; response: Answer<"importTheme"> };
			chooseSoundFile: { params: {}; response: Answer<"chooseSoundFile"> };
			playSound: { params: { choice: SoundChoice }; response: Answer<"playSound"> };
			openInEditor: { params: OpenInEditorRequest; response: Answer<"openInEditor"> };
			showInFileManager: { params: ShowInFileManagerRequest; response: Answer<"showInFileManager"> };
			/** Waits up to thirty seconds for Timber, so the caller allows longer. */
			readTimberSettings: { params: TimberSettingsRequest; response: Answer<"readTimberSettings"> };
			/** Answers only when Timber has ended. It holds a lock and may wait on it, so the caller must not time it out. */
			saveTimberSettings: { params: TimberSettingsSaveRequest; response: Answer<"saveTimberSettings"> };
			/** Waits up to thirty seconds for Timber's login check, so the caller allows longer. */
			checkTimberConnection: { params: TimberConnectionCheckRequest; response: Answer<"checkTimberConnection"> };
			/** The main process stops Timber after ten seconds, inside the default time limit. */
			listWorkflows: { params: { repository: string }; response: Answer<"listWorkflows"> };
			/** The main process stops Timber after thirty seconds and Git after ten, so the caller allows longer. */
			readIssueTrackers: { params: { repository: string }; response: Answer<"readIssueTrackers"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			readPullRequests: { params: { repository: string }; response: Answer<"readPullRequests"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			readPullRequestComments: { params: PullRequestCommentsRequest; response: Answer<"readPullRequestComments"> };
			readIssue: { params: IssueRequest; response: Answer<"readIssue"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			readReviewers: { params: ReviewersRequest; response: Answer<"readReviewers"> };
			/** The main process stops Timber after two minutes, so the caller allows longer. */
			listReviews: { params: ReviewListRequest; response: Answer<"listReviews"> };
			/** Answers when Timber has ended, which the main process allows two minutes. */
			deleteReview: { params: ReviewDeleteRequest; response: Answer<"deleteReview"> };
			/** The main process stops a read after thirty seconds, and a decision or a sync after five minutes, so the caller allows longer. */
			readReview: { params: ReviewRequest; response: Answer<"readReview"> };
			decideReview: { params: ReviewDecideRequest; response: Answer<"decideReview"> };
			syncReview: { params: ReviewRequest; response: Answer<"syncReview"> };
			readReviewRound: { params: ReviewRoundRequest; response: Answer<"readReviewRound"> };
			readReviewShot: { params: ReviewShotRequest; response: Answer<"readReviewShot"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			searchIssues: { params: IssueSearchRequest; response: Answer<"searchIssues"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			listIssues: { params: IssueListRequest; response: Answer<"listIssues"> };
			readIssueStatuses: { params: IssueStatusesRequest; response: Answer<"readIssueStatuses"> };
			readMoveSupport: { params: { repository: string; tracker: IssueTracker }; response: Answer<"readMoveSupport"> };
			readIssueDetails: { params: IssueDetailsRequest; response: Answer<"readIssueDetails"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			listBoardFilters: { params: BoardFiltersRequest; response: Answer<"listBoardFilters"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			listSavedFilters: { params: SavedFiltersRequest; response: Answer<"listSavedFilters"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			listIssuePeople: { params: IssuePeopleRequest; response: Answer<"listIssuePeople"> };
			listMilestones: { params: MilestonesRequest; response: Answer<"listMilestones"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			readBackups: { params: { repository: string }; response: Answer<"readBackups"> };
			/** Answers only when Timber has ended, after it copied every file back, so the caller must not time it out. */
			restoreBackup: { params: BackupRestoreRequest; response: Answer<"restoreBackup"> };
			/** As `restoreBackup`: no time limit. */
			backupPausedRebase: { params: BackupCreateRequest; response: Answer<"backupPausedRebase"> };
			/** As `restoreBackup`: no time limit. */
			deleteBackup: { params: BackupDeleteRequest; response: Answer<"deleteBackup"> };
			/** The main process stops Timber after thirty seconds, so the caller allows longer. */
			listArenas: { params: { repository: string }; response: Answer<"listArenas"> };
			/** Reads only the start of changed transcripts, after the latest listing, which may run `timber ls`. */
			agentWorktreeParents: { params: { repository: string }; response: Answer<"agentWorktreeParents"> };
			/** As `listArenas`. */
			listArenaPresets: { params: { repository: string }; response: Answer<"listArenaPresets"> };
			/** As `listArenas`. */
			listArenaTools: { params: { repository: string }; response: Answer<"listArenaTools"> };
			listArenaModels: { params: { repository: string; tool: string }; response: Answer<"listArenaModels"> };
			/** As `listArenas`. */
			inspectArena: { params: { repository: string; arena: string }; response: Answer<"inspectArena"> };
			/** Answers only when Timber and every attempt's setup have ended, so the caller must not time it out. */
			newArena: { params: NewArenaRequest; response: Answer<"newArena"> };
			/** Answers only when Timber has archived and removed the other attempts, so the caller must not time it out. */
			pickArena: { params: PickArenaRequest; response: Answer<"pickArena"> };
			listBots: { params: { repository: string }; response: Answer<"listBots"> };
			checkBot: { params: { repository: string; name: string; skip: string[] }; response: Answer<"checkBot"> };
			/** Waits for the repository's turn, so the caller must not time it out. */
			takeBot: { params: { repository: string; name: string; key: string; options?: TakeBotOptions }; response: Answer<"takeBot"> };
			verifyBot: { params: { repository: string; name: string; worktree: string }; response: Answer<"verifyBot"> };
			updateIssue: { params: { repository: string; key: string; update: IssueUpdate }; response: Answer<"updateIssue"> };
			createIssue: { params: { repository: string; request: IssueCreateRequest }; response: Answer<"createIssue"> };
			newBot: { params: { repository: string; template: string; name: string }; response: Answer<"newBot"> };
			approveBot: { params: { repository: string; name: string; digest: string; workflowDigest: string }; response: Answer<"approveBot"> };
			setBotEnabled: { params: { repository: string; name: string; on: boolean }; response: Answer<"setBotEnabled"> };
			botRecords: { params: { repository: string }; response: Answer<"botRecords"> };
			retryBotKey: { params: { repository: string; name: string; key: string }; response: Answer<"retryBotKey"> };
			startBotAgent: { params: StartBotAgentRequest; response: Answer<"startBotAgent"> };
			notifyBot: { params: BotNotice; response: Answer<"notifyBot"> };
			/** Waits for the repository's turn, behind setup that takes as long as it takes, so the caller must not time it out. */
			openBotPullRequest: { params: BotWorktreeRequest; response: Answer<"openBotPullRequest"> };
			finishBot: { params: BotWorktreeRequest; response: Answer<"finishBot"> };
			slackConnectStart: { params: { repository: string; bot: string; config?: SlackConfigTokens }; response: Answer<"slackConnectStart"> };
			slackConnectFinish: { params: { repository: string; bot: string; botToken: string; appToken: string }; response: Answer<"slackConnectFinish"> };
			slackDisconnect: { params: { repository: string; bot: string }; response: Answer<"slackDisconnect"> };
			slackState: { params: { repository: string; bot: string; app: string | null; owner: string | null }; response: Answer<"slackState"> };
			slackReply: { params: { repository: string; bot: string; thread: { channel: string; threadTs: string }; text: string }; response: Answer<"slackReply"> };
			slackItems: { params: { repository: string }; response: Answer<"slackItems"> };
			putSlackItem: { params: { repository: string; item: SlackItem }; response: Answer<"putSlackItem"> };
			removeSlackItem: { params: { repository: string; bot: string; key: string }; response: Answer<"removeSlackItem"> };
			slackMembers: { params: { repository: string; bot: string }; response: Answer<"slackMembers"> };
			slackAddCallers: { params: { repository: string; bot: string; members: string[] }; response: Answer<"slackAddCallers"> };
			previewDone: { params: DonePreviewRequest; response: Answer<"previewDone"> };
			/** Answers only when Timber has ended. Scripts that run before deletion take as long as they take, so the caller must not time it out. */
			applyDone: { params: DoneApplyRequest; response: Answer<"applyDone"> };
			readFileChanges: { params: FileChangesRequest; response: Answer<"readFileChanges"> };
			readFileDiff: { params: FileDiffRequest; response: Answer<"readFileDiff"> };
			readChangedFile: { params: FileDiffRequest; response: Answer<"readChangedFile"> };
			stageFiles: { params: IndexWriteRequest; response: Answer<"stageFiles"> };
			unstageFiles: { params: IndexWriteRequest; response: Answer<"unstageFiles"> };
			discardFiles: { params: DiscardRequest; response: Answer<"discardFiles"> };
			/** Answers when Git and the hooks have ended, which the main process allows up to ten minutes. */
			commitStaged: { params: CommitRequest; response: Answer<"commitStaged"> };
			/** Answers when the agent has ended, which the main process allows up to five minutes. */
			generateText: { params: GenerateTextRequest; response: Answer<"generateText"> };
			stopGenerating: { params: { id: string }; response: Answer<"stopGenerating"> };
			readWorktreeFile: { params: WorktreeFileRequest; response: Answer<"readWorktreeFile"> };
			readFileOutside: { params: OutsideFileRequest; response: Answer<"readFileOutside"> };
			readFileStamp: { params: WorktreeFileRequest | OutsideFileRequest; response: Answer<"readFileStamp"> };
			readImageFile: { params: WorktreeFileRequest | OutsideFileRequest; response: Answer<"readImageFile"> };
			writeWorktreeFile: { params: WorktreeFileWriteRequest; response: Answer<"writeWorktreeFile"> };
			createWorktreeFile: { params: WorktreeFileCreateRequest; response: Answer<"createWorktreeFile"> };
			listWorktreeFolder: { params: WorktreeFolderRequest; response: Answer<"listWorktreeFolder"> };
			listWorktreeFiles: { params: WorktreeFilesRequest; response: Answer<"listWorktreeFiles"> };
			searchWorktreeText: { params: WorktreeTextSearchRequest; response: Answer<"searchWorktreeText"> };
			blameLine: { params: LineBlameRequest; response: Answer<"blameLine"> };
			readPorts: { params: PortsRequest; response: Answer<"readPorts"> };
			listChops: { params: ChopsRequest; response: Answer<"listChops"> };
			runChop: { params: RunChopRequest; response: Answer<"runChop"> };
			listTerminals: { params: {}; response: Answer<"listTerminals"> };
			takeSavedSessions: { params: {}; response: Answer<"takeSavedSessions"> };
			forgetSavedSessions: { params: { worktrees: string[] }; response: Answer<"forgetSavedSessions"> };
			dropSavedSession: { params: { tag: RestoreTag }; response: Answer<"dropSavedSession"> };
			sleepable: { params: { sessions: string[] }; response: Answer<"sleepable"> };
			sleepSessions: { params: SleepRequest; response: Answer<"sleepSessions"> };
			setSnoozed: { params: { worktree: string; snoozed: boolean }; response: Answer<"setSnoozed"> };
			moveSavedSessions: { params: { from: string; to: string }; response: Answer<"moveSavedSessions"> };
			openTerminal: { params: OpenTerminalRequest; response: Answer<"openTerminal"> };
			readTerminal: { params: { id: string }; response: Answer<"readTerminal"> };
			renameTerminal: { params: { id: string; name: string }; response: Answer<"renameTerminal"> };
			closeTerminal: { params: { id: string }; response: Answer<"closeTerminal"> };
			pasteTerminal: { params: { id: string; text: string }; response: Answer<"pasteTerminal"> };
			confirmQuit: { params: { stopKept?: boolean }; response: Answer<"confirmQuit"> };
			keptSessionsPlan: { params: {}; response: Answer<"keptSessionsPlan"> };
			stopKeptSessions: { params: {}; response: Answer<"stopKeptSessions"> };
			writeClipboard: { params: { text: string }; response: Answer<"writeClipboard"> };
			readClipboard: { params: {}; response: Answer<"readClipboard"> };
			openLink: { params: { url: string }; response: Answer<"openLink"> };
			fetchStatuses: { params: {}; response: Answer<"fetchStatuses"> };
			/** Answers only when the fetch has ended, which can take minutes, so the caller must not time it out. */
			fetchNow: { params: { repository: string }; response: Answer<"fetchNow"> };
			uninstallPlan: { params: {}; response: Answer<"uninstallPlan"> };
			/** The main process stops a stuck uninstaller after a minute, so the caller allows longer. The app quits right after a good answer. */
			uninstall: { params: UninstallRequest; response: Answer<"uninstall"> };
			restartPlan: { params: {}; response: Answer<"restartPlan"> };
			/** Ending every session can take a moment, so the caller allows longer. When it works, the app quits before it answers. */
			restart: { params: {}; response: Answer<"restart"> };
			appUpdate: { params: {}; response: Answer<"appUpdate"> };
			checkForAppUpdate: { params: {}; response: Answer<"checkForAppUpdate"> };
			/** Ending every session can take a moment, so the caller allows longer. When it works, the app quits before it answers. */
			installAppUpdate: { params: AppUpdateInstallRequest; response: Answer<"installAppUpdate"> };
			phoneBridgeStatus: { params: {}; response: Answer<"phoneBridgeStatus"> };
			setPhoneBridge: { params: { enabled: boolean }; response: Answer<"setPhoneBridge"> };
			setPhoneNotify: { params: { trigger: PhoneTrigger; enabled: boolean }; response: Answer<"setPhoneNotify"> };
			testPhoneNotify: { params: { id: string }; response: Answer<"testPhoneNotify"> };
			newPhoneOffer: { params: {}; response: Answer<"newPhoneOffer"> };
			listPhones: { params: {}; response: Answer<"listPhones"> };
			revokePhone: { params: { id: string }; response: Answer<"revokePhone"> };
		};
		messages: {
			/** Typed or pasted text for a session. */
			writeTerminal: { id: string; data: string };
			resizeTerminal: { id: string; cols: number; rows: number };
			/** The window drew a session's parts up to `seq`. */
			terminalDrawn: { id: string; seq: number };
			/** How the window is, and which worktree is selected (see `Engine.attend`). */
			attend: Attention;
			/** The person saw a branch marked force-pushed (see `Engine.forcePushSeen`). */
			forcePushSeen: ForcePushSeen;
			/** The person saw a round of a branch's review (see `Engine.reviewSeen`). */
			reviewSeen: ReviewSeen;
			/** The interface has drawn itself, so the window can show (see `Engine.windowReady`). */
			windowReady: {};
			/** How many files the window holds unsaved edits of (see `Engine.reportUnsavedFiles`). */
			unsavedFiles: { count: number };
			/** The folders the file explorer shows (see `Engine.watchWorktreeFolders`). */
			watchWorktreeFolders: { folders: WorktreeFolderWatch | null };
			/** Stop the search in files still running (see `Engine.stopWorktreeTextSearch`). */
			stopWorktreeTextSearch: {};
		};
	}>;
	webview: RPCSchema<{
		requests: {
			/** Show the question before quitting. Answers whether the window shows it, at once. */
			askQuit: { params: QuitRequest; response: boolean };
		};
		messages: {
			/** A repository changed. `path` is its primary checkout. */
			repositoryChanged: { path: string };
			/** The chops file in a repository's main checkout may have changed. `repository` is its primary checkout. */
			chopsChanged: { repository: string };
			/** An entry of a folder the file explorer shows changed. */
			worktreeFolderChanged: WorktreeFolderChange;
			/** Part of what a session printed. */
			terminalOutput: TerminalOutput;
			terminalChanged: TerminalChange;
			/** Sessions put to sleep, before they close (see `Engine.onSessionsSlept`). */
			sessionsSlept: SessionsSlept;
			/** The person clicked the desktop notification of a session: show it. */
			showSession: { id: string };
			/** `timber new` in a terminal handed over the worktree it created: open its session. */
			worktreeHandedOff: WorktreeHandoff;
			/** Where fetching stands for a repository. */
			fetchChanged: RepositoryFetch;
			/** What the sidebar draws from the settings file changed (see `Engine.onSidebarChanged`). */
			sidebarChanged: SidebarState;
			/** A phone created a pull request or pushed: read the repository's pull requests again (see `Engine.onPullRequestsChanged`). */
			pullRequestsChanged: { repository: string };
			/** The Timber status changed without being asked, for example a newer release came out. Ask `timberStatus` for it. */
			timberChanged: {};
			/** A review link from the operating system waits: take it with `takeReviewLink`. */
			reviewLinkArrived: {};
			/** Where updating the app stands changed. */
			appUpdateChanged: AppUpdateState;
			/** A phone paired, connected, disconnected, or was removed. */
			phonesChanged: { phones: PairedPhone[] };
			/** The phone bridge's status changed without being asked, for example the https address came up. */
			phoneStatusChanged: PhoneBridgeStatus;
			/** A Slack message called an issue-mode bot (issue 671). Holds no token. */
			slackCall: SlackCall;
			/** A Slack bot was called, refused someone, or replied (issue 672). Holds no message text and no token. */
			slackActivity: SlackActivity;
		};
	}>;
};

type BunRequests = AppRPC["bun"]["requests"];
type BunMessages = AppRPC["bun"]["messages"];

/**
 * Every handler the main process must give the bridge, one per request and
 * one per message of `AppRPC["bun"]`. Electrobun types its handler maps as
 * optional, so a request with no handler would compile and fail only when the
 * window called it. `src/bun/index.ts` checks its table with `satisfies`, so
 * a missing handler, or one for a name that is not here, fails
 * `bun run typecheck:desktop`. Electrobun's `_` and `"*"` fallbacks are left
 * out on purpose: a fallback would hide a missing handler.
 */
export type BunHandlers = {
	requests: {
		[M in keyof BunRequests]-?: (
			params: BunRequests[M]["params"],
		) => BunRequests[M]["response"] | Promise<BunRequests[M]["response"]>;
	};
	messages: {
		[N in keyof BunMessages]-?: (payload: BunMessages[N]) => void;
	};
};
