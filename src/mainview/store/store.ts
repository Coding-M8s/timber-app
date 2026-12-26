import type { KeyPlaces } from "../../shared/key-places";
import type { CrewAnswerRequest, CrewAnswerResult, CrewQuestion } from "../../shared/crew";
import type { CrewAskDecision, CrewDecisionAnswer, CrewPauseRequest, CrewPlanDecision, CrewPlanView } from "../../shared/crew-plan";
import type { KeptPlanDraft } from "../crew-plan-format";
import { type AgentSkillAction, type AgentSkillResult, agentSkillCommand } from "../../shared/agent-skill";
import type { SaveRecordingResult } from "../../shared/terminal-recording";
import type { BaseFetchRequest, BaseFetchResult, BaseRead, BaseReadRequest, SyncBaseRequest, SyncBaseResult, UndoSyncBaseRequest, UndoSyncBaseResult } from "../../shared/base-ref";
import { describeSynced, describeUndone, undoCommands } from "../base-read-format";
import { createReviewComments } from "./review-comments";
import { SPEECH_ACTION_FAILED, type SpeechModelAction } from "../speech-format";
import { CONFLICTS_SEND_TEXT, type PastedWords, RESOLVE_ALREADY_RUNNING, backupNotMade, conflictsWords, describeBackupMade, describeBackupWarning } from "../rebase-format";
import { type AgentSetting, sameAgentSettings, samePlanLimits } from "../../shared/agent";
import type { AgentId } from "../../shared/agent-registry";
import { type AgentUsage, type AgentUsageKeys, USAGE_FLOOR_MILLISECONDS, type UsageResetOutcome } from "../../shared/agent-usage";
import { type RetiredHookRequest, type RetiredHookResult, type StatusHookRequest, type StatusHookResult, hookedAgent } from "../../shared/status-hooks";
import { type MissingPick, defaultAgent, whyNoDefaultAgent } from "../../shared/agent-lookup";
import type { SuggestedIssue } from "../../shared/issue-search";
import { type AssigneeChoice, describeAssigned } from "../issue-assign-format";
import { type IssueFieldChange, describeFieldChanged, fieldUpdate } from "../issue-fields-format";
import type { IssueCreateRequest, IssueCreateResult } from "../../shared/issue-create";
import type { AllowedStatus, IssueStatusesResult } from "../../shared/issue-statuses";
import { moveUpdate, readMove } from "../../shared/issue-moves";
import { MOVE_SUPPORT_KEY, moveStatusKey, needsOwnStatuses, withMoveEnded, withMoveStarted, movesOn, withMovesForgotten, withMoveRefused, withStatusesRead, withStatusesSeen } from "./issue-moves";
import { describeMoved } from "../issue-move-format";
import { issueKeyLabel } from "../issue-format";
import { projectIssueKey } from "../issue-view-format";
import type { IssueList, IssueListResult } from "../../shared/issue-lists";
import type { BoardFiltersResult, FilterRef } from "../../shared/board-filters";
import type { SavedFiltersResult } from "../../shared/saved-filters";
import type { IssueTracker } from "../../shared/model";
import { FILTERS_KEY, type IssueBoard, type ListFilters, NO_FILTERS, SAVED_FILTERS_KEY, STATUSES_KEY, assignKey, fieldKey, isMilestoneGone, milestonesKey, peopleKey, withAssigning, withChanging, withMilestones, withPeople, boardKey, boardView, emptyBoard, goneFilters, goneSavedFilters, labelRead, listsToRead, toggledFilters, toggledSavedFilters, viewFilters, withFilters, withRead, withReading, withSavedFilters, withStatuses } from "./issue-board";
import { type DetailsTarget, commentOutcome, openedPanel, showsIssue, withDetails, withPosted, withPosting } from "./issue-details";
import { type QuickFilters, noQuickFilters } from "../../shared/quick-filters";
import { type Attention, attentionKey } from "../../shared/attention";
import type { PairedPhone, PhoneBridgeStatus } from "../../shared/phone/settings";
import type { UninstallPlan, UninstallRequest, UninstallResult } from "../../shared/uninstall";
import type { RestartPlan, RestartResult } from "../../shared/restart";
import type { AppUpdateInstallRequest, AppUpdateInstallResult, AppUpdateState } from "../../shared/app-update";
import { readableEditorSetting } from "../../shared/editor";
import type { Engine } from "../../shared/engine";
import type { BotIssue, BotItem as SharedBotItem, BotList, BotNewResult, BotRecords, BotSettingResult, BotSettings, BotTake, BotWorktree, IssueUpdateResult, ListedBot } from "../../shared/bots";
import { BOT_NOTICE_LIMIT, describeBotNotice, describeBotNoticeRest } from "../../shared/status-notices";
import type { SpeechStatus } from "../../shared/speech";
import { type ShownStatusKind, agentTurnEnded, shownStatus } from "../../shared/session-status";
import { pushSeen } from "../../shared/push-seen";
import { BOT_CHECKING, type BotRunner, startBotRunner } from "./bot-runner";
import { botWorktreeCounts, createBotLifecycle } from "./bot-lifecycle";
import { createBotOverviewShares } from "./bot-overviews";
import { createSlackItems } from "./slack-items";
import { createReviewRuns } from "./review-runs";
import { type BotItem, type BotsView, withBotItem, withBotList, withBotLog, withBotRecords, withSkippedKey, withSlackStates, withoutBotItem, withoutSkippedKey } from "./bots-state";
import type { SlackAddCallersResult, SlackConfigTokens, SlackConnectFinishResult, SlackConnectStartResult, SlackMembersResult, SlackState } from "../../shared/slack";
import { describeSlackActivity, slackBotsOf } from "../slack-format";
import { botFileInCheckout, describeBotFileUnread } from "../bots-format";
import type { WorktreeFilesResult } from "../../shared/worktree-file-list";
import type { LineBlameResult } from "../../shared/line-blame";
import type { WorktreeTextSearchResult } from "../../shared/worktree-text-search";
import { quickOpenBlockedReason, quickOpenShowsIgnored } from "../quick-open-format";
import { shellFolderInWorktree, terminalPathTarget } from "../terminal-path-target";
import type { WorktreeHandoff } from "../../shared/handoff";
import type { WorkflowList } from "../../shared/workflows";
import { type FetchResult, type ForcePushSeen, type RepositoryFetch, fetchEnded } from "../../shared/git-fetch";
import type { ReviewSeen } from "../../shared/review-rounds";
import { type ListedChop, type RunChopResult, commandChops, findListedChop, listedChops } from "../../shared/chops";
import { reviewWaiting } from "../agent-sessions";
import { describePromptCopied, describePromptCopiedNoAgentFound, describePromptSent } from "../chop-format";
import { type Comparison, type FileChange, type FileChangeTarget, sameFileChange } from "../../shared/file-changes";
import { reorderShownViews } from "../../shared/side-panel-order";
import { type DiffLayout, type IssueView, type Layout, type PickedMilestone, type SidePanelView, chooseComparison, chooseIssueFilters, chooseIssueMilestone, chooseIssueList, chooseIssueView, chooseQuickFilters, chooseSavedIssueFilters, clampChopsWidth, clampSidebarWidth, choosePinned, chooseSidebarFilters, dismissSetup, forgetGroup, forgetRepository, keepListedPins, pinsOf, revealRow, sameLayout, toggleAgentList, toggleCollapsed, toggleGroupCollapsed } from "../../shared/layout";
import type { SidebarFilters } from "../../shared/sidebar-filters";
import type { BranchSuggestion, NewWorktreeRequest, OpenInEditorRequest, OpenInEditorResult, OpenWorktreeRequest, ReportedWorktree, SavePreferencesResult, ShowInFileManagerResult, TimberFailure, TimberStatus, Worktree, WorktreeCommandResult } from "../../shared/model";
import type { Repository } from "../../shared/model";
import { type DialogFrames, type DialogKind, type Frame, sameFrame, withDialogFrame } from "../../shared/dialog-frames";
import { type Preferences, defaultPreferences } from "../../shared/preferences";
import type { ChopArrangements, ChopRename } from "../../shared/chop-order";
import type { IssueLookup } from "../../shared/issues";
import type { BackupCreateResult, BackupDeleteRequest, BackupDeleteResult, BackupList, BackupRestoreRequest, BackupRestoreResult } from "../../shared/backups";
import type { NewArenaRequest, PickArenaRequest, PickArenaResult } from "../../shared/arenas";
import type { PullRequestList } from "../../shared/pull-requests";
import { applyOrder, moveBefore, moveInOrder, orderWithShown } from "../../shared/repository-order";
import { beforeInOrder, stepInBlock } from "../sidebar-pins";
import { agentListHolding, nestedRowsOf } from "../agent-worktree-rows";
import { type PortAddressResult, withPortAddress } from "../../shared/port-addresses";
import { type IconChoice, type IconTarget, type RemoteIconSource, type SidebarIconResult, withIcon } from "../../shared/sidebar-icons";
import { type HeaderTarget, type SidebarTagsResult, type TagColor, WORK_TAG_ID, describeTagsProblem } from "../../shared/worktree-tags";
import { groupChainOf, moveGroupAmong, placeInOrder, shownOrder, stepAmongSiblings, stepGroupAmongSiblings } from "../../shared/repository-groups";
import { type ZoomStep, stepZoom, zoomLabel } from "../../shared/zoom";
import type { Theme } from "../../shared/theme";
import type { ChooseSoundResult, SoundChoice, SoundOutcome } from "../../shared/sound-setting";
import type { ExportThemeResult, ImportThemeResult } from "../../shared/theme-file";
import { type KeptSessionsPlan, type OpenTerminalRequest, type OpenTerminalResult, type PasteResult, type PromptDelivery, type StopKeptResult, type TerminalChange, type TerminalSession, REBASE_RESOLVE_SESSION_NAME, pasteProblem, phoneWidthWent } from "../../shared/terminal";
import { type ReviewNote, buildReviewMessage, normalizeNoteText, notedFiles, noteLinesShown, noteProblem } from "../../shared/review";
import type { ReportDecision } from "../../shared/review-artifact";
import {
	REVIEW_COPIED, describeReviewAgentStarted, describeReviewNotPasted, describeReviewSent, noNewReviewAgent, reviewAlreadyWaiting,
} from "../review-format";
import type { CredentialChanges, TimberSettingsSaveRequest, TimberSettingsSaveResult } from "../../shared/timber-config";
import { type DoneApplyRequest, type DoneApplyResult, type DonePreview, type DonePreviewRequest, type DonePreviewResult, doneRemovedWorktree } from "../../shared/timber-done";
import type { RebaseRequest, RebaseResult } from "../../shared/timber-rebase";
import { type SyncActionRequest, type SyncActionResult, syncTargetOf } from "../../shared/sync-actions";
import { type RepositoryAgentChange, forgetRepositoryAgent } from "../../shared/repository-agents";
import { confirmsPull, forgetPullRepository } from "../../shared/pull-confirm-setting";
import type { ReviewDeleteRequest, ReviewDeleteResult, ReviewList } from "../../shared/timber-reviews";
import { forgetReviewDeleteRepository } from "../../shared/review-delete-setting";
import { forgetCrewRepository } from "../../shared/crews";
import { SYNC_ACTION_WORDS, presentSyncResult } from "../sync-action-format";
import type { SetBaseRequest, SetBaseResult } from "../../shared/timber-base";
import type { ReviewersLookup } from "../../shared/reviewers";
import { type CreatePullRequestResult, initialPullRequestBase, pullRequestBaseFromText, pullRequestReviewersFromText } from "../../shared/timber-pr";
import { type PullRequestFields, defaultPullRequestTitle, type PullRequestCreationView, presentPullRequestCreation, pullRequestTitleWithKey, reviewerNamesOf, reviewersWorthReadingAgain, titleKeyOf } from "../pull-request-create-format";
import type { IssueTrackers } from "../../shared/issue-trackers";
import { type SuggestionListRequest, createIssueSuggestionCache } from "./issue-suggestion-cache";
import type { Draw } from "../terminal-feed";
import { liveTerminalCount } from "../terminal-format";
import { installStepOf } from "../app-update-format";
import { BEING_REMOVED_REASON, type ReviewLeft, describeDone, describeRemovalFailed, describeReviewOutcome, describeReviewsLeft, withReviewOutcome } from "../done-format";
import { describeCleanUpEnded } from "../clean-up-format";
import { describePickedEnded } from "../sidebar-picks";
import { describeOpenedInEditor } from "../editor-format";
import { describeHandoffNotListed, handoffSession, handoffSessions } from "../handoff-format";
import { describeAdded, describeRemoved, folderName, worktreeLabel } from "../format";
import type { SetupWait } from "../../shared/setup-wait";
import { describeFetched, describeNothingFetched } from "../fetch-format";
import { wantTerminalFocus } from "../terminal-focus";
import { wantSidebarReveal } from "../sidebar-reveal";
import { withSeenStatuses } from "../seen-status";
import { nextWaitingSession, withFinishedOrder, withWaitingOrder } from "../waiting";
import { withTurnStarts } from "../turn-edits";
import { type Ticket, latestRead, latestReads } from "./latest-read";
import { mergeOverlapping } from "./merge";
import { savedSetting } from "./saved-setting";
import { createSidebarArrangement } from "./sidebar-arrangement";
import { keepEntries } from "./records";
import { checkedLookup, linkedIssues, sameLink } from "./issue-reads";
import { isOpenAlready, movesOpenFiles, newFileView, reopened } from "./open-file";
import { type BackStep, type DefinitionAnswer, type DefinitionRequest, createEditorJumps } from "./editor-jumps";
import type { FileJump, JumpPlace } from "../jump-history";
import { unlistedDropped } from "./changes-read";
import { createChangesView } from "./changes-view";
import { createReviewTabs } from "./review-tabs";
import { CHANGES_SECTIONS, type ChangesSection } from "../changes-sections-format";
import { type CommitGraphStore, createCommitGraph } from "./commit-graph";
import { createReviewLinks } from "./review-links";
import type { ReviewLinkPlace, ReviewLinkResolution } from "../review-link-format";
import type { ReviewPlace } from "../review-place";
import { createFileTree } from "./file-tree";
import { createFileViewer } from "./file-viewer";
import { createFileOverlapReads } from "./file-overlaps";
import { type NewArenaOutcome, createArenaSessions } from "./arena-sessions";
import { createTerminalSessions, timberSessionStopped } from "./terminal-sessions";
import type { OrchestratorPlan } from "../../shared/orchestrator";
import { choiceOf } from "../../shared/agent-model";
import { ORCHESTRATOR_TEXT, type OrchestratorTarget } from "../orchestrator-format";
import { repositoryReads as sharedRepositoryReads, spacedAsks as sharedSpacedAsks } from "./repository-reads";
import { closedDocIn, closedDocsIn, withoutDocIn } from "./doc-tabs";
import { focusedTabs, visibleTabs as visiblePaneTabs } from "./panes";
import { subscribeLayouts } from "../tiling/layout-state";
import { createPaneSaves } from "./pane-saves";
import { restoredDocs } from "./doc-restore";
import { approvalRefusal, botFileText, sameBotDigests } from "./bot-approval";
import { chopRunProblem, copiedFor, promptPlace } from "./chop-run";
import { told } from "./told";
import { normalCompletePath } from "../../shared/worktree-files";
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
import { unsavedReview, unsavedReviewCount, unsavedWorktrees } from "../review-artifact-format";
import { describePathCopied, describePathNotCopied } from "../folder-actions-format";
import {
	type AppState, type ChangesView, type DialogRequest, dialogBack, type FileMode, type FilePlace, type Operation, type PullRequestForm, type ReadChangesOptions, type Removal, type SearchFilesStart, type SessionAgent, type UnsavedFileStep, type WorkspaceTab, TOAST_ACTION_MILLISECONDS, TOAST_MILLISECONDS, type Toast, type ToastAction, initialState, isBeingRemoved, keepLastGood, syncOptionsOf,
	reconcileRemovals, removalAt, reconcileSelection, keptMain, botsPanelShown, listedBotWorktreesOf, canToggleSidePanel, chopsEnabled, filesPanelShown, offeredChops, shownSidePanelOrder, sidePanelShown, sidePanelView, selectedWorktree, busyWorktrees, selectionFor, selectionForRepository, sessionsOf, sessionsToVisit, shownNow, workingSessions, shownSession, timberReady, chipId, chipOverDocs, chipsOf, docById, docId, shownDoc, docsOf, fileTabsOf, type DiffTab, type SavedChip, staysAsleep, withTerminal, withoutSession, fileViewed, viewedKey, type CommitRun, type Selection, type GenerationRun, writesWait, repositoryPick } from "./state";
