import type { CrewMergeRequest } from "./crew-merge";
import type { Landing, LandingAnswer, LandingApproveRequest, LandingChangeRequest, LandingMergeAnswer, LandingMergeRequest, LandingPlanAnswer, LandingPlanRequest, LandingStartRequest } from "./landing";
import type { FollowUpAnswer, FollowUpList, FollowUpRequest } from "./follow-up";
import type { RemovalRow } from "./removals";
import type { PickOrchestratorAnswer, PickOrchestratorRequest } from "./orchestrator-pick";
import type { OrchestratorChangeAnswer, OrchestratorChangeRequest, OrchestratorSwitchView } from "./orchestrator-switch";
import type { ReviewLoopAnswer, ReviewLoopList, ReviewLoopRequest } from "./review-loop";
import type { ClearScorecardAnswer, ScorecardRecord } from "./scorecard";
import type { WorkerLimitAnswer, WorkerLimitList, WorkerLimitRequest } from "./worker-limit";
import type { MergedNameColor } from "./merged-name";
import type { SessionStarts } from "./session-starts";
import type { DispatchAgent, DispatchAnswer, DispatchRequest, DispatchState } from "./dispatch";
import type { DispatchQueueAnswer, DispatchQueueRequest } from "./dispatch-queue";
import type { EngineEventSubscriptions } from "./engine-events";
import type { AgentLocation } from "./agent-lookup";
import type { AgentSignIn } from "./agent-sign-in";
import type { AgentId } from "./agent-registry";
import type { AgentUsage, AgentUsageKeys, UsageResetOutcome } from "./agent-usage";
import type { PlanLimitsShown } from "./plan-limits-shown";
import type { AppInfo } from "./app-info";
import type { AppUpdateInstallRequest, AppUpdateInstallResult, AppUpdateState } from "./app-update";
import type { AgentWorktreeParents } from "./agent-worktrees";
import type { ArenaInspection, ArenaList, ArenaModelList, ArenaPresetList, ArenaToolList, NewArenaRequest, NewArenaResult, PickArenaRequest, PickArenaResult } from "./arenas";
import type { BotCheck, BotFinishResult, BotList, BotNewResult, BotPullRequestResult, BotRecords, BotSettingResult, BotTake, BotVerify, BotWorktreeRequest, IssueUpdate, IssueUpdateResult, StartBotAgentRequest, TakeBotOptions } from "./bots";
import type { IssueCreateRequest, IssueCreateResult } from "./issue-create";
import type { BotNotice } from "./status-notices";
import type { BotOverview } from "./bot-overview";
import type { WatchJobs } from "./watch";
import type { SlackAddCallersResult, SlackConfigTokens, SlackConnectFinishResult, SlackConnectStartResult, SlackDisconnectResult, SlackMembersResult, SlackState } from "./slack";
import type { SlackItem, SlackReplyResult } from "./slack-items";
import type { ChopList, ChopOptions, ChopsRequest, RunChopRequest, RunChopResult } from "./chops";
import type { BranchDeletePreviewRequest, BranchDeletePreviewResult, BranchDeleteRequest, BranchDeleteResult } from "./timber-branch-delete";
import type { BackupCreateRequest, BackupCreateResult, BackupDeleteRequest, BackupDeleteResult, BackupList, BackupRestoreRequest, BackupRestoreResult } from "./backups";
import type { Attention } from "./attention";
import type { PaneRef, SavedPanes } from "./saved-panes";
import type { ShownStatusKind } from "./session-status";
import type { FetchResult, ForcePushSeen, RepositoryFetch } from "./git-fetch";
import type { ReviewSeen } from "./review-rounds";
import type { CommitImageRequest, DiffImageResult, FileImageRequest } from "./diff-images";
import type { ChangedFileTextResult, FileChangesRequest, FileChangesResult, FileDiffRequest, FileDiffResult } from "./file-changes";
import type { FileOverlapsRequest, FileOverlapsResult } from "./file-overlaps";
import type { IndexWriteRequest, IndexWriteResult } from "./index-writes";
import type { CommitRequest, CommitResult } from "./commit-staged";
import type { GenerateTextRequest, GenerateTextResult } from "./generate-text";
import type { DiscardRequest, DiscardResult } from "./discard-files";
import type { WorktreeFileCreateRequest, WorktreeFileCreateResult } from "./new-file";
import type { OutsideFileRequest, WorktreeFileRequest, WorktreeFileResult, WorktreeFileWriteRequest, WorktreeFileWriteResult } from "./worktree-files";
import type { WorktreeFolderRequest, WorktreeFolderResult, WorktreeFolderWatch } from "./worktree-folders";
import type { ShownFileWatch } from "./shown-files";
import type { WorktreeFilesRequest, WorktreeFilesResult } from "./worktree-file-list";
import type { LineBlameRequest, LineBlameResult } from "./line-blame";
import type { CommitFileDiffRequest, CommitFileDiffResult, CommitFilesRequest, CommitFilesResult, CommitHistoryRequest, CommitHistoryResult } from "./commit-history";
import type { RemoteBranchesResult } from "./remote-branches";
import type { StashActionRequest, StashActionResult } from "./stash-actions";
import type { StashRequest, StashResult } from "./stash-files";
import type { LocalBranchesResult, RepositoryCountsResult, RepositoryFactsRequest, StashesResult } from "./repository-facts";
import type { WorktreeTextSearchRequest, WorktreeTextSearchResult } from "./worktree-text-search";
import type { WorktreeTextReplaceRequest, WorktreeTextReplaceResult } from "./worktree-text-replace";
import type { Layout } from "./layout";
import type { AlignRead, AlignReadRequest } from "./align";
import type { ForcePushRead, ForcePushReadRequest } from "./force-push";
import type { BaseFetchRequest, BaseFetchResult, BaseRead, BaseReadRequest, SyncBaseRequest, SyncBaseResult, UndoSyncBaseRequest, UndoSyncBaseResult } from "./base-ref";
import type { AddRepositoryResult, BranchSuggestion, IssueTracker, NewWorktreeRequest, OpenInEditorRequest, OpenInEditorResult, OpenWorktreeRequest, ShowInFileManagerRequest, ShowInFileManagerResult, RemoveRepositoryResult, ReorderRepositoriesResult, ReorderWorktreesResult, Repository, RepositoryGroupsResult, SaveLayoutResult, SavePreferencesResult, TimberStatus, WorktreeCommandResult } from "./model";
import type { Preferences } from "./preferences";
import type { RepositoryAgentChange, RepositoryAgents } from "./repository-agents";
import type { RepositoryGroups } from "./repository-groups";
import type { PortAddressResult, PortAddresses } from "./port-addresses";
import type { IconChoice, IconTarget, RemoteIconSource, SidebarIconResult, SidebarIcons } from "./sidebar-icons";
import type { SetupWait } from "./setup-wait";
import type { HeaderTarget, SetWorktreeTagRequest, SidebarTags, SidebarTagsResult, Tag, TagColor } from "./worktree-tags";
import type { RestartPlan, RestartResult } from "./restart";
import type { IssueSearchRequest, IssueSearchResult } from "./issue-search";
import type { IssueListRequest, IssueListResult } from "./issue-lists";
import type { BoardFiltersRequest, BoardFiltersResult } from "./board-filters";
import type { SavedFiltersRequest, SavedFiltersResult } from "./saved-filters";
import type { IssuePeopleRequest, IssuePeopleResult } from "./issue-people";
import type { MilestonesRequest, MilestonesResult } from "./issue-milestones";
import type { IssueDetailsRequest, IssueDetailsResult } from "./issue-details";
import type { IssueStatusesRequest, IssueStatusesResult } from "./issue-statuses";
import type { MoveSupportResult } from "./issue-moves";
import type { IssueLookup, IssueRequest } from "./issues";
import type { KeyPlaces } from "./key-places";
import type { ReviewersLookup, ReviewersRequest } from "./reviewers";
import type { ReviewDeleteRequest, ReviewDeleteResult, ReviewList, ReviewListRequest } from "./timber-reviews";
import type { ReviewDecideRequest, ReviewLookup, ReviewRequest, ReviewRoundLookup, ReviewRoundRequest, ReviewShotLookup, ReviewShotRequest } from "./review-artifact";
import type { ReviewSendOffer, SendReviewDecisionsRequest, SendReviewDecisionsResult } from "./review-send";
import type { ContainersActionRequest, ContainersActionResult, ContainersRequest, ContainersResult } from "./containers";
import type { PortsRequest, PortsResult } from "./ports";
import type { SyncConfirmSetting } from "./sync-confirm-setting";
import type { PullRequestList } from "./pull-requests";
import type { PullRequestComments, PullRequestCommentsRequest } from "./pull-request-comments";
import type { Theme } from "./theme";
import type { ChooseSoundResult, SoundChoice, SoundOutcome } from "./sound-setting";
import type { ExportThemeResult, ImportThemeResult } from "./theme-file";
import type { RestoreTag, SavedSessions } from "./saved-sessions";
import type { SleepOutcome, SleepRequest } from "./sleep";
import type { PlanResult, PlanSessionRequest } from "./orchestrator";
import type { OrchestratorOffer } from "./orchestrator-start";
import type { CrewAnswerRequest, CrewAnswerResult, CrewQuestion } from "./crew";
import type { CrewAskDecision, CrewDecisionAnswer, CrewPauseRequest, CrewPlanDecision, CrewPlanView } from "./crew-plan";
import type { CrewWorkersRequest } from "./crew-added";
import type { AsleepWorktree, SleepingSession, SleepingSessionsRequest, SleepingWorktree, WakeSessionRequest } from "./sleeping-sessions";
import type { RetiredHookRequest, RetiredHookResult, RetiredHookView, StatusHookRequest, StatusHookResult, StatusHookView } from "./status-hooks";
import type { AgentSkillAction, AgentSkillResult, AgentSkillView } from "./agent-skill";
import type { OpenTerminalRequest, OpenTerminalResult, KeptSessionsPlan, PasteResult, QuitRequest, StopKeptResult, TerminalSession, TerminalReading } from "./terminal";
import type { AnswerTerminalRequest, AnswerTerminalResult } from "./terminal-answer";
import type { SaveRecordingResult } from "./terminal-recording";
import type { TimberConnectionCheckRequest, TimberConnectionCheckResult, TimberSettingsReadResult, TimberSettingsRequest, TimberSettingsSaveRequest, TimberSettingsSaveResult } from "./timber-config";
import type { MergeRequest, MergeResult } from "./timber-merge";
import type { RebaseRequest, RebaseResult } from "./timber-rebase";
import type { SyncActionRequest, SyncActionResult } from "./sync-actions";
import type { SpeechStatus, TranscribeRequest, TranscribeResult } from "./speech";
import type { SetBaseRequest, SetBaseResult } from "./timber-base";
import type { CreatePullRequestRequest, CreatePullRequestResult, HeadSubjectRequest } from "./timber-pr";
import type { DoneApplyRequest, DoneApplyResult, DonePreviewRequest, DonePreviewResult } from "./timber-done";
import type { UninstallPlan, UninstallRequest, UninstallResult } from "./uninstall";
import type { WorkflowList } from "./workflows";
import type { IssueTrackers } from "./issue-trackers";
import type { FinishOperationRequest, FinishOperationResult, ResolveConflictRequest, ResolveConflictResult } from "./conflicts";
import type { ComputerList, ComputerReach } from "./computers";
import type { SavedPhoneReport } from "./phone/reports";
import type { DeviceKind, PairedPhone, PhoneAway, PhoneBridgeStatus, PhoneOffer, PhonePermission, PhoneTrigger } from "./phone/settings";
import type { AddHostRepositoryResult, HostFoldersResult } from "./host-folders";

/** A remote of a repository: its name, such as `origin`, and the URL fetches use, without credentials. */
export interface RepositoryRemote {
	name: string;
	url: string;
}

/**
 * Everything the interface may ask of the machine it runs on.
 *
 * The interface only ever talks to this contract. The desktop app answers it
 * from the Bun main process; the browser build answers it from sample data.
 * Grow it one capability at a time, and keep every method safe to call again.
 * A read of `UNANSWERED_READS` (src/mainview/engine/unanswered-reads.ts)
 * never throws from the desktop or the mock engine: an unanswered request is
 * its failure. The `on*` subscriptions, one per event, derive from the
 * `EngineEvents` map (`ENGINE_EVENTS` in ./engine-events.ts), where each
 * event is described.
 */
