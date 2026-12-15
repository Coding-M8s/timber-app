import { type AgentSkillAction, type AgentSkillResult, type AgentSkillView, agentSkillCommand } from "../../shared/agent-skill";
import { createReviewComments } from "./review-comments";
import { CONFLICTS_SEND_TEXT, type PastedWords, RESOLVE_ALREADY_RUNNING, backupNotMade, conflictsWords, describeBackupMade, describeBackupWarning } from "../rebase-format";
import { type AgentSetting, sameAgentSettings, samePlanLimits } from "../../shared/agent";
import type { AgentId } from "../../shared/agent-registry";
import { type AgentUsage, type AgentUsageKeys, USAGE_FLOOR_MILLISECONDS, type UsageResetOutcome } from "../../shared/agent-usage";
import { type StatusHookRequest, type StatusHookResult, hookedAgent } from "../../shared/status-hooks";
import { type MissingPick, defaultAgent, whyNoDefaultAgent } from "../../shared/agent-lookup";
import type { IssueSearchRequest, IssueSearchResult, SuggestedIssue } from "../../shared/issue-search";
import type { IssueDetailsResult } from "../../shared/issue-details";
import type { IssuePeopleResult } from "../../shared/issue-people";
import type { MilestonesResult } from "../../shared/issue-milestones";
import { type AssigneeChoice, describeAssigned } from "../issue-assign-format";
import { type IssueFieldChange, describeFieldChanged, fieldUpdate } from "../issue-fields-format";
import type { IssueCreateRequest, IssueCreateResult } from "../../shared/issue-create";
import type { AllowedStatus, IssueStatusesResult } from "../../shared/issue-statuses";
import { type MoveSupportResult, moveUpdate, readMove } from "../../shared/issue-moves";
import { MOVE_SUPPORT_KEY, moveStatusKey, needsOwnStatuses, withMoveEnded, withMoveStarted, movesOn, withMovesForgotten, withMoveRefused, withStatusesRead, withStatusesSeen } from "./issue-moves";
import { describeMoved } from "../issue-move-format";
import { issueKeyLabel } from "../issue-format";
import { projectIssueKey } from "../issue-view-format";
import type { IssueList, IssueListRequest, IssueListResult } from "../../shared/issue-lists";
import type { BoardFiltersResult, FilterRef } from "../../shared/board-filters";
import type { SavedFiltersResult } from "../../shared/saved-filters";
import type { IssueTracker } from "../../shared/model";
import { FILTERS_KEY, type IssueBoard, type ListFilters, NO_FILTERS, SAVED_FILTERS_KEY, STATUSES_KEY, assignKey, fieldKey, isMilestoneGone, milestonesKey, peopleKey, withAssigning, withChanging, withMilestones, withPeople, boardKey, boardView, emptyBoard, goneFilters, goneSavedFilters, labelRead, listsToRead, toggledFilters, toggledSavedFilters, viewFilters, withFilters, withRead, withReading, withSavedFilters, withStatuses } from "./issue-board";
import { type DetailsTarget, commentOutcome, openedPanel, showsIssue, withDetails, withPosted, withPosting } from "./issue-details";
import { type QuickFilters, noQuickFilters } from "../../shared/quick-filters";
import { type Attention, sameAttention } from "../../shared/attention";
import type { PairedPhone, PhoneBridgeStatus } from "../../shared/phone/settings";
import type { UninstallPlan, UninstallRequest, UninstallResult } from "../../shared/uninstall";
import type { RestartPlan, RestartResult } from "../../shared/restart";
import type { AppUpdateInstallRequest, AppUpdateInstallResult, AppUpdateState } from "../../shared/app-update";
import { readableEditorSetting } from "../../shared/editor";
import type { Engine } from "../../shared/engine";
import type { BotIssue, BotItem as SharedBotItem, BotList, BotNewResult, BotRecords, BotSettingResult, BotSettings, BotTake, BotWorktree, IssueUpdateResult, ListedBot } from "../../shared/bots";
import { BOT_NOTICE_LIMIT, describeBotNotice, describeBotNoticeRest } from "../../shared/status-notices";
import { agentTurnEnded, shownStatus } from "../../shared/session-status";
import { pushSeen } from "../../shared/push-seen";
import { BOT_CHECKING, type BotRunner, startBotRunner } from "./bot-runner";
import { botWorktreeCounts, createBotLifecycle } from "./bot-lifecycle";
import { createSlackItems } from "./slack-items";
import type { SessionsSlept, SleepOutcome } from "../../shared/sleep";
import { type BotItem, type BotsView, withBotItem, withBotList, withBotLog, withBotRecords, withSkippedKey, withSlackStates, withoutBotItem, withoutSkippedKey } from "./bots-state";
import type { SlackAddCallersResult, SlackConfigTokens, SlackConnectFinishResult, SlackConnectStartResult, SlackMembersResult, SlackState } from "../../shared/slack";
import { describeSlackActivity, slackBotsOf } from "../slack-format";
import { botFileInCheckout, describeBotFileUnread } from "../bots-format";
import { type FolderListing, type WorktreeTree, parentFolders, readingListing, shownFolders, withAllClosed, withFolder } from "../file-tree";
import { sameTreeMarks, treeMarks } from "../file-marks";
import type { WorktreeFolderChange, WorktreeFolderResult, WorktreeFolderWatch } from "../../shared/worktree-folders";
import type { WorktreeFilesResult } from "../../shared/worktree-file-list";
import type { LineBlameResult } from "../../shared/line-blame";
import type { WorktreeTextSearchResult } from "../../shared/worktree-text-search";
import { quickOpenBlockedReason, quickOpenShowsIgnored } from "../quick-open-format";
import { shellFolderInWorktree, terminalPathTarget } from "../terminal-path-target";
import type { WorktreeHandoff } from "../../shared/handoff";
import { type FetchResult, type ForcePushSeen, type RepositoryFetch, fetchEnded } from "../../shared/git-fetch";
import type { ReviewSeen } from "../../shared/review-rounds";
import { type ChopList, type ListedChop, type RunChopResult, commandChops, findListedChop, listedChops } from "../../shared/chops";
import { reviewWaiting } from "../agent-sessions";
import { describePromptCopied, describePromptCopiedNoAgentFound, describePromptSent } from "../chop-format";
import { type Comparison, type FileChange, type FileChangeTarget, type FileChangesResult, type FileDiff, type FileDiffResult, sameFileChange } from "../../shared/file-changes";
import type { PortsResult } from "../../shared/ports";
import { reorderShownViews } from "../../shared/side-panel-order";
import { type DiffLayout, type IssueView, type Layout, type PickedMilestone, type SidePanelView, chooseComparison, chooseIssueFilters, chooseIssueMilestone, chooseIssueList, chooseIssueView, chooseQuickFilters, chooseSavedIssueFilters, chosenComparison, clampChopsWidth, clampSidebarWidth, dismissSetup, forgetGroup, forgetRepository, revealRow, sameLayout, toggleAgentList, toggleCollapsed, toggleGroupCollapsed } from "../../shared/layout";
import type { BranchSuggestion, NewWorktreeRequest, OpenInEditorRequest, OpenInEditorResult, OpenWorktreeRequest, RepositoryGroupsResult, ReportedWorktree, SavePreferencesResult, ShowInFileManagerResult, TimberFailure, TimberStatus, Worktree, WorktreeCommandResult } from "../../shared/model";
import type { Repository } from "../../shared/model";
import { type Preferences, defaultPreferences } from "../../shared/preferences";
import type { ChopArrangements, ChopRename } from "../../shared/chop-order";
import type { IssueLookup } from "../../shared/issues";
import type { BackupCreateResult, BackupDeleteRequest, BackupDeleteResult, BackupList, BackupRestoreRequest, BackupRestoreResult } from "../../shared/backups";
import { type ArenaCreation, type ArenaInspection, type ArenaList, type ArenaModelList, type ArenaPresetList, type ArenaToolList, type NewArenaRequest, type NewArenaResult, type PickArenaRequest, type PickArenaResult, arenaOf } from "../../shared/arenas";
import type { PullRequestList } from "../../shared/pull-requests";
import { applyOrder, moveBefore, moveInOrder, orderWithShown, stepBefore } from "../../shared/repository-order";
import { agentListHolding, nestedRowsOf } from "../agent-worktree-rows";
import { type PortAddressResult, withPortAddress } from "../../shared/port-addresses";
import { type IconChoice, type IconTarget, type RemoteIconSource, type SidebarIconResult, withIcon } from "../../shared/sidebar-icons";
import { type HeaderTarget, type SidebarTagsResult, type TagColor, WORK_TAG_ID, describeTagsProblem } from "../../shared/worktree-tags";
import { type RepositoryGroups, emptyGroups, groupChainOf, moveGroupAmong, placeInOrder, shownOrder, stepAmongSiblings, stepGroupAmongSiblings } from "../../shared/repository-groups";
import { type ZoomStep, stepZoom, zoomLabel } from "../../shared/zoom";
import type { Theme } from "../../shared/theme";
import type { ChooseSoundResult, SoundChoice, SoundOutcome } from "../../shared/sound-setting";
import type { ExportThemeResult, ImportThemeResult } from "../../shared/theme-file";
import { type KeptSessionsPlan, type OpenTerminalRequest, type OpenTerminalResult, type PasteResult, type PromptDelivery, type StopKeptResult, type TerminalChange, type TerminalOutput, type TerminalSession, REBASE_RESOLVE_SESSION_NAME, WORKTREE_SETUP_SESSION_NAME, pasteProblem } from "../../shared/terminal";
import { type ReviewNote, buildReviewMessage, markOutdated, normalizeNoteText, notedFiles, noteLinesShown, noteProblem } from "../../shared/review";
import type { ReportDecision } from "../../shared/review-artifact";
import {
	REVIEW_COPIED, describeReviewAgentStarted, describeReviewNotPasted, describeReviewSent, noNewReviewAgent, reviewAlreadyWaiting,
} from "../review-format";
import type { CredentialChanges, TimberConnectionCheckRequest, TimberConnectionCheckResult, TimberSettingsReadResult, TimberSettingsRequest, TimberSettingsSaveRequest, TimberSettingsSaveResult } from "../../shared/timber-config";
import type { DoneApplyRequest, DoneApplyResult, DonePreview, DonePreviewRequest, DonePreviewResult } from "../../shared/timber-done";
import type { RebaseRequest, RebaseResult } from "../../shared/timber-rebase";
import { type SyncActionRequest, type SyncActionResult, syncTargetOf } from "../../shared/sync-actions";
import { type RepositoryAgentChange, forgetRepositoryAgent } from "../../shared/repository-agents";
import { confirmsPull, forgetPullRepository } from "../../shared/pull-confirm-setting";
import type { ReviewDeleteRequest, ReviewDeleteResult, ReviewList } from "../../shared/timber-reviews";
import { forgetReviewDeleteRepository } from "../../shared/review-delete-setting";
import { SYNC_ACTION_WORDS, presentSyncResult } from "../sync-action-format";
import type { SetBaseRequest, SetBaseResult } from "../../shared/timber-base";
import type { ReviewersLookup } from "../../shared/reviewers";
import { type CreatePullRequestResult, initialPullRequestBase, pullRequestBaseFromText, pullRequestReviewersFromText } from "../../shared/timber-pr";
import { type PullRequestFields, defaultPullRequestTitle, type PullRequestCreationView, presentPullRequestCreation, pullRequestTitleWithKey, reviewerNamesOf, reviewersWorthReadingAgain, titleKeyOf } from "../pull-request-create-format";
import type { WorkflowList } from "../../shared/workflows";
import type { IssueTrackers } from "../../shared/issue-trackers";
import { type SuggestionListRequest, createIssueSuggestionCache } from "./issue-suggestion-cache";
import { type Draw, createTerminalFeed } from "../terminal-feed";
import { describeOrphanTerminal, liveTerminalCount } from "../terminal-format";
import { installStepOf } from "../app-update-format";
import { BEING_REMOVED_REASON, describeDone, describeRemovalFailed, describeReviewOutcome, withReviewOutcome } from "../done-format";
import { describeCleanUpEnded } from "../clean-up-format";
import { describeOpenedInEditor } from "../editor-format";
import { describeHandoffNotListed, handoffSession, handoffSessions } from "../handoff-format";
import { describeAdded, describeRemoved, folderName, worktreeLabel } from "../format";
import { requestedWorkflowAgentLabel } from "../agent-format";
import { describeAgentHeldBack, describeAgentWaiting, describeNotStartedInBackground, sessionAgentLabel, setupExitOf, setupWaitReason } from "../setup-format";
import { describeArenaAgentsNotStarted } from "../arena-format";
import { type SetupWait, agentStartsByItself, readEffectiveWith, setupWaitOf, waitsForSetup } from "../../shared/setup-wait";
import { describeFetched, describeNothingFetched } from "../fetch-format";
import { wantTerminalFocus } from "../terminal-focus";
import { wantSidebarReveal } from "../sidebar-reveal";
import { withSeenStatuses } from "../seen-status";
import { nextWaitingSession, withFinishedOrder, withWaitingOrder } from "../waiting";
import { withTurnStarts } from "../turn-edits";
import { mergeOverlapping } from "./merge";
import { keepEntries } from "./records";
import { checkedLookup, linkedIssues, sameLink } from "./issue-reads";
import { isOpenAlready, movesOpenFiles, newFileView, reopened } from "./open-file";
import { type BackStep, type DefinitionAnswer, type DefinitionRequest, createEditorJumps } from "./editor-jumps";
import type { FileJump, JumpPlace } from "../jump-history";
import { changesAfterRead, diffTabsAfterRead, emptyChanges, keptList, readChangedNothing, sameJson, unlistedDropped } from "./changes-read";
import { createChangesView } from "./changes-view";
import { createReviewTabs } from "./review-tabs";
import { createReviewLinks } from "./review-links";
import type { ReviewLinkPlace, ReviewLinkResolution } from "../review-link-format";
import { createFileViewer } from "./file-viewer";
import { closedDocIn, closedDocsIn, withoutDocIn } from "./doc-tabs";
import { focusedTabs, visibleTabs as visiblePaneTabs } from "./panes";
import { subscribeLayouts } from "../tiling/layout-state";
import { approvalRefusal, botFileText, sameBotDigests } from "./bot-approval";
import { chopRunProblem, copiedFor, promptPlace } from "./chop-run";
import { type JudgedDiff, judgeDiff, mayReadUnchanged } from "./judged-diff";
import { SAVED_SESSIONS_ELSEWHERE, SAVED_SESSIONS_HANDED_OVER, goneSavedWorktrees, restoreJobs, restoreRequest, savedChipsOf, shownChipOf } from "./restore";
import type { SavedSessions } from "../../shared/saved-sessions";
import { type WorktreeFileResult, normalCompletePath } from "../../shared/worktree-files";
import type { WorktreeFileCreateResult } from "../../shared/new-file";
import { fillUnchanged } from "../diff-unchanged";
import { filterFiles, listedOrder, steppedFile } from "../changes-format";
import { type CommitResult, commitBlocker } from "../../shared/commit-staged";
import { commitStateOf } from "../commit-format";
import { commitBlockerOf, generatorOf, pullRequestBlockerOf } from "../generate-format";
import { type GenerateKind, type GenerateTextResult, type GeneratedText, describeGenerateCommand, generateCommand } from "../../shared/generate-text";
import type { IndexAction, IndexWriteResult } from "../../shared/index-writes";
import type { DiscardResult } from "../../shared/discard-files";
import type { FileEditMemory } from "../text-editor-format";
import { canEditFile, editableFileText, hasUnsavedEdits, pathInWorktree, settleTabs, unsavedFileCount, shownTextForGit } from "../file-view-format";
import { describePathCopied, describePathNotCopied } from "../folder-actions-format";
import {
	type AppState, type ChangesView, type DialogRequest, dialogBack, type FileMode, type FilePlace, type Operation, type PullRequestForm, type ReadChangesOptions, type Removal, type SearchFilesStart, type SessionAgent, type UnsavedFileStep, type WorkspaceTab, TOAST_MILLISECONDS, initialState, isBeingRemoved, keepLastGood, readsQuietly, syncOptionsOf,
	reconcileRemovals, removalAt, reconcileSelection, keptMain, botsPanelShown, listedBotWorktreesOf, canToggleSidePanel, chopsEnabled, filesPanelShown, offeredChops, shownSidePanelOrder, sidePanelShown, sidePanelView, selectedWorktree, busyWorktrees, selectionFor, selectionForRepository, sessionsOf, sessionsToVisit, workingSessions, shownChip, shownSession, timberReady, chipId, chipsOf, docById, docId, shownDoc, docsOf, fileTabsOf, type DiffTab, type SavedChip, staysAsleep, withSleptSessions, withTerminal, withWorktreeMoved, withoutSession, fileViewed, viewedKey, type CommitRun, type Selection, type GenerationRun, writesWait, repositoryPick } from "./state";
import { type Schedule, scheduleWithTimer } from "../../shared/schedule";
import { boardShown, onScreen, sessionShown, workspaceShown } from "../on-screen";

/** How `AppStore.runChop` runs a chop, beyond which one and where. */
export interface RunChopOptions {
	/** The chop's own text, as confirmed in the approval dialog. */
	approve?: string;
	/** For a prompt: a running agent session, or a new agent with `{ session: null }`. */
	target?: { session: string | null };
	/** Text the person edited for this run, typed or sent in place of the chop's once. */
	text?: string;
}

/** How `newArena` ended: Timber's result, and whether the attempts' agents start (false after a failure). */
export type NewArenaOutcome = NewArenaResult & { agentsStart: boolean };

/** What `sendRebaseConflicts` sends, from the Send dialog. */
export interface RebaseConflictsSend {
	/** `Worktree.id`. */
	worktree: string;
	/** The running agent picked, or null for a new one, the default agent. */
	session: string | null;
	/** The prompt exactly as the dialog showed it. */
	message: string;
	/** A backup an earlier try from the same dialog made, or null to make one. */
	backup: string | null;
	size: { cols: number; rows: number };
}

/** How a send of rebase conflicts ended: why nothing was sent, or null when it went. */
export interface RebaseConflictsSent {
	problem: string | null;
	/** Timber's failure when the backup was not made, for its details. */
	failure: TimberFailure | null;
	/** The backup made for this send, by this try or an earlier one; null when none was made. */
	backup: string | null;
}

/**
 * The text a new agent pastes once ready, as the store remembers it until
 * pasted or not: its worktree, the notes it holds (none for decisions or
 * rebase conflicts), the dialog it closes, and the words of its toasts.
 */
interface PasteGiven {
	worktree: string;
	notes: readonly ReviewNote[];
	dialog: DialogRequest["kind"];
	words?: PastedWords;
}

/** Where `sendRebaseConflicts` pastes: a running agent, or the new agent `newPasteAgent` found to start. */
type ConflictsTarget = { session: TerminalSession } | { found: { listed: { repository: string; worktree: Worktree }; agent: AgentSetting } };

/**
 * A review's toasts, the words a new agent's paste has unless it was given
 * others. The main process's words do not say what is kept, which differs
 * by sender: a review's notes stay until it is pasted.
 */
const REVIEW_WORDS: PastedWords = { started: describeReviewAgentStarted, sent: describeReviewSent, notPasted: message => describeReviewNotPasted(`${message} The notes are kept.`) };

/**
 * Whether a worktree Start work opened stays in the background (issue 701):
 * nothing is selected, the tab and the keyboard stay, and the issues board
 * stays open. Only Start work passes it.
 */
export interface StayOption {
	stay?: boolean;
}

/** What approving a bot from its dialog came to. `changed`: saved, but the file or its workflow settings changed meanwhile, so the bot needs approval again. */
export type BotApproveResult = { ok: true; changed: boolean } | { ok: false; message: string };

/**
 * The single holder of what the interface shows: Timber's status, the
 * repositories and their worktrees, the selection, and operations in progress.
 * Components read it and call its actions. Nothing else keeps a copy.
 * The phone calls that only pass through (a failed one throws, with the reason) are the Engine's own, documented there.
 */
export interface AppStore extends Pick<Engine, "setPhoneNotify" | "testPhoneNotify" | "newPhoneOffer" | "revokePhone" | "onPhonesChanged" | "onPhoneStatusChanged"> {
	getState(): AppState;
	/** Hear about every change of state. Returns a function that stops listening. */
	subscribe(listener: () => void): () => void;
	/**
	 * Look for Timber, load the repositories once it is ready, and reload a
	 * repository whenever the engine reports a change in it. Returns a function
	 * that stops listening to the engine.
	 */
	start(): () => void;
	/**
	 * Say whether the window shows and has the focus. From `start` on, the
	 * store tells the engine whenever this or the selected worktree changes,
	 * so the machine refreshes in the background only what can be seen.
	 */
	windowChanged(window: WindowState): void;
	/** Look for Timber again, for example after the person installed it. */
	retryTimber(): Promise<void>;
	/** Reload everything. */
	refresh(): Promise<void>;
	/** Reload one repository, named by the path of its primary checkout. */
	reloadRepository(path: string): Promise<void>;
	/**
	 * Fetch a repository now, named by the path of its primary checkout, or
	 * wait for the fetch that runs. Fetched: a toast. Nothing to fetch: a
	 * toast that says so, never "Fetched". Failed: the quiet marker on the
	 * repository, through `fetches`, never a dialog. Never throws.
	 * Answers with what the engine said, or null when one was already asked.
	 */
	fetchNow(path: string): Promise<FetchResult | null>;
	/**
	 * Open the folder picker and add the picked repository to the saved list.
	 * The added repository, or the one that was already listed, becomes selected.
	 */
	addRepository(): Promise<void>;
	/** Forget a repository in the app. Nothing on disk changes. */
	removeRepository(path: string): Promise<void>;
	/**
	 * Move a repository to `index` in the list, counted without it, and save
	 * the new order. The list shows it at once; a save that fails puts the
	 * saved order back and says why in `notice`. Nothing on disk changes but
	 * the app's settings.
	 */
	moveRepository(path: string, index: number): Promise<void>;
	/**
	 * Move a worktree inside its own repository, to just before the worktree
	 * at `before` (null for the end of the rows it moves among: the ones that
	 * are not an arena's attempts), and save that repository's order. The list
	 * shows it at once; a save that fails puts the saved order back and says
	 * why in `notice`. A worktree or `before` that the repository does not
	 * list changes nothing. Nothing on disk changes but the app's settings.
	 */
	moveWorktree(repository: string, path: string, before: string | null): Promise<void>;
	/** Move a worktree one place up (-1) or down (1) among its repository's rows. Nothing happens at either end. */
	stepWorktree(repository: string, path: string, step: -1 | 1): Promise<void>;
	/*
	 * Repository groups. Each only changes the app's saved list, and none reads
	 * a repository again: the engine answers with the groups as saved, and the
	 * store shows that. A name that is empty or taken is said in
	 * `groupNameProblem`; the override and a failed save in `notice`, with the
	 * groups and the order last saved put back.
	 */
	/** Make a group at the end of the groups inside `parent`, or of the top level, with `repository` in it when given. True when it was saved. */
	createGroup(name: string, repository?: string, parent?: string): Promise<boolean>;
	/** Give a group a new name. True when it was saved, or there was nothing to change. */
	renameGroup(id: string, name: string): Promise<boolean>;
	/** Delete a group. Its repositories and subgroups move up a level, and stay in the list. */
	deleteGroup(id: string): Promise<void>;
	/**
	 * Set the icon of a repository or a group, or with null remove it (see
	 * `Engine.setSidebarIcon`). A saved icon shows at once; any other outcome
	 * is answered for the icon dialog to say, and changes nothing shown.
	 */
	setSidebarIcon(target: IconTarget, choice: IconChoice | null): Promise<SidebarIconResult>;
	/**
	 * Give a worktree one of the saved tags, or Work (see
	 * `Engine.setWorktreeTag`). A saved tag shows at once; anything else
	 * changes nothing shown and is a toast.
	 */
	setWorktreeTag(repository: string, worktree: string, tag: string): Promise<SidebarTagsResult>;
	/** Give a repository's or group's header a tag color, or null for none (see `Engine.setHeaderColor`). As `setWorktreeTag` otherwise. */
	setHeaderColor(target: HeaderTarget, color: TagColor | null): Promise<SidebarTagsResult>;
	/**
	 * Save the address template of a repository's ports, or with null clear it
	 * (see `Engine.setPortAddress`). A saved one is used at once; anything else
	 * changes nothing shown, and the answer says why.
	 */
	setPortAddress(repository: string, template: string | null): Promise<PortAddressResult>;
	/** Where a repository can take its icon from, or null (see `Engine.readRemoteIconSource`). Null when it cannot be read. */
	readRemoteIconSource(path: string): Promise<RemoteIconSource | null>;
	/**
	 * Move a group inside `parent` (null for the top level), before `before`, or at the end there. Shows at once. A
	 * move that is refused (see `Engine.moveRepositoryGroup`) says why in `notice` and asks nothing of the engine.
	 */
	moveGroup(id: string, parent: string | null, before: string | null): Promise<void>;
	/** Move a group one place among the groups that share its parent. Shows at once. */
	stepGroup(id: string, step: -1 | 1): Promise<void>;
	/**
	 * Put a repository in a group, or with null take it out, before `before`
	 * (a repository in that destination) or, without one, at its end. Shows at once.
	 */
	placeRepository(path: string, group: string | null, before?: string | null): Promise<void>;
	/** Move a repository one place among its siblings: the repositories of its group, or the loose ones. Shows at once. */
	stepRepository(path: string, step: -1 | 1): Promise<void>;
	/** Fold or open a repository group, named by its id, and remember it. */
	toggleRepositoryGroup(id: string): void;
	/** Open or collapse the list of agent worktrees under a worktree, named by its path, and remember it. */
	toggleAgentList(worktree: string): void;
	/** Put away the note about a group name, as when the person types again. */
	clearGroupNameProblem(): void;
	/** Put away the note about the latest add or remove. */
	dismissNotice(): void;
	/** Select a worktree by its identity (`Worktree.id`). One that no repository has is ignored. */
	select(worktreeId: string): void;
	/**
	 * Show a repository's issues board in place of the selected worktree, and
	 * read its trackers and the list it shows. Opening it is the only time it
	 * reads by itself: there is no timer.
	 */
	openBoard(repository: string): void;
	/**
	 * Show an arena's dashboard (issue 782) in place of the selected worktree,
	 * whose sessions keep running. Choosing a worktree puts it away. A
	 * repository that is not listed is ignored.
	 */
	showArena(repository: string, arena: string): void;
	/** Read the board's trackers and the list it shows again, and each list that was not set up, and the issue in the details panel. */
	refreshBoard(repository: string): Promise<void>;
	/**
	 * Open the board's details panel on an issue and read its details with
	 * `timber __app-issue <key> --details`. Read-only.
	 */
	openIssueDetails(repository: string, target: DetailsTarget): Promise<void>;
	/** Close the board's details panel. */
	closeIssueDetails(repository: string): void;
	/**
	 * Post a comment on the issue in the details panel with `timber
	 * __app-issue-update --tracker=<tracker> --comment=<comment> -- <key>`,
	 * which writes the tracker. Run once and never retried: a comment sent
	 * again is added twice. The details are read again after any outcome.
	 * True when Timber says the comment was added.
	 */
	postIssueComment(repository: string, body: string): Promise<boolean>;
	/**
	 * Read who an issue of the tracker can be assigned to, for the Assign to
	 * menu, once: again only on Refresh. Read-only.
	 */
	readIssuePeople(repository: string, tracker: IssueTracker): Promise<void>;
	/**
	 * Assign an issue with `timber __app-issue-update --tracker=<tracker>
	 * --assignee=<person> -- <key>`, which writes the tracker, replacing
	 * whoever is assigned. One at a time per issue, never retried. A toast
	 * says how it went, and the board's lists and the panel are read again
	 * after any outcome.
	 */
	assignIssue(repository: string, issue: { tracker: IssueTracker; key: string }, choice: AssigneeChoice): Promise<void>;
	/**
	 * Set an issue's priority, sprint, or milestone, or add or take off one
	 * label (issue 634), with `timber __app-issue-update --tracker=<tracker>
	 * <option> -- <key>`, which writes the tracker. One change of a field
	 * of an issue at a time, never retried. A toast says how it went, and
	 * the board's lists and the panel are read again after any outcome.
	 */
	changeIssueField(repository: string, issue: { tracker: IssueTracker; key: string }, change: IssueFieldChange): Promise<void>;
	/**
	 * Make an issue from New issue (issue 635) with `timber
	 * __app-issue-create`, which writes the tracker. Never retried: a create
	 * may have made the issue even when it failed, and its message says so.
	 * Once an issue was made, even with a part Timber did not set, the
	 * board's lists are read again, so it shows when a list holds it. Never
	 * throws.
	 */
	createBoardIssue(repository: string, request: IssueCreateRequest): Promise<IssueCreateResult>;
	/**
	 * Get ready to move an issue on the board (issue 631), as its card is
	 * picked up or its Move to menu opens: read which moves the Timber found
	 * makes, once for the run, and where a Jira or Linear issue can move,
	 * once until the board is read again. Reads only; changes nothing.
	 */
	prepareMove(repository: string, issue: SuggestedIssue): Promise<void>;
	/** Say why a card dropped on a column moved nothing, in the line about the latest move. Runs nothing. */
	refuseMove(repository: string, why: string): void;
	/**
	 * Move an issue to a status with `timber __app-issue-update --tracker=<tracker>
	 * --status=<name> --any-direction -- <key>` (without `--any-direction`
	 * from a Timber that lacks it), the command its column or menu showed.
	 * The card shows in its new place while it runs; a failure puts it back
	 * and says Timber's reason. The board is read again after any outcome,
	 * since even a timed-out move may have landed. True when it moved.
	 */
	moveIssue(repository: string, issue: SuggestedIssue, target: AllowedStatus): Promise<boolean>;
	/** Show another list on the board, remember it for the repository, and read it. */
	pickBoardList(repository: string, list: IssueList): Promise<void>;
	/** Show another tracker's lists on the board, for this run, and read the list shown. */
	pickBoardTracker(repository: string, tracker: IssueTracker): Promise<void>;
	/**
	 * Tick or untick one of the Jira board's custom filters: the list shows
	 * the board's issues matching every ticked one. Remembered for the
	 * repository in board order, at most as many as Timber takes, and the
	 * list is read.
	 */
	toggleBoardFilter(repository: string, filter: FilterRef): Promise<void>;
	/** Tick or untick a saved Jira filter on the repository's issues board (issue 664), remember it, and read the list it narrows. */
	toggleSavedFilter(repository: string, filter: FilterRef): Promise<void>;
	/** Show the board's issues as a Board of columns or a List of rows, and remember it for the repository. Reads nothing. */
	pickBoardView(repository: string, view: IssueView): void;
	/**
	 * Narrow the board's issues by search, Label, Blocked, and people, and
	 * remember them for the repository. They filter the list already read;
	 * only a label chosen while Open issues are cut off asks Timber for
	 * that label's open issues.
	 */
	setQuickFilters(repository: string, filters: QuickFilters): Promise<void>;
	/**
	 * Narrow the board to one milestone, or to issues in none, or null for
	 * all milestones (issue 636), remember it for the repository, and read
	 * the list shown with `--milestone`, so issues past the first 50 are
	 * not missed.
	 */
	pickBoardMilestone(repository: string, milestone: PickedMilestone | null): Promise<void>;
	/**
	 * Say briefly that an operation worked, or with `problem` that one failed
	 * where the details are kept. The toast disappears on its own.
	 */
	showToast(text: string, problem?: boolean): void;
	/** Put a toast away before its time is up. */
	dismissToast(id: number): void;
	/** Collapse or open the group of a repository, named by the path of its primary checkout, and remember it. */
	toggleGroup(repository: string): void;
	/**
	 * Set the sidebar width on screen, kept within its limits. Nothing is saved:
	 * call `saveLayout` when the resize ends.
	 */
	resizeSidebar(width: number): void;
	/**
	 * Show the chops panel when it is hidden and hide it when it shows, and
	 * remember that. Does nothing, and answers false, while chops are not in
	 * use, a dialog or the quit question is open, or Timber is not ready
	 * (`canToggleChopsPanel`). Answers whether the panel now shows or hides
	 * because of this call.
	 */
	toggleChopsPanel(): boolean;
	/**
	 * Show the side panel with this view, the chops or the files, or hide it
	 * when it shows that view already, and remember that. Does nothing, and
	 * answers false, when `canToggleSidePanel` says no. Answers whether the
	 * panel changed because of this call.
	 */
	toggleSidePanel(view: SidePanelView): boolean;
	/**
	 * Show this view in the side panel, from the switch in its header, and
	 * remember it. Never hides the panel. Answers whether the view changed.
	 */
	switchSidePanel(view: SidePanelView): boolean;
	/** Hide the side panel, as its Close button does, and remember that. The saved chops stay. */
	hideChopsPanel(): void;
	/**
	 * Show the side panel with this view, and remember that. Unlike
	 * `toggleSidePanel`, it never hides the panel. Does nothing, and answers
	 * false, when `canToggleSidePanel` says no.
	 */
	showSidePanel(view: SidePanelView): boolean;
	/**
	 * Open or close a folder in the file explorer of a worktree, by its
	 * identity. An opened folder is read, and watched while it shows. A closed
	 * one forgets its entries and its open folders.
	 */
	setFolderOpen(worktreeId: string, folder: string, open: boolean): void;
	/**
	 * Close every open folder in the file explorer of a worktree, by its
	 * identity, nested ones too, also those that do not show. Each is read
	 * again when it opens. The open file is left alone.
	 */
	closeAllFolders(worktreeId: string): void;
	/** Read every folder the file explorer shows for a worktree again, as after a failure. */
	readFoldersAgain(worktreeId: string): void;
	/**
	 * Make a new, empty file in a worktree, by its identity, from the Files
	 * panel's New file box (issue 755), with `createWorktreeFile`. Once made,
	 * the folders on its way open and are read again, its Git mark is read,
	 * and it opens in a kept file tab ready for typing: in edit mode, Markdown
	 * too, with the caret at its start. Answers null once made, or why
	 * nothing was, for the box to show.
	 */
	createFile(worktreeId: string, path: string): Promise<string | null>;
	/**
	 * Set the chops panel's width on screen, kept within its limits. Nothing
	 * is saved: call `saveLayout` when the resize ends.
	 */
	resizeChopsPanel(width: number): void;
	/**
	 * Remember the layout on screen for the next run. A save that fails leaves
	 * the screen alone and is noted in `layoutProblem`.
	 */
	saveLayout(): Promise<void>;
	/** Put away the note about the layout. */
	dismissLayoutProblem(): void;
	/**
	 * Save the preferences that `change` names, keeping the others. What is on
	 * screen follows only once the engine says it saved, so a failed save
	 * changes nothing. Never throws: an engine that could not answer is a
	 * failed save with the reason. `repositoryAgents` sets or clears default
	 * agents of repositories in the same save (`Engine.savePreferences`).
	 */
	savePreferences(change: Partial<Preferences>, repositoryAgents?: RepositoryAgentChange): Promise<SavePreferencesResult>;
	/** Preview the plan limit colors immediately and save the latest choice. */
	setPlanLimitsColors(colors: Preferences["planLimitsColors"]): Promise<void>;
	/**
	 * Look again for the saved agents' executables (`agentLocations`), as
	 * after installing one. An answer older than the one shown is dropped.
	 * Answers whether this look's answer was shown. Never throws: when the
	 * engine cannot answer, what was known stays, and the answer is false.
	 */
	locateAgents(): Promise<boolean>;
	/**
	 * Ask again whether each saved agent is signed in (`agentSignIns`), which
	 * runs the agents' status commands. With `maxAge`, in milliseconds, only
	 * when the last time it asked is older. An answer older than the one shown
	 * is dropped. Never throws: when the engine cannot answer, what was known
	 * stays.
	 */
	loadAgentSignIns(maxAge?: number): Promise<void>;
	/**
	 * Ask again for the saved agents' plan limits (`agentUsage`). With
	 * `maxAge`, in milliseconds, only when the last time it asked is older.
	 * The main process still asks each client at most once in 5 minutes. An
	 * answer older than the one shown is dropped. Never throws: when the
	 * engine cannot answer, what was known stays.
	 */
	loadAgentUsage(maxAge?: number): Promise<void>;
	/**
	 * The readout's Refresh: ask for the plan limits now, and have the main
	 * process ask every agent again whatever the 5 minutes
	 * (`agentUsage({ fresh: true })`), or with `name`, a section's own
	 * Refresh, only the account whose section shows that row
	 * (`agentUsage({ fresh: true, name })`); `agentUsageRefreshing` says
	 * which while it is asked. Never throws, as `loadAgentUsage`.
	 */
	refreshAgentUsage(name?: string): Promise<void>;
	/**
	 * Use one of the free resets of the account the row `name` reads (Codex),
	 * after the person confirmed it (`Engine.useUsageReset`). One at a time
	 * for a row: a second ask while one runs does nothing. An attempt that
	 * failed keeps its key, so trying again never uses a second reset. Once
	 * the windows were reset, the limits are read again at once. Never throws.
	 */
	useUsageReset(name: string): Promise<void>;
	/** Read which agents have an API key saved for their plan limits (`agentUsageKeys`). Never throws: what was known stays. */
	loadAgentUsageKeys(): Promise<void>;
	/**
	 * Save an agent's API key for its plan limits, or remove it with null
	 * (`setAgentUsageKey`). Once saved or removed, the agent's reading goes at
	 * once and the limits are asked for again. Answers the engine's answer,
	 * whose problem says why a key was not saved, or null when the engine
	 * could not be asked.
	 */
	setAgentUsageKey(agent: AgentId, key: string | null): Promise<AgentUsageKeys | null>;
	/**
	 * Read again how each saved agent reports its status (`statusHooks`). An
	 * answer older than the one shown is dropped. Never throws: when the
	 * engine cannot answer, what was known stays.
	 */
	loadStatusHooks(): Promise<void>;
	/**
	 * Read Timber's agent skill again (`agentSkill`). An answer older than the
	 * one shown is dropped. Never throws: when the engine cannot answer, what
	 * was known stays.
	 */
	loadAgentSkill(): Promise<void>;
	/** Run Install (and Update) or Remove for the agent skill, and show the skill as read after. Never throws. */
	changeAgentSkill(action: AgentSkillAction): Promise<AgentSkillResult>;
	/** Turn on, or take out, an agent's status hook as last shown, and show every row as found after. Never throws. */
	installStatusHook(request: StatusHookRequest): Promise<StatusHookResult>;
	removeStatusHook(request: StatusHookRequest): Promise<StatusHookResult>;
	/**
	 * Save the order and favorites of the chops panel as the `chopOrder`
	 * preference, with any other preferences `also` names in the same save.
	 * Shown at once (`chopOrderAim`), so a move made before the save answers
	 * builds on this one. When the latest save fails, the saved order shows
	 * again, and the result gives the reason.
	 */
	saveChopOrder(chopOrder: ChopArrangements, also?: Omit<Partial<Preferences>, "chopOrder">): Promise<SavePreferencesResult>;
	/**
	 * Save the rail's order once the views it offers are in this order, as the
	 * `sidePanelOrder` preference. A view it does not offer, such as Chops
	 * while chops are off, keeps its place. Shown at once
	 * (`sidePanelOrderAim`); when the latest save fails, the saved order
	 * shows again and a toast says why.
	 */
	arrangeSidePanel(views: readonly SidePanelView[]): Promise<void>;
	/** Put the rail's buttons back in the app's own order, saved and shown as `arrangeSidePanel` does. */
	resetSidePanelOrder(): Promise<void>;
	/** Say that a save about to start renames these chops, so the chops panel keeps their places until the list is read again (`chopRenaming`). */
	noteChopRenames(renames: readonly ChopRename[]): void;
	/**
	 * Zoom one step in or out, or back to 100%, from the keyboard, and save it
	 * as the zoom preference. Steps taken before a save answers count from
	 * the zoom they asked for, so quick presses add up. A toast says the zoom,
	 * also at either end, where it stays. A failed save changes nothing.
	 * Never throws.
	 */
	changeZoom(step: ZoomStep): Promise<void>;
	/**
	 * Open a worktree in the editor from the preferences. With no usable
	 * editor set, this opens Settings at Editor instead and asks nothing of
	 * the engine.
	 * Started: a toast. Anything else: `editorProblem`, which names the
	 * command. One at a time per worktree. Never throws. Answers with what the
	 * engine said, or null when it was not asked.
	 */
	openInEditor(request: OpenInEditorRequest): Promise<OpenInEditorResult | null>;
	/** Put away the note about the last "Open in editor". */
	dismissEditorProblem(): void;
	/** Show one of the views of the selected worktree: Workspace, Pull request, or Review. Files and diffs are tabs of the Workspace panes (`showSession`). */
	showTab(tab: WorkspaceTab): void;
	/**
	 * Select a worktree and show its Review tab at the latest round, for a
	 * click on its row's new-round chip (issue 745). A review not read yet is
	 * read first, and the tab shows once it brings a round, while the worktree
	 * is still selected. Brought up to a round the listing has and the tab does
	 * not yet. Never throws.
	 */
	showReview(worktreeId: string): void;
	/**
	 * Close a diff tab, named by its tab id. When it showed, the tab of its
	 * pane used before it shows (issue 746).
	 */
	closeDiff(id: string): void;
	/**
	 * Make a preview file or diff tab a normal one, which no single-click
	 * open replaces: it was double-clicked, or dragged to another pane.
	 */
	keepTab(id: string): void;
	/**
	 * Open a file of a worktree, named by its identity, in a file tab of its
	 * Workspace panes, and show it (issue 746). The path is relative to the
	 * worktree, or absolute inside it; anything else is refused without a
	 * read. A file open already shows its tab. Otherwise a single-click open
	 * replaces the preview tab of the pane that last had the keyboard, unless
	 * it holds unsaved edits, and `sticky` (a double click) opens a normal tab.
	 * With `at`, as a terminal link such as `src/a.ts:45:4` gives, the editor
	 * puts the caret there, Markdown showing its source; a file open already
	 * keeps its unsaved edits and only moves the caret. With `jump`, the
	 * file opening is a jump of go to definition or go back, kept once it
	 * opens (`editorJumps`).
	 */
	openFile(worktreeId: string, path: string, at?: { line: number; column?: number | null }, jump?: FileJump, sticky?: boolean): void;
	/** Keep where the caret was before a jump within the file shown, for go back. */
	jumpedInFile(worktreeId: string, place: JumpPlace): void;
	/**
	 * Go back to where the caret was before the last jump (issue 754): in
	 * the file shown, the place for the editor to move to; in another, that
	 * file opens there through `openFile`, so unsaved edits ask first.
	 */
	goBack(worktreeId: string, shownPath: string | null): BackStep;
	/**
	 * Look for a name's definition in the other files of a worktree, after
	 * the editor found none in its own: one whole-word search, read by the
	 * language's patterns (../definition-patterns.ts). One place opens, several
	 * show in search in files, none answers a message. Read-only.
	 */
	findDefinitionElsewhere(worktreeId: string, request: DefinitionRequest): Promise<DefinitionAnswer>;
	/**
	 * Open a path clicked in a session's terminal (issue 535). A relative one
	 * not at the top of the worktree is looked for in `shellFolder`, the
	 * shell's current folder as it reported it through OSC 7 (null when it
	 * did not), then by its name among the worktree's files: one match opens,
	 * several open quick open over just those (`terminalPathTarget`). Then
	 * `openFile`, so its rules and questions apply. A later click, or the
	 * worktree leaving the list, drops the lookup. Read-only.
	 */
	openTerminalPath(worktreeId: string, path: string, at: { line: number; column: number | null } | undefined, shellFolder: string | null): Promise<void>;
	/**
	 * Drop the open file's draft and show the file as it is on disk now, as
	 * the file tab offers once it changed on disk while it held unsaved
	 * edits. With unsaved edits, asks first. Without, the file tab keeps up
	 * with the disk by itself (`FILE_CHECK_MILLISECONDS`). File tabs are named
	 * by their tab id here and below.
	 */
	loadFromDisk(id: string): void;
	/** Close a file tab. With unsaved edits, asks first. When it showed, the tab of its pane used before it shows. */
	closeFile(id: string): void;
	/** Show the open file rendered or as its source. Any draft stays, and shows in either. Rendered drops a place to go to, as it has no lines. */
	showFileAs(id: string, mode: Exclude<FileMode, "edit">): void;
	/** The editor put the caret where the open file's `goTo` asked: drop it, unless a newer one came meanwhile. */
	wentTo(id: string, goTo: FilePlace): void;
	/** Edit the open file's text, starting from the file as read, or from the draft kept since. */
	editFile(id: string): void;
	/** The edited text of the open file, as typed. A file other than Markdown gets its draft from the first change. */
	changeDraft(id: string, text: string): void;
	/**
	 * Save the draft of the open file, only that file, through the engine.
	 * Nothing is written when the file changed on disk since it was read,
	 * unless `overwrite` says to write over it. Once saved, the repository
	 * reloads for the row's counts, which is not waited for. Answers whether
	 * it saved.
	 */
	saveFile(id: string, options?: { overwrite?: boolean }): Promise<boolean>;
	/**
	 * Tick or untick task `task` (counted from 0) of the open Markdown file,
	 * shown as `done` now, and save the file at once, with Save's checks. Not
	 * while it saves or holds unsaved edits. Answers whether it saved.
	 */
	toggleTask(id: string, task: number, done: boolean): Promise<boolean>;
	/** Drop the draft of the open file, and show the file as it is on disk. */
	discardEdits(id: string): void;
	/**
	 * The editor's undo history, caret, and scroll for a file tab, kept outside the state so typing does not render the window.
	 * It is forgotten with the draft: on Discard, Load from disk, closing the
	 * file, opening another, and when the worktree leaves the list.
	 */
	fileEditMemory(id: string, path: string): FileEditMemory;
	/** Answer the question about unsaved edits: save then go on, discard then go on, or keep editing. */
	answerUnsavedFile(answer: "save" | "discard" | "keep"): Promise<void>;
	/**
	 * Read the changed files of a worktree, named by the path of its
	 * repository and its identity, into `changes`, and then the diff of the
	 * file of its diff tab. A diff tab whose file is no longer listed closes.
	 * Another worktree starts the view afresh. The latest read wins. Never
	 * throws.
	 */
	readChanges(repository: string, worktreeId: string, options?: ReadChangesOptions): Promise<void>;
	/**
	 * Stage or unstage files of the Uncommitted list, as `Engine.stageFiles`
	 * and `Engine.unstageFiles` do, with the command the list shows for them
	 * (`shownIndexCommand` in ./changes-view.ts), then read the list again at
	 * once. Does nothing (null) outside
	 * Uncommitted, while another write runs, or for a file not listed in a
	 * group that takes the action. Never throws.
	 */
	writeIndex(action: IndexAction, files: readonly FileChangeTarget[]): Promise<IndexWriteResult | null>;
	/**
	 * Discard the changes of files of one group of the Uncommitted list, as
	 * `Engine.discardFiles` does, with the command the list shows for
	 * them (`shownDiscardPlan` in ./changes-view.ts).
	 * The Discard dialog calls it once the person confirmed. A file open in
	 * a file tab that it names drops its unsaved edits and is read again,
	 * so it shows as it is on disk. Then the list is read again at once.
	 * Does nothing (null) outside Uncommitted, while another write runs, or
	 * for a file not listed now in a group that can be discarded. Never
	 * throws.
	 */
	discardFiles(files: readonly FileChangeTarget[]): Promise<DiscardResult | null>;
	/**
	 * The file the Changes list's keyboard goes to once the list was read
	 * again after a stage, unstage, or discard: the file in its new group,
	 * else the one that took its place. Taken once; null when there is none,
	 * or when it was for another worktree.
	 */
	takeKeyboard(): FileChangeTarget | null;
	/** Keep what is typed in the commit message box of a worktree, until a commit is made there. */
	setCommitMessage(worktreeId: string, text: string): void;
	/**
	 * Commit what is staged in the worktree the Changes view shows, with its
	 * message, as `Engine.commitStaged` does. Made: the message clears, the
	 * view says the commit, and the list and the repository are read again,
	 * so the row's counts move. Not made: the message stays and the view says
	 * what Git and the hooks printed. Does nothing (null) outside
	 * Uncommitted, while another write runs, or when `commitBlocker` gives a
	 * reason. Never throws.
	 */
	commitStaged(): Promise<CommitResult | null>;
	/**
	 * Have the agent picked in Settings write a commit message for what is
	 * staged in the worktree the Changes view shows. It goes into the box when
	 * that is still empty and nothing changed in the worktree meanwhile; else
	 * it waits beside it (`generations`). A failure or a stop leaves the box.
	 * Does nothing while one runs, or when the button may not be pressed.
	 */
	generateCommitMessage(): Promise<void>;
	/**
	 * The same for the title and description of a worktree's pull request
	 * form, by worktree id. The title starts with the linked issue's key.
	 */
	generatePullRequestText(worktreeId: string): Promise<void>;
	/** Stop a worktree's run for one kind of text. */
	stopGenerating(worktreeId: string, kind: GenerateKind): void;
	/** Put the text that waits into its field. */
	fillHeld(worktreeId: string, kind: GenerateKind): void;
	/** Drop the text that waits, or a failure shown. */
	dropGenerated(worktreeId: string, kind: GenerateKind): void;
	/**
	 * For the one-click dialog: start the worktree's form when there is none,
	 * and have the agent write its title and description, which come back and
	 * go nowhere else. `id` is the run's, for `stopRun`. Never throws.
	 */
	writePullRequest(repository: string, worktreeId: string, id: string): Promise<GenerateTextResult>;
	/** Stop a run started with `writePullRequest`. */
	stopRun(id: string): void;
	/**
	 * Read the chops of a repository, named by the path of its primary
	 * checkout, into `chops`. The latest read wins, and another repository
	 * starts afresh. Never throws.
	 */
	readChops(repository: string): Promise<void>;
	/**
	 * Read the bots of a repository, named by the path of its primary
	 * checkout, into `bots`. The latest read of each repository wins; its
	 * log, skip list, and items stay. Never throws.
	 */
	readBots(repository: string): Promise<void>;
	/**
	 * Turn a bot on. An approved bot turns on at once. Otherwise its file is
	 * read and shown first, in the approval dialog, for the pair of digests
	 * the list gave while it was read. Never throws.
	 */
	turnBotOn(repository: string, name: string): Promise<void>;
	/** Show a bot's file in the approval dialog again, for a bot that is on but changed since it was approved. Never throws. */
	askBotApproval(repository: string, name: string): Promise<void>;
	/** Approve the pair of digests the dialog was shown for and turn the bot on, then read the bots again. Never throws. */
	approveAndTurnOnBot(repository: string, bot: ListedBot): Promise<BotApproveResult>;
	/** Turn a bot off, keeping its approval. Never throws. */
	turnBotOff(repository: string, name: string): Promise<void>;
	/** Write a new bot file from a template with Timber, read the bots again, and open the file in a file tab of the primary checkout. Never throws. */
	createBot(repository: string, template: string, name: string): Promise<BotNewResult>;
	/** Open a bot's file in a file tab of the primary checkout, to edit it there. */
	openBotFile(repository: string, name: string): void;
	/** Take an issue key off a bot's skip list, here and in the engine's records, so its next check may take it again. */
	retryBotKey(repository: string, bot: string, key: string): void;
	/** Put away a bot's item that needs the person. */
	dismissBotItem(repository: string, bot: string, key: string): void;
	/**
	 * Start the bot's agent in the worktree a staged item names, with the
	 * bot's prompt (`Engine.startBotAgent`), and put the item away once it
	 * started. The agent is the one the bot names, or the default agent; a
	 * named agent that is not in Settings is an error, never another agent.
	 * The session gets its real size once its pane shows. Never throws.
	 */
	startBotItem(repository: string, item: BotItem, size: { cols: number; rows: number }): Promise<void>;
	/**
	 * Read the Slack state of each bot with a `slack` block, as the latest
	 * list gave them, into `bots`. A read superseded by a later one is
	 * dropped; a bot whose read failed keeps its old state. Never throws.
	 */
	readSlackStates(repository: string): Promise<void>;
	/** Connect Slack's first step (`Engine.slackConnectStart`), then read the Slack states again. Tokens are passed on, never kept. Never throws. */
	startSlackConnect(repository: string, bot: string, config?: SlackConfigTokens): Promise<SlackConnectStartResult>;
	/** Connect Slack's last step (`Engine.slackConnectFinish`); once connected, read the bots again, as the file changed. Tokens are passed on, never kept. Never throws. */
	finishSlackConnect(repository: string, bot: string, botToken: string, appToken: string): Promise<SlackConnectFinishResult>;
	/** Forget a bot's Slack tokens on this machine and read the bots again; a failure shows in a toast. Never throws. */
	disconnectSlack(repository: string, bot: string): Promise<void>;
	/** The people of a bot's Slack workspace, for the Callers picker. Never throws. */
	readSlackMembers(repository: string, bot: string): Promise<SlackMembersResult>;
	/** Add member IDs to a bot's callers in its file, then read the bots again. Never throws. */
	addSlackCallers(repository: string, bot: string, members: readonly string[]): Promise<SlackAddCallersResult>;
	/** Add a line to a bot's log, keeping its latest 50. The runner writes its own; this is for tests and later work. */
	noteBotLog(repository: string, bot: string, text: string): void;
	/** Put an issue key on a bot's skip list in the window. The engine keeps the one a failed take adds. */
	skipBotKey(repository: string, bot: string, key: string): void;
	/** Add an item that needs the person, in place of the bot's earlier one for the same issue. Raises no notification. */
	addBotItem(repository: string, item: BotItem): void;
	/**
	 * Run a chop in a worktree, named by its repository and identity, as
	 * `Engine.runChop` does, and show its session. A command runs in a new
	 * session named after it. A prompt goes where `target` says: a running
	 * agent session, or a new agent with `{ session: null }`. Without a
	 * target it goes to a new agent when none runs in the worktree, to the
	 * only one when it does not wait on the person, and otherwise the Send
	 * prompt dialog asks (`promptTarget`). With no agent saved in Settings,
	 * a prompt is put on the clipboard instead. A repository chop whose text
	 * was not approved opens the dialog that shows it; `approve` is the text
	 * confirmed there. No new session starts while another one starts in the
	 * worktree, or in a folder being deleted. Why a new session did not start
	 * shows in `terminalProblem`, and why a prompt did not go to a running
	 * agent in a toast. `text`, when given, is typed or sent in place of the
	 * chop's own text, once: the person edited it just before this run. It
	 * goes through the same questions, and a repository chop's own text is
	 * still the one approved. It is noted as the repository's last chop
	 * (`lastChops`). Never throws.
	 */
	runChop(repository: string, worktreeId: string, chop: string, size: { cols: number; rows: number }, options?: RunChopOptions): Promise<void>;
	/**
	 * Type a command chop of the session's repository into a running session,
	 * with no Enter, as `Engine.pasteTerminal` does. A toast says when it
	 * could not. Never throws.
	 */
	insertChop(sessionId: string, chop: string): Promise<void>;
	/**
	 * Read the ports of a worktree, named by the path of its repository and
	 * its identity, into `ports` and `portClashes`. A hidden window's answer
	 * changes nothing. The latest read of each worktree wins. Never throws.
	 */
	readPorts(repository: string, worktreeId: string): Promise<void>;
	/**
	 * Open the diff of a file of `changes` in a diff tab of its worktree's
	 * panes, show it, and read the diff (issue 746). A diff open already shows
	 * its tab; otherwise a single click replaces the focused pane's preview
	 * tab, and `sticky` (a double click) opens a normal tab. Never throws.
	 */
	selectChangedFile(file: FileChangeTarget, sticky?: boolean): Promise<void>;
	/**
	 * Open the diff of the file after (`1`) or before (`-1`) the shown diff
	 * tab's file, among the files the Changes view lists through its filter,
	 * going round at either end, in that same tab; a file another diff tab
	 * shows already shows there. Answers the file opened, or null when there is no
	 * other. Never throws.
	 */
	stepChangedFile(step: 1 | -1): Promise<FileChange | null>;
	/**
	 * Mark a listed file of `changes` Viewed, or not, as it was not. Marking
	 * it opens the next file (see `stepChangedFile`), which it answers; null
	 * when it opened none. It stays viewed until its version changes, while
	 * the window is open.
	 */
	toggleViewed(file: FileChange): Promise<FileChange | null>;
	/** Keep what is typed in the Changes view's "Filter files" box for a worktree. */
	setChangesFilter(worktreeId: string, text: string): void;
	/**
	 * Compare the worktree of `changes` with its base or with its last commit,
	 * remember that for the worktree in the layout, and read the files again.
	 * A diff tab closes: its file is listed in the other comparison apart.
	 * Never throws.
	 */
	compareChanges(compare: Comparison): Promise<void>;
	/** Lay a diff tab's lines out in one column or side by side, for every worktree, and remember that in the layout. */
	chooseDiffLayout(layout: DiffLayout): void;
	/**
	 * Keep a review note on lines of a diff of a worktree. Answers why it was
	 * not kept, or null. Nothing is sent: notes wait in `reviews`.
	 */
	addReviewNote(worktreeId: string, note: Omit<ReviewNote, "id" | "outdated">): string | null;
	/** The Base comparison opened for a worktree: read its pull request's review comments unless they are kept for its branch. */
	openReviewComments(repositoryPath: string, worktreeId: string): Promise<void>;
	/** Read a worktree's review comments again, as Refresh does, with the Timber command it shows. */
	refreshReviewComments(repositoryPath: string, worktreeId: string): Promise<void>;
	/** Change what a kept note says. Answers why it was not changed, or null. */
	editReviewNote(worktreeId: string, id: string, text: string): string | null;
	deleteReviewNote(worktreeId: string, id: string): void;
	/** Forget every note of a worktree without sending them. */
	discardReview(worktreeId: string): void;
	/**
	 * Show the file and lines of a note in a diff tab of the worktree it
	 * shows, in the note's comparison. Answers why it cannot, such as a file
	 * no longer listed there, or null. Never throws.
	 */
	showReviewNote(worktreeId: string, id: string): Promise<string | null>;
	/** The note was brought into view. */
	reviewNoteShown(): void;
	/**
	 * The review of a worktree as it would be pasted, after the diff of every
	 * noted file was read again so that changed lines are marked outdated.
	 * Null when the worktree has no notes. Never throws.
	 */
	prepareReview(worktreeId: string): Promise<string | null>;
	/**
	 * Paste `message`, as the preview showed it, into an agent session of the
	 * worktree as one bracketed paste. Once it was pasted, the worktree's
	 * notes are gone, the dialog closes, a toast says so, and the session
	 * shows. Never throws.
	 */
	sendReview(worktreeId: string, sessionId: string, message: string): Promise<PasteResult>;
	/**
	 * Start the default agent (the one the repository names, or the first
	 * saved agent found, looked for again now) as a new session of the worktree, to paste `message`, as the preview showed it, once the agent
	 * is ready, with no Enter (`OpenTerminalRequest.review`). Once started,
	 * the dialog closes, the session shows, saying it waits, and a toast says
	 * so. Once pasted, the notes that were sent are gone, unless changed
	 * meanwhile, and a toast says to press Enter there; when it is not
	 * pasted, the notes stay and a toast says why. Nothing starts while
	 * another session starts in the worktree, while another agent there waits
	 * to paste a review, in a folder being deleted, or with no default agent. Answers why nothing
	 * started, or null. Never throws.
	 */
	startReviewAgent(worktreeId: string, message: string, size: { cols: number; rows: number }): Promise<string | null>;
	/** Put `message` on the clipboard and close the dialog. The notes stay. Answers whether it was copied. */
	copyReview(message: string): Promise<boolean>;
	/** As `sendReview`, for the decisions on a branch's review (issue 662): the notes stay, and the Send decisions dialog closes. */
	sendDecisions(worktreeId: string, sessionId: string, message: string): Promise<PasteResult>;
	/** As `startReviewAgent`, for the decisions on a branch's review: the new agent is given no notes, so none go. */
	startDecisionsAgent(worktreeId: string, message: string, size: { cols: number; rows: number }): Promise<string | null>;
	/** As `copyReview`, for the decisions on a branch's review. */
	copyDecisions(message: string): Promise<boolean>;
	/** Copy a link to the review a worktree's Review tab shows, at the round shown, and say so (issue 676). */
	copyReviewLink(worktreeId: string): Promise<void>;
	/** Where a review link leads, reading only the listed repositories' remotes (issue 676). */
	resolveReviewLink(text: string): Promise<ReviewLinkResolution>;
	/** Open a place a review link led to: select the worktree, show its Review tab at the link's round, and sync it. */
	openReviewLink(place: ReviewLinkPlace, text: string): Promise<void>;
	/**
	 * Read a worktree's branch review into `reviewTabs` with no network (`Engine.readReview`), and, with background fetching on, sync it once
	 * the first time it shows this run. The Review tab shows when it found one. Nothing is asked of a Timber without `__app-review`. Never throws.
	 */
	lookReview(repository: string, worktreeId: string): void;
	/** Fetch, merge, and push a worktree's review (`timber __app-review sync`), as Fetch, Push decisions, and Retry do. A failure is a toast and stays on the sync bar. Never throws. */
	syncReview(worktreeId: string): Promise<void>;
	/**
	 * Record the person's own decision on the latest round (`timber __app-review decide`), which saves it locally and pushes. It shows at once,
	 * marked until Timber answers; decisions of a worktree run one at a time, in order. Why it cannot be made, or null. Never throws.
	 */
	decideReview(worktreeId: string, decision: ReportDecision): string | null;
	/** Run a decision Timber did not save again. */
	retryReviewDecision(worktreeId: string, slug: string): void;
	/** Show a round of the review: the latest, or an older one read from the ref, read-only. Never throws. */
	showReviewRound(worktreeId: string, round: number): Promise<void>;
	/** A shot of the round shown, as a data URL, or why not. Never throws. */
	readReviewShot(worktreeId: string, name: string): Promise<{ ok: true; url: string } | { ok: false; message: string }>;
	/** Open a finding's `path:line` in the worktree's diff tab against the base, its lines in view. Why not, or null. Never throws. */
	openReviewLine(worktreeId: string, path: string, line: number | null, endLine: number | null): Promise<string | null>;
	/** The lines `openReviewLine` brought into view were marked long enough. */
	reviewLineShown(): void;
	/**
	 * Create a worktree with `timber new`. Whatever comes of it, the
	 * repository is read again before this answers, and the worktree Timber
	 * reported is selected when the list has it. The command runs once and is
	 * never retried here. A request that did not get through is a failed result.
	 * `tag`, the id of a saved tag, is given to the worktree when Timber
	 * reports it created one, even by a run that failed after; Work, or none,
	 * gives nothing. With `stay` (Start work while "Show the new worktree
	 * after Start work" is off, issue 701), nothing is selected: the issues
	 * board stays open and is read again, so its card shows the worktree.
	 */
	newWorktree(request: NewWorktreeRequest, tag?: string, options?: StayOption): Promise<WorktreeCommandResult>;
	/**
	 * Open a branch or a worktree with `timber open`. Reads the repository
	 * again and selects as `newWorktree` does. `tag`, as there, is given only
	 * to a worktree this run created, never to one that was there already.
	 */
	openWorktree(request: OpenWorktreeRequest, tag?: string): Promise<WorktreeCommandResult>;
	/**
	 * The branches of a repository to offer for picking. Null when they could
	 * not be read, which only means there is nothing to pick from.
	 */
	listBranches(repository: string): Promise<BranchSuggestion[] | null>;
	/**
	 * The named workflows Timber offers for a repository, to pick from when
	 * creating a worktree. Never throws: an engine that could not answer is a
	 * failure with the reason.
	 */
	listWorkflows(repository: string): Promise<WorkflowList>;
	/**
	 * Read a repository's named workflows into `workflowLists`, for the
	 * Workflows view. The latest read of each repository wins. Never throws.
	 */
	readWorkflowList(repository: string): Promise<void>;
	/** The issue trackers a repository has set up, for the New worktree dialog, kept once read. Never throws: a failed request is a failure with a message, or the trackers read before. */
	readIssueTrackers(repository: string): Promise<IssueTrackers>;
	/** The issue trackers kept for a repository, read ahead while it is selected, or undefined. */
	keptIssueTrackers(repository: string): IssueTrackers | undefined;
	/** One list of the New worktree dialog's issue suggestions as kept for the repository, read ahead while it is selected, or undefined. */
	keptSuggestionList(request: SuggestionListRequest): IssueListResult | undefined;
	/** Read one list of the suggestions again, and keep it. An offline or failed read answers with the kept list, when there is one. Never throws. */
	readSuggestionList(request: SuggestionListRequest): Promise<IssueListResult>;
	/** Issues matching typed text, for suggestions in the New worktree dialog. Never throws: a failed request is a failure with a message. */
	searchIssues(request: IssueSearchRequest): Promise<IssueSearchResult>;
	/** One list of a tracker's issues, for the issues board and the New worktree dialog's opening list. Never throws: a failed request is a failure with a message. */
	listIssues(request: IssueListRequest): Promise<IssueListResult>;
	/**
	 * Timber's settings for one scope, for the Settings dialog, read by
	 * Timber. Read-only. Never throws: an engine that could not answer is a
	 * failed read with the reason.
	 */
	readTimberSettings(request: TimberSettingsRequest): Promise<TimberSettingsReadResult>;
	/**
	 * Save one scope's settings through Timber. Runs once and is never retried.
	 * Once saved, the repository, or with machine defaults every repository,
	 * is read again before this answers, so a setup prompt goes at once.
	 * Never throws: an engine that could not answer is a failure that says
	 * what came of the save is unknown.
	 */
	saveTimberSettings(request: TimberSettingsSaveRequest): Promise<TimberSettingsSaveResult>;
	/** Check a login through Timber, saving nothing. Never throws, as above. */
	checkTimberConnection(request: TimberConnectionCheckRequest): Promise<TimberConnectionCheckResult>;
	/**
	 * Open a dialog over the window, in place of the one that is open. Pull,
	 * where the Pull setting skips its dialog, runs at once instead (see
	 * `syncOptionsOf` in ./state.ts): a toast says how it ended, and a refusal
	 * or a failure opens the dialog on what Git said. Nothing happens while
	 * such a pull already runs in the worktree.
	 */
	openDialog(request: DialogRequest): void;
	closeDialog(): void;
	/**
	 * Open the command palette. It never takes the place of another dialog,
	 * and it is not offered until Timber is ready, as no dialog is.
	 */
	openPalette(): void;
	/** Close the command palette. Any other dialog stays open. */
	closePalette(): void;
	/** Open the command palette, or close it when it is open. Nothing happens while another dialog or the quit question is open. */
	togglePalette(): void;
	/**
	 * Open the chop search, or close it when it is open. It opens only while
	 * chops are in use (`chopsEnabled`) and no other dialog or the quit
	 * question is open.
	 */
	toggleRunChop(): void;
	/**
	 * Open quick open over the selected worktree's files, or close it when it
	 * is open. It opens only with a worktree selected whose folder is there
	 * (`quickOpenBlockedReason`) and no other dialog or the quit question open.
	 */
	toggleQuickOpen(): void;
	/**
	 * Every file of a worktree, for quick open, the ignored ones as the Files
	 * view shows them (`quickOpenShowsIgnored`). Read-only. Never throws: an
	 * engine that could not answer is a failure with the reason.
	 */
	listWorktreeFiles(worktreeId: string): Promise<WorktreeFilesResult>;
	/**
	 * Open search in files over the selected worktree, or close it when it
	 * is open. It opens only when quick open could (`quickOpenBlockedReason`),
	 * with `start`'s text in the box when given (issue 760), whole words only
	 * when it asks (issue 754).
	 */
	toggleSearchFiles(start?: SearchFilesStart): void;
	/**
	 * The lines of a worktree's files that hold a text, for search in files.
	 * A new search stops the one before, which answers `stopped`. Read-only.
	 * Never throws: an engine that could not answer is a failure with the reason.
	 */
	searchWorktreeText(worktreeId: string, query: string, wholeWord?: boolean): Promise<WorktreeTextSearchResult>;
	/**
	 * Who last changed a line of an open file, from 1, in the text its editor
	 * shows now. Read-only. Never throws: what is not known, as for a file
	 * outside the worktree, is `unknown`.
	 */
	blameLine(fileId: string, shown: string, line: number): Promise<LineBlameResult>;
	/** Stop the search in files still running, if any. */
	stopWorktreeTextSearch(): void;
	/**
	 * Ask Timber what removing a worktree would do. Read-only. Never throws: an
	 * engine that could not answer is a failed preview with the reason.
	 */
	previewDone(request: DonePreviewRequest): Promise<DonePreviewResult>;
	/**
	 * Remove a worktree, approving one preview. The engine is asked exactly
	 * once and nothing is tried again. Whatever came of it, including an
	 * engine that could not answer, the repository is read again before this
	 * answers, because the folder can be gone while the branch remains. Never
	 * throws.
	 */
	applyDone(request: DoneApplyRequest): Promise<DoneApplyResult>;
	/**
	 * Remove a worktree in the background, approving one preview: `applyDone`,
	 * kept in `removals` while it runs so the worktree's row says so and its
	 * actions are off. Null, with nothing run, while a removal of that
	 * worktree runs already. Removals of other worktrees run at the same time.
	 *
	 * Once it starts, the Done dialog of that worktree closes, so the rest of
	 * the window is free while Timber works. When it worked, the record goes
	 * and a toast says so with `toast`. When it failed, the record stays as a
	 * failure until it is dismissed, and unless the Done dialog of that
	 * worktree is open again a toast points at it. With `announce` false no
	 * toast is shown either way, for a caller that says how a batch ended.
	 * A removal that Clean up merged queued (`waiting`) may start. Never
	 * throws.
	 */
	removeWorktree(request: { repository: string; worktree: Worktree; preview: string; toast: string; announce?: boolean }): Promise<DoneApplyResult | null>;
	/**
	 * Clean up merged: remove these worktrees of one repository one at a
	 * time, each approving its own preview, so scripts that run before
	 * deletion never compete. A second run, in this repository or any other,
	 * starts once the one before ended, so a group's Clean up merged, one run
	 * per repository, removes one worktree at a time across all of them. All of them are queued (`waiting`) at once, so
	 * their actions are off until their turn. Before each turn the worktree
	 * is looked up in the list as it is then: one that left it is passed
	 * over. Running sessions do not hold one back: as for Done, they end once
	 * Timber reports the worktree removed, and a failed removal keeps them.
	 * A failure stays as that worktree's record, as for Done, and never
	 * stops the others. One toast says how the run ended. Never throws.
	 */
	cleanUpMerged(request: { repository: string; items: readonly { worktree: Worktree; preview: string; shown: DonePreview }[] }): Promise<void>;
	/** Put away a failed removal, once the person has seen it. A running one stays. */
	dismissRemoval(repository: string, path: string): void;
	/**
	 * Start another session in a worktree, the shell or the agent that
	 * `request.agent` names, and choose its chip. Every agent starts through
	 * here: `newWorktree` and `openWorktree` never start one. The session shows in
	 * `terminals`; why none started shows in `terminalProblem`, with the
	 * command that failed. One request at a time per worktree, so a double
	 * click starts one. Never throws.
	 */
	openTerminal(request: OpenTerminalRequest): Promise<void>;
	/**
	 * Rebase a worktree with `timber rebase --result-file` and answer how it
	 * ended (see `RebaseResult`). The engine is asked once, and never again by
	 * itself. The repository is read again before this answers, whatever the
	 * outcome, even when the engine did not answer, because a rebase that
	 * stopped or failed can have changed the branch. Never throws: an engine
	 * that does not answer is a failure that says what it did is unknown. A
	 * rebase that stopped on conflicts is left as Git left it.
	 */
	rebaseWorktree(request: RebaseRequest): Promise<RebaseResult>;
	/**
	 * Run a sync action, Pull or Push, and answer how it ended (see
	 * `SyncActionResult`). The engine is asked once. The repository is read
	 * again after every outcome, so the row's counts follow at once.
	 */
	runSyncAction(request: SyncActionRequest): Promise<SyncActionResult>;
	/**
	 * Save a worktree's base with `timber base --set --result-file` and answer
	 * how it ended (see `SetBaseResult`). The engine is asked once, and never
	 * again by itself. Once a base is saved, the worktree compares with its
	 * base in the Changes view, as the person's choice; so does one whose
	 * answer was lost but whose list read again shows a new base. The
	 * repository is read again before this answers, whatever the outcome, so
	 * the header, the row, and the Changes view show what Timber saved. Never
	 * throws.
	 */
	setWorktreeBase(request: SetBaseRequest): Promise<SetBaseResult>;
	/**
	 * Start the Pull request tab's form for a worktree with no pull request
	 * yet, once: the base starts as the saved one in the form Timber takes,
	 * and the title as the branch until the last commit's subject is read,
	 * unless the person typed one first. A form already started is kept.
	 */
	startPullRequestForm(repository: string, worktree: Worktree): void;
	/** Change what is typed in a worktree's form, by worktree id. Ignored while it runs. Clears the last failure. */
	editPullRequestForm(worktreeId: string, change: Partial<PullRequestFields>): void;
	/**
	 * Run `timber pr` for a worktree's form, once. While it runs, a second
	 * call does nothing. The repository and its pull requests are read again
	 * after every outcome that ran, since even a failure can come after the
	 * push, so the tab shows a created pull request as soon as the host lists
	 * it. Created: a toast. Already open: a note above it. Reviewers Timber
	 * could not request stay in the form under either, until put away or the
	 * next run. Refused or failed: the failure stays in the form for a retry.
	 * Never throws. Answers what the ending shows, or null when nothing ran.
	 * Without `announce` the caller shows the toast. With
	 * `text`, that title and description run in place of the form's, which
	 * stay as typed, and the caller shows a failure.
	 */
	createPullRequest(worktreeId: string, options?: { announce?: boolean; text?: { title: string; body: string } }): Promise<PullRequestCreationView | null>;
	/** Put away the reviewers a worktree's last run could not request. */
	dismissReviewerFailures(worktreeId: string): void;
	/**
	 * Restore a backup into a new worktree, once. The repository is read again
	 * after every outcome, and a recovery worktree that is complete is
	 * selected. One left behind by a partial restore is never selected.
	 */
	restoreBackup(request: BackupRestoreRequest): Promise<BackupRestoreResult>;
	/** Delete one backup, once. Its repository's backups are read again after every outcome. */
	deleteBackup(request: BackupDeleteRequest): Promise<BackupDeleteResult>;
	/** A repository's saved arena presets, by name and tool. Never throws. */
	listArenaPresets(repository: string): Promise<ArenaPresetList>;
	/** The reviews on a repository's review remote (`timber review list`), for Settings, Repository, Reviews. Never throws. */
	listReviews(repository: string): Promise<ReviewList>;
	/** Delete one branch's review for everyone, once (`timber review delete`). Never throws, and never retried. */
	deleteReview(request: ReviewDeleteRequest): Promise<ReviewDeleteResult>;
	/** The native arena tools of the Timber found. Never throws. */
	listArenaTools(repository: string): Promise<ArenaToolList>;
	/** The models Timber knows for one arena tool, to suggest. Never throws. */
	listArenaModels(request: { repository: string; tool: string }): Promise<ArenaModelList>;
	/** Compare an arena's attempts with Timber. Read-only. Never throws. */
	inspectArena(request: { repository: string; arena: string }): Promise<ArenaInspection>;
	/**
	 * Create an arena, once. The repository and its arenas are read again
	 * after every outcome. When every attempt is ready, the first attempt is
	 * selected and the result answers at once, with `agentsStart`: whether
	 * the repository's agent starts by itself (`[agent] enabled`, issue 781),
	 * read through Timber beside the create, true when it cannot be read.
	 * Then, in the background, each attempt that has an agent and no session
	 * yet gets its own, started as Timber says (see `startAttemptAgent`), one
	 * after another; one that does not start says so in a toast. When the
	 * agent does not start by itself, none starts, and each attempt offers
	 * Start agent. After a failure nothing starts. Never throws.
	 */
	newArena(request: NewArenaRequest, tag?: string): Promise<NewArenaOutcome>;
	/** Keep one attempt of an arena, once. The repository and its arenas are read again after every outcome. Never throws. */
	pickArena(request: PickArenaRequest): Promise<PickArenaResult>;
	/**
	 * Start an arena attempt's agent in its own session, with the command
	 * Timber gives for it, and show it, as `openTerminalIn` does. With
	 * `stay`, as from an arena's dashboard, nothing else changes: what shows
	 * stays, and the session starts at 80 by 24, as the attempts of a new
	 * arena after the first do, until its worktree shows. The worktree must
	 * be listed. Never throws.
	 */
	startAttemptAgent(request: { repository: string; worktree: string; arena: string; attempt: string }, stay?: boolean): void;
	/**
	 * Start a plain shell session in a worktree and show it: select the
	 * worktree and show the Workspace tab, as `startSessionsIn` does.
	 * Used by the Rebase dialog's Open a terminal here, and by Open terminal
	 * here in a worktree's menus. Not in the list: nothing starts. Never throws.
	 */
	openTerminalIn(repository: string, worktreePath: string): void;
	/** Put a listed worktree's path on the clipboard, and say so in a toast (issue 336). Never throws. */
	copyWorktreePath(repository: string, worktreePath: string): Promise<void>;
	/**
	 * Show a listed worktree's folder in the file manager (issue 336). Nothing
	 * while Timber removes it; a toast says why when it is not shown. Never throws.
	 */
	showInFileManager(repository: string, worktreePath: string): Promise<void>;
	/**
	 * Hand a worktree's paused rebase to Timber's configured `[agent]`: a
	 * session that runs `timber rebase --resolve` there
	 * (`OpenTerminalRequest.timberRebaseResolve`), shown as `openTerminalIn`
	 * does. Timber backs the worktree up, starts its agent in that session,
	 * and asks before continuing. `note`, when it is not blank, goes to Timber
	 * as `--resolve-note`, as typed; Timber trims it. While one such session
	 * still runs there, it is shown instead, and a toast says so. Why nothing
	 * started shows in the pane, as for any session. After any request already being answered
	 * there, never dropped. Not in the list, or being removed: nothing starts,
	 * and a toast says so. Never throws.
	 */
	resolveRebaseConflicts(repository: string, worktreePath: string, note: string): Promise<void>;
	/**
	 * Send a paused rebase's conflicts to an agent of the worktree, or a new
	 * one, the default agent (issue 779), for a repository whose Timber has no
	 * resolve handoff. The target is checked first. Then Timber backs the
	 * worktree up (`backupPausedRebase`), and the backups are read again. Only
	 * once the backup is made is the prompt pasted, with no Enter, into the
	 * agent picked, or into the new agent once it is ready. Nothing is sent
	 * when the backup is not made, and the answer says why. Once pasted or
	 * started, the dialog closes, the session shows, and a toast names the
	 * backup. Never throws.
	 */
	sendRebaseConflicts(request: RebaseConflictsSend): Promise<RebaseConflictsSent>;
	/**
	 * Start the sessions the New worktree dialog asks for in a worktree it
	 * opened, as `openTerminal` does: select the worktree and show the
	 * Workspace tab, where each session or why it did not start shows. With
	 * `setup`, the worktree's setup scripts run first in a session of their
	 * own (`timberWorktreeSetup`), with `workflow` when the worktree was made
	 * with one. With `agent`, that agent starts beside it at once, and its
	 * pane shows: one from the saved Settings by name, or a workflow's agent
	 * (`workflowAgent`), which the main process reads again from Timber.
	 * When Timber's agent settings for that run say `wait_for_setup = true`
	 * (`readSetupWait`, read beside the setup session's start), the agent
	 * starts only once setup ended with exit code 0; when setup failed, was
	 * closed, or did not start, it does not start and a toast says why and
	 * how to start it. The wait is kept in memory only. With `shell` and no
	 * agent, a shell starts after setup is there, as an agent would, never
	 * waiting. The worktree is looked up as `newWorktree` selects it.
	 * With `stay` (issue 701), the sessions start in the background: the
	 * selection, the tab, and the keyboard stay where they are, and a setup
	 * or agent session that does not start says so in a toast, since its
	 * pane is not on screen.
	 * Answers at once, without waiting for the sessions: false when the list
	 * does not have the worktree, and then nothing starts. Never throws.
	 */
	startSessionsIn(repository: string, worktree: ReportedWorktree, sessions: { setup: boolean; workflow?: string; agent: SessionAgent | null; shell?: boolean }, options?: StayOption): boolean;
	/**
	 * Read whether an agent started beside a new worktree's setup waits for it
	 * (`wait_for_setup`), from the settings that apply to the repository
	 * through Timber, and keep it in `setupWaits`, with whether the agent
	 * starts by itself in `agentStarts`. Null, and nothing kept, when Timber
	 * could not read them. Never throws.
	 */
	readSetupWait(repository: string): Promise<SetupWait | null>;
	/**
	 * Choose the chip of a session in its worktree, so its pane shows. The
	 * other sessions keep running. Nothing happens for a session that is gone.
	 * A sleeping chip of the last run (a `SavedChip` id) is chosen the same
	 * way, and starts, unless `wake` is false: closing the chosen chip chooses
	 * the one beside it, which stays asleep.
	 */
	showSession(id: string, wake?: boolean): void;
	/**
	 * Start a sleeping chip of the last run, the one chosen in its worktree,
	 * again after a start that failed: the agent back in its conversation, or
	 * the shell. Nothing happens for a chip that is not chosen, or started.
	 * Never throws.
	 */
	startSavedChip(id: string): Promise<void>;
	/**
	 * Ask why each of these sessions could not be put to sleep now (issue
	 * 533), for Sleep and Snooze to be off with the reason. The answer goes
	 * to `sleepRefusals`. Never throws.
	 */
	checkSleepable(ids: readonly string[], fresh?: boolean): Promise<void>;
	/**
	 * Put a session to sleep (issue 533): it ends, and its chip sleeps in its
	 * place until Start opens it again, an agent in its conversation. One
	 * that could not come back keeps running, and why shows in the pane.
	 * Never throws.
	 */
	sleepSession(id: string): Promise<void>;
	/**
	 * Snooze a worktree (issue 533): every session of it sleeps, and the
	 * worktree is marked snoozed, so selecting it starts nothing. Ended
	 * sessions are closed. None sleeps unless all can. Never throws.
	 */
	snoozeWorktree(worktreeId: string): Promise<void>;
	/** Wake a snoozed worktree: every sleeping chip of it starts, one after another. Never throws. */
	wakeWorktree(worktreeId: string): Promise<void>;
	/**
	 * Bring a session to the person, as a click on its desktop notification
	 * does: select its worktree, show the Workspace tab and its chip, and ask
	 * its terminal to take the keyboard (see ../terminal-focus.ts). Nothing happens for
	 * a session that is gone.
	 */
	revealSession(id: string): void;
	/**
	 * Bring the next session that needs the person, or else that finished, as
	 * the title bar item and its shortcut do: every Needs you session, the one
	 * that has waited longest first, then every finished one not seen yet,
	 * the one that finished first first, in any repository (see
	 * ../waiting.ts). It goes to the one after the session on screen when that
	 * one is in the list, or else to the first. Shown as `revealSession` does.
	 * Nothing happens, and the answer is false, when there is none, while a
	 * dialog or the quit question is open, or while Timber is not ready.
	 */
	jumpToWaiting(): boolean;
	/**
	 * Bring the next working agent, as the next-working shortcut does: every
	 * working agent session, the one that has worked longest first, in any
	 * repository (see ../working-agents.ts). It goes to the one after the
	 * session on screen when that one is in the list, wrapping around, or else
	 * to the first. Shown as `revealSession` does. Nothing happens, and the
	 * answer is false, when none works, while a dialog or the quit question is
	 * open, or while Timber is not ready.
	 */
	jumpToWorking(): boolean;
	/**
	 * Show the session `step` chips away from this one in its worktree,
	 * wrapping around, for the keys that switch sessions from a terminal.
	 */
	stepSession(id: string, step: 1 | -1): void;
	/**
	 * Give a session another name. Answers whether the engine took it: a name
	 * with nothing in it, a session that is gone, or an engine that did not
	 * answer leaves the name as it was. Never throws.
	 */
	renameTerminal(id: string, name: string): Promise<boolean>;
	/**
	 * End a session and take it away, running or exited. The others are left
	 * alone. A sleeping chip is forgotten, here and in the save at quit.
	 * Never throws.
	 */
	closeTerminal(id: string): Promise<void>;
	/**
	 * Draw what a session printed: first what the engine kept, then every new
	 * part, each once and in order. `draw` calls `done` once it has drawn, so
	 * the engine sends no more than the pane keeps up with. Returns a
	 * function that stops drawing. `sized` hears the size the session's
	 * pseudo terminal had when what the engine kept was read, before it is
	 * drawn, for a view that draws at that size rather than fitting it.
	 */
	watchTerminal(id: string, draw: (draw: Draw, done: () => void) => void, sized?: (size: { cols: number; rows: number }) => void): () => void;
	/** Pass typed or pasted text on to a session. */
	writeTerminal(id: string, data: string): void;
	resizeTerminal(id: string, cols: number, rows: number): void;
	/** Put text from a terminal on the clipboard. Never throws. */
	copyText(text: string): Promise<void>;
	/** The clipboard's text, for pasting into a terminal. Null when there is none or it cannot be read. */
	pasteText(): Promise<string | null>;
	/** Open a web link from a terminal in the person's browser. Never throws. */
	openLink(url: string): Promise<void>;
	dismissTerminalProblem(): void;
	/**
	 * Put away the setup prompt of a repository, named by the path of its
	 * primary checkout, and remember that for the next run. The repository
	 * works as before; Settings > Repository, or `timber setup` in a terminal, still sets it up.
	 */
	dismissSetup(repository: string): void;
	/** Write a theme to a file in a folder the person picks. A failure to ask is a failed answer. */
	exportTheme(theme: Theme): Promise<ExportThemeResult>;
	/** Read a theme from a file the person picks. Saves nothing. A failure to ask is a refusal with the reason. */
	importTheme(): Promise<ImportThemeResult>;
	/** Ask for a sound file of the person's own. Saves nothing. A failure to ask is a refusal with the reason. */
	chooseSoundFile(): Promise<ChooseSoundResult>;
	/** Play a sound as a preview. A failure to ask counts as failed. */
	playSound(choice: SoundChoice): Promise<SoundOutcome>;
	/** Whether this copy of the app can uninstall itself, and what that would do. A failed read says why in `reason`. */
	uninstallPlan(): Promise<UninstallPlan>;
	/** Where the phone bridge stands. A failed read says why in `problem`. Never throws. */
	phoneBridgeStatus(): Promise<PhoneBridgeStatus>;
	/** Let phones connect or not, at once. Answers with the status after. A failure to ask says why in `problem`. */
	setPhoneBridge(request: { enabled: boolean }): Promise<PhoneBridgeStatus>;
	/** The paired phones. A failed read answers none. */
	listPhones(): Promise<PairedPhone[]>;
	/** Remove the app from this computer. The app quits right after a good answer, unless the answer has something to tell. */
	uninstall(request: UninstallRequest): Promise<UninstallResult>;
	/** Whether sessions can be kept running when the app quits, and how many a host of another version holds. A failed read says so in `reason`. Never throws. */
	keptSessionsPlan(): Promise<KeptSessionsPlan>;
	/** End every session the session host holds, and the host. A failed ask says why. Never throws. */
	stopKeptSessions(): Promise<StopKeptResult>;
	/** Whether this copy of the app can restart itself. A failed read says why in `reason`. Never throws. */
	restartPlan(): Promise<RestartPlan>;
	/**
	 * Quit, ending every terminal, and start the app again. The window asks
	 * first while terminals run. No answer may come back when it works, as
	 * the app is gone; a lost answer that the window lives to see is a
	 * failure. Never throws.
	 */
	restart(): Promise<RestartResult>;
	/** Look for a newer release of the app now. What it finds arrives in `appUpdate`. Never throws. */
	checkForAppUpdate(): Promise<void>;
	/**
	 * Restart into the downloaded update. While sessions run it does nothing
	 * and says so, unless `endSessions` says the person agreed. No answer may
	 * come back when it works, as the app is gone. Never throws.
	 */
	installAppUpdate(request: AppUpdateInstallRequest): Promise<AppUpdateInstallResult>;
	/**
	 * Restart to update was pressed: while sessions run, ask first (in
	 * `appUpdateStep`); otherwise restart into the update. With `endSessions`
	 * the person agreed that the sessions end.
	 */
	restartForUpdate(endSessions: boolean): Promise<void>;
	/** The person did not agree to end the sessions: back to Restart to update. */
	cancelUpdateRestart(): void;
	/** The person said Later to the downloaded update: the banner goes away until another version is ready. */
	appUpdateLater(): void;
	/** The person agreed to quit while terminals run. `stopKept` ends the kept sessions too. */
	confirmQuit(stopKept?: boolean): Promise<void>;
	/** The person chose to keep the app open. */
	cancelQuit(): void;
}

/** How the window is, as the page sees it. */
export interface WindowState {
	visible: boolean;
	focused: boolean;
}

/** How long an answer that may read better later (offline, a failure) is kept before the tab reads again. */
const READ_REVIEWERS_AGAIN_MS = 60_000;

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Words for an engine that did not answer: "The app did not hear <what>: <the error><then>". */
/**
 * A removal's failure, led by the review when the remote would not delete it:
 * Timber reports that after the worktree and branch are gone (issue 688).
 */
function failureWithReview(result: Extract<DoneApplyResult, { outcome: "failed" }>): TimberFailure {
	const { review, failure } = result;
	return review?.kind === "failed" ? { ...failure, diagnostic: `${describeReviewOutcome(review)}. ${failure.diagnostic}` } : failure;
}

function notHeard(what: string, error: unknown, then = ""): string {
	return `The app did not hear ${what}: ${messageOf(error)}${then}`;
}

/** A failure for an engine that did not answer, so there is no command and no output to show. */
function notHeardFailure(what: string, error: unknown, then = ""): TimberFailure {
	return { command: null, diagnostic: notHeard(what, error, then), output: null };
}

/** `schedule` is how the store waits before it takes a toast away. Tests pass their own clock. */
/**
 * Changes to a repository come often while an agent works, and each read of
 * its backups runs Timber over every backup. Reads asked for by such changes
 * are at least this far apart for one repository, and the last one asked for
 * meanwhile still happens.
 */
export const BACKUP_READ_SPACING_MS = 15_000;

/** As `BACKUP_READ_SPACING_MS`, for arenas: listing them asks Git about every attempt. */
export const ARENA_READ_SPACING_MS = 15_000;

/**
 * A push seen in a read, or an agent's turn that ended, fetches its
 * repository, so a new pull request shows soon (issue 495). Such fetches of
 * one repository are at least this far apart; triggers meanwhile join one
 * more when the time is up.
 */
export const FETCH_TRIGGER_SPACING_MS = 30_000;

/** How often the file of each file tab that shows is checked on disk, so an agent's edit shows by itself. */
export { FILE_CHECK_MILLISECONDS } from "./file-viewer";

/** The part of a request that names a new worktree's agent: a saved one, or a workflow's, with the pick it falls back to. */
function agentRequest(agent: SessionAgent, preferences: Pick<AppState["preferences"], "agents" | "multiplexers">): Pick<OpenTerminalRequest, "agent" | "multiplexer" | "workflowAgent"> {
	// A saved name that is a multiplexer, and no agent, starts a multiplexer (names differ across both lists).
	if (agent.kind === "saved" && !preferences.agents.some(saved => saved.name === agent.name) && preferences.multiplexers.some(saved => saved.name === agent.name)) return { multiplexer: agent.name };
	if (agent.kind === "saved") return { agent: agent.name };
	return { workflowAgent: { workflow: agent.workflow, ...(agent.agent === undefined ? {} : { agent: agent.agent }), ...(agent.override === true ? { override: true as const } : {}), ...(agent.override === true && agent.prompt !== undefined ? { prompt: agent.prompt } : {}) } };
}

/** The dialogs that do not open on a worktree Timber is removing. */
const OFF_WHILE_REMOVING: ReadonlySet<DialogRequest["kind"]> = new Set(["adopt-worktree", "done-worktree", "rebase-worktree", "set-base", "sync-action"]);

function offWhileRemoving(request: DialogRequest): request is Extract<DialogRequest, { kind: "adopt-worktree" | "done-worktree" | "rebase-worktree" | "set-base" | "sync-action" }> {
	return OFF_WHILE_REMOVING.has(request.kind);
}

/**
 * Whether a change heard before the sessions were listed stops a Timber
 * session, `session` as last known: it ended or was closed, or setup went on
 * as a shell (`endedSetup`, issue 885).
 */
function stopsTimberSession(session: TerminalSession | undefined, change: TerminalChange): boolean {
	if (change.session?.endedSetup !== undefined) return true;
	return session?.kind === "timber" && (change.session === null || change.session.state.kind !== "running");
}

export function createAppStore(engine: Engine, schedule: Schedule = scheduleWithTimer): AppStore {
	let state = initialState;
	/** Whether the review link waiting at start was asked for, after the first listing. */
	let reviewLinkTaken = false;
	const listeners = new Set<() => void>();
	let lastToast = 0;
	// Numbers each read of who can review, so only the latest one's answer is kept.
	let reviewerReads = 0;
	const toastTimers = new Map<number, () => void>();

	// What the engine was last told through `attend`, and whether to tell it: only between `start` and its stop.
	let windowState: WindowState = { visible: true, focused: true };
	let attended: Attention | null = null;
	/** How many update states were heard, so an answer that crossed a newer one on its way is dropped. */
	let appUpdateChanges = 0;
	let attending = false;
	// What the seen statuses were last kept from, so most updates skip that work.
	let seenFrom: { terminals: readonly TerminalSession[]; onScreen: string | null } = { terminals: initialState.terminals, onScreen: null };

	function attend(): void {
		if (!attending) return;
		const found = selectedWorktree(state);
		const selected = found && timberReady(state) ? found : null;
		const shown = selected ? { repository: selected.repository.path, worktree: selected.worktree.path, id: selected.worktree.id } : null;
		const next: Attention = {
			...windowState,
			selected: shown,
			// The main process keeps the shown chip of each worktree from these, for the save at quit. Only once a chip was
			// chosen there: until then the first one shows by default, and the saved choice still opening must not lose to it.
			session: selected && Object.hasOwn(state.shownSessions, selected.worktree.id) ? shownSession(state, selected.worktree.id)?.id ?? null : null,
			...busyWorktrees(state, shown),
		};
		if (attended && sameAttention(attended, next)) return;
		attended = next;
		try {
			engine.attend(next);
		} catch {
			// The bridge may not be up yet. The next change tells the engine again.
			attended = null;
		}
	}

	/*
	 * A branch marked force-pushed stays marked until the person has seen it:
	 * it showed in the selected worktree while the window showed and had the
	 * focus, and then the selection moved on. A mark that arrives on the
	 * selected worktree stays until the selection moves on. The engine is told
	 * the mark's `at`, so a newer rewrite stays marked.
	 */
	let shownForcePush: (ForcePushSeen & { worktree: string }) | null = null;

	function noteForcePush(): void {
		if (!attending) return;
		const selected = selectedWorktree(state);
		if (shownForcePush && selected?.worktree.id !== shownForcePush.worktree) {
			const { worktree: _left, ...seen } = shownForcePush;
			shownForcePush = null;
			try {
				engine.forcePushSeen(seen);
			} catch {
				// The mark stays, and is seen again next time.
			}
		}
		const sync = selected?.worktree.sync;
		const branch = selected?.worktree.branch;
		if (!selected || !branch || sync?.kind !== "tracking" || !sync.forcePushed || !windowState.visible || !windowState.focused) return;
		if (shownForcePush?.worktree === selected.worktree.id && shownForcePush.at === sync.forcePushed.at) return;
		shownForcePush = { repository: selected.repository.path, worktree: selected.worktree.id, branch, at: sync.forcePushed.at };
	}

	/*
	 * A new review round marks its worktree's row (issue 731) until the
	 * person has seen it: the latest round showed in the selected worktree's
	 * Review tab while the window showed and had the focus. The engine is told
	 * the round the tab showed, which may be older than the listed one while
	 * the tab could not sync: then the row stays marked. Each round is told once.
	 */
	let toldReviewSeen: string | null = null;

	/** After a change: bring the Review tab up to a new round the listing brought, and say a round was seen. */
	function followReviewMarks(change: Partial<AppState>): void {
		if (change.repositories) catchUpReview();
		noteReviewSeen();
	}

	/** The selected worktree and its branch, while its row is marked with a new review round. */
	function markedSelection() {
		const selected = selectedWorktree(state);
		const branch = selected?.worktree.branch;
		return selected && branch && selected.worktree.newReview !== undefined ? { selected, branch } : null;
	}

	/** The round the selected worktree's Review tab shows now, while its row is marked with a new one, or null. */
	function reviewShownNow(): ReviewSeen | null {
		const on = onScreen(state);
		const marked = on.kind === "worktree" && on.tab === "review" ? markedSelection() : null;
		if (marked === null) return null;
		const { selected, branch } = marked;
		const shown = state.reviewTabs[selected.worktree.id];
		const round = shown?.record?.round;
		// An older round picked in the tab is not the new one.
		if (round == null || shown!.round !== null || shown!.branch !== branch) return null;
		return { repository: selected.repository.path, branch, round };
	}

	function noteReviewSeen(): void {
		if (!attending || !windowState.visible || !windowState.focused) return;
		const seen = reviewShownNow();
		// Nothing marked to see: a round marked again later, as after a review deleted and published again, is told again.
		if (seen === null) {
			if (markedSelection() === null) toldReviewSeen = null;
			return;
		}
		const told = JSON.stringify([seen.repository, seen.branch, seen.round]);
		if (told === toldReviewSeen) return;
		toldReviewSeen = told;
		try {
			engine.reviewSeen(seen);
		} catch {
			// The mark stays, and is seen again next time.
			toldReviewSeen = null;
		}
	}

	/** The selected worktree's row has a round its Review tab does not show yet: bring the tab up to it. */
	function catchUpReview(): void {
		const selected = selectedWorktree(state);
		const round = selected?.worktree.newReview?.round;
		if (!selected || round === undefined || !timberReady(state)) return;
		void reviewTabs.catchUp(selected.worktree.id, round, state.preferences.fetch.background);
	}

	/*
	 * Linked issues come from trackers through Timber, one worktree per run,
	 * so they are read as often as pull requests: when a worktree is first
	 * listed with a link or its link changes, and for every linked worktree
	 * of a repository each time a fetch of it ends. `dueIssues` holds the
	 * worktree ids waiting for a read. The reads of one repository run one
	 * after another, so a fetch never starts one tracker request per worktree
	 * at once. Nothing is read while Timber is not ready.
	 */
	const dueIssues = new Set<string>();
	const readingIssues = new Set<string>();
	const linkedWorktrees = (repository: string) =>
		state.repositories.find(candidate => candidate.path === repository && candidate.available)?.worktrees.filter(worktree => worktree.issue?.kind === "linked") ?? [];

	/** Ask the engine about the issue a worktree links to. */
	async function lookUpIssue(repository: string, worktree: Worktree): Promise<IssueLookup> {
		readingIssues.add(worktree.id);
		try {
			return await engine.readIssue({ repository, worktree: worktree.path });
		} catch (error) {
			return { ok: false, message: notHeard("the answer", error) };
		} finally {
			readingIssues.delete(worktree.id);
		}
	}

	const refreshIssues = mergeOverlapping<string>(async repository => {
		for (;;) {
			if (!timberReady(state)) return;
			const next = linkedWorktrees(repository).find(worktree => dueIssues.has(worktree.id));
			if (!next || next.issue?.kind !== "linked") return;
			dueIssues.delete(next.id);
			const { tracker, key } = next.issue;
			const lookup = await lookUpIssue(repository, next);
			// A worktree that left the list, or whose link changed meanwhile, keeps nothing from this read.
			const now = linkedWorktrees(repository).find(worktree => worktree.id === next.id);
			if (!sameLink(now?.issue, { tracker, key })) {
				// The catch-up skipped it while this read ran, so a new link is read next.
				if (now) dueIssues.add(now.id);
				continue;
			}
			update({ issues: { ...state.issues, [next.id]: { tracker, key, lookup: checkedLookup(lookup, tracker, key) } } });
		}
	});

	/** Mark the linked worktrees of a repository whose issue was never read as due. Whether any of them is due. */
	function markIssuesDue(repository: Repository): boolean {
		let due = false;
		for (const worktree of repository.worktrees) {
			if (worktree.issue?.kind !== "linked") continue;
			if (!(worktree.id in state.issues) && !readingIssues.has(worktree.id)) dueIssues.add(worktree.id);
			if (dueIssues.has(worktree.id)) due = true;
		}
		return due;
	}

	/** Forget issues of worktrees no longer listed or linked the same way, and read those never read. */
	function catchUpIssues(): void {
		const linked = linkedIssues(state.repositories);
		const kept = keepEntries(state.issues, (id, entry) => sameLink(linked.get(id), entry));
		if (kept !== state.issues) state = { ...state, issues: kept };
		for (const id of dueIssues) if (!linked.has(id)) dueIssues.delete(id);
		if (!timberReady(state)) return;
		for (const repository of state.repositories) {
			if (repository.available && markIssuesDue(repository)) void refreshIssues(repository.path);
		}
	}

	/** Read every linked issue of a repository again. */
	function issuesDue(repository: string): void {
		for (const worktree of linkedWorktrees(repository)) dueIssues.add(worktree.id);
		void refreshIssues(repository);
	}

	/** How many files with unsaved edits the main process was last told of. */
	let reportedUnsaved = 0;

	/** The bot runner while the store runs (see ./bot-runner.ts). */
	let botRunner: BotRunner | null = null;
	/** A repository added, or Timber found: the bot runner reads the bots of what it has not read yet. */
	function botsHear(change: Partial<AppState>): void {
		if (change.repositories !== undefined || change.timber !== undefined) botRunner?.look(change.timber !== undefined);
	}

	/** The File and diff tabs never show empty, and open files and diffs leave with their worktree. */
	function settleOpenFiles(): void {
		const settled = settleTabs(state);
		if (settled) state = { ...state, ...settled };
		// The editor's memory goes with its file: closed, replaced, or gone with its worktree.
		fileViewer.forgetGoneMemories();
		reportUnsaved();
	}

	/** The main process asks before quitting while any file holds unsaved edits. */
	function reportUnsaved(): void {
		const unsaved = unsavedFileCount(state.files);
		if (unsaved === reportedUnsaved) return;
		reportedUnsaved = unsaved;
		try {
			engine.reportUnsavedFiles(unsaved);
		} catch {
			// Told again with the next change.
			reportedUnsaved = -1;
		}
	}

	/** Viewed marks and filters leave with their worktree. */
	function dropUnlisted(): void {
		const dropped = unlistedDropped(state);
		if (dropped) state = { ...state, ...dropped };
	}

	/** A failed removal that no longer matches the list goes with the list change that ended it. */
	function settleRemovals(): void {
		if (state.removals.length === 0) return;
		const removals = reconcileRemovals(state.repositories, state.removals);
		if (removals !== state.removals) state = { ...state, removals };
	}

	/** A session that moved into Needs you joins the end of the waiting order, and one that left it leaves. */
	function settleWaitingOrder(): void {
		const waitingOrder = withWaitingOrder(state.waitingOrder, state.terminals);
		if (waitingOrder !== state.waitingOrder) state = { ...state, waitingOrder };
	}

	/** An agent that starts a turn keeps its worktree's changed files as the turn's start, and one whose turn ended lets them go (issue 559). */
	function settleTurnStarts(change: Partial<AppState>): void {
		if (!change.terminals && !change.repositories) return;
		const turnStarts = withTurnStarts(state.turnStarts, state.repositories.flatMap(repository => repository.worktrees), state.terminals);
		if (turnStarts !== state.turnStarts) state = { ...state, turnStarts };
	}

	/** Mark what the session on screen has been seen to do, given the sessions and the one on screen before the change. */
	function markSeen(terminalsBefore: AppState["terminals"], shownBefore: string | null): void {
		// A finished session joins the end of its order, and leaves once it was seen: on screen, then not.
		const shownNow = sessionShown(onScreen(state))?.id ?? null;
		const finishedOrder = withFinishedOrder(state.finishedOrder, {
			before: terminalsBefore, now: state.terminals, shownBefore, shownNow,
		});
		if (finishedOrder !== state.finishedOrder) state = { ...state, finishedOrder };
		// A Done, Error, or crash on screen in a focused window is seen, and stays seen until the agent's state changes.
		const seenNow = windowState.visible && windowState.focused ? shownNow : null;
		if (state.terminals !== seenFrom.terminals || seenNow !== seenFrom.onScreen) {
			seenFrom = { terminals: state.terminals, onScreen: seenNow };
			const seenStatuses = withSeenStatuses(state.seenStatuses, state.terminals, seenNow);
			if (seenStatuses !== state.seenStatuses) state = { ...state, seenStatuses };
		}
		// A session on screen is seen, whatever put it there: a chip, the selection, the tab, or a session that started or ended.
		if (shownNow !== null && state.unseenSessions.includes(shownNow)) {
			state = { ...state, unseenSessions: state.unseenSessions.filter(id => id !== shownNow) };
		}
	}

	/*
	 * The New worktree dialog's issue suggestions, read ahead for the selected
	 * repository and kept (see ./issue-suggestion-cache.ts), so the dialog
	 * opens with them. Read once the selection or Timber has settled for a
	 * second, so moving through the sidebar runs nothing for each repository
	 * passed, and every minute what is older than five.
	 */
	const suggestionCache = createIssueSuggestionCache({
		async readIssueTrackers(repository) {
			try {
				return await engine.readIssueTrackers(repository);
			} catch (error) {
				return { ok: false, message: unheard("the issue trackers", error) };
			}
		},
		listIssues: request => listIssues(request),
	});
	const SUGGESTION_REFRESH_MS = 60_000;
	const SUGGESTION_SETTLE_MS = 1000;
	let stopSettling: (() => void) | null = null;

	function prefetchSuggestions(): void {
		const repository = state.selection?.repository;
		// Only while the store runs: a store stopped, or not started, reads nothing ahead.
		if (!attending || repository === undefined || !timberReady(state)) return;
		void suggestionCache.prefetch(repository);
	}

	/** Another repository selected, or Timber found ready: read its suggestions ahead once that settles. */
	function suggestionsHear(change: Partial<AppState>): void {
		if (change.selection || change.timber) prefetchSuggestionsSettled();
	}

	function prefetchSuggestionsSettled(): void {
		if (!attending) return;
		stopSettling?.();
		stopSettling = schedule(() => {
			stopSettling = null;
			prefetchSuggestions();
		}, SUGGESTION_SETTLE_MS);
	}

	function update(change: Partial<AppState>): void {
		const shownBefore = sessionShown(onScreen(state))?.id ?? null;
		const terminalsBefore = state.terminals;
		state = { ...state, ...change };
		botsHear(change);
		suggestionsHear(change);
		if (movesOpenFiles(change)) settleOpenFiles();
		if (change.repositories) dropUnlisted();
		// A change to the list, or to Timber, may bring links to read or take some away.
		if (change.repositories || change.timber) catchUpIssues();
		if (change.repositories) settleRemovals();
		if (change.terminals) settleWaitingOrder();
		if (change.terminals) wakeRunningSnoozes();
		settleTurnStarts(change);
		markSeen(terminalsBefore, shownBefore);
		for (const listener of [...listeners]) listener();
		attend();
		noteForcePush();
		followReviewMarks(change);
		followFileTree();
		fileViewer.follow();
	}

	/*
	 * The file explorer (see docs/architecture.md, "File explorer"). Each
	 * read of a folder counts, so only the latest answer for it lands. What
	 * the engine was last asked to watch is kept, so it is told only of a
	 * change, and the worktree it watched, so folders shown again after the
	 * panel was hidden or another worktree selected are read again.
	 */
	const folderReads = new Map<string, number>();
	let watchedFolders: string | null = null;
	let watchedTree: string | null = null;
	/** Whether the folders of `watchedTree` were last read with ignored entries, so a change of Show ignored files reads them again. */
	let treeShowsIgnored: boolean | null = null;
	let followingTree = false;
	/**
	 * The worktree, as last listed, whose marks were read last. A reload of its
	 * repository lists it as a new object, so the marks are read again then, as
	 * the Changes view is. Null while the file explorer shows no worktree.
	 */
	let markedWorktree: Worktree | null = null;
	/** The marks reads running, by worktree identity, and whether another was asked for meanwhile. */
	const markReads = new Map<string, { again: boolean }>();

	function toggleSidePanel(view: SidePanelView): boolean {
		if (!canToggleSidePanel(state, view)) return false;
		const hide = sidePanelShown(state) && sidePanelView(state) === view;
		changeLayout({ ...state.layout, chopsOpen: !hide, sidePanel: view });
		void saveLayout("layout");
		return true;
	}

	function changeTree(worktreeId: string, tree: WorktreeTree): void {
		update({ fileTree: { ...state.fileTree, trees: { ...state.fileTree.trees, [worktreeId]: tree } } });
	}

	async function readFolder(worktreeId: string, folder: string): Promise<void> {
		const tree = state.fileTree.trees[worktreeId];
		if (!tree) return;
		const key = `${worktreeId}\0${folder}`;
		const read = (folderReads.get(key) ?? 0) + 1;
		folderReads.set(key, read);
		changeTree(worktreeId, { ...tree, listings: { ...tree.listings, [folder]: readingListing(tree.listings[folder]) } });
		let answer: WorktreeFolderResult;
		try {
			answer = await engine.listWorktreeFolder({ repository: tree.repository, worktree: tree.worktree, folder, ignored: state.preferences.showIgnoredFiles });
		} catch (error) {
			answer = { outcome: "failed", message: unheard(`the files in ${folder === "" ? tree.worktree : folder}`, error) };
		}
		const now = state.fileTree.trees[worktreeId];
		// A newer read of it, another worktree at that identity, or the folder closed meanwhile: this answer is old.
		if (folderReads.get(key) !== read || !now || now.worktree !== tree.worktree || !(folder in now.listings)) return;
		const before = now.listings[folder];
		// A folder that went away closes. The worktree's own folder says why instead.
		if (answer.outcome === "missing" && folder !== "") return changeTree(worktreeId, withFolder(now, folder, false));
		const listing: FolderListing = answer.outcome === "listed"
			? { entries: answer.entries, more: answer.more, reading: false, failure: null }
			: { entries: before?.entries ?? null, more: before?.more ?? 0, reading: false, failure: answer.message };
		changeTree(worktreeId, { ...now, listings: { ...now.listings, [folder]: listing } });
	}

	/**
	 * Read the Git status marks of a worktree's tree: its uncommitted changes,
	 * whatever the Changes view compares with. Quiet: it is no operation, so
	 * nothing dims or spins, and a read that fails keeps the last marks. One
	 * runs at a time per worktree; one asked for meanwhile runs after it.
	 */
	function readFileMarks(worktreeId: string): void {
		const running = markReads.get(worktreeId);
		if (running) {
			running.again = true;
			return;
		}
		const run = { again: false };
		markReads.set(worktreeId, run);
		void (async () => {
			try {
				do {
					run.again = false;
					await readMarksOnce(worktreeId);
				} while (run.again);
			} finally {
				markReads.delete(worktreeId);
			}
		})();
	}

	async function readMarksOnce(worktreeId: string): Promise<void> {
		const tree = state.fileTree.trees[worktreeId];
		if (!tree) return;
		let answer: FileChangesResult;
		try {
			answer = await engine.readFileChanges({ repository: tree.repository, worktree: tree.worktree, compare: "uncommitted" });
		} catch {
			return;
		}
		const now = state.fileTree.trees[worktreeId];
		if (answer.outcome !== "read" || !now || now.worktree !== tree.worktree || now.repository !== tree.repository) return;
		const marks = treeMarks(answer.files, answer.more);
		if (!sameTreeMarks(now.marks, marks)) changeTree(worktreeId, { ...now, marks });
	}

	async function createFile(worktreeId: string, path: string): Promise<string | null> {
		const tree = state.fileTree.trees[worktreeId];
		if (!tree) return "The worktree's files are not shown, so nothing was made.";
		let answer: WorktreeFileCreateResult;
		try {
			answer = await engine.createWorktreeFile({ repository: tree.repository, worktree: tree.worktree, path });
		} catch (error) {
			return unheard(`making ${path}`, error);
		}
		if (answer.outcome !== "created") return answer.message;
		showNewFile(worktreeId, tree.worktree, path);
		openForTyping(worktreeId, path, { line: 1, column: 1 });
		return null;
	}

	/** Open a file in a tab of its own with `openFile`, then in edit mode, Markdown too, rather than rendered. */
	function openForTyping(worktreeId: string, path: string, at?: FilePlace): void {
		openFile(worktreeId, path, at, undefined, true);
		const shown = shownDoc(state, worktreeId);
		const opened = shown?.kind === "file" ? shown.view : null;
		if (opened?.path === path && opened.mode !== "edit") update({ files: { ...state.files, [opened.id]: { ...opened, mode: "edit" } } });
	}

	/** Open the folders on the way to a new file and read them, and its mark, again, while the tree is still that worktree's. */
	function showNewFile(worktreeId: string, worktree: string, path: string): void {
		const now = state.fileTree.trees[worktreeId];
		if (!now || now.worktree !== worktree) return;
		const folders = parentFolders(path);
		changeTree(worktreeId, folders.reduce((opened, folder) => withFolder(opened, folder, true), now));
		// Each folder on the way, the top one too, now shows something new.
		for (const folder of ["", ...folders]) void readFolder(worktreeId, folder);
		readFileMarks(worktreeId);
	}

	/** Read the folders that show for a worktree again. */
	function readShownFolders(worktreeId: string): void {
		const tree = state.fileTree.trees[worktreeId];
		if (tree) for (const folder of shownFolders(tree)) void readFolder(worktreeId, folder);
	}

	/**
	 * After every change: while the file explorer shows a worktree, keep its
	 * tree, read its own folder the first time, read what shows again when it
	 * comes back into view, and keep the engine watching the folders that
	 * show. Otherwise nothing is watched. Trees of worktrees that left the
	 * list are forgotten.
	 */
	function followFileTree(): void {
		if (!attending || followingTree) return;
		followingTree = true;
		try {
			forgetGoneTrees();
			const found = filesPanelShown(state) ? selectedWorktree(state) : null;
			const target = found && found.worktree.pathExists ? found : null;
			const watch = target ? followTree(target) : null;
			if (!target) {
				watchedTree = null;
				markedWorktree = null;
			}
			tellWatchedFolders(watch);
		} finally {
			followingTree = false;
		}
	}

	/** Trees of worktrees that left the list are forgotten. */
	function forgetGoneTrees(): void {
		const known = new Set(state.repositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
		const gone = Object.keys(state.fileTree.trees).filter(id => !known.has(id));
		if (gone.length > 0) update({ fileTree: { ...state.fileTree, trees: Object.fromEntries(Object.entries(state.fileTree.trees).filter(([id]) => known.has(id))) } });
	}

	/** Keep the tree of the worktree the file explorer shows, and say which of its folders to watch. */
	function followTree(target: { repository: Repository; worktree: Worktree }): WorktreeFolderWatch {
		const id = target.worktree.id;
		const tree = state.fileTree.trees[id];
		// Show ignored files changed in Settings, or the saved choice arrived after a first read.
		const ignoredChanged = treeShowsIgnored !== state.preferences.showIgnoredFiles;
		treeShowsIgnored = state.preferences.showIgnoredFiles;
		if (!tree || tree.worktree !== target.worktree.path || tree.repository !== target.repository.path) {
			changeTree(id, { repository: target.repository.path, worktree: target.worktree.path, expanded: [], listings: {} });
			void readFolder(id, "");
		} else if (watchedTree !== id || ignoredChanged) {
			readShownFolders(id);
		}
		watchedTree = id;
		const watch = { repository: target.repository.path, worktree: target.worktree.path, folders: shownFolders(state.fileTree.trees[id]!) };
		if (markedWorktree !== target.worktree) {
			markedWorktree = target.worktree;
			readFileMarks(id);
		}
		return watch;
	}

	/** Keep the engine watching the folders that show, or nothing. */
	function tellWatchedFolders(watch: WorktreeFolderWatch | null): void {
		const key = watch === null ? null : JSON.stringify(watch);
		if (key === watchedFolders) return;
		try {
			engine.watchWorktreeFolders(watch);
			watchedFolders = key;
		} catch {
			// The bridge may not be up yet. The next change tells the engine again.
			watchedFolders = null;
		}
	}

	function dismissToast(id: number): void {
		toastTimers.get(id)?.();
		toastTimers.delete(id);
		if (state.toasts.some(toast => toast.id === id)) update({ toasts: state.toasts.filter(toast => toast.id !== id) });
	}

	function showToast(text: string, problem = false): void {
		const id = ++lastToast;
		update({ toasts: [...state.toasts, problem ? { id, text, problem } : { id, text }] });
		toastTimers.set(id, schedule(() => dismissToast(id), TOAST_MILLISECONDS));
	}

	async function track(operation: Operation, task: () => Promise<void>): Promise<void> {
		update({ operations: [...state.operations, operation] });
		try {
			await task();
		} finally {
			update({ operations: state.operations.filter(candidate => candidate !== operation) });
		}
	}

	/*
	 * Every reload takes the next ticket when it asks the engine, so a higher
	 * ticket means data read later. `listTicket` is the ticket of the full list
	 * on screen, and `repositoryTickets` holds the ticket of each repository
	 * that a single reload put on screen. A response is dropped when what is on
	 * screen for that repository carries a higher ticket than the response does.
	 */
	let lastTicket = 0;
	let listTicket = 0;
	// The order the person moved the repositories into, until the engine has saved it, so a list read meanwhile keeps it.
	let pendingOrder: string[] | null = null;
	let orderTicket = 0;
	// Saves run one after another, so the last move is the one saved last.
	let orderSaves: Promise<void> = Promise.resolve();
	// The same for each repository's worktrees, until the engine has saved the order the person moved them into.
	const pendingWorktreeOrders = new Map<string, { order: string[]; ticket: number }>();
	let worktreeTicket = 0;
	/** `repository` with its worktrees in the order that is waiting to be saved, if one is. */
	const withPendingWorktrees = (repository: Repository): Repository => {
		const pending = pendingWorktreeOrders.get(repository.path);
		return pending ? { ...repository, worktrees: applyOrder(repository.worktrees, pending.order) } : repository;
	};
	const repositoryTickets = new Map<string, number>();
	// The groups as the engine last saved them, so a save that fails can put them back.
	let savedGroups: RepositoryGroups = emptyGroups();
	// Group changes asked for that have not answered yet. A list read meanwhile keeps the groups on screen.
	let groupChanges = 0;
	// Icon changes asked for that have not answered yet, and how many have answered. A read of the icons asked for
	// before one answered may be older than it, so it is not shown.
	let iconChanges = 0;
	let iconAnswers = 0;
	// The same for port addresses.
	let portAddressChanges = 0;
	let portAddressAnswers = 0;
	/** Read the port addresses again, unless one was saved while they were read: the store has that one already. Unread, what was known stays. */
	async function readPortAddresses(): Promise<void> {
		const before = portAddressAnswers;
		const addresses = await engine.listPortAddresses().catch(() => null);
		if (addresses && portAddressChanges === 0 && portAddressAnswers === before) update({ portAddresses: addresses });
	}
	// The same for tags and header colors.
	let tagChanges = 0;
	let tagAnswers = 0;
	/** Read the tags again, unless one was set while they were read: the store has that one already. Unread, what was known stays. */
	async function readSidebarTags(): Promise<void> {
		const before = tagAnswers;
		const tags = await engine.listSidebarTags().catch(() => null);
		if (tags && tagChanges === 0 && tagAnswers === before) update({ sidebarTags: tags });
	}
	// How many saves of the repositories' default agents have answered, so an older read of them is dropped too.
	let pickAnswers = 0;

	/** The saved groups, read beside the list. They come from the settings, so this is no second read of a repository. */
	const readGroups = () => engine.listRepositoryGroups().catch(() => null);

	const reloadAll = mergeOverlapping<"all">(() => track({ kind: "reload-all" }, async () => {
		const ticket = ++lastTicket;
		try {
			const answersBefore = iconAnswers;
			const picksBefore = pickAnswers;
			const [listed, groups, icons, picks] = await Promise.all([
				// The tags after the list: the listing drops the tags of worktrees that are gone before it answers.
				engine.listRepositories().finally(() => void readSidebarTags()), readGroups(), engine.listSidebarIcons().catch(() => null),
				// Unread, what was known stays. Never read, no default agent is known, and none starts.
				engine.listRepositoryAgents().catch(() => null),
				readPortAddresses(),
			]);
			if (groups && groupChanges === 0) {
				savedGroups = groups;
				update({ repositoryGroups: groups });
			}
			// They come from the settings too, unless an icon was set while they were read: the store has that one already.
			if (icons && iconChanges === 0 && iconAnswers === answersBefore) update({ sidebarIcons: icons });
			// A repository that was reloaded on its own after this list was asked for keeps that newer data.
			const read = listed.map(repository => {
				const current = state.repositories.find(candidate => candidate.path === repository.path);
				const newer = (repositoryTickets.get(repository.path) ?? 0) > ticket;
				return withPendingWorktrees((newer && current) || keepLastGood(current, repository));
			});
			const repositories = pendingOrder ? applyOrder(read, pendingOrder) : read;
			listTicket = ticket;
			const shownBefore = state.repositories;
			// A refresh of everything is the person's: the reads of the changes that follow show it.
			for (const repository of repositories) loudFollow.add(repository.path);
			const selectedBefore = selectedId();
			update({
				repositories,
				// With the repositories, so one is never shown without its default agent.
				...(picks && picksBefore === pickAnswers ? { repositoryAgents: picks } : {}),
				loaded: true,
				selection: reconcileSelection(repositories, state.selection),
				main: keptMain(state.main, repositories),
				error: null,
			});
			endOrphanTerminals();
			wakeIfMoved(selectedBefore);
			forgetGoneForms();
			forgetGoneReviews();
			catchUpPullRequests();
			catchUpBackups();
			catchUpArenas();
			catchUpAgentParents();
			restoreOnce();
			fetchIfPushed(shownBefore, repositories);
			// A review link clicked before the list was read, as when the click started the app, is offered now.
			if (!reviewLinkTaken) {
				reviewLinkTaken = true;
				void reviewLinks.arrived();
			}
		} catch (error) {
			update({ error: { repository: null, message: messageOf(error) } });
		}
	}));

	/**
	 * Reads of one kind of answer that each listed repository has, such as its
	 * pull requests. A repository is read only while Timber is ready and it is
	 * listed and available, and what it answered is dropped when it left the
	 * list meanwhile. `answers` gives what is on screen, and `forget` keeps
	 * only some of it.
	 */
	function repositoryReads<Answer>(answers: () => Readonly<Record<string, Answer>>, forget: (kept: Readonly<Record<string, Answer>>) => void) {
		const reading = new Set<string>();
		return {
			/** Ask for the repository's answer, a failure when the engine did not answer, and hand it to `keep` unless the repository left the list. */
			async read(path: string, ask: () => Promise<Answer>, failed: (message: string) => Answer, keep: (answer: Answer) => void): Promise<void> {
				if (!timberReady(state) || !state.repositories.some(repository => repository.path === path && repository.available)) return;
				let answer: Answer;
				reading.add(path);
				try {
					answer = await ask();
				} catch (error) {
					answer = failed(notHeard("the answer", error));
				} finally {
					reading.delete(path);
				}
				// A repository that left the list meanwhile keeps nothing.
				if (state.repositories.some(repository => repository.path === path)) keep(answer);
			},
			/** Forget the answers of repositories no longer listed, and read every one that has none yet. */
			catchUp(refresh: (path: string) => Promise<void>): void {
				const listed = new Set(state.repositories.map(repository => repository.path));
				const kept = keepEntries(answers(), path => listed.has(path));
				if (kept !== answers()) forget(kept);
				for (const repository of state.repositories) {
					// One that is being read for the first time is not asked again.
					if (repository.available && !(repository.path in answers()) && !reading.has(repository.path)) void refresh(repository.path);
				}
			},
		};
	}

	/*
	 * Pull requests come from GitHub or Bitbucket through Timber, so they are read as often
	 * as the repository is fetched: once when it is first listed, then each
	 * time a fetch of it ends, in the background or after Fetch now. A
	 * repository with nothing to fetch has no fetch that ends, so after the
	 * first read only a sync action reads it again. Reads of
	 * one repository never overlap. Nothing is read while Timber is not ready,
	 * as the Timber notice already says why.
	 */
	const pullRequestReads = repositoryReads<PullRequestList>(() => state.pullRequests, pullRequests => update({ pullRequests }));
	const refreshPullRequests = mergeOverlapping<string>(path => pullRequestReads.read(path, () => engine.readPullRequests(path), message => ({ ok: false, message }), answer => {
		// A form's note about what the last run reported lasts until this newer read, which shows the pull request or, still none, the form again.
		const forms = Object.entries(state.pullRequestForms);
		const settled = forms.map(([id, form]): [string, PullRequestForm] => form.repository === path && form.reported !== null && !form.running ? [id, { ...form, reported: null }] : [id, form]);
		const changed = settled.some(([id, form]) => form !== state.pullRequestForms[id]);
		update({ pullRequests: { ...state.pullRequests, [path]: answer }, ...(changed ? { pullRequestForms: Object.fromEntries(settled) } : {}) });
	}));

	/**
	 * Nothing watches Timber's files, so read again what a save may have set up: one repository,
	 * or with machine defaults every one. The setup prompt then goes without waiting for the window's focus.
	 */
	async function readAgainAfterTimberSave(request: TimberSettingsSaveRequest, credentials: CredentialChanges): Promise<void> {
		// What the suggestions kept was read with the settings before; read them again on the next look.
		suggestionCache.forget(request.scope === "repository" ? request.repository : null);
		prefetchSuggestionsSettled();
		if (request.scope === "repository" && request.repository !== null) await reloadOne(request.repository);
		else await reloadAll("all");
		// The open Issues board reads its trackers and lists again, so a sprint just set up shows. Another board does so when it opens.
		// A read already running when the save landed is not repeated: Refresh reads again.
		const shown = boardShown(onScreen(state));
		if (shown !== null && (request.scope === "machine" || shown === request.repository)) void refreshBoard(shown);
		// A Bitbucket login saved or removed is the one every repository's pull requests are read with (issue 661): read them again.
		if (credentials.bitbucket !== "unchanged") refreshEveryPullRequestList();
	}

	/** Read the pull requests of every available repository again, as after the Bitbucket login changed, except those known to be on GitHub. */
	function refreshEveryPullRequestList(): void {
		const onGithub = (path: string) => {
			const list = state.pullRequests[path];
			return list?.ok === true && list.host === "github";
		};
		for (const repository of state.repositories.filter(candidate => candidate.available && !onGithub(candidate.path))) void refreshPullRequests(repository.path);
	}

	/** Read the pull requests of every repository that has none yet, and forget those of one no longer listed. */
	function catchUpPullRequests(): void {
		pullRequestReads.catchUp(refreshPullRequests);
	}

	/*
	 * Backups are read from Timber, which reads its backup storage and each
	 * backup's manifest. A new one, or a deletion, changes a ref, which the
	 * watcher reports as a change of the repository. So they are read when a
	 * repository is first listed, on Refresh, right after the app restored or
	 * deleted one, and after a change of the repository, spaced out (see
	 * `BACKUP_READ_SPACING_MS`). A Timber that has no backup list is asked
	 * again only on Refresh or when another Timber is found. Reads of one
	 * repository never overlap, and nothing is read while Timber is not ready.
	 */
	const backupReads = repositoryReads<BackupList>(() => state.backups, backups => update({ backups }));
	// Goes up when another Timber is found, so an answer from the one before is dropped.
	let backupGeneration = 0;
	const refreshBackups = mergeOverlapping<string>(path => {
		const generation = backupGeneration;
		return backupReads.read(path, () => engine.readBackups(path), message => ({ state: "failed", message }), answer => {
			// Asked of a Timber that has since been replaced: ask the new one.
			if (generation !== backupGeneration) return void refreshBackups(path);
			update({ backups: { ...state.backups, [path]: answer } });
		});
	});

	/**
	 * Asks of one kind, per repository, at least `milliseconds` apart: the
	 * first runs at once, and those that come meanwhile become one more when
	 * the time is up. `allowed` is checked for each, the last one too.
	 */
	function spacedAsks(milliseconds: number, allowed: (path: string) => boolean, ask: (path: string) => void): (path: string) => void {
		/** Repositories whose spacing is running, and whether an ask came meanwhile. */
		const spacing = new Map<string, { asked: boolean }>();
		const request = (path: string): void => {
			if (!allowed(path)) return;
			const running = spacing.get(path);
			if (running) {
				running.asked = true;
				return;
			}
			const started = { asked: false };
			spacing.set(path, started);
			schedule(() => {
				spacing.delete(path);
				if (started.asked) request(path);
			}, milliseconds);
			ask(path);
		};
		return request;
	}

	const requestBackups = spacedAsks(BACKUP_READ_SPACING_MS, path => state.backups[path]?.state !== "unsupported", path => void refreshBackups(path));

	/** Read the backups of every repository that has none yet, and forget those of one no longer listed. */
	function catchUpBackups(): void {
		backupReads.catchUp(refreshBackups);
	}

	/*
	 * Arenas are read as backups are: when a repository is first listed, on
	 * Refresh, right after a create or pick, and after a change of the
	 * repository, spaced out (see `ARENA_READ_SPACING_MS`). A Timber with no
	 * arenas for apps is asked again only on Refresh or when another Timber is
	 * found. Reads of one repository never overlap.
	 */
	const arenaReads = repositoryReads<ArenaList>(() => state.arenas, arenas => update({ arenas }));
	let arenaGeneration = 0;
	const refreshArenas = mergeOverlapping<string>(path => {
		const generation = arenaGeneration;
		return arenaReads.read(path, () => engine.listArenas(path), message => ({ state: "failed", message }), answer => {
			if (generation !== arenaGeneration) return void refreshArenas(path);
			update({ arenas: { ...state.arenas, [path]: answer } });
		});
	});
	const requestArenas = spacedAsks(ARENA_READ_SPACING_MS, path => state.arenas[path]?.state !== "unsupported", path => void refreshArenas(path));

	/*
	 * A fetch nobody pressed for, when a read shows a branch pushed or an
	 * agent's turn ended: the fetch that ends reads the pull requests again,
	 * as every fetch does. Only while background fetching is on, as the saved
	 * preferences say (never before they were read), and only for a listed,
	 * available repository with something to fetch. No toast: the header
	 * shows it as any fetch. A fetch the person asked for that still runs
	 * reads them as it ends, so none is added to it. While the latest fetch
	 * failed, none is tried either: the background fetch, with its backoff,
	 * tells when the remote answers again. Nothing starts once the store
	 * stopped, also for a trigger that waited for its window.
	 */
	let fetchTriggersOn = false;
	const requestFetch = spacedAsks(FETCH_TRIGGER_SPACING_MS, path => {
		const repository = state.repositories.find(candidate => candidate.path === path);
		return fetchTriggersOn && !state.fetches[path]?.failure && state.preferencesAtStart !== null && state.preferencesProblem === null && state.preferences.fetch.background
			&& repository !== undefined && repository.available && repository.nothingToFetch !== true;
	}, path => void fetchNow(path, true));

	/** Fetch the repository of an agent session whose turn ended with this change. */
	function fetchIfTurnEnded(before: TerminalSession | undefined, after: TerminalSession | null): void {
		if (before !== undefined && after !== null && agentTurnEnded(before, after)) requestFetch(after.repository);
	}

	/** Fetch each repository whose read, now on screen, shows a branch pushed since what was on screen before it. */
	function fetchIfPushed(before: readonly Repository[], after: readonly Repository[]): void {
		for (const repository of after) {
			const earlier = before.find(candidate => candidate.path === repository.path);
			if (earlier !== undefined && pushSeen(earlier, repository)) requestFetch(repository.path);
		}
	}
	function catchUpArenas(): void {
		arenaReads.catchUp(refreshArenas);
	}

	/*
	 * Which worktrees an agent made (issue 503) are read after every listing
	 * of a repository: the main process reads only the transcripts that
	 * changed, so it is cheap. A read that fails keeps the answer before it,
	 * so rows do not jump out of their list and back. When the selected
	 * worktree turns out to sit in a list, as at startup, its list opens.
	 */
	const refreshAgentParents = mergeOverlapping<string>(async path => {
		if (!state.repositories.some(repository => repository.path === path && repository.available)) return;
		let answer: Awaited<ReturnType<Engine["agentWorktreeParents"]>>;
		try {
			answer = await engine.agentWorktreeParents(path);
		} catch {
			return;
		}
		if (!state.repositories.some(repository => repository.path === path)) return;
		const selection = state.selection?.repository === path ? state.selection : null;
		const before = selection && agentListHolding(state, path, selection.worktree);
		update({ agentParents: { ...state.agentParents, [path]: answer } });
		if (selection && before === null && state.selection === selection && agentListHolding(state, path, selection.worktree) !== null) {
			openAgentListOf(selection);
			// The row moved into the list, so the sidebar follows it there (see ../sidebar-reveal.ts).
			wantSidebarReveal(selection.worktree);
		}
	});

	/** Read every listed repository's agent worktrees again, and forget those of repositories no longer listed. */
	function catchUpAgentParents(): void {
		const listed = new Set(state.repositories.map(repository => repository.path));
		const kept = keepEntries(state.agentParents, path => listed.has(path));
		if (kept !== state.agentParents) update({ agentParents: kept });
		for (const repository of state.repositories) if (repository.available) void refreshAgentParents(repository.path);
	}

	/** Open the list of agent worktrees that holds the selected worktree, so it is in sight, and remember it. */
	function openAgentListOf(selection: Selection): void {
		const parent = agentListHolding(state, selection.repository, selection.worktree);
		if (parent === null || state.layout.openAgentLists.includes(parent)) return;
		changeLayout(toggleAgentList(state.layout, parent));
		void saveLayout("layout");
	}

	/** Refresh: every repository's backups, at once, also where Timber had no backup list. */
	async function refresh(): Promise<void> {
		await reloadAll("all");
		for (const repository of state.repositories) {
			// A read in progress may predate the press; a new one follows it.
			if (repository.available) {
				void refreshBackups(repository.path);
				void refreshArenas(repository.path);
			}
		}
	}

	/**
	 * Repositories reloaded because the person asked (their own reload, or Refresh), whose next read of the
	 * changes is part of that refresh and shows it. A reload the file watch started leaves no mark.
	 */
	const loudFollow = new Set<string>();

	/** One reload of a repository, untracked: `reloadOne` shows it as an operation, the file watch does not. Overlapping calls merge, so reloads stay in order. */
	const reloadMerged = mergeOverlapping<string>(async path => {
		const ticket = ++lastTicket;
		// A full list asked for after this reload has already answered: it is the newer picture.
		const stale = () => ticket < listTicket;
		try {
			const repository = await engine.loadRepository(path);
			void readSidebarTags();
			if (stale()) return;
			if (!repository) throw new Error(`Git could not read ${path}`);
			if (!state.repositories.some(current => current.path === path)) return;
			repositoryTickets.set(path, ticket);
			const shownBefore = state.repositories;
			if (state.operations.some(operation => operation.kind === "reload-all" || (operation.kind === "reload-repository" && operation.repository === path))) loudFollow.add(path);
			const selectedBefore = selectedId();
			const repositories = state.repositories.map(current => current.path === path ? withPendingWorktrees(keepLastGood(current, repository)) : current);
			update({
				repositories,
				selection: reconcileSelection(repositories, state.selection),
				main: keptMain(state.main, repositories),
				error: state.error?.repository === path ? null : state.error,
			});
			endOrphanTerminals();
			wakeIfMoved(selectedBefore);
			forgetGoneForms();
			forgetGoneReviews();
			requestBackups(path);
			requestArenas(path);
			void refreshAgentParents(path);
			fetchIfPushed(shownBefore, repositories);
			// The main checkout's file may have changed with its branch: read the chops on screen again.
			if (state.chops?.repository === path) void readChops(path);
			// A pull or a save may have changed a bot file: a list read before is read again, so a changed bot shows needs approval.
			if (state.bots[path]?.list != null && botsPanelShown(state)) void readBots(path);
		} catch (error) {
			if (stale()) return;
			update({ error: { repository: path, message: messageOf(error) } });
		}
	});
	const reloadOne = (path: string): Promise<void> => track({ kind: "reload-repository", repository: path }, () => reloadMerged(path));

	/*
	 * The layout as the engine holds it, null until it answered. A change made
	 * before that answer wins over it, because the person made it later.
	 */
	let savedLayout: Layout | null = null;
	let layoutTouched = false;

	async function loadLayout(): Promise<void> {
		try {
			const layout = await engine.loadLayout();
			savedLayout = layout;
			if (!layoutTouched) update({ layout });
		} catch (error) {
			update({ layoutProblem: { action: "read", message: messageOf(error) } });
		}
	}

	function changeLayout(layout: Layout): void {
		layoutTouched = true;
		update({ layout });
	}

	// One save at a time. Saves asked for meanwhile share one follow-up save of whatever is on screen by then.
	const saveLayout = mergeOverlapping<"layout">(async () => {
		if (!layoutTouched) return;
		const layout = state.layout;
		if (savedLayout && sameLayout(savedLayout, layout)) return;
		let failure: string | null = null;
		try {
			const result = await engine.saveLayout(layout);
			if (result.outcome === "failed") failure = result.message;
		} catch (error) {
			failure = messageOf(error);
		}
		if (failure !== null) {
			// One note, however many saves fail: a drag or a held key must not pile them up.
			if (state.layoutProblem?.action !== "save" || state.layoutProblem.message !== failure) {
				update({ layoutProblem: { action: "save", message: failure } });
			}
			return;
		}
		savedLayout = layout;
		if (state.layoutProblem) update({ layoutProblem: null });
	});

	/*
	 * Preferences change on screen only from an engine's answer. A save that
	 * worked carries every preference as saved, which is newer than a first
	 * read that answers after it, so that read is then dropped.
	 */
	let preferencesSaved = false;
	// Saves take a ticket when they ask, so an older answer that arrives last never replaces a newer one.
	let lastPreferenceTicket = 0;
	let shownPreferenceTicket = 0;

	async function loadPreferences(): Promise<void> {
		try {
			const preferences = await engine.loadPreferences();
			update(preferencesSaved ? { preferencesAtStart: preferences } : { preferences, preferencesAtStart: preferences });
		} catch (error) {
			update(preferencesSaved ? { preferencesAtStart: defaultPreferences() } : { preferencesProblem: messageOf(error), preferencesAtStart: defaultPreferences() });
		}
	}

	async function savePreferences(change: Partial<Preferences>, repositoryAgents?: RepositoryAgentChange): Promise<SavePreferencesResult> {
		const ticket = ++lastPreferenceTicket;
		let result: SavePreferencesResult;
		try {
			result = await (repositoryAgents === undefined ? engine.savePreferences(change) : engine.savePreferences(change, repositoryAgents));
		} catch (error) {
			result = { outcome: "failed", message: messageOf(error) };
		}
		if (result.outcome === "saved" && ticket > shownPreferenceTicket) {
			shownPreferenceTicket = ticket;
			preferencesSaved = true;
			const before = state.preferences.agents;
			if (result.repositoryAgents !== undefined) pickAnswers++;
			update({ preferences: result.preferences, preferencesProblem: null, ...(result.repositoryAgents === undefined ? {} : { repositoryAgents: result.repositoryAgents }) });
			followSavedAgents(before, result.preferences.agents);
			// A tag removed moved its worktrees back to Work in the same save.
			if (change.tags !== undefined) void readSidebarTags();
		}
		return result;
	}

	const savePlanLimitsColors = mergeOverlapping<"colors">(async () => {
		const pending = state.planLimitsColorsPending;
		if (pending === null) return;
		const result = await savePreferences({ planLimitsColors: pending });
		if (state.planLimitsColorsPending === pending) {
			update({ planLimitsColorsPending: null, planLimitsColorsProblem: result.outcome === "failed" ? result.message : null });
		}
	});

	function setPlanLimitsColors(colors: Preferences["planLimitsColors"]): Promise<void> {
		update({ planLimitsColorsPending: colors, planLimitsColorsProblem: null });
		return savePlanLimitsColors("colors");
	}

	// Looks take a ticket when they ask, so an older answer that arrives last never replaces a newer one.
	let lastAgentLook = 0;
	let shownAgentLook = 0;

	async function locateAgents(): Promise<boolean> {
		const ticket = ++lastAgentLook;
		try {
			const agentLocations = await engine.locateAgents();
			if (ticket < shownAgentLook) return false;
			shownAgentLook = ticket;
			update({ agentLocations });
			return true;
		} catch {
			// What was known stays. The Agent field says when an agent is not known.
			return false;
		}
	}

	/**
	 * A look at something the engine answers slowly: with `maxAge`, in
	 * milliseconds, asked only when the last time it asked is older. Looks
	 * take a ticket when they ask, so an older answer that arrives last never
	 * replaces a newer one. When the engine cannot answer, what was known
	 * stays, and the next look asks again.
	 */
	function slowLook<Answer, Request = undefined>(ask: (request: Request | undefined) => Promise<Answer>, show: (answer: Answer) => void, asking?: (busy: boolean, request: Request | undefined) => void): (maxAge?: number, request?: Request) => Promise<void> {
		let last = 0;
		let shown = 0;
		/** When the engine was last asked, or null before that and once a look failed. */
		let askedAt: number | null = null;
		const look = async (ticket: number, request: Request | undefined) => {
			try {
				const answer = await ask(request);
				if (ticket < shown) return;
				shown = ticket;
				show(answer);
			} catch {
				if (ticket === last) askedAt = null;
			}
		};
		return async (maxAge = 0, request) => {
			const now = Date.now();
			if (maxAge > 0 && askedAt !== null && now >= askedAt && now - askedAt < maxAge) return;
			const ticket = ++last;
			askedAt = now;
			asking?.(true, request);
			await look(ticket, request);
			if (ticket === last) asking?.(false, request);
		};
	}

	const loadAgentSignIns = slowLook(() => engine.agentSignIns(), agentSignIns => update({ agentSignIns }));
	const loadAgentUsage = slowLook<AgentUsage[], { fresh: true; name?: string }>(
		request => engine.agentUsage(request),
		agentUsage => update({ agentUsage }),
		(agentUsageLoading, request) => update({ agentUsageLoading, agentUsageRefreshing: agentUsageLoading ? request?.name ?? null : null }),
	);

	/** The key of each row's attempt to use a reset, kept until it gets an answer that is not a failure. */
	const resetAttempts = new Map<string, string>();

	async function useUsageReset(name: string): Promise<void> {
		if (state.usageResets[name]?.using === true) return;
		const attempt = resetAttempts.get(name) ?? crypto.randomUUID();
		resetAttempts.set(name, attempt);
		const mark = (entry: AppState["usageResets"][string]) => update({ usageResets: { ...state.usageResets, [name]: entry } });
		mark({ using: true, outcome: null });
		let outcome: UsageResetOutcome;
		try {
			outcome = await engine.useUsageReset({ name, attempt });
		} catch {
			outcome = "failed";
		}
		if (outcome !== "failed") resetAttempts.delete(name);
		mark({ using: false, outcome });
		// Only this account's windows changed: the others are not asked again before their 5 minutes.
		if (outcome === "reset" || outcome === "already-redeemed") await loadAgentUsage(0, { fresh: true, name });
	}

	async function loadAgentUsageKeys(): Promise<void> {
		try {
			update({ agentUsageKeys: await engine.agentUsageKeys() });
		} catch {
			// What was known stays.
		}
	}

	async function setAgentUsageKey(agent: AgentId, key: string | null): Promise<AgentUsageKeys | null> {
		let answer: AgentUsageKeys;
		try {
			answer = await engine.setAgentUsageKey({ agent, key });
		} catch {
			return null;
		}
		update({ agentUsageKeys: answer });
		if (answer.problem === null) {
			// The reading of the key before goes at once: it may be another account's, or one the person took away.
			const kept = state.agentUsage?.filter(entry => entry.agent !== agent) ?? null;
			if (kept !== null && kept.length !== state.agentUsage?.length) update({ agentUsage: kept });
			void loadAgentUsage();
		}
		return answer;
	}

	/**
	 * After a save: agents that changed are looked for and asked again; a
	 * change to them or only to their plan limits asks for the limits again.
	 */
	function followSavedAgents(before: readonly AgentSetting[], after: readonly AgentSetting[]): void {
		const agentsChanged = !sameAgentSettings(before, after);
		if (agentsChanged) {
			void locateAgents();
			void loadStatusHooks();
			void loadAgentSignIns();
		}
		if (agentsChanged || !samePlanLimits(before, after)) followPlanLimits(after);
	}

	/** Readings of rows no longer saved with their limits on go at once, and the engine is asked again. */
	function followPlanLimits(agents: readonly AgentSetting[]): void {
		const on = agents.filter(agent => agent.planLimits !== false);
		const kept = state.agentUsage?.filter(entry => on.some(agent => sameAgentSettings([agent], [entry.setting]))) ?? null;
		if (kept !== null && kept.length !== state.agentUsage?.length) update({ agentUsage: kept });
		void loadAgentUsage();
	}

	let lastHookLook = 0;
	let shownHookLook = 0;

	async function loadStatusHooks(): Promise<void> {
		const ticket = ++lastHookLook;
		try {
			const statusHooks = await engine.statusHooks();
			if (ticket < shownHookLook) return;
			shownHookLook = ticket;
			update({ statusHooks });
		} catch {
			// What was known stays.
		}
	}

	async function changeStatusHook(request: StatusHookRequest, action: "install" | "remove"): Promise<StatusHookResult> {
		const ticket = ++lastHookLook;
		let result: StatusHookResult;
		try {
			result = action === "install" ? await engine.installStatusHook(request) : await engine.removeStatusHook(request);
		} catch (error) {
			return { outcome: "failed", message: `The app could not answer: ${messageOf(error)}`, hooks: [...(state.statusHooks ?? [])] };
		}
		if (ticket >= shownHookLook) {
			shownHookLook = ticket;
			update({ statusHooks: result.hooks });
		}
		return result;
	}

	let lastSkillLook = 0;
	let shownSkillLook = 0;

	/** Show a reading of the agent skill unless a later one is shown already. */
	function showAgentSkill(ticket: number, agentSkill: AgentSkillView): void {
		if (ticket < shownSkillLook) return;
		shownSkillLook = ticket;
		update({ agentSkill });
	}

	async function loadAgentSkill(): Promise<void> {
		const ticket = ++lastSkillLook;
		try {
			showAgentSkill(ticket, await engine.agentSkill());
		} catch {
			// What was known stays.
		}
	}

	async function changeAgentSkill(action: AgentSkillAction): Promise<AgentSkillResult> {
		const ticket = ++lastSkillLook;
		const command = agentSkillCommand(action, state.agentSkill?.kind === "status" ? state.agentSkill.status.configFolders : []);
		let result: AgentSkillResult;
		try {
			result = await engine.changeAgentSkill(action);
		} catch (error) {
			return { outcome: "failed", command, said: [], failure: { command, diagnostic: `The app could not answer: ${messageOf(error)}`, output: null }, view: state.agentSkill ?? { kind: "unsupported" } };
		}
		showAgentSkill(ticket, result.view);
		return result;
	}

	let chopOrderTicket = 0;

	async function saveChopOrder(chopOrder: ChopArrangements, also: Omit<Partial<Preferences>, "chopOrder"> = {}): Promise<SavePreferencesResult> {
		const ticket = ++chopOrderTicket;
		update({ chopOrderAim: chopOrder });
		const result = await savePreferences({ ...also, chopOrder });
		if (ticket === chopOrderTicket) update({ chopOrderAim: null });
		return result;
	}

	let sidePanelOrderTicket = 0;

	async function saveSidePanelOrder(sidePanelOrder: readonly SidePanelView[]): Promise<void> {
		const ticket = ++sidePanelOrderTicket;
		update({ sidePanelOrderAim: sidePanelOrder });
		const result = await savePreferences({ sidePanelOrder });
		if (ticket !== sidePanelOrderTicket) return;
		update({ sidePanelOrderAim: null });
		if (result.outcome === "failed") showToast(`Could not save the order of the side panel's buttons. ${result.message}`, true);
	}

	const arrangeSidePanel = (views: readonly SidePanelView[]) => saveSidePanelOrder(reorderShownViews(shownSidePanelOrder(state), views));
	const resetSidePanelOrder = () => saveSidePanelOrder([]);

	/** The zoom the latest key asked for, until its save answers. */
	let zoomAim: number | null = null;
	let zoomTicket = 0;
	let zoomToast = 0;

	/** One toast for the zoom: a new one takes the place of the last, so quick presses do not pile up. */
	function showZoom(zoom: number): void {
		dismissToast(zoomToast);
		showToast(`Zoom ${zoomLabel(zoom)}`);
		zoomToast = lastToast;
	}

	async function changeZoom(step: ZoomStep): Promise<void> {
		const from = zoomAim ?? state.preferences.zoom;
		const zoom = stepZoom(from, step);
		if (zoom === from) {
			showZoom(zoom);
			return;
		}
		zoomAim = zoom;
		const ticket = ++zoomTicket;
		const result = await savePreferences({ zoom });
		if (ticket === zoomTicket) zoomAim = null;
		if (result.outcome === "saved") showZoom(zoom);
	}

	const unheard = (what: string, error: unknown) => notHeard(`back about ${what}`, error);
	/*
	 * The Changes view's tickets, its writes, and the order between them (see
	 * ./changes-view.ts): the latest read of the changed files, and of a diff,
	 * wins, and a write settles at the first read of the list after it.
	 */
	// The Review tab's reads, decisions, and syncs (see ./review-tabs.ts).
	const reviewTabs = createReviewTabs({
		engine,
		state: () => state,
		update: patch => update(patch),
		rememberLogin(repository, login) {
			if (state.layout.reviewLogins[repository] === login) return;
			changeLayout({ ...state.layout, reviewLogins: { ...state.layout.reviewLogins, [repository]: login } });
			void saveLayout("layout");
		},
		showToast: (text, problem) => showToast(text, problem),
		showTab(worktreeId) {
			if (state.selection?.worktree === worktreeId && state.dialog === null) showTab("review");
		},
	});
	// Copy link, and opening review links pasted or clicked (see ./review-links.ts).
	const reviewLinks = createReviewLinks({
		engine,
		state: () => state,
		reviewTabs,
		reveal: worktreeId => revealWorktree(worktreeId),
		openDialog: request => openDialog(request),
		showToast: (text, problem) => showToast(text, problem),
	});
	const reviewComments = createReviewComments({ engine, state: () => state, update: patch => update(patch), worktreeOf, unheard });
	const changesView = createChangesView({
		engine,
		state: () => state,
		update: patch => update(patch),
		readAgain: (repository, worktreeId) => readChanges(repository, worktreeId),
		unheard,
	});
	/*
	 * The file tabs' reads, disk checks, and saves (see ./file-viewer.ts): the
	 * latest read of each tab's file wins, a save's answer wins over any read
	 * from either side of it, and each file tab in sight is checked on disk.
	 */
	const fileViewer = createFileViewer({
		engine,
		state: () => state,
		workspaceShown: () => workspaceShown(onScreen(state)),
		update: patch => update(patch),
		schedule,
		watching: () => attending && windowState.visible,
		visibleTabs: visiblePaneTabs,
		reloadRepository: path => {
			if (state.repositories.some(repository => repository.path === path)) void reloadOne(path);
		},
		unheard,
	});

	/**
	 * A file's diff read again, with its lines on disk where they are its new
	 * side (see ../diff-unchanged.ts), and the diff its notes are judged
	 * against: filled with the unchanged lines, so a note on one is not
	 * outdated, or null when the file should have been read and could not
	 * be checked, so nothing is judged until the next read. `listed` is the
	 * file's comparison as listed, when the window has it: without it, only
	 * a file whose diff compares with the disk is read.
	 */
	async function readJudgedDiff(repository: string, worktreePath: string, comparison: Comparison, file: FileChangeTarget, listed: readonly FileChange[] | null): Promise<JudgedDiff> {
		const mayRead = mayReadUnchanged(file, listed);
		const readText = async (): Promise<WorktreeFileResult | null> => {
			try {
				return await engine.readWorktreeFile({ repository, worktree: worktreePath, path: file.path });
			} catch {
				return null;
			}
		};
		const readChangesOf = async (): Promise<FileDiffResult> => {
			try {
				return await engine.readFileDiff({ repository, worktree: worktreePath, compare: comparison, file });
			} catch (error) {
				return { outcome: "failed", message: unheard(`the changes of ${file.path}`, error) };
			}
		};
		const [answer, read] = await Promise.all([readChangesOf(), mayRead ? readText() : Promise.resolve(null)]);
		return judgeDiff(answer, read, mayRead, listed);
	}

	async function readDiff(view: ChangesView, file: FileChangeTarget, worktreePath: string): Promise<void> {
		const current = changesView.startDiffRead();
		const comparison = view.compared ?? "uncommitted";
		let read!: Awaited<ReturnType<typeof readJudgedDiff>>;
		await track({ kind: "read-diff", worktree: view.worktree }, async () => {
			read = await readJudgedDiff(view.repository, worktreePath, comparison, file, view.files);
		});
		const { answer, unchanged, judged } = read;
		if (judged !== null && view.compared !== null) markNotes(view.worktree, view.compared, file, judged);
		const now = state.changes;
		if (!current() || now?.worktree !== view.worktree || now.selected === null || !sameFileChange(now.selected, file)) return;
		// The same diff again leaves the view as it is, so the diff pane is not drawn again.
		if (sameJson(now.diff, answer) && sameJson(now.unchanged, unchanged)) return;
		update({ changes: { ...now, diff: answer, unchanged } });
	}

	/** Mark the notes on a file outdated when its diff, read again, no longer has their lines as they were. */
	function markNotes(worktreeId: string, comparison: Comparison, file: FileChangeTarget, diff: FileDiff): void {
		const notes = state.reviews[worktreeId];
		if (!notes) return;
		const marked = markOutdated(notes, comparison, file, diff);
		if (marked !== notes) update({ reviews: { ...state.reviews, [worktreeId]: marked } });
	}

	/**
	 * The notes each new agent started with a review was given, by session,
	 * until it pasted them or did not. Only these go once it pasted: a note
	 * added or changed meanwhile stays. A reloaded window has none, and
	 * neither has it the notes, which live in the window only.
	 */
	const reviewsGiven = new Map<string, PasteGiven>();
	/** The worktrees whose new review agent's answer is on its way: what it did meanwhile is settled once the answer comes. */
	const startingReview = new Set<string>();
	/** Review agents, by session, whose review went or did not while the answer that started them was on its way, with their worktree. */
	const reviewHeardEarly = new Map<string, string>();
	/** Sessions that went while a review agent's answer was on its way, so a late answer does not bring one back. */
	const goneWhileStarting = new Set<string>();

	/** A new agent's review was pasted, or was not: drop the notes it was given, or say why, in the words it was given. */
	function reviewSettled(session: TerminalSession, given: PasteGiven | null): void {
		reviewsGiven.delete(session.id);
		const prompt = session.prompt;
		const words = given?.words ?? REVIEW_WORDS;
		if (prompt?.state === "sent") {
			if (given !== null) dropSentNotes(given);
			showToast(words.sent(session.name));
		} else if (prompt?.state === "not-sent") {
			showToast(words.notPasted(prompt.message), true);
		}
	}

	/** Drop the notes a pasted review held, unless they changed meanwhile. Rebase conflicts hold none. */
	function dropSentNotes(given: PasteGiven): void {
		const notes = state.reviews[given.worktree];
		if (!notes) return;
		const sent = new Map(given.notes.map(note => [note.id, note.text]));
		changeNotes(given.worktree, notes.filter(note => sent.get(note.id) !== note.text));
	}

	let lastNote = 0;
	function changeNotes(worktreeId: string, notes: readonly ReviewNote[]): void {
		const { [worktreeId]: _gone, ...others } = state.reviews;
		const chosen = state.chosenNote;
		// A chosen note that went is no longer chosen.
		const chosenGone = chosen !== null && chosen.worktree === worktreeId && !notes.some(note => note.id === chosen.id);
		update({ reviews: notes.length > 0 ? { ...others, [worktreeId]: notes } : others, ...(chosenGone ? { chosenNote: null } : {}) });
	}

	/**
	 * Whether a step that would drop a file tab's draft may go ahead now.
	 * With unsaved edits it may not: the tab shows, and the person is
	 * asked, unless another dialog is open, when the step is just not taken.
	 */
	function mayDropDraft(id: string, then: UnsavedFileStep): boolean {
		const view = state.files[id];
		if (!view || !hasUnsavedEdits(view)) return true;
		if (state.dialog === null) update({ ...docShown(view.worktree, id), dialog: { kind: "unsaved-file", file: id, then } });
		return false;
	}

	/** Counts file and diff tabs, so each has an id of its own (`doc-1`, `doc-2`), in the order they opened. */
	let docTabs = 0;
	const newDocId = () => `doc-${++docTabs}`;

	/** What shows a file or diff tab of a worktree: the worktree selected, its Workspace tab, and the tab as the one shown there. */
	function docShown(worktreeId: string, id: string): Partial<AppState> {
		const selection = selectionFor(state.repositories, worktreeId);
		return { ...(selection ? { selection, main: null } : {}), tab: "workspace", shownDocs: { ...state.shownDocs, [worktreeId]: id } };
	}

	/**
	 * The preview tab a single-click open replaces: the one of the pane that
	 * last had the keyboard, the shown one first, never one with unsaved
	 * edits. Null when that pane has none.
	 */
	function previewToReplace(worktreeId: string): string | null {
		const tabs = focusedTabs(worktreeId, docsOf(state, worktreeId).map(docId));
		const shown = state.shownDocs[worktreeId];
		const order = shown !== undefined && tabs.includes(shown) ? [shown, ...tabs.filter(tab => tab !== shown)] : tabs;
		return order.find(id => {
			const doc = docById(state, id);
			return doc !== null && (doc.kind === "diff" ? doc.diff.preview : doc.view.preview && !hasUnsavedEdits(doc.view));
		}) ?? null;
	}

	/** The file and diff tabs without `id`. */
	const withoutDoc = (id: string) => withoutDocIn(state, id);

	/** A preview tab becomes a normal one: double-clicked, edited, or dragged to another pane. */
	function keepTab(id: string): void {
		const view = state.files[id];
		if (view?.preview) return update({ files: { ...state.files, [id]: { ...view, preview: false } } });
		const diff = state.diffs[id];
		if (diff?.preview) update({ diffs: { ...state.diffs, [id]: { ...diff, preview: false } } });
	}

	/**
	 * What closing a file or diff tab changes: it goes, and when it showed,
	 * the tab of its pane used before it shows, or the chosen chip.
	 */
	const closedDoc = (id: string): Partial<AppState> => closedDocIn(state, id);

	/** Every file of a worktree, the ignored ones when asked. Never throws. */
	async function listFilesOf(worktreeId: string, ignored: boolean): Promise<WorktreeFilesResult> {
		const selection = selectionFor(state.repositories, worktreeId);
		const worktree = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		if (!selection || !worktree) return { outcome: "not-listed", message: "That worktree is no longer listed. The files were not listed." };
		try {
			return await engine.listWorktreeFiles({ repository: selection.repository, worktree: worktree.path, ignored });
		} catch (error) {
			return { outcome: "failed", message: notHeard("back about the files", error, ". The files were not listed.") };
		}
	}

	/** The lines of a worktree's files that hold a text. Never throws. */
	async function searchWorktreeText(worktreeId: string, query: string, wholeWord = false): Promise<WorktreeTextSearchResult> {
		const selection = selectionFor(state.repositories, worktreeId);
		const worktree = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		if (!selection || !worktree) return { outcome: "not-listed", message: "That worktree is no longer listed. The files were not searched." };
		try {
			return await engine.searchWorktreeText({ repository: selection.repository, worktree: worktree.path, query, ...(wholeWord ? { wholeWord } : {}) });
		} catch (error) {
			return { outcome: "failed", message: notHeard("back about the search", error, ". The files were not searched.") };
		}
	}

	/** Who last changed a line of an open file. Never throws. */
	async function blameLine(fileId: string, shown: string, line: number): Promise<LineBlameResult> {
		const view = state.files[fileId];
		const text = view === undefined || view.outside ? null : shownTextForGit(view, shown);
		if (view === undefined || text === null) return { outcome: "unknown", message: "The file is not one of a worktree that shows as text." };
		try {
			return await engine.blameLine({ repository: view.repository, worktree: view.worktreePath, path: view.path, text, line });
		} catch (error) {
			return { outcome: "unknown", message: notHeard("back about the line", error, ".") };
		}
	}

	/** Counts terminal path clicks, so only the last one's lookup opens anything. */
	let terminalPathClicks = 0;

	async function openTerminalPath(worktreeId: string, path: string, at: { line: number; column: number | null } | undefined, shellFolder: string | null): Promise<void> {
		const click = ++terminalPathClicks;
		const selection = selectionFor(state.repositories, worktreeId);
		const worktree = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		if (!selection || !worktree) return;
		const target = await terminalPathTarget(worktree, path, shellFolderInWorktree(worktree, shellFolder), {
			async exists(relative) {
				try {
					const read = await engine.readWorktreeFile({ repository: selection.repository, worktree: worktree.path, path: relative });
					return read.outcome !== "missing";
				} catch {
					// Not heard: open the path as written, as before.
					return true;
				}
			},
			listFiles: ignored => listFilesOf(worktreeId, ignored),
		});
		if (click !== terminalPathClicks || selectionFor(state.repositories, worktreeId) === null) return;
		if (target.kind === "open") {
			openFile(worktreeId, target.path, at);
			return;
		}
		if (state.dialog !== null || state.quitRequest !== null) return;
		update({ dialog: { kind: "quick-open", worktree: worktreeId, choice: { path, files: target.files, at: at ?? null } } });
	}

	/** Search in files over the selected worktree, opened, or closed when it is open (issue 760, 754). */
	function toggleSearchFiles(start: SearchFilesStart = {}): void {
		if (state.dialog?.kind === "search-files") update({ dialog: null });
		else if (state.dialog === null && state.quitRequest === null && state.selection !== null && quickOpenBlockedReason(state) === null) {
			update({ dialog: { kind: "search-files", worktree: state.selection.worktree, ...start } });
		}
	}

	/** Go to definition elsewhere, find references, and go back, with the places jumped from (issue 754). */
	const editorJumps = createEditorJumps({
		getState: () => state,
		openFile,
		searchWorktreeText,
		openSearchFiles: toggleSearchFiles,
	});

	function openFile(worktreeId: string, path: string, at?: { line: number; column?: number | null }, jump?: FileJump, sticky = false): void {
		const selection = selectionFor(state.repositories, worktreeId);
		const worktree = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		if (!selection || !worktree) return;
		const relative = pathInWorktree(worktree, path);
		// A complete path outside the worktree opens read-only; a relative one that steps out does not open.
		const outside = relative === null ? normalCompletePath(path) : null;
		const wanted = relative ?? outside;
		// A new object for every link, so the same place asked twice is gone to twice.
		const place: FilePlace | null = at === undefined ? null : { line: at.line, column: at.column ?? null };
		// The file open already: its tab shows as it is, edits and all, without reading it again. A place to go to moves the caret there.
		const open = fileTabsOf(state, worktreeId).find(candidate => isOpenAlready(candidate, wanted, outside !== null, worktree.path));
		if (open) {
			const { goTo, mode } = reopened(open, place);
			const preview = open.preview && !sticky;
			const files = goTo !== open.goTo || mode !== open.mode || preview !== open.preview ? { files: { ...state.files, [open.id]: { ...open, goTo, mode, preview } } } : {};
			editorJumps.opened(worktreeId, jump);
			update({ ...docShown(worktreeId, open.id), ...files });
			return;
		}
		// A single click opens in the pane's preview tab, in place of what it showed; a double click opens a tab of its own.
		const id = (sticky ? null : previewToReplace(worktreeId)) ?? newDocId();
		const view = newFileView({ id, worktree: worktreeId, preview: !sticky, repository: selection.repository, worktreePath: worktree.path, path, wanted, outside: outside !== null, place });
		const rest = withoutDoc(id);
		editorJumps.opened(worktreeId, jump);
		update({ ...docShown(worktreeId, id), diffs: rest.diffs, files: { ...rest.files, [id]: view } });
		if (wanted !== null) void fileViewer.read(id);
	}

	function closeFile(id: string): void {
		if (!state.files[id] || !mayDropDraft(id, { kind: "close" })) return;
		update(closedDoc(id));
	}

	function loadFromDisk(id: string): void {
		const view = state.files[id];
		if (!view || view.saving || !mayDropDraft(id, { kind: "load" })) return;
		fileViewer.load(id);
	}

	function editFile(id: string): void {
		const view = state.files[id];
		if (!view || !canEditFile(view)) return;
		fileViewer.change(id, { mode: "edit", draft: view.draft ?? editableFileText(view)! });
	}

	/** The text typed in a file tab. A preview tab that now holds unsaved edits becomes a normal one, so no open replaces it. */
	function changeDraft(id: string, text: string): void {
		fileViewer.changeDraft(id, text);
		const view = state.files[id];
		if (view?.preview && hasUnsavedEdits(view)) keepTab(id);
	}

	/** Take the step a question about unsaved edits held back, now that the draft may go. */
	function continueAfterDraft(id: string, then: UnsavedFileStep): void {
		if (then.kind === "close") closeFile(id);
		else loadFromDisk(id);
	}

	async function answerUnsavedFile(answer: "save" | "discard" | "keep"): Promise<void> {
		const dialog = state.dialog;
		if (dialog?.kind !== "unsaved-file") return;
		const { file: id, then } = dialog;
		if (answer === "keep") {
			update({ dialog: null });
			return;
		}
		if (answer === "save") {
			// The question stays while saving. When the save did not write, it closes and the reason shows in a file tab.
			const saved = await fileViewer.save(id);
			if (!saved) {
				if (state.dialog === dialog) update({ dialog: null });
				return;
			}
		} else {
			fileViewer.discardEdits(id);
		}
		if (state.dialog === dialog) update({ dialog: null });
		continueAfterDraft(id, then);
	}

	/** Forget the notes of a worktree that left the list. */
	function forgetGoneReviews(): void {
		const listed = new Set(state.repositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
		const kept = Object.entries(state.reviews).filter(([id]) => listed.has(id));
		if (kept.length !== Object.keys(state.reviews).length) update({ reviews: Object.fromEntries(kept) });
	}

	/** A worktree in the list by its identity, with its repository's path. */
	function listedWorktree(worktreeId: string): { repository: string; worktree: Worktree } | null {
		for (const repository of state.repositories) {
			const worktree = repository.worktrees.find(candidate => candidate.id === worktreeId);
			if (worktree) return { repository: repository.path, worktree };
		}
		return null;
	}

	async function prepareReview(worktreeId: string): Promise<string | null> {
		const found = listedWorktree(worktreeId);
		const notes = state.reviews[worktreeId];
		if (!notes || notes.length === 0) return null;
		if (found) {
			// Each noted file is read again, so a line that changed since is marked before the preview shows.
			// A note on an unchanged line is judged against the diff with those lines filled in, as in a diff tab. Not heard: the note stays as it was.
			const view = state.changes;
			await Promise.all(notedFiles(notes).map(async ({ comparison, file }) => {
				const listed = view?.worktree === worktreeId && view.compared === comparison ? view.files : null;
				const { judged } = await readJudgedDiff(found.repository, found.worktree.path, comparison, file, listed);
				if (judged !== null) markNotes(worktreeId, comparison, file, judged);
			}));
		}
		const now = state.reviews[worktreeId];
		return now && now.length > 0 ? buildReviewMessage(now) : null;
	}

	async function showReviewNote(worktreeId: string, id: string): Promise<string | null> {
		const note = state.reviews[worktreeId]?.find(candidate => candidate.id === id);
		const view = state.changes;
		if (!note || view?.worktree !== worktreeId) return null;
		if (view.compared !== note.comparison) {
			if (note.comparison === "base" && view.base !== null && !view.base.usable) return "This note is on the comparison with the base, which cannot be used now.";
			await compareChanges(note.comparison);
		}
		const now = state.changes;
		if (now?.worktree !== worktreeId || now.compared !== note.comparison) return null;
		if (!now.files?.some(candidate => sameFileChange(candidate, note.file))) return `${note.file.path} is no longer listed in this comparison.`;
		update({ noteInView: { worktree: worktreeId, id }, chosenNote: { worktree: worktreeId, id } });
		await selectChangedFile(note.file);
		// Reading the diff marks the note outdated when its lines changed. Its old lines may still show in part.
		const after = state.reviews[worktreeId]?.find(candidate => candidate.id === id);
		const diff = state.changes?.diff;
		if (!after?.outdated) return null;
		const shown = diff?.outcome === "read" && noteLinesShown(after, fillUnchanged(diff.diff, state.changes?.unchanged ?? null));
		return shown ? null : "Its lines changed or left the diff since the note, so they may not show.";
	}

	function worktreeOf(repositoryPath: string, worktreeId: string) {
		return state.repositories.find(candidate => candidate.path === repositoryPath)?.worktrees.find(candidate => candidate.id === worktreeId) ?? null;
	}

	/** A listed worktree by its registered path, as requests to the engine name it. */
	function worktreeAt(repositoryPath: string, worktreePath: string) {
		return state.repositories.find(candidate => candidate.path === repositoryPath)?.worktrees.find(candidate => candidate.path === worktreePath) ?? null;
	}

	async function readChanges(repositoryPath: string, worktreeId: string, options: ReadChangesOptions = {}): Promise<void> {
		const worktree = worktreeOf(repositoryPath, worktreeId);
		if (!worktree) return;
		// A write settles at the first read of the list that starts after it ended, whichever asked for it (see ./changes-view.ts).
		const read = changesView.startListRead(worktreeId);
		// Whether the person asked for what this read follows (see `loudFollow`); read before the view is touched.
		const asked = loudFollow.delete(repositoryPath);
		const quiet = options.follows === true && readsQuietly(state.changes, worktreeId, asked);
		if (state.changes?.worktree !== worktreeId || state.changes.repository !== repositoryPath) {
			update({ changes: emptyChanges(repositoryPath, worktreeId) });
		}
		// A read the file watch started draws nothing: it is not an operation, so no spinner, dim, or announcement.
		const answer = await readChangedFiles(repositoryPath, worktreeId, worktree.path, quiet);
		const view = state.changes;
		if (!read.current() || view?.worktree !== worktreeId) return;
		if (answer.outcome !== "read") {
			update({ changes: { ...view, problem: answer.message } });
			return;
		}
		// Only one diff tab's diff is read: nothing is read for a file no tab shows.
		const open = readDiffTab(worktreeId, view);
		const { moved, settledWrites } = read.settle(answer.files);
		const after = changesAfterRead(view, answer, open, moved, settledWrites);
		const { selected } = after;
		const next = keptList(view, after.next);
		// A viewed file whose diff changed since, or that left the list, is no longer viewed.
		const viewed = keptViewed(worktreeId, answer.compared, answer.files);
		if (viewed !== state.viewed) update({ viewed });
		// Each diff tab follows its file to its new entry; one whose file is no longer changed has nothing to show, and closes.
		const tabs = diffTabsAfterRead(state.diffs, worktreeId, answer.files, moved);
		const closing = closedDocsIn(state, tabs.closed);
		// The same answer leaves the view as it was, so an open dialog and the rows are not drawn again.
		if (tabs.diffs !== undefined || !readChangedNothing(view, next)) update({ ...closing, ...(tabs.diffs !== undefined ? { diffs: tabs.diffs } : {}), changes: next });
		if (selected) await readDiff(next, selected, worktree.path);
	}

	/** Ask the engine for the changed files of a worktree, in the comparison chosen for it. */
	async function readChangedFiles(repositoryPath: string, worktreeId: string, worktreePath: string, quiet: boolean): Promise<FileChangesResult> {
		const compare = chosenComparison(state.layout, worktreeId);
		let answer!: FileChangesResult;
		const ask = async () => {
			try {
				answer = await engine.readFileChanges({ repository: repositoryPath, worktree: worktreePath, compare });
			} catch (error) {
				answer = { outcome: "failed", message: unheard("the changed files", error) };
			}
		};
		if (quiet) await ask();
		else await track({ kind: "read-changes", worktree: worktreeId }, ask);
		return answer;
	}

	const portTickets = new Map<string, number>();
	async function readPorts(repositoryPath: string, worktreeId: string): Promise<void> {
		const worktree = worktreeOf(repositoryPath, worktreeId);
		if (!worktree) return;
		const ticket = (portTickets.get(worktree.path) ?? 0) + 1;
		portTickets.set(worktree.path, ticket);
		let answer: PortsResult;
		try {
			answer = await engine.readPorts({ repository: repositoryPath, worktree: worktree.path });
		} catch {
			// Not heard: the last answer stays, and the next trigger asks again.
			return;
		}
		if (answer.outcome === "hidden" || portTickets.get(worktree.path) !== ticket) return;
		update({
			ports: { ...state.ports, [worktree.path]: answer },
			...(answer.outcome === "read" ? { portClashes: answer.clashes } : {}),
		});
	}

	let chopsTicket = 0;
	async function readChops(repositoryPath: string): Promise<void> {
		const ticket = ++chopsTicket;
		if (state.chops?.repository !== repositoryPath) update({ chops: { repository: repositoryPath, list: null } });
		let answer: ChopList;
		try {
			answer = await engine.listChops({ repository: repositoryPath });
		} catch (error) {
			answer = { outcome: "failed", message: unheard("the chops", error) };
		}
		if (ticket !== chopsTicket || state.chops?.repository !== repositoryPath) return;
		update({ chops: { repository: repositoryPath, list: answer } });
	}

	async function listWorkflows(repository: string): Promise<WorkflowList> {
		try {
			return await engine.listWorkflows(repository);
		} catch (error) {
			return { ok: false, message: unheard("the workflows", error) };
		}
	}
	/** The latest read of each repository's workflows for the Workflows view, so an earlier answer never covers a later one. */
	const workflowListTickets = new Map<string, number>();

	const botsTickets = new Map<string, number>();
	/** The latest read of each repository's bots, which an earlier one waits for once it is superseded. */
	const botsReads = new Map<string, Promise<BotList>>();
	/** Read a repository's bots into `bots`. A read superseded by a later one answers what the latest read gave. */
	function readBots(repositoryPath: string): Promise<BotList> {
		const ticket = (botsTickets.get(repositoryPath) ?? 0) + 1;
		botsTickets.set(repositoryPath, ticket);
		const read = (async (): Promise<BotList> => {
			let answer: BotList;
			try {
				answer = await engine.listBots(repositoryPath);
			} catch (error) {
				answer = { state: "failed", message: unheard("the bots", error) };
			}
			if (botsTickets.get(repositoryPath) !== ticket) return botsReads.get(repositoryPath)!;
			update({ bots: { ...state.bots, [repositoryPath]: withBotList(state.bots[repositoryPath], answer) } });
			// The worktrees bots took and the skip lists are read with every list, so badges and Retry stay current; so are the Slack states.
			await Promise.all([readBotRecords(repositoryPath), readSlackStates(repositoryPath)]);
			botRunner?.listed(repositoryPath, answer);
			return answer;
		})();
		botsReads.set(repositoryPath, read);
		return read;
	}

	const slackTickets = new Map<string, number>();
	/** Read the Slack state of each bot with a `slack` block in the repository's latest list. A read superseded by a later one is dropped. */
	async function readSlackStates(repositoryPath: string): Promise<void> {
		const list = state.bots[repositoryPath]?.list ?? null;
		if (list?.state !== "listed") return;
		const ticket = (slackTickets.get(repositoryPath) ?? 0) + 1;
		slackTickets.set(repositoryPath, ticket);
		const bots = list.slack ? slackBotsOf(list.bots) : [];
		const read = await Promise.all(bots.map(async ({ name, slack }): Promise<[string, SlackState][]> => {
			try {
				return [[name, await engine.slackState(repositoryPath, name, slack.app, slack.owner)]];
			} catch {
				// Kept as last read: the next read tries again.
				return [];
			}
		}));
		if (slackTickets.get(repositoryPath) !== ticket) return;
		changeBots(repositoryPath, view => withSlackStates(view, bots.map(bot => bot.name), Object.fromEntries(read.flat())));
	}

	/** Repositories whose staged items were brought back from the records, once for the window's life. */
	const stagedRestored = new Set<string>();

	/**
	 * Read the worktrees bots took and their skip lists into `bots`. The first
	 * read of a repository with its worktrees listed brings back a staged item
	 * for each worktree whose agent never started, such as after a restart; a
	 * worktree left by a failed take, whose key is skipped, is not one. Never
	 * throws.
	 */
	async function readBotRecords(repositoryPath: string): Promise<void> {
		let records: BotRecords;
		try {
			records = await engine.botRecords(repositoryPath);
		} catch {
			return;
		}
		const restore = !stagedRestored.has(repositoryPath) && state.repositories.some(candidate => candidate.path === repositoryPath && candidate.worktrees.length > 0);
		if (restore) stagedRestored.add(repositoryPath);
		changeBots(repositoryPath, view => {
			let next = withBotRecords(view, records);
			if (!restore) return next;
			for (const link of listedBotWorktrees(repositoryPath, records.worktrees)) {
				if (link.started || (records.skip[link.bot] ?? []).includes(link.key) || next.needsYou.some(item => item.bot === link.bot && item.key === link.key)) continue;
				next = withBotItem(next, { bot: link.bot, key: link.key, kind: "staged", detail: link.title, worktree: link.worktree, url: link.url });
			}
			return next;
		});
	}

	const listedBotWorktrees = (repositoryPath: string, links?: readonly BotWorktree[]) => listedBotWorktreesOf(state, repositoryPath, links);

	/** Bot worktrees whose agent is finished, which count against no cap from then on, even if the person talks to it again. */
	const finishedBotWorktrees = new Set<string>();
	/** The agent session each bot worktree's agent started in, while the window knows it. */
	const botAgentSessions = new Map<string, string>();

	/**
	 * Whether a bot worktree's agent is finished: its status turned done, or
	 * the agent ended or was closed, whichever came first. A worktree whose
	 * agent never started, or whose session was not seen since a restart,
	 * counts until it is removed.
	 */
	function botWorktreeFinished(repositoryPath: string, link: BotWorktree): boolean {
		if (finishedBotWorktrees.has(link.worktree)) return true;
		const id = state.repositories.find(candidate => candidate.path === repositoryPath)?.worktrees.find(worktree => worktree.path === link.worktree)?.id;
		const sessions = state.terminals.filter(session => session.worktree === id);
		const tracked = botAgentSessions.get(link.worktree);
		const gone = tracked !== undefined && !sessions.some(session => session.id === tracked);
		const ended = sessions.some(session => (session.kind === "agent" || session.endedAgent !== undefined) && (session.state.kind === "exited" || session.endedAgent !== undefined || shownStatus(session).kind === "done"));
		if (gone || ended) finishedBotWorktrees.add(link.worktree);
		return gone || ended;
	}

	/**
	 * How many of a bot's worktrees count against its cap: listed, their agent
	 * not finished, no pull request opened or open for them, and not left by a
	 * failed take (whose claim Timber released).
	 */
	function botRunning(repositoryPath: string, bot: string): number {
		const skipped = state.bots[repositoryPath]?.skip[bot] ?? [];
		return listedBotWorktrees(repositoryPath).filter(link => link.bot === bot && !skipped.includes(link.key)
			&& botWorktreeCounts(link, botWorktreeFinished(repositoryPath, link), state.pullRequests[repositoryPath])).length;
	}

	/** A `pr` bot's worktrees after the agent: the pull request, the merge check, and done (see ./bot-lifecycle.ts). */
	const botLifecycle = createBotLifecycle({
		openBotPullRequest: request => engine.openBotPullRequest(request),
		finishBot: request => engine.finishBot(request),
		links: (repositoryPath, bot) => listedBotWorktrees(repositoryPath).filter(link => link.bot === bot),
		agent: (repositoryPath, link) => botWorktreeFinished(repositoryPath, link) ? "finished" : botAgentSessions.has(link.worktree) ? "running" : "unknown",
		pullRequests: repositoryPath => state.pullRequests[repositoryPath],
		head: (repositoryPath, path) => state.repositories.find(candidate => candidate.path === repositoryPath)?.worktrees.find(worktree => worktree.path === path)?.head ?? null,
		refreshPullRequests: repositoryPath => refreshPullRequests(repositoryPath),
		readRecords: readBotRecords,
		log: (repositoryPath, bot, text) => noteBot(repositoryPath, bot, text),
		items: (repositoryPath, items) => addBotItems(repositoryPath, items),
		settled: (repositoryPath, bot, key) => changeBots(repositoryPath, view => withoutBotItem(view, bot, key)),
		stepped(repositoryPath, link, step) {
			void slackItems.step(repositoryPath, link.bot, link.key, step);
			// An opened pull request frees its worktree's slot: the Slack queue need not wait for the next check.
			if (step.kind === "pr") botRunner?.slack(repositoryPath, link.bot);
		},
	});

	/** Issue mode: the issues Slack calls made, their queue, and what their threads hear (see ./slack-items.ts). */
	const slackItems = createSlackItems({
		engine,
		bot: runnableBot,
		links: (repositoryPath, bot) => (state.bots[repositoryPath]?.worktrees ?? []).filter(link => link.bot === bot),
		skipped: (repositoryPath, bot) => state.bots[repositoryPath]?.skip[bot] ?? [],
		log: (repositoryPath, bot, text) => noteBot(repositoryPath, bot, text),
		drain: (repositoryPath, bot) => botRunner?.slack(repositoryPath, bot),
	});

	/** The settings of a bot that may run now: listed valid, on, and approved here. */
	function runnableBot(repositoryPath: string, name: string): BotSettings | null {
		const bot = listedBot(state.bots[repositoryPath]?.list, name);
		return bot?.settings != null && bot.on && bot.approval === "approved" ? bot.settings : null;
	}

	/** Bot worktrees whose finished agent already took them a step further, so later session changes leave retries to the checks. */
	const botFinishSeen = new Set<string>();

	/** A session changed in a worktree a `pr` bot took: once its agent finished, its pull request opens without waiting for the next check. */
	function botSessionChanged(session: TerminalSession | undefined): void {
		if (session === undefined) return;
		const worktreeId = session.worktree;
		const repository = state.repositories.find(candidate => candidate.worktrees.some(worktree => worktree.id === worktreeId));
		const path = repository?.worktrees.find(worktree => worktree.id === worktreeId)?.path;
		if (repository === undefined || path === undefined) return;
		const link = listedBotWorktrees(repository.path).find(each => each.worktree === path);
		// A bot's agent that finished frees a slot for its Slack queue at once, not at the next check.
		if (link !== undefined && botWorktreeFinished(repository.path, link)) botRunner?.slack(repository.path, link.bot);
		const bot = link === undefined ? null : runnableBot(repository.path, link.bot);
		if (link === undefined || bot === null || bot.level !== "pr" || botFinishSeen.has(path) || !botWorktreeFinished(repository.path, link)) return;
		botFinishSeen.add(path);
		void botLifecycle.advance(repository.path, bot, path);
	}

	/** Keep items that need the person and tell about them on the desktop: the first few one by one, then one notice for the rest. */
	function addBotItems(repositoryPath: string, items: readonly SharedBotItem[]): void {
		if (items.length === 0) return;
		changeBots(repositoryPath, view => items.reduce((next, item) => withBotItem(next, item), view ?? withBotList(undefined, null)));
		const notices = items.slice(0, BOT_NOTICE_LIMIT).map(item => describeBotNotice(repositoryPath, item));
		if (items.length > BOT_NOTICE_LIMIT) notices.push(describeBotNoticeRest(repositoryPath, items[0]!.bot, items.length - BOT_NOTICE_LIMIT));
		for (const notice of notices) {
			engine.notifyBot(notice).catch(() => {
				// The item is in the Bots view either way.
			});
		}
	}

	/** Add a line to a bot's log. A check that found nothing to do replaces the check line before it, so idle checks do not push out what happened. */
	const noteBot = (repositoryPath: string, bot: string, text: string) => changeBots(repositoryPath, view => {
		const last = view?.log[bot]?.at(-1);
		const idle = last !== undefined && text.startsWith(BOT_CHECKING) && last.text.startsWith(BOT_CHECKING);
		const kept = idle ? { ...view!, log: { ...view!.log, [bot]: view!.log[bot]!.slice(0, -1) } } : view;
		return withBotLog(kept, bot, { at: Date.now(), text });
	});

	/**
	 * Start the agent of the bot that took a worktree, with its prompt, as
	 * `openTerminal` starts a session: after any request already being
	 * answered there. Answers the session that started, or why none did.
	 */
	async function startBotAgentIn(repositoryPath: string, worktreePath: string, agent: string | null): Promise<{ ok: true; session: string } | { ok: false; message: string }> {
		const request: OpenTerminalRequest = { repository: repositoryPath, worktree: worktreePath, cols: 80, rows: 24, ...(agent === null ? {} : { agent }) };
		let answer: OpenTerminalResult | null = null;
		await openTerminalInTurn(request, async () => answer = await engine.startBotAgent({ repository: repositoryPath, worktree: worktreePath, cols: 80, rows: 24 }));
		const result = answer as OpenTerminalResult | null;
		if (result?.outcome === "opened") {
			botAgentSessions.set(worktreePath, result.session.id);
			return { ok: true, session: result.session.id };
		}
		return { ok: false, message: result === null ? "Another session was starting there, so no agent started." : result.message };
	}

	/** A bot took an issue: the repository is read again, setup runs when Timber skipped it, and the agent starts, or the worktree is staged. */
	async function botTaken(repositoryPath: string, bot: BotSettings, take: Extract<BotTake, { outcome: "taken" }>, issue: BotIssue): Promise<void> {
		const path = take.worktree.path;
		// A worktree at this path before, such as one removed and taken again, was another run: its agent is not this one's.
		finishedBotWorktrees.delete(path);
		botFinishSeen.delete(path);
		botAgentSessions.delete(path);
		await reloadOne(repositoryPath);
		await readBotRecords(repositoryPath);
		const listed = state.repositories.find(candidate => candidate.path === repositoryPath)?.worktrees.some(worktree => worktree.path === path) ?? false;
		const staged = (detail: string): SharedBotItem => ({ bot: bot.name, key: take.key, kind: "staged", detail, worktree: path, url: issue.url });
		if (!listed) {
			noteBot(repositoryPath, bot.name, `${take.worktree.branch} is not listed after the take, so nothing started in it.`);
			await slackItems.step(repositoryPath, bot.name, take.key, { kind: "needs-person", reason: `${take.worktree.branch} is not listed after the take, so nothing started in it.` });
			return;
		}
		// Setup runs first, in a session the person can see, as New worktree runs it; the agent is asked for once it is there.
		if (take.setupSkipped) await openTerminalInTurn({ repository: repositoryPath, worktree: path, cols: 80, rows: 24, timberWorktreeSetup: bot.workflow === null ? {} : { workflow: bot.workflow } });
		if (bot.level === "stage") {
			addBotItems(repositoryPath, [staged(issue.title)]);
			await slackItems.step(repositoryPath, bot.name, take.key, { kind: "staged" });
			return;
		}
		const started = await startBotAgentIn(repositoryPath, path, bot.agent);
		if (started.ok) {
			noteBot(repositoryPath, bot.name, `Started the agent for ${take.key}.`);
			changeBots(repositoryPath, view => withoutBotItem(view, bot.name, take.key));
			await slackItems.step(repositoryPath, bot.name, take.key, { kind: "started" });
			return;
		}
		noteBot(repositoryPath, bot.name, `No agent started for ${take.key}: ${started.message}`);
		addBotItems(repositoryPath, [staged(started.message)]);
		await slackItems.step(repositoryPath, bot.name, take.key, { kind: "needs-person", reason: `No agent started for ${take.key}: ${started.message}` });
	}

	function changeBots(repositoryPath: string, change: (view: BotsView | undefined) => BotsView): void {
		update({ bots: { ...state.bots, [repositoryPath]: change(state.bots[repositoryPath]) } });
	}

	const listedBot = (list: BotList | null | undefined, name: string): ListedBot | null => list?.state === "listed" ? list.bots.find(bot => bot.name === name) ?? null : null;

	/**
	 * Read a bot's file for the approval dialog, between two reads of the
	 * list that give the same pair of digests, so the text shown was on disk
	 * while that pair held. Tries a few times while the file keeps changing.
	 */
	async function showBotApproval(repositoryPath: string, name: string): Promise<void> {
		for (let attempt = 0; attempt < 3; attempt += 1) {
			const before = listedBot(await readBots(repositoryPath), name);
			const refused = approvalRefusal(before, name);
			if (refused !== null) {
				showToast(refused, true);
				return;
			}
			const { text, problem } = await readBotText(repositoryPath, name, before!.path);
			const after = listedBot(await readBots(repositoryPath), name);
			if (!sameBotDigests(after, before!)) continue;
			if (state.dialog !== null && state.dialog.kind !== "palette") {
				showToast(`${name} needs your approval. Turn it on again once this dialog is closed.`, true);
				return;
			}
			update({ dialog: { kind: "approve-bot", repository: repositoryPath, bot: after, text, problem } });
			return;
		}
		showToast(`${name} kept changing while it was read. Turn it on again.`, true);
	}

	/** Read a bot's file, by the path Timber gave, for the approval dialog: its text, or why it shows none. */
	async function readBotText(repositoryPath: string, name: string, path: string): Promise<{ text: string | null; problem: string | null }> {
		const relative = botFileInCheckout(repositoryPath, path);
		if (relative === null) return { text: null, problem: describeBotFileUnread(path, "it is not a file in .timber/bots of the primary checkout.") };
		let read: Awaited<ReturnType<Engine["readWorktreeFile"]>>;
		try {
			read = await engine.readWorktreeFile({ repository: repositoryPath, worktree: repositoryPath, path: relative });
		} catch (error) {
			read = { outcome: "failed", message: unheard(`the file of ${name}`, error) };
		}
		return botFileText(relative, read);
	}

	/** Open a bot file, by the absolute path Timber gave, in a file tab of the repository's primary checkout. */
	function openBotPath(repositoryPath: string, path: string): void {
		const relative = botFileInCheckout(repositoryPath, path);
		const primary = state.repositories.find(repository => repository.path === repositoryPath)?.worktrees.find(worktree => worktree.primary);
		if (relative === null || primary === undefined) {
			showToast(`${path} is not a file in .timber/bots of the primary checkout, so it was not opened.`, true);
			return;
		}
		openFile(primary.id, relative);
	}

	async function saveBotEnabled(repositoryPath: string, name: string, on: boolean): Promise<BotSettingResult> {
		let result: BotSettingResult;
		try {
			result = await engine.setBotEnabled(repositoryPath, name, on);
		} catch (error) {
			result = { ok: false, message: notHeard(`back about turning ${name} ${on ? "on" : "off"}`, error) };
		}
		if (!result.ok) showToast(result.message, true);
		await readBots(repositoryPath);
		return result;
	}

	/** Put a prompt chop's text, as listed or as edited for this run, on the clipboard. */
	async function copyPrompt(repositoryPath: string, name: string, text?: string, noAgent: "none-found" | MissingPick | null = null): Promise<void> {
		const offered = offeredChops(state);
		const list = offered?.repository === repositoryPath ? offered.list : null;
		const chop = findListedChop(listedChops(list), name);
		if (chop === null || chop.kind !== "prompt") {
			showToast(`No prompt chop called "${name}" is listed for this repository now.`, true);
			return;
		}
		try {
			await engine.writeClipboard(text ?? chop.text);
		} catch {
			showToast(`${chop.name} could not be put on the clipboard.`, true);
			return;
		}
		if (noAgent !== null) showToast(describePromptCopiedNoAgentFound(chop.name, noAgent), true);
		else showToast(describePromptCopied(chop.name));
	}

	/** Send a prompt chop to a running agent session, which shows once it went. */
	async function sendPromptChop(repositoryPath: string, worktreeId: string, worktreePath: string, name: string, size: { cols: number; rows: number }, session: string, approve?: string, text?: string): Promise<void> {
		let result: RunChopResult;
		try {
			result = await engine.runChop({ repository: repositoryPath, worktree: worktreePath, chop: name, ...size, session, ...(approve === undefined ? {} : { approve }), ...(text === undefined ? {} : { text }) });
		} catch (error) {
			showToast(notHeard("back about the prompt", error, ". It may have been sent: look at the agent before you send it again."), true);
			return;
		}
		if (result.outcome === "sent") {
			if (!state.terminals.some(known => known.id === result.session.id)) update({ terminals: withTerminal(state.terminals, result.session.id, result.session) });
			showToast(describePromptSent(name, result.session.name));
			revealSession(result.session.id);
			return;
		}
		if (result.outcome === "needs-approval") {
			if (state.dialog === null || state.dialog.kind === "palette") update({ dialog: { kind: "approve-chop", repository: repositoryPath, worktree: worktreeId, chop: result.chop, path: result.path, session, ...(text === undefined ? {} : { text }) } });
			else showToast(`${name} comes from the repository and needs your approval. Send it again once this dialog is closed.`, true);
			return;
		}
		if (result.outcome === "opened") return;
		showToast(`${name} was not sent: ${result.message}`, true);
	}

	async function runChop(repositoryPath: string, worktreeId: string, name: string, size: { cols: number; rows: number }, options: RunChopOptions = {}): Promise<void> {
		const { approve, text } = options;
		// With "Use chops" off, nothing runs a chop, whatever asked.
		if (!state.preferences.useChops) return;
		// Chosen is enough to be the last one, even when it then asks first or cannot start.
		if (state.lastChops[repositoryPath] !== name) update({ lastChops: { ...state.lastChops, [repositoryPath]: name } });
		const listed = findListedChop(listedChops(state.chops?.repository === repositoryPath ? state.chops.list : null), name);
		if (listed?.kind === "prompt" && await promptChopTaken(repositoryPath, worktreeId, name, size, listed, options)) return;
		const worktree = worktreeOf(repositoryPath, worktreeId);
		// After the approval dialog closed, or for a prompt, whose palette entry does not wait for a starting session,
		// a run that cannot start says so: nothing else would.
		const blocked = (why: string) => {
			if (approve !== undefined || listed?.kind === "prompt") showToast(`${name} was not started: ${why}`, true);
		};
		if (!worktree) return blocked("the worktree is no longer listed.");
		if (isBeingRemoved(state, repositoryPath, worktree.path)) return blocked(BEING_REMOVED_REASON);
		if (state.operations.some(operation => operation.kind === "open-terminal" && operation.worktree === worktreeId)) return blocked("another session is starting there. Run it again in a moment.");
		await track({ kind: "open-terminal", worktree: worktreeId, agent: name }, () => openChopSession(repositoryPath, worktreeId, worktree.path, name, size, approve, text));
	}

	/**
	 * Run a prompt chop where it goes: copied with no agent saved, sent to a
	 * running agent, or a dialog that asks where. Whether it was taken care
	 * of here; false when it starts a new agent, as any other chop starts.
	 */
	async function promptChopTaken(repositoryPath: string, worktreeId: string, name: string, size: { cols: number; rows: number }, listed: ListedChop, options: RunChopOptions): Promise<boolean> {
		const { approve, target, text } = options;
		// With no agent saved, the prompt has nowhere to go: it is copied instead.
		if (state.preferences.agents.length === 0) {
			await copyPrompt(repositoryPath, name, text);
			return true;
		}
		const worktree = worktreeOf(repositoryPath, worktreeId);
		const unsent = !worktree ? "the worktree is no longer listed." : isBeingRemoved(state, repositoryPath, worktree.path) ? BEING_REMOVED_REASON : null;
		if (unsent !== null) {
			showToast(`${name} was not sent: ${unsent}`, true);
			return true;
		}
		const where = target ?? promptPlace(state.terminals, worktreeId);
		if (where === null) {
			askWherePrompt(repositoryPath, worktreeId, name, text);
			return true;
		}
		if (where.session !== null) {
			await sendPromptChop(repositoryPath, worktreeId, worktree!.path, name, size, where.session, approve, text);
			return true;
		}
		if (listed.agent !== null) return false;
		const why = await missingDefaultAgent(repositoryPath);
		if (why === null) return false;
		await copyPrompt(repositoryPath, name, text, why);
		return true;
	}

	/** Ask where a prompt chop goes, never over a dialog the person opened meanwhile. */
	function askWherePrompt(repositoryPath: string, worktreeId: string, name: string, text: string | undefined): void {
		if (state.dialog === null || state.dialog.kind === "palette") update({ dialog: { kind: "send-prompt", repository: repositoryPath, worktree: worktreeId, chop: name, ...(text === undefined ? {} : { text }) } });
	}

	/**
	 * A new agent, the default one: looked for again now. With none found, or the repository's not there, the prompt is copied, as with none saved:
	 * why. While not known, the main process, which looks itself, decides: null.
	 */
	async function missingDefaultAgent(repositoryPath: string): Promise<"none-found" | MissingPick | null> {
		await locateAgents();
		const { agents } = state.preferences;
		const pick = repositoryPick(state, repositoryPath);
		return copiedFor(defaultAgent(agents, state.agentLocations, pick) === null ? whyNoDefaultAgent(agents, state.agentLocations, pick) : null);
	}

	/** Start a chop's session in a worktree, and show it, or the dialog that asks to approve it, or why it did not start. */
	async function openChopSession(repositoryPath: string, worktreeId: string, worktreePath: string, name: string, size: { cols: number; rows: number }, approve: string | undefined, text: string | undefined): Promise<void> {
		let problem: { message: string; command: string | null };
		try {
			const result = await engine.runChop({ repository: repositoryPath, worktree: worktreePath, chop: name, ...size, ...(approve === undefined ? {} : { approve }), ...(text === undefined ? {} : { text }) });
			if (result.outcome === "opened") {
				showChopSession(result.session, worktreeId);
				return;
			}
			if (result.outcome === "needs-approval") {
				// Never over a dialog the person opened meanwhile.
				if (state.dialog === null || state.dialog.kind === "palette") update({ dialog: { kind: "approve-chop", repository: repositoryPath, worktree: worktreeId, chop: result.chop, path: result.path, ...(text === undefined ? {} : { text }) } });
				else showToast(`${name} comes from the repository and needs your approval. Run it again once this dialog is closed.`, true);
				return;
			}
			// A run with no session never answers "sent".
			if (result.outcome === "sent") return;
			problem = chopRunProblem(result);
		} catch (error) {
			problem = { message: `The app did not hear whether ${name} started: ${messageOf(error)}`, command: null };
		}
		update({ terminalProblem: { worktree: worktreeId, agent: name, ...problem } });
	}

	/** Show the session a chop opened in its worktree. */
	function showChopSession(session: TerminalSession, worktreeId: string): void {
		update({
			// A change heard meanwhile, such as the prompt being sent, is newer than this answer.
			terminals: state.terminals.some(known => known.id === session.id) ? state.terminals : withTerminal(state.terminals, session.id, session),
			...shownNow(session),
			terminalProblem: state.terminalProblem?.worktree === worktreeId ? null : state.terminalProblem,
		});
	}

	/** A session put on screen in its worktree, and what it printed so far counted as seen. */
	function shownNow(session: TerminalSession): Pick<AppState, "shownSessions" | "unseenSessions"> & Partial<Pick<AppState, "shownDocs">> {
		return {
			shownSessions: { ...state.shownSessions, [session.worktree]: session.id },
			...chipOverDocs(session.worktree),
			unseenSessions: state.unseenSessions.filter(id => id !== session.id),
		};
	}

	async function insertChop(sessionId: string, name: string): Promise<void> {
		const session = state.terminals.find(candidate => candidate.id === sessionId);
		if (!session || session.state.kind !== "running") return;
		const offered = offeredChops(state);
		const list = offered?.repository === session.repository ? offered.list : null;
		const chop = findListedChop(commandChops(list), name);
		if (chop === null) {
			showToast(`No command chop called "${name}" is listed for this repository now.`, true);
			return;
		}
		let result: PasteResult;
		try {
			result = await engine.pasteTerminal(sessionId, chop.text);
		} catch (error) {
			showToast(notHeard("back about the chop", error, ". It may have been typed: look at the session before you insert it again."), true);
			return;
		}
		if (result.outcome !== "pasted") showToast(`${chop.name} was not inserted: ${result.message}`, true);
	}

	/** Stage or unstage through the Changes view's write-then-read path (see ./changes-view.ts). */
	function writeIndex(action: IndexAction, files: readonly FileChangeTarget[]): Promise<IndexWriteResult | null> {
		return changesView.writeIndex(action, files);
	}

	/** Discard through the Changes view's write-then-read path; a file open in a file tab that it names shows as it is on disk. */
	function discardFiles(files: readonly FileChangeTarget[]): Promise<DiscardResult | null> {
		const worktreeId = state.changes?.worktree;
		return changesView.discardFiles(files, (worktreePath, paths) => {
			if (worktreeId !== undefined) fileViewer.discarded(worktreeId, worktreePath, paths);
		});
	}

	function setCommitMessage(worktreeId: string, text: string): void {
		if ((state.commitMessages[worktreeId] ?? "") === text) return;
		update({ commitMessages: { ...state.commitMessages, [worktreeId]: text } });
	}

	async function commitStaged(): Promise<CommitResult | null> {
		const view = state.changes;
		if (!view?.files || view.compared !== "uncommitted" || writesWait(state, view)) return null;
		const worktree = worktreeOf(view.repository, view.worktree);
		if (!worktree) return null;
		const message = state.commitMessages[view.worktree] ?? "";
		if (commitBlocker(commitStateOf({ ...view, files: view.files }, message)) !== null) return null;
		const id = view.worktree;
		const ran = (run: CommitRun) => update({ commitRuns: { ...state.commitRuns, [id]: run } });
		ran({ running: true, problem: null, committed: null });
		// Through the Changes view's write-then-read path (see ./changes-view.ts): the list again while it shows, and the repository.
		return changesView.commitStaged(view.repository, id, worktree.path, message, result => {
			// Kept for the worktree whichever shows now, so a commit that ran while another worktree showed says how it ended on return.
			if (result.outcome === "committed") {
				const { [id]: _sent, ...others } = state.commitMessages;
				update({ commitMessages: others });
				if (state.generations[id]?.commit?.running === false) changeGeneration(id, "commit", null);
				ran({ running: false, problem: null, committed: { commit: result.commit, short: result.short } });
			} else {
				ran({ running: false, problem: { command: result.outcome === "failed" ? result.command : null, message: result.message }, committed: null });
			}
		}, () => reloadOne(view.repository));
	}

	function changeGeneration(worktreeId: string, kind: GenerateKind, run: GenerationRun | null): void {
		const { [kind]: _before, ...others } = state.generations[worktreeId] ?? {};
		update({ generations: { ...state.generations, [worktreeId]: run === null ? others : { ...others, [kind]: run } } });
	}

	/** Ask the engine once, naming the agent and the command as the window has them. Never throws. */
	async function askGenerator(id: string, kind: GenerateKind, repository: string, worktree: string, base: string | null): Promise<GenerateTextResult> {
		const choice = generatorOf(state);
		if (!choice.ok) return { outcome: "refused", message: choice.reason };
		try {
			return await engine.generateText({ id, kind, repository, worktree, base, shown: generateCommand(choice.generator) });
		} catch (error) {
			return { outcome: "failed", command: describeGenerateCommand(choice.generator), message: unheard("the agent", error) };
		}
	}

	/** One run whose text goes into a field, or waits beside it when `free` says the field is not as it was, or the worktree changed. */
	async function generateInto(worktreeId: string, kind: GenerateKind, repository: string, worktree: string, base: string | null, free: () => boolean): Promise<void> {
		const choice = generatorOf(state);
		if (!choice.ok) return;
		const started: GenerationRun = { id: crypto.randomUUID(), running: true, by: choice.generator.setting.name, held: null, changed: [], leftOut: 0, filled: false, problem: null };
		changeGeneration(worktreeId, kind, started);
		const result = await askGenerator(started.id, kind, repository, worktree, base);
		if (state.generations[worktreeId]?.[kind]?.id !== started.id) return;
		const ended = { ...started, running: false };
		switch (result.outcome) {
			case "stopped":
				changeGeneration(worktreeId, kind, null);
				return;
			case "refused":
				changeGeneration(worktreeId, kind, { ...ended, problem: { command: null, message: result.message } });
				return;
			case "failed":
				changeGeneration(worktreeId, kind, { ...ended, problem: { command: result.command, message: result.message } });
				return;
			case "generated": {
				const { changed, leftOut } = result;
				const waits = changed.length > 0 || !free();
				changeGeneration(worktreeId, kind, { ...ended, changed, leftOut, held: waits ? result.text : null });
				if (!waits) fillGenerated(worktreeId, kind, result.text);
			}
		}
	}

	/** Put generated text in its field, and say so. */
	function fillGenerated(worktreeId: string, kind: GenerateKind, text: GeneratedText): void {
		const run = state.generations[worktreeId]?.[kind];
		if (text.kind === "commit") setCommitMessage(worktreeId, text.message);
		else {
			const form = state.pullRequestForms[worktreeId];
			// Timber runs with what was typed: the text waits until it ended.
			if (!form || form.running) return;
			editPullRequestForm(worktreeId, { title: pullRequestTitleWithKey(text.title, null, form.titleKey), body: text.body });
		}
		if (run) changeGeneration(worktreeId, kind, { ...run, held: null, changed: [], filled: true });
	}

	async function generateCommitMessage(): Promise<void> {
		const view = state.changes;
		if (!view?.files || view.compared !== "uncommitted") return;
		const id = view.worktree;
		const worktree = worktreeOf(view.repository, id);
		if (!worktree || state.generations[id]?.commit?.running) return;
		const committing = state.commitRuns[id]?.running === true;
		if (commitBlockerOf(generatorOf(state), commitStateOf({ ...view, files: view.files }, ""), committing) !== null) return;
		// The box must still be empty when the text comes. What was typed before it stays too.
		await generateInto(id, "commit", view.repository, worktree.path, null, () => (state.commitMessages[id] ?? "").trim() === "" && state.commitRuns[id]?.running !== true);
	}

	async function generatePullRequestText(worktreeId: string): Promise<void> {
		const form = state.pullRequestForms[worktreeId];
		const worktree = form && worktreeOf(form.repository, worktreeId);
		if (!form || !worktree || state.generations[worktreeId]?.["pull-request"]?.running) return;
		if (pullRequestBlockerOf(generatorOf(state), worktree, state.pullRequests[form.repository], form) !== null) return;
		await generateInto(worktreeId, "pull-request", form.repository, form.worktree, pullRequestBaseFromText(form.base), () => {
			const now = state.pullRequestForms[worktreeId];
			return now !== undefined && !now.running && !now.titleEdited && now.body.trim() === "";
		});
	}

	async function writePullRequest(repository: string, worktreeId: string, id: string): Promise<GenerateTextResult> {
		const worktree = worktreeOf(repository, worktreeId);
		if (!worktree) return { outcome: "refused", message: "The worktree is no longer listed." };
		startPullRequestForm(repository, worktree);
		const form = state.pullRequestForms[worktreeId];
		const blocker = pullRequestBlockerOf(generatorOf(state), worktree, state.pullRequests[repository], form);
		if (!form || blocker !== null) return { outcome: "refused", message: blocker ?? "There is no pull request form for this worktree." };
		const result = await askGenerator(id, "pull-request", repository, worktree.path, pullRequestBaseFromText(form.base));
		if (result.outcome !== "generated" || result.text.kind !== "pull-request") return result;
		return { ...result, text: { ...result.text, title: pullRequestTitleWithKey(result.text.title, null, state.pullRequestForms[worktreeId]?.titleKey ?? null) } };
	}

	function stopRun(id: string): void {
		void engine.stopGenerating(id).catch(() => {});
	}

	/**
	 * The diff tab whose diff a list read reads: the one of the file read
	 * already while it is in sight, else the one that shows, else one shown
	 * in a pane, else the one of the file read already.
	 */
	function readDiffTab(worktreeId: string, view: ChangesView): DiffTab | undefined {
		const tabs = Object.values(state.diffs).filter(tab => tab.worktree === worktreeId);
		const selected = view.selected;
		const visible = [state.shownDocs[worktreeId], ...visiblePaneTabs(worktreeId)];
		const reading = selected === null ? undefined : tabs.find(tab => sameFileChange(tab.file, selected));
		if (reading && visible.includes(reading.id)) return reading;
		return visible.flatMap(id => tabs.filter(tab => tab.id === id))[0] ?? reading;
	}

	/** Another file chosen while a note was coming into view: it is not brought into view later. */
	function letNoteGoUnlessIn(worktreeId: string, file: FileChangeTarget): void {
		const inView = state.noteInView;
		if (inView === null) return;
		const pending = state.reviews[inView.worktree]?.find(note => note.id === inView.id);
		if (inView.worktree !== worktreeId || !pending || !sameFileChange(pending.file, file)) update({ noteInView: null });
	}

	/**
	 * What shows a file's diff in a diff tab: the tab open on it already,
	 * else `into`, else the preview tab a single click replaces, else a new
	 * tab. A double click (`sticky`) keeps the tab; a kept tab stays kept.
	 */
	function diffTabShowing(worktreeId: string, file: DiffTab["file"], sticky: boolean, into: string | undefined): Partial<AppState> {
		const open = Object.values(state.diffs).find(candidate => candidate.worktree === worktreeId && sameFileChange(candidate.file, file));
		const id = open?.id ?? (into !== undefined && state.diffs[into] ? into : null) ?? (sticky ? null : previewToReplace(worktreeId)) ?? newDocId();
		const kept = sticky || (open ?? state.diffs[id])?.preview === false;
		const { files } = withoutDoc(id);
		return { ...docShown(worktreeId, id), files, diffs: { ...state.diffs, [id]: { id, worktree: worktreeId, file, preview: !kept } } };
	}

	/**
	 * Open a changed file's diff in a diff tab and show it: the tab that
	 * shows it already, else `into` (a diff tab a step moves on), else the
	 * focused pane's preview tab for a single click, else a new tab.
	 */
	async function selectChangedFile(file: FileChangeTarget, sticky = false, into?: string): Promise<void> {
		const view = state.changes;
		if (!view?.files?.some(candidate => sameFileChange(candidate, file))) return;
		const worktree = worktreeOf(view.repository, view.worktree);
		if (!worktree) return;
		const selected = { area: file.area, path: file.path, previousPath: file.previousPath };
		letNoteGoUnlessIn(view.worktree, selected);
		const tab = diffTabShowing(view.worktree, selected, sticky, into);
		if (view.selected && sameFileChange(view.selected, selected) && view.diff !== null) {
			update(tab);
			return;
		}
		const next: ChangesView = { ...view, selected, diff: null, unchanged: null };
		update({ ...tab, changes: next });
		await readDiff(next, selected, worktree.path);
	}

	/** The files of `changes` as the list shows them, in its order, through the worktree's filter. */
	function shownFiles(view: ChangesView): FileChange[] {
		return filterFiles(listedOrder(view.files ?? []), state.changeFilters[view.worktree] ?? "");
	}

	/** The previous or next file, in a diff tab that shows, which moves on to it; a file open in another tab shows there. */
	async function stepChangedFile(step: 1 | -1): Promise<FileChange | null> {
		const view = state.changes;
		if (!view?.files) return null;
		const shown = state.diffs[state.shownDocs[view.worktree] ?? ""];
		const next = steppedFile(shownFiles(view), shown?.file ?? view.selected, step);
		if (next === null) return null;
		await selectChangedFile(next, false, shown?.id);
		return next;
	}

	/** The viewed files of a worktree after its list in `comparison` was read again: those whose version changed, or that left the list, go. */
	function keptViewed(worktreeId: string, comparison: Comparison, files: readonly FileChange[]): AppState["viewed"] {
		const marked = state.viewed[worktreeId];
		if (!marked) return state.viewed;
		const prefix = `${comparison}\0`;
		const listed = new Map(files.map(file => [viewedKey(comparison, file), file.version]));
		const kept = Object.fromEntries(Object.entries(marked).filter(([key, version]) => !key.startsWith(prefix) || listed.get(key) === version));
		return Object.keys(kept).length === Object.keys(marked).length ? state.viewed : { ...state.viewed, [worktreeId]: kept };
	}

	async function toggleViewed(file: FileChange): Promise<FileChange | null> {
		const view = state.changes;
		if (!view?.files || view.compared === null) return null;
		const listed = view.files.find(candidate => sameFileChange(candidate, file));
		if (!listed) return null;
		const key = viewedKey(view.compared, listed);
		const { [key]: _was, ...others } = state.viewed[view.worktree] ?? {};
		const viewing = !fileViewed(state, view.worktree, view.compared, listed);
		update({ viewed: { ...state.viewed, [view.worktree]: viewing ? { ...others, [key]: listed.version } : others } });
		return viewing ? stepChangedFile(1) : null;
	}

	function setChangesFilter(worktreeId: string, text: string): void {
		if ((state.changeFilters[worktreeId] ?? "") === text) return;
		update({ changeFilters: { ...state.changeFilters, [worktreeId]: text } });
	}

	/** What closing every diff tab of a worktree changes, as another comparison is read: their diffs are of the old list. */
	function closedDiffs(worktreeId: string): Partial<AppState> {
		const ids = Object.values(state.diffs).filter(tab => tab.worktree === worktreeId).map(tab => tab.id);
		const closing = closedDocsIn(state, ids);
		const changes = state.changes?.worktree === worktreeId ? { ...state.changes, selected: null, diff: null, unchanged: null } : state.changes;
		return { ...closing, changes };
	}

	function closeDiff(id: string): void {
		const tab = state.diffs[id];
		if (!tab) return;
		const patch = closedDoc(id);
		// The diff read is of this tab's file: no other tab shows it.
		const reading = state.changes?.worktree === tab.worktree && state.changes.selected !== null && sameFileChange(state.changes.selected, tab.file);
		update(reading ? { ...patch, changes: { ...state.changes!, selected: null, diff: null, unchanged: null } } : patch);
		// A diff tab that shows now reads its own diff, or one in sight in another pane does.
		const shown = state.diffs[state.shownDocs[tab.worktree] ?? ""];
		if (shown && state.changes?.worktree === tab.worktree) void selectChangedFile(shown.file);
		else readSeenDiff();
	}

	/**
	 * When the diff read is of a tab out of sight, or of none, and another
	 * diff tab of the selected worktree is in sight in a pane, read that one's
	 * diff instead. Nothing is shown by it: the panes stay as they are.
	 */
	function readSeenDiff(): void {
		const view = state.changes;
		if (!view?.files || state.selection?.worktree !== view.worktree) return;
		const seen = [state.shownDocs[view.worktree], ...visiblePaneTabs(view.worktree)];
		const tabs = Object.values(state.diffs).filter(tab => tab.worktree === view.worktree && seen.includes(tab.id));
		const selected = view.selected;
		if (tabs.length === 0 || (selected !== null && tabs.some(tab => sameFileChange(tab.file, selected)))) return;
		const worktree = worktreeOf(view.repository, view.worktree);
		const file = view.files.find(candidate => sameFileChange(candidate, tabs[0]!.file));
		if (!worktree || !file) return;
		const target = { area: file.area, path: file.path, previousPath: file.previousPath };
		const next: ChangesView = { ...view, selected: target, diff: null, unchanged: null };
		update({ changes: next });
		void readDiff(next, target, worktree.path);
	}

	function chooseDiffLayout(diffLayout: DiffLayout): void {
		if (state.layout.diffLayout === diffLayout) return;
		changeLayout({ ...state.layout, diffLayout });
		void saveLayout("layout");
	}

	async function compareChanges(compare: Comparison): Promise<void> {
		const view = state.changes;
		if (!view) return;
		// A note on its way into view is let go: the diff it waited for is not coming.
		if (state.noteInView !== null) update({ noteInView: null });
		const layout = chooseComparison(state.layout, view.worktree, compare);
		if (layout !== state.layout) {
			changeLayout(layout);
			void saveLayout("layout");
		}
		if (view.compared === compare) return;
		// The list of the other comparison is a different list: read it afresh, so nothing of the old one shows under the new header.
		// A diff tab shows a file of the old list, so it closes.
		update({ ...closedDiffs(view.worktree), changes: { ...view, files: null, more: false, compared: null, problem: null, selected: null, diff: null, unchanged: null } });
		await readChanges(view.repository, view.worktree);
	}

	const editorSettings = () => update({ dialog: { kind: "settings", section: "editor" } });

	async function openInEditor(request: OpenInEditorRequest): Promise<OpenInEditorResult | null> {
		// No editor, or one whose command cannot be read: the place to fix that is Settings.
		if (state.preferences.editor === null || !readableEditorSetting(state.preferences.editor)) {
			editorSettings();
			return null;
		}
		if (state.operations.some(operation => operation.kind === "open-in-editor" && operation.worktree === request.worktree)) return null;
		if (isBeingRemoved(state, request.repository, request.worktree)) return null;
		const selectedAtPress = state.selection?.worktree ?? null;
		const ask = async (): Promise<OpenInEditorResult> => {
			try {
				return await engine.openInEditor(request);
			} catch (error) {
				return { outcome: "failed", command: null, message: notHeard("whether the editor started", error) };
			}
		};
		let answer!: OpenInEditorResult;
		await track({ kind: "open-in-editor", worktree: request.worktree }, async () => {
			answer = await ask();
		});
		showEditorAnswer(request, answer, selectedAtPress);
		return answer;
	}

	/** Show what opening a worktree or file in the editor came to. `selectedAtPress` is the worktree selected when it was asked for. */
	function showEditorAnswer(request: OpenInEditorRequest, answer: OpenInEditorResult, selectedAtPress: string | null): void {
		switch (answer.outcome) {
			case "opened":
				if (answer.session !== undefined) {
					showEditorSession(answer.session, selectedAtPress);
					break;
				}
				update({ editorProblem: null });
				showToast(describeOpenedInEditor(request.file ?? editedFolder(request)));
				break;
			case "not-configured":
				// Saved somewhere else since this window read the preferences.
				editorSettings();
				break;
			case "not-listed":
				update({ editorProblem: { kind: answer.outcome, worktree: request.worktree, file: request.file ?? null, command: null, message: answer.message } });
				break;
			default:
				update({ editorProblem: { kind: answer.outcome, worktree: request.worktree, file: request.file ?? null, command: answer.command, message: answer.message } });
		}
	}

	/** The name of the worktree an editor opened, for its toast. */
	function editedFolder(request: OpenInEditorRequest): string {
		const repository = state.repositories.find(candidate => candidate.path === request.repository);
		const worktree = repository?.worktrees.find(candidate => candidate.path === request.worktree);
		return worktree ? worktreeLabel(worktree) : folderName(request.worktree);
	}

	/** A terminal editor is a new session: it shows on the Workspace tab and takes the keyboard, so there is no toast. */
	function showEditorSession(session: TerminalSession, selectedAtPress: string | null): void {
		update({
			// A change heard meanwhile is newer than this answer.
			terminals: state.terminals.some(known => known.id === session.id) ? state.terminals : withTerminal(state.terminals, session.id, session),
			unseenSessions: state.unseenSessions.filter(id => id !== session.id),
			editorProblem: null,
		});
		// Only a person still where they pressed is taken to the session; one who moved to another worktree is not pulled back.
		if (state.selection?.worktree === session.worktree || (state.selection?.worktree ?? null) === selectedAtPress) revealSession(session.id);
		else update({ shownSessions: { ...state.shownSessions, [session.worktree]: session.id }, ...chipOverDocs(session.worktree) });
	}

	function showFetch(status: RepositoryFetch): void {
		const before = state.fetches[status.repository];
		update({ fetches: { ...state.fetches, [status.repository]: status } });
		// A fetch that ended, well or not, is when pull requests are read again.
		if (fetchEnded(before, status)) {
			void refreshPullRequests(status.repository);
			issuesDue(status.repository);
			// The shown worktree's review is brought up to date with it: new rounds, others' decisions, and decisions not pushed yet.
			reviewTabs.fetched(status.repository);
		}
	}

	/** `quiet` is for a fetch nobody pressed for: one that worked or found nothing says so in no toast. */
	async function fetchNow(path: string, quiet = false): Promise<FetchResult | null> {
		if (state.operations.some(operation => operation.kind === "fetch-repository" && operation.repository === path)) return null;
		let answer!: FetchResult;
		await track({ kind: "fetch-repository", repository: path }, async () => {
			try {
				answer = await engine.fetchNow(path);
			} catch (error) {
				answer = { outcome: "not-listed", message: notHeard("how the fetch ended", error) };
			}
		});
		const name = state.repositories.find(repository => repository.path === path)?.name ?? folderName(path);
		switch (answer.outcome) {
			case "fetched":
				showFetch(answer.fetch);
				if (!quiet) showToast(describeFetched(name));
				break;
			case "nothing-to-fetch":
				showFetch(answer.fetch);
				if (!quiet) showToast(describeNothingFetched(name));
				break;
			case "failed":
				showFetch(answer.fetch);
				break;
			case "not-listed": {
				// Nothing ran, or it stopped early; the marker on the repository says why, quietly, as for a failed fetch.
				const before = state.fetches[path] ?? { repository: path, fetching: false, lastFetched: null, failure: null };
				showFetch({ ...before, fetching: false, failure: { kind: "failed", message: answer.message, at: Date.now() } });
				break;
			}
		}
		return answer;
	}

	function findTimber(look: () => Promise<TimberStatus>): Promise<void> {
		const wasReady = timberReady(state);
		const before = JSON.stringify(state.timber);
		return track({ kind: "find-timber" }, async () => {
			try {
				update({ timber: { known: true, status: await look() } });
			} catch (error) {
				update({ timber: { known: false, message: messageOf(error) } });
			}
			// Another Timber may list backups where the last one could not, or answer otherwise: read them again.
			if (JSON.stringify(state.timber) !== before) {
				backupGeneration += 1;
				arenaGeneration += 1;
				if (Object.keys(state.backups).length > 0) update({ backups: {} });
				if (Object.keys(state.arenas).length > 0) update({ arenas: {} });
				// Another Timber may have __app-review where the last one had not.
				reviewTabs.forgetSupport();
			}
			if (timberReady(state) && !wasReady) void reloadAll("all");
			else if (timberReady(state)) {
				catchUpBackups();
				catchUpArenas();
			}
		});
	}

	function selectRepository(path: string): void {
		const selection = selectionForRepository(state.repositories, path);
		if (selection && (selection.worktree !== state.selection?.worktree || state.main !== null)) update({ selection, main: null });
		wakeShown(selectedId());
	}

	// One at a time: a second click while the picker is open, or while a repository is being forgotten, does nothing.
	function addRepository(): Promise<void> {
		if (state.operations.some(operation => operation.kind === "add-repository")) return Promise.resolve();
		return track({ kind: "add-repository" }, async () => {
			try {
				const result = await engine.addRepository();
				switch (result.outcome) {
					case "cancelled":
						return;
					case "added":
						update({ notice: null });
						// Read the list again instead of patching it, so it is whatever the engine saved.
						await reloadAll("all");
						selectRepository(result.repository.path);
						showToast(describeAdded(result.repository.name));
						return;
					case "already-listed":
						update({ notice: { kind: "already-listed", repository: result.repository } });
						selectRepository(result.repository);
						return;
					case "not-a-repository":
						update({ notice: { kind: "not-a-repository", folder: result.folder } });
						return;
					case "overridden":
						update({ notice: { kind: "overridden" } });
						return;
					case "failed":
						update({ notice: { kind: "failed", action: "add", message: result.message } });
						return;
				}
			} catch (error) {
				update({ notice: { kind: "failed", action: "add", message: messageOf(error) } });
			}
		});
	}

	function removeRepository(path: string): Promise<void> {
		if (state.operations.some(operation => operation.kind === "remove-repository" && operation.repository === path)) return Promise.resolve();
		return track({ kind: "remove-repository", repository: path }, async () => {
			const name = state.repositories.find(repository => repository.path === path)?.name ?? null;
			try {
				const result = await engine.removeRepository(path);
				switch (result.outcome) {
					case "removed":
						// The engine forgot the repository's collapsed group and dismissed setup prompt along with it.
						if (savedLayout) savedLayout = forgetRepository(savedLayout, path);
						// The engine dropped its "Skip pull confirmation" too, so a Save of the Pull section cannot write it back.
						update({
							notice: null,
							layout: forgetRepository(state.layout, path),
							preferences: { ...state.preferences, pull: forgetPullRepository(state.preferences.pull, path), reviewDelete: forgetReviewDeleteRepository(state.preferences.reviewDelete, path) },
							// The engine dropped its default agent, its icon, and its port address in the same save.
							repositoryAgents: state.repositoryAgents && forgetRepositoryAgent(state.repositoryAgents, path),
							sidebarIcons: withIcon(state.sidebarIcons, { kind: "repository", path }, null),
							portAddresses: withPortAddress(state.portAddresses, path, null),
						});
						await reloadAll("all");
						showToast(describeRemoved(name ?? folderName(path)));
						return;
					case "overridden":
						update({ notice: { kind: "overridden" } });
						return;
					case "failed":
						update({ notice: { kind: "failed", action: "remove", message: result.message } });
						return;
				}
			} catch (error) {
				update({ notice: { kind: "failed", action: "remove", message: messageOf(error) } });
			}
		});
	}

	function openPalette(): void {
		if (state.dialog === null && state.quitRequest === null && timberReady(state)) update({ dialog: { kind: "palette" } });
	}

	function closePalette(): void {
		if (state.dialog?.kind === "palette") update({ dialog: null });
	}

	function moveRepository(path: string, index: number): Promise<void> {
		const before = state.repositories.map(repository => repository.path);
		const order = moveInOrder(before, path, index);
		if (order.every((candidate, at) => candidate === before[at])) return Promise.resolve();
		const ticket = ++orderTicket;
		pendingOrder = order;
		update({ notice: null, repositories: applyOrder(state.repositories, order) });

		const save = async () => {
			// A later move is already on screen and will save itself.
			if (ticket !== orderTicket) return;
			let failure: AppState["notice"] = null;
			try {
				const result = await engine.reorderRepositories(order);
				if (result.outcome === "overridden") failure = { kind: "overridden" };
				if (result.outcome === "failed") failure = { kind: "failed", action: "reorder", message: result.message };
			} catch (error) {
				failure = { kind: "failed", action: "reorder", message: messageOf(error) };
			}
			if (ticket !== orderTicket) return;
			pendingOrder = null;
			if (failure) {
				update({ notice: failure });
				// Read the list again, so it shows the order that is saved.
				await reloadAll("all");
			}
		};
		orderSaves = orderSaves.then(save);
		return orderSaves;
	}

	/**
	 * Ask the engine for a change to the groups, after every move and group change asked for before it, so each
	 * builds on what the last one saved. `order` is the whole new order when the change shows a new one at once,
	 * and `before` the order to put back if it fails. Answers whether it was saved.
	 */
	function changeGroups(call: () => Promise<RepositoryGroupsResult>, shown: { order: string[]; before: string[] } | null, onSaved?: (groups: RepositoryGroups) => void, moving = false): Promise<boolean> {
		const ticket = shown ? ++orderTicket : orderTicket;
		if (shown) pendingOrder = shown.order;
		groupChanges++;
		const run = orderSaves.then(async () => {
			let result: RepositoryGroupsResult;
			try {
				result = await call();
			} catch (error) {
				result = { outcome: "failed", message: messageOf(error) };
			}
			groupChanges--;
			if (shown && ticket === orderTicket) pendingOrder = null;
			return settleGroupChange(result, shown, onSaved, moving);
		});
		orderSaves = run.then(() => {}, () => {});
		return run;
	}

	/** Take in the engine's answer to a change of the groups. Whether it was saved. */
	function settleGroupChange(result: RepositoryGroupsResult, shown: { order: string[]; before: string[] } | null, onSaved: ((groups: RepositoryGroups) => void) | undefined, moving: boolean): boolean {
		switch (result.outcome) {
			case "saved":
				savedGroups = result.groups;
				// A later change already on screen answers for itself.
				if (groupChanges === 0 || !shown) update({ repositoryGroups: result.groups });
				if (state.groupNameProblem) update({ groupNameProblem: null });
				onSaved?.(result.groups);
				return true;
			case "name-empty":
				update({ groupNameProblem: { kind: "empty" } });
				return false;
			case "name-taken":
				// A move has no name field to say it under, so the sidebar's notice says it.
				if (moving) update({ notice: { kind: "group-refused", reason: "name-taken", name: result.name }, repositoryGroups: savedGroups });
				else update({ groupNameProblem: { kind: "taken", name: result.name } });
				return false;
			case "inside-itself":
			case "too-deep":
				// Only when the groups changed on the way, as checked before asking.
				update({ notice: { kind: "group-refused", reason: result.outcome }, repositoryGroups: savedGroups });
				return false;
			case "overridden":
			case "failed":
				// Put back what is saved, without reading anything again.
				update({
					notice: result.outcome === "overridden" ? { kind: "overridden" } : { kind: "failed", action: "group", message: result.message },
					repositoryGroups: savedGroups,
					...(shown ? { repositories: applyOrder(state.repositories, shown.before) } : {}),
				});
				return false;
		}
	}

	const pathsOnScreen = () => state.repositories.map(repository => repository.path);

	/** Show a repository in its new group and the list in its new order at once, then save both. */
	function showPlaced(path: string, group: string | null, order: string[]): Promise<void> {
		const before = pathsOnScreen();
		const membership = { ...state.repositoryGroups.membership };
		if (group === null) delete membership[path];
		else membership[path] = group;
		const unchanged = order.every((candidate, at) => candidate === before[at]) && state.repositoryGroups.membership[path] === membership[path];
		if (unchanged) return Promise.resolve();
		update({ notice: null, repositories: applyOrder(state.repositories, order), repositoryGroups: { ...state.repositoryGroups, membership } });
		return changeGroups(() => engine.placeRepository(path, group, order), { order, before }).then(() => {});
	}

	function placeRepository(path: string, group: string | null, before: string | null = null): Promise<void> {
		if (group !== null && !state.repositoryGroups.groups.some(known => known.id === group)) return Promise.resolve();
		const order = placeInOrder(pathsOnScreen(), state.repositoryGroups, path, group, before);
		return order ? showPlaced(path, group, order) : Promise.resolve();
	}

	/** The rows of a repository that move among each other, as the sidebar draws them: every worktree but an arena's attempts and agent worktrees. */
	function movableWorktrees(repository: Repository): string[] {
		// An agent worktree moves with the row it sits under, never on its own (issue 503).
		return nestedRowsOf(state, repository).top.map(worktree => worktree.path);
	}

	function showWorktreeOrder(repository: Repository, moved: string[]): Promise<void> {
		// The rows moved among, then the rest (an arena's attempts and agent worktrees) as they were, in their order.
		const order = orderWithShown(repository.worktrees.map(worktree => worktree.path), moved);
		if (order.every((path, at) => path === repository.worktrees[at]?.path)) return Promise.resolve();
		const ticket = ++worktreeTicket;
		pendingWorktreeOrders.set(repository.path, { order, ticket });
		update({ notice: null, repositories: state.repositories.map(candidate => candidate.path === repository.path ? { ...candidate, worktrees: applyOrder(candidate.worktrees, order) } : candidate) });

		const save = async () => {
			// A later move of this repository is already on screen and will save itself.
			if (pendingWorktreeOrders.get(repository.path)?.ticket !== ticket) return;
			let failure: AppState["notice"] = null;
			try {
				const result = await engine.reorderWorktrees(repository.path, order);
				if (result.outcome === "overridden") failure = { kind: "overridden" };
				if (result.outcome === "failed") failure = { kind: "failed", action: "reorder", message: result.message };
			} catch (error) {
				failure = { kind: "failed", action: "reorder", message: messageOf(error) };
			}
			if (pendingWorktreeOrders.get(repository.path)?.ticket !== ticket) return;
			pendingWorktreeOrders.delete(repository.path);
			if (failure) {
				update({ notice: failure });
				// Read the repository again, so it shows the order that is saved.
				await reloadOne(repository.path);
			}
		};
		orderSaves = orderSaves.then(save);
		return orderSaves;
	}

	function moveWorktree(repository: string, path: string, before: string | null): Promise<void> {
		const listed = state.repositories.find(candidate => candidate.path === repository);
		if (!listed) return Promise.resolve();
		const shown = movableWorktrees(listed);
		if (!shown.includes(path) || before === path || (before !== null && !shown.includes(before))) return Promise.resolve();
		return showWorktreeOrder(listed, moveBefore(shown, path, before));
	}

	function stepWorktree(repository: string, path: string, step: -1 | 1): Promise<void> {
		const listed = state.repositories.find(candidate => candidate.path === repository);
		if (!listed) return Promise.resolve();
		const shown = movableWorktrees(listed);
		const before = stepBefore(shown, path, step);
		return before === undefined ? Promise.resolve() : showWorktreeOrder(listed, moveBefore(shown, path, before));
	}

	function stepRepository(path: string, step: -1 | 1): Promise<void> {
		const order = stepAmongSiblings(pathsOnScreen(), state.repositoryGroups, path, step);
		if (!order) return Promise.resolve();
		const group = state.repositoryGroups.membership[path];
		return showPlaced(path, group !== undefined && state.repositoryGroups.groups.some(known => known.id === group) ? group : null, order);
	}

	function createGroup(name: string, repository?: string, parent?: string): Promise<boolean> {
		return changeGroups(() => engine.createRepositoryGroup(name, repository, parent), null, groups => {
			// The engine put the repository where its new group shows in the shown order; so does the screen.
			if (repository !== undefined) update({ repositories: applyOrder(state.repositories, shownOrder(pathsOnScreen(), groups)) });
		});
	}

	function moveGroup(id: string, parent: string | null, before: string | null): Promise<void> {
		const moved = moveGroupAmong(state.repositoryGroups.groups, id, parent, before);
		switch (moved.outcome) {
			case "unchanged":
				return Promise.resolve();
			case "inside-itself":
			case "too-deep":
				update({ notice: { kind: "group-refused", reason: moved.outcome } });
				return Promise.resolve();
			case "name-taken":
				update({ notice: { kind: "group-refused", reason: "name-taken", name: moved.name } });
				return Promise.resolve();
			case "changed": {
				update({ notice: null, repositoryGroups: { ...state.repositoryGroups, groups: moved.groups } });
				const paths = pathsOnScreen();
				return changeGroups(() => engine.moveRepositoryGroup(id, parent, before), { order: paths, before: paths }, undefined, true).then(() => {});
			}
		}
	}

	function stepGroup(id: string, step: -1 | 1): Promise<void> {
		const target = stepGroupAmongSiblings(state.repositoryGroups.groups, id, step);
		return target ? moveGroup(id, target.parent, target.before) : Promise.resolve();
	}

	function deleteGroup(id: string): Promise<void> {
		return changeGroups(() => engine.deleteRepositoryGroup(id), null, () => {
			// The engine forgot that it was folded in the same save, so the layout needs no save of its own here.
			if (savedLayout) savedLayout = forgetGroup(savedLayout, id);
			const layout = forgetGroup(state.layout, id);
			if (layout !== state.layout) update({ layout });
			// And its icon.
			update({ sidebarIcons: withIcon(state.sidebarIcons, { kind: "group", id }, null) });
		}).then(() => {});
	}

	async function setSidebarIcon(target: IconTarget, choice: IconChoice | null): Promise<SidebarIconResult> {
		let result: SidebarIconResult;
		iconChanges++;
		try {
			result = await engine.setSidebarIcon(target, choice);
		} catch (error) {
			return { outcome: "failed", message: messageOf(error) };
		} finally {
			iconChanges--;
			iconAnswers++;
		}
		if (result.outcome === "saved") update({ sidebarIcons: result.icons });
		return result;
	}

	async function setPortAddress(repository: string, template: string | null): Promise<PortAddressResult> {
		let result: PortAddressResult;
		portAddressChanges++;
		try {
			result = await engine.setPortAddress(repository, template);
		} catch (error) {
			return { outcome: "failed", message: messageOf(error) };
		} finally {
			portAddressChanges--;
			portAddressAnswers++;
		}
		if (result.outcome === "saved") update({ portAddresses: result.addresses });
		return result;
	}

	async function changeTags(ask: () => Promise<SidebarTagsResult>, what: string): Promise<SidebarTagsResult> {
		let result: SidebarTagsResult;
		tagChanges++;
		try {
			result = await ask();
		} catch (error) {
			result = { outcome: "failed", message: messageOf(error) };
		} finally {
			tagChanges--;
			tagAnswers++;
		}
		if (result.outcome === "saved") update({ sidebarTags: result.tags });
		else showToast(describeTagsProblem(result, what), true);
		return result;
	}

	const setWorktreeTag = (repository: string, worktree: string, tag: string) =>
		changeTags(() => engine.setWorktreeTag({ repository, worktree, tag }), "the tag");
	const setHeaderColor = (target: HeaderTarget, color: TagColor | null) =>
		changeTags(() => engine.setHeaderColor(target, color), "the color");

	/** Give the worktrees a run created a tag other than Work. A failure is a toast; the worktree stays. */
	async function tagCreated(repository: string, paths: readonly string[], tag: string | undefined): Promise<void> {
		if (tag === undefined || tag === WORK_TAG_ID) return;
		for (const path of paths) await setWorktreeTag(repository, path, tag);
	}

	function showReview(worktreeId: string): void {
		select(worktreeId);
		const selection = state.selection;
		const worktree = selection?.worktree === worktreeId ? worktreeOf(selection.repository, worktreeId) : undefined;
		if (!selection || !worktree?.branch || !timberReady(state)) return;
		void reviewTabs.reveal(selection.repository, worktreeId, worktree.path, worktree.branch, state.preferences.fetch.background).then(() => catchUpReview());
	}

	function select(worktreeId: string): void {
		const selection = selectionFor(state.repositories, worktreeId);
		if (!selection) return;
		// Choosing a worktree puts the issues board or an arena's dashboard away, even the worktree that was selected under it.
		if (selection.worktree !== state.selection?.worktree) update({ selection, main: null, noteInView: null });
		else if (state.main !== null) update({ main: null });
		openAgentListOf(selection);
		wakeShown(selection.worktree);
	}

	async function listIssues(request: IssueListRequest): Promise<IssueListResult> {
		try {
			return await engine.listIssues(request);
		} catch (error) {
			return { ok: false, unsupported: false, message: unheard("the issue list", error) };
		}
	}

	const boardOf = (repository: string): IssueBoard => state.issueBoards[repository] ?? emptyBoard();
	const changeBoard = (repository: string, change: (board: IssueBoard) => IssueBoard) =>
		update({ issueBoards: { ...state.issueBoards, [repository]: change(boardOf(repository)) } });

	/** What the board of a repository shows now, with the list, the custom and saved filters, and the milestone remembered for it. */
	const boardNow = (repository: string) => boardView(boardOf(repository), state.layout.issueLists[repository], state.layout.issueFilters[repository], state.layout.savedIssueFilters[repository], state.layout.issueMilestones[repository]);

	/** The board's key of the filters shown, to tell whether they changed. */
	const shownFiltersKey = (view: ReturnType<typeof boardNow>) => boardKey("jira", "open", viewFilters(view));

	/** Where each kind of ticked filter is remembered, and where the board names the gone ones. */
	const FILTER_KINDS = {
		board: { ticked: (layout: Layout) => layout.issueFilters, choose: chooseIssueFilters, gone: "goneFilters" },
		saved: { ticked: (layout: Layout) => layout.savedIssueFilters, choose: chooseSavedIssueFilters, gone: "goneSavedFilters" },
	} as const;
	type FilterKind = keyof typeof FILTER_KINDS;

	/** Untick the filters of a kind that are gone, those still ticked, and say on the board which they were. */
	function forgetGoneFilters(repository: string, kind: FilterKind, gone: readonly FilterRef[]): void {
		const ticked = FILTER_KINDS[kind].ticked(state.layout)[repository] ?? [];
		const left = ticked.filter(filter => !gone.some(one => one.id === filter.id));
		if (left.length === ticked.length) return;
		changeLayout(FILTER_KINDS[kind].choose(state.layout, repository, left));
		void saveLayout("layout");
		const names = ticked.filter(filter => !left.includes(filter)).map(filter => filter.name);
		changeBoard(repository, board => ({ ...board, [FILTER_KINDS[kind].gone]: names }));
	}

	/** Remember the ticked filters' names of a kind as Jira names them now, when one was renamed. */
	function renameFilters(repository: string, kind: FilterKind, named: readonly FilterRef[]): void {
		const ticked = FILTER_KINDS[kind].ticked(state.layout)[repository];
		if (ticked === undefined) return;
		const renamed = ticked.map(filter => named.find(one => one.id === filter.id && one.name !== filter.name) ?? filter);
		if (renamed.every((filter, index) => filter === ticked[index])) return;
		changeLayout(FILTER_KINDS[kind].choose(state.layout, repository, renamed));
		void saveLayout("layout");
	}

	/**
	 * Remember the filters a list applied by the names Timber gave them, when
	 * one was renamed. Only the filters' own reads say one is gone: a list's
	 * not-found can be the filter's, the board's, or the site's.
	 */
	function renameFromList(repository: string, result: IssueListResult): void {
		if (!result.ok || result.outcome !== "found") return;
		if (result.boardFilters !== undefined) renameFilters(repository, "board", result.boardFilters);
		if (result.savedFilters !== undefined) renameFilters(repository, "saved", result.savedFilters);
	}

	/** A list request narrowed by these filters, naming each kind only when one is set, so an older Timber is never sent an option it lacks. */
	const narrowedBy = (filters: ListFilters) => ({
		...(filters.board.length === 0 ? {} : { boardFilters: [...filters.board] }),
		...(filters.saved.length === 0 ? {} : { savedFilters: [...filters.saved] }),
		...(filters.milestone === null ? {} : { milestone: filters.milestone }),
	});

	/**
	 * Read one list onto the board, narrowed by custom and saved filters when
	 * `filters` names their IDs. `back` is the list shown before a toggle was turned to
	 * this one: when this one turns out not to be set up, the board comes
	 * back to it, and it is remembered again.
	 */
	async function listOnBoard(repository: string, tracker: IssueTracker, list: IssueList, back: IssueList | null = null, filters: ListFilters = NO_FILTERS): Promise<void> {
		const key = boardKey(tracker, list, filters);
		if (boardOf(repository).reading.includes(key)) return;
		changeBoard(repository, board => withReading(board, key));
		const result = await listIssues({ repository, list, tracker, ...narrowedBy(filters) });
		// Kept under its own tracker, list, and filters, so an answer that comes late never shows on another list.
		const before = boardNow(repository);
		changeBoard(repository, board => withRead(board, key, { result, at: Date.now() }));
		renameFromList(repository, result);
		let after = boardNow(repository);
		const wasShown = before.list === list && boardKey(tracker, list, viewFilters(before)) === key;
		if (back !== null && wasShown && after.list !== list && state.layout.issueLists[repository] === list && !after.hidden.includes(back)) {
			changeLayout(chooseIssueList(state.layout, repository, back));
			void saveLayout("layout");
			after = boardNow(repository);
		}
		await readShownWhenChanged(repository, tracker, before);
		await statusesOnBoard(repository);
		await movesOnBoard(repository);
		await labelOnBoard(repository);
	}

	/**
	 * Read the open issues carrying the chosen label onto the board, when
	 * the board asks the tracker about it (`labelRead`) and it was never
	 * read, or `again`, as on Refresh.
	 */
	async function labelOnBoard(repository: string, again = false): Promise<void> {
		const view = boardNow(repository);
		const read = labelRead(boardOf(repository), view, state.layout.quickFilters[repository] ?? noQuickFilters());
		if (read === null || view.tracker === null || read.reading || (read.latest !== null && !again)) return;
		changeBoard(repository, board => withReading(board, read.key));
		const result = await listIssues({ repository, list: "open", tracker: view.tracker, label: read.label, ...narrowedBy(viewFilters(view)) });
		changeBoard(repository, board => withRead(board, read.key, { result, at: Date.now() }));
	}

	/**
	 * Read the GitHub Project's Status options onto the board, once per
	 * Refresh, when the list shown carries Project statuses: they are the
	 * Board's columns. They are read from the details of an issue of this
	 * repository on the Project (`projectIssueKey`); with none, nothing is
	 * read and the Board shows Open and Done.
	 */
	async function statusesOnBoard(repository: string): Promise<void> {
		const board = boardOf(repository);
		const { tracker, good } = boardNow(repository);
		const trackers = board.trackers;
		if (tracker !== "github" || !trackers?.ok || trackers.githubProject === null || good?.result.outcome !== "found") return;
		if ((board.statusesFresh && board.statuses !== undefined) || board.reading.includes(STATUSES_KEY)) return;
		const key = projectIssueKey(good.result.issues, trackers.githubRepository);
		if (key === null) return;
		changeBoard(repository, current => withReading(current, STATUSES_KEY));
		let result: IssueStatusesResult;
		try {
			result = await engine.readIssueStatuses({ repository, tracker, key });
		} catch (error) {
			result = { ok: false, unsupported: false, message: unheard("the Project's statuses", error) };
		}
		changeBoard(repository, current => withStatuses(current, result));
	}

	/**
	 * The list shown changed: a list that turned out not to be set up leaves,
	 * a sprint set up again brings both sprint lists back, or custom filters
	 * that are gone or no longer offered leave. The new one is read when it
	 * never was, or when its own answer still says it is not set up.
	 */
	async function readShownWhenChanged(repository: string, tracker: IssueTracker, before: ReturnType<typeof boardNow>): Promise<void> {
		const after = boardNow(repository);
		const stale = after.latest === null || (after.latest.result.ok && after.latest.result.outcome === "failed" && after.latest.result.reason === "not-configured");
		const changed = after.list !== before.list || shownFiltersKey(after) !== shownFiltersKey(before);
		if (after.list !== null && changed && after.tracker === tracker && stale) {
			await listOnBoard(repository, after.tracker, after.list, null, viewFilters(after));
		}
	}

	/**
	 * Read the Jira board's custom filters onto the board. A ticked filter
	 * that is not among them is gone. With `follow`, a list shown that
	 * changed is read at once; without, the caller reads it.
	 */
	async function filtersOnBoard(repository: string, tracker: IssueTracker, follow = true): Promise<void> {
		if (tracker !== "jira" || boardOf(repository).reading.includes(FILTERS_KEY)) return;
		changeBoard(repository, board => withReading(board, FILTERS_KEY));
		let result: BoardFiltersResult;
		try {
			result = await engine.listBoardFilters({ repository, tracker });
		} catch (error) {
			result = { ok: false, unsupported: false, message: unheard("the custom filters", error) };
		}
		const before = boardNow(repository);
		changeBoard(repository, board => withFilters(board, result));
		const ticked = state.layout.issueFilters[repository] ?? [];
		forgetGoneFilters(repository, "board", goneFilters(boardOf(repository), ticked));
		if (result.ok && result.outcome === "found") renameFilters(repository, "board", result.filters);
		if (follow) await readShownWhenChanged(repository, tracker, before);
	}

	/**
	 * Whether to read the saved filters now: not while a read is under way,
	 * and, after an unsupported answer, only when this round's custom
	 * filters read (`boardRead`) did not say unsupported too.
	 */
	async function savedFiltersWanted(repository: string, boardRead: Promise<void>): Promise<boolean> {
		const older = (result: BoardFiltersResult | SavedFiltersResult | undefined) => result !== undefined && !result.ok && result.unsupported;
		const busy = () => boardOf(repository).reading.includes(SAVED_FILTERS_KEY);
		if (busy()) return false;
		if (!older(boardOf(repository).savedFilters)) return true;
		await boardRead;
		return !older(boardOf(repository).filters) && !busy();
	}

	/**
	 * Read the saved Jira filters onto the board. A ticked one that is not
	 * in a whole list is gone. A Timber that answered it cannot list them,
	 * and cannot list custom filters either, is 0.4.0 or older, whose
	 * `filters` asks Jira for an older list the board cannot use: it is not
	 * asked again while both answers stand. That is decided once this
	 * round's custom filters (`boardRead`) answered, so a Timber updated
	 * since shows its saved filters on the first Refresh. `follow` as for
	 * `filtersOnBoard`.
	 */
	async function savedFiltersOnBoard(repository: string, tracker: IssueTracker, boardRead: Promise<void>, follow = true): Promise<void> {
		if (tracker !== "jira" || !(await savedFiltersWanted(repository, boardRead))) return;
		changeBoard(repository, current => withReading(current, SAVED_FILTERS_KEY));
		let result: SavedFiltersResult;
		try {
			result = await engine.listSavedFilters({ repository, tracker });
		} catch (error) {
			result = { ok: false, unsupported: false, message: unheard("the saved filters", error) };
		}
		const before = boardNow(repository);
		changeBoard(repository, current => withSavedFilters(current, result));
		const ticked = state.layout.savedIssueFilters[repository] ?? [];
		forgetGoneFilters(repository, "saved", goneSavedFilters(boardOf(repository), ticked));
		if (result.ok && result.outcome === "found") renameFilters(repository, "saved", result.filters);
		if (follow) await readShownWhenChanged(repository, tracker, before);
	}

	/**
	 * Remember the picked milestone as its tracker names it now, or forget
	 * it, with a hint naming it, when it is no longer open. True when it was
	 * forgotten.
	 */
	function followPickedMilestone(repository: string, tracker: IssueTracker): boolean {
		const picked = state.layout.issueMilestones[repository];
		if (picked === undefined || picked.tracker !== tracker) return false;
		const board = boardOf(repository);
		if (isMilestoneGone(board, picked)) {
			changeLayout(chooseIssueMilestone(state.layout, repository, null));
			void saveLayout("layout");
			changeBoard(repository, current => ({ ...current, goneMilestone: picked.name }));
			return true;
		}
		const named = board.foundMilestones[tracker]?.find(one => one.id === picked.id);
		if (named !== undefined && named.name !== picked.name) {
			changeLayout(chooseIssueMilestone(state.layout, repository, { ...picked, name: named.name }));
			void saveLayout("layout");
		}
		return false;
	}

	/**
	 * Read a tracker's open milestones onto the board. A picked one that is
	 * not in a whole list is gone. `follow` as for `filtersOnBoard`.
	 */
	async function milestonesOnBoard(repository: string, tracker: IssueTracker, follow = true): Promise<void> {
		if (boardOf(repository).reading.includes(milestonesKey(tracker))) return;
		changeBoard(repository, board => withReading(board, milestonesKey(tracker)));
		let result: MilestonesResult;
		try {
			result = await engine.listMilestones({ repository, tracker });
		} catch (error) {
			result = { ok: false, unsupported: false, message: unheard("the milestones", error) };
		}
		const before = boardNow(repository);
		changeBoard(repository, board => withMilestones(board, tracker, result));
		const gone = followPickedMilestone(repository, tracker);
		if (!follow) return;
		const after = boardNow(repository);
		// A list kept from before the pick is not fresh: the list is read again without it.
		if (gone && after.tracker === tracker && after.list !== null) await listOnBoard(repository, tracker, after.list, null, viewFilters(after));
		else await readShownWhenChanged(repository, tracker, before);
	}

	/**
	 * Read every list the board shows now, the tracker's milestones, and the
	 * custom and saved filters on a Jira board. Ticked filters of a kind apply only once that kind
	 * was read this run, so when either kind has ticks and was never read,
	 * both reads are awaited first, and the list is read after both, not as
	 * each lands: a Timber without them, or a filter gone, never shows a
	 * failed list on the way, and the list is read once, with every option.
	 */
	async function readBoardLists(repository: string): Promise<void> {
		const tracker = boardNow(repository).tracker;
		if (tracker === null) return;
		const board = boardOf(repository);
		const unread = (result: unknown, ticked: readonly FilterRef[] | undefined) => result === undefined && (ticked?.length ?? 0) > 0;
		const picked = state.layout.issueMilestones[repository];
		// A milestone picked on this tracker applies once its milestones were read, so the list waits for them too.
		const milestoneUnread = picked?.tracker === tracker && board.milestones[tracker] === undefined;
		const first = milestoneUnread || (tracker === "jira" && (unread(board.filters, state.layout.issueFilters[repository]) || unread(board.savedFilters, state.layout.savedIssueFilters[repository])));
		const started = Date.now();
		const boardRead = filtersOnBoard(repository, tracker, !first);
		const filters = Promise.all([boardRead, savedFiltersOnBoard(repository, tracker, boardRead, !first), milestonesOnBoard(repository, tracker, !first)]);
		if (first) await filters;
		if (boardNow(repository).tracker !== tracker) return;
		// The filters reads already read the list they narrowed, when the ticks applied then.
		const readSince = (read: { list: IssueList; filters: ListFilters }) => (boardOf(repository).latest[boardKey(tracker, read.list, read.filters)]?.at ?? -Infinity) >= started;
		const reads = listsToRead(boardOf(repository), state.layout.issueLists[repository], state.layout.issueFilters[repository], state.layout.savedIssueFilters[repository], state.layout.issueMilestones[repository]).filter(read => !first || !readSince(read));
		await Promise.all([filters, ...reads.map(read => listOnBoard(repository, tracker, read.list, null, read.filters))]);
		await labelOnBoard(repository, true);
	}

	/** After a tick: the gone hints go, and the list shown is read under the filters ticked now. */
	async function readTicked(repository: string): Promise<void> {
		const board = boardOf(repository);
		if (board.goneFilters.length > 0 || board.goneSavedFilters.length > 0) changeBoard(repository, current => ({ ...current, goneFilters: [], goneSavedFilters: [] }));
		const view = boardNow(repository);
		if (view.tracker !== null && view.list !== null) await listOnBoard(repository, view.tracker, view.list, null, viewFilters(view));
	}

	async function refreshBoard(repository: string): Promise<void> {
		if (boardOf(repository).reading.includes("trackers")) return;
		changeBoard(repository, board => withReading(board, "trackers"));
		let trackers: IssueBoard["trackers"];
		try {
			trackers = await engine.readIssueTrackers(repository);
		} catch (error) {
			trackers = { ok: false, message: unheard("the issue trackers", error) };
		}
		// A read that failed keeps the trackers read before, so the last list stays on screen. The Project's statuses are read again with the next list.
		changeBoard(repository, board => withMovesForgotten({ ...board, trackers: !trackers.ok && board.trackers?.ok ? board.trackers : trackers, statusesFresh: false, reading: board.reading.filter(key => key !== "trackers") }));
		const { details, people } = boardOf(repository);
		// People read before are read again; the others wait until a menu asks for them.
		const peopleReads = (Object.keys(people) as IssueTracker[]).map(tracker => peopleOnBoard(repository, tracker, true));
		await Promise.all([readBoardLists(repository), details === null ? null : detailsOnBoard(repository, details.target), ...peopleReads]);
	}

	/** Read a tracker's people onto the board, unless they were read or are being read; `again` reads them anyway, as on Refresh. */
	async function peopleOnBoard(repository: string, tracker: IssueTracker, again = false): Promise<void> {
		const board = boardOf(repository);
		if (board.reading.includes(peopleKey(tracker)) || (!again && board.people[tracker] !== undefined)) return;
		changeBoard(repository, current => withReading(current, peopleKey(tracker)));
		let result: IssuePeopleResult;
		try {
			result = await engine.listIssuePeople({ repository, tracker });
		} catch (error) {
			result = { ok: false, unsupported: false, message: unheard("the people who can be assigned", error) };
		}
		changeBoard(repository, current => withPeople(current, tracker, result));
	}

	async function assignIssue(repository: string, issue: { tracker: IssueTracker; key: string }, choice: AssigneeChoice): Promise<void> {
		const { tracker, key } = issue;
		const at = assignKey(tracker, key);
		if (boardOf(repository).assigning.includes(at)) return;
		changeBoard(repository, board => withAssigning(board, at, true));
		let result: IssueUpdateResult;
		try {
			result = await engine.updateIssue(repository, key, { tracker, assignee: choice.assignee });
		} catch (error) {
			result = { outcome: "failed", reason: "failed", message: unheard("the assignment", error), detail: null };
		}
		changeBoard(repository, board => withAssigning(board, at, false));
		const said = describeAssigned(result, tracker, key, choice);
		showToast(said.text, said.problem);
		// Read again whatever happened, so the card, the List, and the panel show who has it now.
		const details = boardOf(repository).details;
		await Promise.all([readBoardLists(repository), showsIssue(details, tracker, key) ? detailsOnBoard(repository, details.target) : null]);
	}

	async function changeIssueField(repository: string, issue: { tracker: IssueTracker; key: string }, change: IssueFieldChange): Promise<void> {
		const { tracker, key } = issue;
		const at = fieldKey(tracker, key, change.field);
		if (boardOf(repository).changing.includes(at)) return;
		changeBoard(repository, board => withChanging(board, at, true));
		let result: IssueUpdateResult;
		try {
			result = await engine.updateIssue(repository, key, fieldUpdate(tracker, change));
		} catch (error) {
			result = { outcome: "failed", reason: "failed", message: unheard(`the ${change.field} change`, error), detail: null };
		}
		changeBoard(repository, board => withChanging(board, at, false));
		const said = describeFieldChanged(result, tracker, key, change);
		showToast(said.text, said.problem);
		// Read again whatever happened, so the card, the List, and the panel show the field as it is now.
		const details = boardOf(repository).details;
		await Promise.all([readBoardLists(repository), showsIssue(details, tracker, key) ? detailsOnBoard(repository, details.target) : null]);
	}

	async function createBoardIssue(repository: string, request: IssueCreateRequest): Promise<IssueCreateResult> {
		let result: IssueCreateResult;
		try {
			result = await engine.createIssue(repository, request);
		} catch (error) {
			result = { outcome: "failed", reason: "unreadable", message: `${unheard("the new issue", error)}. The issue may have been made; look in the tracker before trying again.` };
		}
		if (result.outcome === "created") void readBoardLists(repository);
		return result;
	}

	/** Read the details of the issue in the panel. An answer about an issue no longer shown lands nowhere. */
	async function detailsOnBoard(repository: string, target: DetailsTarget): Promise<void> {
		const { tracker, key } = target;
		changeBoard(repository, board => ({ ...board, details: openedPanel(board.details, target) }));
		const read = boardOf(repository).details!.read;
		let result: IssueDetailsResult;
		try {
			result = await engine.readIssueDetails({ repository, tracker, key });
		} catch (error) {
			result = { ok: false, unsupported: false, message: unheard("the issue's details", error) };
		}
		changeBoard(repository, board => ({ ...board, details: withDetails(board.details, read, result) }));
	}

	/**
	 * Get the board ready to move cards as soon as a list it shows is read
	 * (issue 631), so a card dragged at once can be dropped: learn the
	 * statuses a Jira or Linear list holds, read which moves the Timber
	 * found makes, and, until one such read gave the board's statuses, where
	 * the first issue listed can move, which names the statuses with no
	 * issue in them. GitHub moves only with a Project. Reads only.
	 */
	async function movesOnBoard(repository: string): Promise<void> {
		const { tracker, good } = boardNow(repository);
		const board = boardOf(repository);
		if (tracker === null || good?.result.outcome !== "found" || !movesOn(board, tracker)) return;
		const issues = good.result.issues;
		if (tracker !== "github") changeBoard(repository, current => withStatusesSeen(current, tracker, issues.map(issue => issue.status)));
		const first = tracker === "github" || board.trackerStatuses[tracker]?.ordered === true ? undefined : issues[0];
		await Promise.all([moveSupportOnBoard(repository, tracker), first === undefined ? null : moveStatusesOnBoard(repository, tracker, first.key)]);
	}

	/** Read which moves the Timber found makes onto the board, once for the run. */
	async function moveSupportOnBoard(repository: string, tracker: IssueTracker): Promise<void> {
		const board = boardOf(repository);
		if (board.moveSupport?.ok === true || board.reading.includes(MOVE_SUPPORT_KEY)) return;
		changeBoard(repository, current => withReading(current, MOVE_SUPPORT_KEY));
		let result: MoveSupportResult;
		try {
			result = await engine.readMoveSupport(repository, tracker);
		} catch (error) {
			result = { ok: false, message: unheard("which moves Timber makes", error) };
		}
		changeBoard(repository, current => ({ ...current, moveSupport: result, reading: current.reading.filter(key => key !== MOVE_SUPPORT_KEY) }));
	}

	/** Read where a Jira or Linear issue can move onto the board, once until the board is read again. */
	async function moveStatusesOnBoard(repository: string, tracker: IssueTracker, issueKey: string): Promise<void> {
		const key = moveStatusKey(tracker, issueKey);
		const board = boardOf(repository);
		if (board.moveStatuses[key] !== undefined || board.reading.includes(key)) return;
		changeBoard(repository, current => withReading(current, key));
		let result: IssueStatusesResult;
		try {
			result = await engine.readIssueStatuses({ repository, tracker, key: issueKey });
		} catch (error) {
			result = { ok: false, unsupported: false, message: unheard(`where ${issueKey} can move`, error) };
		}
		changeBoard(repository, current => {
			const read = { ...current, moveStatuses: { ...current.moveStatuses, [key]: result }, reading: current.reading.filter(one => one !== key) };
			// What one issue can move to names statuses of the board, its columns, even those no issue listed is in.
			return tracker !== "github" && result.ok && result.outcome === "found" ? withStatusesRead(read, tracker, result.statuses) : read;
		});
	}

	async function prepareMove(repository: string, issue: SuggestedIssue): Promise<void> {
		const { tracker } = boardNow(repository);
		if (tracker === null || issue.tracker !== tracker) return;
		const board = boardOf(repository);
		const project = board.trackers?.ok ? board.trackers.githubProject : null;
		await Promise.all([moveSupportOnBoard(repository, tracker), needsOwnStatuses(tracker, board.foundStatuses, project) ? moveStatusesOnBoard(repository, tracker, issue.key) : null]);
	}

	async function moveIssue(repository: string, issue: SuggestedIssue, target: AllowedStatus): Promise<boolean> {
		const board = boardOf(repository);
		const { tracker } = boardNow(repository);
		const support = board.moveSupport;
		if (tracker === null || issue.tracker !== tracker || support?.ok !== true || support.support === "unsupported" || board.moving[issue.url] !== undefined) return false;
		changeBoard(repository, current => withMoveStarted(current, issue.url, target));
		let result: IssueUpdateResult;
		try {
			result = await engine.updateIssue(repository, issue.key, moveUpdate(tracker, target.name, support.support));
		} catch (error) {
			result = { outcome: "failed", reason: "failed", message: unheard("the move", error), detail: null };
		}
		const shownKey = issueKeyLabel(tracker, issue.key);
		const outcome = readMove(result, shownKey, target.name);
		// A Timber swapped for an older one since the read: its moves go forward only from now on.
		if (result.outcome === "failed" && result.reason === "unsupported" && support.support === "any-direction") {
			changeBoard(repository, current => ({ ...current, moveSupport: undefined }));
		}
		if (!outcome.moved) changeBoard(repository, current => withMoveEnded(current, issue.url, { text: outcome.message, failed: true }));
		// Read again whatever happened: a move that timed out may have landed. A card that moved stays in its new place until the list says so.
		await readAfterMove(repository);
		if (outcome.moved) changeBoard(repository, current => withMoveEnded(current, issue.url, { text: describeMoved(issue, target.name), failed: false }));
		return outcome.moved;
	}

	/** Each board's latest read after a move, so the next move's read waits for it. */
	const afterMoves = new Map<string, Promise<void>>();

	/**
	 * Read the board again after a move, once the read after the move before
	 * is done: a read already running when this move wrote may hold the
	 * issue as it was, and a read asked for while one runs is not made.
	 */
	function readAfterMove(repository: string): Promise<void> {
		const read = (afterMoves.get(repository) ?? Promise.resolve()).then(() => refreshBoard(repository));
		afterMoves.set(repository, read);
		return read;
	}

	async function postIssueComment(repository: string, body: string): Promise<boolean> {
		const panel = boardOf(repository).details;
		if (panel === null || panel.posting || body.trim() === "") return false;
		const { tracker, key } = panel.target;
		changeBoard(repository, board => ({ ...board, details: withPosting(board.details, tracker, key) }));
		let result: IssueUpdateResult;
		try {
			result = await engine.updateIssue(repository, key, { tracker, comment: body });
		} catch (error) {
			result = { outcome: "failed", reason: "failed", message: unheard("the comment", error), detail: null };
		}
		const outcome = commentOutcome(result);
		changeBoard(repository, board => ({ ...board, details: withPosted(board.details, tracker, key, outcome) }));
		// Read again whatever happened, so the panel shows whether the comment is there.
		if (showsIssue(boardOf(repository).details, tracker, key)) void detailsOnBoard(repository, panel.target);
		return outcome.outcome === "posted";
	}


	/** Select the worktree a Timber command reported, when the list that was just read has it. */
	/** The listed worktree Timber reported. By identity first: the registered path stands in when Timber could verify the folder in only one of the two reads. */
	function listedReported(repositoryPath: string, reported: ReportedWorktree): Worktree | undefined {
		const repository = state.repositories.find(candidate => candidate.path === repositoryPath);
		return repository?.worktrees.find(candidate => candidate.id === reported.id)
			?? repository?.worktrees.find(candidate => candidate.path === reported.path);
	}

	function selectReported(repositoryPath: string, reported: ReportedWorktree): void {
		const worktree = listedReported(repositoryPath, reported);
		if (worktree) select(worktree.id);
	}

	/**
	 * One Timber command that works on a repository's worktrees. The command is
	 * asked for once. The repository is read again after every outcome,
	 * because even a failure can leave a new worktree behind.
	 */
	async function runWorktreeCommand(repository: string, ask: () => Promise<WorktreeCommandResult>, tag?: string, stay = false): Promise<WorktreeCommandResult> {
		let result: WorktreeCommandResult;
		try {
			result = await ask();
		} catch (error) {
			const failure = notHeardFailure("how the command ended", error, ". What it did is unknown, so check the list before trying again.");
			result = { outcome: "failed", failure, worktree: null, created: false, setupSkipped: false };
		}
		// Only a worktree this run made takes the tag: one that was there keeps its own.
		if (result.outcome !== "cancelled" && result.created && result.worktree) await tagCreated(repository, [result.worktree.path], tag);
		await reloadOne(repository);
		if (stay) {
			// The board stays open, so it is read again: the card then offers its worktree, not Start work.
			if (boardShown(onScreen(state)) === repository) void refreshBoard(repository);
		} else if (result.outcome !== "cancelled" && result.worktree) selectReported(repository, result.worktree);
		return result;
	}

	async function previewDone(request: DonePreviewRequest): Promise<DonePreviewResult> {
		try {
			return await engine.previewDone(request);
		} catch (error) {
			return { outcome: "failed", failure: { command: null, diagnostic: `The preview did not answer: ${messageOf(error)}`, output: null } };
		}
	}

	/** End every session of a worktree that was removed: its folder is gone, so there is nothing left to work in. */
	function closeTerminalsOf(repositoryPath: string, worktreePath: string): void {
		const repository = state.repositories.find(candidate => candidate.path === repositoryPath);
		const worktree = repository?.worktrees.find(candidate => candidate.path === worktreePath);
		const sessions = worktree ? sessionsOf(state, worktree.id) : state.terminals.filter(candidate => candidate.path === worktreePath && candidate.repository === repositoryPath);
		for (const session of sessions) void closeTerminal(session.id);
		dropSleepingChips(chip => chip.repository === repositoryPath && (chip.path === worktreePath || chip.worktree === worktree?.id));
	}

	async function applyDone(request: DoneApplyRequest): Promise<DoneApplyResult> {
		// Read before the list is read again, which no longer has the worktree.
		const ending = () => closeTerminalsOf(request.repository, request.path);
		try {
			const result = await engine.applyDone(request);
			if (result.outcome === "removed") ending();
			return result;
		} catch (error) {
			// The command may have run, or may still be running. Only the list can say what is there now.
			const diagnostic = `The removal did not answer, so what it did is unknown: ${messageOf(error)}`;
			return { outcome: "failed", ran: true, failure: { command: null, diagnostic, output: null } };
		} finally {
			await reloadOne(request.repository);
		}
	}

	/** Whether the open dialog is the Done dialog of the worktree at this path, which shows how its removal ends. */
	function doneDialogShows(repository: string, worktree: Worktree): boolean {
		const { dialog } = state;
		if (dialog?.kind !== "done-worktree" || dialog.repository !== repository) return false;
		if (dialog.worktree === worktree.id) return true;
		const listed = state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(candidate => candidate.id === dialog.worktree);
		return listed?.path === worktree.path;
	}

	/** Every removal but the one of the worktree at this registered path in this repository. */
	const removalsBut = (removals: readonly Removal[], repository: string, path: string) =>
		removals.filter(removal => removal.repository !== repository || removal.worktree.path !== path);

	/** Keep a failure as the worktree's record, unless its repository left the list and has nowhere to show it. */
	function recordFailure(repository: string, worktree: Worktree, toast: string, failure: TimberFailure): boolean {
		const listedRepository = state.repositories.find(candidate => candidate.path === repository);
		const gone = !listedRepository?.worktrees.some(candidate => candidate.path === worktree.path);
		const others = removalsBut(state.removals, repository, worktree.path);
		update({ removals: listedRepository ? [...others, { repository, worktree, toast, status: { kind: "failed", failure, gone } }] : others });
		return listedRepository !== undefined;
	}

	async function removeWorktree(request: { repository: string; worktree: Worktree; preview: string; toast: string; announce?: boolean }): Promise<DoneApplyResult | null> {
		const { repository, worktree, preview, toast, announce = true } = request;
		const { path } = worktree;
		if (removalAt(state, repository, path)?.status.kind === "running") return null;
		// The removal goes on in the background, so its Done dialog gets out of the way at once.
		const closing = doneDialogShows(repository, worktree);
		const record: Removal = { repository, worktree, toast, status: { kind: "running" } };
		// A queued one keeps its place, so the sidebar lists a run in its order.
		const queued = removalAt(state, repository, path);
		const removals = queued ? state.removals.map(removal => removal === queued ? record : removal) : [...state.removals, record];
		update({ removals, dialog: closing ? null : state.dialog });
		const result = await applyDone({ repository, path, preview });
		// A Done dialog opened for the worktree meanwhile, such as one for a failure before, shows the end itself.
		const watching = doneDialogShows(repository, worktree);
		if (result.outcome === "removed") {
			update({ removals: removalsBut(state.removals, repository, path), dialog: watching ? null : state.dialog });
			// What became of the branch's review is known only now, from the done record (issue 688).
			if (announce) showToast(withReviewOutcome(toast, result.review));
			return result;
		}
		const kept = recordFailure(repository, worktree, toast, failureWithReview(result));
		if (announce && !watching) showToast(describeRemovalFailed(worktreeLabel(worktree), kept), true);
		return result;
	}

	/**
	 * The last run of Clean up merged, in any repository, so the next one waits
	 * for it: removals never run side by side, so scripts that run before
	 * deletion never compete, even across repositories (issue 690).
	 */
	let lastCleanUp: Promise<void> | null = null;

	type CleanUpItems = readonly { worktree: Worktree; preview: string; shown: DonePreview }[];
	const toastOf = (worktree: Worktree, shown: DonePreview) => describeDone(worktreeLabel(worktree), shown);

	function cleanUpMerged(request: { repository: string; items: CleanUpItems }): Promise<void> {
		const { repository } = request;
		const items = request.items.filter(item => !isBeingRemoved(state, repository, item.worktree.path));
		if (items.length === 0) return Promise.resolve();
		// Queued at once, so their actions are off even while an earlier run, in this repository or another, still works.
		const paths = new Set(items.map(item => item.worktree.path));
		update({
			removals: [
				...state.removals.filter(removal => removal.repository !== repository || !paths.has(removal.worktree.path)),
				...items.map((item): Removal => ({ repository, worktree: item.worktree, toast: toastOf(item.worktree, item.shown), status: { kind: "waiting" } })),
			],
		});
		const before = lastCleanUp;
		// With nothing before it, it starts right away, so its first removal shows as running at once. A run before that failed never holds this one back.
		const run = before ? before.catch(() => {}).then(() => runCleanUp(repository, items)) : runCleanUp(repository, items);
		lastCleanUp = run;
		void run.catch(() => {}).finally(() => {
			if (lastCleanUp === run) lastCleanUp = null;
		});
		return run;
	}

	async function runCleanUp(repository: string, items: CleanUpItems): Promise<void> {
		const queued = new Set(items.map(item => item.worktree.path));
		const name = state.repositories.find(candidate => candidate.path === repository)?.name ?? repository;
		let removed = 0;
		let failed = 0;
		try {
			for (const item of items) {
				const { path } = item.worktree;
				queued.delete(path);
				// The list as it is now, which each removal before this one read again.
				const listedRepository = state.repositories.find(candidate => candidate.path === repository);
				const worktree = listedRepository?.worktrees.find(candidate => candidate.path === path);
				if (!worktree) {
					update({ removals: removalsBut(state.removals, repository, path) });
					continue;
				}
				const toast = toastOf(worktree, item.shown);
				const result = await removeWorktree({ repository, worktree, preview: item.preview, toast, announce: false });
				// Null: a removal of it ran already, which reports for itself.
				if (result?.outcome === "removed") removed++;
				else if (result) failed++;
			}
		} finally {
			// Whatever is still queued, for example after the repository left the list, is not waiting for anything.
			if (queued.size > 0) update({ removals: state.removals.filter(removal => removal.repository !== repository || !queued.has(removal.worktree.path) || removal.status.kind !== "waiting") });
		}
		if (removed + failed > 0) showToast(describeCleanUpEnded(name, removed, failed), failed > 0);
	}

	function dismissRemoval(repository: string, path: string): void {
		const removal = removalAt(state, repository, path);
		if (removal?.status.kind === "failed") update({ removals: state.removals.filter(candidate => candidate !== removal) });
	}

	/**
	 * End the terminals of worktrees that a list read in full no longer has,
	 * such as one removed from inside its own terminal, or of a repository
	 * that left the app's list. Nothing could show them anymore. A repository
	 * whose worktrees Timber could not list, or whose folder Git cannot read,
	 * keeps its terminals: that read says nothing about them. A worktree is
	 * matched by its identity or its registered path, because its identity
	 * changes while its folder cannot be verified.
	 */
	function endOrphanTerminals(): void {
		// One toast per worktree, however many of its sessions ran.
		const ended = new Map<string, number>();
		for (const session of state.terminals) {
			const repository = state.repositories.find(candidate => candidate.path === session.repository);
			const listed = repository !== undefined && (!repository.available || repository.failure !== null || repository.worktrees.some(worktree => worktree.id === session.worktree || worktree.path === session.path));
			if (listed || state.operations.some(operation => operation.kind === "close-terminal" && operation.session === session.id)) continue;
			void closeTerminal(session.id);
			if (session.state.kind === "running") ended.set(session.path, (ended.get(session.path) ?? 0) + 1);
		}
		for (const [path, count] of ended) showToast(describeOrphanTerminal(path, count));
		// A worktree the list lost has no folder to start a sleeping chip in.
		dropSleepingChips(chip => {
			// The winner of an arena on its way to its new folder: its chips go along once the pick ends.
			if (movingChips.has(chip.worktree)) return false;
			const repository = state.repositories.find(candidate => candidate.path === chip.repository);
			return repository !== undefined && repository.available && repository.failure === null && repository.worktrees.length > 0
				&& !repository.worktrees.some(worktree => worktree.id === chip.worktree || worktree.path === chip.path);
		});
	}

	/** Whether Timber is removing the listed worktree with this identity. */
	function removingId(repository: string, worktreeId: string): boolean {
		const worktree = state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		return worktree !== undefined && isBeingRemoved(state, repository, worktree.path);
	}

	/** The worktree a terminal request is tracked under: its identity when the list has it, or else its path. */
	function terminalKey(request: Pick<OpenTerminalRequest, "repository" | "worktree">): string {
		const repository = state.repositories.find(candidate => candidate.path === request.repository);
		return repository?.worktrees.find(candidate => candidate.path === request.worktree)?.id ?? request.worktree;
	}

	/*
	 * Showing the sessions of the last run again (see ./restore.ts and docs/architecture.md, "After a restart"). Once
	 * per store, when the first full list read ended well and the first list of sessions is in. The engine answers
	 * the saved sessions once per run, so a reloaded window shows them once, and a reload hides the chips that still
	 * sleep until the next launch. Every saved session is a sleeping chip in its worktree; nothing starts until its
	 * chip is shown: the selected worktree's shown chip at once, another worktree's when it is selected, any chip when
	 * it is clicked or Start is. A chip starts through the ordinary `openTerminal`, which makes every check.
	 */
	let restoreAsked = false;
	let terminalsListed = false;

	function restoreOnce(): void {
		if (restoreAsked || !terminalsListed || !state.loaded) return;
		restoreAsked = true;
		Promise.resolve().then(() => engine.takeSavedSessions()).then(saved => {
			if (saved) restoreSaved(saved);
			else void noteSavedElsewhere();
		}, () => {
			// Nothing to show again: the app starts as it always did.
		});
	}

	/** Another running copy of the app owns the saved sessions (issue 903): say why none came back, and when they will. */
	async function noteSavedElsewhere(): Promise<void> {
		try {
			if (await engine.savedSessionsElsewhere()) showToast(SAVED_SESSIONS_ELSEWHERE);
		} catch {
			// Then nothing is said, as before.
		}
	}

	/** The copy that owned the saved sessions quit and this one took them over: they show as sleeping chips, and the selection stays. */
	function savedSessionsHandedOver(): void {
		// Not asked yet: the first ask takes them, as at any launch.
		if (!restoreAsked) return;
		engine.takeSavedSessions().then(saved => {
			if (!saved) return;
			restoreSaved(saved, false);
			showToast(SAVED_SESSIONS_HANDED_OVER);
		}, () => {
			// Then they wait in the file for the next launch.
		});
	}

	function restoreSaved(saved: SavedSessions, selecting = true): void {
		// The rest of what was saved and not shown now is kept for the next launch by the engine.
		const gone = goneSavedWorktrees(saved, state.repositories);
		if (gone.length > 0) engine.forgetSavedSessions(gone).catch(() => {
			// Then they are kept, and the next launch skips them again.
		});
		const jobs = restoreJobs(saved, state.repositories);
		const chips = savedChipsOf(jobs);
		// A worktree whose chip the person already chose keeps their choice.
		const shownSessions = { ...state.shownSessions };
		for (const job of jobs) {
			const shown = shownChipOf(job, chips);
			if (shown !== null && !Object.hasOwn(shownSessions, job.worktreeId)) shownSessions[job.worktreeId] = shown;
		}
		// A snoozed worktree's chips stay asleep, whichever shows (issue 533).
		const snoozed = jobs.filter(job => saved.worktrees[job.worktreeId]?.snoozed === true && !state.snoozed.includes(job.worktreeId)).map(job => job.worktreeId);
		update({ savedChips: [...state.savedChips, ...chips], shownSessions, snoozed: [...state.snoozed, ...snoozed] });
		if (selecting && saved.selected !== undefined && selectionFor(state.repositories, saved.selected)) {
			select(saved.selected);
			wantTerminalFocus(saved.selected);
		} else wakeShown(selectedId());
	}

	/** The selected worktree's id, or null. */
	function selectedId(): string | null {
		return state.selection?.worktree ?? null;
	}

	/** Only a selection the list moved shows a new chip: a chip left asleep, by a close or a failed start, stays so. */
	function wakeIfMoved(selectedBefore: string | null): void {
		if (selectedId() !== selectedBefore) wakeShown(selectedId());
	}

	/** Start the chip chosen in a worktree if it sleeps and the Workspace tab shows it. Nothing otherwise. */
	function wakeShown(worktreeId: string | null): void {
		// Asks only which tab is chosen, not what is on screen: a board that covers it does not keep the chip asleep.
		if (worktreeId === null || state.tab !== "workspace") return;
		const chip = shownChip(state, worktreeId);
		// One put to sleep, or of a snoozed worktree, stays asleep until Start (issue 533).
		if (chip?.kind === "sleeping" && !staysAsleep(state, chip.chip)) void wakeChip(chip.chip.id);
	}

	/** The chips Wake starts though they are not chosen, by id, while they start. */
	const waking = new Set<string>();

	/** Whether this chip still sleeps and is the one chosen in its worktree, or one Wake starts: the only ones that start when their turn comes. */
	function wantsWaking(chip: SavedChip): boolean {
		if (state.settledChips.includes(chip.id)) return false;
		if (waking.has(chip.id)) return chipsOf(state, chip.worktree).some(candidate => candidate.kind === "sleeping" && candidate.chip.id === chip.id);
		const shown = shownChip(state, chip.worktree);
		return shown?.kind === "sleeping" && shown.chip.id === chip.id;
	}

	/** A session running in a snoozed worktree, however it started, wakes the worktree (issue 533). */
	function wakeRunningSnoozes(): void {
		for (const worktreeId of state.snoozed) if (state.terminals.some(session => session.worktree === worktreeId && session.state.kind === "running")) unsnooze(worktreeId);
	}

	/** A snoozed worktree wakes: a session starts in it, or the person asked. The engine forgets it for the save at quit. */
	function unsnooze(worktreeId: string): void {
		if (!state.snoozed.includes(worktreeId)) return;
		update({ snoozed: state.snoozed.filter(id => id !== worktreeId) });
		engine.setSnoozed(worktreeId, false).catch(() => {
			// Then the save at quit keeps it snoozed, and it wakes as its chips start.
		});
	}

	/** When each session was last asked about, so showing chips one after another does not ask again and again. */
	const sleepChecked = new Map<string, number>();
	async function checkSleepable(ids: readonly string[], fresh = true): Promise<void> {
		const at = Date.now();
		// Asking reads every session's processes and conversations in the main process: at most every 10 seconds unless a menu opens.
		ids = fresh ? ids : ids.filter(id => at - (sleepChecked.get(id) ?? -Infinity) > 10_000);
		if (ids.length === 0) return;
		for (const id of ids) sleepChecked.set(id, at);
		let answer: Record<string, string | null>;
		try {
			answer = await engine.sleepable([...ids]);
		} catch {
			return;
		}
		const sleepRefusals = { ...state.sleepRefusals };
		for (const id of ids) {
			const reason = answer[id];
			if (typeof reason === "string") sleepRefusals[id] = reason;
			else delete sleepRefusals[id];
		}
		update({ sleepRefusals });
	}

	/** Sessions put to sleep were told by the engine, before they close: their chips sleep at once (see `withSleptSessions`). */
	let sleptChips = 0;
	function sessionsSlept(slept: SessionsSlept): void {
		update(withSleptSessions(state, slept, () => `slept-${sleptChips++}`));
	}

	/** Why sessions were not put to sleep, in the pane of their worktree, as a start that failed shows. */
	function keptAwake(outcomes: readonly SleepOutcome[]): void {
		const kept = outcomes.find((outcome): outcome is Extract<SleepOutcome, { outcome: "kept" }> => outcome.outcome === "kept");
		const session = kept && state.terminals.find(candidate => candidate.id === kept.id);
		if (!kept || !session) return;
		update({
			terminalProblem: { worktree: terminalKey({ repository: session.repository, worktree: session.path }), agent: null, message: `${session.name} was not put to sleep: ${kept.reason}`, command: null },
			sleepRefusals: { ...state.sleepRefusals, [kept.id]: kept.reason },
		});
	}

	async function sleepSession(id: string): Promise<void> {
		const session = state.terminals.find(candidate => candidate.id === id);
		if (!session || session.state.kind !== "running") return;
		let outcomes: SleepOutcome[];
		try {
			outcomes = await engine.sleepSessions({ sessions: [id] });
		} catch (error) {
			outcomes = [{ id, outcome: "kept", reason: `The app did not hear whether it slept: ${messageOf(error)}` }];
		}
		keptAwake(outcomes);
	}

	async function snoozeWorktree(worktreeId: string): Promise<void> {
		if (state.snoozed.includes(worktreeId)) return;
		const sessions = sessionsOf(state, worktreeId);
		const running = sessions.filter(session => session.state.kind === "running");
		let outcomes: SleepOutcome[];
		try {
			outcomes = await engine.sleepSessions({ sessions: running.map(session => session.id), snooze: worktreeId });
		} catch (error) {
			outcomes = running.map(session => ({ id: session.id, outcome: "kept", reason: `The app did not hear whether it slept: ${messageOf(error)}` }));
		}
		if (outcomes.some(outcome => outcome.outcome === "kept")) {
			keptAwake(outcomes);
			return;
		}
		// What ended has nothing to bring back: its chip goes, so every chip left sleeps.
		for (const session of sessions) if (session.state.kind !== "running") await closeTerminal(session.id);
		// The engine told the snooze with the sessions; with none running, it is marked here.
		if (!state.snoozed.includes(worktreeId)) update({ snoozed: [...state.snoozed, worktreeId] });
	}

	async function wakeWorktree(worktreeId: string): Promise<void> {
		unsnooze(worktreeId);
		const sleeping = chipsOf(state, worktreeId).flatMap(chip => chip.kind === "sleeping" ? [chip.chip] : []);
		for (const chip of sleeping) waking.add(chip.id);
		try {
			for (const chip of sleeping) {
				if (!wantsWaking(chip)) continue;
				await openTerminalInTurn(restoreRequest(chip), undefined, chip);
			}
		} finally {
			for (const chip of sleeping) waking.delete(chip.id);
		}
	}

	/** What starting a sleeping chip changes: it sleeps no more, and its session takes its place as the chosen chip, if it still was. */
	function wokenChip(chip: SavedChip, session: TerminalSession): Pick<AppState, "settledChips" | "shownSessions" | "unseenSessions"> {
		return {
			settledChips: state.settledChips.includes(chip.id) ? state.settledChips : [...state.settledChips, chip.id],
			shownSessions: state.shownSessions[chip.worktree] === chip.id ? { ...state.shownSessions, [chip.worktree]: session.id } : state.shownSessions,
			unseenSessions: state.unseenSessions.filter(id => id !== session.id),
		};
	}

	/**
	 * Start a sleeping chip's saved session: the agent back in its conversation, or the shell. It starts after any
	 * session already starting in that worktree, and only if it still sleeps and is still the one chosen then. A start
	 * that failed leaves it asleep, with why in the pane, and Start tries again; an agent that left Settings ends it.
	 */
	async function wakeChip(id: string): Promise<void> {
		const chip = state.savedChips.find(candidate => candidate.id === id);
		if (!chip || state.settledChips.includes(id) || !wantsWaking(chip)) return;
		// Starting a chip of a snoozed worktree wakes the worktree (issue 533).
		unsnooze(chip.worktree);
		// Asks only which tab is chosen, as `wakeShown` does: a chip woken on select, which put any board away, takes the keyboard.
		if (state.tab === "workspace" && state.selection?.worktree === chip.worktree) wantTerminalFocus(chip.worktree);
		await openTerminalInTurn(restoreRequest(chip), undefined, chip);
	}

	/** A worktree's sleeping chips go with it: its folder is gone, and nothing of it is saved. */
	function dropSleepingChips(matches: (chip: SavedChip) => boolean): void {
		const sleeping = state.savedChips.filter(chip => !state.settledChips.includes(chip.id) && matches(chip));
		if (sleeping.length === 0) return;
		const gone = new Set(sleeping.map(chip => chip.worktree));
		update({ settledChips: [...state.settledChips, ...sleeping.map(chip => chip.id)], snoozed: state.snoozed.filter(id => !gone.has(id)) });
		engine.forgetSavedSessions([...new Set(sleeping.map(chip => chip.worktree))]).catch(() => {
			// Then they are kept, and the next launch skips them again.
		});
	}

	/** The request for a session being answered in each worktree, by `terminalKey`. */
	const askingTerminal = new Map<string, Promise<void>>();
	/** Agents waiting for a setup session to end (`wait_for_setup`), by the setup session's id. */
	const setupEndings = new Map<string, ((exit: number | null) => void)[]>();

	/**
	 * Start a session as asked, through the engine's `openTerminal` unless `start` asks another way, such as a bot's agent with its prompt.
	 * Answers the id of the session that started and was kept, or null.
	 */
	async function openTerminal(request: OpenTerminalRequest, start: () => Promise<OpenTerminalResult> = () => engine.openTerminal(request), chip?: SavedChip): Promise<string | null> {
		// Nothing new starts in a folder that is being deleted.
		if (isBeingRemoved(state, request.repository, request.worktree)) return null;
		// A sleeping chip starts only while it is the one chosen, as late as its turn.
		if (!mayStart(chip)) return null;
		const key = terminalKey(request);
		if (state.operations.some(operation => operation.kind === "open-terminal" && operation.worktree === key)) return null;
		let opened: string | null = null;
		// What did not start, for the problem shown in the pane: the agent, the workflow whose agent it is, setup, or Timber resolving a rebase.
		const agent = request.agent ?? request.multiplexer ?? (request.workflowAgent ? requestedWorkflowAgentLabel(request.workflowAgent) : null) ?? timberCommandName(request);
		const asking = track({ kind: "open-terminal", worktree: key, agent }, async () => {
			let message: string;
			let command: string | null = null;
			try {
				const result = await start();
				if (result.outcome === "opened") {
					if (keepOpened(request, key, result.session, chip)) opened = result.session.id;
					return;
				}
				({ message, command } = notOpened(result, chip));
			} catch (error) {
				message = `The app did not hear whether ${agent ?? "the terminal"} started: ${messageOf(error)}`;
			}
			update({ terminalProblem: { worktree: key, agent, message, command } });
		});
		askingTerminal.set(key, asking);
		try {
			await asking;
		} finally {
			if (askingTerminal.get(key) === asking) askingTerminal.delete(key);
		}
		return opened;
	}

	/** Whether a request may start now: any request, or a sleeping chip's while it is still the one chosen. */
	function mayStart(chip: SavedChip | undefined): boolean {
		return chip === undefined || wantsWaking(chip);
	}

	/** A session that started shows, or takes the place of the chip that started it; one whose chip was closed meanwhile is not kept. Answers whether it was kept. */
	function keepOpened(request: OpenTerminalRequest, key: string, session: TerminalSession, chip: SavedChip | undefined): boolean {
		if (chip !== undefined && state.settledChips.includes(chip.id)) {
			// The person closed the chip while it started: the session is not wanted, whatever was heard of it meanwhile.
			update({ terminals: withTerminal(state.terminals, session.id, null) });
			void engine.closeTerminal(session.id).catch(() => {
				// The engine reports it as gone when it is.
			});
			return false;
		}
		// A session that already ended while this answer was on its way stays ended, so an agent waiting for setup hears it.
		// Setup that went on as a shell meanwhile (issue 885) is newer than this answer, which still says setup runs.
		const known = state.terminals.find(candidate => candidate.id === session.id);
		const kept = known?.endedSetup !== undefined ? known : known?.state.kind === "exited" ? { ...session, state: known.state } : session;
		update({
			terminals: withTerminal(state.terminals, session.id, kept),
			// What it printed while this answer was on its way counts as seen.
			...(chip === undefined ? shownNow(session) : wokenChip(chip, session)),
			// Setup that did not start stays reported while the agent beside it starts: only another setup answers it.
			terminalProblem: state.terminalProblem?.worktree === key && (state.terminalProblem.agent !== WORKTREE_SETUP_SESSION_NAME || request.timberWorktreeSetup !== undefined) ? null : state.terminalProblem,
		});
		return true;
	}

	/** Why a session did not start, and the command that did not run when there was one. A chip whose agent left Settings can never start: it goes, and why stays in the pane. */
	function notOpened(result: Exclude<OpenTerminalResult, { outcome: "opened" }>, chip: SavedChip | undefined): { message: string; command: string | null } {
		if (chip !== undefined && result.outcome === "not-configured") dropChip(chip);
		const command = (result.outcome === "not-found" || result.outcome === "failed") && result.command !== undefined ? result.command : null;
		return { message: result.message, command };
	}

	/** The name of the session a request runs a Timber command in: setup, or resolving a paused rebase. Null for anything else. */
	function timberCommandName(request: OpenTerminalRequest): string | null {
		if (request.timberWorktreeSetup) return WORKTREE_SETUP_SESSION_NAME;
		return request.timberRebaseResolve ? REBASE_RESOLVE_SESSION_NAME : null;
	}

	/**
	 * `openTerminal`, after any request already being answered in that
	 * worktree, instead of being dropped as a second click is: what the New
	 * worktree dialog asks for must start even while another session starts.
	 */
	async function openTerminalInTurn(request: OpenTerminalRequest, start?: () => Promise<OpenTerminalResult>, chip?: SavedChip): Promise<string | null> {
		// Awaited only when something is being asked for there, so a free worktree starts at once, in this same turn.
		if (askingTerminal.has(terminalKey(request))) await terminalTurn(request);
		return openTerminal(request, start, chip);
	}

	/** Once no session is being asked for in the request's worktree. */
	async function terminalTurn(request: OpenTerminalRequest): Promise<void> {
		for (let busy = askingTerminal.get(terminalKey(request)); busy !== undefined; busy = askingTerminal.get(terminalKey(request))) await busy;
	}

	/** A sleeping chip that can never start goes, and the chip beside it is chosen if it was. */
	function dropChip(chip: SavedChip): void {
		update(withoutSession(state, chip.id));
	}

	async function rebaseWorktree(request: RebaseRequest): Promise<RebaseResult> {
		let result: RebaseResult;
		try {
			result = await engine.rebaseWorktree(request);
		} catch (error) {
			const diagnostic = `The app did not hear how the rebase ended: ${messageOf(error)}. The engine did not answer, so what it did is unknown. Check the worktree before trying again.`;
			result = { outcome: "failed", ran: true, failure: { command: null, diagnostic, output: null } };
		} finally {
			await reloadOne(request.repository);
		}
		return result;
	}

	async function runSyncAction(request: SyncActionRequest): Promise<SyncActionResult> {
		let result: SyncActionResult;
		try {
			result = await engine.runSyncAction(request);
		} catch (error) {
			const diagnostic = `The app did not hear how the ${request.action} ended: ${messageOf(error)}. The engine did not answer, so what ${request.action === "push" ? "Timber" : "Git"} did is unknown. Check the worktree before trying again.`;
			result = { outcome: "failed", action: request.action, ran: true, failure: { command: null, diagnostic, output: null } };
		} finally {
			await reloadOne(request.repository);
		}
		return result;
	}

	/**
	 * Pull without the dialog, for a worktree whose repository skips it. The
	 * same commands and checks as the dialog's Pull (`runSyncAction`). Worked:
	 * the dialog's toast. Refused or failed: the dialog opens on the outcome,
	 * with Git's words and the commands, unless another dialog is open, which
	 * it would replace: then a toast says what Git said.
	 */
	function pullWithoutAsking(request: Extract<DialogRequest, { kind: "sync-action" }>, worktree: Worktree): boolean {
		const target = syncTargetOf(worktree.sync);
		if (target === null || worktree.sync?.kind !== "tracking") return false;
		const upstream = worktree.sync.upstream;
		const label = worktreeLabel(worktree);
		// The palette closes, as it does for every entry that is not a dialog.
		if (state.dialog?.kind === "palette") update({ dialog: null });
		void track({ kind: "pull-worktree", repository: request.repository, worktree: worktree.path }, async () => {
			const ended = await runSyncAction({ action: "pull", repository: request.repository, worktree: worktree.path, target });
			const told = presentSyncResult("pull", label, upstream, ended);
			if (told.ok) {
				showToast(told.toast, told.problem === true);
				return;
			}
			if (ended.outcome === "done") return;
			// The dialog has nothing to show for a worktree that left the list, so the toast says what Git said then too.
			const free = (state.dialog === null || state.dialog.kind === "palette") && state.quitRequest === null;
			if (free && worktreeOf(request.repository, request.worktree) !== null) update({ dialog: { ...request, ended } });
			else showToast(`${SYNC_ACTION_WORDS.pull.failureTitle} into ${label}. ${told.failure.diagnostic}`, true);
		});
		return true;
	}

	async function setWorktreeBase(request: SetBaseRequest): Promise<SetBaseResult> {
		let result: SetBaseResult;
		try {
			result = await engine.setWorktreeBase(request);
		} catch (error) {
			const diagnostic = `The app did not hear how timber base ended: ${messageOf(error)}. The engine did not answer, so whether the base was saved is unknown. Check the worktree's base before trying again.`;
			result = { outcome: "failed", ran: true, failure: { command: null, diagnostic, output: null } };
		}
		const before = worktreeAt(request.repository, request.worktree)?.base ?? null;
		await reloadOne(request.repository);
		const worktree = worktreeAt(request.repository, request.worktree);
		if (!worktree) return result;
		// When the answer was not heard or not readable, Timber may still have saved a base: the list read again says.
		const saved = result.outcome === "set" || (result.outcome === "failed" && result.ran && (worktree.base?.kind === "assigned" || worktree.base?.kind === "commit") && JSON.stringify(worktree.base) !== JSON.stringify(before));
		if (!saved) return result;
		// The worktree now compares with its base, as if the person had chosen Base there.
		const layout = chooseComparison(state.layout, worktree.id, "base");
		if (layout !== state.layout) {
			changeLayout(layout);
			void saveLayout("layout");
		}
		// A new base is a different list: read it afresh, so nothing of the old one shows under the new header.
		const view = state.changes;
		if (view?.worktree === worktree.id && view.repository === request.repository) {
			update({ changes: { ...view, files: null, more: false, compared: null, problem: null, selected: null, diff: null, unchanged: null } });
			await readChanges(request.repository, worktree.id);
		}
		return result;
	}

	function changeForm(id: string, change: Partial<PullRequestForm>): void {
		const form = state.pullRequestForms[id];
		if (form) update({ pullRequestForms: { ...state.pullRequestForms, [id]: { ...form, ...change } } });
	}

	/** Forget the form of a worktree that left the list, so one made again at that path starts afresh. One that runs is kept until it ends. */
	function forgetGoneForms(): void {
		const listed = new Set(state.repositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
		const forms = Object.entries(state.pullRequestForms);
		const kept = forms.filter(([id, form]) => listed.has(id) || form.running);
		if (kept.length !== forms.length) update({ pullRequestForms: Object.fromEntries(kept) });
		const generations = Object.entries(state.generations);
		const left = generations.filter(([id, runs]) => listed.has(id) || Object.values(runs).some(run => run.running));
		if (left.length !== generations.length) update({ generations: Object.fromEntries(left) });
	}

	/**
	 * Put the last commit's subject in the title, with the form's issue key as
	 * it is when the read answers, unless the person typed one or Timber runs.
	 * Read for `head`, which a later commit replaces. No answer, which is also
	 * what a failed read gives, leaves the title as it is.
	 */
	function readTitle(repository: string, worktree: Worktree): void {
		void (async () => {
			let subject: string | null;
			try {
				subject = await engine.readHeadSubject({ repository, worktree: worktree.path });
			} catch {
				subject = null;
			}
			const now = state.pullRequestForms[worktree.id];
			if (subject !== null && now && now.head === worktree.head && !now.titleEdited && !now.running) {
				changeForm(worktree.id, { subject, title: pullRequestTitleWithKey(subject, worktree.branch, now.titleKey) });
			}
		})();
	}

	/**
	 * Read who can review the form's worktree in the background, keeping the
	 * last answer until the new one comes. Only the answer of the latest read
	 * for the form as it is is kept: a form forgotten and made again starts
	 * with no read, so an older read's answer is dropped.
	 */
	function readReviewerSuggestions(repository: string, worktree: Worktree): void {
		const form = state.pullRequestForms[worktree.id];
		if (!form) return;
		const reading = ++reviewerReads;
		changeForm(worktree.id, { suggested: { ...form.suggested, reading, head: worktree.head } });
		void (async () => {
			let lookup: ReviewersLookup;
			try {
				lookup = await engine.readReviewers({ repository, worktree: worktree.path });
			} catch (error) {
				lookup = { ok: false, message: `The app did not hear who can review: ${messageOf(error)}` };
			}
			const now = state.pullRequestForms[worktree.id];
			if (now?.suggested.reading === reading) changeForm(worktree.id, { suggested: { ...now.suggested, lookup, reading: null, answeredAt: Date.now() } });
		})();
	}

	/** A new commit reads again, and so does an answer worth trying again once a while has passed. Never two reads at once. */
	function readsReviewersAgain(form: PullRequestForm, worktree: Worktree): boolean {
		const { suggested } = form;
		if (suggested.reading !== null) return false;
		if (suggested.head !== worktree.head) return true;
		return reviewersWorthReadingAgain(suggested.lookup) && Date.now() - suggested.answeredAt >= READ_REVIEWERS_AGAIN_MS;
	}

	function startPullRequestForm(repository: string, worktree: Worktree): void {
		const existing = state.pullRequestForms[worktree.id];
		if (existing) {
			if (readsReviewersAgain(existing, worktree)) readReviewerSuggestions(repository, worktree);
			if (existing.titleEdited || existing.running) return;
			// A link attached, changed, or removed: make the title again at once from the subject already read.
			const key = titleKeyOf(worktree.issue);
			if (existing.titleKey !== key) changeForm(worktree.id, { titleKey: key, title: pullRequestTitleWithKey(existing.subject, worktree.branch, key) });
			// A new commit since the title was read: its subject is the better title.
			if (existing.head !== worktree.head) {
				changeForm(worktree.id, { head: worktree.head });
				readTitle(repository, worktree);
			}
			return;
		}
		const form: PullRequestForm = {
			repository,
			worktree: worktree.path,
			head: worktree.head,
			titleKey: titleKeyOf(worktree.issue),
			subject: null,
			title: defaultPullRequestTitle(null, worktree.branch, worktree.issue),
			titleEdited: false,
			body: "",
			base: initialPullRequestBase(worktree.base),
			draft: false,
			reviewers: "",
			running: false,
			failure: null,
			reported: null,
			reviewerFailures: null,
			suggested: { lookup: null, reading: null, head: worktree.head, answeredAt: 0 },
		};
		update({ pullRequestForms: { ...state.pullRequestForms, [worktree.id]: form } });
		readTitle(repository, worktree);
		readReviewerSuggestions(repository, worktree);
	}

	function editPullRequestForm(worktreeId: string, change: Partial<PullRequestFields>): void {
		const form = state.pullRequestForms[worktreeId];
		if (!form || form.running) return;
		changeForm(worktreeId, { ...change, ...(change.title === undefined ? {} : { titleEdited: true }), failure: null });
	}

	function dismissReviewerFailures(worktreeId: string): void {
		if (state.pullRequestForms[worktreeId]?.reviewerFailures) changeForm(worktreeId, { reviewerFailures: null });
	}

	async function createPullRequest(worktreeId: string, { announce = true, text }: { announce?: boolean; text?: { title: string; body: string } } = {}): Promise<PullRequestCreationView | null> {
		const form = state.pullRequestForms[worktreeId];
		if (!form || form.running) return null;
		changeForm(worktreeId, { running: true, failure: null, reported: null, reviewerFailures: null });
		const { repository, worktree, base, draft, reviewers } = form;
		const { title, body } = text ?? form;
		let result: CreatePullRequestResult;
		try {
			result = await engine.createPullRequest({ repository, worktree, title, body, base: pullRequestBaseFromText(base), draft, reviewers: pullRequestReviewersFromText(reviewers) });
		} catch (error) {
			const failure = notHeardFailure("how timber pr ended", error, ". The engine did not answer, so what it did is unknown.");
			result = { outcome: "failed", ran: true, published: null, failure };
		}
		// Even a failure can come after the push, or after the host opened the pull request.
		if (result.outcome !== "failed" || result.ran) await Promise.all([reloadOne(repository), refreshPullRequests(repository)]);
		const shown = presentPullRequestCreation(result, reviewerNamesOf(form.suggested.lookup));
		changeForm(worktreeId, { running: false, failure: text === undefined ? shown.failure : null, reported: shown.reported, reviewerFailures: shown.reviewerFailures });
		if (shown.toast && announce) showToast(shown.toast);
		return shown;
	}

	async function restoreBackup(request: BackupRestoreRequest): Promise<BackupRestoreResult> {
		let result: BackupRestoreResult;
		try {
			result = await engine.restoreBackup(request);
		} catch (error) {
			const failure = notHeardFailure("how the restore ended", error, ". What it did is unknown, so check the list before trying again.");
			result = { outcome: "failed", ran: true, failure };
		}
		// Even a restore that failed can leave a worktree behind.
		await reloadOne(request.repository);
		if (result.outcome === "restored") {
			const restored = result.worktree;
			const worktree = state.repositories.find(repository => repository.path === request.repository)?.worktrees.find(candidate => candidate.path === restored);
			if (worktree) select(worktree.id);
		}
		return result;
	}

	async function deleteBackup(request: BackupDeleteRequest): Promise<BackupDeleteResult> {
		let result: BackupDeleteResult;
		try {
			result = await engine.deleteBackup(request);
		} catch (error) {
			const failure = notHeardFailure("how the deletion ended", error, ". What it did is unknown; the list of backups is read again.");
			result = { outcome: "failed", ran: true, failure };
		}
		// At once, not spaced out: the person is looking at the outcome.
		await refreshBackups(request.repository);
		return result;
	}

	async function listReviews(repository: string): Promise<ReviewList> {
		try {
			return await engine.listReviews({ repository });
		} catch (error) {
			return { ok: false, message: notHeard("the reviews", error) };
		}
	}

	async function deleteReview(request: ReviewDeleteRequest): Promise<ReviewDeleteResult> {
		try {
			return await engine.deleteReview(request);
		} catch (error) {
			return { ok: false, message: notHeard("how the deletion ended", error, ". What it did is unknown: list the reviews again to see.") };
		}
	}

	async function listArenaPresets(repository: string): Promise<ArenaPresetList> {
		try {
			return await engine.listArenaPresets(repository);
		} catch (error) {
			return { ok: false, message: notHeard("the arena presets", error) };
		}
	}

	async function listArenaTools(repository: string): Promise<ArenaToolList> {
		try {
			return await engine.listArenaTools(repository);
		} catch (error) {
			return { state: "failed", message: notHeard("the arena tools", error) };
		}
	}

	async function listArenaModels(request: { repository: string; tool: string }): Promise<ArenaModelList> {
		try {
			return await engine.listArenaModels(request);
		} catch (error) {
			return { state: "failed", message: notHeard(`the ${request.tool} models`, error) };
		}
	}

	async function inspectArena(request: { repository: string; arena: string }): Promise<ArenaInspection> {
		try {
			return await engine.inspectArena(request);
		} catch (error) {
			return { state: "failed", message: notHeard("the comparison", error) };
		}
	}

	async function newArena(request: NewArenaRequest, tag?: string): Promise<NewArenaOutcome> {
		// Read beside the create, so the answer waits for at most this one settings read.
		const starts = readAgentStarts(request.repository);
		let result: NewArenaResult;
		try {
			result = await engine.newArena(request);
		} catch (error) {
			const failure = notHeardFailure("how timber arena new ended", error, ". What it did is unknown, so check the list before trying again.");
			result = { outcome: "failed", ran: true, arena: null, failure };
		}
		// Every attempt Timber made takes the tag, even when a later one failed.
		await tagCreated(request.repository, (result.arena?.attempts ?? []).filter(attempt => attempt.created).map(attempt => attempt.path), tag);
		// Even a failure can leave attempts behind.
		await Promise.all([reloadOne(request.repository), refreshArenas(request.repository)]);
		if (result.outcome !== "created") return { ...result, agentsStart: false };
		const listed = state.repositories.find(repository => repository.path === request.repository)?.worktrees ?? [];
		const first = listed.find(worktree => worktree.path === result.arena.attempts[0]?.path);
		if (first) {
			update({ tab: "workspace" });
			select(first.id);
		}
		const agentsStart = await starts;
		if (agentsStart) void startArenaAgents(request.repository, result.arena).catch(() => undefined);
		return { ...result, agentsStart };
	}

	/** Whether the repository's agent starts by itself, as Timber's settings say, and true when they cannot be read. */
	async function readAgentStarts(repositoryPath: string): Promise<boolean> {
		const effective = await readEffectiveWith(request => engine.readTimberSettings(request), repositoryPath);
		keepAgentStarts(repositoryPath, effective === null ? undefined : agentStartsByItself(effective));
		return effective === null || agentStartsByItself(effective);
	}

	/** Keep whether a repository's agent starts by itself, as last read, or forget it when the read failed, so the footer says both ways. */
	function keepAgentStarts(repositoryPath: string, starts: boolean | undefined): void {
		const { [repositoryPath]: _, ...others } = state.agentStarts;
		update({ agentStarts: starts === undefined ? others : { ...others, [repositoryPath]: starts } });
	}

	/**
	 * Each attempt's agent in its own session, one after another, as Timber says to start it, in the background. A
	 * manual attempt has none. An attempt whose agent was started meanwhile with Start agent, or that is gone or being
	 * removed, is passed over. Those that do not start are named in one toast, as their panes may not be on screen, and
	 * a pane keeps only the last reason.
	 */
	async function startArenaAgents(repositoryPath: string, arena: ArenaCreation): Promise<void> {
		const failed: string[] = [];
		for (const attempt of arena.attempts) {
			if (attempt.tool === "manual" || attempt.stage !== "ready") continue;
			const request = { repository: repositoryPath, worktree: attempt.path, cols: 80, rows: 24, arenaAttempt: { arena: arena.name, attempt: attempt.label } };
			// Looked at in its turn, with nothing awaited before the start, so a Start agent clicked meanwhile is seen.
			await terminalTurn(request);
			const worktree = attemptStillThere(repositoryPath, attempt.path);
			// Only a running agent counts: a shell the person opened there meanwhile does not stand in for it.
			if (worktree === null || sessionsOf(state, worktree.id).some(session => session.kind === "agent" && session.state.kind === "running")) continue;
			const id = await openTerminal(request);
			if (id === null && attemptStillThere(repositoryPath, attempt.path) !== null) failed.push(attempt.label);
		}
		if (failed.length > 0) showToast(describeArenaAgentsNotStarted(arena.name, failed), true);
	}

	/** An attempt's worktree while it is still listed and not being removed, else null. */
	function attemptStillThere(repositoryPath: string, path: string): Worktree | null {
		return isBeingRemoved(state, repositoryPath, path) ? null : worktreeAt(repositoryPath, path);
	}

	/** An arena attempt's worktree in the list, by what the last arena list says of its folder, or null. */
	function attemptWorktree(repository: string, arena: string, label: string): Worktree | null {
		const found = arenaOf(state.arenas[repository], arena);
		const attempt = found?.outcome === "read" ? found.attempts.find(candidate => candidate.label === label) : undefined;
		if (attempt === undefined) return null;
		return state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(candidate => candidate.path === attempt.path) ?? null;
	}

	/** Worktrees whose sleeping chips are on their way to the winner's new folder (issue 530): a reload meanwhile keeps them. */
	const movingChips = new Set<string>();

	/**
	 * Before the winner takes the arena's name (issue 530): every session in it sleeps, an attempt's agent as its agent
	 * typed into a shell, so none runs while Timber moves its folder, and each comes back in the new one. None sleeps
	 * unless all can. Why not, or null when they sleep, or there were none.
	 */
	async function sleepWinner(worktree: Worktree, winner: string): Promise<string | null> {
		const sessions = sessionsOf(state, worktree.id);
		const running = sessions.filter(session => session.state.kind === "running");
		if (running.length > 0) {
			let outcomes: SleepOutcome[];
			try {
				outcomes = await engine.sleepSessions({ sessions: running.map(session => session.id), snooze: worktree.id, attempts: true });
			} catch (error) {
				outcomes = running.map(session => ({ id: session.id, outcome: "kept", reason: `The app did not hear whether it slept: ${messageOf(error)}` }));
			}
			const kept = outcomes.flatMap(outcome => outcome.outcome === "kept" ? [outcome] : []);
			if (kept.length > 0) {
				const named = kept.map(outcome => `${running.find(session => session.id === outcome.id)?.name ?? "A session"} (${outcome.reason})`);
				return `These sessions in ${winner} cannot stop now and start again in the new folder: ${named.join(", ")}. Close them, then keep ${winner} again.`;
			}
		}
		// What ended has nothing to bring back: its chip goes, so every chip left sleeps.
		for (const session of sessions) if (session.state.kind !== "running") await closeTerminal(session.id);
		movingChips.add(worktree.id);
		return null;
	}

	/**
	 * After the pick: the winner's sleeping chips start again where Timber's list now says it is, in its new folder
	 * once it took the arena's name, else where it was. A winner the list lost has nowhere to start them.
	 */
	async function wakeWinner(request: PickArenaRequest, result: PickArenaResult, before: Worktree, selected: boolean): Promise<void> {
		const after = winnerWorktree(request, result, before.id);
		if (after === null) {
			movingChips.delete(before.id);
			dropSleepingChips(chip => chip.worktree === before.id);
			return;
		}
		if (after.id !== before.id) {
			await engine.moveSavedSessions(before.id, after.id).catch(() => false);
			update(withWorktreeMoved(state, before.id, after.id, after.path));
			if (selected) select(after.id);
		}
		// Only now: a reload while the saved sessions moved must not drop the chips still under the old worktree.
		movingChips.delete(before.id);
		await wakeWorktree(after.id);
	}

	/** Where Timber's list says the winner is, else where the pick said it went, as when the arenas could not be read again, else the worktree it was. */
	function winnerWorktree(request: PickArenaRequest, result: PickArenaResult, before: string | null): Worktree | null {
		const listed = state.repositories.find(candidate => candidate.path === request.repository)?.worktrees ?? [];
		return attemptWorktree(request.repository, request.arena, request.winner)
			?? listed.find(candidate => candidate.path === result.pick?.rename?.toPath)
			?? listed.find(candidate => candidate.id === before) ?? null;
	}

	/** After a pick made from the arena's dashboard (issue 782) left the arena no header, as when the winner took its name: the winner shows. */
	function showWinnerAfterDashboard(request: PickArenaRequest, result: PickArenaResult): void {
		const { main } = state;
		if (main?.kind !== "arena" || main.repository !== request.repository || main.arena !== request.arena || onScreen(state).kind === "arena") return;
		const winner = result.outcome === "picked" ? winnerWorktree(request, result, null) : null;
		if (winner !== null) select(winner.id);
		else update({ main: null });
	}

	async function pickArena(request: PickArenaRequest): Promise<PickArenaResult> {
		const winner = request.takeName === true ? attemptWorktree(request.repository, request.arena, request.winner) : null;
		const selected = winner !== null && state.selection?.worktree === winner.id;
		if (winner !== null) {
			const refused = await sleepWinner(winner, request.winner);
			if (refused !== null) return { outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: `${refused} Nothing was run.`, output: null } };
		}
		let result: PickArenaResult;
		try {
			result = await engine.pickArena(request);
		} catch (error) {
			const failure = notHeardFailure("how timber arena pick ended", error, ". What it did is unknown, so check the list before trying again.");
			result = { outcome: "failed", ran: true, pick: null, failure };
		}
		await Promise.all([reloadOne(request.repository), refreshArenas(request.repository)]);
		if (winner !== null) await wakeWinner(request, result, winner, selected);
		showWinnerAfterDashboard(request, result);
		return result;
	}

	function startAttemptAgent(request: { repository: string; worktree: string; arena: string; attempt: string }, stay = false): void {
		const worktree = state.repositories.find(repository => repository.path === request.repository)?.worktrees.find(candidate => candidate.path === request.worktree);
		if (!worktree) return;
		if (!stay) {
			wantTerminalFocus(worktree.id);
			update({ tab: "workspace" });
			select(worktree.id);
		}
		void openTerminal({ repository: request.repository, worktree: worktree.path, cols: 80, rows: 24, arenaAttempt: { arena: request.arena, attempt: request.attempt } });
	}

	function openTerminalIn(repositoryPath: string, worktreePath: string): void {
		const worktree = worktreeAt(repositoryPath, worktreePath);
		if (!worktree) return;
		// The person asked for this session, so it takes the keyboard once it shows, also from a dialog that just closed.
		wantTerminalFocus(worktree.id);
		update({ tab: "workspace" });
		select(worktree.id);
		// The pane gives the session its real size once it shows.
		void openTerminal({ repository: repositoryPath, worktree: worktree.path, cols: 80, rows: 24 });
	}

	async function copyWorktreePath(repositoryPath: string, worktreePath: string): Promise<void> {
		const worktree = worktreeAt(repositoryPath, worktreePath);
		if (!worktree) return;
		try {
			await engine.writeClipboard(worktree.path);
		} catch {
			showToast(describePathNotCopied(worktree), true);
			return;
		}
		showToast(describePathCopied(worktree));
	}

	async function showInFileManager(repositoryPath: string, worktreePath: string): Promise<void> {
		if (!worktreeAt(repositoryPath, worktreePath) || isBeingRemoved(state, repositoryPath, worktreePath)) return;
		let answer: ShowInFileManagerResult;
		try {
			answer = await engine.showInFileManager({ repository: repositoryPath, worktree: worktreePath });
		} catch (error) {
			answer = { outcome: "failed", message: notHeard("whether the file manager opened", error) };
		}
		if (answer.outcome === "failed") showToast(answer.message, true);
	}

	async function resolveRebaseConflicts(repositoryPath: string, worktreePath: string, note: string): Promise<void> {
		const worktree = state.repositories.find(repository => repository.path === repositoryPath)?.worktrees.find(candidate => candidate.path === worktreePath);
		if (!worktree) {
			showToast(`${worktreePath} is no longer in the list, so Timber was not asked to resolve its rebase.`, true);
			return;
		}
		if (isBeingRemoved(state, repositoryPath, worktree.path)) {
			showToast(BEING_REMOVED_REASON, true);
			return;
		}
		wantTerminalFocus(worktree.id);
		update({ tab: "workspace" });
		select(worktree.id);
		// One Timber resolving a rebase at a time: a second would back up and start another agent on the same paused rebase.
		const running = sessionsOf(state, worktree.id).find(session => session.kind === "timber" && session.name.startsWith(REBASE_RESOLVE_SESSION_NAME) && session.state.kind === "running");
		if (running !== undefined) {
			showSession(running.id);
			showToast(RESOLVE_ALREADY_RUNNING);
			return;
		}
		// A blank note is left out, so Timber gets no --resolve-note. The pane gives the session its real size once it shows.
		const resolve = note.trim() === "" ? {} : { note };
		await openTerminalInTurn({ repository: repositoryPath, worktree: worktree.path, cols: 80, rows: 24, timberRebaseResolve: resolve });
	}

	/**
	 * Open the session of a worktree that `timber new` in a terminal handed
	 * over, as the New worktree dialog does: select it, show the Workspace
	 * tab, and start the default agent (the one the repository names, or the
	 * first saved agent found, looked for again now) when Timber wanted its agent, or a shell, with a toast
	 * when the shell opened in place of the agent. The repository is read again first, since the worktree is new.
	 * When Timber left setup to the app, the Setup session starts first, as
	 * the dialog's does, then the agent or the shell.
	 * Only a worktree in the list opens; otherwise a toast says how to open it.
	 * The terminal it was typed in is left alone.
	 */
	async function takeHandoff(handoff: WorktreeHandoff): Promise<void> {
		// The agents are looked for again beside the read, so the default agent is the one there now.
		await Promise.all([
			state.repositories.some(repository => repository.path === handoff.repository) ? reloadOne(handoff.repository) : null,
			handoff.agent ? locateAgents() : null,
		]);
		const worktree = state.repositories.find(repository => repository.path === handoff.repository)?.worktrees.find(candidate => candidate.path === handoff.worktree);
		if (!worktree) {
			showToast(describeHandoffNotListed(handoff), true);
			return;
		}
		const session = handoffSession(handoff, state.preferences.agents, state.agentLocations, repositoryPick(state, handoff.repository));
		const opening = handoffSessions(handoff, session);
		if (opening.kind === "shell") openTerminalIn(handoff.repository, worktree.path);
		else startSessionsIn(handoff.repository, { id: worktree.id, path: worktree.path, branch: worktree.branch }, opening.sessions);
		if (session.kind === "terminal" && session.toast !== null) showToast(session.toast, true);
	}

	function startSessionsIn(repositoryPath: string, reported: ReportedWorktree, sessions: { setup: boolean; workflow?: string; agent: SessionAgent | null; shell?: boolean }, options: StayOption = {}): boolean {
		const worktree = listedReported(repositoryPath, reported);
		// Not in the list, for example because reading it again failed: there is no pane to start in.
		if (!worktree) return false;
		const stay = options.stay === true;
		if (!stay) {
			// The person asked for this session, so it takes the keyboard once it shows, also from a dialog that just closed.
			wantTerminalFocus(worktree.id);
			update({ tab: "workspace" });
			select(worktree.id);
		}
		// In the background, the pane that would say why a session did not start is not on screen: a toast says it.
		const started = (id: string | null, name: string) => {
			if (stay && id === null) showToast(describeNotStartedInBackground(name, worktreeLabel(worktree)), true);
		};
		// The pane gives each session its real size once it shows.
		const request = { repository: repositoryPath, worktree: worktree.path, cols: 80, rows: 24 };
		const agent = sessions.agent;
		const workflow = sessions.workflow ?? null;
		void (async () => {
			// Read beside setup's start, so the agent waits for at most this one settings read when it does not wait for setup.
			const wait = sessions.setup && agent !== null ? readSetupWait(repositoryPath) : Promise.resolve(null);
			// One request at a time per worktree, so the agent is asked for once the setup session is there. Setup keeps running.
			const setupId = sessions.setup ? await openTerminalInTurn({ ...request, timberWorktreeSetup: workflow === null ? {} : { workflow } }) : null;
			if (sessions.setup) started(setupId, WORKTREE_SETUP_SESSION_NAME);
			if (agent !== null) await startAgentAfterSetup(request, worktreeLabel(worktree), agent, { wait, workflow, setupId }, started);
			else if (sessions.shell === true) await openTerminalInTurn(request);
		})();
		return true;
	}

	/**
	 * Start the agent of `startSessionsIn`: at once, or, when Timber's agent
	 * settings say `wait_for_setup`, once the setup session ended with exit
	 * code 0. Otherwise a toast says why it did not start. `started` hears
	 * what the agent's start answered, and not when the wait held it back.
	 */
	async function startAgentAfterSetup(request: OpenTerminalRequest, label: string, agent: SessionAgent, setup: { wait: Promise<SetupWait | null>; workflow: string | null; setupId: string | null }, started: (id: string | null, name: string) => void): Promise<void> {
		// Listened for before the read answers, so a setup that ends, or is closed, meanwhile is still heard.
		const ended = setup.setupId === null ? Promise.resolve(undefined) : setupEnded(setup.setupId);
		const rule = await setup.wait;
		if (rule !== null && waitsForSetup(rule, setup.workflow)) {
			const name = sessionAgentLabel(agent);
			showToast(describeAgentWaiting(name, label));
			const reason = setupWaitReason(await ended);
			if (reason !== null) {
				// A worktree that is being removed, or is gone, took its setup with it: nothing to say.
				if (!isBeingRemoved(state, request.repository, request.worktree) && state.repositories.some(repository => repository.path === request.repository && repository.worktrees.some(candidate => candidate.path === request.worktree))) {
					showToast(describeAgentHeldBack(name, label, reason), true);
				}
				return;
			}
		}
		started(await openTerminalInTurn({ ...request, ...agentRequest(agent, state.preferences) }), sessionAgentLabel(agent));
	}

	async function readSetupWait(repositoryPath: string): Promise<SetupWait | null> {
		const effective = await readEffectiveWith(request => engine.readTimberSettings(request), repositoryPath);
		if (effective === null) {
			keepAgentStarts(repositoryPath, undefined);
			return null;
		}
		const rule = setupWaitOf(effective);
		update({ setupWaits: { ...state.setupWaits, [repositoryPath]: rule }, agentStarts: { ...state.agentStarts, [repositoryPath]: agentStartsByItself(effective) } });
		return rule;
	}

	/** How a setup session ended: its exit code, null when a signal stopped it or it was closed, or undefined when it is not known here. */
	function setupEnded(id: string): Promise<number | null | undefined> {
		const session = state.terminals.find(candidate => candidate.id === id);
		if (session === undefined) return Promise.resolve(undefined);
		const exit = setupExitOf(session);
		if (exit !== undefined) return Promise.resolve(exit);
		return new Promise(resolve => {
			const waiting = setupEndings.get(id) ?? [];
			setupEndings.set(id, [...waiting, resolve]);
		});
	}

	/**
	 * Whether this change stops a Timber session, such as setup or resolving a rebase, given the
	 * sessions known before it: the session ended, went on as a shell (issue 885), or was closed while it
	 * ran. What it did shows only in the repositories, never in how it ended. Judged by the session
	 * before the change, so later changes of the shell setup left do not count again.
	 */
	function timberSessionStopped(known: readonly TerminalSession[], change: TerminalChange): boolean {
		const before = known.find(session => session.id === change.id);
		// Setup heard first as the shell it went on as, before the answer of its start arrived.
		if (before === undefined && change.session?.endedSetup !== undefined) return true;
		const session = before ?? change.session;
		if (session?.kind !== "timber" || before?.state.kind === "exited") return false;
		return change.session === null || change.session.state.kind !== "running" || change.session.kind !== "timber";
	}

	async function closeTerminal(id: string): Promise<void> {
		const sleeping = state.savedChips.find(chip => chip.id === id);
		if (sleeping !== undefined) {
			// Nothing runs: it is forgotten at once, here and in the save at quit.
			if (state.settledChips.includes(id)) return;
			update(withoutSession(state, id));
			engine.dropSavedSession({ worktree: sleeping.worktree, index: sleeping.index }).catch(() => {
				// Then it comes back at the next launch.
			});
			return;
		}
		if (state.operations.some(operation => operation.kind === "close-terminal" && operation.session === id)) return;
		await track({ kind: "close-terminal", session: id }, async () => {
			try {
				await engine.closeTerminal(id);
			} catch {
				// The engine reports the session as gone when it is. Until then it stays, so it can be closed again.
				return;
			}
			update(withoutSession(state, id));
		});
	}

	function showSession(id: string, wake = true): void {
		const doc = docById(state, id);
		if (doc !== null) return showDoc(doc.kind === "file" ? doc.view.worktree : doc.diff.worktree, id);
		const session = state.terminals.find(candidate => candidate.id === id);
		const sleeping = session ? undefined : state.savedChips.find(chip => chip.id === id && !state.settledChips.includes(id));
		const worktree = session?.worktree ?? sleeping?.worktree;
		if (worktree === undefined) return;
		// A file or diff tab that showed gives way to the chip.
		const docs = chipOverDocs(worktree);
		if (state.shownSessions[worktree] === id) return docs.shownDocs ? update(docs) : undefined;
		update({ shownSessions: { ...state.shownSessions, [worktree]: id }, ...docs });
		// Showing a sleeping chip starts it, unless it was put to sleep or its worktree is snoozed (issue 533).
		if (sleeping && wake && !staysAsleep(state, sleeping)) void wakeChip(id);
	}

	/** What puts a worktree's chosen chip back on screen in place of a file or diff tab: nothing when none showed. */
	function chipOverDocs(worktreeId: string): Partial<Pick<AppState, "shownDocs">> {
		if (state.shownDocs[worktreeId] === undefined) return {};
		const { [worktreeId]: _shown, ...shownDocs } = state.shownDocs;
		return { shownDocs };
	}

	/** A file or diff tab shows in its worktree's panes, as a click on it or a key asks. A diff tab reads its diff. */
	function showDoc(worktreeId: string, id: string): void {
		if (state.shownDocs[worktreeId] !== id) update({ shownDocs: { ...state.shownDocs, [worktreeId]: id } });
		const diff = state.diffs[id];
		const view = state.changes;
		if (diff && view?.worktree === worktreeId && !(view.selected !== null && sameFileChange(view.selected, diff.file))) void selectChangedFile(diff.file);
	}

	/**
	 * The layout with a worktree's row in sight: its repository expanded, the
	 * groups around it unfolded, and its agent list open. Marks the layout
	 * touched when that opened anything; the caller saves it after its update.
	 */
	function layoutRevealing(selection: Selection): { layout: Layout; opened: boolean } {
		wantSidebarReveal(selection.worktree);
		const layout = revealRow(state.layout, {
			repository: selection.repository,
			groups: groupChainOf(state.repositoryGroups, selection.repository),
			agentList: agentListHolding(state, selection.repository, selection.worktree),
		});
		const opened = layout !== state.layout;
		if (opened) layoutTouched = true;
		return { layout, opened };
	}

	/** Select a worktree and bring its row into sight, as showing a session does: a review link opens on it (issue 676). */
	function revealWorktree(worktreeId: string): void {
		const selection = selectionFor(state.repositories, worktreeId);
		if (!selection) return;
		const { layout, opened } = layoutRevealing(selection);
		select(worktreeId);
		update({ layout });
		if (opened) void saveLayout("layout");
	}

	function revealSession(id: string): void {
		const session = state.terminals.find(candidate => candidate.id === id);
		const selection = session && selectionFor(state.repositories, session.worktree);
		if (!session || !selection) return;
		const { layout, opened } = layoutRevealing(selection);
		// Showing a session puts any issues board or arena's dashboard away, so the session is what shows.
		// One update, so the sidebar draws the selection and the opened layout together.
		update({ selection, main: null, tab: "workspace", shownSessions: { ...state.shownSessions, [session.worktree]: id }, ...chipOverDocs(session.worktree), layout });
		// After it shows: with several panes, only the shown session's terminal takes the keyboard, so asked before, another pane's would.
		wantTerminalFocus(session.worktree);
		if (opened) void saveLayout("layout");
	}

	function jumpToWaiting(): boolean {
		return jumpToNext(sessionsToVisit);
	}

	function jumpToWorking(): boolean {
		return jumpToNext(workingSessions);
	}

	/** Reveal the session after the one on screen in a list, or its first, as the jumps do. */
	function jumpToNext(list: (current: AppState) => readonly string[]): boolean {
		if (state.dialog !== null || state.quitRequest !== null || !timberReady(state)) return false;
		const next = nextWaitingSession(list(state), sessionShown(onScreen(state))?.id ?? null);
		if (next === null) return false;
		revealSession(next);
		return true;
	}

	function stepSession(id: string, step: 1 | -1): void {
		const worktree = state.terminals.find(candidate => candidate.id === id)?.worktree ?? state.savedChips.find(chip => chip.id === id)?.worktree;
		if (worktree === undefined) return;
		const siblings = chipsOf(state, worktree).map(chipId);
		const at = siblings.indexOf(id);
		const next = siblings[(at + step + siblings.length) % siblings.length];
		if (next !== undefined && next !== id) showSession(next);
	}

	async function renameTerminal(id: string, name: string): Promise<boolean> {
		try {
			const session = await engine.renameTerminal(id, name);
			if (!session || !state.terminals.some(candidate => candidate.id === id)) return false;
			update({ terminals: withTerminal(state.terminals, id, session) });
			return true;
		} catch {
			return false;
		}
	}

	// Sessions whose parts a pane draws. The engine hears at once about every other part, so it never waits on one.
	const watched = new Map<string, number>();

	function watchTerminal(id: string, draw: (draw: Draw, done: () => void) => void, sized?: (size: { cols: number; rows: number }) => void): () => void {
		const feed = createTerminalFeed();
		let watching = true;
		watched.set(id, (watched.get(id) ?? 0) + 1);
		const show = (next: Draw | null) => {
			if (!watching || next === null) return;
			if (next.data === "" && !next.reset) return engine.drawnTerminal(id, next.seq);
			draw(next, () => engine.drawnTerminal(id, next.seq));
		};
		const stop = engine.onTerminalOutput(part => {
			if (part.id === id) show(feed.receive(part));
		});
		engine.readTerminal(id).then(reading => {
			// The size comes first, so the screen is drawn at the size it was printed for.
			if (reading !== null && watching) sized?.({ cols: reading.cols, rows: reading.rows });
			show(feed.begin(reading));
		}, () => show(feed.begin(null)));
		return () => {
			if (!watching) return;
			watching = false;
			stop();
			const count = (watched.get(id) ?? 1) - 1;
			if (count > 0) watched.set(id, count);
			else watched.delete(id);
		};
	}

	/** Restart into the downloaded update. Never throws. */
	async function installUpdate(request: AppUpdateInstallRequest): Promise<AppUpdateInstallResult> {
		try {
			return await engine.installAppUpdate(request);
		} catch (error) {
			// When it worked the window is gone before this shows, so a lost answer seen here means the app is still open.
			return { outcome: "failed", message: `No answer came back from the update: ${messageOf(error)}. If the app is still open, quit it and start it again.` };
		}
	}

	function repositoryChanged(path: string): void {
		// Only a repository on screen can be refreshed. Reload everything to pick up a new one.
		if (state.repositories.some(repository => repository.path === path)) void reloadMerged(path);
		// What Git ignores may have changed with it, in folders the watch does not see.
		if (watchedTree !== null && state.fileTree.trees[watchedTree]?.repository === path) readShownFolders(watchedTree);
	}

	function worktreeFolderChanged(change: WorktreeFolderChange): void {
		const id = watchedTree;
		const tree = id === null ? undefined : state.fileTree.trees[id];
		if (id === null || tree?.worktree !== change.worktree) return;
		if (shownFolders(tree).includes(change.folder)) void readFolder(id, change.folder);
		// A file made, removed, or saved there may change its mark before the repository is read again.
		readFileMarks(id);
	}

	/** A session started, changed, or ended, once the first list of sessions answered. */
	function terminalChanged(change: TerminalChange): void {
		const stopped = timberSessionStopped(state.terminals, change);
		const sessionBefore = state.terminals.find(session => session.id === change.id);
		const promptBefore = sessionBefore?.prompt;
		fetchIfTurnEnded(sessionBefore, change.session);
		// A hook is checked again when a session of its agent starts, so Settings never shows an old answer.
		const isNew = change.session !== null && !state.terminals.some(session => session.id === change.id);
		if (isNew && change.session?.program !== undefined && hookedAgent(change.session.program) !== null) void loadStatusHooks();
		if (change.session) update({ terminals: withTerminal(state.terminals, change.id, change.session) });
		else update(withoutSession(state, change.id));
		settleSetupEnding(change);
		botSessionChanged(change.session ?? sessionBefore);
		// A new agent's prompt went, or could not: say so, since the person may be looking elsewhere.
		const prompt = change.session?.prompt;
		if (change.session === null) forgetReviewOf(change.id);
		if (prompt && promptBefore?.state === "pending" && prompt.state !== "pending") promptWent(change.id, change.session!, prompt);
		// What a Timber session such as setup or resolving a rebase changed shows in the repositories. Read them all again,
		// since how it ended does not say which ones it touched.
		if (stopped) void reloadAll("all");
	}

	/** An agent waiting for this setup session hears how it ended: its exit code, or null when it was closed or a signal stopped it. */
	function settleSetupEnding(change: TerminalChange): void {
		const waiting = setupEndings.get(change.id);
		// Setup that went on as a shell ended too (`endedSetup`, issue 885).
		const exit = change.session === null ? null : setupExitOf(change.session);
		if (waiting === undefined || exit === undefined) return;
		setupEndings.delete(change.id);
		for (const resolve of waiting) resolve(exit);
	}

	/** A session that ended takes the review it was given with it. */
	function forgetReviewOf(id: string): void {
		reviewsGiven.delete(id);
		reviewHeardEarly.delete(id);
		if (startingReview.size > 0) goneWhileStarting.add(id);
	}

	/** A new agent's prompt, `prompt`, went or could not. */
	function promptWent(id: string, session: TerminalSession, prompt: Exclude<PromptDelivery, { state: "pending" }>): void {
		// A new agent's review: settled here, or, while the answer that started it is on its way, once it comes.
		if (prompt.what === "review") {
			const given = reviewsGiven.get(id) ?? null;
			if (given !== null || !startingReview.has(session.worktree)) reviewSettled(session, given);
			else reviewHeardEarly.set(id, session.worktree);
		} else if (prompt.state === "sent") showToast(describePromptSent(null, session.name));
		else showToast(`The prompt was not sent: ${prompt.message}`, true);
	}

	function terminalOutput(part: TerminalOutput): void {
		if (!watched.has(part.id)) engine.drawnTerminal(part.id, part.seq);
		// A chip marks a session that printed while it was not on screen.
		if (part.data === "" || state.unseenSessions.includes(part.id) || sessionShown(onScreen(state))?.id === part.id) return;
		if (state.terminals.some(session => session.id === part.id)) update({ unseenSessions: [...state.unseenSessions, part.id] });
	}

	function appUpdateChanged(next: AppUpdateState): void {
		appUpdateChanges += 1;
		// Another version is on its way, so what Restart to update said about the last one is old.
		update(next.kind === "downloading" ? { appUpdate: next, appUpdateStep: { kind: "offer" } } : { appUpdate: next });
	}

	/** The fetch status of every repository, except those `heardFetches` heard of while the answer was on its way. */
	function readFetchStatuses(heardFetches: ReadonlySet<string>): void {
		engine.fetchStatuses().then(statuses => {
			const fetches = { ...state.fetches };
			for (const status of statuses) {
				if (!heardFetches.has(status.repository)) fetches[status.repository] = status;
			}
			update({ fetches });
		}, () => {
			// Nothing is known until the next fetch reports itself.
		});
	}

	/** The app's version and how it renders, and its update, unless one was heard meanwhile. */
	function readAppVersion(): void {
		engine.appInfo().then(info => update({ appVersion: info.version, rendering: info.rendering }), () => {
			// About says the version is not known.
		});
		const heardBefore = appUpdateChanges;
		engine.appUpdate().then(next => {
			if (appUpdateChanges === heardBefore) update({ appUpdate: next });
		}, () => {
			// Settings, About can look again.
		});
	}

	/** The sessions as first listed, with the changes heard meanwhile on top. */
	function settleListed(listed: readonly TerminalSession[], changes: readonly TerminalChange[]): void {
		let terminals = listed;
		let stopped = false;
		for (const change of changes) {
			// The list may already hold the session as it ended, so any ending heard meanwhile counts.
			const session = change.session ?? terminals.find(candidate => candidate.id === change.id);
			stopped ||= stopsTimberSession(session, change);
			terminals = withTerminal(terminals, change.id, change.session);
		}
		update({ terminals, unseenSessions: state.unseenSessions.filter(id => terminals.some(session => session.id === id)) });
		// A Timber session that stopped before the sessions were listed may have changed things after the repositories were read.
		if (stopped) void reloadAll("all");
		terminalsListed = true;
		restoreOnce();
	}

	function startBots(): BotRunner {
		return startBotRunner({
			schedule,
			now: Date.now,
			repositories: () => state.repositories.filter(repository => repository.available).map(repository => repository.path),
			timberReady: () => timberReady(state),
			readBots,
			checkBot: (repository, name, skip) => engine.checkBot(repository, name, skip),
			takeBot: (repository, name, key, options) => options === undefined ? engine.takeBot(repository, name, key) : engine.takeBot(repository, name, key, options),
			slackQueue: slackItems,
			skip: (repository, bot) => [...(state.bots[repository]?.skip[bot] ?? [])],
			running: botRunning,
			log: noteBot,
			items: addBotItems,
			taken: botTaken,
			failed(repository, bot, issue, take) {
				changeBots(repository, view => withSkippedKey(view, bot, issue.key));
				addBotItems(repository, [{ bot, key: issue.key, kind: "take-failed", detail: take.message, worktree: take.worktree?.path ?? null, url: issue.url }]);
				void slackItems.step(repository, bot, issue.key, { kind: "failed", reason: take.message });
				// The engine kept the skip list, and the worktree a failed take left: read them again.
				void readBotRecords(repository);
			},
			advance: (repository, bot) => botLifecycle.advance(repository, bot),
		});
	}

	/** Start a new agent with a review of a worktree, given the notes it holds, and show it. Why it did not start, or null. */
	async function openReviewAgent(listed: { repository: string; worktree: Worktree }, agent: string, given: PasteGiven, message: string, size: { cols: number; rows: number }): Promise<string | null> {
		let result: OpenTerminalResult;
		try {
			result = await engine.openTerminal({ repository: listed.repository, worktree: listed.worktree.path, ...size, agent, review: message });
		} catch (error) {
			return notHeard("back about the new agent", error, ". It may have started: look at the worktree's sessions before you send the review again.");
		}
		if (result.outcome !== "opened") return result.message;
		// A session closed meanwhile stays gone, and has nothing left to settle.
		if (goneWhileStarting.has(result.session.id)) return null;
		// A change heard meanwhile, such as the review being pasted, is newer than this answer.
		const known = state.terminals.find(candidate => candidate.id === result.session.id);
		reviewHeardEarly.delete(result.session.id);
		update({
			terminals: known ? state.terminals : withTerminal(state.terminals, result.session.id, result.session),
			unseenSessions: state.unseenSessions.filter(id => id !== result.session.id),
			...(state.dialog?.kind === given.dialog ? { dialog: null } : {}),
		});
		revealSession(result.session.id);
		const session = known ?? result.session;
		if (session.prompt?.state === "pending") {
			reviewsGiven.set(session.id, given);
			showToast((given.words ?? REVIEW_WORDS).started(session.name));
		} else {
			reviewSettled(session, given);
		}
		return null;
	}

	/** The answer that started a review agent in a worktree came, or was lost. */
	function reviewStartEnded(worktreeId: string, given: PasteGiven): void {
		startingReview.delete(worktreeId);
		if (startingReview.size === 0) goneWhileStarting.clear();
		// The answer was lost, but the agent was heard: settle what it did with the notes it was given.
		for (const [id, worktree] of reviewHeardEarly) {
			if (worktree !== worktreeId) continue;
			reviewHeardEarly.delete(id);
			const session = state.terminals.find(candidate => candidate.id === id);
			if (session) reviewSettled(session, given);
		}
	}

	/** The review dialogs this paste, start, or copy may close: the notes' or the decisions'. */
	function closeReviewDialog(notes: boolean): void {
		if (state.dialog?.kind === (notes ? "send-review" : "send-decisions")) update({ dialog: null });
	}

	/** Paste a review into an agent of its worktree. With `notes`, the worktree's notes go once pasted; decisions (issue 662) leave them alone. */
	async function pasteReview(worktreeId: string, sessionId: string, message: string, notes: boolean): Promise<PasteResult> {
		const session = state.terminals.find(candidate => candidate.id === sessionId);
		// Only an agent of the worktree the review is about gets it.
		if (!session || session.worktree !== worktreeId || session.kind !== "agent") return { outcome: "not-agent", message: "That session is not an agent of this worktree." };
		let result: PasteResult;
		try {
			result = await engine.pasteTerminal(sessionId, message);
		} catch (error) {
			// The paste may have gone through: say so, so the review is not pasted twice without a look.
			return { outcome: "gone", message: notHeard("back about the paste", error, ". It may have been pasted: look at the agent before you send it again.") };
		}
		if (result.outcome !== "pasted") return result;
		if (notes) changeNotes(worktreeId, []);
		closeReviewDialog(notes);
		showToast(describeReviewSent(session.name));
		revealSession(sessionId);
		return result;
	}

	/**
	 * The default agent (the one the repository names, or the first saved
	 * agent found, looked for again now) and the worktree to start it in with
	 * text to paste, or why none can start there now: a check made before
	 * anything else is done, such as a backup.
	 */
	async function newPasteAgent(worktreeId: string, instead?: string): Promise<{ listed: { repository: string; worktree: Worktree }; agent: AgentSetting } | string> {
		// Never a missing agent ahead of one that is there.
		if (state.preferences.agents.length > 0) await locateAgents();
		const listed = listedWorktree(worktreeId);
		if (listed === null) return "The worktree is no longer listed.";
		const pick = repositoryPick(state, listed.repository);
		const agent = defaultAgent(state.preferences.agents, state.agentLocations, pick);
		if (agent === null) return noNewReviewAgent(whyNoDefaultAgent(state.preferences.agents, state.agentLocations, pick), instead);
		if (isBeingRemoved(state, listed.repository, listed.worktree.path)) return BEING_REMOVED_REASON;
		if (startingReview.has(worktreeId) || state.operations.some(operation => operation.kind === "open-terminal" && operation.worktree === worktreeId)) {
			return "Another session is starting there. Send again in a moment.";
		}
		const waiting = reviewWaiting(state.terminals, worktreeId);
		if (waiting !== null) return reviewAlreadyWaiting(waiting.name);
		return { listed, agent };
	}

	/** Start a new agent found by `newPasteAgent` with text to paste once it is ready, settled as `given` says. */
	async function startPasteAgent(found: { listed: { repository: string; worktree: Worktree }; agent: AgentSetting }, given: PasteGiven, message: string, size: { cols: number; rows: number }): Promise<string | null> {
		let problem: string | null = null;
		startingReview.add(given.worktree);
		try {
			await track({ kind: "open-terminal", worktree: given.worktree, agent: found.agent.name }, async () => {
				problem = await openReviewAgent(found.listed, found.agent.name, given, message, size);
			});
		} finally {
			reviewStartEnded(given.worktree, given);
		}
		return problem;
	}

	/** Start the default agent with a review. With `notes`, the notes it holds go once it pasted them; decisions give it none, so none go. */
	async function startReviewAgentWith(worktreeId: string, message: string, size: { cols: number; rows: number }, withNotes: boolean): Promise<string | null> {
		const found = await newPasteAgent(worktreeId);
		if (typeof found === "string") return found;
		// The notes as they are now are the ones the message holds.
		const notes = withNotes ? state.reviews[worktreeId] ?? [] : [];
		return startPasteAgent(found, { worktree: worktreeId, notes, dialog: withNotes ? "send-review" : "send-decisions" }, message, size);
	}

	/** Where rebase conflicts go: a running agent of the worktree, or the new agent to start there. Why not, as text. */
	async function conflictsTarget(worktreeId: string, sessionId: string | null): Promise<ConflictsTarget | string> {
		if (sessionId === null) {
			const found = await newPasteAgent(worktreeId, CONFLICTS_SEND_TEXT.insteadOfNew);
			return typeof found === "string" ? found : { found };
		}
		const session = state.terminals.find(candidate => candidate.id === sessionId);
		if (!session || session.worktree !== worktreeId || session.kind !== "agent") return "That session is not an agent of this worktree.";
		return { session };
	}

	/** Timber's backup of the paused rebase, listed again after, whatever came of it. */
	async function backUpPausedRebase(repository: string, worktree: string): Promise<BackupCreateResult> {
		let made: BackupCreateResult;
		try {
			made = await engine.backupPausedRebase({ repository, worktree });
		} catch (error) {
			made = { outcome: "failed", ran: true, failure: notHeardFailure("whether the backup was made", error, ". Look at Settings, Backups before you send again.") };
		}
		void refreshBackups(repository);
		if (made.outcome === "created" && made.warning !== null) showToast(describeBackupWarning(made.id), true);
		return made;
	}

	/** Paste the conflicts into a running agent, with no Enter. Why not, or null once pasted. */
	async function pasteConflicts(session: TerminalSession, message: string, backup: string): Promise<string | null> {
		let result: PasteResult;
		try {
			result = await engine.pasteTerminal(session.id, message);
		} catch (error) {
			return notHeard("back about the paste", error, `. It may have been pasted: look at the agent before you send it again. ${describeBackupMade(backup)}`);
		}
		if (result.outcome !== "pasted") return `${result.message} ${describeBackupMade(backup)}`;
		if (state.dialog?.kind === "send-rebase-conflicts") update({ dialog: null });
		showToast(conflictsWords(backup).sent(session.name));
		revealSession(session.id);
		return null;
	}

	/**
	 * Send a paused rebase's conflicts to an agent (issue 779): check the
	 * target, back the worktree up with Timber, read the backups again, and
	 * only once the backup is made, paste the prompt into the agent picked or
	 * start the default agent with it. `backup` is a backup made by an earlier
	 * try from the same dialog, so a retry makes no second one. Never throws.
	 */
	async function sendRebaseConflicts(request: RebaseConflictsSend): Promise<RebaseConflictsSent> {
		const { worktree: worktreeId, message } = request;
		let backup = request.backup;
		const why = (problem: string): RebaseConflictsSent => ({ problem, failure: null, backup });
		const unpastable = pasteProblem(message);
		if (unpastable !== null) return why(unpastable);
		const target = await conflictsTarget(worktreeId, request.session);
		if (typeof target === "string") return why(target);
		const listed = listedWorktree(worktreeId);
		if (listed === null) return why("The worktree is no longer listed.");
		if (backup === null) {
			const made = await backUpPausedRebase(listed.repository, listed.worktree.path);
			if (made.outcome !== "created") return { problem: backupNotMade(made), failure: made.failure, backup: null };
			backup = made.id;
		}
		if ("session" in target) {
			const problem = await pasteConflicts(target.session, message, backup);
			return problem === null ? { problem: null, failure: null, backup } : why(problem);
		}
		const given: PasteGiven = { worktree: worktreeId, notes: [], dialog: "send-rebase-conflicts", words: conflictsWords(backup) };
		const problem = await startPasteAgent(target.found, given, message, request.size);
		return problem === null ? { problem: null, failure: null, backup } : why(`${problem} ${describeBackupMade(backup)}`);
	}

	async function copyReviewText(message: string): Promise<boolean> {
		try {
			await engine.writeClipboard(message);
		} catch {
			return false;
		}
		update({ dialog: state.dialog?.kind === "send-review" || state.dialog?.kind === "send-decisions" ? null : state.dialog });
		showToast(REVIEW_COPIED);
		return true;
	}

	/**
	 * Open a review finding's `path:line` in the worktree's diff tab, compared
	 * with the base as the review is, with its lines marked and in view. A
	 * finding with no line opens the file. The path is someone else's text:
	 * only a file the comparison lists opens. Why not, or null.
	 */
	async function openReviewLine(worktreeId: string, path: string, line: number | null, endLine: number | null): Promise<string | null> {
		const listed = listedWorktree(worktreeId);
		if (listed === null) return "The worktree is no longer listed.";
		if (state.changes?.worktree !== worktreeId) await readChanges(listed.repository, worktreeId);
		const view = state.changes;
		const unread = "The branch's changes could not be read. Try again once they show in the Changes view.";
		if (view?.worktree !== worktreeId) return unread;
		if (view.compared !== "base") {
			if (view.base !== null && !view.base.usable) return "The review is of the branch against its base, which cannot be used now.";
			await compareChanges("base");
		}
		const now = state.changes;
		if (now?.worktree !== worktreeId || now.compared !== "base" || now.files === null) return unread;
		const file = now.files.find(candidate => candidate.path === path && candidate.area !== "untracked");
		if (!file) return `${path} is not among the branch's changes against its base.`;
		update({ lineInView: line === null ? null : { worktree: worktreeId, path, from: line, to: Math.max(line, endLine ?? line) } });
		await selectChangedFile(file);
		return null;
	}

	function showTab(tab: WorkspaceTab): void {
		// A worktree's tab is asked for, so the worktree shows in place of any issues board or arena's dashboard.
		if (tab === "review" && (state.selection === null || state.reviewTabs[state.selection.worktree]?.record?.round == null)) return;
		if (tab !== state.tab || state.main !== null) update({ tab, main: null });
		// The Workspace tab shows the chosen chip, which starts if it sleeps.
		wakeShown(selectedId());
	}

	function openDialog(request: DialogRequest): void {
		// Neither Done, Rebase, Set base, a sync action, nor Set up with Timber starts on a worktree that Timber is removing.
		if (offWhileRemoving(request) && removingId(request.repository, request.worktree)) return;
		if (request.kind === "sync-action" && request.action === "pull" && request.ended === undefined) {
			const worktree = worktreeOf(request.repository, request.worktree);
			if (worktree && syncOptionsOf(state, request.repository, worktree.path).pulling) return;
			if (worktree && !confirmsPull(state.preferences.pull, request.repository) && pullWithoutAsking(request, worktree)) return;
		}
		// "Open review link" with no link starts with one that arrived while another dialog showed.
		if (request.kind === "open-review-link" && request.link === undefined) {
			const waiting = reviewLinks.takeWaiting();
			if (waiting !== null) return update({ dialog: { kind: "open-review-link", link: waiting } });
		}
		update({ dialog: request });
	}

	return {
		showTab,
		openDialog,
		getState: () => state,
		subscribe(listener) {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		start() {
			let heard: TerminalChange[] | null = [];
			const stops = [
				// The main checkout's chops file changed: list them again, if they are on screen.
				engine.onChopsChanged(repository => {
					if (state.chops?.repository === repository) void readChops(repository);
				}),
				engine.onRepositoryChanged(repositoryChanged),
				// A folder the file explorer shows changed: read it again, if it still shows.
				engine.onWorktreeFolderChanged(worktreeFolderChanged),
				engine.onTerminalChanged(change => {
					// Until the first list answers, changes wait, and are applied on top of it.
					if (heard !== null) return void heard.push(change);
					terminalChanged(change);
				}),
				engine.onTerminalOutput(terminalOutput),
				engine.onQuitRequested(request => update({ quitRequest: request })),
				engine.onSessionsSlept(sessionsSlept),
				engine.onSavedSessionsHandedOver(savedSessionsHandedOver),
				engine.onShowSession(id => revealSession(id)),
				engine.onReviewLinkArrived(() => void reviewLinks.arrived()),
				// What a Slack bot did goes in its log: who called it or was refused, and its replies. Never a message's text.
				engine.onSlackActivity(activity => noteBot(activity.repository, activity.bot, describeSlackActivity(activity))),
				engine.onWorktreeHandedOff(handoff => void takeHandoff(handoff)),
				// A newer Timber release came out: ask for the status again, so the banner shows.
				engine.onTimberChanged(() => void findTimber(() => engine.timberStatus())),
				engine.onAppUpdateChanged(appUpdateChanged),
				// A Slack message called an issue-mode bot: make its issue and take it (issue 673).
				engine.onSlackCall(call => void slackItems.called(call)),
				engine.onFetchChanged(status => {
					heardFetches.add(status.repository);
					showFetch(status);
				}),
				// Tags and header colors live in the settings file, which a phone changes too (issue 867): take them from the event at once,
				// and drop a read asked for before it. The list, the groups, the order, and the saved tags are only ever changed by this window,
				// which already shows what it changed, so the event leaves those alone.
				engine.onSidebarChanged(({ sidebarTags }) => {
					tagAnswers++;
					update({ sidebarTags });
				}),
				// A phone created a pull request or pushed: read that repository's pull requests again, as after this window's own.
				engine.onPullRequestsChanged(repository => void refreshPullRequests(repository)),
			];
			// What was heard while the first answer was on its way is newer than it.
			const heardFetches = new Set<string>();
			readFetchStatuses(heardFetches);
			void loadLayout();
			void loadPreferences();
			void locateAgents();
			void loadAgentUsage();
			void findTimber(() => engine.timberStatus());
			readAppVersion();
			// Sessions outlive the window, for example when it reloads. Changes heard meanwhile are newer than this answer.
			const settle = (listed: readonly TerminalSession[]) => {
				const changes = heard ?? [];
				heard = null;
				settleListed(listed, changes);
			};
			engine.listTerminals().then(settle, () => settle(state.terminals));
			attending = true;
			// The selection may have come before the store ran.
			prefetchSuggestionsSettled();
			attend();
			// Bots run while the app is open, also hidden; each list read, by the runner or the Bots view, starts or stops them.
			botRunner = startBots();
			fetchTriggersOn = true;
			let stopSuggestions = () => {};
			const readSuggestions = () => {
				prefetchSuggestions();
				stopSuggestions = schedule(readSuggestions, SUGGESTION_REFRESH_MS);
			};
			stopSuggestions = schedule(readSuggestions, SUGGESTION_REFRESH_MS);
			// A file tab shown in another pane, or no longer, is checked on disk, or no longer (issue 746).
			// The panes changed, as when a chip shows in a pane: the files in sight are checked, and a diff in sight is read. After the change, not inside it.
			const stopPanes = subscribeLayouts(() => queueMicrotask(() => {
				fileViewer.follow();
				readSeenDiff();
			}));
			return () => {
				stopPanes();
				stopSuggestions();
				stopSettling?.();
				attending = false;
				fetchTriggersOn = false;
				botRunner?.stop();
				botRunner = null;
				for (const stop of stops) stop();
				fileViewer.stop();
			};
		},
		windowChanged(next) {
			if (next.visible === windowState.visible && next.focused === windowState.focused) return;
			// The focus back asks for plan limits when the last ask is 5 minutes old.
			if (next.focused && !windowState.focused) void loadAgentUsage(USAGE_FLOOR_MILLISECONDS);
			windowState = { visible: next.visible, focused: next.focused };
			// Through `update`, which tells the engine and repaints: the focus coming back may make a status seen.
			update({});
		},
		retryTimber: () => findTimber(() => engine.recheckTimber()),
		refresh,
		reloadRepository: path => reloadOne(path),
		fetchNow,
		addRepository,
		removeRepository,
		moveRepository,
		createGroup,
		renameGroup: (id, name) => changeGroups(() => engine.renameRepositoryGroup(id, name), null),
		deleteGroup,
		setSidebarIcon,
		setPortAddress,
		setWorktreeTag,
		setHeaderColor,
		readRemoteIconSource: path => engine.readRemoteIconSource(path).catch(() => null),
		moveGroup,
		stepGroup,
		placeRepository,
		stepRepository,
		moveWorktree,
		stepWorktree,
		toggleRepositoryGroup(id) {
			changeLayout(toggleGroupCollapsed(state.layout, id));
			void saveLayout("layout");
		},
		toggleAgentList(worktree) {
			changeLayout(toggleAgentList(state.layout, worktree));
			void saveLayout("layout");
		},
		clearGroupNameProblem() {
			if (state.groupNameProblem) update({ groupNameProblem: null });
		},
		dismissNotice() {
			if (state.notice) update({ notice: null });
		},
		select,
		showReview,
		showArena(repository, arena) {
			if (!state.repositories.some(candidate => candidate.path === repository)) return;
			if (state.main?.kind !== "arena" || state.main.repository !== repository || state.main.arena !== arena) update({ main: { kind: "arena", repository, arena } });
		},
		openBoard(repository) {
			if (!state.repositories.some(candidate => candidate.path === repository)) return;
			if (state.main?.kind !== "board" || state.main.repository !== repository) update({ main: { kind: "board", repository } });
			void refreshBoard(repository);
		},
		refreshBoard,
		openIssueDetails: detailsOnBoard,
		closeIssueDetails(repository) {
			if (boardOf(repository).details !== null) changeBoard(repository, board => ({ ...board, details: null }));
		},
		postIssueComment,
		readIssuePeople: peopleOnBoard,
		assignIssue,
		changeIssueField,
		createBoardIssue,
		prepareMove,
		refuseMove: (repository: string, why: string) => changeBoard(repository, board => withMoveRefused(board, why)),
		moveIssue,
		async pickBoardList(repository, list) {
			const shown = boardNow(repository).list;
			const layout = chooseIssueList(state.layout, repository, list);
			if (layout !== state.layout) {
				changeLayout(layout);
				void saveLayout("layout");
			}
			const view = boardNow(repository);
			if (view.tracker !== null && view.list === list) await listOnBoard(repository, view.tracker, list, shown !== list ? shown : null, viewFilters(view));
		},
		async pickBoardTracker(repository, tracker) {
			changeBoard(repository, board => ({ ...board, picked: tracker }));
			await readBoardLists(repository);
		},
		pickBoardView(repository, view) {
			const layout = chooseIssueView(state.layout, repository, view);
			if (layout === state.layout) return;
			changeLayout(layout);
			void saveLayout("layout");
		},
		async setQuickFilters(repository, filters) {
			const layout = chooseQuickFilters(state.layout, repository, filters);
			if (layout === state.layout) return;
			changeLayout(layout);
			void saveLayout("layout");
			await labelOnBoard(repository);
		},
		async pickBoardMilestone(repository, milestone) {
			const layout = chooseIssueMilestone(state.layout, repository, milestone);
			if (layout !== state.layout) {
				changeLayout(layout);
				void saveLayout("layout");
			}
			if (boardOf(repository).goneMilestone !== null) changeBoard(repository, board => ({ ...board, goneMilestone: null }));
			const view = boardNow(repository);
			if (view.tracker !== null && view.list !== null) await listOnBoard(repository, view.tracker, view.list, null, viewFilters(view));
		},
		async toggleBoardFilter(repository, filter) {
			const filters = toggledFilters(boardOf(repository), state.layout.issueFilters[repository] ?? [], filter);
			if (filters === null) return;
			const layout = chooseIssueFilters(state.layout, repository, filters);
			if (layout !== state.layout) {
				changeLayout(layout);
				void saveLayout("layout");
			}
			await readTicked(repository);
		},
		async toggleSavedFilter(repository, filter) {
			const filters = toggledSavedFilters(state.layout.savedIssueFilters[repository] ?? [], filter);
			if (filters === null) return;
			const layout = chooseSavedIssueFilters(state.layout, repository, filters);
			if (layout !== state.layout) {
				changeLayout(layout);
				void saveLayout("layout");
			}
			await readTicked(repository);
		},
		showToast,
		dismissToast,
		newWorktree: (request, tag, options) => runWorktreeCommand(request.repository, () => engine.newWorktree(request), tag, options?.stay === true),
		openWorktree: (request, tag) => runWorktreeCommand(request.repository, () => engine.openWorktree(request), tag),
		async listBranches(repository) {
			try {
				return await engine.listBranches(repository);
			} catch {
				return null;
			}
		},
		listWorkflows,
		async readWorkflowList(repository) {
			const ticket = (workflowListTickets.get(repository) ?? 0) + 1;
			workflowListTickets.set(repository, ticket);
			const list = await listWorkflows(repository);
			if (workflowListTickets.get(repository) === ticket) update({ workflowLists: { ...state.workflowLists, [repository]: list } });
		},
		readIssueTrackers: repository => suggestionCache.readTrackers(repository),
		keptIssueTrackers: repository => suggestionCache.keptTrackers(repository),
		keptSuggestionList: request => suggestionCache.keptList(request),
		readSuggestionList: request => suggestionCache.readList(request),
		listIssues,
		async searchIssues(request) {
			try {
				return await engine.searchIssues(request);
			} catch (error) {
				return { ok: false, unsupported: false, message: unheard("the issue search", error) };
			}
		},
		toggleGroup(repository) {
			changeLayout(toggleCollapsed(state.layout, repository));
			void saveLayout("layout");
		},
		resizeSidebar(width) {
			const sidebarWidth = clampSidebarWidth(width);
			if (sidebarWidth !== state.layout.sidebarWidth) changeLayout({ ...state.layout, sidebarWidth });
		},
		toggleChopsPanel: () => toggleSidePanel("chops"),
		toggleSidePanel,
		switchSidePanel(view) {
			if (!canToggleSidePanel(state, view) || !sidePanelShown(state) || sidePanelView(state) === view) return false;
			changeLayout({ ...state.layout, sidePanel: view });
			void saveLayout("layout");
			return true;
		},
		setFolderOpen(worktreeId, folder, open) {
			const tree = state.fileTree.trees[worktreeId];
			if (!tree) return;
			const next = withFolder(tree, folder, open);
			if (next === tree) return;
			changeTree(worktreeId, next);
			if (open) void readFolder(worktreeId, folder);
		},
		closeAllFolders(worktreeId) {
			const tree = state.fileTree.trees[worktreeId];
			if (!tree) return;
			const next = withAllClosed(tree);
			if (next !== tree) changeTree(worktreeId, next);
		},
		readFoldersAgain: readShownFolders,
		createFile,
		showSidePanel(view) {
			if (!canToggleSidePanel(state, view)) return false;
			if (sidePanelShown(state) && sidePanelView(state) === view) return true;
			changeLayout({ ...state.layout, chopsOpen: true, sidePanel: view });
			void saveLayout("layout");
			return true;
		},
		hideChopsPanel() {
			if (!state.layout.chopsOpen) return;
			changeLayout({ ...state.layout, chopsOpen: false });
			void saveLayout("layout");
		},
		resizeChopsPanel(width) {
			const chopsWidth = clampChopsWidth(width);
			if (chopsWidth !== state.layout.chopsWidth) changeLayout({ ...state.layout, chopsWidth });
		},
		saveLayout: () => saveLayout("layout"),
		dismissLayoutProblem() {
			if (state.layoutProblem) update({ layoutProblem: null });
		},
		savePreferences,
		setPlanLimitsColors,
		locateAgents,
		loadAgentSignIns,
		loadAgentUsage,
		refreshAgentUsage: name => loadAgentUsage(0, name === undefined ? { fresh: true } : { fresh: true, name }),
		useUsageReset,
		loadAgentUsageKeys,
		setAgentUsageKey,
		loadStatusHooks,
		loadAgentSkill,
		changeAgentSkill,
		installStatusHook: request => changeStatusHook(request, "install"),
		removeStatusHook: request => changeStatusHook(request, "remove"),
		saveChopOrder,
		arrangeSidePanel,
		resetSidePanelOrder,
		noteChopRenames(renames) {
			update({ chopRenaming: renames.length === 0 ? null : { renames, list: state.chops?.list ?? null } });
		},
		changeZoom,
		openInEditor,
		dismissEditorProblem() {
			if (state.editorProblem) update({ editorProblem: null });
		},
		closeDiff,
		stepChangedFile,
		toggleViewed,
		setChangesFilter,
		setCommitMessage,
		commitStaged,
		generateCommitMessage,
		generatePullRequestText,
		stopGenerating(worktreeId, kind) {
			const run = state.generations[worktreeId]?.[kind];
			if (run?.running) stopRun(run.id);
		},
		fillHeld(worktreeId, kind) {
			const held = state.generations[worktreeId]?.[kind]?.held;
			if (held) fillGenerated(worktreeId, kind, held);
		},
		dropGenerated(worktreeId, kind) {
			if (state.generations[worktreeId]?.[kind]?.running !== true) changeGeneration(worktreeId, kind, null);
		},
		writePullRequest,
		stopRun,
		openFile,
		jumpedInFile: editorJumps.jumped,
		goBack: editorJumps.goBack,
		findDefinitionElsewhere: editorJumps.findDefinitionElsewhere,
		loadFromDisk,
		closeFile,
		showFileAs: (worktreeId, mode) => fileViewer.change(worktreeId, mode === "rendered" ? { mode, goTo: null } : { mode }),
		wentTo: (worktreeId, goTo) => {
			if (state.files[worktreeId]?.goTo === goTo) fileViewer.change(worktreeId, { goTo: null });
		},
		editFile,
		changeDraft,
		keepTab,
		saveFile: (worktreeId, options) => fileViewer.save(worktreeId, options),
		toggleTask: (worktreeId, task, done) => fileViewer.toggleTask(worktreeId, task, done),
		discardEdits: worktreeId => fileViewer.discardEdits(worktreeId),
		fileEditMemory: (id, path) => fileViewer.editMemory(id, path),
		answerUnsavedFile,
		readChanges,
		readChops,
		async readBots(repository) {
			await readBots(repository);
		},
		async turnBotOn(repository, name) {
			const bot = listedBot(state.bots[repository]?.list ?? null, name);
			if (bot?.approval === "approved") await saveBotEnabled(repository, name, true);
			else await showBotApproval(repository, name);
		},
		askBotApproval: (repository, name) => showBotApproval(repository, name),
		async approveAndTurnOnBot(repository, bot) {
			let result: BotSettingResult;
			try {
				result = await engine.approveBot(repository, bot.name, bot.digest, bot.workflowDigest);
				if (result.ok) result = await engine.setBotEnabled(repository, bot.name, true);
			} catch (error) {
				result = { ok: false, message: notHeard(`back about approving ${bot.name}`, error, ". Read the bots again to see how it stands.") };
			}
			if (result.ok && state.dialog?.kind === "approve-bot") update({ dialog: null });
			const now = listedBot(await readBots(repository), bot.name);
			if (!result.ok) return result;
			// The file or its workflow settings changed while the dialog was open: what was approved is not what is there now.
			return { ok: true, changed: now === null || now.digest !== bot.digest || now.workflowDigest !== bot.workflowDigest };
		},
		async turnBotOff(repository, name) {
			await saveBotEnabled(repository, name, false);
		},
		async createBot(repository, template, name) {
			let result: BotNewResult;
			try {
				result = await engine.newBot(repository, template, name);
			} catch (error) {
				result = { ok: false, message: notHeard(`back about the new bot ${name}`, error, ". Read the bots again to see whether it was written.") };
			}
			if (!result.ok) return result;
			if (state.dialog?.kind === "new-bot") update({ dialog: null });
			await readBots(repository);
			openBotPath(repository, result.path);
			return result;
		},
		openBotFile(repository, name) {
			const bot = listedBot(state.bots[repository]?.list ?? null, name);
			if (bot === null) showToast(`No bot called ${name} is listed for this repository now.`, true);
			else openBotPath(repository, bot.path);
		},
		retryBotKey(repository, bot, key) {
			changeBots(repository, view => withoutSkippedKey(view, bot, key));
			// An issue a Slack call made matches no check, so its take is asked for again here, and its thread hears how it went.
			slackItems.retry(repository, bot, key);
			// The engine keeps the skip list, so a restart does not bring the key back.
			void engine.retryBotKey(repository, bot, key).then(result => {
				if (!result.ok) showToast(result.message, true);
			}, error => showToast(notHeard(`back about retrying ${key}`, error, "."), true));
		},
		dismissBotItem(repository, bot, key) {
			changeBots(repository, view => withoutBotItem(view, bot, key));
			slackItems.dismiss(repository, bot, key);
		},
		async startBotItem(repository, item, _size) {
			const listed = state.repositories.find(candidate => candidate.path === repository);
			const worktree = item.worktree === null ? undefined : listed?.worktrees.find(candidate => candidate.path === item.worktree);
			if (!listed || !worktree) {
				showToast(`The worktree of ${item.key} is not listed now, so no agent started.`, true);
				return;
			}
			const bot = listedBot(state.bots[repository]?.list ?? null, item.bot);
			if (bot?.settings == null) {
				showToast(`${item.bot} is not a valid bot listed for this repository now, so no agent started.`, true);
				return;
			}
			// The person asked for it: the worktree shows. The agent and its prompt are the main process's to find.
			const selection = selectionFor(state.repositories, worktree.id);
			if (selection) update({ selection, main: null, tab: "workspace" });
			const started = await startBotAgentIn(repository, worktree.path, bot.settings.agent);
			if (!started.ok) {
				showToast(started.message, true);
				return;
			}
			// Put away only once an agent started: a refusal leaves the item to try again.
			changeBots(repository, view => withoutBotItem(view, item.bot, item.key));
			noteBot(repository, item.bot, `Started the agent for ${item.key}.`);
			// A start or pr bot's Slack thread hears it; a stage bot's item was let go once its worktree was ready.
			void slackItems.step(repository, item.bot, item.key, { kind: "started" });
			void readBotRecords(repository);
		},
		readSlackStates,
		async startSlackConnect(repository, bot, config) {
			let result: SlackConnectStartResult;
			try {
				result = await engine.slackConnectStart(repository, bot, config);
			} catch (error) {
				result = { outcome: "failed", message: notHeard(`back from Slack about ${bot}`, error, ". Try again.") };
			}
			await readSlackStates(repository);
			return result;
		},
		async finishSlackConnect(repository, bot, botToken, appToken) {
			let result: SlackConnectFinishResult;
			try {
				result = await engine.slackConnectFinish(repository, bot, botToken, appToken);
			} catch (error) {
				result = { outcome: "failed", message: notHeard(`back from Slack about ${bot}`, error, ". Read the bots again to see how it stands.") };
			}
			// The file names the app now, so its digest changed: the row, the runner, and the Slack state all read the new list.
			if (result.outcome === "connected") await readBots(repository);
			else await readSlackStates(repository);
			return result;
		},
		async disconnectSlack(repository, bot) {
			try {
				const result = await engine.slackDisconnect(repository, bot);
				if (result.outcome === "failed") showToast(`${bot} was not disconnected from Slack: ${result.message}`, true);
				else showToast(`${bot} is disconnected from Slack on this machine. Its Slack app stays; delete it in Slack if it is no longer wanted.`);
			} catch (error) {
				showToast(notHeard(`back about disconnecting ${bot} from Slack`, error), true);
			}
			await readBots(repository);
		},
		async readSlackMembers(repository, bot) {
			try {
				return await engine.slackMembers(repository, bot);
			} catch (error) {
				return { outcome: "failed", message: notHeard(`the people of ${bot}'s Slack workspace`, error, ". Try again.") };
			}
		},
		async addSlackCallers(repository, bot, members) {
			let result: SlackAddCallersResult;
			try {
				result = await engine.slackAddCallers(repository, bot, members);
			} catch (error) {
				result = { outcome: "failed", message: notHeard(`back about ${bot}'s callers`, error, ". Read the bots again to see whether they were added.") };
			}
			if (result.outcome === "added") await readBots(repository);
			return result;
		},
		noteBotLog: (repository, bot, text) => changeBots(repository, view => withBotLog(view, bot, { at: Date.now(), text })),
		skipBotKey: (repository, bot, key) => changeBots(repository, view => withSkippedKey(view, bot, key)),
		addBotItem: (repository, item) => changeBots(repository, view => withBotItem(view, item)),
		runChop,
		insertChop,
		readPorts,
		selectChangedFile: (file, sticky) => selectChangedFile(file, sticky),
		writeIndex,
		discardFiles,
		takeKeyboard: changesView.takeKeyboard,
		compareChanges,
		chooseDiffLayout,
		...reviewComments,
		addReviewNote(worktreeId, note) {
			const text = normalizeNoteText(note.text);
			const problem = noteProblem(text);
			if (problem !== null) return problem;
			if (note.lines.length === 0) return "Choose the lines the note is on.";
			const kept: ReviewNote = { ...note, text, lines: note.lines.map(line => ({ ...line })), id: `note-${++lastNote}`, outdated: false };
			changeNotes(worktreeId, [...(state.reviews[worktreeId] ?? []), kept]);
			return null;
		},
		editReviewNote(worktreeId, id, edited) {
			const notes = state.reviews[worktreeId] ?? [];
			if (!notes.some(note => note.id === id)) return "The note is gone.";
			const text = normalizeNoteText(edited);
			const problem = noteProblem(text);
			if (problem !== null) return problem;
			changeNotes(worktreeId, notes.map(note => note.id === id ? { ...note, text } : note));
			return null;
		},
		deleteReviewNote(worktreeId, id) {
			const notes = state.reviews[worktreeId];
			if (notes?.some(note => note.id === id)) changeNotes(worktreeId, notes.filter(note => note.id !== id));
		},
		discardReview(worktreeId) {
			if (state.reviews[worktreeId]) changeNotes(worktreeId, []);
		},
		showReviewNote,
		reviewNoteShown() {
			if (state.noteInView) update({ noteInView: null });
		},
		prepareReview,
		sendReview: (worktreeId, sessionId, message) => pasteReview(worktreeId, sessionId, message, true),
		sendDecisions: (worktreeId, sessionId, message) => pasteReview(worktreeId, sessionId, message, false),
		startReviewAgent: (worktreeId, message, size) => startReviewAgentWith(worktreeId, message, size, true),
		startDecisionsAgent: (worktreeId, message, size) => startReviewAgentWith(worktreeId, message, size, false),
		copyReview: message => copyReviewText(message),
		copyDecisions: message => copyReviewText(message),
		copyReviewLink: worktreeId => reviewLinks.copy(worktreeId),
		resolveReviewLink: text => reviewLinks.resolve(text),
		openReviewLink: (place, text) => reviewLinks.open(place, text),
		lookReview(repository, worktreeId) {
			const worktree = worktreeOf(repository, worktreeId);
			if (!worktree || !timberReady(state)) return;
			void reviewTabs.look(repository, worktreeId, worktree.path, worktree.branch, state.preferences.fetch.background).then(() => catchUpReview());
		},
		syncReview: worktreeId => reviewTabs.sync(worktreeId),
		decideReview: (worktreeId, decision) => reviewTabs.decide(worktreeId, decision),
		retryReviewDecision: (worktreeId, slug) => reviewTabs.retry(worktreeId, slug),
		showReviewRound: (worktreeId, round) => reviewTabs.showRound(worktreeId, round),
		readReviewShot: (worktreeId, name) => reviewTabs.readShot(worktreeId, name),
		openReviewLine,
		reviewLineShown() {
			if (state.lineInView) update({ lineInView: null });
		},
		async readTimberSettings(request) {
			try {
				return await engine.readTimberSettings(request);
			} catch (error) {
				return { outcome: "failed", failure: notHeardFailure("back", error) };
			}
		},
		async saveTimberSettings(request) {
			let result: TimberSettingsSaveResult;
			try {
				result = await engine.saveTimberSettings(request);
			} catch (error) {
				return { outcome: "failed", failure: notHeardFailure("back, so whether the settings were saved is unknown", error, ". Read them again before saving.") };
			}
			if (result.outcome === "saved") await readAgainAfterTimberSave(request, result.credentials);
			return result;
		},
		async checkTimberConnection(request) {
			try {
				return await engine.checkTimberConnection(request);
			} catch (error) {
				return { outcome: "failed", failure: notHeardFailure("back", error) };
			}
		},
		closeDialog() {
			// Send to agent and the Settings its link opened give the paused Rebase dialog back (issue 779).
			if (state.dialog) update({ dialog: dialogBack(state.dialog) });
		},
		openPalette,
		closePalette,
		togglePalette() {
			if (state.dialog?.kind === "palette") closePalette();
			else openPalette();
		},
		toggleRunChop() {
			if (state.dialog?.kind === "run-chop") update({ dialog: null });
			else if (state.dialog === null && state.quitRequest === null && chopsEnabled(state)) update({ dialog: { kind: "run-chop" } });
		},
		toggleQuickOpen() {
			if (state.dialog?.kind === "quick-open") update({ dialog: null });
			else if (state.dialog === null && state.quitRequest === null && state.selection !== null && quickOpenBlockedReason(state) === null) {
				update({ dialog: { kind: "quick-open", worktree: state.selection.worktree } });
			}
		},
		listWorktreeFiles: worktreeId => listFilesOf(worktreeId, quickOpenShowsIgnored(state)),
		toggleSearchFiles,
		searchWorktreeText,
		blameLine,
		stopWorktreeTextSearch() {
			try {
				engine.stopWorktreeTextSearch();
			} catch {
				// Not heard: the search still stops at its time limit, and its answer is dropped.
			}
		},
		openTerminalPath,
		previewDone,
		applyDone,
		removeWorktree,
		cleanUpMerged,
		dismissRemoval,
		async openTerminal(request) {
			await openTerminal(request);
		},
		startSessionsIn,
		readSetupWait,
		rebaseWorktree,
		runSyncAction,
		setWorktreeBase,
		startPullRequestForm,
		editPullRequestForm,
		createPullRequest,
		dismissReviewerFailures,
		restoreBackup,
		listArenaPresets,
		listArenaTools,
		listArenaModels,
		inspectArena,
		newArena,
		pickArena,
		startAttemptAgent,
		deleteBackup,
		listReviews,
		deleteReview,
		openTerminalIn,
		copyWorktreePath,
		showInFileManager,
		resolveRebaseConflicts,
		sendRebaseConflicts,
		showSession,
		startSavedChip: wakeChip,
		checkSleepable,
		sleepSession,
		snoozeWorktree,
		wakeWorktree,
		revealSession,
		jumpToWaiting,
		jumpToWorking,
		stepSession,
		renameTerminal,
		closeTerminal,
		watchTerminal,
		writeTerminal: (id, data) => engine.writeTerminal(id, data),
		resizeTerminal: (id, cols, rows) => engine.resizeTerminal(id, cols, rows),
		async copyText(text) {
			try {
				await engine.writeClipboard(text);
			} catch {
				// Nothing was copied. The selection is still there to try again.
			}
		},
		async pasteText() {
			try {
				return await engine.readClipboard();
			} catch {
				return null;
			}
		},
		async openLink(url) {
			try {
				await engine.openLink(url);
			} catch {
				// The link stays in the terminal, to copy instead.
			}
		},
		dismissTerminalProblem() {
			if (state.terminalProblem) update({ terminalProblem: null });
		},
		dismissSetup(repository) {
			changeLayout(dismissSetup(state.layout, repository));
			void saveLayout("layout");
		},
		async exportTheme(theme) {
			try {
				return await engine.exportTheme(theme);
			} catch (error) {
				return { outcome: "failed", message: messageOf(error) };
			}
		},
		async importTheme() {
			try {
				return await engine.importTheme();
			} catch (error) {
				return { outcome: "refused", file: "", reason: messageOf(error) };
			}
		},
		async chooseSoundFile() {
			try {
				return await engine.chooseSoundFile();
			} catch (error) {
				return { outcome: "refused", message: messageOf(error) };
			}
		},
		async playSound(choice) {
			try {
				return await engine.playSound(choice);
			} catch {
				return { outcome: "failed" };
			}
		},
		async uninstallPlan() {
			try {
				return await engine.uninstallPlan();
			} catch (error) {
				return { available: false, reason: `Could not check whether this copy can be uninstalled: ${messageOf(error)}` };
			}
		},
		async phoneBridgeStatus() {
			try {
				return await engine.phoneBridgeStatus();
			} catch (error) {
				return { enabled: false, running: false, address: null, problem: `Could not ask about the phone bridge: ${messageOf(error)}`, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false };
			}
		},
		async setPhoneBridge(request) {
			try {
				return await engine.setPhoneBridge(request);
			} catch (error) {
				return { enabled: false, running: false, address: null, problem: `Could not change the phone bridge: ${messageOf(error)}`, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false };
			}
		},
		// A failure is thrown, not made into a status: Settings keeps the status it shows (the bridge may be running) and says why.
		setPhoneNotify: request => engine.setPhoneNotify(request),
		testPhoneNotify: request => engine.testPhoneNotify(request),
		newPhoneOffer: () => engine.newPhoneOffer(),
		async listPhones() {
			try {
				return await engine.listPhones();
			} catch {
				return [];
			}
		},
		revokePhone: request => engine.revokePhone(request),
		onPhonesChanged: listener => engine.onPhonesChanged(listener),
		onPhoneStatusChanged: listener => engine.onPhoneStatusChanged(listener),
		async uninstall(request) {
			try {
				return await engine.uninstall(request);
			} catch (error) {
				// The uninstaller may have run all the same. The section says to look before trying again.
				return { outcome: "failed", message: `No answer came back from the uninstaller: ${messageOf(error)}` };
			}
		},
		async keptSessionsPlan() {
			try {
				return await engine.keptSessionsPlan();
			} catch (error) {
				return { available: false, reason: `Could not check whether sessions can be kept: ${messageOf(error)}`, kept: 0, foreign: 0 };
			}
		},
		async stopKeptSessions() {
			try {
				return await engine.stopKeptSessions();
			} catch (error) {
				return { outcome: "failed", message: messageOf(error) };
			}
		},
		async restartPlan() {
			try {
				return await engine.restartPlan();
			} catch (error) {
				return { available: false, reason: `Could not check whether the app can restart itself: ${messageOf(error)}` };
			}
		},
		async restart() {
			try {
				return await engine.restart();
			} catch (error) {
				// When the restart worked the window is gone before this shows, so a lost answer seen here means the app is still open.
				return { outcome: "failed", message: `No answer came back from the restart: ${messageOf(error)}. If the app is still open, quit it and start it again.` };
			}
		},
		async checkForAppUpdate() {
			const heardBefore = appUpdateChanges;
			try {
				const next = await engine.checkForAppUpdate();
				// A change heard while the answer was on its way is newer than it.
				if (appUpdateChanges === heardBefore) update({ appUpdate: next });
			} catch (error) {
				update({ appUpdate: { kind: "failed", stage: "check", message: `No answer came back from the look: ${messageOf(error)}.` } });
			}
		},
		installAppUpdate: installUpdate,
		async restartForUpdate(endSessions) {
			const live = liveTerminalCount(state.terminals);
			// Unsaved edits are lost with the restart too, so they are asked about as running sessions are.
			if ((live > 0 || unsavedFileCount(state.files) > 0) && !endSessions) {
				update({ appUpdateStep: { kind: "confirm", live } });
				return;
			}
			update({ appUpdateStep: { kind: "restarting" } });
			const result = await installUpdate({ endSessions });
			update({ appUpdateStep: installStepOf(result) });
		},
		cancelUpdateRestart() {
			update({ appUpdateStep: { kind: "offer" } });
		},
		appUpdateLater() {
			if (state.appUpdate.kind === "ready") update({ appUpdateLater: state.appUpdate.version });
		},
		async confirmQuit(stopKept) {
			update({ quitRequest: null });
			try {
				await engine.confirmQuit(stopKept === true ? { stopKept: true } : undefined);
			} catch {
				// The app is quitting, or did not hear the answer. Quitting again asks again.
			}
		},
		cancelQuit() {
			if (state.quitRequest !== null) update({ quitRequest: null });
		},
	};
}