import { type Schedule, scheduleWithTimer } from "../../shared/schedule";
import { messageOf, notHeard as notHeardMessage } from "../../shared/error-message";
import type { DispatchFailure, DispatchRequest, DispatchState } from "../../shared/dispatch";
import type { DispatchQueueChange } from "../../shared/dispatch-queue";
import { describeDispatchFailure, sameFailure } from "../dispatch-format";
import { boardShown, onScreen, orchestrationShown, reviewShown, sessionShown, workspaceShown } from "../on-screen";

/** How `AppStore.runChop` runs a chop, beyond which one and where. */
export interface RunChopOptions {
	/** The chop's own text, as confirmed in the approval dialog. */
	approve?: string;
	/** For a prompt: a running agent session, or a new agent with `{ session: null }`. */
	target?: { session: string | null };
	/** Text the person edited for this run, typed or sent in place of the chop's once. */
	text?: string;
}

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
 * The engine's reads that the store passes on as they are: each answers its
 * own failure when the engine does not answer (`UNANSWERED_READS` in
 * ../engine/unanswered-reads.ts), so none throws.
 */
type PassedReads = "listWorkflows" | "searchIssues" | "listIssues" | "readTimberSettings" | "checkTimberConnection" | "listArenaPresets" | "listArenaTools" | "listArenaModels" | "inspectArena";

/**
 * The single holder of what the interface shows: Timber's status, the
 * repositories and their worktrees, the selection, and operations in progress.
 * Components read it and call its actions. Nothing else keeps a copy.
 * The phone calls and the reads that only pass through are the Engine's own, documented there.
 * A failed phone call throws, with the reason.
 */