export interface Engine extends EngineEventSubscriptions {
	/** What the app says about itself: its version, for About, and how WebKitGTK draws in this run, for Settings. */
	appInfo(): Promise<AppInfo>;
	/** Whether the Timber the app runs (bundled, chosen in Settings, or on PATH) is usable, and where it came from, as of the last look. */
	timberStatus(): Promise<TimberStatus>;
	/** Look for Timber again, for example after the person installed it. */
	recheckTimber(): Promise<TimberStatus>;
	/**
	 * The saved repositories, each with exactly the worktrees Timber lists, in
	 * Timber's order. One whose folder is missing is still listed, marked
	 * unavailable. One whose worktrees Timber could not list has `failure` set
	 * and no worktrees, never part of a list. Each worktree carries what Git
	 * adds to Timber's list: its upstream state and its counts against its
	 * saved base (`Worktree.sync` and `Worktree.baseCounts`).
	 */
	listRepositories(): Promise<Repository[]>;
	/**
	 * Open the native folder picker and add the repository that the picked
	 * folder belongs to, which may be one of its linked worktrees. The list is
	 * saved, so it is still there after a restart.
	 */
	addRepository(): Promise<AddRepositoryResult>;
	/**
	 * Forget a repository, named by the path of its primary checkout. This only
	 * changes the app's saved list, never anything in the repository or its
	 * folder.
	 */
	removeRepository(path: string): Promise<RemoveRepositoryResult>;
	/**
	 * List the folders of the machine the app runs on, for a phone that adds a
	 * repository (issue 914): names only, in the home folder and no higher, with
	 * hidden ones left out and the Git repositories marked. `path` null is the
	 * home folder. A path that is not inside it, has `..`, or leads out by a link
	 * is refused as `outside`. Read-only; nothing in a folder is read.
	 */
	listHostFolders(request: { path: string | null }): Promise<HostFoldersResult>;
	/**
	 * Add the repository whose primary checkout is `folder`, as the picker's add
	 * does, but only for a folder inside the home folder that is itself a primary
	 * checkout: a linked worktree or a folder inside a repository is refused as
	 * `not-a-repository`. The list is saved. A phone may ask while Settings, Phone
	 * allows it (the `repositories` phone permission).
	 */
	addRepositoryFolder(request: { folder: string }): Promise<AddHostRepositoryResult>;
	/**
	 * Save the order of the repositories in the list, each named by the path of
	 * its primary checkout, so `listRepositories` answers in that order from
	 * now on, after a restart too. A listed repository the order leaves out
	 * keeps its place after the ones it names, and a path that is not listed
	 * is skipped. This only changes the app's saved list, never anything in a
	 * repository or its folder.
	 */
	reorderRepositories(order: string[]): Promise<ReorderRepositoriesResult>;
	/**
	 * Save the order of one repository's worktrees, each named by its path, so
	 * `listRepositories` and `loadRepository` answer with that repository's
	 * worktrees in that order from now on, after a restart too. A worktree the
	 * order leaves out is shown after the ones it names, so one made later
	 * appears at the end, and a path that names no worktree is skipped, so a
	 * removed worktree drops out. One that had a saved place and is left out
	 * keeps it among the others left out, and an empty order forgets the saved
	 * one. A repository that is not listed changes nothing. This only changes the app's saved list, never anything in a
	 * repository or its folder.
	 */
	reorderWorktrees(repository: string, order: string[]): Promise<ReorderWorktreesResult>;
	/**
	 * The groups the sidebar gathers repositories into, in order, each with
	 * the group it sits inside, if any, and the group of each grouped
	 * repository, by the path of its primary checkout. None while the
	 * development override is set. Read from the app's saved list without
	 * asking Git or Timber.
	 */
	listRepositoryGroups(): Promise<RepositoryGroups>;
	/**
	 * Make a group at the end of the groups inside `parent`, or at the top
	 * level without one. With `repository`, that repository goes in it, at
	 * the end of the shown order. The name is trimmed, and must not be empty
	 * or the name of another group with the same parent, ignoring case. A
	 * `parent` at the deepest level answers `too-deep`; one that names no
	 * group changes nothing. This only changes the app's saved list, never
	 * anything in a repository or its folder.
	 */
	createRepositoryGroup(name: string, repository?: string, parent?: string): Promise<RepositoryGroupsResult>;
	/**
	 * Give a group a new name, by the rules of `createRepositoryGroup`. An id
	 * that names no group changes nothing. This only changes the app's saved
	 * list, never anything in a repository or its folder.
	 */
	renameRepositoryGroup(id: string, name: string): Promise<RepositoryGroupsResult>;
	/**
	 * Delete a group. Its repositories and subgroups move up into its parent,
	 * or to the top level when it had none, and stay in the list. Also
	 * forgets that it was folded. An id that names no group changes nothing.
	 * This only changes the app's saved list, never anything in a repository
	 * or its folder.
	 */
	deleteRepositoryGroup(id: string): Promise<RepositoryGroupsResult>;
	/**
	 * Move a group, with everything inside it, inside `parent` (null for the
	 * top level), before `before`, a group with that parent, or at the end of
	 * them when `before` is null or not one; before itself changes nothing. Refused with `inside-itself`
	 * when `parent` is the group or one of its subgroups, `too-deep` past
	 * `MAX_GROUP_DEPTH` levels, and `name-taken` when a group inside `parent`
	 * has its name. An id or parent that names no group changes nothing. This
	 * only changes the app's saved list, never anything in a repository or its
	 * folder.
	 */
	moveRepositoryGroup(id: string, parent: string | null, before: string | null): Promise<RepositoryGroupsResult>;
	/**
	 * Put a repository in a group, or with null take it out, and with `order`
	 * also save the whole list in that order (same rules as
	 * `reorderRepositories`), in one save. A repository or group that is not
	 * listed changes nothing. This only changes the app's saved list, never
	 * anything in a repository or its folder.
	 */
	placeRepository(path: string, group: string | null, order?: string[]): Promise<RepositoryGroupsResult>;
	/**
	 * The default agent each repository names, by the path of its primary
	 * checkout (./repository-agents.ts). None while the development override
	 * is set. Read from the app's saved list without asking Git or Timber. Set
	 * with `savePreferences`.
	 */
	listRepositoryAgents(): Promise<RepositoryAgents>;
	/**
	 * The icons of repositories, by the path of their primary checkout, and of
	 * groups, by id. None while the development override is set. Read from the
	 * app's settings, never from Git, a repository, or the network.
	 */
	listSidebarIcons(): Promise<SidebarIcons>;
	/**
	 * Where a repository in the list can take its icon from: its origin
	 * remote, when that is one github.com or bitbucket.org repository. Null
	 * otherwise, and for a repository not in the list. One read-only Git
	 * query; nothing is fetched.
	 */
	readRemoteIconSource(path: string): Promise<RemoteIconSource | null>;
	/**
	 * Every remote of a repository in the list, with the URL its fetches use
	 * (`git remote -v`, after any `insteadOf`), credentials taken out before
	 * the answer leaves the main process (`withoutCredentials`). Empty for a
	 * repository not in the list, or when Git fails. One read-only Git query;
	 * nothing is fetched. Copy link names a review's remote by it, and a
	 * review link finds its repository by it (issue 676).
	 */
	listRemotes(path: string): Promise<RepositoryRemote[]>;
	/**
	 * Every remote of a worktree's repository, with its address without
	 * credentials, its remote-tracking branches, and the local branches that
	 * follow each, with their worktrees (issue 1618). Read-only Git queries;
	 * nothing is fetched.
	 */
	readRemoteBranches(request: RepositoryFactsRequest): Promise<RemoteBranchesResult>;
	/**
	 * Set the icon of a repository or a group, or with null remove it. A
	 * bundled icon is set at once. `file` opens the native file picker and
	 * takes the image picked; `remote` fetches the icon of the repository's
	 * origin from GitHub or Bitbucket, with no login, and asking for it again
	 * refreshes it. The image is kept in the settings, so it is never fetched
	 * again to be shown. An image that is too big or is not a PNG, JPEG, or
	 * WebP is refused, and a fetch that fails says why; both leave the icon
	 * as it was. Answers only when the picker closes or the fetch ends. This
	 * only changes the app's settings, never anything in a repository or its
	 * folder.
	 */
	setSidebarIcon(target: IconTarget, choice: IconChoice | null): Promise<SidebarIconResult>;
	/**
	 * The tags of worktrees and the colors of repository, group, and arena
	 * headers (issues 409 and 891), as `SidebarTags` in ./worktree-tags.ts says. A worktree not
	 * named is Work, and a header not named has no color. None while the
	 * development override is set. Read from the app's settings only: nothing
	 * about tags is ever kept in a repository or in Timber's metadata.
	 */
	listSidebarTags(): Promise<SidebarTags>;
	/**
	 * The tags a worktree can have, Work first, with their names and colors,
	 * as saved in Settings (`Preferences.tags`). Read from the app's settings
	 * only. The phone reads this instead of the whole preferences, which hold
	 * commands it has no need to see.
	 */
	listTags(): Promise<Tag[]>;
	/**
	 * The Pull setting (`Preferences.pull`, ./sync-confirm-setting.ts): whether
	 * Pull shows its commands and asks before it runs, in each repository. Read
	 * from the app's settings only. The phone reads this instead of the whole
	 * preferences, so its Pull asks exactly where the window's does.
	 */
	readPullSetting(): Promise<SyncConfirmSetting>;
	/**
	 * The Show ignored files setting (`Preferences.showIgnoredFiles`), which the
	 * window's file tree and quick open follow. Read from the app's settings
	 * only. The phone reads this instead of the whole preferences, so its Files
	 * tab lists what the window's does.
	 */
	readShowIgnoredFiles(): Promise<boolean>;
	/**
	 * Whether Orchestration is on (`Preferences.showOrchestration`). Read from
	 * the app's settings only. The phone reads this instead of the whole
	 * preferences (issue 1093), so its row and board show only while the
	 * window's do.
	 */
	readShowOrchestration(): Promise<boolean>;
	/**
	 * The color a merged worktree's name is drawn in (`Preferences.mergedName`).
	 * Read from the app's settings only. The phone reads this instead of the
	 * whole preferences (issue 1190), and hears a change with `sidebarChanged`.
	 */
	readMergedName(): Promise<MergedNameColor>;
	/**
	 * Give a worktree of a repository in the list one of the saved tags, or
	 * with Work take its tag away. Only the app's settings change. A tag that
	 * is not saved, or a repository not in the list, is `unknown` and saves
	 * nothing. A worktree's tag is dropped once a listing of its repository no
	 * longer names it, so a worktree made later at the same path is Work.
	 * Removing a tag with `savePreferences` moves its worktrees back to Work.
	 */
	setWorktreeTag(request: SetWorktreeTagRequest): Promise<SidebarTagsResult>;
	/**
	 * Give the header of a repository in the list, of a group, or of an arena
	 * (issue 891), one of the theme's tag colors or a custom lowercase
	 * `#rrggbb` (issue 531), or with null take it away. A header has no tag
	 * and no default color. Only the app's settings change. A repository or
	 * group not in the list is `unknown`; so is an arena of a repository not
	 * in the list, or one the latest `listArenas` of its repository did not
	 * show. An arena's color goes once a listing no longer keeps the arena,
	 * or when `newArena` creates or reserves its name again.
	 */
	setHeaderColor(target: HeaderTarget, color: TagColor | null): Promise<SidebarTagsResult>;
	/**
	 * The address templates of repositories' ports (issue 514), by the path of
	 * their primary checkout, as ./port-addresses.ts says. A repository not
	 * named opens its ports at `http://localhost:<port>`. None while the
	 * development override is set. Read from the app's settings only, never
	 * from a repository or Timber's config.
	 */
	listPortAddresses(): Promise<PortAddresses>;
	/**
	 * Save the address template of a repository in the list, or with null
	 * clear it. The template is checked here again (`checkPortAddress`): one
	 * without `{port}`, or that is not an http or https link once filled in,
	 * is `refused` with the reason, and nothing is saved. A repository not in
	 * the list is `unknown`. Only the app's settings change.
	 */
	setPortAddress(repository: string, template: string | null): Promise<PortAddressResult>;
	/**
	 * Read one repository again, named by the path of its primary checkout.
	 * Null when it is not in the list, and then it is not read, or when Git
	 * could not read it there. As in `listRepositories`, a
	 * repository whose worktrees Timber could not list has `failure` set.
	 */
	loadRepository(path: string): Promise<Repository | null>;
	/**
	 * The branches of a repository to offer for picking, read from Git without
	 * changing anything: local branches, then remote-tracking branches as of
	 * the last fetch. `repository` is the path of its primary checkout. Null
	 * when they could not be read.
	 */
	listBranches(repository: string): Promise<BranchSuggestion[] | null>;
	/**
	 * The subject line of the last commit on a worktree's branch, read from
	 * Git without changing anything, for the title a new pull request starts
	 * with. Only for a worktree Timber lists in a repository from the list.
	 * Null when there is no commit, or it could not be read.
	 */
	readHeadSubject(request: HeadSubjectRequest): Promise<string | null>;
	/**
	 * Create a worktree by running `timber new` in a repository from the list.
	 * The command is `newWorktreeArguments` in ./worktree-commands.ts, so the
	 * interface can show it before asking. It runs once and is never retried
	 * here. Not safe to call again blindly: read the list after every outcome.
	 */
	newWorktree(request: NewWorktreeRequest): Promise<WorktreeCommandResult>;
	/**
	 * Dispatch issues (issues 1091 and 1092): they join the repository's
	 * queue, and `limit` becomes its workers at once. While a place is free,
	 * the first one that waits for nothing starts: `timber new` for the
	 * issue, linked and assigned, with the workflow chosen, then setup and one
	 * agent in the background, as Start work starts them. The command is
	 * `newWorktreeArguments` of `dispatchWorktreeRequest` in ./dispatch.ts, so
	 * the interface can show it before asking. Answers once the request was
	 * checked: `onDispatchesChanged` tells how the work goes on, and one issue
	 * that fails never stops the rest. An issue already in line, or with a
	 * worktree by its turn, is not started twice. The queue is kept over a
	 * restart. While Orchestration is off, nothing in it starts.
	 */
	dispatchIssues(request: DispatchRequest): Promise<DispatchAnswer>;
	/**
	 * Where Dispatch stands in a repository from the list: the queue, the
	 * limit and the places taken, what went wrong since the app started, and
	 * the dispatched workers, with the workflow and agent of each. Null for a repository not in the list.
	 */
	readDispatches(repository: string): Promise<DispatchState | null>;
	/**
	 * Change a repository's queue (issue 1092): set its workers at once, start
	 * a queued issue now whatever the limit and what it waits for, take one
	 * out, or read again what the waiting ones wait for. Start now runs the
	 * same command as `dispatchIssues`. A lower limit stops no worker. Answers
	 * once the change was made; `onDispatchesChanged` tells what follows.
	 */
	changeDispatchQueue(request: DispatchQueueRequest): Promise<DispatchQueueAnswer>;
	/**
	 * The questions agents asked with `timber crew ask` in the app's sessions
	 * that wait for an answer, oldest first (issue 1235, ./crew.ts).
	 * `onCrewQuestionsChanged` tells the whole list again when it changes.
	 */
	readCrewQuestions(): Promise<CrewQuestion[]>;
	/**
	 * Answer a waiting question as the person. The first answer wins: one
	 * already answered, or one its agent no longer asks, is refused with why,
	 * and nothing is written.
	 */
	answerCrewQuestion(request: CrewAnswerRequest): Promise<CrewAnswerResult>;
	/**
	 * The orchestrator's plan for a repository (issue 1238, ./crew-plan.ts): what
	 * waits for the person, what is approved, the tasks outside it that wait,
	 * and Pause. Null for a repository not in the list. `onCrewPlanChanged`
	 * tells the whole view again when it changes. Read-only.
	 */
	readCrewPlan(repository: string): Promise<CrewPlanView | null>;
	/**
	 * Approve the proposed plan as edited, send it back with a comment, or clear
	 * the approved one, always naming the plan the person saw: another one by
	 * then is refused. Approving first creates the issues the plan asks for,
	 * each with `createIssue`'s command; one that is not confirmed stops it, with
	 * nothing approved. Approving starts no worker: the orchestrator hands out
	 * each task with `timber crew delegate`. Not safe to call again blindly.
	 */
	decideCrewPlan(decision: CrewPlanDecision): Promise<CrewDecisionAnswer>;
	/** Start, or refuse, a task the orchestrator handed out that is outside the approved plan (issue 1238). */
	decideCrewTask(decision: CrewAskDecision): Promise<CrewDecisionAnswer>;
	/**
	 * Add workers that already run to the orchestrator's approved plan (issue
	 * 1341), or take an added one out. With no approved plan, adding makes one
	 * that holds only them. Every one named is added, or none. For these two,
	 * nothing is typed, started, or closed, and no worktree is touched.
	 *
	 * Also the person's answer to what a session asked with `timber crew add`
	 * (issue 1343, `answer-add`): approving adds the running worker the same
	 * way, or puts a task with none in the plan and in Dispatch's queue. Only a
	 * person asks: no `timber crew` command does, and no phone.
	 */
	changeCrewWorkers(request: CrewWorkersRequest): Promise<CrewDecisionAnswer>;
	/**
	 * Pause or resume the orchestrator in a repository (issue 1238). Paused, no
	 * task it handed out starts; workers that run go on, and what the person
	 * dispatched is not held.
	 */
	pauseCrew(request: CrewPauseRequest): Promise<CrewDecisionAnswer>;
	/**
	 * Turn "Merge when ready" on or off for the approved plan, or keep one
	 * worker's pull request from it (issue 1554). On, the app merges each pull
	 * request of the plan once it is ready, so only a person asks: no `timber
	 * crew` command does. `readCrewPlan` says where each stands.
	 */
	changeCrewMerge(request: CrewMergeRequest): Promise<CrewDecisionAnswer>;
	/**
	 * The follow-ups that wait for a repository's workers (issue 1239,
	 * ./follow-up.ts), with why each waits. Null for a repository not in the
	 * list. `onFollowUpsChanged` tells the whole list again when it changes.
	 * Read-only.
	 */
	readFollowUps(repository: string): Promise<FollowUpList | null>;
	/**
	 * Write a follow-up for a worker, or edit, hold, send, or remove one that
	 * waits. One is typed into the worker's agent only when it can read it,
	 * never while it shows a question. Not safe to call again blindly.
	 */
	changeFollowUp(request: FollowUpRequest): Promise<FollowUpAnswer>;
	/**
	 * A repository's workers whose agent stopped at its plan limit, or was
	 * switched to another (issue 1247, ./worker-limit.ts), with who can take
	 * over. Null for a repository not in the list.
	 * `onWorkerLimitsChanged` tells the whole list again when it changes.
	 */
	readWorkerLimits(repository: string): Promise<WorkerLimitList | null>;
	/**
	 * Switch such a worker to another saved agent, wait for the reset, or drop
	 * a switch that did not finish. A switch closes the worker's agent and
	 * starts the other in the same worktree. Not safe to call again blindly.
	 */
	changeWorkerLimit(request: WorkerLimitRequest): Promise<WorkerLimitAnswer>;
	/**
	 * A repository's orchestrator as it can be switched (issue 1249,
	 * ./orchestrator-switch.ts), with who can take over when `offers`; null for
	 * a repository not in the list. `onOrchestratorSwitchChanged` tells it again
	 * when it changes.
	 */
	readOrchestratorSwitch(repository: string, offers: boolean): Promise<OrchestratorSwitchView | null>;
	/**
	 * Close the orchestrator and start another agent in its place, or drop a
	 * switch that did not finish. No worker is touched. Not safe to call again
	 * blindly.
	 */
	changeOrchestrator(request: OrchestratorChangeRequest): Promise<OrchestratorChangeAnswer>;
	/**
	 * Make another chat of a repository's main checkout its orchestrator (issue
	 * 1557, ./orchestrator-pick.ts): one that runs, is sent what it needs once,
	 * and takes over when its Enter went; one that sleeps or is new starts
	 * first. Nothing is closed, and a refusal leaves the orchestrator as it was.
	 * Not safe to call again blindly.
	 */
	pickOrchestrator(request: PickOrchestratorRequest): Promise<PickOrchestratorAnswer>;
	/**
	 * Where the review loop of each of a repository's workers stands (issue
	 * 1245, ./review-loop.ts). Null for a repository not in the list.
	 * `onReviewLoopsChanged` tells the whole list again when it changes.
	 */
	readReviewLoops(repository: string): Promise<ReviewLoopList | null>;
	/**
	 * A press on a stopped or running loop: another round, try again, continue
	 * with a stronger model, or take the worker over. A stronger model closes
	 * the worker's agent and starts the chosen one in the same worktree. Not
	 * safe to call again blindly.
	 */
	changeReviewLoop(request: ReviewLoopRequest): Promise<ReviewLoopAnswer>;
	/**
	 * The merged pull requests of a repository's dispatched workers, with the
	 * agent, model, and effort level of each (issue 1248, ./scorecard.ts).
	 * Asks `timber __app-pr history` for what is still missing, so it can
	 * take a while. Null for a repository not in the list.
	 */
	readScorecard(repository: string): Promise<ScorecardRecord | null>;
	/** Clear that record. Pull requests still open are counted when they merge. */
	clearScorecard(repository: string): Promise<ClearScorecardAnswer>;
	/**
	 * Open a branch or an existing worktree by running `timber open` in a
	 * repository from the list, with setup run again when asked. The command is
	 * `openWorktreeArguments` in ./worktree-commands.ts. It runs once and is
	 * never retried here. Read the list after every outcome.
	 */
	openWorktree(request: OpenWorktreeRequest): Promise<WorktreeCommandResult>;
	/**
	 * Rebase a worktree by running `timber rebase --result-file` in a
	 * repository from the list, and answer how it ended as Timber's record says:
	 * rebased, already up to date, stopped on conflicts, refused, or failed.
	 * The command is `rebaseResultArguments` in ./timber-rebase.ts, so the
	 * interface can show it before asking. It runs once and is never retried
	 * here. A rebase that stopped on conflicts is left exactly as Git left it:
	 * the engine runs no Git command to abort or continue it. Read the list
	 * after every outcome.
	 */
	rebaseWorktree(request: RebaseRequest): Promise<RebaseResult>;
	/**
	 * Merge a worktree's base into its branch by running `timber merge
	 * --result-file` in a repository from the list, and answer how it ended as
	 * Timber's record says: merged, already up to date, stopped on conflicts,
	 * refused, or failed. A merge that moved the branch forward, with no merge
	 * commit, is told apart by the worktree's HEAD. The command is
	 * `mergeResultArguments` in ./timber-merge.ts, so the interface can show
	 * it before asking. With a Timber that has no `merge` (`whyNoMerge`),
	 * nothing runs and the failure says what is needed. It runs once. A merge
	 * that stopped on conflicts, or that a hook rejected, is left exactly as
	 * Git left it: `finishOperation` continues or aborts it. Read the list after
	 * every outcome.
	 */
	mergeInBase(request: MergeRequest): Promise<MergeResult>;
	/**
	 * Run a sync action, Pull or Push, in a worktree Timber lists, in the same
	 * turn as the other commands of its repository, and answer how it ended.
	 * The commands are `syncActionSteps` in ./sync-actions.ts, so the interface
	 * can show them before asking. Each runs as an executable plus arguments,
	 * and nothing ever prompts. Pull runs Git in the worktree's folder; its
	 * fetch runs as one fetch of the repository, never beside another, and a
	 * force-push it brings in is marked. Push runs `timber publish` with a
	 * result file, never beside a fetch; Timber decides what may be pushed, and
	 * a Push never forces. A Push whose `request.target` is `NO_UPSTREAM`
	 * publishes a branch with no upstream yet: Timber picks the remote and
	 * sets the upstream. Align fetches, keeps the commits that were never on
	 * the upstream on the backup branch the request names, and moves the
	 * branch to its upstream; nothing moves when the fetch fails, or with
	 * uncommitted changes. `undoSyncBase` puts the branch back from the
	 * backup. Force push runs `timber publish` with
	 * `--force-with-lease=<commit>`, the upstream's commit that
	 * `readForcePush` answered, and runs nothing when the branch moved from
	 * the commit named beside it. Nothing runs when the branch's remote or upstream is
	 * no longer the one in `request.target`, such as a branch shown with no
	 * upstream that has one now. It runs once and is never retried here. Read
	 * the list after every outcome.
	 */
	runSyncAction(request: SyncActionRequest): Promise<SyncActionResult>;
	/**
	 * What Align shows before it runs, for a worktree Timber lists: the
	 * branch's commit, the commits that were never on its upstream as far as
	 * Git's reflog tells, and whether uncommitted changes stop it. Read-only,
	 * and it fetches nothing.
	 */
	readAlign(request: AlignReadRequest): Promise<AlignRead>;
	/**
	 * What Force push shows before it runs, for a worktree Timber lists: the
	 * branch's commit, the upstream's commit as of the last fetch, the commits
	 * that would be replaced, and which of them were never in the branch as far
	 * as Git's reflog tells. Read-only, and it fetches nothing.
	 */
	readForcePush(request: ForcePushReadRequest): Promise<ForcePushRead>;
	/**
	 * Save a worktree's base by running `timber base --set <ref>
	 * --result-file` in a repository from the list, and answer how it ended as
	 * Timber's record says: set, refused, or failed. The command is
	 * `setBaseResultArguments` in ./timber-base.ts, so the interface can show
	 * it before asking. Timber checks the base and changes only its saved
	 * metadata, never the branch, the index, or files. It runs once and is
	 * never retried here. Read the list after every outcome.
	 */
	setWorktreeBase(request: SetBaseRequest): Promise<SetBaseResult>;
	/**
	 * What a typed "Start from" base names in a repository from the list, read
	 * from Git without changing anything: a local branch with how it stands
	 * against its upstream and where it is checked out, a branch of a remote, a
	 * tag, a commit, or nothing (see ./base-ref.ts). `argument` is the exact
	 * name `timber new --base` is given. Null for a repository not in the list.
	 */
	readBase(request: BaseReadRequest): Promise<BaseRead | null>;
	/**
	 * Fetch the one remote branch a base names, before `timber new` starts from
	 * it. The command is `remoteFetchStep` in ./base-ref.ts, so the interface
	 * can show it first. It runs as one fetch of the repository, never beside
	 * another, and nothing ever prompts.
	 */
	fetchBaseBranch(request: BaseFetchRequest): Promise<BaseFetchResult>;
	/**
	 * Sync base: bring a local branch up to its upstream, in the same turn as
	 * the other commands of its repository. The commands are `syncBaseSteps` in
	 * ./base-ref.ts, so the interface can show them before asking. A branch
	 * with commits of its own is first kept on the backup branch the request
	 * names. Nothing runs when the branch, its upstream, or where it is checked
	 * out is no longer what the request names, or when the worktree that has it
	 * checked out has uncommitted changes. Read the list after every outcome.
	 */
	syncBase(request: SyncBaseRequest): Promise<SyncBaseResult>;
	/**
	 * Undo a Sync base or an Align that kept a backup branch: move the branch back to the
	 * backup's commit and delete the backup, with `undoSyncBaseSteps` in
	 * ./base-ref.ts. Nothing runs when either branch moved since.
	 */
	undoSyncBase(request: UndoSyncBaseRequest): Promise<UndoSyncBaseResult>;
	/**
	 * Publish a worktree's branch and open a pull request for it by running
	 * `timber pr --result-file` in a repository from the list, and answer how
	 * it ended as Timber's record says: created, already open, refused, or
	 * failed, with what became of each reviewer asked for on a created or
	 * already open one. The command is `prResultArguments` in ./timber-pr.ts, so the
	 * interface can show it before asking. Timber pushes and calls GitHub; the
	 * engine never does. It runs once and is never retried here, since a
	 * failure can come after the push. Read the list and the pull requests
	 * after every outcome that ran.
	 */
	createPullRequest(request: CreatePullRequestRequest): Promise<CreatePullRequestResult>;
	/**
	 * Ask Timber what removing a worktree would do, with `timber __ide-done
	 * preview`. Read-only and safe to call again: nothing is removed and no
	 * script runs. The answer names the preview, and the engine keeps what
	 * Timber printed for `applyDone`.
	 */
	previewDone(request: DonePreviewRequest): Promise<DonePreviewResult>;
	/**
	 * Remove a worktree with `timber __ide-done apply`, approving one preview by
	 * its name. This is the only capability that deletes work. A preview is
	 * used up by one call, whatever came of it, so calling again with the same
	 * name removes nothing. Timber refuses when the worktree no longer matches
	 * the preview. A failure can leave the folder removed and the branch in
	 * place, so read the list again after every outcome, and never try again
	 * without a new preview that the person has seen. Once the preview is
	 * approved, every session of the worktree ends, and its processes exit,
	 * before Timber runs (issue 1367); a removal that then fails does not
	 * bring them back, and one that does not end stops the removal with
	 * nothing run.
	 */
	applyDone(request: DoneApplyRequest): Promise<DoneApplyResult>;
	/**
	 * Ask Timber what deleting a local branch that has no worktree would do,
	 * with `timber __app-branch-delete preview`, in a repository from the list
	 * (issue 1614). Nothing is deleted. The answer names the preview, and the
	 * engine keeps what Timber printed for `deleteBranch`. A refusal, such as
	 * of the default branch, or a Timber too old for the command, is a failure
	 * with the reason.
	 */
	previewBranchDelete(request: BranchDeletePreviewRequest): Promise<BranchDeletePreviewResult>;
	/**
	 * Delete that branch with `timber __app-branch-delete apply`, approving one
	 * preview by its name, in the repository's turn. A preview is used up by
	 * one call. Timber refuses when the branch, its commits, or where they are
	 * kept changed since. The remote branch and a review on the remote stay.
	 * Read the branches again after every outcome.
	 */
	deleteBranch(request: BranchDeleteRequest): Promise<BranchDeleteResult>;
	/**
	 * Say whether the window shows, whether it has the focus, and which
	 * worktree is selected, whenever one of them changes. The machine watches
	 * the repositories' Git metadata and checks the selected worktree for
	 * edits, and reports what changed through `onRepositoryChanged`: only
	 * while the window shows, catching up once when it shows again, and for
	 * the selected worktree's repository when the focus comes back. Nothing
	 * comes back. Safe to call with the same value again. Background fetches
	 * also wait while the window is hidden (see `fetchNow`), and a session's
	 * desktop notification is held back while its worktree is the selected
	 * one in a focused window that shows (see `onShowSession`). The selected
	 * worktree's id and the session whose chip shows there are also kept, so
	 * the save at quit knows which worktree was selected and which chip
	 * showed in each (see `takeSavedSessions`).
	 */
	attend(attention: Attention): void;
	/**
	 * The interface has drawn itself for the first time, in the saved theme.
	 * The window is hidden until then, so nothing is seen before the theme's
	 * colors. Nothing comes back, and later calls do nothing.
	 */
	windowReady(): void;
	/**
	 * Where fetching stands for each repository in the list: whether a fetch
	 * runs, when one last worked, and why the latest one failed. The machine
	 * fetches every repository in the background on the interval from the
	 * preferences, unless that is off, and reports each change through
	 * `onFetchChanged`.
	 */
	fetchStatuses(): Promise<RepositoryFetch[]>;
	/**
	 * Fetch a repository of the list now, named by its primary checkout, or
	 * wait for the fetch that runs. Works whether or not background fetching
	 * is on. A fetch only updates remote-tracking refs: it never pulls,
	 * merges, rebases, or changes a local branch, a tag, or a working tree,
	 * and it never asks for credentials. What changed is reported through
	 * `onRepositoryChanged`. When no local branch tracks a remote it can
	 * fetch, nothing runs and the answer is `nothing-to-fetch`, never
	 * `fetched` (see `Repository.nothingToFetch`). Safe to call again. The
	 * interface also calls it after a push or an agent's turn, only while
	 * background fetching is on (see `FETCH_TRIGGER_SPACING_MS`).
	 */
	fetchNow(repository: string): Promise<FetchResult>;
	/**
	 * Say that the person saw a branch marked force-pushed (`SyncState`'s
	 * `forcePushed`), so the mark goes. Only the mark with that `at` goes, so
	 * a newer rewrite stays marked. Nothing comes back; the repository is
	 * reported changed when a mark went.
	 */
	forcePushSeen(seen: ForcePushSeen): void;
	/**
	 * Say that the person saw a session on the desktop in the state `kind`
	 * (issue 815): Done, Error, or crashed. The main process marks the session
	 * seen (`TerminalSession.seen`) when it still shows that state, so a phone
	 * draws it quiet too. Nothing comes back; the session is announced
	 * changed when its record differs.
	 */
	statusSeen(seen: { id: string; kind: ShownStatusKind }): void;
	/**
	 * Say that the person saw a round of a branch's review in its Review tab
	 * (issue 731), so the row's mark for it goes and stays gone after a
	 * restart. A round seen already is never lowered. Nothing comes back; the
	 * repository is reported changed when the mark went.
	 */
	reviewSeen(seen: ReviewSeen): void;
	/**
	 * How the window was arranged when the layout was last saved: the sidebar
	 * width, the collapsed repository groups, and the repositories whose setup
	 * prompt was dismissed. The defaults when nothing was saved yet.
	 */
	loadLayout(): Promise<Layout>;
	/**
	 * Remember the layout for the next run. The whole layout is given each time,
	 * so the latest call wins. Removing a repository also forgets its collapsed
	 * group and its dismissed setup prompt.
	 */
	saveLayout(layout: Layout): Promise<SaveLayoutResult>;
	/**
	 * The app's own settings from the Settings dialog, such as the side of the
	 * sidebar. The defaults when nothing was saved yet.
	 */
	loadPreferences(): Promise<Preferences>;
	/**
	 * Save the preferences that `change` names and keep every other one as it
	 * was saved, so each section of the Settings dialog saves only its own.
	 * Saved answers with every preference as it now is. Safe to call again.
	 * `repositoryAgents` sets or clears the default agents of listed
	 * repositories in the same save, so a renamed agent keeps its picks. A
	 * save that takes an agent away clears the picks of it. A name no agent is
	 * saved under saves nothing, and so does any pick while the development
	 * override is set. The answer carries every pick when the save named
	 * the agents or a pick.
	 */
	savePreferences(change: Partial<Preferences>, repositoryAgents?: RepositoryAgentChange): Promise<SavePreferencesResult>;
	/**
	 * Whether each agent saved in Settings, Agents can start: its executable
	 * found on the PATH the app was started with, or at its full path, and
	 * where (./agent-lookup.ts). Looked for as an agent session looks for it,
	 * from the saved agents only, never a command from the interface. Nothing
	 * starts. Safe to call again, as after installing an agent.
	 */
	locateAgents(): Promise<AgentLocation[]>;
	/**
	 * The names of the agents saved in Settings, Agents, in the order saved,
	 * whose executable `locateAgents` found. No command and no path leave. The
	 * phone reads this instead of `locateAgents` and `loadPreferences`, which
	 * carry commands (least exposure, as `listTags` and `readPullSetting`).
	 */
	listStartableAgents(): Promise<string[]>;
	/**
	 * The saved agents as the phone's Dispatch screen reads them (issue 1237):
	 * each with its command, so it can show what starts, and whether it is
	 * there to start. A command can hold tokens: it is never logged or kept. A
	 * phone is answered none while Orchestration is off.
	 */
	readDispatchAgents(): Promise<DispatchAgent[]>;
	/**
	 * What a new session can start with besides a plain shell, by name only,
	 * as the window's "+" offers it (issue 950): the agents of
	 * `listStartableAgents`, each with the agent of the registry it runs (an
	 * id, for its icon, never a command), and every multiplexer saved in
	 * Settings, Multiplexers. The phone's start sheet reads this; no command
	 * and no path leave.
	 */
	listSessionStarts(): Promise<SessionStarts>;
	/**
	 * What Timber's settings for a repository in the list say about
	 * `wait_for_setup` (`setupWaitOf` in ./setup-wait.ts, of the settings that
	 * apply to the repository), read through Timber as the window reads it.
	 * Null when the settings cannot be read or the repository is not listed.
	 * Only the rule leaves, never the settings values, which can hold logins.
	 */
	readSetupWait(repository: string): Promise<SetupWait | null>;
	/**
	 * Whether each agent saved in Settings, Agents is signed in, for those the
	 * registry knows and whose executable was found: signed in, signed out, or
	 * not known and why (./agent-sign-in.ts). Runs each agent's own status
	 * command from the registry, without a shell, a terminal, or anything to
	 * read, and gives it a few seconds; an agent whose executable is not named
	 * as its own is not run. Only the state is answered, never what a command
	 * printed. The app reads no credential file. Safe to call again, as after
	 * signing in.
	 */
	agentSignIns(): Promise<AgentSignIn[]>;
	/**
	 * The plan limits of each agent saved in Settings, Agents whose limits can
	 * be read (./agent-usage.ts), one for each account, for rows whose limits
	 * are on and that were found. Claude Code, Codex, and Antigravity CLI:
	 * their own executable, named as the agent's own, is asked, at most once in 5 minutes, and a row
	 * signed out is not asked; the app reads no credential file and calls no
	 * usage service for them. Cursor and OpenCode: the main process asks the
	 * vendor itself with the API key saved by `setAgentUsageKey`
	 * (./cursor-usage.ts, ./opencode-usage.ts), also
	 * at most once in 5 minutes, and answers "no-key" without a request when
	 * there is none. The last reading is answered in between. With `fresh`,
	 * as on the readout's Refresh, every account is asked now, whatever the 5
	 * minutes; with `fresh` and `name`, as on a section's own Refresh, only
	 * the account whose first saved row is named `name`, and none when no
	 * account's is. A reading's `readAt` is when the client says its numbers
	 * are from, when that is earlier, and `stale` says they were 5 minutes
	 * old or more when read (Claude Code, issue 677). Only the windows and
	 * that time are answered, never what a client printed or a vendor sent.
	 * Safe to call again.
	 */
	agentUsage(request?: { fresh?: boolean; name?: string }): Promise<AgentUsage[]>;
	/**
	 * Use one of the free resets of the account the saved row `name` reads
	 * (Codex, `account/rateLimitResetCredit/consume`): its own executable is
	 * run as for a read and sent `attempt`, the key of this attempt, so asking
	 * again with the same key never uses a second reset. A reset under way for
	 * the account is shared, and while one got no answer the next is sent its
	 * key. Answers only the outcome. Once the windows were reset, the next
	 * `agentUsage` asks the account at once. A paired phone may ask too, for an
	 * account it is shown (issue 1357).
	 */
	useUsageReset(request: { name: string; attempt: string }): Promise<UsageResetOutcome>;
	/**
	 * Read the plan limits anew now, every account or with `name` that row's
	 * alone, keep them for the phones, and have the window ask for them: a
	 * paired phone's Refresh (issue 1357). A phone may name only an account it
	 * is shown. It never uses a reset. The window itself asks `agentUsage`.
	 */
	refreshPlanLimits(request: { name?: string }): Promise<void>;
	/**
	 * The plan limits as the window's readout was last given them (issue 1193),
	 * without the saved rows, and its colors: what a paired phone shows. It asks
	 * no client and no vendor: `accounts` is null before `agentUsage` answered.
	 */
	readPlanLimits(): Promise<PlanLimitsShown>;
	/** Which agents have an API key saved for their plan limits. Never the keys. */
	agentUsageKeys(): Promise<AgentUsageKeys>;
	/** Where the app's keys are: the system keyring, or files beside the settings (issue 1154). Never a key. */
	keyPlaces(): Promise<KeyPlaces>;
	/**
	 * Ask the system keyring again for the keys it did not give, which can
	 * bring up the system's own prompt to unlock it. What needs the keys (the
	 * phone bridge, Slack, plan limits) starts once they are there. Answers
	 * where the keys are after.
	 */
	unlockKeys(): Promise<KeyPlaces>;
	/**
	 * Save an agent's API key for its plan limits, kept by the main process
	 * in the system keyring, or a file only this user can read, or remove it with null. Its last
	 * reading is dropped either way. Answers which agents have a key after,
	 * with the problem when it was not saved.
	 */
	setAgentUsageKey(request: { agent: AgentId; key: string | null }): Promise<AgentUsageKeys>;
	/**
	 * How each agent saved in Settings, Agents reports its status, in the order
	 * saved: itself through OSC 7501, a status hook, or neither (see
	 * ./status-hooks.ts). For an agent with a hook, whether its entries are in
	 * the agent's own file, read now. Only the app's entries leave the main
	 * process, never the rest of the file. Nothing is written. Safe to call
	 * again.
	 */
	statusHooks(): Promise<StatusHookView[]>;
	/**
	 * Add the app's hook entries to the agent's own file, and write the
	 * script they run, for an agent a saved row runs. Written only when the
	 * hook is off, the file is one the app writes, and the file holds what it
	 * held when shown (`token`); otherwise nothing is written. Every other
	 * key and value in the file parses the same after.
	 */
	installStatusHook(request: StatusHookRequest): Promise<StatusHookResult>;
	/**
	 * Take the app's hook entries out of the agent's own file, as checked by
	 * `token`, and nothing else. A file left with nothing in it is deleted.
	 * The script stays, for other installs of the app that may use it.
	 */
	removeStatusHook(request: StatusHookRequest): Promise<StatusHookResult>;
	/**
	 * The entries an earlier version of the app added to Gemini CLI's
	 * `~/.gemini/settings.json` for its status hook, which it no longer
	 * offers (issue 1061), or null when none are there. Found whatever the
	 * saved rows run. Only the app's entries leave the main process, never
	 * the rest of the file. Nothing is written.
	 */
	retiredStatusHook(): Promise<RetiredHookView | null>;
	/**
	 * Take the app's retired Gemini CLI entries out of that file, as checked
	 * by `token`, and nothing else: every other key and value parses the
	 * same after. A file left with nothing in it is deleted. The script
	 * stays, as other hooks run it.
	 */
	removeRetiredStatusHook(request: RetiredHookRequest): Promise<RetiredHookResult>;
	/**
	 * Timber's agent skill, as `timber skills status --global --json` says it
	 * now, in the home folder, run once more with `CLAUDE_CONFIG_DIR` set to
	 * each saved Claude Code row's Config folder (`claudeSkillFolders` in
	 * ./agent-skill.ts). `unsupported` while no Timber is ready or the
	 * Timber has no `skills`. Changes nothing.
	 */
	agentSkill(): Promise<AgentSkillView>;
	/**
	 * Run `timber skills install --global` (Install and Update) or
	 * `timber skills remove --global` with the Timber the app found, once per
	 * folder as the status is read, and read the skill again after, however
	 * it went. Timber writes the files; the app never does. The commands are
	 * `agentSkillCommand` with the status's `configFolders`, so the interface
	 * shows them first.
	 */
	changeAgentSkill(action: AgentSkillAction): Promise<AgentSkillResult>;
	/**
	 * Write a theme to a new file, in a folder the person picks
	 * (`themeFileText` and `themeFileName` in ./theme-file.ts). A theme that
	 * cannot be read whole is not written, and a file that is there already is
	 * never written over. Saves nothing in the preferences.
	 */
	exportTheme(theme: Theme): Promise<ExportThemeResult>;
	/**
	 * Read a theme from a file the person picks (`readThemeFile` in
	 * ./theme-file.ts). A file that is not a whole theme is refused with the
	 * reason. Saves nothing: adding the theme is a save of the preferences.
	 * Read-only and safe to call again.
	 */
	importTheme(): Promise<ImportThemeResult>;
	/**
	 * Ask the person for a sound file of their own, for Settings,
	 * Notifications. Saves nothing: the path comes back to be saved with the
	 * section. A file whose path or type the app cannot use is refused.
	 */
	chooseSoundFile(): Promise<ChooseSoundResult>;
	/** Play a sound now, as a preview in Settings. Answers how it went, so Settings can say when it could not play. */
	playSound(choice: SoundChoice): Promise<SoundOutcome>;
	/**
	 * Timber's own settings for one scope, read by `timber __app-config read`:
	 * the machine defaults, or with `repository`, the path of a primary
	 * checkout in the list, that repository's `.timber.toml`. Timber reads the
	 * file; the app never does. Says which logins are saved, never what they
	 * are. Read-only and safe to call again.
	 */
	readTimberSettings(request: TimberSettingsRequest): Promise<TimberSettingsReadResult>;
	/**
	 * Save one scope's settings with `timber __app-config apply`, which
	 * validates them, refuses when the file changed since the read named by
	 * `revision`, keeps settings the app does not edit, and writes the file
	 * and any login itself. The command is `settingsApplyArguments` in
	 * ./timber-config.ts, so the interface can show it first. Logins travel in
	 * a private input file only. Runs once and is never retried here: read
	 * again after every outcome.
	 */
	saveTimberSettings(request: TimberSettingsSaveRequest): Promise<TimberSettingsSaveResult>;
	/**
	 * Check that Timber can sign in to GitHub, Jira, Linear, or Bitbucket with `timber
	 * __app-config check`, using the drafted settings and any login typed but
	 * not saved. Saves nothing, whatever the answer. The command is
	 * `connectionCheckArguments` in ./timber-config.ts.
	 */
	checkTimberConnection(request: TimberConnectionCheckRequest): Promise<TimberConnectionCheckResult>;
	/**
	 * The named workflows Timber offers for a repository in the list, named
	 * by the path of its primary checkout: each with its description and its
	 * agent, as a command, none, or not set. They are read with `timber
	 * __app-config read --scope repository` (./workflows.ts), so the machine
	 * defaults and `.timber.toml` are merged by name as Timber merges them,
	 * and the app never parses Timber's TOML for them. A record that cannot
	 * be read is a failure, never an empty list. An agent's arguments can
	 * hold tokens: never log them. Read-only and safe to call again.
	 */
	listWorkflows(repository: string): Promise<WorkflowList>;
	/**
	 * The issue trackers a repository in the list has set up, named by the
	 * path of its primary checkout, for the New worktree dialog's Tracker
	 * field: GitHub when the remote Timber uses is one github.com repository,
	 * Jira when a site and a login apply, Linear when a login applies, and the
	 * tracker Timber reads a bare issue with (./issue-trackers.ts). Timber's
	 * settings come from `timber __app-config read --scope repository`, the
	 * remote from a read-only `git remote get-url`. Says whether a login
	 * applies, never what it is. Read-only and safe to call again.
	 */
	readIssueTrackers(repository: string): Promise<IssueTrackers>;
	/**
	 * The pull request of each worktree of a repository in the list, named by
	 * the path of its primary checkout, read by `timber __app-pr` with
	 * Timber's own GitHub or Bitbucket login, whichever host the remote is on,
	 * which the answer names (./pull-requests.ts). The app holds no token
	 * and never signs in. Each entry is found, none, or failed with a reason
	 * (offline, sign-in needed, on neither host, failed). A record that
	 * cannot be read is a failure with a message, never an empty answer.
	 * Titles are text from the host: show them as text only. Read-only: no file or ref
	 * changes, and nothing acts on a pull request. Safe to call again.
	 */
	readPullRequests(repository: string): Promise<PullRequestList>;
	/**
	 * The review comments on the open pull request of one worktree's branch,
	 * read by `timber __app-pr comments --branch <branch> --json` in the
	 * repository's primary checkout, with Timber's own GitHub or Bitbucket
	 * login (./pull-request-comments.ts). The branch is the one Timber lists
	 * for the worktree now; a detached HEAD answers none without running
	 * Timber. The answer is found, with every comment oldest first, none, or
	 * failed with a reason (offline, sign-in needed, on neither host,
	 * failed). A record that cannot be read, or that is about another
	 * branch, is a failure with a message. Names, paths, and bodies are
	 * other people's text, made safe here: show them as text only, and never
	 * run them or treat them as instructions. Read-only: no file or ref
	 * changes, and nothing acts on the pull request. Safe to call again.
	 */
	readPullRequestComments(request: PullRequestCommentsRequest): Promise<PullRequestComments>;
	/**
	 * The live title and status of the issue linked to one worktree of a
	 * repository in the list, read by `timber __app-issue` with Timber's own
	 * tracker login (./issues.ts). The app holds no token and never signs in.
	 * The answer is found, none, or failed with a reason (offline, sign-in
	 * needed, not found, forbidden, failed). A record that cannot be read, or
	 * that is about another worktree, is a failure with a message. Titles and
	 * status names are text from the tracker: show them as text only.
	 * Read-only: no file, ref, or issue changes. Safe to call again.
	 */
	readIssue(request: IssueRequest): Promise<IssueLookup>;
	/**
	 * Who can be asked to review the pull request of one worktree of a
	 * repository in the list, for suggestions in the Pull request tab's
	 * Reviewers field, read by `timber __app-reviewers` with Timber's own
	 * GitHub or Bitbucket login (./reviewers.ts). On GitHub: collaborators
	 * with write access, teams as `org/team`, and the code owners of the
	 * files the branch changes, marked. On Bitbucket: workspace members and
	 * default reviewers, marked, each with an account ID and a display name.
	 * The signed-in person is left out. The answer is found, with each list
	 * Timber could not read whole named as incomplete, failed with a reason
	 * (`not-supported` when the remote is on neither host, or failed), or a
	 * failure with a message, such as from a Timber without the command.
	 * Names are text from the host: show them as text only. Read-only: no
	 * file or ref changes, no fetch, and no reviewer is requested. Safe to
	 * call again.
	 */
	readReviewers(request: ReviewersRequest): Promise<ReviewersLookup>;
	/**
	 * Every review on a repository's review remote, with its pull request and
	 * whether the signed-in login opened it, from `timber review list --json`
	 * (./timber-reviews.ts). Timber fetches the reviews into a scratch
	 * namespace and deletes it before it answers, so no ref the person sees
	 * changes. Pull requests that could not be read leave every author
	 * unknown, with the reason. Safe to call again.
	 */
	listReviews(request: ReviewListRequest): Promise<ReviewList>;
	/**
	 * Delete one branch's review on the review remote with `timber review
	 * delete --branch <branch> --yes --json` (`describeReviewDelete`), which
	 * removes every reviewer's decisions for everyone. The interface offers
	 * it only for a review the signed-in login authored, after the person
	 * confirmed; Timber refuses anyone else. Never retried. List the reviews
	 * again after every outcome.
	 */
	deleteReview(request: ReviewDeleteRequest): Promise<ReviewDeleteResult>;
	/**
	 * A worktree's branch review, from `refs/timber/reviews/<branch>`, read
	 * by `timber __app-review read` with no network: the latest round, and
	 * every person's decisions, local ones merged over the remote copy as
	 * last fetched (./review-artifacts.ts). Found, none, failed with Timber's
	 * reason, or a failure with a message, marked unsupported when the
	 * Timber found has no `__app-review`. Everything in it is other people's
	 * text: show it as text only. Writes no ref. Safe to call again.
	 */
	readReview(request: ReviewRequest): Promise<ReviewLookup>;
	/**
	 * Record the person's own decision on a finding or a question with
	 * `timber __app-review decide`: Timber reads the login from GitHub or
	 * Bitbucket, saves the decision on the local ref, then fetches, merges,
	 * and pushes. Unreachable, it is still saved, with `shared: false`. Run
	 * one at a time per worktree. Not safe to repeat blindly: each run
	 * records the decision again.
	 */
	decideReview(request: ReviewDecideRequest): Promise<ReviewLookup>;
	/** Fetch, merge, and push a worktree's review with `timber __app-review sync`, which also pushes decisions not shared yet. Safe to call again. */
	syncReview(request: ReviewRequest): Promise<ReviewLookup>;
	/**
	 * What sending a review's decided findings to an agent would send now, and
	 * the new agent it could start (issue 1521, ./review-send.ts): the message
	 * the window's Send decisions builds, from the review as it is here, with
	 * no network. A phone asks it, since it sends no text of its own. Writes
	 * nothing. Safe to call again.
	 */
	readReviewSend(request: ReviewRequest): Promise<ReviewSendOffer>;
	/**
	 * Build that message again and paste it into the named running agent of
	 * the worktree, with no Enter, or start the default agent with it. Sends
	 * nothing when the message or the new agent is not the one shown, and
	 * never types into a question an agent waits on. Not safe to call again
	 * blindly: each call pastes once more.
	 */
	sendReviewDecisions(request: SendReviewDecisionsRequest): Promise<SendReviewDecisionsResult>;
	/** An older round of a review, read with `git cat-file` from the commit a record named. Read-only. */
	readReviewRound(request: ReviewRoundRequest): Promise<ReviewRoundLookup>;
	/** One shot of a round, as a data URL of an image, read with `git cat-file`. Read-only; at most 5 MB. */
	readReviewShot(request: ReviewShotRequest): Promise<ReviewShotLookup>;
	/**
	 * Issues of one tracker that match typed text, for suggestions in the New
	 * worktree dialog, found by `timber __app-issues search` with Timber's own
	 * tracker login (./issue-search.ts). Timber matches key prefixes and title
	 * words. Each issue says which worktree is already linked to it. The answer
	 * is found (possibly empty), failed with a reason (offline, sign-in needed,
	 * not configured, not found, forbidden, failed), or a failure with a
	 * message, marked unsupported when the Timber found has no
	 * `__app-issues`. Titles are text from the tracker: show them as text
	 * only. Read-only: no file, ref, or issue changes. Safe to call again.
	 */
	searchIssues(request: IssueSearchRequest): Promise<IssueSearchResult>;
	/**
	 * One list of a tracker's issues for the issues board: the current
	 * sprint, the issues assigned to the signed-in person, the open issues,
	 * or the person's issues in the current sprint (`my-sprint`), read by
	 * `timber __app-issues <list>` with Timber's own tracker login
	 * (./issue-lists.ts). `my-sprint` is `sprint --assigned`; from a Timber
	 * without that option it is joined from `sprint` and `assigned`, and then
	 * `partial` when it may miss some. Each issue says which worktree is
	 * already linked to it, and, from Timber 0.5.0, its priority name
	 * exactly as `--priority` takes it back (issue 634). The answer is found (possibly empty, and for a
	 * sprint with the sprint's name), none (no current sprint), failed with a reason as for a
	 * search (`not-configured` when the list is not set up), or a failure with
	 * a message, marked unsupported when the Timber found has no
	 * `__app-issues`. With `label`, only on `open`, the open issues carrying
	 * that label are read with `--label`, for a board whose Open issues were
	 * cut off; a Timber without that option answers unsupported with
	 * `UNSUPPORTED_LABEL_MESSAGE`. Titles are text from the tracker: show
	 * them as text only. Read-only: no file, ref, or issue changes. Safe to
	 * call again.
	 */
	listIssues(request: IssueListRequest): Promise<IssueListResult>;
	/**
	 * The statuses one issue can move to, read by `timber __app-issue <key>
	 * --details` with Timber's own tracker login (./issue-statuses.ts). The
	 * issues board reads them once for a GitHub Project, where they are the
	 * options of its Status field in board order, and shows them as its
	 * columns. The answer is found, failed with Timber's reason (`forbidden`
	 * without the `read:project` scope), or a failure with a message, marked
	 * unsupported when the Timber found has no `--details`. Names are text
	 * from the tracker: show them as text only. Read-only: no file, ref, or
	 * issue changes. Safe to call again.
	 */
	readIssueStatuses(request: IssueStatusesRequest): Promise<IssueStatusesResult>;
	/**
	 * Which moves the issues board can make with the Timber found (issue
	 * 631): both ways with `--any-direction`, only forward with a Timber
	 * older than it, or none without `__app-issue-update` (./issue-moves.ts).
	 * Read by asking for `--any-direction` without `--status`, which Timber
	 * refuses before reading a login or contacting the tracker. Read-only:
	 * no file, ref, or issue changes. Safe to call again.
	 */
	readMoveSupport(repository: string, tracker: IssueTracker): Promise<MoveSupportResult>;
	/**
	 * One issue's details for the issues board's details panel: its title,
	 * status, assignee, Markdown description, priority, the statuses it can
	 * move to, and its latest 50 comments oldest first, read by `timber
	 * __app-issue <key> --details` with Timber's own tracker login
	 * (./issue-details.ts). The answer is found, failed with Timber's reason,
	 * or a failure with a message, marked unsupported when the Timber found
	 * has no `--details`. Every text is from the tracker: show it as text,
	 * and render Markdown without raw HTML. A comment is posted with
	 * `updateIssue`. Read-only: no file, ref, or issue changes. Safe to call
	 * again.
	 */
	readIssueDetails(request: IssueDetailsRequest): Promise<IssueDetailsResult>;
	/**
	 * The custom filters (Jira's quick filters) of the repository's
	 * `[jira].board`, for the issues board's Custom filters menu, in board
	 * order, each once, read by `timber __app-issues board-filters` with
	 * Timber's own login (./board-filters.ts). The ticked ones narrow a list
	 * through `listIssues` with their IDs in `boardFilters`. Other trackers,
	 * and Jira without a board, answer `not-configured`. Marked unsupported
	 * when the Timber found cannot list custom filters, and then the menu is
	 * hidden. Names are text from the tracker: show them as text only.
	 * Read-only: no file, ref, or issue changes. Safe to call again.
	 */
	listBoardFilters(request: BoardFiltersRequest): Promise<BoardFiltersResult>;
	/**
	 * The saved Jira filters the login can see, for the issues board's
	 * Custom filters menu: starred, then owned, then shared, each with its
	 * owner, read by `timber __app-issues filters` with Timber's own login
	 * (./saved-filters.ts). The ticked ones narrow a list through
	 * `listIssues` with their IDs in `savedFilters`. Other trackers answer
	 * `not-configured`. Marked unsupported when the Timber found cannot list
	 * them in this shape (0.4.0, or one without the query), and then the
	 * menu's Saved filters group is hidden. Names are text from the tracker:
	 * show them as text only. Read-only: no file, ref, or issue changes. Safe
	 * to call again.
	 */
	listSavedFilters(request: SavedFiltersRequest): Promise<SavedFiltersResult>;
	/**
	 * The people an issue of the tracker can be assigned to, for the issues
	 * board's Assign to menu, sorted by name, each once, with the signed-in
	 * account marked, read by `timber __app-issues people` with Timber's own
	 * login (./issue-people.ts). Assigning one is `updateIssue` with their
	 * `id` as `assignee`. Marked unsupported when the Timber found cannot
	 * list them, and then the menu offers only Assign to me and Unassigned.
	 * Names are text from the tracker: show them as text only. Read-only: no
	 * file, ref, or issue changes. Safe to call again.
	 */
	listIssuePeople(request: IssuePeopleRequest): Promise<IssuePeopleResult>;

	/**
	 * The open milestones of the tracker (issue 636): GitHub milestones,
	 * Jira fix versions, or Linear projects, each with its due date and open
	 * issue count when known, read by `timber __app-issues milestones` with
	 * Timber's own login (./issue-milestones.ts). A pick narrows a list
	 * through `listIssues` with its ID, or `none`, in `milestone`. A Timber
	 * without the query answers unsupported, and the board says what the
	 * Milestone filter needs.
	 */
	listMilestones(request: MilestonesRequest): Promise<MilestonesResult>;
	/**
	 * Timber's recovery backups of a repository in the list, named by the path
	 * of its primary checkout, read by `timber backup list --json`
	 * (./backups.ts): the usable ones with whether each is protected, the
	 * unfinished deletions, and what is not usable, each with Timber's reason
	 * and whether Timber offers to remove it.
	 * `unsupported` when the Timber found has no such list. A record that
	 * cannot be read is a failure with a message, never an empty list.
	 * Branches and paths are the person's own text: show them as text only.
	 * Read-only: no file or ref changes. Safe to call again.
	 */
	readBackups(repository: string): Promise<BackupList>;
	/**
	 * Restore a backup into a new worktree by running `timber backup restore
	 * --result-file` in a repository from the list, on branch `recovery/<id>`
	 * in the folder named, which must be a whole path. The command is
	 * `backupRestoreArguments` in ./backups.ts, so the interface can show it
	 * first. Timber never changes the backup or the worktree it came from. It
	 * runs once and is never retried here. Read the list after every outcome.
	 */
	restoreBackup(request: BackupRestoreRequest): Promise<BackupRestoreResult>;
	/**
	 * Back up a worktree whose rebase is paused by running `timber backup
	 * create --paused-rebase --result-file` in a repository from the list
	 * (issue 779), before the app sends the conflicts to an agent. The
	 * worktree must be listed at exactly that path. Timber decides whether a
	 * rebase is paused there, and makes the backup `timber rebase --resolve`
	 * makes. The command is `backupPausedRebaseArguments` in ./backups.ts, so
	 * the interface can show it first. `unsupported` when the Timber found has
	 * no such option. Runs once and is never retried here. Read the backups
	 * again after every outcome.
	 */
	backupPausedRebase(request: BackupCreateRequest): Promise<BackupCreateResult>;
	/**
	 * Delete one backup with `timber __app-backup delete`, approving the
	 * backup as the person saw it by its record's digest from `readBackups`.
	 * Timber refuses, and deletes nothing, when the backup changed since, or
	 * is protected. By `name` instead, it removes the leftover of an
	 * interrupted backup, an entry `readBackups` marks removable, which Timber
	 * checks again. The command is `backupDeleteArguments` in ./backups.ts.
	 * Runs once and is never retried here. Read the backups again after every
	 * outcome.
	 */
	deleteBackup(request: BackupDeleteRequest): Promise<BackupDeleteResult>;
	/**
	 * The arenas of a repository in the list, named by the path of its
	 * primary checkout, read by `timber __app-arena list` (./arenas.ts): each
	 * arena with its base commit and its attempts, each attempt with its
	 * label, tool, worktree, state, and whether Git still has it as Timber
	 * created it. An arena Timber could not read is a failed entry beside the
	 * others. `unsupported` when the Timber found has no arenas for apps. A
	 * record that cannot be read is a failure with a message, never an empty
	 * list. The task is never in it. Read-only: no file, ref, or record
	 * changes. Safe to call again.
	 */
	listArenas(repository: string): Promise<ArenaList>;
	/**
	 * Which worktrees of a repository in the list an agent made, and from
	 * which of its worktrees (issue 503): for each worktree a Claude Code
	 * subagent transcript names as its folder, the worktree that holds the
	 * folder its parent session ran in, as the parent's own transcript says.
	 * Both are paths of the repository's latest listing. A worktree with no
	 * such transcript is not a key. Read from Claude Code's configuration
	 * folder (`CLAUDE_CONFIG_DIR` or `~/.claude`), only the start of each
	 * transcript, and again only when it changed. Read-only: nothing is
	 * written. Never fails: a repository not in the list, a failed listing, or
	 * a transcript that cannot be read names nothing. Safe to call again.
	 */
	agentWorktreeParents(repository: string): Promise<AgentWorktreeParents>;
	/**
	 * The saved arena presets of a repository in the list, by name and tool,
	 * read with `timber __app-config read --scope repository`, merged by
	 * Timber. Their commands stay with Timber and never reach the interface.
	 * Read-only and safe to call again.
	 */
	listArenaPresets(repository: string): Promise<ArenaPresetList>;
	/**
	 * The native arena tools of the Timber found, read with `timber
	 * __app-arena tools` in a repository in the list (./arenas.ts): each
	 * `--tool` value, and whether it takes an effort and stays open. `older`
	 * for a Timber without that action, which runs codex, claude, and cursor
	 * only. Read-only and safe to call again.
	 */
	listArenaTools(repository: string): Promise<ArenaToolList>;
	/**
	 * The models Timber knows for one native arena tool, to suggest in a
	 * group's Model field, read with `timber __app-arena models <tool>` in a
	 * repository in the list (./arenas.ts): Timber's discovery, then the
	 * repository's saved presets for the tool. `none` for a Timber without
	 * that action. Read-only and safe to call again, but it may run the tool
	 * for several seconds; any model can still be typed.
	 */
	listArenaModels(request: { repository: string; tool: string }): Promise<ArenaModelList>;
	/**
	 * Compare an arena's attempts with `timber arena pick <arena> --inspect
	 * --json`: for each, commits since the arena's base, committed and
	 * uncommitted changes apart, and how many untracked files. Read-only:
	 * Timber changes nothing. Safe to call again.
	 */
	inspectArena(request: { repository: string; arena: string }): Promise<ArenaInspection>;
	/**
	 * Create an arena by running `timber arena new ... --no-editor --no-agent
	 * --result-file` in a repository from the list. The command is
	 * `arenaNewArguments` in ./arenas.ts, so the interface can show it first.
	 * The task goes to Timber in a private temporary file, never as an
	 * argument, and is never logged. No agent starts here: start each
	 * attempt's with `openTerminal` and `arenaAttempt`. It runs once and is
	 * never retried here; a reserved arena keeps its name, so never create it
	 * again. Read the list and the arenas after every outcome.
	 */
	newArena(request: NewArenaRequest): Promise<NewArenaResult>;
	/**
	 * Keep one attempt of an arena by running `timber arena pick <arena>
	 * --winner <label> --result-file` in a repository from the list, which
	 * removes the others, saving any work under a `refs/timber/arena/...` ref.
	 * The command is `arenaPickArguments` in ./arenas.ts. First the app's
	 * sessions in the other attempts, as read from Timber right before, end:
	 * Timber cannot see them, and pick removes their worktrees. The winner's
	 * keep running. When one does not end, nothing is picked. The answer says what pick did to
	 * each attempt, with Timber's reason for any it kept. Runs once and is
	 * never retried here. Read the list and the arenas after every outcome.
	 *
	 * With `takeName` (issue 530), `--take-name` is added, only when this
	 * Timber's help lists it, and only when none of the app's sessions runs
	 * in the winner: the window puts them to sleep first, since Timber moves
	 * the winner's folder. The answer's `rename` says where it went.
	 */
	pickArena(request: PickArenaRequest): Promise<PickArenaResult>;
	/**
	 * The bots of a repository in the list, named by its primary checkout,
	 * read by `timber __app-bot list` (./bots.ts) from `.timber/bots/` in the
	 * primary checkout: each valid one with its settings, each invalid one
	 * with Timber's error, and for each whether it is turned on here and
	 * whether its pair of digests (`digest` and `workflowDigest`) is the one
	 * approved here. `unsupported` when the Timber found has no bots for apps.
	 * Answer bots and watch bots (no level or trigger) and each bot's `slack`
	 * block are listed by a Timber that reads them (`--with-answer-bots`,
	 * `--with-watch-bots`), and `slack` says whether it reads `slack` blocks; one older, such as 0.4.0, knows no `slack` key and
	 * lists each file with one as invalid, with its error (issue 670). Read-only.
	 */
	listBots(repository: string): Promise<BotList>;
	/**
	 * Check one bot with `timber __app-bot check <name>`, leaving out the
	 * issue keys in `skip` (at most 100): the issues it may take, or for a
	 * notify bot the issues that match, with whether the bot as checked is
	 * approved and on here. Reads the tracker; changes nothing.
	 */
	checkBot(repository: string, name: string, skip: string[]): Promise<BotCheck>;
	/**
	 * Take one issue for a bot with `timber __app-bot take <name> <key>`, in
	 * the repository's turn, as New worktree: Timber claims the issue,
	 * creates its worktree without running setup, and writes the `claimed`
	 * event. The app passes the digests approved here, and Timber refuses
	 * (`stale-digest`) when the file or its workflow settings changed since.
	 * A bot that is off here or was never approved runs nothing
	 * (`not-approved`). Not safe to call again blindly: a `failed` take with
	 * reason `stopped` may have left its claim, so put that key on the skip
	 * list. When `setupSkipped`, run the worktree's setup in a terminal the
	 * person can see before starting the agent. With `slack` (`--slack`), an
	 * issue that does not match the bot's trigger is taken too, such as one
	 * made from a Slack message; only an issue-mode bot may, and a Timber
	 * older than the option is `unsupported`. `issue` gives such an issue's
	 * title and link, kept with its worktree, since no check offered it.
	 */
	takeBot(repository: string, name: string, key: string, options?: TakeBotOptions): Promise<BotTake>;
	/**
	 * Check that the merged pull request of a bot's worktree (by absolute
	 * path or exact branch) holds every file it changed, with `timber
	 * __app-bot verify`. Reads GitHub and fetches objects from the base
	 * remote, changing no ref.
	 */
	verifyBot(repository: string, name: string, worktree: string): Promise<BotVerify>;
	/**
	 * Change one issue of the repository's tracker with `timber
	 * __app-issue-update <key>`: status (never backward unless `anyDirection`
	 * is set), labels, fields, and a comment, in that order. The command
	 * shown leaves out comment and field values (`issueUpdateCommand` in
	 * ./bots.ts). Not gated by a bot's approval: send a bot's event text only
	 * from a bot listed as approved, and never with `anyDirection`. The
	 * issues board moves a card with it, with `anyDirection` when the Timber
	 * found has it (./issue-moves.ts), and its details panel posts a comment
	 * with it, with the board's tracker. A comment sent again is added twice.
	 * The board also assigns with it (`assignee`, issue 633) and sets the
	 * priority, the sprint, the milestone, and one label at a time
	 * (`priority`, `sprint`, `milestone`, `addLabels`, `removeLabels`, issue
	 * 634), which Timber writes after the status and labels; the record says
	 * how each went. A Timber older than those options refuses them before
	 * any request, read as `unsupported`.
	 */
	updateIssue(repository: string, key: string, update: IssueUpdate): Promise<IssueUpdateResult>;
	/**
	 * Make one tracker issue with `timber __app-issue-create` (./issue-create.ts):
	 * its title, and its body when not blank, in the request's tracker or the
	 * repository's default, then any labels, assignee, priority, current
	 * sprint, and milestone asked (New issue on the issues board, issue 635).
	 * The body goes to Timber in a temporary file only this user can read,
	 * removed after; the command shown (`issueCreateCommand`) holds neither
	 * title nor body, and names each part. Writes the tracker, not the
	 * repository. Not safe to call again blindly: a `failed` create may have
	 * made the issue, when Timber's create went unanswered, or the app
	 * stopped Timber or could not read its record, and its message says so;
	 * a `created` one with parts not set kept the issue. `unsupported` for a
	 * Timber older than the command (before 0.5.0).
	 */
	createIssue(repository: string, request: IssueCreateRequest): Promise<IssueCreateResult>;
	/**
	 * Write `.timber/bots/<name>.md` in the primary checkout from one of
	 * Timber's templates (`BOT_TEMPLATES` in ./bots.ts) with `timber
	 * __app-bot new`. Never overwrites a file. List the bots again after.
	 */
	newBot(repository: string, template: string, name: string): Promise<BotNewResult>;
	/**
	 * Approve a bot's pair of digests on this machine, as `listBots` gave
	 * them, keeping whether it is on. Kept in the settings file.
	 */
	approveBot(repository: string, name: string, digest: string, workflowDigest: string): Promise<BotSettingResult>;
	/**
	 * How the jobs of a repository's watch bots stand on this machine (issue
	 * 1553): each one's last and next run, what went wrong last, and whether
	 * it runs now. By bot and job name. `onWatchJobsChanged` says to read
	 * again.
	 */
	readWatchJobs(repository: string): Promise<WatchJobs>;
	/**
	 * Run one job of a watch bot now, or after the bot's job that runs. The
	 * bot must be on, approved as it is now, and connected to Slack here.
	 * Answers once the job is queued, not once it ran.
	 */
	runWatchJob(repository: string, bot: string, job: string): Promise<BotSettingResult>;
	/** Turn a bot on or off on this machine, keeping its approval. Kept in the settings file. */
	setBotEnabled(repository: string, name: string, on: boolean): Promise<BotSettingResult>;
	/**
	 * Share what the Bots view shows for a repository, for the phones (issue
	 * 917): its rows in their finished words (./bot-overview.ts). The window
	 * shares it whenever that changes, and the main process tells the phones.
	 */
	shareBotOverview(repository: string, overview: BotOverview): Promise<void>;
	/** A repository's bots as the window last shared them, for a phone. Runs no Timber, and has the window read the bots again now and then. */
	readBotOverview(repository: string): Promise<BotOverview>;
	/**
	 * What this machine keeps about a repository's bots besides approvals:
	 * the worktrees they took, each with its bot, its issue as the take's
	 * check read it, and whether the agent was started, and each bot's skip
	 * list. A take keeps both itself: the worktree it made, and a failed
	 * issue on the skip list. Read without Timber; none for a repository not
	 * in the list.
	 */
	botRecords(repository: string): Promise<BotRecords>;
	/** Take an issue off a bot's skip list on this machine, so its next check may offer it again. */
	retryBotKey(repository: string, name: string, key: string): Promise<BotSettingResult>;
	/**
	 * Start the agent of the bot that took a worktree, by its registered
	 * path, and send it the bot's prompt once it is ready (`botPrompt` in
	 * ./bots.ts), as a prompt chop is sent. Everything typed is read here:
	 * the bot's instructions as listed now, which must be approved, and the
	 * issue as the take's check read it, never text from the caller. The
	 * agent is the one the bot names, found in Settings or none, never
	 * another, or the default agent. Answers as `openTerminal` does.
	 */
	startBotAgent(request: StartBotAgentRequest): Promise<OpenTerminalResult>;
	/**
	 * Show a desktop notification for a bot item that needs the person, when
	 * Settings, Notifications has notifications on. A notice for the same
	 * bot and issue replaces the one before. A click brings the window
	 * forward.
	 */
	notifyBot(notice: BotNotice): Promise<void>;
	/**
	 * Open the pull request of a worktree a `pr` bot took, once its agent
	 * finished, with `timber pr` (`botPullRequestRequest` in ./bots.ts),
	 * then send the bot's `pr` event with `timber __app-issue-update`
	 * (`botEventUpdate`). Everything sent is read here: the bot as listed
	 * now, which must be on and approved, and the issue as the take's check
	 * read it. A worktree with no commits ahead of its base runs nothing
	 * (`no-commits`). One already open from the branch into the same base is
	 * taken as the bot's. The link is kept in `botRecords`, and a worktree
	 * that has one is refused.
	 */
	openBotPullRequest(request: BotWorktreeRequest): Promise<BotPullRequestResult>;
	/**
	 * Check the merge of a `pr` bot's pull request with `timber __app-bot
	 * verify`, and when every change landed send the bot's `done` event,
	 * which also closes a GitHub issue. A mismatch writes nothing. The bot
	 * must be on and approved as listed now; a pull request other than the
	 * one kept for the worktree, or work already done, is refused. Done is
	 * kept in `botRecords` once the event was sent or may have been in part
	 * (`botEventSent`), so it is never sent twice.
	 */
	finishBot(request: BotWorktreeRequest): Promise<BotFinishResult>;
	/**
	 * Connect Slack, first step (issue 669): make the bot's own Slack app from
	 * its manifest (`slackManifest` in ./slack.ts) with the person's App
	 * Configuration token, and give its settings page, where they install it
	 * and make its tokens. The bot must be listed valid by Timber and its file
	 * must have a `slack` block naming no other person's app. With `config`,
	 * those tokens are saved for their workspace (renewed at once, which also
	 * names the workspace and the person); without, the workspace saved last
	 * is used, or `needs-config` when none is. A token that expires within 10
	 * minutes is renewed first, and one Slack refuses is forgotten. An app
	 * made here before is used again, never made twice. Tokens stay in the
	 * main process.
	 */
	slackConnectStart(repository: string, bot: string, config?: SlackConfigTokens): Promise<SlackConnectStartResult>;
	/**
	 * Connect Slack, last step: check the Bot User OAuth Token and the
	 * app-level token belong to the app made for the bot, write its `app` and
	 * the owner's member ID into the bot file's `slack` block (every other
	 * byte kept, read again by Timber, put back when Timber cannot read it),
	 * approve the new digest when the old one was approved, and keep the
	 * tokens. A message never holds a token.
	 */
	slackConnectFinish(repository: string, bot: string, botToken: string, appToken: string): Promise<SlackConnectFinishResult>;
	/** Forget a bot's Slack tokens on this machine, keeping its app for the next Connect; with the tokens gone already, forget the app too. Deleting the app is left to the person, in Slack. */
	slackDisconnect(repository: string, bot: string): Promise<SlackDisconnectResult>;
	/**
	 * A bot's Slack state on this machine, from the tokens held here and the
	 * file's `slack.app` and `slack.owner` as listed (null when unknown). The
	 * owner's display name only for a bot connected here: a teammate's
	 * machine has no token to read it with.
	 */
	slackState(repository: string, bot: string, app: string | null, owner: string | null, watch?: boolean): Promise<SlackState>;
	/**
	 * The people of a bot's Slack workspace, for the Callers picker (issue
	 * 672): read with the bot's own token, so only for a bot connected on this
	 * machine. Deleted members, bots, and Slackbot are left out; at most 2,000
	 * are read, and `cut` says there were more.
	 */
	slackMembers(repository: string, bot: string): Promise<SlackMembersResult>;
	/**
	 * Add member IDs to the callers of the bot file's `slack` block (every
	 * other byte kept, read again by Timber, put back when Timber cannot read
	 * it), approving the new digest when the old one was approved, as Connect
	 * Slack's finish does. Only for a bot connected on this machine, whose
	 * owner the person is. The file is left for the owner to commit.
	 */
	slackAddCallers(repository: string, bot: string, members: readonly string[]): Promise<SlackAddCallersResult>;
	/**
	 * Issue mode (issue 673): post a line in a Slack thread as a bot, through
	 * the same thread limit as every reply. Only a thread a call was handed
	 * on for since the app started, or one a saved item holds; any other is
	 * `failed` and nothing is posted.
	 */
	slackReply(repository: string, bot: string, thread: { channel: string; threadTs: string }, text: string): Promise<SlackReplyResult>;
	/** The issues Slack calls made in a repository on this machine, with their threads, oldest first: the queue and what each has said. */
	slackItems(repository: string): Promise<SlackItem[]>;
	/** Keep one, replacing the item for the same bot and issue. Refused for a thread no call was handed on for and no item holds. */
	putSlackItem(repository: string, item: SlackItem): Promise<BotSettingResult>;
	/** Let one bot's issue go. */
	removeSlackItem(repository: string, bot: string, key: string): Promise<BotSettingResult>;
	/**
	 * Open a worktree of a repository in the list in the editor from the
	 * preferences. A window editor is started detached so it outlives the
	 * app. An editor that runs in a terminal starts in a new session of the
	 * worktree (kind "editor", named after its executable, 80 by 24 until the
	 * pane resizes it), and the answer carries that session. Each press starts
	 * another. The command comes only from the saved setting, with the
	 * worktree's path, or the file's when the request names one, as one argument (`editorCommand` in ./editor.ts).
	 * Nothing else ever starts an editor: New and Open pass `--no-editor` to
	 * Timber.
	 */
	openInEditor(request: OpenInEditorRequest): Promise<OpenInEditorResult>;
	/**
	 * Show a worktree's folder in the system's file manager (issue 336): Files
	 * or whatever `xdg-open` opens folders with on Linux, Finder on macOS, and
	 * Explorer on Windows. Only a worktree Timber lists, in a repository in the
	 * list, whose folder is there. The opener runs as an executable with the
	 * folder as one argument, never through a shell, and is not waited for.
	 */
	showInFileManager(request: ShowInFileManagerRequest): Promise<ShowInFileManagerResult>;
	/**
	 * The changed files of a worktree of a repository in the list. Compared
	 * with the base: every change since `git merge-base <base> HEAD`,
	 * committed or not, with conflicts and untracked files apart, where the
	 * base is the one Timber saved for the worktree. Uncommitted, or when the
	 * base cannot be used: as `git status` lists them, staged and unstaged
	 * apart. Every untracked file is listed on its own. The answer says which
	 * comparison the files come from, and whether the base can be used or
	 * why not. Read-only and safe to call again.
	 */
	readFileChanges(request: FileChangesRequest): Promise<FileChangesResult>;
	/**
	 * Which files worktrees of a repository in the list both change (issue
	 * 1234), committed since each one's saved base or not, untracked files
	 * too, for each pair of them that shares one. A worktree with no base to
	 * compare with counts its uncommitted changes only. One that Timber does
	 * not list is left out, and one Git could not say about is named in
	 * `unread`. Read-only and safe to call again.
	 */
	readFileOverlaps(request: FileOverlapsRequest): Promise<FileOverlapsResult>;
	/**
	 * The diff of one file from `readFileChanges`, in the same comparison:
	 * `git diff <branch point>` for a change since the base, `git diff
	 * --cached` for a staged change, `git diff` for an unstaged one, and the
	 * whole file as added for an untracked one. With `withUnstaged`, a staged
	 * file that also has unstaged edits comes as one diff, from the last
	 * commit to the file on disk, with the lines that are not staged
	 * (`notStaged`). A binary file or a very large
	 * diff comes without its text. Read-only and safe to call again.
	 */
	readFileDiff(request: FileDiffRequest): Promise<FileDiffResult>;
	/**
	 * One side of a changed picture, for its diff: the version that diff
	 * compares, so an unstaged change is the index and the disk, a staged one
	 * the last commit and the index, and a change since the base the branch
	 * point and the disk. Only a file that `readFileChanges` lists now.
	 * `withUnstaged` is ignored. A picture over `MAX_IMAGE_BYTES` comes without
	 * its bytes, and a side that is no picture, or an SVG, without its
	 * contents. Read-only and safe to call again.
	 */
	readFileImage(request: FileImageRequest): Promise<DiffImageResult>;
	/**
	 * The text on disk of one file from `readFileChanges`, for the unchanged
	 * lines its diff leaves out. Only a file Git lists as changed now, in the
	 * area asked, whose diff's new side is the file on disk: never an
	 * unchanged, untracked, deleted, or conflicted file, and never a link.
	 * The phone asks this and not `readWorktreeFile`, so a paired phone
	 * cannot read the rest of the worktree. Read-only and safe to call again.
	 */
	readChangedFile(request: FileDiffRequest): Promise<ChangedFileTextResult>;
	/**
	 * One page of a worktree's history, for the Changes view's graph (issue
	 * 836): `HISTORY_PAGE` commits with their parents, author, time, subject,
	 * and refs, from HEAD, from every branch, remote branch, tag, and worktree,
	 * or from one local branch. The first page answers the commits it started
	 * from, and a later page given them goes on from the same history. A new
	 * read of the same worktree stops the one before, which answers
	 * `stopped`. Writes nothing; Git runs without optional locks. Safe to call
	 * again.
	 */
	readCommitHistory(request: CommitHistoryRequest): Promise<CommitHistoryResult>;
	/**
	 * The whole message and the changed files of one commit of a listed
	 * worktree's repository, against its first parent, with their lines added
	 * and removed. Named only by its full hash. Writes nothing. Safe to call
	 * again.
	 */
	readCommitFiles(request: CommitFilesRequest): Promise<CommitFilesResult>;
	/**
	 * One file's diff in a commit, against its first parent, for a commit's
	 * diff tab. A binary file or a very large diff comes without its text, as
	 * `readFileDiff` does. Writes nothing. Safe to call again.
	 */
	readCommitFileDiff(request: CommitFileDiffRequest): Promise<CommitFileDiffResult>;
	/**
	 * One side of a picture a commit changed, against its first parent, under
	 * the rules of `readFileImage`. Only a file of that commit's changes.
	 * Writes nothing. Safe to call again.
	 */
	readCommitImage(request: CommitImageRequest): Promise<DiffImageResult>;
	/**
	 * What the Changes view's Branches section shows (issue 836): every local
	 * branch with how it stands against its upstream and its commit's time.
	 * Writes nothing. Safe to call again.
	 */
	readLocalBranches(request: RepositoryFactsRequest): Promise<LocalBranchesResult>;
	/** What the Changes view's Stashes section shows: the stashes, newest first. Writes nothing. Safe to call again. */
	readStashes(request: RepositoryFactsRequest): Promise<StashesResult>;
	/**
	 * What the Changes view's Repository section shows: the branch, tag, and
	 * size counts, and the time of the last fetch. The remotes come from
	 * `readRemoteBranches`. Writes nothing. Safe to call again.
	 */
	readRepositoryCounts(request: RepositoryFactsRequest): Promise<RepositoryCountsResult>;
	/**
	 * Stage files of the Uncommitted list: `git add -- <paths>`, which for a
	 * conflicted file marks it resolved. Only files listed now as unstaged,
	 * untracked, or conflicted: the main process reads the status again and
	 * takes every path from it, never from the request, and refuses a file
	 * that is not there. `shown` must be the command `indexCommand` in
	 * ./index-writes.ts gives for the same files, as the window showed it, or
	 * nothing runs. Writes only the index, never a ref, a commit, or a file on
	 * disk. Runs once and is never retried; when Git fails, as when another
	 * Git holds `index.lock`, nothing changed and the answer has Git's
	 * message. Read the changes again after every outcome.
	 */
	stageFiles(request: IndexWriteRequest): Promise<IndexWriteResult>;
	/**
	 * Unstage files listed now as staged, as `stageFiles` stages them: `git
	 * restore --staged -- <paths>`, with a rename's old path too, or `git rm
	 * --cached -f -- <paths>` before the first commit, which leaves the files
	 * on disk as untracked.
	 */
	unstageFiles(request: IndexWriteRequest): Promise<IndexWriteResult>;
	/**
	 * Discard the changes of files of one group of the Uncommitted list, with
	 * the command `discardCommand` in ./discard-files.ts gives: `git restore
	 * --worktree` for unstaged files, `git restore --staged --worktree
	 * --source=HEAD` for staged ones (never before the first commit), and `git
	 * clean -f` for untracked ones, which deletes only those files, never a
	 * folder or an ignored file. Conflicted files cannot be discarded. As
	 * `stageFiles`, the main process reads the status again, takes every path
	 * from it, refuses a file not listed now in a group that can be
	 * discarded, and runs nothing unless `shown` is the command. Writes only
	 * the files named, on disk and in the index, never a ref or a commit, and
	 * cannot be undone: the window asks first. Read the changes again after
	 * every outcome.
	 */
	discardFiles(request: DiscardRequest): Promise<DiscardResult>;
	/**
	 * Stash files of the Uncommitted list, as `planStash` in ./stash-files.ts
	 * says: a new stash of the picked files, staged, unstaged, and untracked,
	 * saved with `git stash store`, then the files put back. A path goes
	 * whole, so both groups of a file go. No other file changes, on disk or in
	 * the index, and no other file is in the stash. Nothing runs during a
	 * conflict or before the first commit, or unless `shown` is the commands.
	 * `saved-not-cleared` says the stash was, or may have been, saved. Read
	 * the changes and the stashes again after every outcome but `refused`.
	 */
	stashFiles(request: StashRequest): Promise<StashResult>;
	/**
	 * Pop, Apply, or Drop one stash, as ./stash-actions.ts says. It runs only
	 * while `stash@{index}` is still `hash`, and only when `shown` is the
	 * commands. Apply and Pop change the worktree's files; Pop drops the stash
	 * only once everything came back. Read the changes and the stashes again
	 * after every outcome.
	 */
	stashAction(request: StashActionRequest): Promise<StashActionResult>;
	/**
	 * Commit what is staged in a worktree, on its current branch: `git commit
	 * -F -` with `message` on standard input, so no editor opens. Never `-a`,
	 * `--amend`, or `--no-verify`: only what is staged, as a new commit, with
	 * the person's hooks and signing as in a terminal, in their environment.
	 * The main process reads Git again and refuses, running nothing, while a
	 * merge, rebase, cherry-pick, or revert is in progress, on a detached
	 * HEAD, with nothing staged, or with an empty message (`commitBlocker` in
	 * ./commit-staged.ts), and when `shown` is not `COMMIT_ARGUMENTS`. A
	 * commit is made when HEAD moved; otherwise, as when a hook fails, the
	 * answer has what Git and the hooks printed and nothing changed. Runs once
	 * and is never retried. Read the changes and the repository again after
	 * every outcome.
	 */
	commitStaged(request: CommitRequest): Promise<CommitResult>;
	/**
	 * Resolve one conflicted file with one side of it, with the commands
	 * `resolveCommands` in ./conflicts.ts gives: `git checkout --ours` (or
	 * `--theirs`) and `git add`, or `git rm` for a side that deleted the file.
	 * It replaces what the file holds on disk, edits made by hand included, and
	 * marks it resolved. The main process reads the status again and refuses,
	 * running nothing, when the file is no longer in conflict, when it or the
	 * conflict changed since `version`, for a submodule, and when `shown` is
	 * not the commands. When the second command fails the file is still in
	 * conflict, so it can be asked again with the version it has then. Runs once and is never retried. Read
	 * the changes again after every outcome.
	 */
	resolveConflict(request: ResolveConflictRequest): Promise<ResolveConflictResult>;
	/**
	 * Continue or abort the merge, rebase, cherry-pick, or revert in progress
	 * in a worktree: `git rebase --continue`, `git rebase --abort`, and so on,
	 * with the person's hooks and signing as in a terminal and with no editor,
	 * so each commit keeps its message, except lines that start with `#`,
	 * which Git takes as comments. Timber has no command for it and
	 * leaves a paused rebase to Git. The main process reads Git again and
	 * refuses, running nothing, when `operation` is not the one in progress,
	 * when `shown` is not `finishArguments`, and, to continue, while a file is
	 * in conflict. A rebase can stop again at a later commit. Runs once and is
	 * never retried. Read the changes and the repository again after every
	 * outcome.
	 */
	finishOperation(request: FinishOperationRequest): Promise<FinishOperationResult>;
	/**
	 * Have an agent saved in Settings write a commit message from the staged
	 * diff, or a pull request's title and description from the branch's
	 * commits and its diff with the base (./generate-text.ts). It runs once,
	 * without a session, under the person's own login, in an empty folder,
	 * with its tools switched off as far as it lets the app and the diff on
	 * standard input. Which agent is the main process's to say, from the saved
	 * settings: nothing runs unless `shown` is its command. Commits, pushes,
	 * and opens nothing, and changes nothing in the worktree: what changed
	 * meanwhile, by whatever did it, is named in `changed`. Refuses when there
	 * is nothing to describe, and while a merge or rebase is in progress for
	 * a commit. Never retried, and stopped after five minutes. The diff and
	 * the text are private: never log them.
	 */
	generateText(request: GenerateTextRequest): Promise<GenerateTextResult>;
	/** Stop a `generateText` by the request's id, which then answers "stopped". False when no such run is under way. */
	stopGenerating(id: string): Promise<boolean>;
	/**
	 * One file of a worktree of a repository in the list, for a file tab. The path is relative to the worktree, and neither it nor a
	 * link it is may lead outside the worktree: a link that does is answered
	 * "outside" with its real target, which `readFileOutside` may read. Only a
	 * plain file is read, up to `MAX_FILE_BYTES`; a larger or binary file
	 * comes without its text. Writes nothing and runs no Git. Safe to call
	 * again.
	 */
	readWorktreeFile(request: WorktreeFileRequest): Promise<WorktreeFileResult>;
	/**
	 * A file anywhere on disk, by its complete path, for a file tab to show
	 * read-only, as an agent's notes or a link's target outside the worktree.
	 * A path that is not complete is refused. The same limits as
	 * `readWorktreeFile`: only a plain file, opened without blocking, up to
	 * `MAX_FILE_BYTES`; a larger or binary file comes without its text.
	 * Writes nothing and runs no Git. Safe to call again. There is no way to
	 * save such a file here.
	 */
	readFileOutside(request: OutsideFileRequest): Promise<WorktreeFileResult>;
	/**
	 * A short text that changes when the file a `readWorktreeFile` or
	 * `readFileOutside` request names changes on disk, so a file tab can
	 * keep up with the open file without reading it again and again: its
	 * device, inode, size, and modification and change times, or what kind
	 * of refusal it would get ("missing", "not-a-file", "outside" with the
	 * real target, "failed"). It runs often, so it does not ask Timber or
	 * Git and reads no bytes of the file; the read that follows a new stamp
	 * still goes through every check of `readWorktreeFile`. Opaque: never
	 * shown, never logged. Writes nothing. Safe to call again.
	 */
	readFileStamp(request: WorktreeFileRequest | OutsideFileRequest): Promise<string>;
	/**
	 * A picture for a file tab: the file a `readWorktreeFile` or
	 * `readFileOutside` request names, read whole when its opening bytes are
	 * a PNG, JPEG, GIF, WebP, BMP, or SVG image (`imageTypeOf` in
	 * ./image-files.ts), whatever its name. Under every rule of those reads:
	 * a worktree file only in a listed worktree, never through a link that
	 * leads out, a file outside only by its complete path, only a plain file,
	 * opened without blocking. Answers `content` of kind "image" with the
	 * bytes in base64, or without them over `MAX_IMAGE_BYTES`; a file that is
	 * no image (any more) is answered as the text read answers it. Writes
	 * nothing and runs no Git. Safe to call again.
	 */
	readImageFile(request: WorktreeFileRequest | OutsideFileRequest): Promise<WorktreeFileResult>;
	/**
	 * Save new text into one file of a worktree, from a file tab's edit
	 * mode, under the same rules as `readWorktreeFile`: only a plain file
	 * that is there already, inside the worktree, links included. Writes only
	 * that file, in place, keeping a byte order mark it starts with, and
	 * never creates one. When `expected` is given and the file holds other
	 * text now, nothing is written and the answer is "changed". Runs no Git.
	 */
	writeWorktreeFile(request: WorktreeFileWriteRequest): Promise<WorktreeFileWriteResult>;
	/**
	 * Make one new, empty file in a worktree, from the Files panel's New file
	 * box, with any folders missing on the way, under the same rules as
	 * `writeWorktreeFile`: only inside a listed worktree, never through a link
	 * that leads out, and never in `.git`. The name must pass
	 * `newFilePathProblem` (./new-file.ts). It never writes over anything: when
	 * a file, folder, or link of that name is there, nothing is made and the
	 * answer is "exists". Every refusal leaves the disk as it was. Runs no Git.
	 */
	createWorktreeFile(request: WorktreeFileCreateRequest): Promise<WorktreeFileCreateResult>;
	/**
	 * The entries of one folder of a worktree of a repository in the list,
	 * for the file explorer: folders first, `.git` left out, each marked when
	 * Git ignores it, and ignored ones only when asked. Neither the folder
	 * nor a link on the way may lead outside the worktree, and a link is
	 * listed as a link, never followed. At most `MAX_FOLDER_ENTRIES`, with how
	 * many more there are. Writes nothing; Git runs only as `git
	 * check-ignore`, without optional locks. Safe to call again.
	 */
	listWorktreeFolder(request: WorktreeFolderRequest): Promise<WorktreeFolderResult>;
	/**
	 * Every file of a worktree of a repository in the list, for quick open:
	 * the tracked files still on disk and the untracked ones Git does not
	 * ignore, then, when asked, the ignored ones, marked. Submodules and
	 * nested repositories are left out. At most `MAX_QUICK_OPEN_FILES`, the
	 * ignored ones dropped first, and `complete` false when any were left
	 * out. Writes nothing; Git runs only as `git ls-files`, without optional
	 * locks. Safe to call again.
	 */
	listWorktreeFiles(request: WorktreeFilesRequest): Promise<WorktreeFilesResult>;
	/**
	 * The lines of a worktree's files that hold a text, for the search in
	 * files box: literal text, case ignored unless it has a capital letter,
	 * binary files and files Git ignores skipped. At most
	 * `MAX_TEXT_MATCHES` lines within `TEXT_SEARCH_MILLISECONDS`, with
	 * which limit cut the answer short. One search runs at a time: a new
	 * one stops the one before, which answers `stopped`. Writes nothing; Git
	 * runs only as `git grep`, without optional locks. Safe to call again.
	 */
	searchWorktreeText(request: WorktreeTextSearchRequest): Promise<WorktreeTextSearchResult>;
	/**
	 * Replace listed matches of a search made with `each` in files of a
	 * worktree, for the side panel's Search view. A file that holds anything
	 * other than what that search read, is a link, or cannot be saved here is
	 * left alone and named in `skipped`. Line endings and a byte order mark
	 * are kept. Only files are written: Git is not run. Not safe to call
	 * again after no answer: some files may have been written.
	 */
	replaceWorktreeText(request: WorktreeTextReplaceRequest): Promise<WorktreeTextReplaceResult>;
	/**
	 * Who last changed one line of a file, and in which commit, for the text
	 * editor's status line. `text` is what the editor shows now, so unsaved
	 * edits never move the answer to another line. The same worktree and path
	 * checks as `readWorktreeFile`. A new request for a file stops the one
	 * before for it, which answers `stopped`. A file Git does not track, a
	 * refusal, a failure, and a run past `LINE_BLAME_MILLISECONDS` are all
	 * `unknown`, and show as nothing. Writes nothing; Git runs only as `git
	 * blame`, without optional locks. Safe to call again.
	 */
	blameLine(request: LineBlameRequest): Promise<LineBlameResult>;
	/** Stop the search in files still running, if any; it answers `stopped`. Nothing comes back. */
	stopWorktreeTextSearch(): void;
	/**
	 * The folders of a worktree the file explorer shows, whenever they
	 * change; null when it shows none. The machine watches each of them,
	 * never what is below, at most `MAX_WATCHED_FOLDERS`, and reports a
	 * change in one through `onWorktreeFolderChanged` once its events settle.
	 * Nothing comes back. Safe to call with the same folders again.
	 */
	watchWorktreeFolders(folders: WorktreeFolderWatch | null): void;
	/**
	 * The files of the file tabs in sight, whenever they change, with the
	 * window's number for this ask; no files when none shows, or the window is
	 * hidden. The machine watches the folder of each (and checks it on disk,
	 * every 2 s while uncovered or every 30 s while covered), and sends
	 * `onShownFileNews` when a file changed (issues 923, 1016, and 1041).
	 * Reads no file and runs no Git. Nothing comes back.
	 */
	watchShownFiles(watch: ShownFileWatch): void;
	/**
	 * How many files the window holds unsaved edits of, counted with the
	 * Review tab's text typed and not saved and its decisions still being
	 * saved (issue 951). While there are any, quitting or closing the window
	 * asks first, as while sessions run (see `onQuitRequested`). `worktrees`
	 * are the folders of the worktrees that hold them: a pick a phone asked
	 * for does not run while it would remove or move one (issue 920). A page
	 * calls it as it starts, before `windowReady`, so what the page before a
	 * reload said is forgotten. Safe to call with the same answer again.
	 */
	reportUnsavedFiles(count: number, worktrees: readonly string[]): void;