export interface AppStore extends Pick<Engine, PassedReads | "answerTerminal" | "setPhoneNotify" | "setPhonePermission" | "testPhoneNotify" | "newPhoneOffer" | "revokePhone" | "onPhonesChanged" | "onPhoneStatusChanged">, CommitGraphStore {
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
	/** Give a repository's, group's, or arena's header a tag color, or null for none (see `Engine.setHeaderColor`). As `setWorktreeTag` otherwise. */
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
	/** Pin a worktree of a repository, named by their paths, so it sits first there, or unpin it, and remember it (issue 848). */
	setPinned(repository: string, worktree: string, pinned: boolean): void;
	/** Set the sidebar's filter menu (issue 848), and remember it. */
	setSidebarFilters(filters: SidebarFilters): void;
	/** Hide snoozed worktrees in the sidebar, or show them again: the shortcut's and the palette's way (issue 848). */
	toggleSnoozedFilter(): void;
	/** Put away the note about a group name, as when the person types again. */
	clearGroupNameProblem(): void;
	/** Put away the note about the latest add or remove. */
	dismissNotice(): void;
	/** Select a worktree by its identity (`Worktree.id`). One that no repository has is ignored. */
	select(worktreeId: string): void;
	/**
	 * Select a worktree and show its Workspace tab, as choosing its row in the
	 * sidebar does (issue 1145). In one update, so a worktree chosen from
	 * another's Review tab never shows its own, which would mark its new round
	 * seen and fetch it. One that no repository has is ignored.
	 */
	showWorktree(worktreeId: string): void;
	/**
	 * Show a repository's issues board in place of the selected worktree, and
	 * read its trackers and the list it shows. Opening it is the only time it
	 * reads by itself: there is no timer.
	 */
	openBoard(repository: string): void;
	/**
	 * Show a repository's Orchestration board (issue 1090) in place of the
	 * selected worktree, whose sessions keep running. It reads only where
	 * Dispatch stands. Nothing happens while Settings does not show Orchestration, or for
	 * a repository not in the list.
	 */
	openOrchestration(repository: string): void;
	/**
	 * Dispatch issues (issue 1091). The main process does the work, one issue
	 * after another; the board shows how it goes (`AppState.dispatches`).
	 * Answers why nothing was started, or null once it began. Never throws.
	 */
	dispatchIssues(request: DispatchRequest): Promise<string | null>;
	/** Change a repository's queue (issue 1092): its limit, or one queued issue started or removed. A toast says why when it was refused. Never throws. */
	changeDispatchQueue(repository: string, change: DispatchQueueChange): Promise<void>;
	/** Read where Dispatch stands in every repository, for Settings to say how many issues are queued. Never throws. */
	readEveryDispatch(): Promise<void>;
	/**
	 * Answer a question an agent waits on (issue 1235). A refusal says why,
	 * and the text written for it is kept. Never throws.
	 */
	answerCrewQuestion(request: CrewAnswerRequest): Promise<CrewAnswerResult>;
	/** Read a repository's orchestrator plan (issue 1238). Never throws. */
	readCrewPlan(repository: string): Promise<void>;
	/** Approve, send back, or clear the plan. A refusal says why, and the draft stays. */
	decideCrewPlan(decision: CrewPlanDecision): Promise<CrewDecisionAnswer>;
	/** Start or refuse a task outside the approved plan. */
	decideCrewTask(decision: CrewAskDecision): Promise<CrewDecisionAnswer>;
	/** Pause or resume what the orchestrator hands out. */
	pauseCrew(request: CrewPauseRequest): Promise<CrewDecisionAnswer>;
	/** The person's edits to a proposed plan, kept while its card is not on screen. */
	crewPlanDraft(repository: string): KeptPlanDraft | undefined;
	keepCrewPlanDraft(repository: string, kept: KeptPlanDraft): void;
	/** What was written for a question and not sent, kept while the card is not on screen. */
	crewDraft(question: string): string;
	keepCrewDraft(question: string, text: string): void;
	/** Take a failure of Dispatch off the board, in this window, until it happens again. */
	dismissDispatchFailure(repository: string, failure: DispatchFailure): void;
	/**
	 * Start a repository's orchestrator, wake it, or send it a plan (issue
	 * 1229): `target` is the one the person saw, and no other. With no plan, a
	 * new or sleeping one only starts. The board stays on screen, except for
	 * an agent typed into a terminal, which is shown so the person can press
	 * Enter. Answers why it did not happen, or null. Never throws.
	 */
	runOrchestrator(repository: string, target: OrchestratorTarget, plan: OrchestratorPlan | null): Promise<string | null>;
	/** Read which trackers a repository has onto its issues board, for the Dispatch dialog. A failed read keeps the ones read before. Never throws. */
	readBoardTrackers(repository: string): Promise<void>;
	/** Read a tracker's open issues, with no filters, onto the repository's issues board, for the Dispatch dialog. Never throws. */
	readOpenIssues(repository: string, tracker: IssueTracker): Promise<void>;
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
	/** Show a toast. One with an `action`, such as Undo, stays longer. */
	showToast(text: string, problem?: boolean, action?: ToastAction): void;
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
	/** Show or hide a section at the foot of the Changes view, for every worktree (issue 1110). A choice that was not saved changes nothing and says so in a toast. */
	setChangesSectionShown(section: ChangesSection, shown: boolean): Promise<void>;
	/** Turn the commit graph's card on or off (issue 1214). A choice that was not saved changes nothing and says so in a toast. */
	setCommitDetailsOnHover(on: boolean): Promise<void>;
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
	 * Sign in to a saved agent with its own login (issue 348), in a new
	 * session of kind "sign-in" in a worktree, which is then chosen so the
	 * agent's prompts and browser flow can be answered there. `shown` is the
	 * login the person saw (`AgentSignIn.login`): the engine starts nothing
	 * when the row's login differs now. From Settings, Settings closes; from
	 * the New worktree dialog, the dialog is put aside as it is
	 * (`signInWait`) and shows again once the login ends. Whether each agent
	 * is signed in is asked again when the session ends or is closed. Never
	 * throws.
	 */
	signInAgent(request: { agent: string; shown: string; repository: string; worktree: string }, from: "settings" | "new-worktree"): Promise<void>;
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
	/** Read again the entries an earlier version left in Gemini CLI's settings file (`retiredHook`). Never throws: when the engine cannot answer, what was known stays. */
	loadRetiredHook(): Promise<void>;
	/** Take those entries out, as last shown, and show what is found after. Never throws. */
	removeRetiredHook(request: RetiredHookRequest): Promise<RetiredHookResult>;
	/** Hide the retired hook's banner for this run. */
	retiredHookLater(): void;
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
	/** Whether dialogs open where they were left: "Remember each dialog's size and place" in Settings, Layout (issue 838). */
	remembersDialogs(): boolean;
	/** Where a kind of dialog was left and how big, or null for its default, as always while that is off. The latest `keepDialogFrame` counts at once, before its save answers. */
	dialogFrame(kind: DialogKind): Frame | null;
	/**
	 * Remember where a kind of dialog was left, or with null its default
	 * again, as the `dialogFrames` preference. When the latest save fails,
	 * what was saved before counts again and a toast says why. Nothing is
	 * saved while remembering is off, nor while the preferences could not be
	 * read, so the other kinds' frames in the file are never written over.
	 */
	keepDialogFrame(kind: DialogKind, frame: Frame | null): Promise<void>;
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
	 * it holds unsaved edits, and `sticky` (a double click), or the setting
	 * Opening a file (issue 910), opens a normal tab.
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
	 * with the disk by itself (`watchShownFiles`, `FILE_CHECK_MILLISECONDS`). File tabs are named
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
	 * tab, and `sticky` (a double click), or the setting Opening a file (issue
	 * 910), opens a normal tab. Never throws.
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
	/**
	 * A Review tab field holds text typed and not saved yet (issue 951): `leave` saves it as leaving the field does, and runs
	 * before another round shows or the app quits. Answers the release, for once the text is saved or dropped.
	 */
	holdReviewText(worktreeId: string, leave: () => void): () => void;
	/** Where the person left off in a round of the worktree's review (issue 1175), kept while the app runs. The Review tab updates it in place. */
	reviewPlace(worktreeId: string, branch: string, round: number): ReviewPlace;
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
	/** What a typed "Start from" base names (see `Engine.readBase`). Null when it could not be read, which only means the text goes to Timber as typed. */
	readBase(request: BaseReadRequest): Promise<BaseRead | null>;
	/** Fetch the remote branch a base names, before `timber new` starts from it. A request that fails is a failure with a message. */
	fetchBaseBranch(request: BaseFetchRequest): Promise<BaseFetchResult>;
	/**
	 * Sync base, then a toast that says how it ended and, when a backup was
	 * kept, offers Undo. Reads the repository again either way. Never throws.
	 */
	syncBase(request: SyncBaseRequest): Promise<SyncBaseResult>;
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
	/**
	 * Save one scope's settings through Timber. Runs once and is never retried.
	 * Once saved, the repository, or with machine defaults every repository,
	 * is read again before this answers, so a setup prompt goes at once.
	 * Never throws: an engine that could not answer is a failure that says
	 * what came of the save is unknown.
	 */
	saveTimberSettings(request: TimberSettingsSaveRequest): Promise<TimberSettingsSaveResult>;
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
	 * stops the others. One toast says how the run ended, and names each
	 * review that was to be deleted and was not. Never throws.
	 */
	cleanUpMerged(request: { repository: string; items: readonly { worktree: Worktree; preview: string; shown: DonePreview }[]; picked?: boolean }): Promise<void>;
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
	/** The reviews on a repository's review remote (`timber review list`), for Settings, Repository, Reviews. Never throws. */
	listReviews(repository: string): Promise<ReviewList>;
	/** Delete one branch's review for everyone, once (`timber review delete`). Never throws, and never retried. */
	deleteReview(request: ReviewDeleteRequest): Promise<ReviewDeleteResult>;
	/**
	 * Delete several branches' reviews in one repository for everyone, one
	 * after another, each once (issue 1184). `reviewRuns` keeps how far it is
	 * and how each ended. One that is not deleted never stops the rest, and
	 * one toast says how the run ended. It stops early only when the
	 * repository leaves the list. Nothing is started while a run of the same
	 * repository is under way. Never throws.
	 */
	deleteReviews(request: { repository: string; branches: readonly string[] }): Promise<void>;
	/** Put away how a repository's last run of deletions ended. One under way stays. */
	dismissReviewRun(repository: string): void;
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
	 * Snooze or wake picked worktrees of one repository (issue 849), by
	 * identity, one after another. One that is not snoozed or woken never
	 * stops the rest, and one toast names each of those. Never throws.
	 */
	sleepPicked(request: { action: "snooze" | "wake"; repository: string; worktrees: readonly string[] }): Promise<void>;
	/**
	 * Bring a session to the person, as a click on its desktop notification
	 * does: select its worktree, show the Workspace tab and its chip, and ask
	 * its terminal to take the keyboard (see ../terminal-focus.ts). A sleeping
	 * chip of the last run (a `SavedChip` id) is brought the same way, and
	 * starts unless it was put to sleep. Nothing happens for a session that
	 * is gone.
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
	/** Write a session's recording to a file (issue 900). A toast says where it is, or why there is none. Never throws. */
	saveTerminalRecording(id: string): Promise<void>;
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
	/** The person used a session in the window: one that a phone has at its own width gets the window's back (issue 1161). Nothing for any other. */
	useTerminal(id: string): void;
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
	/** Where the app's keys are. Null when it could not be asked. */
	keyPlaces(): Promise<KeyPlaces | null>;
	/** Ask the system keyring again for the keys it did not give, then read again what the window knows of them. Null when it could not be asked. */
	unlockKeys(): Promise<KeyPlaces | null>;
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
	/** Start, stop, or delete the speech model's download (issue 922). What follows arrives in `speech`. Never throws. */
	changeSpeechModel(what: SpeechModelAction): Promise<void>;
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

/** Words for an engine that did not answer: "The app did not hear <what>: <the error><then>". */
/**
 * A removal's failure, led by the review when the remote would not delete it:
 * Timber reports that after the worktree and branch are gone (issue 688).
 */
function failureWithReview(result: Extract<DoneApplyResult, { outcome: "failed" }>): TimberFailure {
	const { review, failure } = result;
	return review?.kind === "failed" ? { ...failure, diagnostic: `${describeReviewOutcome(review)}. ${failure.diagnostic}` } : failure;
}

/** How a run of removals went so far, by the names of the worktrees in the list. */
interface RemovalTally {
	removed: number;
	failed: string[];
	reviewsLeft: ReviewLeft[];
}

/** Count how one removal of a run ended. A review Timber kept is news only when its preview, `shown`, said it may be deleted. */
function countRemoval(tally: RemovalTally, label: string, result: DoneApplyResult, shown: DonePreview): void {
	if (doneRemovedWorktree(result)) tally.removed++;
	else tally.failed.push(label);
	const { review } = result;
	if (review?.kind === "failed") tally.reviewsLeft.push({ label, outcome: review });
	const kept = review?.kind === "failed" ? review.kept : review;
	if (kept?.kind === "kept" && shown.review !== null) tally.reviewsLeft.push({ label, outcome: kept });
}

/** Words for an action the engine did not answer, in the words of the reads that answer their own failure. */
function notHeard(what: string, error: unknown, then = ""): string {
	return notHeardMessage(what, messageOf(error), then);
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

/**
 * A push seen in a read, or an agent's turn that ended, fetches its
 * repository, so a new pull request shows soon (issue 495). Such fetches of
 * one repository are at least this far apart; triggers meanwhile join one
 * more when the time is up.
 */
export const FETCH_TRIGGER_SPACING_MS = 30_000;

/** How often the file of each file tab that shows is checked on disk, so an agent's edit shows by itself. */
export { FILE_CHECK_MILLISECONDS } from "./file-viewer";

/** The dialogs that do not open on a worktree Timber is removing. */
const OFF_WHILE_REMOVING: ReadonlySet<DialogRequest["kind"]> = new Set(["adopt-worktree", "done-worktree", "rebase-worktree", "set-base", "sync-action"]);

function offWhileRemoving(request: DialogRequest): request is Extract<DialogRequest, { kind: "adopt-worktree" | "done-worktree" | "rebase-worktree" | "set-base" | "sync-action" }> {
	return OFF_WHILE_REMOVING.has(request.kind);
}

/**
 * The worktree of a session to show, a running one or a sleeping chip of the
 * last run (a `SavedChip` id), with that chip when it sleeps. Undefined for
 * one that is gone.
 */
function chipToShow(state: AppState, id: string): { worktree: string; sleeping: SavedChip | undefined } | undefined {
	const session = state.terminals.find(candidate => candidate.id === id);
	if (session) return { worktree: session.worktree, sleeping: undefined };
	const sleeping = state.savedChips.find(chip => chip.id === id && !state.settledChips.includes(id));
	return sleeping && { worktree: sleeping.worktree, sleeping };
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
	const attended = told((next: Attention) => engine.attend(next), attentionKey);
	/** How many update states were heard, so an answer that crossed a newer one on its way is dropped. */
	let appUpdateChanges = 0;
	let speechChanges = 0;
	let attending = false;
	// What the seen statuses were last kept from, so most updates skip that work.
	let seenFrom: { terminals: readonly TerminalSession[]; onScreen: string | null } = { terminals: initialState.terminals, onScreen: null };

	/*
	 * Terminal sessions (see ./terminal-sessions.ts): starting them in their
	 * worktree's turn, setup, sleeping chips, and the sessions of the last run.
	 * Made first, so `update` can use it; the host reaches the store's own steps
	 * only when called. The arena sessions further down hold a winner's chips
	 * through it while Timber moves its folder (`holdChips`).
	 */
	/** Each worktree's pane layout, kept with the saved sessions (issue 840). */
	const paneSaves = createPaneSaves({ engine, state: () => state, schedule });
	const terminalSessions = createTerminalSessions({
		panes: paneSaves,
		engine,
		state: () => state,
		update: patch => update(patch),
		onScreen: () => onScreen(state),
		track: (operation, task) => track(operation, task),
		showToast: (text, problem) => showToast(text, problem),
		select: worktreeId => select(worktreeId),
		showWorkspace: () => update({ tab: "workspace" }),
		listedReported: (repository, reported) => listedReported(repository, reported),
		keepAgentStarts: (repository, starts) => keepAgentStarts(repository, starts),
		restoreDocs: jobs => restoredDocs(jobs, state, newDocId),
		readRestoredFiles: ids => void fileViewer.readKept(ids, id => update(closedDoc(id))),
	});
	const {
		openTerminal, openTerminalInTurn, terminalTurn, startSessionsIn, readSetupWait, settleSetupEnding,
		closeTerminal, closeTerminalsOf, endOrphanTerminals, renameTerminal, watchTerminal, terminalOutput,
		restoreOnce, sessionsSlept, savedSessionsHandedOver,
		wakeShown, wakeIfMoved, wakeRunningSnoozes, wakeChip, wakeWorktree, checkSleepable, sleepSession, snoozeWorktree,
	} = terminalSessions;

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
		attended.update(next);
	}

	/*
	 * A branch marked force-pushed stays marked until the person has seen it:
	 * it showed in the selected worktree while the window showed and had the
	 * focus, and then the selection moved on. A mark that arrives on the
	 * selected worktree stays until the selection moves on. The engine is told
	 * the mark's `at`, so a newer rewrite stays marked. The mark last left is
	 * kept until another one shows, so a tell that could not get through is
	 * told again on the next change.
	 */
	let shownForcePush: (ForcePushSeen & { worktree: string }) | null = null;
	let leftForcePush: ForcePushSeen | null = null;
	const forcePushSeen = told((seen: ForcePushSeen) => engine.forcePushSeen(seen));

	function noteForcePush(): void {
		if (!attending) return;
		const selected = selectedWorktree(state);
		if (shownForcePush && selected?.worktree.id !== shownForcePush.worktree) {
			const { worktree: _left, ...seen } = shownForcePush;
			shownForcePush = null;
			leftForcePush = seen;
		}
		if (leftForcePush) forcePushSeen.update(leftForcePush);
		const sync = selected?.worktree.sync;
		const branch = selected?.worktree.branch;
		if (!selected || !branch || sync?.kind !== "tracking" || !sync.forcePushed || !windowState.visible || !windowState.focused) return;
		if (shownForcePush?.worktree === selected.worktree.id && shownForcePush.at === sync.forcePushed.at) return;
		shownForcePush = { repository: selected.repository.path, worktree: selected.worktree.id, branch, at: sync.forcePushed.at };
		// A mark that shows again, at the same `at`, is told again when it is left.
		leftForcePush = null;
		forcePushSeen.forget();
	}

	/*
	 * A new review round marks its worktree's row (issue 731) until the
	 * person has seen it: the latest round showed in the selected worktree's
	 * Review tab while the window showed and had the focus. The engine is told
	 * the round the tab showed, which may be older than the listed one while
	 * the tab could not sync: then the row stays marked. Each round is told once.
	 */
	const reviewSeen = told((seen: ReviewSeen) => engine.reviewSeen(seen));

	/** After a change: bring the Review tab up to a new round the listing brought, and say a round was seen. */
	function followReviewMarks(change: Partial<AppState>): void {
		if (change.repositories) catchUpReview();
		noteReviewSeen();
	}

	/**
	 * After a change: a Review tab that opened, by a click on it, the new-round
	 * chip, or another worktree selected while it showed, fetches its review
	 * (issue 896), with background fetching on or off.
	 */
	function fetchOpenedReview(before: string | null): void {
		const open = reviewShown(state);
		if (open !== null && open !== before && timberReady(state)) reviewTabs.opened(open);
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
			if (markedSelection() === null) reviewSeen.forget();
			return;
		}
		reviewSeen.update(seen);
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

	/** How many files with unsaved edits the main process was last told of by this page, and in which worktrees. Empty before the first time, when it may still hold what the page before a reload told. */
	let reportedUnsaved = "";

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

	/** Open files settle after a change that moves them; the count of what quitting would lose is told after one to them or to the Review tab. */
	function settleUnsaved(change: Partial<AppState>): void {
		if (movesOpenFiles(change)) settleOpenFiles();
		else if (change.reviewTabs !== undefined || change.reviewTextHeld !== undefined) reportUnsaved();
	}

	/**
	 * The quit question shows with no session that would end, so only for what was not saved: once the Review tab saved it
	 * all and no file holds unsaved edits, the app quits as the person asked (issue 951). A decision Timber did not save
	 * keeps the question.
	 */
	function quitOnceSaved(unsaved: number): void {
		if (unsaved === 0 && state.quitRequest !== null && state.quitRequest.live === 0) void confirmQuit();
	}

	async function confirmQuit(stopKept?: boolean): Promise<void> {
		update({ quitRequest: null });
		// The last change of the panes is told before the save at quit.
		paneSaves.flush();
		try {
			await engine.confirmQuit(stopKept === true ? { stopKept: true } : undefined);
		} catch {
			// The app is quitting, or did not hear the answer. Quitting again asks again.
		}
	}

	/** The folders of the worktrees with text that is not saved, in a file tab or the Review tab. */
	const unsavedIn = (): string[] => unsavedWorktrees(state, reviewTabs.heldIn());

	/**
	 * The main process asks before quitting while any file holds unsaved edits, or the Review tab has text or a decision
	 * not saved yet, and does not run a phone's pick that would lose one (issue 920).
	 */
	function reportUnsaved(): void {
		const unsaved = unsavedFileCount(state.files) + unsavedReviewCount(unsavedReview(state));
		quitOnceSaved(unsaved);
		const worktrees = unsavedIn();
		const report = JSON.stringify([unsaved, worktrees]);
		if (report === reportedUnsaved) return;
		reportedUnsaved = report;
		try {
			engine.reportUnsavedFiles(unsaved, worktrees);
		} catch {
			// Told again with the next change.
			reportedUnsaved = "";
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

	/** The main process is told a session on screen was newly seen (issue 815), so the phones draw it quiet. Not when the mark came from the main process itself, so a phone's mark is not echoed back. */
	function tellSeen(id: string, before: ShownStatusKind | undefined, kind: ShownStatusKind | undefined): void {
		if (kind === undefined || before === kind || state.terminals.find(session => session.id === id)?.seen === kind) return;
		try {
			engine.statusSeen({ id, kind });
		} catch {
			// The phones draw it unread until the person sees it again.
		}
	}

	/** The seen statuses after a change, and the main process told of the session on screen when it is newly seen. */
	function settleSeenStatuses(seenNow: string | null): void {
		const before = state.seenStatuses;
		const seenStatuses = withSeenStatuses(before, state.terminals, seenNow);
		if (seenStatuses === before) return;
		state = { ...state, seenStatuses };
		if (seenNow !== null) tellSeen(seenNow, before[seenNow], seenStatuses[seenNow]);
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
			settleSeenStatuses(seenNow);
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
			return engine.readIssueTrackers(repository);
		},
		listIssues: request => engine.listIssues(request),
	});
	/** A timer: issues change on the tracker, and nothing tells the app. */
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

	const shareBots = createBotOverviewShares((repository, overview) => engine.shareBotOverview(repository, overview));

	function update(change: Partial<AppState>): void {
		const shownBefore = sessionShown(onScreen(state))?.id ?? null;
		const reviewBefore = reviewShown(state);
		const terminalsBefore = state.terminals;
		state = { ...state, ...change };
		botsHear(change);
		suggestionsHear(change);
		settleUnsaved(change);
		if (change.repositories) dropUnlisted();
		// A change to the list, or to Timber, may bring links to read or take some away.
		if (change.repositories || change.timber) catchUpIssues();
		if (change.repositories) settleRemovals();
		if (change.terminals) settleWaitingOrder();
		if (change.terminals) wakeRunningSnoozes();
		shareBots(state);
		settleTurnStarts(change);
		markSeen(terminalsBefore, shownBefore);
		// A chip that woke keeps its tab's place, before anything draws it.
		paneSaves.follow(change);
		for (const listener of [...listeners]) listener();
		attend();
		noteForcePush();
		followReviewMarks(change);
		fetchOpenedReview(reviewBefore);
		fileTree.follow();
		fileViewer.follow();
		fileOverlaps.follow();
	}

	function toggleSidePanel(view: SidePanelView): boolean {
		if (!canToggleSidePanel(state, view)) return false;
		const hide = sidePanelShown(state) && sidePanelView(state) === view;
		changeLayout({ ...state.layout, chopsOpen: !hide, sidePanel: view });
		void saveLayout("layout");
		return true;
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
		fileTree.showNewFile(worktreeId, tree.worktree, path);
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

	function dismissToast(id: number): void {
		toastTimers.get(id)?.();
		toastTimers.delete(id);
		if (state.toasts.some(toast => toast.id === id)) update({ toasts: state.toasts.filter(toast => toast.id !== id) });
	}

	function showToast(text: string, problem = false, action?: ToastAction): void {
		const id = ++lastToast;
		const toast: Toast = { id, text, ...(problem ? { problem: true } : {}), ...(action ? { action } : {}) };
		update({ toasts: [...state.toasts, toast] });
		toastTimers.set(id, schedule(() => dismissToast(id), action ? TOAST_ACTION_MILLISECONDS : TOAST_MILLISECONDS));
	}

	/** Sync base, its toast, and the Undo it offers (see ../base-read-format.ts). */
	async function syncBase(request: SyncBaseRequest): Promise<SyncBaseResult> {
		let result: SyncBaseResult;
		try {
			result = await engine.syncBase(request);
		} catch (error) {
			result = { outcome: "failed", ran: true, command: null, message: `The request did not finish: ${messageOf(error)}. Check the branch before trying again.` };
		}
		const said = describeSynced(result, request);
		const undo = said.undo;
		showToast(said.text, said.problem, undo === null ? undefined : { label: "Undo", title: `Runs ${undoCommands(undo).join(", then ")}`, run: () => void undoSyncBase(undo) });
		await reloadOne(request.repository);
		return result;
	}

	async function undoSyncBase(request: UndoSyncBaseRequest): Promise<void> {
		let result: UndoSyncBaseResult;
		try {
			result = await engine.undoSyncBase(request);
		} catch (error) {
			result = { outcome: "failed", ran: true, command: null, message: `The request did not finish: ${messageOf(error)}. Check the branch before trying again.` };
		}
		const said = describeUndone(result, request);
		showToast(said.text, said.problem);
		await reloadOne(request.repository);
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
	 * Every reload is a latest read of its repository, until a newer answer is
	 * shown: a full list reads every repository at once. An answer for a
	 * repository is dropped when what is on screen for it was read later, by a
	 * full list or by a reload of that repository alone.
	 */
	const reloads = latestReads<string>({ until: "shown" });
	// The order of the repositories and of their worktrees, and the groups: what is pending, saved and heard (see ./sidebar-arrangement.ts).
	const arrangement = createSidebarArrangement({
		state: () => state,
		update,
		readList: () => reloadAll("all"),
		readRepository: path => reloadOne(path),
		forget: path => forgetRepositoryHere(path),
	});
	// Settings read from the engine that the window changes too: a read that began before a change answered is dropped (see ./saved-setting.ts).
	const icons = savedSetting();
	const portAddresses = savedSetting();
	// The tags and header colors, which `sidebarChanged` also answers.
	const tags = savedSetting();
	// The repositories' default agents, answered by a save of the preferences.
	const picks = savedSetting();
	/** Read the port addresses again, unless one was saved while they were read: the store has that one already. Unread, what was known stays. */
	async function readPortAddresses(): Promise<void> {
		const read = portAddresses.beginRead();
		const addresses = await engine.listPortAddresses().catch(() => null);
		if (addresses && read.current()) update({ portAddresses: addresses });
	}
	/** Read the tags again, unless one was set while they were read: the store has that one already. Unread, what was known stays. */
	async function readSidebarTags(): Promise<void> {
		const read = tags.beginRead();
		const listed = await engine.listSidebarTags().catch(() => null);
		if (listed && read.current()) update({ sidebarTags: listed });
	}

	/** The saved groups, read beside the list. They come from the settings, so this is no second read of a repository. */
	const readGroups = () => engine.listRepositoryGroups().catch(() => null);

	const reloadAll = mergeOverlapping<"all">(() => track({ kind: "reload-all" }, async () => {
		const reload = reloads.beginEvery();
		try {
			const iconsRead = icons.beginRead();
			const arranged = arrangement.beginRead();
			const picksRead = picks.beginRead();
			const [listed, groups, listedIcons, listedPicks] = await Promise.all([
				// The tags after the list: the listing drops the tags of worktrees that are gone before it answers.
				engine.listRepositories().finally(() => void readSidebarTags()), readGroups(), engine.listSidebarIcons().catch(() => null),
				// Unread, what was known stays. Never read, no default agent is known, and none starts.
				engine.listRepositoryAgents().catch(() => null),
				readPortAddresses(),
			]);
			// A state heard while this was read is newer, and is shown over it below.
			arranged.groups(groups);
			// They come from the settings too, unless an icon was set while they were read: the store has that one already.
			if (listedIcons && iconsRead.current()) update({ sidebarIcons: listedIcons });
			// A repository that was reloaded on its own after this list was asked for keeps that newer data.
			const read = listed.map(repository => {
				const current = state.repositories.find(candidate => candidate.path === repository.path);
				const newer = reload.stale(repository.path) !== false;
				return arrangement.withPendingWorktrees((newer && current) || keepLastGood(current, repository));
			});
			const repositories = arrangement.inPendingOrder(read);
			reload.show();
			const shownBefore = state.repositories;
			// A refresh of everything is the person's: the reads of the changes that follow show it.
			for (const repository of repositories) changesView.askedFor(repository.path);
			const selectedBefore = selectedId();
			// Against the rows shown: a newer read of one repository, or a pending order, wins over this answer.
			dropGonePins(read);
			update({
				repositories,
				// With the repositories, so one is never shown without its default agent.
				...(listedPicks && picksRead.current() ? { repositoryAgents: listedPicks } : {}),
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
			catchUpDispatches();
			arenaSessions.catchUp();
			catchUpAgentParents();
			restoreOnce();
			fetchIfPushed(shownBefore, repositories);
			arranged.ended();
			// A review link clicked before the list was read, as when the click started the app, is offered now.
			if (!reviewLinkTaken) {
				reviewLinkTaken = true;
				void reviewLinks.arrived();
			}
		} catch (error) {
			update({ error: { repository: null, message: messageOf(error) } });
		}
	}));

	/** Reads of one kind of answer per listed repository (see ./repository-reads.ts). */
	function repositoryReads<Answer>(answers: () => Readonly<Record<string, Answer>>, forget: (kept: Readonly<Record<string, Answer>>) => void) {
		return sharedRepositoryReads(() => state, answers, forget);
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
	const refreshPullRequests = mergeOverlapping<string>(path => pullRequestReads.read(path, () => engine.readPullRequests(path), answer => {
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
	// Replaced when another Timber is found, so an answer from the one before is dropped.
	const backupAsks = latestReads<string>();
	const refreshBackups = mergeOverlapping<string>(path => {
		const ask = backupAsks.begin(path);
		return backupReads.read(path, () => engine.readBackups(path), answer => {
			// Asked of a Timber that has since been replaced: ask the new one.
			if (ask.stale() === "replaced") return void refreshBackups(path);
			update({ backups: { ...state.backups, [path]: answer } });
		});
	});

	/** Asks of one kind, per repository, spaced out on the store's clock (see ./repository-reads.ts). */
	function spacedAsks(milliseconds: number, allowed: (path: string) => boolean, ask: (path: string) => void): (path: string) => void {
		return sharedSpacedAsks(schedule, milliseconds, allowed, ask);
	}

	const requestBackups = spacedAsks(BACKUP_READ_SPACING_MS, path => state.backups[path]?.state !== "unsupported", path => void refreshBackups(path));

	/** Read the backups of every repository that has none yet, and forget those of one no longer listed. */
	function catchUpBackups(): void {
		backupReads.catchUp(refreshBackups);
	}

	/*
	 * Arenas: their reads, creating one and starting its agents, and keeping
	 * one attempt with the winner's sessions asleep while it moves (see
	 * ./arena-sessions.ts). Host functions are called late, as some are
	 * defined further down.
	 */
	const arenaSessions = createArenaSessions({
		engine,
		state: () => state,
		onScreen: () => onScreen(state),
		update: patch => update(patch),
		schedule,
		select: worktreeId => select(worktreeId),
		showWorkspace: () => update({ tab: "workspace" }),
		showToast: (text, problem) => showToast(text, problem),
		reloadOne: path => reloadOne(path),
		tagCreated: (repository, paths, tag) => tagCreated(repository, paths, tag),
		openTerminal: request => openTerminal(request),
		closeTerminal: id => closeTerminal(id),
		terminalTurn: request => terminalTurn(request),
		holdChips: worktreeId => terminalSessions.holdChips(worktreeId),
		unsavedWorktrees: () => unsavedIn(),
		keepAgentStarts: (repository, starts) => keepAgentStarts(repository, starts),
	});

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
				void arenaSessions.refresh(repository.path);
			}
		}
	}

	/** One reload of a repository, untracked: `reloadOne` shows it as an operation, the file watch does not. Overlapping calls merge, so reloads stay in order. */
	const reloadMerged = mergeOverlapping<string>(async path => {
		const reload = reloads.begin(path);
		const arranged = arrangement.beginRead();
		// A full list asked for after this reload has already answered: it is the newer picture.
		const stale = () => reload.stale() !== false;
		try {
			const repository = await engine.loadRepository(path);
			void readSidebarTags();
			if (stale()) return;
			if (!repository) throw new Error(`Git could not read ${path}`);
			if (!state.repositories.some(current => current.path === path)) return;
			reload.show();
			const shownBefore = state.repositories;
			if (state.operations.some(operation => operation.kind === "reload-all" || (operation.kind === "reload-repository" && operation.repository === path))) changesView.askedFor(path);
			const selectedBefore = selectedId();
			const repositories = state.repositories.map(current => current.path === path ? arrangement.withPendingWorktrees(keepLastGood(current, repository)) : current);
			dropGonePins([repository]);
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
			arenaSessions.request(path);
			void refreshAgentParents(path);
			fetchIfPushed(shownBefore, repositories);
			// A state heard while this was read is newer than the answer.
			arranged.ended();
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

	/** Show this layout and save it, unless it is the one shown. */
	function showLayout(layout: Layout): void {
		if (layout === state.layout) return;
		changeLayout(layout);
		void saveLayout("layout");
	}

	/**
	 * Forget the pins of worktrees that are gone (issue 848): only from a read
	 * of a repository that listed its worktrees, so one Timber could not read
	 * keeps its pins.
	 */
	function dropGonePins(read: readonly Repository[]): void {
		let layout = state.layout;
		for (const repository of read) {
			if (repository.available && repository.failure === null) layout = keepListedPins(layout, repository.path, repository.worktrees.map(worktree => worktree.path));
		}
		showLayout(layout);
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
	// Saves are latest reads until shown, so an older answer that arrives last never replaces a newer one.
	const preferenceSaves = latestRead({ until: "shown" });

	async function loadPreferences(): Promise<void> {
		try {
			const preferences = await engine.loadPreferences();
			update(preferencesSaved ? { preferencesAtStart: preferences } : { preferences, preferencesAtStart: preferences });
			catchUpDispatches();
		} catch (error) {
			update(preferencesSaved ? { preferencesAtStart: defaultPreferences() } : { preferencesProblem: messageOf(error), preferencesAtStart: defaultPreferences() });
		}
	}

	async function savePreferences(change: Partial<Preferences>, repositoryAgents?: RepositoryAgentChange): Promise<SavePreferencesResult> {
		const save = preferenceSaves.begin();
		let result: SavePreferencesResult;
		try {
			result = await (repositoryAgents === undefined ? engine.savePreferences(change) : engine.savePreferences(change, repositoryAgents));
		} catch (error) {
			result = { outcome: "failed", message: messageOf(error) };
		}
		if (result.outcome === "saved" && save.show()) {
			preferencesSaved = true;
			const before = state.preferences.agents;
			if (result.repositoryAgents !== undefined) picks.answered();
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

	// Looks are latest reads until shown, so an older answer that arrives last never replaces a newer one.
	const agentLooks = latestRead({ until: "shown" });

	async function locateAgents(): Promise<boolean> {
		const { stale, outcome } = await agentLooks.read(() => engine.locateAgents());
		// Not heard, what was known stays. The Agent field says when an agent is not known.
		if (stale || !outcome.ok) return false;
		update({ agentLocations: outcome.answer });
		return true;
	}

	/**
	 * A look at something the engine answers slowly: with `maxAge`, in
	 * milliseconds, asked only when the last time it asked is older. Looks
	 * are latest reads until shown, so an older answer that arrives last never
	 * replaces a newer one. When the engine cannot answer, what was known
	 * stays, and the next look asks again.
	 */
	function slowLook<Answer, Request = undefined>(ask: (request: Request | undefined) => Promise<Answer>, show: (answer: Answer) => void, asking?: (busy: boolean, request: Request | undefined) => void): (maxAge?: number, request?: Request) => Promise<void> {
		const looks = latestRead({ until: "shown" });
		/** When the engine was last asked, or null before that and once a look failed. */
		let askedAt: number | null = null;
		const lookOnce = async (look: Ticket, request: Request | undefined) => {
			try {
				const answer = await ask(request);
				if (look.show()) show(answer);
			} catch {
				if (look.latest()) askedAt = null;
			}
		};
		return async (maxAge = 0, request) => {
			const now = Date.now();
			if (maxAge > 0 && askedAt !== null && now >= askedAt && now - askedAt < maxAge) return;
			const look = looks.begin();
			askedAt = now;
			asking?.(true, request);
			await lookOnce(look, request);
			if (look.latest()) asking?.(false, request);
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

	const hookLooks = latestRead({ until: "shown" });

	async function loadStatusHooks(): Promise<void> {
		const { stale, outcome } = await hookLooks.read(() => engine.statusHooks());
		// Not heard, what was known stays.
		if (!stale && outcome.ok) update({ statusHooks: outcome.answer });
	}

	async function changeStatusHook(request: StatusHookRequest, action: "install" | "remove"): Promise<StatusHookResult> {
		const look = hookLooks.begin();
		let result: StatusHookResult;
		try {
			result = action === "install" ? await engine.installStatusHook(request) : await engine.removeStatusHook(request);
		} catch (error) {
			return { outcome: "failed", message: `The app could not answer: ${messageOf(error)}`, hooks: [...(state.statusHooks ?? [])] };
		}
		if (look.show()) update({ statusHooks: result.hooks });
		return result;
	}

	async function loadRetiredHook(): Promise<void> {
		try {
			update({ retiredHook: await engine.retiredStatusHook() });
		} catch {
			// Not heard, what was known stays.
		}
	}

	async function removeRetiredHook(request: RetiredHookRequest): Promise<RetiredHookResult> {
		try {
			const result = await engine.removeRetiredStatusHook(request);
			update({ retiredHook: result.retired });
			return result;
		} catch (error) {
			return { outcome: "failed", message: `The app could not answer: ${messageOf(error)}`, retired: state.retiredHook };
		}
	}

	const skillLooks = latestRead({ until: "shown" });

	async function loadAgentSkill(): Promise<void> {
		const { stale, outcome } = await skillLooks.read(() => engine.agentSkill());
		// Not heard, what was known stays.
		if (!stale && outcome.ok) update({ agentSkill: outcome.answer });
	}

	async function changeAgentSkill(action: AgentSkillAction): Promise<AgentSkillResult> {
		const look = skillLooks.begin();
		const command = agentSkillCommand(action, state.agentSkill?.kind === "status" ? state.agentSkill.status.configFolders : []);
		let result: AgentSkillResult;
		try {
			result = await engine.changeAgentSkill(action);
		} catch (error) {
			return { outcome: "failed", command, said: [], failure: { command, diagnostic: `The app could not answer: ${messageOf(error)}`, output: null }, view: state.agentSkill ?? { kind: "unsupported" } };
		}
		if (look.show()) update({ agentSkill: result.view });
		return result;
	}

	const chopOrderSaves = latestRead();

	async function saveChopOrder(chopOrder: ChopArrangements, also: Omit<Partial<Preferences>, "chopOrder"> = {}): Promise<SavePreferencesResult> {
		const save = chopOrderSaves.begin();
		update({ chopOrderAim: chopOrder });
		const result = await savePreferences({ ...also, chopOrder });
		if (save.latest()) update({ chopOrderAim: null });
		return result;
	}

	const sidePanelOrderSaves = latestRead();

	async function saveSidePanelOrder(sidePanelOrder: readonly SidePanelView[]): Promise<void> {
		const save = sidePanelOrderSaves.begin();
		update({ sidePanelOrderAim: sidePanelOrder });
		const result = await savePreferences({ sidePanelOrder });
		if (!save.latest()) return;
		update({ sidePanelOrderAim: null });
		if (result.outcome === "failed") showToast(`Could not save the order of the side panel's buttons. ${result.message}`, true);
	}

	async function setChangesSectionShown(section: ChangesSection, shown: boolean): Promise<void> {
		const { title, preference } = CHANGES_SECTIONS[section];
		const result = await savePreferences({ [preference]: shown });
		if (result.outcome === "failed") showToast(`Could not ${shown ? "show" : "hide"} ${title}. ${result.message}`, true);
	}

	async function setCommitDetailsOnHover(on: boolean): Promise<void> {
		const result = await savePreferences({ commitDetailsOnHover: on });
		if (result.outcome === "failed") showToast(`Could not turn commit details on hover ${on ? "on" : "off"}. ${result.message}`, true);
	}

	const arrangeSidePanel = (views: readonly SidePanelView[]) => saveSidePanelOrder(reorderShownViews(shownSidePanelOrder(state), views));
	const resetSidePanelOrder = () => saveSidePanelOrder([]);

	/** The dialogs' frames the latest move, resize, or reset asked for, until its save answers. */
	let dialogFramesAim: DialogFrames | null = null;
	const dialogFrameSaves = latestRead();
	const dialogFrames = () => dialogFramesAim ?? state.preferences.dialogFrames;
	const remembersDialogs = () => state.preferences.rememberDialogs;
	const dialogFrame = (kind: DialogKind) => (remembersDialogs() ? dialogFrames()[kind] ?? null : null);

	async function keepDialogFrame(kind: DialogKind, frame: Frame | null): Promise<void> {
		if (state.preferencesAtStart === null || state.preferencesProblem !== null) return;
		if (!remembersDialogs() || sameFrame(dialogFrame(kind), frame)) return;
		dialogFramesAim = withDialogFrame(dialogFrames(), kind, frame);
		const save = dialogFrameSaves.begin();
		const result = await savePreferences({ dialogFrames: dialogFramesAim });
		if (!save.latest()) return;
		dialogFramesAim = null;
		if (result.outcome === "failed") showToast(`Could not remember the dialog's size and place. ${result.message}`, true);
	}

	/** The zoom the latest key asked for, until its save answers. */
	let zoomAim: number | null = null;
	const zoomSaves = latestRead();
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
		const save = zoomSaves.begin();
		const result = await savePreferences({ zoom });
		if (save.latest()) zoomAim = null;
		if (result.outcome === "saved") showZoom(zoom);
	}

	const unheard = (what: string, error: unknown) => notHeard(`back about ${what}`, error);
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
	/*
	 * The Changes view's reads, its writes, and the order between them (see
	 * ./changes-view.ts): the latest read of the changed files, and of a diff,
	 * wins, and a write settles at the first read of the list after it. It is
	 * the only writer of `changes`; the store keeps the choice of diff tab.
	 */
	const changesView = createChangesView({
		engine,
		state: () => state,
		update: patch => update(patch),
		track: (operation, task) => track(operation, task),
		visibleTabs: visiblePaneTabs,
		closedDocs: ids => closedDocsIn(state, ids),
		unheard,
	});
	/*
	 * The Files panel's tree (see ./file-tree.ts): the latest read of each
	 * folder wins, the marks are read again when the worktree is listed anew,
	 * and the engine watches the folders that show. Declared before anything
	 * can call `update`, which calls its `follow`.
	 */
	const fileTree = createFileTree({
		engine,
		state: () => state,
		shown: () => (filesPanelShown(state) ? selectedWorktree(state) : null),
		attending: () => attending,
		update: patch => update(patch),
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

	const fileOverlaps = createFileOverlapReads({
		engine,
		state: () => state,
		keep: (repository, overlaps) => update({ fileOverlaps: { ...state.fileOverlaps, [repository]: overlaps } }),
		schedule,
		attending: () => attending,
	});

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

	/** Whether a file opened now keeps a tab of its own: a double click (`sticky`), or the setting Opening a file set to a new tab (issue 910). */
	function keepsTab(sticky: boolean): boolean {
		return sticky || state.preferences.fileOpensIn === "tab";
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
			return doc !== null && (doc.kind === "file" ? doc.view.preview && !hasUnsavedEdits(doc.view) : doc.diff.preview);
		}) ?? null;
	}

	/** The file and diff tabs without `id`. */
	const withoutDoc = (id: string) => withoutDocIn(state, id);

	/** A preview tab becomes a normal one: double-clicked, edited, or dragged to another pane. */
	function keepTab(id: string): void {
		const view = state.files[id];
		if (view?.preview) return update({ files: { ...state.files, [id]: { ...view, preview: false } } });
		const diff = state.diffs[id];
		if (diff?.preview) return update({ diffs: { ...state.diffs, [id]: { ...diff, preview: false } } });
		const commit = state.commitDiffs[id];
		if (commit?.preview) update({ commitDiffs: { ...state.commitDiffs, [id]: { ...commit, preview: false } } });
	}

	/**
	 * What closing a file or diff tab changes: it goes, and when it showed,
	 * the tab of its pane used before it shows, or the chosen chip.
	 */
	const closedDoc = (id: string): Partial<AppState> => closedDocIn(state, id);

	// The Changes view's commit graph, its trial sections, and the commits' diff tabs (issue 836).
	const commitGraph = createCommitGraph({
		showGraph: () => void setChangesSectionShown("graph", true),
		engine,
		state: () => state,
		update: patch => update(patch),
		showLayout,
		worktreeOf: worktreeId => {
			const selection = selectionFor(state.repositories, worktreeId);
			const worktree = selection && state.repositories.find(candidate => candidate.path === selection.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
			return selection && worktree ? { repository: selection.repository, path: worktree.path } : null;
		},
		newDocId,
		docShown,
		previewToReplace,
		keepsTab,
		withoutDoc,
		closedDoc,
	});

	/** Every file of a worktree, the ignored ones when asked. Never throws. */
	async function listFilesOf(worktreeId: string, ignored: boolean): Promise<WorktreeFilesResult> {
		const selection = selectionFor(state.repositories, worktreeId);
		const worktree = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		if (!selection || !worktree) return { outcome: "not-listed", message: "That worktree is no longer listed. The files were not listed." };
		return engine.listWorktreeFiles({ repository: selection.repository, worktree: worktree.path, ignored });
	}

	/** The lines of a worktree's files that hold a text. Never throws. */
	async function searchWorktreeText(worktreeId: string, query: string, wholeWord = false): Promise<WorktreeTextSearchResult> {
		const selection = selectionFor(state.repositories, worktreeId);
		const worktree = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		if (!selection || !worktree) return { outcome: "not-listed", message: "That worktree is no longer listed. The files were not searched." };
		return engine.searchWorktreeText({ repository: selection.repository, worktree: worktree.path, query, ...(wholeWord ? { wholeWord } : {}) });
	}

	/** Who last changed a line of an open file. Never throws. */
	async function blameLine(fileId: string, shown: string, line: number): Promise<LineBlameResult> {
		const view = state.files[fileId];
		const text = view === undefined || view.outside ? null : shownTextForGit(view, shown);
		if (view === undefined || text === null) return { outcome: "unknown", message: "The file is not one of a worktree that shows as text." };
		return engine.blameLine({ repository: view.repository, worktree: view.worktreePath, path: view.path, text, line });
	}

	/** Terminal path clicks are latest reads, so only the last one's lookup opens anything. */
	const terminalPathClicks = latestRead();

	async function openTerminalPath(worktreeId: string, path: string, at: { line: number; column: number | null } | undefined, shellFolder: string | null): Promise<void> {
		const click = terminalPathClicks.begin();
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
		if (!click.latest() || selectionFor(state.repositories, worktreeId) === null) return;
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
			const preview = open.preview && !keepsTab(sticky);
			const files = goTo !== open.goTo || mode !== open.mode || preview !== open.preview ? { files: { ...state.files, [open.id]: { ...open, goTo, mode, preview } } } : {};
			editorJumps.opened(worktreeId, jump);
			update({ ...docShown(worktreeId, open.id), ...files });
			return;
		}
		// A single click opens in the pane's preview tab, in place of what it showed; a double click, or the setting Opening a file (issue 910), opens a tab of its own.
		const keep = keepsTab(sticky);
		const id = (keep ? null : previewToReplace(worktreeId)) ?? newDocId();
		const view = newFileView({ id, worktree: worktreeId, preview: !keep, repository: selection.repository, worktreePath: worktree.path, path, wanted, outside: outside !== null, place });
		const rest = withoutDoc(id);
		editorJumps.opened(worktreeId, jump);
		update({ ...docShown(worktreeId, id), diffs: rest.diffs, commitDiffs: rest.commitDiffs, files: { ...rest.files, [id]: view } });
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
			await Promise.all(notedFiles(notes).map(({ comparison, file }) => changesView.checkNotes(found.repository, worktreeId, comparison, file)));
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

	/** Through the Changes view (see ./changes-view.ts). */
	function readChanges(repositoryPath: string, worktreeId: string, options: ReadChangesOptions = {}): Promise<void> {
		return changesView.read(repositoryPath, worktreeId, options);
	}

	const portReads = latestReads<string>();
	async function readPorts(repositoryPath: string, worktreeId: string): Promise<void> {
		const worktree = worktreeOf(repositoryPath, worktreeId);
		if (!worktree) return;
		const { stale, outcome } = await portReads.read(worktree.path, () => engine.readPorts({ repository: repositoryPath, worktree: worktree.path }));
		// Not heard: the last answer stays, and the next trigger asks again.
		if (stale || !outcome.ok) return;
		const answer = outcome.answer;
		if (answer.outcome === "hidden") return;
		update({
			ports: { ...state.ports, [worktree.path]: answer },
			...(answer.outcome === "read" ? { portClashes: answer.clashes } : {}),
		});
	}

	const chopsReads = latestRead();
	async function readChops(repositoryPath: string): Promise<void> {
		const reading = chopsReads.begin();
		if (state.chops?.repository !== repositoryPath) update({ chops: { repository: repositoryPath, list: null } });
		const answer = await engine.listChops({ repository: repositoryPath });
		if (!reading.latest() || state.chops?.repository !== repositoryPath) return;
		update({ chops: { repository: repositoryPath, list: answer } });
	}

	/** The latest read of each repository's workflows for the Workflows view, so an earlier answer never covers a later one. */
	const workflowListReads = latestReads<string>();

	const botsListReads = latestReads<string>();
	/** The latest read of each repository's bots, which an earlier one waits for once it is superseded. */
	const botsReads = new Map<string, Promise<BotList>>();
	/** Read a repository's bots into `bots`. A read superseded by a later one answers what the latest read gave. */
	function readBots(repositoryPath: string): Promise<BotList> {
		const reading = botsListReads.begin(repositoryPath);
		const read = (async (): Promise<BotList> => {
			const answer = await engine.listBots(repositoryPath);
			if (!reading.latest()) return botsReads.get(repositoryPath)!;
			update({ bots: { ...state.bots, [repositoryPath]: withBotList(state.bots[repositoryPath], answer) } });
			// The worktrees bots took and the skip lists are read with every list, so badges and Retry stay current; so are the Slack states.
			await Promise.all([readBotRecords(repositoryPath), readSlackStates(repositoryPath)]);
			botRunner?.listed(repositoryPath, answer);
			return answer;
		})();
		botsReads.set(repositoryPath, read);
		return read;
	}

	const slackReads = latestReads<string>();
	/** Read the Slack state of each bot with a `slack` block in the repository's latest list. A read superseded by a later one is dropped. */
	async function readSlackStates(repositoryPath: string): Promise<void> {
		const list = state.bots[repositoryPath]?.list ?? null;
		if (list?.state !== "listed") return;
		const reading = slackReads.begin(repositoryPath);
		const bots = list.slack ? slackBotsOf(list.bots) : [];
		const read = await Promise.all(bots.map(async ({ name, slack }): Promise<[string, SlackState][]> => {
			try {
				return [[name, await engine.slackState(repositoryPath, name, slack.app, slack.owner)]];
			} catch {
				// Kept as last read: the next read tries again.
				return [];
			}
		}));
		if (!reading.latest()) return;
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
	async function startBotAgentIn(repositoryPath: string, worktreePath: string, agent: string | null, byPerson = false): Promise<{ ok: true; session: string } | { ok: false; message: string }> {
		const request: OpenTerminalRequest = { repository: repositoryPath, worktree: worktreePath, cols: 80, rows: 24, ...(agent === null ? {} : { agent }) };
		let answer: OpenTerminalResult | null = null;
		await openTerminalInTurn(request, async () => answer = await engine.startBotAgent({ repository: repositoryPath, worktree: worktreePath, cols: 80, rows: 24, ...(byPerson ? { byPerson } : {}) }));
		const result = answer as OpenTerminalResult | null;
		if (result?.outcome === "opened") {
			botAgentSessions.set(worktreePath, result.session.id);
			// The engine kept that the agent started, which a phone shows the session by (issue 917).
			void readBotRecords(repositoryPath);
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
			...shownNow(state, session),
			terminalProblem: state.terminalProblem?.worktree === worktreeId ? null : state.terminalProblem,
		});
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
	 * tab. A double click (`sticky`), or the setting Opening a file, keeps the
	 * tab, but not when `into` names one, which stays as it was: a step in it,
	 * or a tab shown again with no file opened. A kept tab stays kept.
	 */
	function diffTabShowing(worktreeId: string, file: DiffTab["file"], sticky: boolean, into: string | undefined): Partial<AppState> {
		const open = Object.values(state.diffs).find(candidate => candidate.worktree === worktreeId && sameFileChange(candidate.file, file));
		const stepsInto = into !== undefined && state.diffs[into] !== undefined;
		const keep = sticky || (!stepsInto && keepsTab(false));
		const id = open?.id ?? (stepsInto ? into : null) ?? (keep ? null : previewToReplace(worktreeId)) ?? newDocId();
		const kept = keep || (open ?? state.diffs[id])?.preview === false;
		const { files, commitDiffs } = withoutDoc(id);
		return { ...docShown(worktreeId, id), files, commitDiffs, diffs: { ...state.diffs, [id]: { id, worktree: worktreeId, file, preview: !kept } } };
	}

	/**
	 * Open a changed file's diff in a diff tab and show it: the tab that
	 * shows it already, else `into` (a diff tab a step moves on), else the
	 * focused pane's preview tab for a single click, unless the setting Opening
	 * a file keeps each in its own, else a new tab.
	 */
	async function selectChangedFile(file: FileChangeTarget, sticky = false, into?: string): Promise<void> {
		const view = state.changes;
		if (!view?.files?.some(candidate => sameFileChange(candidate, file))) return;
		const worktree = worktreeOf(view.repository, view.worktree);
		if (!worktree) return;
		const selected = { area: file.area, path: file.path, previousPath: file.previousPath };
		letNoteGoUnlessIn(view.worktree, selected);
		await changesView.selectFile(selected, diffTabShowing(view.worktree, selected, sticky, into));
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
		return closedDocsIn(state, Object.values(state.diffs).filter(tab => tab.worktree === worktreeId).map(tab => tab.id));
	}

	function closeDiff(id: string): void {
		const tab = state.diffs[id];
		if (!tab) return;
		const patch = closedDoc(id);
		// The diff read is of this tab's file: no other tab shows it.
		const reading = state.changes?.worktree === tab.worktree && state.changes.selected !== null && sameFileChange(state.changes.selected, tab.file);
		// Dropping the selection updates at once, before the lines below read the tabs.
		void (reading ? changesView.selectFile(null, patch) : update(patch));
		// A diff tab that shows now reads its own diff, or one in sight in another pane does.
		const shown = state.diffs[state.shownDocs[tab.worktree] ?? ""];
		if (shown && state.changes?.worktree === tab.worktree) void selectChangedFile(shown.file, false, shown.id);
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
		const file = view.files.find(candidate => sameFileChange(candidate, tabs[0]!.file));
		if (file) void changesView.selectFile(file);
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
		await changesView.readAfresh(view.repository, view.worktree, closedDiffs(view.worktree));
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
		else update({ shownSessions: { ...state.shownSessions, [session.worktree]: session.id }, ...chipOverDocs(state, session.worktree) });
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
				backupAsks.replaced();
				if (Object.keys(state.backups).length > 0) update({ backups: {} });
				arenaSessions.forget();
				// Another Timber may have __app-review where the last one had not.
				reviewTabs.forgetSupport();
			}
			if (timberReady(state) && !wasReady) void reloadAll("all");
			else if (timberReady(state)) {
				catchUpBackups();
				arenaSessions.catchUp();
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

	/**
	 * Drop what this window remembers of a repository that left the list, as the engine dropped it from the file: its
	 * collapsed group and dismissed setup prompt, its "Skip pull confirmation" and "Delete my review on Done" (so a Save of
	 * the Pull section cannot write them back), its default agent, its icon, and its port address.
	 */
	function forgetRepositoryHere(path: string): void {
		if (savedLayout) savedLayout = forgetRepository(savedLayout, path);
		update({
			layout: forgetRepository(state.layout, path),
			preferences: { ...state.preferences, pull: forgetPullRepository(state.preferences.pull, path), reviewDelete: forgetReviewDeleteRepository(state.preferences.reviewDelete, path), crews: forgetCrewRepository(state.preferences.crews, path) },
			repositoryAgents: state.repositoryAgents && forgetRepositoryAgent(state.repositoryAgents, path),
			sidebarIcons: withIcon(state.sidebarIcons, { kind: "repository", path }, null),
			portAddresses: withPortAddress(state.portAddresses, path, null),
		});
		reviewRuns.forget(path);
	}

	function removeRepository(path: string): Promise<void> {
		if (state.operations.some(operation => operation.kind === "remove-repository" && operation.repository === path)) return Promise.resolve();
		arrangement.beginRemoval();
		return track({ kind: "remove-repository", repository: path }, async () => {
			const name = state.repositories.find(repository => repository.path === path)?.name ?? null;
			try {
				const result = await engine.removeRepository(path);
				switch (result.outcome) {
					case "removed":
						update({ notice: null });
						forgetRepositoryHere(path);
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
			} finally {
				arrangement.endRemoval();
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
		return arrangement.moveRepositories(order, () => engine.reorderRepositories(order));
	}

	const changeGroups = arrangement.changeGroups;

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
		return arrangement.moveWorktrees(repository.path, order, () => engine.reorderWorktrees(repository.path, order));
	}

	/**
	 * Move a row of a repository to the place `placeOf` gives in the shown top-level order, as `moveBefore` takes it, or
	 * nowhere when it gives undefined. A row stays in its block, pinned or not (issue 848), and the whole top-level order
	 * is saved pinned first.
	 */
	function moveInBlock(repository: string, path: string, placeOf: (shown: string[], pins: readonly string[]) => string | null | undefined): Promise<void> {
		const listed = state.repositories.find(candidate => candidate.path === repository);
		if (!listed) return Promise.resolve();
		const shown = movableWorktrees(listed);
		if (!shown.includes(path)) return Promise.resolve();
		const place = placeOf(shown, pinsOf(state.layout, repository));
		return place === undefined ? Promise.resolve() : showWorktreeOrder(listed, moveBefore(shown, path, place));
	}

	/** Move a row before `before` in its block, or with null to the block's end. */
	function moveWorktree(repository: string, path: string, before: string | null): Promise<void> {
		return moveInBlock(repository, path, (shown, pins) => before === path ? undefined : beforeInOrder(shown, pins, path, before));
	}

	function stepWorktree(repository: string, path: string, step: -1 | 1): Promise<void> {
		return moveInBlock(repository, path, (shown, pins) => stepInBlock(shown, pins, path, step));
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
		try {
			result = await icons.change(() => engine.setSidebarIcon(target, choice), answer => {
				if (answer.outcome === "saved") update({ sidebarIcons: answer.icons });
			});
		} catch (error) {
			return { outcome: "failed", message: messageOf(error) };
		}
		return result;
	}

	async function setPortAddress(repository: string, template: string | null): Promise<PortAddressResult> {
		let result: PortAddressResult;
		try {
			result = await portAddresses.change(() => engine.setPortAddress(repository, template), answer => {
				if (answer.outcome === "saved") update({ portAddresses: answer.addresses });
			});
		} catch (error) {
			return { outcome: "failed", message: messageOf(error) };
		}
		return result;
	}

	async function changeTags(ask: () => Promise<SidebarTagsResult>, what: string): Promise<SidebarTagsResult> {
		let result: SidebarTagsResult;
		try {
			result = await tags.change(ask, answer => {
				if (answer.outcome === "saved") update({ sidebarTags: answer.tags });
			});
		} catch (error) {
			result = { outcome: "failed", message: messageOf(error) };
		}
		if (result.outcome !== "saved") showToast(describeTagsProblem(result, what), true);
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

	function select(worktreeId: string, tab: WorkspaceTab = state.tab): void {
		const selection = selectionFor(state.repositories, worktreeId);
		if (!selection) return;
		// Choosing a worktree puts the issues board or an arena's dashboard away, even the worktree that was selected under it.
		if (selection.worktree !== state.selection?.worktree) update({ selection, tab, main: null, noteInView: null });
		else if (state.main !== null || tab !== state.tab) update({ tab, main: null });
		openAgentListOf(selection);
		wakeShown(selection.worktree);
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
		const result = await engine.listIssues({ repository, list, tracker, ...narrowedBy(filters) });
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
		const result = await engine.listIssues({ repository, list: "open", tracker: view.tracker, label: read.label, ...narrowedBy(viewFilters(view)) });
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
		const result = await engine.listBoardFilters({ repository, tracker });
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
		const result = await engine.listSavedFilters({ repository, tracker });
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
		const result = await engine.listMilestones({ repository, tracker });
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

	// The Dispatch dialog and the issues board may ask at once: both then wait for the one read.
	const trackerReads = new Map<string, Promise<void>>();
	function trackersOnBoard(repository: string): Promise<void> {
		const running = trackerReads.get(repository) ?? readTrackersOnBoard(repository).finally(() => trackerReads.delete(repository));
		trackerReads.set(repository, running);
		return running;
	}

	async function readTrackersOnBoard(repository: string): Promise<void> {
		changeBoard(repository, board => withReading(board, "trackers"));
		const trackers = await engine.readIssueTrackers(repository);
		// A read that failed keeps the trackers read before, so the last list stays on screen.
		changeBoard(repository, board => ({ ...board, trackers: !trackers.ok && board.trackers?.ok ? board.trackers : trackers, reading: board.reading.filter(key => key !== "trackers") }));
	}

	async function openIssuesOnBoard(repository: string, tracker: IssueTracker): Promise<void> {
		const key = boardKey(tracker, "open");
		if (boardOf(repository).reading.includes(key)) return;
		changeBoard(repository, board => withReading(board, key));
		const result = await engine.listIssues({ repository, list: "open", tracker });
		changeBoard(repository, board => withRead(board, key, { result, at: Date.now() }));
	}

	// How many times the questions were heard, so the first answer never takes the place of a later one.
	let crewHeard = 0;
	// What was written for each question and not sent. Not state: nothing but the field it is typed in shows it.
	const crewDrafts = new Map<string, string>();
	let plansHeard = 0;
	const planDrafts = new Map<string, KeptPlanDraft>();

	function crewPlanChanged(view: CrewPlanView): void {
		plansHeard += 1;
		update({ crewPlans: { ...state.crewPlans, [view.repository]: view } });
	}

	async function readCrewPlan(repository: string): Promise<void> {
		const heard = plansHeard;
		const view = await engine.readCrewPlan(repository).catch(() => null);
		if (view !== null && heard === plansHeard) update({ crewPlans: { ...state.crewPlans, [repository]: view } });
	}

	/** A decision nobody heard back from is refused with why, so the card asks the person to look before pressing again. */
	const decided = (answer: Promise<CrewDecisionAnswer>): Promise<CrewDecisionAnswer> =>
		answer.catch((error: unknown): CrewDecisionAnswer => ({ outcome: "refused", message: `${unheard("the decision", error)}. Look at the board before trying again.` }));

	async function decideCrewPlan(decision: CrewPlanDecision): Promise<CrewDecisionAnswer> {
		const answer = await decided(engine.decideCrewPlan(decision));
		if (answer.outcome === "done") planDrafts.delete(decision.repository);
		return answer;
	}

	function crewQuestionsChanged(crewQuestions: readonly CrewQuestion[]): void {
		crewHeard += 1;
		update({ crewQuestions });
	}

	async function readCrewQuestions(): Promise<void> {
		const heard = crewHeard;
		const answer = await engine.readCrewQuestions().catch(() => null);
		if (answer !== null && heard === crewHeard) update({ crewQuestions: answer });
	}

	async function answerCrewQuestion(request: CrewAnswerRequest): Promise<CrewAnswerResult> {
		const result = await engine.answerCrewQuestion(request)
			.catch((): CrewAnswerResult => ({ outcome: "refused", message: "Timber did not hear whether the answer arrived." }));
		if (result.outcome === "sent") crewDrafts.delete(request.id);
		return result;
	}

	// How many times where Dispatch stands was heard, so an answer asked for before the latest never takes its place.
	let dispatchesHeard = 0;
	// The failures dismissed in this window, until it reloads. One the main process no longer has is forgotten, so it shows when it happens again.
	const dismissedFailures = new Map<string, DispatchFailure[]>();
	function keepDispatches(repository: string, next: DispatchState): void {
		const dismissed = (dismissedFailures.get(repository) ?? []).filter(failure => next.failures.some(other => sameFailure(failure, other)));
		dismissedFailures.set(repository, dismissed);
		update({ dispatches: { ...state.dispatches, [repository]: { ...next, failures: next.failures.filter(failure => !dismissed.some(other => sameFailure(failure, other))) } } });
	}

	function dismissDispatchFailure(repository: string, failure: DispatchFailure): void {
		const known = state.dispatches[repository];
		if (known === undefined) return;
		dismissedFailures.set(repository, [...dismissedFailures.get(repository) ?? [], failure]);
		update({ dispatches: { ...state.dispatches, [repository]: { ...known, failures: known.failures.filter(other => !sameFailure(failure, other)) } } });
	}

	/**
	 * A quick fix is a worker only by what the app saved (issue 1233), so the
	 * sidebar's count needs that before any board opens. What the main process
	 * told before the window heard it is read here.
	 */
	function catchUpDispatches(): void {
		if (!state.preferences.showOrchestration) return;
		for (const { path } of state.repositories) if (state.dispatches[path] === undefined) void readDispatches(path);
	}

	async function readDispatches(repository: string): Promise<void> {
		const heard = dispatchesHeard;
		const answer = await engine.readDispatches(repository).catch(() => null);
		if (answer !== null && heard === dispatchesHeard) keepDispatches(repository, answer);
	}

	function dispatchesChanged(next: DispatchState): void {
		const { repository } = next;
		dispatchesHeard += 1;
		const known = state.dispatches[repository]?.failures ?? [];
		keepDispatches(repository, next);
		// The board names what failed. With something else on screen, a toast does.
		if (orchestrationShown(onScreen(state)) === repository) return;
		const worktrees = state.repositories.find(candidate => candidate.path === repository)?.worktrees ?? [];
		const fresh = state.dispatches[repository]!.failures.find(failure => !known.some(before => sameFailure(before, failure)));
		if (fresh !== undefined) showToast(describeDispatchFailure(fresh, worktrees), true);
	}

	async function dispatchIssues(request: DispatchRequest): Promise<string | null> {
		try {
			const answer = await engine.dispatchIssues(request);
			return answer.outcome === "refused" ? answer.message : null;
		} catch (error) {
			return `${unheard("the dispatch", error)}. Some of it may have started: look at the board before trying again.`;
		}
	}

	/** Hold the plan being sent, for the Plan box; a plain Start sends none, so an earlier one is let go. */
	function keepPlan(repository: string, plan: OrchestratorPlan | null): void {
		const { [repository]: _earlier, ...others } = state.orchestratorPlans;
		update({ orchestratorPlans: plan === null ? others : { ...others, [repository]: plan } });
	}

	async function runOrchestrator(repository: string, target: OrchestratorTarget, plan: OrchestratorPlan | null): Promise<string | null> {
		keepPlan(repository, plan);
		if (target.kind === "running") return plan === null ? null : sendPlan(repository, target.session.id, plan);
		return startOrchestrator(repository, target, plan);
	}

	/** Start a new orchestrator, or wake its sleeping chip. */
	async function startOrchestrator(repository: string, target: Exclude<OrchestratorTarget, { kind: "running" }>, plan: OrchestratorPlan | null): Promise<string | null> {
		const orchestrator = plan === null ? {} : { plan };
		const before = state.terminalProblem;
		const opened = target.kind === "new"
			? await openTerminalInTurn({ repository, worktree: repository, cols: 80, rows: 24, agent: target.agent, ...choiceOf(target), orchestrator })
			: await terminalSessions.wakeFromBoard(target.chip.id, plan === null ? {} : { orchestrator });
		if (opened !== null) return null;
		return state.terminalProblem !== null && state.terminalProblem !== before ? state.terminalProblem.message : ORCHESTRATOR_TEXT.failed;
	}

	async function sendPlan(repository: string, session: string, plan: OrchestratorPlan): Promise<string | null> {
		try {
			const sent = await engine.planWithOrchestrator({ repository, session, ...plan });
			if (sent.outcome !== "pasted") return sent.message;
			// The Plan box says to press Enter; the session is shown for it.
			if (sent.waitsForEnter) revealSession(session);
			return null;
		} catch (error) {
			return `${unheard("the plan", error)}. Look at the orchestrator before sending it again.`;
		}
	}

	async function changeDispatchQueue(repository: string, change: DispatchQueueChange): Promise<void> {
		const refusal = await engine.changeDispatchQueue({ repository, change }).then(
			answer => answer.outcome === "refused" ? answer.message : null,
			(error: unknown) => `${unheard("the change to the queue", error)}. Look at the board before trying again.`,
		);
		if (refusal !== null) showToast(refusal, true);
	}

	const refreshingTrackers = new Set<string>();
	async function refreshBoard(repository: string): Promise<void> {
		if (refreshingTrackers.has(repository)) return;
		refreshingTrackers.add(repository);
		await trackersOnBoard(repository).finally(() => refreshingTrackers.delete(repository));
		// The Project's statuses are read again with the next list.
		changeBoard(repository, board => withMovesForgotten({ ...board, statusesFresh: false }));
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
		const result = await engine.listIssuePeople({ repository, tracker });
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
		const result = await engine.readIssueDetails({ repository, tracker, key });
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
		const result = await engine.readMoveSupport(repository, tracker);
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

	async function applyDone(request: DoneApplyRequest): Promise<DoneApplyResult> {
		// Read before the list is read again, which no longer has the worktree.
		const ending = () => closeTerminalsOf(request.repository, request.path);
		try {
			const result = await engine.applyDone(request);
			if (doneRemovedWorktree(result)) ending();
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

	function cleanUpMerged(request: { repository: string; items: CleanUpItems; picked?: boolean }): Promise<void> {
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
		const picked = request.picked ?? false;
		const run = before ? before.catch(() => {}).then(() => runCleanUp(repository, items, picked)) : runCleanUp(repository, items, picked);
		lastCleanUp = run;
		void run.catch(() => {}).finally(() => {
			if (lastCleanUp === run) lastCleanUp = null;
		});
		return run;
	}

	/** Remove the items one at a time. `picked`: they were picked rows (issue 849), whose toast names each that was not removed. */
	async function runCleanUp(repository: string, items: CleanUpItems, picked: boolean): Promise<void> {
		const queued = new Set(items.map(item => item.worktree.path));
		const name = state.repositories.find(candidate => candidate.path === repository)?.name ?? repository;
		const tally: RemovalTally = { removed: 0, failed: [], reviewsLeft: [] };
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
				if (result) countRemoval(tally, worktreeLabel(worktree), result, item.shown);
			}
		} finally {
			// Whatever is still queued, for example after the repository left the list, is not waiting for anything.
			if (queued.size > 0) update({ removals: state.removals.filter(removal => removal.repository !== repository || !queued.has(removal.worktree.path) || removal.status.kind !== "waiting") });
		}
		announceRemovals(name, tally, picked);
	}

	/** The one toast once a run of removals ended, unless it removed nothing and failed nothing. Picked worktrees' names each that failed, and both name each review not deleted. */
	function announceRemovals(repository: string, { removed, failed, reviewsLeft }: RemovalTally, picked: boolean): void {
		if (removed + failed.length === 0) return;
		const ended = picked ? describePickedEnded("done", repository, removed, failed) : describeCleanUpEnded(repository, removed, failed.length);
		const reviews = describeReviewsLeft(reviewsLeft);
		showToast(reviews === null ? ended : `${ended} ${reviews}`, failed.length > 0 || reviews !== null);
	}

	async function sleepPicked(request: { action: "snooze" | "wake"; repository: string; worktrees: readonly string[] }): Promise<void> {
		const { action, repository } = request;
		const name = state.repositories.find(candidate => candidate.path === repository)?.name ?? repository;
		const listed = (id: string) => state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(worktree => worktree.id === id);
		let worked = 0;
		const failed: string[] = [];
		for (const id of request.worktrees) {
			const worktree = listed(id);
			if (!worktree) continue;
			let reason: string | null;
			try {
				reason = action === "snooze" ? await snoozeWorktree(id, true) : await wakeWorktree(id);
			} catch (error) {
				reason = messageOf(error);
			}
			if (reason === null) worked++;
			else failed.push(`${worktreeLabel(worktree)} (${reason.replace(/\.$/, "")})`);
		}
		if (worked + failed.length > 0) showToast(describePickedEnded(action, name, worked, failed), failed.length > 0);
	}

	function dismissRemoval(repository: string, path: string): void {
		const removal = removalAt(state, repository, path);
		if (removal?.status.kind === "failed") update({ removals: state.removals.filter(candidate => candidate !== removal) });
	}

	/** The selected worktree's id, or null. */
	function selectedId(): string | null {
		return state.selection?.worktree ?? null;
	}

	/** Whether Timber is removing the listed worktree with this identity. */
	function removingId(repository: string, worktreeId: string): boolean {
		const worktree = state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		return worktree !== undefined && isBeingRemoved(state, repository, worktree.path);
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
			const presented = presentSyncResult("pull", label, upstream, ended);
			if (presented.ok) {
				showToast(presented.toast, presented.problem === true);
				return;
			}
			if (ended.outcome === "done") return;
			// The dialog has nothing to show for a worktree that left the list, so the toast says what Git said then too.
			const free = (state.dialog === null || state.dialog.kind === "palette") && state.quitRequest === null;
			if (free && worktreeOf(request.repository, request.worktree) !== null) update({ dialog: { ...request, ended } });
			else showToast(`${SYNC_ACTION_WORDS.pull.failureTitle} into ${label}. ${presented.failure.diagnostic}`, true);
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
		await changesView.readAfresh(request.repository, worktree.id);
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
		return engine.listReviews({ repository });
	}

	async function deleteReview(request: ReviewDeleteRequest): Promise<ReviewDeleteResult> {
		try {
			return await engine.deleteReview(request);
		} catch (error) {
			return { ok: false, message: notHeard("how the deletion ended", error, ". What it did is unknown: list the reviews again to see.") };
		}
	}

	/** Deleting several reviews in one go (see ./review-runs.ts). */
	const reviewRuns = createReviewRuns({ state: () => state, update, deleteReview, showToast });

	/** Keep whether a repository's agent starts by itself, as last read, or forget it when the read failed, so the footer says both ways. */
	function keepAgentStarts(repositoryPath: string, starts: boolean | undefined): void {
		const { [repositoryPath]: _, ...others } = state.agentStarts;
		update({ agentStarts: starts === undefined ? others : { ...others, [repositoryPath]: starts } });
	}

	async function signInAgent(request: { agent: string; shown: string; repository: string; worktree: string }, from: "settings" | "new-worktree"): Promise<void> {
		const worktree = worktreeAt(request.repository, request.worktree);
		if (!worktree) {
			showToast(`${request.worktree} is not in the list now, so the login of ${request.agent} was not started.`, true);
			return;
		}
		const dialog = state.dialog;
		const waiting = from === "new-worktree" && dialog?.kind === "new-worktree" ? { dialog, session: null } : null;
		// The dialog leaves `dialog`, so the window is not held as by an open one, and waits, still drawn but closed, in `signInWait`.
		update({ dialog: null, signInWait: waiting, tab: "workspace" });
		wantTerminalFocus(worktree.id);
		select(worktree.id);
		const id = await openTerminal({ repository: request.repository, worktree: worktree.path, cols: 80, rows: 24, signIn: { agent: request.agent, shown: request.shown } });
		if (id === null) {
			const problem = state.terminalProblem?.agent === `Sign in to ${request.agent}` ? " The terminal pane says why." : "";
			showToast(`The login of ${request.agent} did not start.${problem}`, true);
		}
		const still = waiting !== null && state.signInWait?.dialog === waiting.dialog;
		if (!still) return;
		// It may have ended already while the answer was on its way, or never started: the dialog shows again at once.
		const running = id !== null && state.terminals.some(session => session.id === id && session.state.kind === "running");
		if (running) update({ signInWait: { dialog: waiting.dialog, session: id } });
		else showWaitingDialog();
	}

	/** Show the dialog a login put aside again, unless another dialog took its place meanwhile. */
	function showWaitingDialog(): void {
		const waiting = state.signInWait;
		if (waiting === null) return;
		update({ signInWait: null, ...(state.dialog === null ? { dialog: waiting.dialog } : {}) });
	}

	/** When a login that Sign in started ends or is closed: ask again whether each agent is signed in, and show the dialog it put aside. */
	function signInEnded(before: TerminalSession | undefined, change: TerminalChange): void {
		if (before?.kind !== "sign-in" || before.state.kind !== "running" || change.session?.state.kind === "running") return;
		if (state.signInWait?.session === change.id) showWaitingDialog();
		void loadAgentSignIns(0);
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

	/** Timber's workflows for a handoff whose record names one while Timber wanted its agent, or null: none read, or a read that failed. */
	async function handoffWorkflows(handoff: WorktreeHandoff): Promise<WorkflowList | null> {
		if (!handoff.agent || handoff.workflow === undefined) return null;
		return engine.listWorkflows(handoff.repository).catch(() => null);
	}

	/**
	 * Open the session of a worktree that `timber new` in a terminal handed
	 * over, as the New worktree dialog does: select it, show the Workspace
	 * tab, and start the default agent (the one the repository names, or the
	 * first saved agent found, looked for again now) when Timber wanted its agent, or a shell, with a toast
	 * when the shell opened in place of the agent. When the record names a workflow that Timber's list,
	 * read beside it, says sets its own agent, that agent starts instead, with the default agent as its
	 * fallback (`handoffSession`). The repository is read again first, since the worktree is new.
	 * When Timber left setup to the app, the Setup session starts first, as
	 * the dialog's does, then the agent or the shell.
	 * Only a worktree in the list opens; otherwise a toast says how to open it.
	 * The terminal it was typed in is left alone.
	 */
	async function takeHandoff(handoff: WorktreeHandoff): Promise<void> {
		// The agents are looked for again beside the read, so the default agent is the one there now, and a named workflow's agent is read beside both.
		const listed = state.repositories.some(repository => repository.path === handoff.repository);
		const [, , workflows] = await Promise.all([
			listed ? reloadOne(handoff.repository) : null,
			handoff.agent ? locateAgents() : null,
			listed ? handoffWorkflows(handoff) : null,
		]);
		const worktree = state.repositories.find(repository => repository.path === handoff.repository)?.worktrees.find(candidate => candidate.path === handoff.worktree);
		if (!worktree) {
			showToast(describeHandoffNotListed(handoff), true);
			return;
		}
		const session = handoffSession(handoff, state.preferences.agents, state.agentLocations, repositoryPick(state, handoff.repository), workflows);
		const opening = handoffSessions(handoff, session);
		if (opening.kind === "shell") openTerminalIn(handoff.repository, worktree.path);
		else startSessionsIn(handoff.repository, { id: worktree.id, path: worktree.path, branch: worktree.branch }, opening.sessions);
		if (session.kind === "terminal" && session.toast !== null) showToast(session.toast, true);
	}

	function showSession(id: string, wake = true): void {
		const doc = docById(state, id);
		if (doc !== null) return showDoc(doc.kind === "file" ? doc.view.worktree : doc.diff.worktree, id);
		const chip = chipToShow(state, id);
		if (!chip) return;
		const { worktree, sleeping } = chip;
		// A file or diff tab that showed gives way to the chip.
		const docs = chipOverDocs(state, worktree);
		if (state.shownSessions[worktree] === id) return docs.shownDocs ? update(docs) : undefined;
		update({ shownSessions: { ...state.shownSessions, [worktree]: id }, ...docs });
		// Showing a sleeping chip starts it, unless it was put to sleep or its worktree is snoozed (issue 533).
		if (sleeping && wake && !staysAsleep(state, sleeping)) void wakeChip(id);
	}

	/** A file or diff tab shows in its worktree's panes, as a click on it or a key asks. A diff tab reads its diff. */
	function showDoc(worktreeId: string, id: string): void {
		if (state.shownDocs[worktreeId] !== id) update({ shownDocs: { ...state.shownDocs, [worktreeId]: id } });
		const diff = state.diffs[id];
		const view = state.changes;
		if (diff && view?.worktree === worktreeId && !(view.selected !== null && sameFileChange(view.selected, diff.file))) void selectChangedFile(diff.file, false, id);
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
		const chip = chipToShow(state, id);
		const selection = chip && selectionFor(state.repositories, chip.worktree);
		if (!chip || !selection) return;
		const { worktree, sleeping } = chip;
		const { layout, opened } = layoutRevealing(selection);
		// Showing a session puts any issues board or arena's dashboard away, so the session is what shows.
		// One update, so the sidebar draws the selection and the opened layout together.
		update({ selection, main: null, tab: "workspace", shownSessions: { ...state.shownSessions, [worktree]: id }, ...chipOverDocs(state, worktree), layout });
		// After it shows: with several panes, only the shown session's terminal takes the keyboard, so asked before, another pane's would.
		// A sleeping chip starts, unless it was put to sleep (issue 533), and its terminal takes the wish once it shows (issue 1008).
		const asleep = sleeping !== undefined && staysAsleep(state, sleeping);
		// No terminal shows for a chip that stays asleep, so it asks for nothing, which would wait for a later one.
		if (!asleep) wantTerminalFocus(worktree);
		if (sleeping && !asleep) void wakeChip(id);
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
		fileTree.repositoryChanged(path);
	}

	/** Sessions that had a phone's own width (issue 1161), until they are used here. */
	const hadPhoneWidth = new Set<string>();

	/** A session started, changed, or ended, once the first list of sessions answered. */
	function terminalChanged(change: TerminalChange): void {
		const stopped = timberSessionStopped(state.terminals, change);
		const sessionBefore = state.terminals.find(session => session.id === change.id);
		const promptBefore = sessionBefore?.prompt;
		fetchIfTurnEnded(sessionBefore, change.session);
		if (phoneWidthWent(sessionBefore, change.session)) hadPhoneWidth.add(change.id);
		// A hook is checked again when a session of its agent starts, so Settings never shows an old answer.
		const isNew = change.session !== null && !state.terminals.some(session => session.id === change.id);
		if (isNew && change.session?.program !== undefined && hookedAgent(change.session.program) !== null) void loadStatusHooks();
		if (change.session) update({ terminals: withTerminal(state.terminals, change.id, change.session) });
		else update(withoutSession(state, change.id));
		settleSetupEnding(change);
		signInEnded(sessionBefore, change);
		botSessionChanged(change.session ?? sessionBefore);
		// A new agent's prompt went, or could not: say so, since the person may be looking elsewhere.
		const prompt = change.session?.prompt;
		if (change.session === null) forgetReviewOf(change.id);
		if (prompt && promptBefore?.state === "pending" && prompt.state !== "pending") promptWent(change.id, change.session!, prompt);
		// What a Timber session such as setup or resolving a rebase changed shows in the repositories. Read them all again,
		// since how it ended does not say which ones it touched.
		if (stopped) void reloadAll("all");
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

	function appUpdateChanged(next: AppUpdateState): void {
		appUpdateChanges += 1;
		// Another version is on its way, so what Restart to update said about the last one is old.
		update(next.kind === "downloading" ? { appUpdate: next, appUpdateStep: { kind: "offer" } } : { appUpdate: next });
	}

	function speechChanged(next: SpeechStatus): void {
		speechChanges += 1;
		update({ speech: next });
	}

	/** Show what the engine answers about speech, unless a change heard meanwhile is newer. */
	async function askSpeech(ask: () => Promise<SpeechStatus>): Promise<void> {
		const heardBefore = speechChanges;
		const speech = await ask();
		if (speechChanges === heardBefore) update({ speech });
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
		void askSpeech(() => engine.speechStatus()).catch(() => {
			// Settings, Speech shows it as off until something changes.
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
		terminalSessions.listed();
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
		// A dialog put aside for a login does not come back over one opened since (issue 348).
		if (state.signInWait !== null) update({ signInWait: null });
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
			// Told even when nothing is unsaved: after a reload the main process still has what the page before it said.
			reportUnsaved();
			let heard: TerminalChange[] | null = [];
			const stops = [
				// The main checkout's chops file changed: list them again, if they are on screen.
				engine.onChopsChanged(repository => {
					if (state.chops?.repository === repository) void readChops(repository);
				}),
				engine.onRepositoryChanged(repositoryChanged),
				engine.onDispatchesChanged(dispatchesChanged),
				engine.onCrewQuestionsChanged(crewQuestionsChanged),
				engine.onCrewPlanChanged(crewPlanChanged),
				// A folder the file explorer shows changed: read it again, if it still shows.
				engine.onWorktreeFolderChanged(change => fileTree.heard(change)),
				// A file a file tab shows changed on disk: check the shown files (issues 923 and 1041).
				engine.onShownFileNews(news => fileViewer.heard(news)),
				engine.onTerminalChanged(change => {
					// Until the first list answers, changes wait, and are applied on top of it.
					if (heard !== null) return void heard.push(change);
					terminalChanged(change);
				}),
				engine.onTerminalOutput(terminalOutput),
				engine.onQuitRequested(request => {
					// Review text being typed is saved now: quitting would lose it, and the question says while it saves.
					reviewTabs.leaveText();
					update({ quitRequest: request });
				}),
				// A phone asked to keep an attempt (issue 920): the same pick as the dialog's.
				engine.onPickAsked(request => arenaSessions.pickAsked(request)),
				engine.onSessionsSlept(sessionsSlept),
				engine.onSavedSessionsHandedOver(savedSessionsHandedOver),
				engine.onShowSession(id => revealSession(id)),
				engine.onReviewLinkArrived(() => void reviewLinks.arrived()),
				// What a Slack bot did goes in its log: who called it or was refused, and its replies. Never a message's text.
				engine.onSlackActivity(activity => noteBot(activity.repository, activity.bot, describeSlackActivity(activity))),
				// A Slack bot lost or found Slack: read the states again (issue 921).
				engine.onSlackStateChanged(repository => void readSlackStates(repository)),
				engine.onWorktreeHandedOff(handoff => void takeHandoff(handoff)),
				// A newer Timber release came out: ask for the status again, so the banner shows.
				engine.onTimberChanged(() => void findTimber(() => engine.timberStatus())),
				engine.onAppUpdateChanged(appUpdateChanged),
				engine.onSpeechChanged(speechChanged),
				// A Slack message called an issue-mode bot: make its issue and take it (issue 673).
				engine.onSlackCall(call => void slackItems.called(call)),
				engine.onFetchChanged(status => {
					heardFetches.add(status.repository);
					showFetch(status);
				}),
				// The settings file holds the tags and header colors, the order of the list and of each repository's worktrees, and the
				// groups, and a phone changes them too (issues 867, 913): take the tags at once and drop a read of them asked for before the
				// event, and show the order and groups unless a move of this window's own is unsaved (then once it is). This window's own
				// save fires the event as well, with what is already shown, so nothing changes then. The saved tags (`state.tags`, the
				// preferences) are left alone: this window reads them itself. A phone adds and removes repositories too (issue 914), so a
				// list with other repositories in it is read again.
				engine.onSidebarChanged(heard => {
					tags.answered();
					update({ sidebarTags: heard.sidebarTags });
					arrangement.hear(heard);
				}),
				// A phone created a pull request or pushed: read that repository's pull requests again, as after this window's own.
				engine.onPullRequestsChanged(repository => void refreshPullRequests(repository)),
				// A phone turned a bot on or off, or shows the bots (issue 917): the row, the runner, and what the phones see follow the read.
				engine.onBotsChanged(repository => {
					if (state.repositories.some(each => each.path === repository)) void readBots(repository);
				}),
			];
			// What was heard while the first answer was on its way is newer than it.
			const heardFetches = new Set<string>();
			readFetchStatuses(heardFetches);
			void loadLayout();
			void loadPreferences();
			void locateAgents();
			void loadAgentUsage();
			void findTimber(() => engine.timberStatus());
			// Entries an earlier version left for Gemini CLI, whose hook the app no longer offers: a banner offers to take them out (issue 1061).
			void loadRetiredHook();
			readAppVersion();
			// Questions asked before this window loaded, as after a reload or a restart.
			void readCrewQuestions();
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
			const stopPaneSaves = paneSaves.start();
			return () => {
				stopPaneSaves();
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
		setPinned(repository, worktree, pinned) {
			showLayout(choosePinned(state.layout, repository, worktree, pinned));
		},
		setSidebarFilters(filters) {
			showLayout(chooseSidebarFilters(state.layout, filters));
		},
		toggleSnoozedFilter() {
			showLayout(chooseSidebarFilters(state.layout, { ...state.layout.sidebarFilters, hideSnoozed: !state.layout.sidebarFilters.hideSnoozed }));
		},
		clearGroupNameProblem() {
			if (state.groupNameProblem) update({ groupNameProblem: null });
		},
		dismissNotice() {
			if (state.notice) update({ notice: null });
		},
		select: worktreeId => select(worktreeId),
		showWorktree: worktreeId => select(worktreeId, "workspace"),
		showReview,
		showArena: (repository, arena) => arenaSessions.showArena(repository, arena),
		openBoard(repository) {
			if (!state.repositories.some(candidate => candidate.path === repository)) return;
			if (state.main?.kind !== "board" || state.main.repository !== repository) update({ main: { kind: "board", repository } });
			void refreshBoard(repository);
		},
		openOrchestration(repository) {
			if (!state.preferences.showOrchestration || !state.repositories.some(candidate => candidate.path === repository)) return;
			if (state.main?.kind !== "orchestration" || state.main.repository !== repository) update({ main: { kind: "orchestration", repository } });
			void readDispatches(repository);
			// What the waiting issues wait for may have changed since. Nobody asked for it, so a failure says nothing.
			void engine.changeDispatchQueue({ repository, change: { kind: "recheck" } }).catch(() => {});
		},
		dispatchIssues,
		runOrchestrator,
		changeDispatchQueue,
		readEveryDispatch: async () => void await Promise.all(state.repositories.map(({ path }) => readDispatches(path))),
		dismissDispatchFailure,
		answerCrewQuestion,
		readCrewPlan,
		decideCrewPlan,
		decideCrewTask: decision => decided(engine.decideCrewTask(decision)),
		pauseCrew: request => decided(engine.pauseCrew(request)),
		crewPlanDraft: repository => planDrafts.get(repository),
		keepCrewPlanDraft: (repository, kept) => void planDrafts.set(repository, kept),
		crewDraft: question => crewDrafts.get(question) ?? "",
		keepCrewDraft: (question, text) => void (text === "" ? crewDrafts.delete(question) : crewDrafts.set(question, text)),
		readBoardTrackers: trackersOnBoard,
		readOpenIssues: openIssuesOnBoard,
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
		async readBase(request) {
			try {
				return await engine.readBase(request);
			} catch {
				return null;
			}
		},
		async fetchBaseBranch(request) {
			try {
				return await engine.fetchBaseBranch(request);
			} catch (error) {
				return { outcome: "failed", message: `Could not fetch the base: ${messageOf(error)}.` };
			}
		},
		syncBase: request => syncBase(request),
		listWorkflows: repository => engine.listWorkflows(repository),
		async readWorkflowList(repository) {
			const reading = workflowListReads.begin(repository);
			const list = await engine.listWorkflows(repository);
			if (reading.latest()) update({ workflowLists: { ...state.workflowLists, [repository]: list } });
		},
		readIssueTrackers: repository => suggestionCache.readTrackers(repository),
		keptIssueTrackers: repository => suggestionCache.keptTrackers(repository),
		keptSuggestionList: request => suggestionCache.keptList(request),
		readSuggestionList: request => suggestionCache.readList(request),
		listIssues: request => engine.listIssues(request),
		searchIssues: request => engine.searchIssues(request),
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
		setFolderOpen: (worktreeId, folder, open) => fileTree.toggle(worktreeId, folder, open),
		closeAllFolders: worktreeId => fileTree.closeAll(worktreeId),
		readFoldersAgain: worktreeId => fileTree.readShownFolders(worktreeId),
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
		setChangesSectionShown,
		setCommitDetailsOnHover,
		setPlanLimitsColors,
		locateAgents,
		loadAgentSignIns,
		signInAgent,
		loadAgentUsage,
		refreshAgentUsage: name => loadAgentUsage(0, name === undefined ? { fresh: true } : { fresh: true, name }),
		useUsageReset,
		loadAgentUsageKeys,
		setAgentUsageKey,
		loadStatusHooks,
		loadRetiredHook,
		removeRetiredHook,
		retiredHookLater() {
			if (!state.retiredHookLater) update({ retiredHookLater: true });
		},
		loadAgentSkill,
		changeAgentSkill,
		installStatusHook: request => changeStatusHook(request, "install"),
		removeStatusHook: request => changeStatusHook(request, "remove"),
		saveChopOrder,
		arrangeSidePanel,
		resetSidePanelOrder,
		remembersDialogs,
		dialogFrame,
		keepDialogFrame,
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
			const started = await startBotAgentIn(repository, worktree.path, bot.settings.agent, true);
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
			return engine.slackMembers(repository, bot);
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
		holdReviewText: (worktreeId, leave) => reviewTabs.holdText(worktreeId, leave),
		reviewPlace: (worktreeId, branch, round) => reviewTabs.place(worktreeId, branch, round),
		showReviewRound: (worktreeId, round) => reviewTabs.showRound(worktreeId, round),
		readReviewShot: (worktreeId, name) => reviewTabs.readShot(worktreeId, name),
		openReviewLine,
		reviewLineShown() {
			if (state.lineInView) update({ lineInView: null });
		},
		readTimberSettings: request => engine.readTimberSettings(request),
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
		checkTimberConnection: request => engine.checkTimberConnection(request),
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
		...commitGraph,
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
		listArenaPresets: repository => engine.listArenaPresets(repository),
		listArenaTools: repository => engine.listArenaTools(repository),
		listArenaModels: request => engine.listArenaModels(request),
		inspectArena: request => engine.inspectArena(request),
		newArena: (request, tag) => arenaSessions.newArena(request, tag),
		pickArena: request => arenaSessions.pickArena(request),
		startAttemptAgent: (request, stay) => arenaSessions.startAttemptAgent(request, stay),
		deleteBackup,
		listReviews,
		deleteReview,
		deleteReviews: reviewRuns.start,
		dismissReviewRun: reviewRuns.dismiss,
		openTerminalIn,
		copyWorktreePath,
		showInFileManager,
		resolveRebaseConflicts,
		sendRebaseConflicts,
		showSession,
		startSavedChip: wakeChip,
		checkSleepable,
		sleepSession,
		snoozeWorktree: worktreeId => snoozeWorktree(worktreeId).then(() => {}),
		wakeWorktree: worktreeId => wakeWorktree(worktreeId).then(() => {}),
		sleepPicked,
		revealSession,
		jumpToWaiting,
		jumpToWorking,
		stepSession,
		renameTerminal,
		closeTerminal,
		watchTerminal,
		writeTerminal: (id, data) => engine.writeTerminal(id, data),
		// Not `terminalUsed`: taking a phone's columns back here could resize the session while the answer is on its way.
		answerTerminal: request => engine.answerTerminal(request),
		resizeTerminal: (id, cols, rows) => engine.resizeTerminal(id, cols, rows),
		useTerminal(id) {
			// Once more after a phone's width went: that phone may be away, and must not take it back as it connects.
			if (hadPhoneWidth.delete(id) || state.terminals.find(session => session.id === id)?.phoneFits) engine.terminalUsed(id);
		},
		async saveTerminalRecording(id) {
			const result = await engine.saveTerminalRecording(id).catch((error: unknown): SaveRecordingResult => ({ outcome: "failed", message: messageOf(error) }));
			if (result.outcome === "saved") showToast(`Saved the recording to ${result.path}`);
			else showToast(`Could not save the recording. ${result.message}`, true);
		},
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
		async keyPlaces() {
			try {
				return await engine.keyPlaces();
			} catch {
				return null;
			}
		},
		async unlockKeys() {
			try {
				const places = await engine.unlockKeys();
				await loadAgentUsageKeys();
				void loadAgentUsage();
				return places;
			} catch {
				return null;
			}
		},
		async phoneBridgeStatus() {
			try {
				return await engine.phoneBridgeStatus();
			} catch (error) {
				return { enabled: false, running: false, address: null, problem: `Could not ask about the phone bridge: ${messageOf(error)}`, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, wake: false, removal: false } };
			}
		},
		async setPhoneBridge(request) {
			try {
				return await engine.setPhoneBridge(request);
			} catch (error) {
				return { enabled: false, running: false, address: null, problem: `Could not change the phone bridge: ${messageOf(error)}`, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, wake: false, removal: false } };
			}
		},
		// A failure is thrown, not made into a status: Settings keeps the status it shows (the bridge may be running) and says why.
		setPhoneNotify: request => engine.setPhoneNotify(request),
		setPhonePermission: request => engine.setPhonePermission(request),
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
		async changeSpeechModel(what) {
			try {
				await askSpeech(() => what === "download" ? engine.downloadSpeechModel() : what === "cancel" ? engine.cancelSpeechDownload() : engine.removeSpeechModel());
			} catch (error) {
				showToast(`${SPEECH_ACTION_FAILED[what]}: ${messageOf(error)}`, true);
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
		confirmQuit,
		cancelQuit() {
			if (state.quitRequest !== null) update({ quitRequest: null });
		},
	};
}