	/**
	 * Every worktree the window removes or has waiting, each time that changes
	 * (issue 1346), so no phone removes one of them and none counts it. The
	 * window calls it as it starts too, before `windowReady`, so what the page
	 * before a reload said does not stay.
	 */
	reportRemovals(rows: readonly RemovalRow[]): void;
	/**
	 * The ports a worktree of a repository in the list has open: what the
	 * running containers of its Compose project publish (`docker ps` and
	 * `docker inspect`), what its sessions' processes listen on (the Linux
	 * process table), and every host port more than one folder claims.
	 * Read-only. Nothing is read while the window is hidden (`attend`), and a
	 * worktree at most once in `PORTS_GAP_MILLISECONDS`: a request sooner
	 * gets the last answer (see ./ports.ts).
	 */
	readPorts(request: PortsRequest): Promise<PortsResult>;
	/**
	 * Every Docker container of a repository's worktrees, running or not, and
	 * the machine's stray ones, which are in no worktree of any repository in
	 * the list (see ./containers.ts), or why Docker could not be asked.
	 * Read-only, and never a container's environment. Nothing is read for the
	 * window while it is hidden (`attend`); a phone's read is (issue 1621), and
	 * has `desktop` besides. A repository is read at most once in
	 * `PORTS_GAP_MILLISECONDS`: a request sooner gets the last answer.
	 */
	readContainers(request: ContainersRequest): Promise<ContainersResult>;
	/**
	 * Start, stop, restart, or remove containers the repository's last
	 * `readContainers` listed, by their ids, with one Docker command
	 * (`describeContainerCommand` in ./containers.ts), which the interface
	 * shows first. Refused, with nothing done, when it did not list one of them.
	 * One that fails does not keep Docker from the others. Never forced, so a
	 * running container is not removed, and volumes are never removed. The next
	 * `readContainers` and `readPorts` ask Docker anew.
	 */
	actOnContainers(request: ContainersActionRequest): Promise<ContainersActionResult>;
	/**
	 * The chops a repository in the list offers, the same in every one of its
	 * worktrees: the person's saved chops merged with `.timber/chops.json` in
	 * the repository's main checkout (its primary checkout), as `mergeChops`
	 * in ./chops.ts merges them, with the file's chops that a personal one
	 * overrides, which of the file's chops still ask before their first run,
	 * and how the file stood. A branch's change to the file shows
	 * once it reaches the main checkout. The file is read anew on every call,
	 * never cached. Nothing is written, and a missing `.timber` folder is not
	 * created. Read-only and safe to call again.
	 */
	listChops(request: ChopsRequest): Promise<ChopList>;
	/**
	 * What the settings say about the chops of a repository in the list:
	 * whether chops are in use, the person's order and favorites, and the
	 * default agent's name, looked for now. Null for a repository not in the
	 * list. Nothing starts and no command leaves. The phone reads this instead
	 * of the whole preferences, so it lists the chops as the panel does.
	 */
	readChopOptions(repository: string): Promise<ChopOptions | null>;
	/**
	 * Run a chop in a worktree of a repository in the list. A command chop:
	 * the person's shell starts there as a new session named after the chop
	 * (never after the branch), and the chop's text is typed into it and
	 * run. The shell stays when the command ends, so its output can be read
	 * and the command run again. A prompt chop: with `session`, the text
	 * goes at once to that running agent session of the worktree, as one
	 * paste and then Enter, and the answer is `sent`; without it, the chop's
	 * agent, or the default agent (the one the repository names, or the first
	 * saved agent found: `defaultAgent` in ./agent-lookup.ts), starts as a new session with nothing
	 * added to its command line, and gets the text once it is ready
	 * (`TerminalSession.prompt` says how that stands, see
	 * ./agent-prompt.ts). A chop that names an agent gets that one, found or
	 * not. A chop that names an agent not saved, or one that names none
	 * with no agent saved, none found, or the repository's default not
	 * found, starts nothing (`not-configured`). The text comes from
	 * the chop list as the machine reads it for this call, once, unless the
	 * request carries `text`, the person's edit for this one run, which is
	 * typed or sent in its place (`textToRun` refuses one that is blank or
	 * too long). Approval is always of the listed text. A chop
	 * from the repository's file runs only when its text was approved for
	 * this repository (`isChopApproved` in ./chops.ts); otherwise nothing
	 * starts and the answer is `needs-approval` with the exact text. A
	 * request whose `approve` is that exact text approves it, keeps the
	 * approval app-side, and runs it. Personal chops run straight away. Once
	 * the chop started (`opened` or `sent`), its sound, read with it from the
	 * saved preferences (./chop-sounds.ts), plays through the alerts' player,
	 * unless `playChopSounds` is off. Not safe to call again blindly: each
	 * call starts a session or sends the prompt again.
	 */
	runChop(request: RunChopRequest): Promise<RunChopResult>;
	/**
	 * Every terminal session the machine holds, running or exited. Sessions
	 * outlive the window's view of them: one keeps running while another
	 * worktree is selected, and after the interface reloads.
	 */
	listTerminals(): Promise<TerminalSession[]>;
	/**
	 * The sessions that were open when the app last quit, by worktree, for
	 * showing them again as sleeping chips. Answered once per run: null after
	 * that, and when there are none, but once more after
	 * `onSavedSessionsHandedOver`. Each starts with `openTerminal` when its
	 * chip is shown, which is where every check is made.
	 */
	takeSavedSessions(): Promise<SavedSessions | null>;
	/**
	 * Whether another running copy of the app owns the saved sessions (issue
	 * 903), as the dev channel beside the installed app does, or the old
	 * build an installer left running: then this copy opens none of them and
	 * saves none until that copy quits, and the window says so.
	 */
	savedSessionsElsewhere(): Promise<boolean>;
	/**
	 * The saved worktrees of `takeSavedSessions` that the window found gone
	 * from the list, so the saves drop them. A saved session that was not
	 * opened again in this run for any other reason is kept for the next
	 * launch.
	 */
	forgetSavedSessions(worktrees: string[]): Promise<void>;
	/**
	 * The person closed a sleeping chip: the saved session with this tag is
	 * forgotten, so the save at quit no longer carries it. A saved session
	 * that never started in this run is otherwise carried, with no miss.
	 */
	dropSavedSession(tag: RestoreTag): Promise<void>;
	/**
	 * Why each of these sessions could not be put to sleep now, or null for
	 * one that could (issue 533), so Sleep and Snooze are off with the reason
	 * before they are chosen. Read-only.
	 */
	sleepable(sessions: string[]): Promise<Record<string, string | null>>;
	/**
	 * Put sessions to sleep, and with `snooze` their worktree too (issue
	 * 533): each one that can come back whole is kept as a saved session
	 * marked asleep, told through `onSessionsSlept`, and then closed as
	 * `closeTerminal` closes it. Its sleeping chip starts it again with
	 * `openTerminal` and its tag. One that cannot is kept running, with the
	 * reason; with `snooze`, none sleeps unless all can.
	 */
	sleepSessions(request: SleepRequest): Promise<SleepOutcome[]>;
	/**
	 * The worktrees (`Worktree.id`) where an agent sleeps: each with a saved
	 * session, not started again yet, of an agent from Settings or of one
	 * typed into a Terminal chip (issue 920). The window knows its own
	 * sleeping chips; this is for a phone, which shows an arena's attempt as
	 * asleep as the dashboard does. Read-only.
	 */
	listSleepingAgents(): Promise<string[]>;
	/**
	 * The sessions that sleep in a listed worktree, each with the desktop's
	 * words and the command line that would run (issue 1164). A phone lists
	 * them, and the window shows its sleeping chips' commands from it (issue
	 * 1221). Read-only.
	 */
	listSleepingSessions(request: SleepingSessionsRequest): Promise<SleepingSession[]>;
	/** The worktrees where any session sleeps, agent, terminal, or multiplexer, with whether each is snoozed (issue 1221), for a phone's list. Read-only. */
	listSleepingWorktrees(): Promise<SleepingWorktree[]>;
	/**
	 * Every saved session not started again yet (issue 1221), so the window can
	 * show a chip for each: after a reload, and once a repository or folder that
	 * could not be read at launch is listed. Window only. Read-only.
	 */
	readSleepingSaved(): Promise<AsleepWorktree[]>;
	/**
	 * Start a sleeping session as `listSleepingSessions` showed it, with the
	 * request its chip's Start sends. Refused, with nothing started, once it
	 * or its command is another. One that runs already is answered as it is.
	 */
	wakeSession(request: WakeSessionRequest): Promise<OpenTerminalResult>;
	/** Snooze a worktree, or wake it, for the save at quit. Starts and closes nothing. */
	setSnoozed(worktree: string, snoozed: boolean): Promise<void>;
	/**
	 * The pane layout of a worktree's Workspace (`Worktree.id`), for the
	 * saves of the sessions (issue 840), or null when it has none: each tab a
	 * running session by its id, a sleeping chip by its saved index, or a
	 * kept file or diff tab by what it shows (issue 909; see
	 * src/shared/saved-panes.ts). Preview tabs are left out. Starts and
	 * closes nothing.
	 */
	reportPanes(worktree: string, panes: SavedPanes<PaneRef> | null): Promise<void>;
	/**
	 * The worktree `from` (`Worktree.id`) is now `to`, as after an arena's
	 * winner took its name and Timber moved its folder (issue 530): its
	 * sleeping and saved sessions go with it, each with the same index, so a
	 * sleeping chip's tag names `to` from now on. False, and nothing moves,
	 * when `to` already has some. Starts and closes nothing.
	 */
	moveSavedSessions(from: string, to: string): Promise<boolean>;
	/**
	 * Start the person's shell in a worktree of a repository in the list, as
	 * a new session beside any it has. Each call starts one. `cols` and
	 * `rows` are the pane's size. With `agent`, the agent of that name from
	 * the saved preferences starts instead, its command taken from there only
	 * (`agentCommand` in ./agent.ts). An agent that is not saved, or whose
	 * executable is not found, starts nothing and keeps no session. With
	 * `workflowAgent`, the agent of that named workflow starts instead, its
	 * command read again from Timber through the same read as
	 * `listWorkflows`, never taken from the request. A workflow that turns
	 * the agent off now starts nothing. Otherwise, unless Timber reports a
	 * command, the saved agent the request names with it starts; with none
	 * named, a workflow that is gone, cannot be read, or sets no agent starts
	 * nothing. With `override`, the saved agent it names starts, and the
	 * workflow is not read: the person picked it in place of the workflow's
	 * agent (issue 769). Without
	 * `override`, a `prompt` takes the place of the prompt among the
	 * workflow's arguments, empty taking it out (issue 1202). Nothing
	 * else starts an agent: Timber's New and Open never do. With
	 * `multiplexer`, the multiplexer of that name from the saved preferences
	 * starts the same way, with `{session}` in its command replaced by the
	 * worktree's session name (`multiplexerSessionName` in ./multiplexer.ts),
	 * as a session of kind "multiplexer". With
	 * `timberWorktreeSetup`, the worktree's setup scripts run with
	 * `timber open --setup` instead (`worktreeSetupArguments` in
	 * ./worktree-commands.ts), with the Timber that was found, and nothing
	 * starts while Timber is not ready. When setup ends by itself, the
	 * session goes on as the person's shell in the worktree, with how setup
	 * ended in `endedSetup` (issue 885). With
	 * `arenaAttempt`, the attempt's agent starts with exactly the program,
	 * folder, and environment `timber __app-arena launch` gives for it, in
	 * the attempt's own worktree, and nothing starts for a manual attempt.
	 * With `resume`, an agent goes back to that conversation of its own when
	 * it can and it is still there, and otherwise starts fresh and says so in
	 * its terminal; only a UUID is read. With `name`, the session gets that
	 * name, cleaned, in place of the default. With `restore`, the session is
	 * the saved one at that worktree id and index, so the save at quit does
	 * not keep that saved one as well. All three are for opening a saved
	 * session again (see `takeSavedSessions`). With `review`, the saved agent
	 * starts as usual, with nothing of the review on its command line, and the review
	 * is pasted into its input once it is ready, as a prompt chop's prompt
	 * would be sent (./agent-prompt.ts), but with no Enter; the session's
	 * `prompt`, with `what: "review"`, says how that stands. Not safe to call
	 * again blindly: each call starts an agent and pastes the review again.
	 */
	openTerminal(request: OpenTerminalRequest): Promise<OpenTerminalResult>;
	/**
	 * Give a session another name, cleaned up as `cleanSessionName` does. The
	 * change is also heard through `onTerminalChanged`. Answers the session as
	 * it now is, or null when it is gone or the name has nothing in it.
	 */
	renameTerminal(id: string, name: string): Promise<TerminalSession | null>;
	/**
	 * The end of what a session printed, to draw it again, with the number of
	 * the last part it holds (see `onTerminalOutput`) and the size its pseudo
	 * terminal has now. Null for a session that is gone.
	 */
	readTerminal(id: string): Promise<TerminalReading | null>;
	/**
	 * Write what a session printed, and the sizes it had, to a file that can
	 * be played again (issue 900), only while the `recordTerminals` preference
	 * is on. The file is on this computer, for this user only.
	 */
	saveTerminalRecording(id: string): Promise<SaveRecordingResult>;
	/**
	 * Say that the window drew a session's parts up to and including `seq`, or
	 * will not draw them. The machine sends a session only so far ahead of
	 * this. Nothing comes back.
	 */
	drawnTerminal(id: string, seq: number): void;
	/**
	 * Answer the question an agent waits on with the one key that picks a choice, once (issue 1163). The key goes in
	 * only while the session is as it was seen (`whyNoAnswer` in ./terminal-answer.ts). For buttons that may be behind,
	 * on a phone or on a card of the Orchestration board (issue 1228); what is typed in a terminal goes through
	 * `writeTerminal`.
	 */
	answerTerminal(request: AnswerTerminalRequest): Promise<AnswerTerminalResult>;
	/** Pass what was typed or pasted on to a running session. Nothing comes back. */
	writeTerminal(id: string, data: string): void;
	/**
	 * Paste text into a running session, an agent's or a shell's, as a
	 * person's paste would arrive, without Enter, so the text waits in the
	 * program's input to be edited or sent. When the program asked for
	 * bracketed paste (mode 2004) the text goes as one bracketed paste
	 * (`bracketedPaste` in ./terminal.ts), so its line breaks stay part of
	 * it. When it did not, a text of one line is typed as it is, and a text
	 * with a line break is refused, since the break would act as Enter.
	 * Refused, and nothing written, when the text has a control or invisible
	 * character (`pasteProblem`), and `not-ready` while the session is an
	 * agent still waiting for the prompt chop or review it was started with
	 * (`TerminalSession.prompt` pending), since it may be on a first-run
	 * screen. Files are never touched: only the
	 * session's input is written. Not safe to call again blindly: each call
	 * pastes once more.
	 */
	pasteTerminal(id: string, text: string): Promise<PasteResult>;

	/**
	 * Send the repository's orchestrator a plan: ticked issues, a goal, or
	 * both (issue 1229). The text is composed here (`orchestratorPrompt`),
	 * the starting prompt first, and pasted into exactly the session named, a
	 * running agent of the primary checkout, with Enter. That session is then
	 * the orchestrator (`TerminalSession.orchestrator`). An agent typed into a
	 * terminal gets no Enter (`waitsForEnter`). Refused, and nothing written,
	 * while it asks something or still waits for its starting prompt, while
	 * another orchestrator runs there, or when its provider's rules bar it.
	 * An orchestrator that does not run is started with the plan instead
	 * (`openTerminal` with `orchestrator`). Not safe to call again blindly.
	 */
	planWithOrchestrator(request: PlanSessionRequest): Promise<PlanResult>;
	/**
	 * What starting a repository's orchestrator would start, and whether it
	 * sleeps (issue 1243, ./orchestrator-start.ts). The window decides this
	 * from what it holds; a phone asks. Null for a repository not in the list,
	 * and to a phone while Orchestration is off. Its command can hold tokens:
	 * it is never logged or kept. Read-only.
	 */
	readOrchestrator(repository: string): Promise<OrchestratorOffer | null>;
	/** Tell a running session the size of its pane. Nothing comes back. */
	resizeTerminal(id: string, cols: number, rows: number): void;
	/**
	 * End a session and forget it: a running process is hung up on, and killed
	 * if it does not end. Answers once it has ended. Safe to call again.
	 */
	closeTerminal(id: string): Promise<void>;
	/**
	 * The review link the operating system handed the app (a `timber://`
	 * link clicked on macOS, issue 676), once: the main process forgets it
	 * when it is taken. Null when none is waiting. Only a link
	 * `parseReviewLink` reads is kept; nothing it names runs before the
	 * person agrees in the "Open review link" dialog.
	 */
	takeReviewLink(): Promise<string | null>;
	/**
	 * Hear when the app was asked to quit, or its window to close, while
	 * terminals run. Nothing quits until `confirmQuit`. The listener gets how
	 * many sessions would end (`live`) and how many kept sessions would keep
	 * running in the background (`kept`, issue 171). The app asks only while
	 * some would end, or a file has unsaved edits; sessions that are all kept
	 * quit without a question. With no listener, nobody can be asked, and the
	 * app quits. Returns a function that stops listening.
	 */
	onQuitRequested(listener: (request: QuitRequest) => void): () => void;
	/**
	 * Hear a pick that a phone asked for (issue 920). The listener runs the
	 * window's own pick, `store.pickArena`, so the winner's sessions sleep,
	 * move, and start again as they do for a pick made here, and answers what
	 * it answers. Unlike a pick made here, it is refused while the window
	 * holds unsaved text the pick would lose, since nobody may be at the desk.
	 * With no listener the main process is told that nothing ran.
	 * Returns a function that stops listening.
	 */
	onPickAsked(listener: (request: PickArenaRequest) => Promise<PickArenaResult>): () => void;
	/**
	 * The person agreed to quit: the open sessions are saved, so they open
	 * again on the next launch, then the ones the app runs are ended, and the
	 * app quits. Kept sessions keep running unless `stopKept` is set, which
	 * ends them too.
	 */
	confirmQuit(options?: { stopKept?: boolean }): Promise<void>;
	/**
	 * Whether sessions can be kept running when the app quits here, and why
	 * not when they cannot, and how many sessions a session host of another
	 * version holds, which this version cannot attach to and Settings can stop.
	 */
	keptSessionsPlan(): Promise<KeptSessionsPlan>;
	/**
	 * End every session the session host holds, and the host, whatever
	 * version it is. Counts them. Failed with a reason when the host did not
	 * end them in time.
	 */
	stopKeptSessions(): Promise<StopKeptResult>;
	/** Put text on the system clipboard, for copying from a terminal. */
	writeClipboard(text: string): Promise<void>;
	/** The text on the system clipboard, for pasting into a terminal. Null when there is none. */
	readClipboard(): Promise<string | null>;
	/**
	 * Open a web link from a terminal in the person's browser. Only `http` and
	 * `https` links are opened. Answers whether it was handed on.
	 */
	openLink(url: string): Promise<boolean>;
	/**
	 * Whether this copy of the app can uninstall itself, and what that would
	 * do: the uninstaller's command, to show before it runs, and what it
	 * removes. Only an installed copy can. Read-only and safe to call again.
	 */
	uninstallPlan(): Promise<UninstallPlan>;
	/**
	 * Remove the app from this computer by running the uninstaller that the
	 * installer left beside it, with the command from `uninstallPlan`, and
	 * then quit, ending every terminal without asking again. With
	 * `forgetSettings` the app also deletes its own settings, once the
	 * uninstaller has finished. Repositories, worktrees, and Timber are never
	 * touched. Not safe to call again: after it worked there is no app.
	 */
	uninstall(request: UninstallRequest): Promise<UninstallResult>;
	/**
	 * Whether this copy of the app can restart itself, so that a saved
	 * preference read only at start is used (see `restartNeededFor` in
	 * ./preferences.ts). Read-only and safe to call again.
	 */
	restartPlan(): Promise<RestartPlan>;
	/**
	 * Quit, ending every terminal without asking again, and start the app
	 * again with the same arguments and environment once it is gone. The
	 * window asks first while terminals run. When it works, the answer may
	 * never arrive, because the app is gone.
	 */
	restart(): Promise<RestartResult>;
	/** Where turning speech into text on this computer stands (issue 922, see ./speech.ts). Read-only and safe to call again. */
	speechStatus(): Promise<SpeechStatus>;
	/**
	 * Download the speech model, only when the person asked: the switch must be
	 * on. It answers at once with where it stands; what follows arrives through
	 * `onSpeechChanged`. One already running is not started twice, and a
	 * failure is a state, never an error.
	 */
	downloadSpeechModel(): Promise<SpeechStatus>;
	/** Stop the download. A file that came whole stays for the next try; the one that was coming goes. */
	cancelSpeechDownload(): Promise<SpeechStatus>;
	/** Delete the speech model from the disk, on or off, and end the download or the clip that runs. */
	removeSpeechModel(): Promise<SpeechStatus>;
	/**
	 * Turn one recorded clip into words, on this computer: the audio is never
	 * sent anywhere, written to disk, or logged, and neither are the words.
	 * Only one runs at a time. While the service is off, the model is missing,
	 * or the engine fails, it fails with a reason a person can read.
	 */
	transcribeClip(request: TranscribeRequest): Promise<TranscribeResult>;
	/** Stop the clip of this id, whose `transcribeClip` then answers `cancelled`. Does nothing for one that is done. */
	cancelTranscription(id: string): Promise<void>;
	/** Where updating the app from its GitHub releases stands (see ./app-update.ts). Read-only and safe to call again. */
	appUpdate(): Promise<AppUpdateState>;
	/**
	 * Look for a newer release now, and download it when there is one. It
	 * answers at once with where updating stands; what follows arrives through
	 * `onAppUpdateChanged`. A look already running is not started twice. A
	 * failed look, for example offline, is a state, never an error.
	 */
	checkForAppUpdate(): Promise<AppUpdateState>;
	/**
	 * Restart into the downloaded update. While sessions run it does nothing
	 * and says so, unless `endSessions` says the person agreed; then which
	 * sessions run is saved, so they open again, and they end. When it works,
	 * the answer may never arrive, because the app is gone.
	 */
	installAppUpdate(request: AppUpdateInstallRequest): Promise<AppUpdateInstallResult>;
	/** Where the phone bridge stands: whether phones may connect, whether it runs, and where. Read-only and safe to call again. */
	phoneBridgeStatus(): Promise<PhoneBridgeStatus>;
	/**
	 * Let phones connect or not. It takes effect at once and is kept for the
	 * next start. Answers with the status after, whose `problem` says why it
	 * could not start, for example when the port is in use.
	 */
	setPhoneBridge(request: { enabled: boolean }): Promise<PhoneBridgeStatus>;
	/**
	 * Push the paired phones that turned notifications on, or stop, for one trigger: an agent needs the person (issue
	 * 460), an agent finished, or a terminal rang its bell (issue 825). Each is its own switch, kept for the next
	 * start, and works only while Let phones connect is on. Answers with the status after.
	 */
	setPhoneNotify(request: { trigger: PhoneTrigger; enabled: boolean }): Promise<PhoneBridgeStatus>;
	/**
	 * Let paired phones do one of the things they may not do until it is chosen (`PhonePermission`), or stop. Off at the
	 * start. The bridge refuses the calls that need it while it is off. Answers with the status after.
	 */
	setPhonePermission(request: { permission: PhonePermission; enabled: boolean }): Promise<PhoneBridgeStatus>;
	/** Send one test notification to a paired phone. Throws, in plain words, when that phone has not turned notifications on or the push service did not take it. */
	testPhoneNotify(request: { id: string }): Promise<void>;
	/**
	 * Make a one-time pairing link, shown as a QR code. It voids the one
	 * before, works once, and ends after ten minutes. Until `endPhoneOffer`,
	 * phones may also ask to be allowed (issue 1224), told by
	 * `onPhoneAsksChanged`. Throws when the bridge is not running.
	 *
	 * With `device: "computer"` the link is one for a computer (issue 1647): what
	 * uses it is listed as a computer, and nothing may ask to be allowed.
	 */
	newPhoneOffer(request?: { device?: DeviceKind }): Promise<PhoneOffer>;
	/** The Connect a phone or a computer dialog closed: the pairing link stops working, and every phone that asks is refused. */
	endPhoneOffer(): Promise<void>;
	/** Allow a phone that asks, which pairs it, or refuse it. Nothing is paired for it before. Throws when that request is gone or the pairing could not be saved. */
	answerPhoneAsk(request: { id: string; allow: boolean }): Promise<void>;
	/**
	 * How far this computer is with using Timber away from home, through
	 * Tailscale, and look for the https address again; a new one is told by
	 * `onPhoneStatusChanged`. Changes nothing of Tailscale's settings.
	 */
	checkPhoneAway(): Promise<PhoneAway>;
	/** The phones and computers paired with this desktop, and which are connected now. Read-only and safe to call again. */
	listPhones(): Promise<PairedPhone[]>;
	/** The problem reports paired phones sent (issue 1188), the newest first, each with the path of its file. Read-only and safe to call again. */
	listPhoneReports(): Promise<SavedPhoneReport[]>;
	/** Remove a phone or a computer: a connected one is told and let go at once, and it can pair again only with a new code. Answers with the phones left. */
	revokePhone(request: { id: string }): Promise<PairedPhone[]>;
	/**
	 * My computers (issue 1648, ./computers.ts): the other computers this one can reach, with their addresses and never a
	 * key, and why the list cannot be read now. Read-only and safe to call again. The window's alone, as the four below.
	 */
	listComputers(): Promise<ComputerList>;
	/**
	 * Pair with another computer by the link of its Connect a computer dialog, under `name`, or its own when that is
	 * empty. A link of a computer already in the list adds its address. Throws, in plain words, when nothing was added.
	 */
	addComputer(request: { link: string; name: string }): Promise<ComputerList>;
	renameComputer(request: { id: string; name: string }): Promise<ComputerList>;
	/** Forget a computer and its keys, on this computer only: it still lists this one until revoked there. */
	removeComputer(request: { id: string }): Promise<ComputerList>;
	/** Whether a computer can be reached now. Changes nothing on either computer. */
	checkComputer(request: { id: string }): Promise<ComputerReach>;
	/**
	 * What landing these local branches of a repository would do (issue 1537,
	 * ./landing.ts): which of them really conflict, the order with the fewest
	 * conflicts, which cannot take part and why, the landing branch's name, and
	 * the command that would make its worktree. Read-only: no file, index, or
	 * ref changes. `failed` for a repository not in the list, or when it cannot
	 * be read. Twenty branches take a few seconds.
	 */
	planLanding(request: LandingPlanRequest): Promise<LandingPlanAnswer>;
	/**
	 * The one landing of a repository, as it stands: its phase, the order, what
	 * landed and what was set aside, and every step so far. Null when there is
	 * none: never started, or forgotten.
	 * It is saved, so it is still there after a restart, `stopped` when the app
	 * closed on it. `onLandingChanged` tells the whole state again each time it
	 * changes.
	 */
	readLanding(repository: string): Promise<Landing | null>;
	/**
	 * Start what a plan showed: its branches at their commits, its main, its
	 * branch name, and its command, plus the check to run. Refused when main or
	 * a branch moved since, when the command differs from the one that would run
	 * now, and while the repository has a landing that is not opened or
	 * forgotten. Answers once it is under way; the rest is told by
	 * `onLandingChanged`: Timber makes the landing worktree, the branches are
	 * combined, and the check runs, down to `ready` or `failed`. The branches
	 * and their worktrees are never written. Not safe to call again blindly.
	 */
	startLanding(request: LandingStartRequest): Promise<LandingAnswer>;
	/**
	 * Stop, continue, start again, or forget the landing named by `id` (see
	 * `LandingChangeRequest.action`). Refused when that is not the repository's
	 * landing. `continue` answers `moved` when main or a branch is not where it
	 * was. `forget` answers `done` with a null landing.
	 */
	changeLanding(request: LandingChangeRequest): Promise<LandingAnswer>;
	/**
	 * The person approves the commit the check passed on: Timber opens one pull
	 * request from the landing branch to main, with the command shown first
	 * (`landingPullRequestCommand` in ./landing.ts). Only in `ready`, and
	 * refused when the landing had no check, as nothing was tested. `moved`
	 * when main or a branch is no longer where the check saw it: nothing was
	 * opened. A pull request Timber could not open leaves the landing `ready`,
	 * with the reason. Not safe to call again blindly.
	 */
	approveLanding(request: LandingApproveRequest): Promise<LandingAnswer>;
	/**
	 * One conflicted file the merge decided (issue 1538): what each side and the
	 * result changed since the base, read from Git now. Read-only. `failed` for
	 * a landing, branch, or file that is not there any more.
	 */
	readLandingMerge(request: LandingMergeRequest): Promise<LandingMergeAnswer>;
	/**
	 * A check command for a repository, as its files name one: its package.json
	 * test script, Cargo.toml, go.mod, and so on. Null when none does. Read-only,
	 * and nothing is run.
	 */
	suggestLandingCheck(repository: string): Promise<string | null>;
}
