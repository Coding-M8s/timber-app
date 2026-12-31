import type { CrewMergeRequest } from "../../shared/crew-merge";
import { type ListedFrom, fileSteps } from "../file-order";
import type { KeyPlaces } from "../../shared/key-places";
import type { CrewAnswerRequest, CrewAnswerResult } from "../../shared/crew";
import type { FollowUpAnswer, FollowUpRequest } from "../../shared/follow-up";
import type { OrchestratorChangeAnswer, OrchestratorChangeRequest, OrchestratorSwitch } from "../../shared/orchestrator-switch";
import type { ClearScorecardAnswer, ScorecardRecord } from "../../shared/scorecard";
import type { ReviewLoopAnswer, ReviewLoopRequest } from "../../shared/review-loop";
import type { WorkerLimitAnswer, WorkerLimitRequest } from "../../shared/worker-limit";
import type { CrewWorkersRequest } from "../../shared/crew-added";
import type { CrewAskDecision, CrewDecisionAnswer, CrewPauseRequest, CrewPlanDecision } from "../../shared/crew-plan";
import type { AddDraft, KeptPlanDraft } from "../crew-plan-format";
import { type AgentSkillAction, type AgentSkillResult, agentSkillCommand } from "../../shared/agent-skill";
import type { SaveRecordingResult } from "../../shared/terminal-recording";
import type { AlignRead, AlignReadRequest } from "../../shared/align";
import type { ForcePushRead, ForcePushReadRequest } from "../../shared/force-push";
import type { BaseFetchRequest, BaseFetchResult, BaseRead, BaseReadRequest, SyncBaseRequest, SyncBaseResult, UndoSyncBaseRequest, UndoSyncBaseResult } from "../../shared/base-ref";
import { describeSynced, describeUndone, undoCommands } from "../base-read-format";
import { createReviewComments } from "./review-comments";
import { SPEECH_ACTION_FAILED, type SpeechModelAction } from "../speech-format";
import { CONFLICTS_SEND_TEXT, RESOLVE_ALREADY_RUNNING, backupNotMade, conflictsWords, describeBackupMade, describeBackupWarning } from "../rebase-format";
import { type AgentSetting, sameAgentSettings, samePlanLimits } from "../../shared/agent";
import type { AgentId } from "../../shared/agent-registry";
import { type AgentUsage, type AgentUsageKeys, USAGE_FLOOR_MILLISECONDS, type UsageResetOutcome } from "../../shared/agent-usage";
import { keptUsage } from "../../shared/plan-limits-shown";
import { type RetiredHookRequest, type RetiredHookResult, type StatusHookRequest, type StatusHookResult, hookedAgent } from "../../shared/status-hooks";
import { type MissingPick, defaultAgent, whyNoDefaultAgent } from "../../shared/agent-lookup";
import type { SuggestedIssue } from "../../shared/issue-search";
import { type AssigneeChoice, describeAssigned } from "../issue-assign-format";
import { type IssueFieldChange, describeFieldChanged } from "../issue-fields-format";
import type { IssueCreateRequest, IssueCreateResult } from "../../shared/issue-create";
import type { AllowedStatus } from "../../shared/issue-statuses";
import type { IssueList, IssueListResult } from "../../shared/issue-lists";
import type { FilterRef } from "../../shared/board-filters";
import type { IssueTracker } from "../../shared/model";
import { type QuickFilters } from "../../shared/quick-filters";
import { type Attention, attentionKey } from "../../shared/attention";
import type { PairedPhone, PhoneBridgeStatus } from "../../shared/phone/settings";
import type { UninstallPlan, UninstallRequest, UninstallResult } from "../../shared/uninstall";
import type { RestartPlan, RestartResult } from "../../shared/restart";
import type { AppUpdateInstallRequest, AppUpdateInstallResult, AppUpdateState } from "../../shared/app-update";
import { readableEditorSetting } from "../../shared/editor";
import type { Engine } from "../../shared/engine";
import type { ComputerList } from "../../shared/computers";
import type { BotList, BotNewResult, BotSettingResult, ListedBot } from "../../shared/bots";
import type { SpeechStatus } from "../../shared/speech";
import { type ShownStatusKind, agentTurnEnded } from "../../shared/session-status";
import { pushSeen } from "../../shared/push-seen";
import { createBotOverviewShares } from "./bot-overviews";
import { createBotWork } from "./bot-work";
import { createReviewRuns } from "./review-runs";
import { createRemovals } from "./removals";
import type { CleanUpItem } from "./clean-up-session";
import { type BotItem, type BotsView, emptyBotsView, listedBot, withBotItem, withBotList, withBotLog, withSkippedKey, withSlackStates } from "./bots-state";
import type { SlackAddCallersResult, SlackConfigTokens, SlackConnectFinishResult, SlackConnectStartResult, SlackMembersResult, SlackState } from "../../shared/slack";
import type { WatchJobs } from "../../shared/watch";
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
import { type ListedChop, commandChops, findListedChop, listedChops } from "../../shared/chops";
import { describePromptCopied, describePromptCopiedNoAgentFound } from "../chop-format";
import { type Comparison, type FileChange, type FileChangeTarget, sameFileChange } from "../../shared/file-changes";
import { reorderShown } from "../../shared/own-order";
import { type DiffLayout, type IssueView, type Layout, type PickedMilestone, type SidePanelView, type SidebarListView, chooseChopGroup, chooseComparison, chooseExpectedContainer, chooseIssueView, clampChopsWidth, clampSidebarWidth, choosePinned, choosePlanCollapsed, chooseSidebarFilters, chooseSidebarView, dismissSetup, forgetGroup, forgetRepository, keepListedPins, rememberRecentFile, revealRow, sameLayout, toggleAgentList, toggleCollapsed, toggleGroupCollapsed } from "../../shared/layout";
import { type SidebarFilters, knownTagFilters } from "../../shared/sidebar-filters";
import type { BranchSuggestion, NewWorktreeRequest, OpenInEditorRequest, OpenInEditorResult, OpenWorktreeRequest, ReportedWorktree, SavePreferencesResult, ShowInFileManagerResult, TimberFailure, TimberStatus, Worktree, WorktreeCommandResult } from "../../shared/model";
import type { Repository } from "../../shared/model";
import { type DialogKind, type Frame, sameFrame, withDialogFrame } from "../../shared/dialog-frames";
import { type Preferences, defaultPreferences } from "../../shared/preferences";
import type { ChopArrangements, ChopRename } from "../../shared/chop-order";
import { withRecentChop } from "../../shared/recent-chops";
import type { IssueLookup } from "../../shared/issues";
import type { BackupCreateResult, BackupDeleteRequest, BackupDeleteResult, BackupList, BackupRestoreRequest, BackupRestoreResult } from "../../shared/backups";
import type { NewArenaRequest, PickArenaRequest, PickArenaResult } from "../../shared/arenas";
import type { PullRequestList } from "../../shared/pull-requests";
import { applyOrder, moveInOrder, orderWithShown } from "../../shared/repository-order";
import { type BlockRank, moveInBlock, stepInBlock } from "../../shared/row-blocks";
import { sidebarRank } from "../sidebar-pins";
import { agentListHolding, nestedRowsOf } from "../agent-worktree-rows";
import { type PortAddressResult, withPortAddress } from "../../shared/port-addresses";
import { type IconChoice, type IconTarget, type RemoteIconSource, type SidebarIconResult, withIcon } from "../../shared/sidebar-icons";
import { type HeaderTarget, type SidebarTagsResult, type TagColor, WORK_TAG_ID, describeTagsProblem } from "../../shared/worktree-tags";
import { groupChainOf, moveGroupAmong, placeInOrder, shownOrder, stepAmongSiblings, stepGroupAmongSiblings } from "../../shared/repository-groups";
import { type ZoomStep, stepZoom, zoomLabel } from "../../shared/zoom";
import type { Theme } from "../../shared/theme";
import type { ChooseSoundResult, SoundChoice, SoundOutcome } from "../../shared/sound-setting";
import type { ExportThemeResult, ImportThemeResult } from "../../shared/theme-file";
import { type KeptSessionsPlan, type OpenTerminalRequest, type PasteResult, type StopKeptResult, type TerminalChange, type TerminalSession, agentRuns, isResolveSession, pasteProblem } from "../../shared/terminal";
import { type ReviewNote, buildReviewMessage, normalizeNoteText, notedFiles, noteLinesShown, noteProblem } from "../../shared/review";
import type { ReportDecision } from "../../shared/review-artifact";
import {
	REVIEW_COPIED, describeReviewSent, noNewReviewAgent,
} from "../review-format";
import type { CredentialChanges, TimberSettingsSaveRequest, TimberSettingsSaveResult } from "../../shared/timber-config";
import { type BranchDeletePreviewRequest, type BranchDeletePreviewResult, type BranchDeleteRequest, type BranchDeleteResult, describeBranchDeleteApply } from "../../shared/timber-branch-delete";
import { type DoneApplyRequest, type DoneApplyResult, type DonePreviewRequest, type DonePreviewResult } from "../../shared/timber-done";
import type { MergeRequest, MergeResult } from "../../shared/timber-merge";
import type { RebaseRequest, RebaseResult } from "../../shared/timber-rebase";
import { type SyncActionRequest, type SyncActionResult, syncActionApplies, syncTargetOf } from "../../shared/sync-actions";
import { type RepositoryAgentChange, forgetRepositoryAgent } from "../../shared/repository-agents";
import { type SkippableSync, confirmsSync, forgetSkippedRepository, isSkippableSync } from "../../shared/sync-confirm-setting";
import type { ReviewDeleteRequest, ReviewDeleteResult, ReviewList } from "../../shared/timber-reviews";
import { forgetReviewDeleteRepository } from "../../shared/review-delete-setting";
import { forgetCrewRepository } from "../../shared/crews";
import { SYNC_ACTION_WORDS, presentSyncResult } from "../sync-action-format";
import type { SetBaseRequest, SetBaseResult } from "../../shared/timber-base";
import type { ReviewersLookup } from "../../shared/reviewers";
import { type CreatePullRequestResult, initialPullRequestBase, pullRequestBaseFromText, pullRequestReviewersFromText } from "../../shared/timber-pr";
import { type PullRequestFields, defaultPullRequestTitle, type PullRequestCreationView, presentPullRequestCreation, pullRequestTitleWithKey, reviewerNamesOf, reviewersWorthReadingAgain, titleKeyOf } from "../pull-request-create-format";
import type { IssueTrackers } from "../../shared/issue-trackers";
import { createIssueBoardSession } from "./issue-board-session";
import type { DetailsTarget } from "./issue-details";
import { type SuggestionListRequest, createIssueSuggestionCache } from "./issue-suggestion-cache";
import type { Draw } from "../terminal-feed";
import { liveTerminalCount } from "../terminal-format";
import { installStepOf } from "../app-update-format";
import { BEING_REMOVED_REASON } from "../done-format";
import { describePickedEnded } from "../sidebar-picks";
import { describeOpenedInEditor } from "../editor-format";
import { type HandoffOpening, describeHandoffInBackground, describeHandoffNotListed, handoffSession, handoffSessions } from "../handoff-format";
import { describeAdded, describeRemoved, folderName, worktreeLabel } from "../format";
import type { SetupWait } from "../../shared/setup-wait";
import { describeFetched, describeNothingFetched } from "../fetch-format";
import { wantTerminalFocus } from "../terminal-focus";
import { wantSidebarReveal } from "../sidebar-reveal";
import { withSeenStatuses } from "../seen-status";
import { nextWaitingSession, withFinishedOrder, withWaitingOrder } from "../waiting";
import { withTurnStarts } from "../turn-edits";
import { createOrchestrationReads } from "./orchestration-reads";
import { type LandingActions, createLandingReads } from "./landing-reads";
import { type Ticket, latestRead, latestReads } from "./latest-read";
import { createShownFirst, shownFirstValue } from "./shown-first";
import { mergeOverlapping } from "./merge";
import { savedSetting } from "./saved-setting";
import { createSidebarArrangement } from "./sidebar-arrangement";
import { keepEntries } from "./records";
import { checkedLookup, linkedIssues, sameLink } from "./issue-reads";
import { movesOpenFiles } from "./open-file";
import { type SearchViewActions, createSearchView } from "./search-view";
import { type BackStep, type DefinitionAnswer, type DefinitionRequest, createEditorJumps } from "./editor-jumps";
import type { FileJump, JumpPlace } from "../jump-history";
import { unlistedDropped } from "./changes-read";
import { createChangesView } from "./changes-view";
import { createReviewTabs } from "./review-tabs";
import type { ChangesSection } from "../../shared/changes-sections";
import { CHANGES_SECTIONS } from "../changes-sections-format";
import { type CommitGraphStore, createCommitGraph } from "./commit-graph";
import { createReviewLinks } from "./review-links";
import type { ReviewLinkPlace, ReviewLinkResolution } from "../review-link-format";
import type { ReviewPlace } from "../review-place";
import { createFileTree } from "./file-tree";
import { createFileViewer } from "./file-viewer";
import { createFileOverlapReads } from "./file-overlaps";
import { type NewArenaOutcome, createArenaSessions } from "./arena-sessions";
import type { PasteStart } from "./prompted-starts";
import { createTerminalSessions, timberSessionStopped } from "./terminal-sessions";
import { backgroundAgentToast, sessionAgentLabel } from "../setup-format";
import type { OrchestratorPlan } from "../../shared/orchestrator";
import type { PickedChat } from "../../shared/orchestrator-pick";
import { unmarkedSaved } from "../../shared/saved-sessions";
import { choiceOf } from "../../shared/agent-model";
import { ORCHESTRATOR_TEXT, type OrchestratorTarget } from "../orchestrator-format";
import { repositoryReads as sharedRepositoryReads, spacedAsks as sharedSpacedAsks } from "./repository-reads";
import { createOpenDocuments } from "./open-documents";
import { visibleTabs as visiblePaneTabs } from "./panes";
import { subscribeLayouts } from "../tiling/layout-state";
import { createPaneSaves } from "./pane-saves";
import { restoredDocs } from "./doc-restore";
import { approvalRefusal, botFileText, sameBotDigests } from "./bot-approval";
import { copiedFor, promptPlace } from "./chop-run";
import { told } from "./told";
import { normalCompletePath } from "../../shared/worktree-files";
import type { WorktreeFileCreateResult } from "../../shared/new-file";
import { fillUnchanged } from "../diff-unchanged";
import { filterFiles, listedOrder, steppedFile } from "../changes-format";
import { type CommitResult, commitBlocker } from "../../shared/commit-staged";
import { commitStateOf } from "../commit-format";
import type { ContainerAction } from "../../shared/containers";
import { type ActedContainer, describeActed, endContainerWork, namedInWords, startContainerWork } from "../container-action-format";
import { commitBlockerOf, generatorOf, pullRequestBlockerOf } from "../generate-format";
import { type GenerateKind, type GenerateTextResult, type GeneratedText, describeGenerateCommand, generateCommand } from "../../shared/generate-text";
import type { IndexAction, IndexWriteResult } from "../../shared/index-writes";
import type { FinishOperationRequest, FinishOperationResult, ResolveConflictRequest, ResolveConflictResult } from "../../shared/conflicts";
import type { DiscardResult } from "../../shared/discard-files";
import type { StashResult } from "../../shared/stash-files";
import type { StashAction, StashActionResult, StashRef } from "../../shared/stash-actions";
import type { FileEditMemory } from "../text-editor-format";
import { canEditFile, editableFileText, pathInWorktree, unsavedFileCount, shownTextForGit } from "../file-view-format";
import {
	NOT_LISTED_WORKTREE, REVIEW_BASE_UNUSABLE, REVIEW_CHANGES_UNREAD, notInReviewDiff, reviewedFile, unsavedReview, unsavedReviewCount, unsavedWorktrees,
} from "../review-artifact-format";
import { describePathCopied, describePathNotCopied } from "../folder-actions-format";
import {
	type AppState, BRANCH_GRAPH, type ChangesView, type DialogRequest, dialogBack, type FileMode, type FilePlace, type Operation, type PullRequestForm, type ReadChangesOptions, type SearchFilesStart, type SessionAgent, type WorkspaceTab, TOAST_ACTION_MILLISECONDS, TOAST_MILLISECONDS, type Toast, type ToastAction, initialState, isBeingRemoved, keepLastGood, syncOptionsOf,
	reconcileSelection, keptMain, botsPanelShown, containersPanelShown, canToggleSidePanel, chopsEnabled, filesPanelShown, offeredChops, shownRecentChops, shownSectionOrder, shownSidePanelOrder, sidePanelShown, sidePanelView, selectedWorktree, busyWorktrees, selectionFor, selectionForRepository, sessionsOf, sessionsToVisit, workingSessions, shownSession, timberReady, chipId, chipOverDocs, chipsOf, docById, shownDoc, type SavedChip, staysAsleep, withTerminal, withoutSession, fileViewed, viewedKey, type CommitRun, type Selection, type GenerationRun, writesWait, repositoryPick } from "./state";
import { type Schedule, scheduleWithTimer } from "../../shared/schedule";
import { messageOf, notHeard as notHeardMessage } from "../../shared/error-message";
import type { DispatchFailure, DispatchRequest } from "../../shared/dispatch";
import type { DispatchQueueChange } from "../../shared/dispatch-queue";
import { boardShown, coverOf, landingShown, onScreen, orchestrationShown, reviewShown, sessionShown, wayBack, workspaceShown, type OnScreen } from "../on-screen";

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

/** Where `sendRebaseConflicts` pastes: a running agent, or the new agent `newPasteAgent` found to start. */
type ConflictsTarget = { session: TerminalSession } | { found: { listed: { repository: string; worktree: Worktree }; agent: AgentSetting } };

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
type PassedReads = "listWorkflows" | "searchIssues" | "listIssues" | "readTimberSettings" | "checkTimberConnection" | "listArenaPresets" | "listArenaTools" | "listArenaModels" | "inspectArena" | "readFileImage" | "readCommitImage";

/**
 * The single holder of what the interface shows: Timber's status, the
 * repositories and their worktrees, the selection, and operations in progress.
 * Components read it and call its actions. Nothing else keeps a copy.
 * The phone calls and the reads that only pass through are the Engine's own, documented there.
 * A failed phone call throws, with the reason.
 */

/** How a file opens, besides where the caret goes. */
export interface OpenFileHow {
	/** A tab that is kept, as a double click opens. */
	sticky?: boolean;
	/** The list it was opened from, for Previous and Next (issue 1419). */
	from?: ListedFrom;
	/** The file tab a step moves on. */
	into?: string | undefined;
	/** A step between files, so the tab that shows takes the keyboard. */
	stepped?: boolean;
}

/** The chat picked in the window: one that runs, or one to start, with the sleeping chip it wakes (null for a new chat). */
export type PickedChatChoice = { session: string } | { chip: string | null; request: OpenTerminalRequest };

export interface AppStore extends Pick<Engine, PassedReads | "answerTerminal" | "setPhoneNotify" | "setPhonePermission" | "testPhoneNotify" | "newPhoneOffer" | "endPhoneOffer" | "answerPhoneAsk" | "checkPhoneAway" | "onPhoneAsksChanged" | "revokePhone" | "onPhonesChanged" | "onPhoneStatusChanged" | "listPhoneReports" | "onPhoneReportsChanged" | "listComputers" | "addComputer" | "renameComputer" | "removeComputer" | "checkComputer">, CommitGraphStore, LandingActions, SearchViewActions {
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
	/** Show the worktrees or the agents' chats in the sidebar (issue 1656), remembered between runs. */
	setSidebarView(view: SidebarListView): void;
	/** Collapse a repository's approved crew plan to one line, or open it (issue 1513), and remember it. */
	setPlanCollapsed(repository: string, planId: string, collapsed: boolean): void;
	/** Hide snoozed worktrees in the sidebar, or show them again: the shortcut's and the palette's way (issue 848). */
	toggleSnoozedFilter(): void;
	/** Put away the note about a group name, as when the person types again. */
	clearGroupNameProblem(): void;
	/** Put away the note about the latest add or remove. */
	dismissNotice(): void;
	/** Select a worktree by its identity (`Worktree.id`). One that no repository has is ignored. */
	select(worktreeId: string): void;
	/** Select a worktree and bring its row into sight, unfolding the groups around it. One that no repository has is ignored. */
	revealWorktree(worktreeId: string): void;
	/**
	 * Select a worktree and show its Workspace tab, as choosing its row in the
	 * sidebar does (issue 1145). In one update, so a worktree chosen from
	 * another's Review tab never shows its own, which would mark its new round
	 * seen and fetch it. One that no repository has is ignored.
	 */
	showWorktree(worktreeId: string): void;
	/**
	 * Show a repository's issues board, or with null the dashboard of every
	 * repository's issues (issue 1655), in place of the selected worktree, and
	 * read its trackers and the list it shows, or every repository's open
	 * issues. Opening it is the only time it reads by itself: there is no timer.
	 */
	openBoard(repository: string | null): void;
	/** Show a repository's issues board with one issue's details open (issue 1655). */
	openIssue(repository: string, target: DetailsTarget): void;
	/** Read the dashboard's open issues again, of these repositories or of every one, a few at a time. */
	readIssues(repositories?: readonly string[]): void;
	/**
	 * Show a repository's Orchestration board (issue 1090), or with null the
	 * dashboard of every repository (issue 1654), in place of the selected
	 * worktree, whose sessions keep running. For a board it reads only where
	 * Dispatch stands. Nothing happens while Settings does not show Orchestration,
	 * or for a repository not in the list.
	 */
	openOrchestration(repository: string | null): void;
	/** Go back to the Orchestration or Issues dashboard or board the shown worktree was opened from (issues 1654 and 1655). */
	returnToView(): void;
	/**
	 * Show a repository's Landing screen (issue 1538) in place of the selected
	 * worktree, and read its landing. Nothing happens while Settings does not
	 * show Landing, or for a repository not in the list.
	 */
	openLanding(repository: string): void;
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
	/** Read the follow-ups that wait in a repository (issue 1239). */
	readFollowUps(repository: string): Promise<void>;
	/** Write a follow-up, or change one that waits. */
	changeFollowUp(request: FollowUpRequest): Promise<FollowUpAnswer>;
	/** The merged pull requests a repository's scorecard counts (issue 1248), or null when they cannot be read. Never throws. */
	readScorecard(repository: string): Promise<ScorecardRecord | null>;
	/** Clear that record. Never throws. */
	clearScorecard(repository: string): Promise<ClearScorecardAnswer>;
	/** Read where a repository's workers stopped at a plan limit stand (issue 1247); changes arrive on their own. */
	readReviewLoops(repository: string): Promise<void>;
	changeReviewLoop(request: ReviewLoopRequest): Promise<ReviewLoopAnswer>;
	readWorkerLimits(repository: string): Promise<void>;
	/** Switch such a worker to another agent, wait for the reset, or drop a switch that did not finish. */
	changeWorkerLimit(request: WorkerLimitRequest): Promise<WorkerLimitAnswer>;
	/** Read how a repository's orchestrator can be switched (issue 1249). With `offers`, answers it with who can take over; else keeps it in the state. */
	readOrchestratorSwitch(repository: string, offers: boolean): Promise<OrchestratorSwitch | null>;
	changeOrchestrator(request: OrchestratorChangeRequest): Promise<OrchestratorChangeAnswer>;
	/** What is written for a worktree and not sent yet, kept while its card is rebuilt. */
	followUpDraft(worktree: string): string;
	keepFollowUpDraft(worktree: string, text: string): void;
	/** Read a repository's orchestrator plan (issue 1238). Never throws. */
	readCrewPlan(repository: string): Promise<void>;
	/** Approve, send back, or clear the plan. A refusal says why, and the draft stays. */
	decideCrewPlan(decision: CrewPlanDecision): Promise<CrewDecisionAnswer>;
	/** Start or refuse a task outside the approved plan. */
	decideCrewTask(decision: CrewAskDecision): Promise<CrewDecisionAnswer>;
	/** Add running workers to the orchestrator's plan, or take an added one out (issue 1341). */
	changeCrewWorkers(request: CrewWorkersRequest): Promise<CrewDecisionAnswer>;
	/** Pause or resume what the orchestrator hands out. */
	pauseCrew(request: CrewPauseRequest): Promise<CrewDecisionAnswer>;
	/** The tick "Merge when ready" and "Do not merge this one" (issue 1554). */
	changeCrewMerge(request: CrewMergeRequest): Promise<CrewDecisionAnswer>;
	/** The person's edits to a proposed plan, kept while its card is not on screen. */
	crewPlanDraft(repository: string): KeptPlanDraft | undefined;
	keepCrewPlanDraft(repository: string, kept: KeptPlanDraft): void;
	/** What the person wrote on a request to add (issue 1343), kept the same way. */
	crewAddDraft(key: string): AddDraft | undefined;
	keepCrewAddDraft(key: string, draft: AddDraft): void;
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
	/**
	 * Make a chat of the main checkout the repository's orchestrator (issue
	 * 1557): a running one, a sleeping chip's, which wakes, or a new one.
	 * `message` is what the person was shown it is sent. Answers why nothing
	 * changed, or null.
	 */
	pickOrchestrator(repository: string, chat: PickedChatChoice, message: string | null): Promise<string | null>;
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
	/**
	 * Save the order of the Changes view's sections once those shown are in
	 * this order, for every worktree, as the `changesSectionOrder` preference
	 * (issue 1216). A hidden one keeps its place. Shown first
	 * (./shown-first.ts): at once, and when the latest save fails, the saved
	 * order shows again and a toast says why.
	 */
	arrangeChangesSections(sections: readonly ChangesSection[]): Promise<void>;
	/** Put the Changes view's sections back in the app's own order, saved and shown as `arrangeChangesSections` does. */
	resetChangesSectionOrder(): Promise<void>;
	/** Turn the commit graph's card on or off (issue 1214). A choice that was not saved changes nothing and says so in a toast. */
	setCommitDetailsOnHover(on: boolean): Promise<void>;
	/** Preview the plan limit colors immediately and save the latest choice. */
	setPlanLimitsColors(colors: Preferences["planLimitsColors"]): Promise<void>;
	/** The colors of the states of a mass-merge, saved as they are picked. */
	setLandingColors(colors: Preferences["landingColors"]): Promise<void>;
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
	 * Shown first (./shown-first.ts): at once, so a move made before the save
	 * answers builds on this one. When the latest save fails, the saved order
	 * shows again, and the result gives the reason for the caller to say.
	 * Nothing is saved while the preferences are not read.
	 */
	saveChopOrder(chopOrder: ChopArrangements, also?: Omit<Partial<Preferences>, "chopOrder">): Promise<SavePreferencesResult>;
	/**
	 * Save the rail's order once the views it offers are in this order, as the
	 * `sidePanelOrder` preference. A view it does not offer, such as Chops
	 * while chops are off, keeps its place. Shown first (./shown-first.ts):
	 * at once, and when the latest save fails, the saved order shows again and
	 * a toast says why.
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
	 * saved while remembering is off, nor while the preferences are not read
	 * (./shown-first.ts), so the other kinds' frames in the file are never
	 * written over.
	 */
	keepDialogFrame(kind: DialogKind, frame: Frame | null): Promise<void>;
	/** Say that a save about to start renames these chops, so the chops panel keeps their places until the list is read again (`chopRenaming`). */
	noteChopRenames(renames: readonly ChopRename[]): void;
	/** Open or close a group of a repository's chops in the chops panel, remembered in the layout by the repository's primary checkout. */
	setChopGroupOpen(repository: string, id: string, open: boolean): void;
	/**
	 * Zoom one step in or out, or back to 100%, from the keyboard, and save it
	 * as the zoom preference. Steps taken before a save answers count from
	 * the zoom they asked for, so quick presses add up. A toast says the zoom,
	 * once it is saved, also at either end, where it stays. A failed save
	 * changes nothing and a toast says why. Nothing is saved while the
	 * preferences are not read (./shown-first.ts). Never throws.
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
	/** Show only what is staged in the diff tab of a staged file that also has unstaged edits, or both together again. Nothing while it holds unsaved edits. */
	showStagedOnly(id: string, only: boolean): Promise<void>;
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
	 * opens (`editorJumps`). See `OpenFileHow` for `how`.
	 */
	openFile(worktreeId: string, path: string, at?: { line: number; column?: number | null }, jump?: FileJump, how?: OpenFileHow): void;
	/**
	 * Show the file before or after a file tab's in the list it was opened
	 * from (issue 1419): in the same tab, or in another when this one holds
	 * unsaved edits or is saving, so nothing is lost. Nothing for a tab with
	 * no such file.
	 */
	stepFile(id: string, by: 1 | -1): void;
	/** Whether a step just showed this tab, answered once, so its viewer takes the keyboard and says where it is. */
	takeFileStep(id: string): boolean;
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
	 * Stash files of the Changes view's Uncommitted list, as `Engine.stashFiles`
	 * does, with the commands the dialog shows, then read the list and Stashes
	 * again. Null, with nothing sent, while another write runs.
	 */
	stashFiles(files: readonly FileChange[], message: string, shown: string[][]): Promise<StashResult | null>;
	/**
	 * Pop, Apply, or Drop a stash in the worktree the Changes view shows, as
	 * `Engine.stashAction` does, then read the list, Stashes, the repository,
	 * and the worktree's open files again. Null, with nothing sent, while
	 * another write runs or once the view shows another worktree.
	 */
	stashAction(worktreeId: string, action: StashAction, stash: StashRef): Promise<StashActionResult | null>;
	/** What deleting a branch would do, as `Engine.previewBranchDelete` answers. Never throws. */
	previewBranchDelete(request: BranchDeletePreviewRequest): Promise<BranchDeletePreviewResult>;
	/**
	 * Delete a branch, as `Engine.deleteBranch` does, then have the branches
	 * and the graph read again. A graph of a branch that is gone goes back to
	 * the worktree's own. Never throws: with no answer, what happened is unknown.
	 */
	deleteBranch(request: BranchDeleteRequest): Promise<BranchDeleteResult>;
	/** The Branches section moved the keyboard on from a deleted branch's row. */
	branchDeleteSeen(): void;
	/**
	 * The file the Changes list's keyboard goes to once the list was read
	 * again after a stage, unstage, or discard: the file in its new group,
	 * else the one that took its place. Taken once; null when there is none,
	 * or when it was for another worktree.
	 */
	takeKeyboard(): FileChangeTarget | null;
	/**
	 * Keep one side of a conflicted file of the worktree the Changes view
	 * shows, as `Engine.resolveConflict` does, then read the list and the
	 * repository again. The conflict dialog calls it once the person
	 * confirmed. Does nothing (null) outside Uncommitted, while another write
	 * runs, or for another worktree. Never throws.
	 */
	resolveConflict(request: ResolveConflictRequest): Promise<ResolveConflictResult | null>;
	/** Continue or abort the merge or rebase in progress, as `Engine.finishOperation` does; otherwise as `resolveConflict`. */
	finishOperation(request: FinishOperationRequest): Promise<FinishOperationResult | null>;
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
	/** Run one job of a watch bot now, as the dialog that showed its command asked (issue 1553). */
	runWatchJob(repository: string, bot: string, job: string): Promise<BotSettingResult>;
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
	 * Read the containers of a repository's worktrees and the stray ones into
	 * `containers` and `strayContainers`. A hidden window's answer changes
	 * nothing. The latest read of each repository wins. Never throws.
	 */
	readContainers(repository: string): Promise<void>;
	/**
	 * Start, stop, restart, or remove containers the repository's last read
	 * listed, then read them and the selected worktree's ports again.
	 * Meanwhile `containerActions` names them. What Docker said of one that
	 * failed goes to `containerProblems` under its group, and into a toast when
	 * the Containers view does not show the repository, as does what was done.
	 * A container an action already runs on is left out. Never throws.
	 */
	actOnContainers(request: { repository: string; action: ContainerAction; containers: readonly ActedContainer[] }): Promise<void>;
	/** Put away what went wrong in a group of containers: a worktree's path, or empty for those in no worktree. */
	dismissContainerProblem(group: string): void;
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
	/** The Undo a toast offers after Sync base or Align kept a branch's own commits on a backup branch: its commands are its tooltip, and it runs once chosen. */
	undoAction(request: UndoSyncBaseRequest): ToastAction;
	/** What the Align dialog shows before it runs (see `Engine.readAlign`). Never throws: a read that is not answered is a failure. */
	readAlign(request: AlignReadRequest): Promise<AlignRead>;
	/** What the Force push dialog shows before it runs (see `Engine.readForcePush`). Never throws: a read that is not answered is a failure. */
	readForcePush(request: ForcePushReadRequest): Promise<ForcePushRead>;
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
	 * Open a dialog over the window, in place of the one that is open. Pull or
	 * Push, where its setting skips the dialog, runs at once instead (see
	 * `syncOptionsOf` in ./state.ts): a toast says how it ended, and a refusal
	 * or a failure opens the dialog on what Git or Timber said. Nothing happens
	 * while the same one already runs so in the worktree. A Push that
	 * publishes a branch always opens its dialog.
	 */
	openDialog(request: DialogRequest): void;
	closeDialog(): void;
	/** Show this one of my computers in the window, or with null this one again (issue 1649). One not listed does nothing. */
	showComputer(id: string | null): void;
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
	searchWorktreeText(worktreeId: string, query: string, wholeWord?: boolean, how?: { matchCase?: boolean | undefined; each?: boolean | undefined }): Promise<WorktreeTextSearchResult>;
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
	cleanUpMerged(request: { repository: string; items: readonly CleanUpItem[]; picked?: boolean }): Promise<void>;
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
	 * Merge a worktree's base into its branch with `timber merge` and answer
	 * how it ended (see `MergeResult`), as `rebaseWorktree` does for a rebase:
	 * asked once, the repository read again before this answers, and never
	 * throwing.
	 */
	mergeInBase(request: MergeRequest): Promise<MergeResult>;
	/**
	 * Show a worktree with its uncommitted changes beside it, read afresh,
	 * as after a merge that stopped: Changes then lists the conflicted files
	 * and offers Continue and Abort.
	 */
	showUncommittedChanges(repository: string, worktreeId: string): Promise<void>;
	/**
	 * Run a sync action, Pull, Push, or Align, and answer how it ended (see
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
	 * starts only once setup ended with exit code 0; when setup failed or was
	 * closed, it does not start and a toast says why and how to start it.
	 * Setup that does not start holds nothing back (issue 1406): the pane
	 * says why it did not. The wait is kept in memory only. With `shell` and no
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
	 * starts unless it was put to sleep or its worktree snoozed; `wake`, from
	 * a press that names it, starts those too (issue 1221). Nothing happens
	 * for a session that is gone.
	 */
	revealSession(id: string, wake?: boolean): void;
	/** What the sleeping chips of a worktree would start (issue 1221, see `Engine.listSleepingSessions`). */
	listSleepingSessions: Engine["listSleepingSessions"];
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
	/** Put a text on the clipboard. Answers whether it is there. Never throws. */
	copyText(text: string): Promise<boolean>;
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
	/** Mark a container in no worktree as Expected, so the rail does not count it, or take the mark back. */
	setContainerExpected(name: string, expected: boolean): void;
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
const OFF_WHILE_REMOVING: ReadonlySet<DialogRequest["kind"]> = new Set(["adopt-worktree", "done-worktree", "rebase-worktree", "merge-worktree", "set-base", "sync-action"]);

function offWhileRemoving(request: DialogRequest): request is Extract<DialogRequest, { kind: "adopt-worktree" | "done-worktree" | "rebase-worktree" | "merge-worktree" | "set-base" | "sync-action" }> {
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
	// The open documents and the question about their unsaved edits (see ./open-documents.ts).
	const docs = createOpenDocuments({ state: () => state, update: patch => update(patch), viewer: () => fileViewer, actions: () => api });
	const removals = createRemovals({
		engine,
		state: () => state,
		update: patch => update(patch),
		showToast: (text, problem) => showToast(text, problem),
		reload: path => reloadOne(path),
		removed: (repository, path) => closeTerminalsOf(repository, path),
	});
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
		revealSession: id => revealSession(id),
		listedReported: (repository, reported) => listedReported(repository, reported),
		keepAgentStarts: (repository, starts) => keepAgentStarts(repository, starts),
		restoreDocs: jobs => restoredDocs(jobs, state, docs.newId),
		readRestoredFiles: ids => void fileViewer.readKept(ids, id => update(docs.closed(id))),
	});
	const {
		openTerminal, openTerminalInTurn, terminalTurn, startSessionsIn, readSetupWait,
		closeTerminal, closeTerminalsOf, endOrphanTerminals, renameTerminal, watchTerminal, terminalOutput,
		restoreOnce, sessionsSlept, savedSessionsHandedOver,
		wakeShown, wakeIfMoved, wakeRunningSnoozes, wakeChip, wakeWorktree, checkSleepable, sleepSession, snoozeWorktree,
	} = terminalSessions;

	const isListed = (repository: string) => state.repositories.some(candidate => candidate.path === repository);

	/** The dashboard, from the sidebar row, or a repository's Orchestration board, from its tab, its card, or a click on a crew notification. */
	function openOrchestration(repository: string | null): void {
		if (!state.preferences.showOrchestration || (repository !== null && !isListed(repository))) return;
		if (state.main?.kind !== "orchestration" || state.main.repository !== repository) update({ main: { kind: "orchestration", repository } });
		if (repository === null) return;
		void orchestration.readDispatches(repository);
		// What the waiting issues wait for may have changed since. Nobody asked for it, so a failure says nothing.
		void engine.changeDispatchQueue({ repository, change: { kind: "recheck" } }).catch(() => {});
	}

	/** Put a repository's issues board, or with null the dashboard, in the main pane. False when there is none to show. */
	function showBoard(repository: string | null): boolean {
		if (repository === null ? state.repositories.length === 0 : !isListed(repository)) return false;
		if (state.main?.kind !== "board" || state.main.repository !== repository) update({ main: { kind: "board", repository } });
		return true;
	}

	/** Read the dashboard's open issues: of these repositories, or of every one whose folder is there. */
	function readIssues(repositories: readonly string[] = state.repositories.filter(one => one.available).map(one => one.path)): void {
		issueBoard.readDashboard(repositories);
	}

	function openBoard(repository: string | null): void {
		if (!showBoard(repository)) return;
		if (repository === null) readIssues();
		else void issueBoard.refreshBoard(repository);
	}

	function returnToView(): void {
		const back = state.viewReturn;
		if (back === null) return;
		const repository = back.repository !== null && isListed(back.repository) ? back.repository : null;
		if (back.view === "issues") openBoard(repository);
		else openOrchestration(repository);
	}

	/** The repository's Landing screen, from its sidebar row. */
	function openLanding(repository: string): void {
		if (!state.preferences.showLanding || !state.repositories.some(candidate => candidate.path === repository)) return;
		if (state.main?.kind !== "landing" || state.main.repository !== repository) update({ main: { kind: "landing", repository } });
		void landing.read(repository);
	}

	/** Whether this computer's work is what the person looks at: the window has the focus, and shows no other computer. */
	const lookedAt = () => windowState.focused && state.computer === null;

	/** The session the person sees: the one on screen, while this computer is the one shown. */
	const sessionSeen = (on: OnScreen) => state.computer === null ? sessionShown(on)?.id ?? null : null;

	function attend(): void {
		if (!attending) return;
		const found = selectedWorktree(state);
		const selected = found && timberReady(state) ? found : null;
		const shown = selected ? { repository: selected.repository.path, worktree: selected.worktree.path, id: selected.worktree.id } : null;
		const next: Attention = {
			...windowState,
			// While another computer shows, nothing here is looked at, so a desktop notification is wanted.
			focused: lookedAt(),
			selected: shown,
			// The main process keeps the shown chip of each worktree from these, for the save at quit. Only once a chip was
			// chosen there: until then the first one shows by default, and the saved choice still opening must not lose to it.
			session: selected && Object.hasOwn(state.shownSessions, selected.worktree.id) ? shownSession(state, selected.worktree.id)?.id ?? null : null,
			cover: coverOf(onScreen(state)),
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
		if (!selected || !branch || sync?.kind !== "tracking" || !sync.forcePushed || !windowState.visible || !lookedAt()) return;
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
		if (!attending || !windowState.visible || !lookedAt()) return;
		const seen = reviewShownNow();
		// Nothing marked to see: a round marked again later, as after a review deleted and published again, is told again.
		if (seen === null) {
			if (markedSelection() === null) reviewSeen.forget();
			return;
		}
		reviewSeen.update(seen);
	}

	/**
	 * The selected worktree's branch has a round its Review tab does not show
	 * yet: bring the tab up to it. The listed latest round, not only an unseen
	 * one, as a phone may have seen it first (issue 1520).
	 */
	function catchUpReview(): void {
		const selected = selectedWorktree(state);
		const round = selected?.worktree.review?.round ?? selected?.worktree.newReview?.round;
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

	/** The bots that run by themselves (see ./bot-work.ts). */
	const botWork = createBotWork({
		engine,
		schedule,
		state: () => state,
		change: (repositoryPath, change) => changeBots(repositoryPath, change),
		readBots: repositoryPath => readBots(repositoryPath),
		reloadRepository: path => reloadOne(path),
		refreshPullRequests: repositoryPath => refreshPullRequests(repositoryPath),
		openSession: (request, ask) => openTerminalInTurn(request, ask),
	});
	/** A repository added, or Timber found: the bots of what was not read yet are read. */
	function botsHear(change: Partial<AppState>): void {
		if (change.repositories !== undefined || change.timber !== undefined) botWork.look(change.timber !== undefined);
	}

	/** The File and diff tabs never show empty, and open files and diffs leave with their worktree. */
	function settleOpenFiles(): void {
		const settled = docs.settle();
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

	/** A changed list takes sessions and chips away, and a worktree that can be read now may have sessions asleep with no chip yet (issue 1221). */
	function followList(): void {
		dropUnlisted();
		terminalSessions.showAsleep();
	}

	/** Viewed marks and filters leave with their worktree. */
	function dropUnlisted(): void {
		const dropped = unlistedDropped(state);
		if (dropped) state = { ...state, ...dropped };
	}

	/** A failed removal that no longer matches the list goes with the list change that ended it. */
	function settleRemovals(): void {
		const settled = removals.settled();
		if (settled) state = { ...state, ...settled };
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
		const shownNow = sessionSeen(onScreen(state));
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
		const onScreenBefore = onScreen(state);
		const shownBefore = sessionSeen(onScreenBefore);
		const reviewBefore = reviewShown(state);
		const terminalsBefore = state.terminals;
		state = { ...state, ...change, ...wayBack(onScreenBefore, state, change) };
		botsHear(change);
		suggestionsHear(change);
		settleUnsaved(change);
		if (change.removals !== undefined) removals.report();
		if (change.repositories) followList();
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
		readDiffFile();
		fileViewer.follow();
		fileOverlaps.follow();
	}

	/** The file whose diff shows is read, to be edited there (issue 1213), unless it is open already. */
	function readDiffFile(): void {
		const opened = docs.openingDiffFile();
		if (!opened) return;
		update(opened.patch);
		void fileViewer.read(opened.id);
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
		openFile(worktreeId, path, at, undefined, { sticky: true });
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
		showToast(said.text, said.problem, undo === null ? undefined : undoAction(undo));
		await reloadOne(request.repository);
		return result;
	}

	/** The Undo a toast offers for a branch that was kept on a backup branch. */
	const undoAction = (request: UndoSyncBaseRequest): ToastAction => ({ label: "Undo", title: `Runs ${undoCommands(request).join(", then ")}`, run: () => void undoSyncBase(request) });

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
			orchestration.catchUp();
			landing.catchUp();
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

	/** What shows of the issues is read again: the open board, or on the dashboard the repository saved, or every one. */
	function readIssuesAfterSave({ scope, repository }: TimberSettingsSaveRequest): void {
		const on = onScreen(state);
		if (on.kind !== "board") return;
		const saved = scope === "repository" && repository !== null ? repository : null;
		if (on.repository === null) readIssues(saved === null ? undefined : [saved]);
		else if (scope === "machine" || on.repository === repository) void issueBoard.refreshBoard(on.repository);
	}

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
		readIssuesAfterSave(request);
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
			orchestration.catchUp();
			landing.catchUp();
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
			const orchestrated = state.preferences.showOrchestration;
			if (result.repositoryAgents !== undefined) picks.answered();
			update({ preferences: result.preferences, preferencesProblem: null, ...(result.repositoryAgents === undefined ? {} : { repositoryAgents: result.repositoryAgents }) });
			// A removed tag is unticked in the Filters menu, before a new tag can take its id (issue 1636). Every shown save
			// does this, since the answer of the save that removed it may be the older one that is dropped.
			showLayout(chooseSidebarFilters(state.layout, knownTagFilters(state.layout.sidebarFilters, result.preferences.tags)));
			if (change.showLanding !== undefined) landing.catchUp();
			// Turned on again, what was read before it was turned off may be old.
			if (!orchestrated && result.preferences.showOrchestration) orchestration.catchUp(true);
			followSavedAgents(before, result.preferences.agents);
			// A tag removed moved its worktrees back to Work in the same save.
			if (change.tags !== undefined) void readSidebarTags();
		}
		return result;
	}

	/** Saves a set of picked colors as they are picked: one save at a time, and what was picked meanwhile after it. */
	function colorSaver(key: "planLimitsColors" | "landingColors") {
		const pendingKey = `${key}Pending` as const;
		const problemKey = `${key}Problem` as const;
		const save = mergeOverlapping<"colors">(async () => {
			const pending = state[pendingKey];
			if (pending === null) return;
			const result = await savePreferences({ [key]: pending });
			if (state[pendingKey] === pending) {
				update({ [pendingKey]: null, [problemKey]: result.outcome === "failed" ? result.message : null });
			}
		});
		return (colors: Preferences[typeof key]): Promise<void> => {
			update({ [pendingKey]: colors, [problemKey]: null });
			return save("colors");
		};
	}

	const setPlanLimitsColors = colorSaver("planLimitsColors");
	const setLandingColors = colorSaver("landingColors");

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
		const kept = state.agentUsage === null ? null : keptUsage(state.agentUsage, agents);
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

	const shownFirst = createShownFirst({
		state: () => state,
		update: patch => update(patch),
		savePreferences,
		tell: text => showToast(text, true),
	});

	const saveChopOrder = (chopOrder: ChopArrangements, also: Omit<Partial<Preferences>, "chopOrder"> = {}) => shownFirst.save("chopOrder", chopOrder, { also });

	/** Keep a chop that ran, from the window or a phone, among its repository's recent ones. */
	async function rememberRanChop({ repository, chop }: { repository: string; chop: string }): Promise<void> {
		const before = shownRecentChops(state);
		const recentChops = withRecentChop(before, repository, chop);
		if (recentChops === before) return;
		await shownFirst.save("recentChops", recentChops, { failure: "Could not remember the recent chop." });
	}

	async function saveSidePanelOrder(sidePanelOrder: readonly SidePanelView[]): Promise<void> {
		await shownFirst.save("sidePanelOrder", sidePanelOrder, { failure: "Could not save the order of the side panel's buttons." });
	}

	async function setChangesSectionShown(section: ChangesSection, shown: boolean): Promise<void> {
		const { title, preference } = CHANGES_SECTIONS[section];
		const result = await savePreferences({ [preference]: shown });
		if (result.outcome === "failed") showToast(`Could not ${shown ? "show" : "hide"} ${title}. ${result.message}`, true);
	}

	async function saveSectionOrder(changesSectionOrder: readonly ChangesSection[]): Promise<void> {
		await shownFirst.save("changesSectionOrder", changesSectionOrder, { failure: "Could not save the order of the sections." });
	}

	const arrangeChangesSections = (sections: readonly ChangesSection[]) => saveSectionOrder(reorderShown(shownSectionOrder(state), sections));
	const resetChangesSectionOrder = () => saveSectionOrder([]);

	async function setCommitDetailsOnHover(on: boolean): Promise<void> {
		const result = await savePreferences({ commitDetailsOnHover: on });
		if (result.outcome === "failed") showToast(`Could not turn commit details on hover ${on ? "on" : "off"}. ${result.message}`, true);
	}

	const arrangeSidePanel = (views: readonly SidePanelView[]) => saveSidePanelOrder(reorderShown(shownSidePanelOrder(state), views));
	const resetSidePanelOrder = () => saveSidePanelOrder([]);

	const dialogFrames = () => shownFirstValue(state, "dialogFrames");
	const remembersDialogs = () => state.preferences.rememberDialogs;
	const dialogFrame = (kind: DialogKind) => (remembersDialogs() ? dialogFrames()[kind] ?? null : null);

	async function keepDialogFrame(kind: DialogKind, frame: Frame | null): Promise<void> {
		if (!remembersDialogs() || sameFrame(dialogFrame(kind), frame)) return;
		await shownFirst.save("dialogFrames", withDialogFrame(dialogFrames(), kind, frame), { failure: "Could not remember the dialog's size and place." });
	}

	let zoomToast = 0;

	/** One toast for the zoom: a new one takes the place of the last, so quick presses do not pile up. */
	function showZoom(zoom: number): void {
		dismissToast(zoomToast);
		showToast(`Zoom ${zoomLabel(zoom)}`);
		zoomToast = lastToast;
	}

	async function changeZoom(step: ZoomStep): Promise<void> {
		const failure = "Could not save the zoom.";
		// Asked before the step: unread preferences hold 100%, which is not the zoom to say.
		if (shownFirst.refusal(failure) !== null) return;
		const from = shownFirstValue(state, "zoom");
		const zoom = stepZoom(from, step);
		if (zoom === from) {
			// A zoom still being saved is said when its save answers.
			if (state.shownFirst.zoom === undefined) showZoom(zoom);
			return;
		}
		const result = await shownFirst.save("zoom", zoom, { failure });
		if (result.outcome === "saved") showZoom(zoom);
	}

	const unheard = (what: string, error: unknown) => notHeard(`back about ${what}`, error);
	/** The account a repository's last review decision named, kept across runs. */
	function rememberLogin(repository: string, login: string): void {
		if (state.layout.reviewLogins[repository] === login) return;
		changeLayout({ ...state.layout, reviewLogins: { ...state.layout.reviewLogins, [repository]: login } });
		void saveLayout("layout");
	}
	// The Review tab's reads, decisions, and syncs (see ./review-tabs.ts).
	const reviewTabs = createReviewTabs({
		engine,
		state: () => state,
		update: patch => update(patch),
		rememberLogin,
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
		closedDocs: ids => docs.closed(...ids),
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

	/** Drop the notes a pasted review held, unless they changed meanwhile. */
	function dropSentNotes(worktreeId: string, held: readonly ReviewNote[]): void {
		const notes = state.reviews[worktreeId];
		if (!notes) return;
		const sent = new Map(held.map(note => [note.id, note.text]));
		changeNotes(worktreeId, notes.filter(note => sent.get(note.id) !== note.text));
	}

	let lastNote = 0;
	function changeNotes(worktreeId: string, notes: readonly ReviewNote[]): void {
		const { [worktreeId]: _gone, ...others } = state.reviews;
		const chosen = state.chosenNote;
		// A chosen note that went is no longer chosen.
		const chosenGone = chosen !== null && chosen.worktree === worktreeId && !notes.some(note => note.id === chosen.id);
		update({ reviews: notes.length > 0 ? { ...others, [worktreeId]: notes } : others, ...(chosenGone ? { chosenNote: null } : {}) });
	}

	// The Changes view's commit graph, the sections under it, and the commits' diff tabs (issue 836).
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
		docs,
	});

	/** Every file of a worktree, the ignored ones when asked. Never throws. */
	async function listFilesOf(worktreeId: string, ignored: boolean): Promise<WorktreeFilesResult> {
		const selection = selectionFor(state.repositories, worktreeId);
		const worktree = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		if (!selection || !worktree) return { outcome: "not-listed", message: "That worktree is no longer listed. The files were not listed." };
		return engine.listWorktreeFiles({ repository: selection.repository, worktree: worktree.path, ignored });
	}

	/** The lines of a worktree's files that hold a text. Never throws. */
	async function searchWorktreeText(worktreeId: string, query: string, wholeWord = false, how: { matchCase?: boolean | undefined; each?: boolean | undefined } = {}): Promise<WorktreeTextSearchResult> {
		const selection = selectionFor(state.repositories, worktreeId);
		const worktree = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		if (!selection || !worktree) return { outcome: "not-listed", message: "That worktree is no longer listed. The files were not searched." };
		return engine.searchWorktreeText({ repository: selection.repository, worktree: worktree.path, query, ...(wholeWord ? { wholeWord } : {}),
			...(how.matchCase === undefined ? {} : { matchCase: how.matchCase }), ...(how.each ? { each: true } : {}),
		});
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

	const searchView = createSearchView({
		getState: () => state,
		update,
		engine,
		show: () => {
			if (sidePanelView(state) === "search" && sidePanelShown(state)) return;
			changeLayout({ ...state.layout, chopsOpen: true, sidePanel: "search" });
			void saveLayout("layout");
		},
		reloadRepository: path => void reloadOne(path),
	});

	/**
	 * Search in files over the selected worktree (issue 760, 754): the box,
	 * opened, or closed when it is open. With Find and replace on, the side
	 * panel's Search view, shown and given the keyboard (issue 1661).
	 */
	function toggleSearchFiles(start: SearchFilesStart = {}): void {
		if (state.dialog?.kind === "search-files") update({ dialog: null });
		else if (state.dialog === null && state.quitRequest === null && state.selection !== null && quickOpenBlockedReason(state) === null) {
			if (state.preferences.findAndReplace) searchView.open(state.selection.worktree, start);
			else update({ dialog: { kind: "search-files", worktree: state.selection.worktree, ...start } });
		}
	}

	/** Go to definition elsewhere, find references, and go back, with the places jumped from (issue 754). */
	const editorJumps = createEditorJumps({
		getState: () => state,
		openFile,
		searchWorktreeText,
		openSearchFiles: toggleSearchFiles,
	});

	/** The file tab a step showed last, until its viewer takes the keyboard. */
	let steppedTo: string | null = null;

	function stepFile(id: string, by: 1 | -1): void {
		const view = state.files[id];
		if (view?.from === undefined) return;
		const steps = fileSteps(view.from.order, view.from.path);
		const target = by === 1 ? steps?.next : steps?.previous;
		if (!target) return;
		openFile(view.worktree, target.path, target.line === null ? undefined : { line: target.line }, undefined, {
			from: { order: view.from.order, path: target.path },
			// A tab with a draft to keep, or a save under way, stays on its file.
			into: docs.staysOnFile(view) ? undefined : id,
			stepped: true,
		});
	}

	function takeFileStep(id: string): boolean {
		if (steppedTo !== id) return false;
		steppedTo = null;
		return true;
	}

	function openFile(worktreeId: string, path: string, at?: { line: number; column?: number | null }, jump?: FileJump, how: OpenFileHow = {}): void {
		const { from } = how;
		const selection = selectionFor(state.repositories, worktreeId);
		const worktree = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktreeId);
		if (!selection || !worktree) return;
		const relative = pathInWorktree(worktree, path);
		// A complete path outside the worktree opens read-only; a relative one that steps out does not open.
		const outside = relative === null ? normalCompletePath(path) : null;
		const wanted = relative ?? outside;
		// A new object for every link, so the same place asked twice is gone to twice.
		const place: FilePlace | null = at === undefined ? null : { line: at.line, column: at.column ?? null };
		const { id, patch, read } = docs.showingFile({
			worktree: worktreeId, repository: selection.repository, worktreePath: worktree.path,
			path, wanted, outside: outside !== null, place, from, sticky: how.sticky === true, into: how.into,
		});
		steppedTo = how.stepped === true ? id : null;
		editorJumps.opened(worktreeId, jump);
		update(patch);
		if (relative !== null) recordOpened(worktree.path, relative);
		if (read) void fileViewer.read(id);
	}

	/** Remember a file of a worktree as the one opened last; only once the saved layout was read, so a default one is never saved over it. */
	function recordOpened(worktree: string, path: string): void {
		if (savedLayout !== null) showLayout(rememberRecentFile(state.layout, worktree, path));
	}

	function editFile(id: string): void {
		const view = state.files[id];
		if (!view || !canEditFile(view)) return;
		fileViewer.change(id, { mode: "edit", draft: view.draft ?? editableFileText(view)! });
	}

	/** Forget the notes of worktrees that are gone. A repository that could not be read keeps its notes (see `knownWorktrees`). */
	function forgetGoneReviews(): void {
		const known = knownWorktrees();
		const reviews = keepEntries(state.reviews, id => known.has(id));
		if (reviews !== state.reviews) update({ reviews });
		const searches = keepEntries(state.searches, id => known.has(id));
		if (searches !== state.searches) update({ searches });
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

	const containerReads = latestReads<string>();
	async function readContainers(repository: string): Promise<void> {
		const { stale, outcome } = await containerReads.read(repository, () => engine.readContainers({ repository }));
		// Not heard: the last answer stays, and the view asks again by itself.
		if (stale || !outcome.ok) return;
		const answer = outcome.answer;
		if (answer.outcome === "hidden") return;
		update({
			containers: { ...state.containers, [repository]: answer },
			...(answer.outcome === "read" ? { strayContainers: answer.strays } : {}),
			...(answer.outcome === "unavailable" ? { strayContainers: [] } : {}),
		});
	}

	/** Ask the engine for the action, and answer what went wrong, or null. */
	async function askForAction(repository: string, action: ContainerAction, containers: readonly ActedContainer[]): Promise<string | null> {
		try {
			const result = await engine.actOnContainers({ repository, action, ids: containers.map(container => container.id) });
			return result.message === null ? null : namedInWords(result.message, containers);
		} catch (error) {
			return notHeard("back about the containers", error);
		}
	}

	/** The ports of the selected worktree again, so a clash with a container that is gone goes. */
	async function readSelectedPorts(): Promise<void> {
		if (state.selection) await readPorts(state.selection.repository, state.selection.worktree);
	}

	async function actOnContainers({ repository, action, containers: asked }: Parameters<AppStore["actOnContainers"]>[0]): Promise<void> {
		const { containers, work } = startContainerWork(state, action, asked);
		if (containers.length === 0) return;
		update(work);
		const problem = await askForAction(repository, action, containers);
		// Read before the rows stop saying so, so none goes back to how it was for a moment.
		await Promise.all([readContainers(repository), readSelectedPorts()]);
		update(endContainerWork(state, containers, problem));
		if (containersPanelShown(state) && state.selection?.repository === repository) return;
		showToast(problem ?? describeActed(action, containers.length), problem !== null);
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
			await Promise.all([botWork.readRecords(repositoryPath), readSlackStates(repositoryPath), readWatchJobs(repositoryPath)]);
			botWork.listed(repositoryPath, answer);
			return answer;
		})();
		botsReads.set(repositoryPath, read);
		return read;
	}

	const watchReads = latestReads<string>();
	/** Read how the jobs of the repository's watch bots stand, when its latest list has one. */
	async function readWatchJobs(repositoryPath: string): Promise<void> {
		const list = state.bots[repositoryPath]?.list ?? null;
		if (list?.state !== "listed" || !list.bots.some(bot => bot.settings?.watch !== undefined)) return;
		const reading = watchReads.begin(repositoryPath);
		let jobs: WatchJobs;
		try {
			jobs = await engine.readWatchJobs(repositoryPath);
		} catch {
			// Kept as last read: the next read tries again.
			return;
		}
		if (reading.latest()) changeBots(repositoryPath, view => ({ ...(view ?? emptyBotsView()), jobs }));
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
				return [[name, await engine.slackState(repositoryPath, name, slack.app, slack.owner, slack.mode === "watch")]];
			} catch {
				// Kept as last read: the next read tries again.
				return [];
			}
		}));
		if (!reading.latest()) return;
		changeBots(repositoryPath, view => withSlackStates(view, bots.map(bot => bot.name), Object.fromEntries(read.flat())));
	}

	function changeBots(repositoryPath: string, change: (view: BotsView | undefined) => BotsView): void {
		update({ bots: { ...state.bots, [repositoryPath]: change(state.bots[repositoryPath]) } });
	}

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
			const read = await readBotText(repositoryPath, name, before!.path);
			const { files, problem: unread } = await readWatchFiles(repositoryPath, name, before!.settings?.watch?.files ?? []);
			// Nothing unread is approved, the files a watch bot runs included.
			const problem = read.problem ?? unread;
			const text = problem === null ? read.text : null;
			const after = listedBot(await readBots(repositoryPath), name);
			if (!sameBotDigests(after, before!)) continue;
			if (state.dialog !== null && state.dialog.kind !== "palette") {
				showToast(`${name} needs your approval. Turn it on again once this dialog is closed.`, true);
				return;
			}
			update({ dialog: { kind: "approve-bot", repository: repositoryPath, bot: after, text, problem, watchFiles: files } });
			return;
		}
		showToast(`${name} kept changing while it was read. Turn it on again.`, true);
	}

	/** Read a bot's file, by the path Timber gave, for the approval dialog: its text, or why it shows none. */
	async function readBotText(repositoryPath: string, name: string, path: string): Promise<{ text: string | null; problem: string | null }> {
		const relative = botFileInCheckout(repositoryPath, path);
		if (relative === null) return { text: null, problem: describeBotFileUnread(path, "it is not a file in .timber/bots of the primary checkout.") };
		return readForApproval(repositoryPath, name, relative);
	}

	/** Read one file of the primary checkout for the approval dialog: its text, or why it shows none. */
	async function readForApproval(repositoryPath: string, name: string, relative: string): Promise<{ text: string | null; problem: string | null }> {
		let read: Awaited<ReturnType<Engine["readWorktreeFile"]>>;
		try {
			read = await engine.readWorktreeFile({ repository: repositoryPath, worktree: repositoryPath, path: relative });
		} catch (error) {
			read = { outcome: "failed", message: unheard(`the file of ${name}`, error) };
		}
		return botFileText(relative, read);
	}

	/** Read each file a watch bot's approval covers, in the order the bot file lists them, until one cannot be shown. */
	async function readWatchFiles(repositoryPath: string, name: string, paths: readonly string[]): Promise<{ files: { path: string; text: string }[]; problem: string | null }> {
		const files: { path: string; text: string }[] = [];
		for (const path of paths) {
			const { text, problem } = await readForApproval(repositoryPath, name, path);
			if (text === null) return { files, problem };
			files.push({ path, text });
		}
		return { files, problem: null };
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
		const refused = await terminalSessions.startChop({ repository: repositoryPath, worktreeId, worktreePath: worktree.path, name, size, approve, text });
		if (refused !== null) blocked(refused);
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
			await terminalSessions.sendChop({ repository: repositoryPath, worktreeId, worktreePath: worktree!.path, name, size, session: where.session, approve, text });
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

	/** Stash through the Changes view's write-then-read path; a file open in a file tab keeps its unsaved edits. */
	function stashFiles(files: readonly FileChange[], message: string, shown: string[][]): Promise<StashResult | null> {
		const worktreeId = state.changes?.worktree;
		return changesView.stashFiles(files, message, shown, (worktreePath, paths) => {
			update({ stashWrites: state.stashWrites + 1 });
			if (worktreeId !== undefined) fileViewer.stashed(worktreeId, worktreePath, paths);
		});
	}

	/** A stash action through the same path: it may change files on disk, so the worktree's open files are read again. */
	function stashAction(worktreeId: string, action: StashAction, stash: StashRef): Promise<StashActionResult | null> {
		const repository = state.changes?.repository ?? "";
		return changesView.stashAction(worktreeId, action, stash, result => {
			update({ stashWrites: state.stashWrites + 1 });
			if (action === "drop" || result.outcome === "refused") return;
			// Only read: an open file keeps its undo history and unsaved edits.
			for (const file of Object.values(state.files)) if (file.worktree === worktreeId) void fileViewer.read(file.id);
		}, () => reloadOne(repository));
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
			// The worktree may have left the list while the commit ran.
			forgetGoneForms();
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
		// The worktree left the list while the agent ran: nothing of this run is for one made again at that path.
		if (!knownWorktrees().has(worktreeId)) {
			changeGeneration(worktreeId, kind, null);
			return;
		}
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
		// A step in a tab, or a tab shown again with no file opened, names it in `into`.
		const { patch } = docs.showing("diffs", {
			worktree: view.worktree,
			same: tab => sameFileChange(tab.file, selected),
			sticky,
			into,
			tab: ({ id, preview }, open) => ({ id, worktree: view.worktree, file: selected, preview, ...(open?.stagedOnly === true ? { stagedOnly: true } : {}) }),
		});
		await changesView.selectFile(selected, patch);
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
		// A tab that shows the next file already is shown, and this one stays as it is.
		const elsewhere = Object.values(state.diffs).some(tab => tab.worktree === view.worktree && sameFileChange(tab.file, next));
		if (shown !== undefined && !elsewhere && next.path !== shown.file.path && !docs.mayLeaveDiffs([shown.id], { kind: "step", by: step })) return null;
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

	function closeDiff(id: string): void {
		const tab = state.diffs[id];
		if (!tab || !docs.mayLeaveDiffs([id], { kind: "close-diff", tab: id })) return;
		const patch = docs.closed(id);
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

	/** Show only what is staged in a diff tab, or its unstaged edits too (see `stagedOnlyDiffs` in ./open-documents.ts). */
	async function showStagedOnly(id: string, only: boolean): Promise<void> {
		const diffs = docs.stagedOnlyDiffs(id, only);
		if (diffs === null) return;
		const tab = diffs[id]!;
		const reading = state.changes?.worktree === tab.worktree && state.changes.selected !== null && sameFileChange(state.changes.selected, tab.file);
		if (reading) await changesView.readDiffAfresh({ diffs });
		else update({ diffs });
	}

	function chooseDiffLayout(diffLayout: DiffLayout): void {
		if (state.layout.diffLayout === diffLayout) return;
		changeLayout({ ...state.layout, diffLayout });
		void saveLayout("layout");
	}

	async function compareChanges(compare: Comparison): Promise<void> {
		const view = state.changes;
		if (!view) return;
		// Every diff tab of the worktree closes with the old list.
		if (view.compared !== compare && !docs.mayLeaveDiffs(Object.values(state.diffs).filter(tab => tab.worktree === view.worktree).map(tab => tab.id), { kind: "compare", compare })) return;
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
		await changesView.readAfresh(view.repository, view.worktree, docs.closedDiffs(view.worktree));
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
		const tracked = async (): Promise<OpenInEditorResult> => {
			let answer!: OpenInEditorResult;
			await track({ kind: "open-in-editor", worktree: request.worktree }, async () => {
				answer = await ask();
			});
			return answer;
		};
		// A terminal editor is a session start, so its answer is handled as one.
		return terminalSessions.whileStarting(tracked, answer => showEditorAnswer(request, answer, selectedAtPress));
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
	function showEditorSession(answered: TerminalSession, selectedAtPress: string | null): void {
		const session = terminalSessions.startedSession(answered);
		// Closed before the answer came: the editor started, and there is nothing to show.
		if (session === null) return update({ editorProblem: null });
		update({
			terminals: withTerminal(state.terminals, session.id, session),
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
	 * collapsed group and dismissed setup prompt, its switches that skip the Pull and Push dialogs and "Delete my review on Done" (so a Save of
	 * the Pull section cannot write them back), its default agent, its icon, and its port address.
	 */
	function forgetRepositoryHere(path: string): void {
		if (savedLayout) savedLayout = forgetRepository(savedLayout, path);
		update({
			layout: forgetRepository(state.layout, path),
			preferences: { ...state.preferences, pull: forgetSkippedRepository(state.preferences.pull, path), push: forgetSkippedRepository(state.preferences.push, path), reviewDelete: forgetReviewDeleteRepository(state.preferences.reviewDelete, path), crews: forgetCrewRepository(state.preferences.crews, path) },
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
	 * Give a repository's rows the order `orderOf` makes of the shown top-level one, or leave them when it gives null. A
	 * row stays in its block, by its pin (issue 848) and its tag (issue 1526), and the whole top-level order is saved as
	 * shown.
	 */
	function rearrange(repository: string, orderOf: (shown: string[], rank: BlockRank) => string[] | null): Promise<void> {
		const listed = state.repositories.find(candidate => candidate.path === repository);
		if (!listed) return Promise.resolve();
		const order = orderOf(movableWorktrees(listed), sidebarRank(state, repository));
		return order === null ? Promise.resolve() : showWorktreeOrder(listed, order);
	}

	/** Move a row before `before` in its block, or with null to the block's end. */
	function moveWorktree(repository: string, path: string, before: string | null): Promise<void> {
		return rearrange(repository, (shown, rank) => moveInBlock(shown, rank, path, before));
	}

	function stepWorktree(repository: string, path: string, step: -1 | 1): Promise<void> {
		return rearrange(repository, (shown, rank) => stepInBlock(shown, rank, path, step));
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

	// The issues boards' reads and changes (see ./issue-board-session.ts).
	const issueBoard = createIssueBoardSession({
		engine: () => engine,
		boards: {
			read: repository => state.issueBoards[repository],
			write: (repository, board) => update({ issueBoards: { ...state.issueBoards, [repository]: board } }),
		},
		choices: { read: () => state.layout, save: showLayout },
	});

	// The Orchestration board's reads, what the main process tells of them, and their changes (see ./orchestration-reads.ts).
	const orchestration = createOrchestrationReads({
		engine,
		state: () => state,
		update,
		showToast,
		shownBoard: () => orchestrationShown(onScreen(state)),
	});

	// The landings, their changes and what the person ticked and typed (see ./landing-reads.ts).
	const landing = createLandingReads({
		engine,
		state: () => state,
		update,
		showToast,
		shown: () => landingShown(onScreen(state)),
	});

	const readScorecard = (repository: string): Promise<ScorecardRecord | null> => engine.readScorecard(repository).catch(() => null);
	const clearScorecard = (repository: string): Promise<ClearScorecardAnswer> => engine.clearScorecard(repository)
		.catch((error: unknown): ClearScorecardAnswer => ({ outcome: "refused", message: `${unheard("the record", error)}. Open the scorecard again before trying again.` }));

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

	async function pickOrchestrator(repository: string, chat: PickedChatChoice, message: string | null): Promise<string | null> {
		const ask = (picked: PickedChat) => orchestration.actions.pickOrchestrator({ repository, chat: picked, message });
		let refused: string | null;
		if ("session" in chat) {
			const answer = await ask(chat);
			refused = answer.outcome === "picked" ? null : answer.message;
		} else {
			refused = await terminalSessions.startPicked(chat.request, chat.chip, () => ask({ open: chat.request }));
		}
		// The sleeping chats it took over from lead no more, as what is saved of them says.
		if (refused === null) update({ savedChips: state.savedChips.map(saved => saved.repository === repository && saved.path === repository ? { ...saved, saved: unmarkedSaved(saved.saved) } : saved) });
		return refused;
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
			// Start work may have assigned the issue.
			issueBoard.changed(repository);
			// The board stays open, so it is read again: the card then offers its worktree, not Start work.
			if (boardShown(onScreen(state)) === repository) void issueBoard.refreshBoard(repository);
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

	async function mergeInBase(request: MergeRequest): Promise<MergeResult> {
		let result: MergeResult;
		try {
			result = await engine.mergeInBase(request);
		} catch (error) {
			const diagnostic = `The app did not hear how the merge ended: ${messageOf(error)}. The engine did not answer, so what it did is unknown. Check the worktree before trying again.`;
			result = { outcome: "failed", ran: true, failure: { command: null, diagnostic, output: null } };
		} finally {
			await reloadOne(request.repository);
		}
		return result;
	}

	function showSidePanel(view: SidePanelView): boolean {
		if (!canToggleSidePanel(state, view)) return false;
		if (sidePanelShown(state) && sidePanelView(state) === view) return true;
		changeLayout({ ...state.layout, chopsOpen: true, sidePanel: view });
		void saveLayout("layout");
		return true;
	}

	/** Compare a worktree with its base, or show what is uncommitted, and read that list afresh. */
	async function showComparison(repository: string, worktreeId: string, compare: Comparison): Promise<void> {
		const layout = chooseComparison(state.layout, worktreeId, compare);
		if (layout !== state.layout) {
			changeLayout(layout);
			void saveLayout("layout");
		}
		await changesView.readAfresh(repository, worktreeId);
	}

	async function showUncommittedChanges(repository: string, worktreeId: string): Promise<void> {
		// `select` would leave another worktree shown, and Changes would open on that one.
		if (!selectionFor(state.repositories, worktreeId)) return showToast("That worktree is not listed any more.", true);
		select(worktreeId, "workspace");
		if (!showSidePanel("changes")) return showToast("Changes cannot be shown now.", true);
		await showComparison(repository, worktreeId, "uncommitted");
	}

	async function runSyncAction(request: SyncActionRequest): Promise<SyncActionResult> {
		let result: SyncActionResult;
		try {
			result = await engine.runSyncAction(request);
		} catch (error) {
			const diagnostic = `The app did not hear how the ${request.action} ended: ${messageOf(error)}. The engine did not answer, so what ${request.action === "push" || request.action === "force-push" ? "Timber" : "Git"} did is unknown. Check the worktree before trying again.`;
			result = { outcome: "failed", action: request.action, ran: true, failure: { command: null, diagnostic, output: null } };
		} finally {
			await reloadOne(request.repository);
		}
		return result;
	}

	/**
	 * Pull or Push without the dialog, for a worktree whose repository skips
	 * it. The same commands and checks as the dialog's (`runSyncAction`).
	 * Worked: the dialog's toast. Refused or failed: the dialog opens on the
	 * outcome, with Git's or Timber's words and the commands, unless another
	 * dialog is open, which it would replace: then a toast says what was said.
	 * Answers false, and runs nothing, when the dialog has to ask: the branch
	 * has no upstream on a remote, as one never published, or Push is not
	 * offered to it now, so nothing showed its command.
	 */
	function syncWithoutAsking(action: SkippableSync, request: Extract<DialogRequest, { kind: "sync-action" }>, worktree: Worktree): boolean {
		const target = syncTargetOf(worktree.sync);
		if (target === null || worktree.sync?.kind !== "tracking") return false;
		if (action === "push" && !syncActionApplies("push", worktree.sync)) return false;
		const upstream = worktree.sync.upstream;
		const label = worktreeLabel(worktree);
		// The palette closes, as it does for every entry that is not a dialog.
		if (state.dialog?.kind === "palette") update({ dialog: null });
		void track({ kind: "sync-worktree", action, repository: request.repository, worktree: worktree.path }, async () => {
			const ended = await runSyncAction({ action, repository: request.repository, worktree: worktree.path, target });
			const presented = presentSyncResult(action, label, upstream, ended);
			if (presented.ok) {
				showToast(presented.toast, presented.problem === true);
				return;
			}
			if (ended.outcome === "done") return;
			// The dialog has nothing to show for a worktree that left the list, so the toast says what was said then too.
			const free = (state.dialog === null || state.dialog.kind === "palette") && state.quitRequest === null;
			if (free && worktreeOf(request.repository, request.worktree) !== null) update({ dialog: { ...request, ended } });
			else showToast(`${SYNC_ACTION_WORDS[action].failureTitle}${action === "pull" ? " into" : ""} ${label}. ${presented.failure.diagnostic}`, true);
		});
		return true;
	}

	/** Whether a Pull or Push asked for needs no dialog: one without it already runs in the worktree, or its setting skips the dialog and it runs now. */
	function syncNeedsNoDialog(request: Extract<DialogRequest, { kind: "sync-action" }>): boolean {
		const { action, repository, ended } = request;
		const worktree = worktreeOf(repository, request.worktree);
		if (!isSkippableSync(action) || ended !== undefined || !worktree) return false;
		const { pulling, pushing } = syncOptionsOf(state, repository, worktree.path);
		if (action === "pull" ? pulling : pushing) return true;
		return !confirmsSync(state.preferences[action], repository) && syncWithoutAsking(action, request, worktree);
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
		// A new base is a different list: it is read afresh, so nothing of the old one shows under the new header.
		await showComparison(request.repository, worktree.id, "base");
		return result;
	}

	function changeForm(id: string, change: Partial<PullRequestForm>): void {
		const form = state.pullRequestForms[id];
		if (form) update({ pullRequestForms: { ...state.pullRequestForms, [id]: { ...form, ...change } } });
	}

	/** Each repository's worktrees as its last good read listed them. */
	const lastListed = new Map<string, readonly string[]>();

	/** The worktrees that may still be there. A repository that could not be read says nothing of which are gone, so its last good list counts too. */
	function knownWorktrees(): ReadonlySet<string> {
		return new Set(state.repositories.flatMap(repository => {
			const ids = repository.worktrees.map(worktree => worktree.id);
			if (!repository.available || repository.failure !== null) return [...ids, ...lastListed.get(repository.path) ?? []];
			lastListed.set(repository.path, ids);
			return ids;
		}));
	}

	/** Forget the forms, agent runs, commit messages, and commit outcomes of worktrees that are gone, so one made again at that path starts afresh. What runs is kept until it ends. */
	function forgetGoneForms(): void {
		const known = knownWorktrees();
		const pullRequestForms = keepEntries(state.pullRequestForms, (id, form) => known.has(id) || form.running);
		if (pullRequestForms !== state.pullRequestForms) update({ pullRequestForms });
		const generations = keepEntries(state.generations, (id, runs) => known.has(id) || Object.values(runs).some(run => run.running));
		if (generations !== state.generations) update({ generations });
		const commitRuns = keepEntries(state.commitRuns, (id, run) => known.has(id) || run.running);
		if (commitRuns !== state.commitRuns) update({ commitRuns });
		const commitMessages = keepEntries(state.commitMessages, id => known.has(id) || commitRuns[id]?.running === true);
		if (commitMessages !== state.commitMessages) update({ commitMessages });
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

	async function previewBranchDelete(request: BranchDeletePreviewRequest): Promise<BranchDeletePreviewResult> {
		try {
			return await engine.previewBranchDelete(request);
		} catch (error) {
			return { outcome: "failed", failure: { command: null, diagnostic: `The preview did not answer: ${messageOf(error)}`, output: null } };
		}
	}

	async function deleteBranch(request: BranchDeleteRequest): Promise<BranchDeleteResult> {
		let result: BranchDeleteResult;
		try {
			result = await engine.deleteBranch(request);
		} catch (error) {
			const failure = notHeardFailure("how the delete ended", error, ". What it did is unknown, so check the list of branches before trying again.");
			result = { outcome: "failed", ran: true, failure: { ...failure, command: describeBranchDeleteApply(request.branch) } };
		}
		const gone = result.outcome === "deleted" || result.gone !== undefined;
		update({
			branchWrites: state.branchWrites + 1,
			// Noted only for a branch known to be gone: a later removal of one that stayed would move the keyboard too.
			deletedBranch: gone ? { repository: request.repository, branch: request.branch } : null,
			...(gone ? { graphChoices: graphChoicesWithout(request.repository, request.branch) } : {}),
		});
		return result;
	}

	/** The graph choices with each one of a deleted branch, in its own repository, back on the worktree's branch. */
	function graphChoicesWithout(repository: string, branch: string): AppState["graphChoices"] {
		const worktrees = new Set(state.repositories.find(candidate => candidate.path === repository)?.worktrees.map(worktree => worktree.id));
		return Object.fromEntries(Object.entries(state.graphChoices).map(([id, choice]) =>
			[id, worktrees.has(id) && choice.scope === "ref" && choice.ref === branch ? BRANCH_GRAPH : choice]));
	}

	function branchDeleteSeen(): void {
		if (state.deletedBranch !== null) update({ deletedBranch: null });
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
		const running = sessionsOf(state, worktree.id).find(session => isResolveSession(session) && session.state.kind === "running");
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

	/** Start what a handoff opens, in front of the person, or, with `stay`, behind what they look at (issue 1475) with a toast that names it. */
	function openHandedOff(repository: string, worktree: Worktree, opening: HandoffOpening, stay: boolean): void {
		const reported = { id: worktree.id, path: worktree.path, branch: worktree.branch };
		if (!stay) {
			if (opening.kind === "shell") openTerminalIn(repository, worktree.path);
			else startSessionsIn(repository, reported, opening.sessions);
			return;
		}
		const sessions = opening.kind === "shell" ? { setup: false, agent: null, shell: true } : opening.sessions;
		const made = describeHandoffInBackground(worktreeLabel(worktree));
		showToast(sessions.agent === null ? made : backgroundAgentToast(made, sessionAgentLabel(sessions.agent)));
		startSessionsIn(repository, reported, sessions, { stay });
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
	 *
	 * From a session an agent runs in (issue 1475), nothing is selected and the
	 * tab and the keyboard stay: the sessions start in the background, and a
	 * toast names the worktree.
	 */
	async function takeHandoff(handoff: WorktreeHandoff): Promise<void> {
		// Asked before the reads, since the agent may end while they run.
		const stay = state.terminals.some(session => session.id === handoff.session && agentRuns(session));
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
		openHandedOff(handoff.repository, worktree, handoffSessions(handoff, session), stay);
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

	/** Whether revealing this sleeping chip leaves it asleep: it was put to sleep, and the press did not name it to wake it. */
	const leftAsleep = (sleeping: SavedChip | undefined, wake: boolean): boolean => !wake && sleeping !== undefined && staysAsleep(state, sleeping);

	function revealSession(id: string, wake = false): void {
		const chip = chipToShow(state, id);
		const selection = chip && selectionFor(state.repositories, chip.worktree);
		if (!chip || !selection) return;
		const { worktree, sleeping } = chip;
		const { layout, opened } = layoutRevealing(selection);
		// Showing a session puts any issues board or arena's dashboard away, so the session is what shows.
		// One update, so the sidebar draws the selection and the opened layout together.
		update({ selection, main: null, tab: "workspace", shownSessions: { ...state.shownSessions, [worktree]: id }, ...chipOverDocs(state, worktree), layout });
		// After it shows: with several panes, only the shown session's terminal takes the keyboard, so asked before, another pane's would.
		// A sleeping chip starts, unless it was put to sleep (issue 533) and the press did not ask to wake it (issue 1221),
		// and its terminal takes the wish once it shows (issue 1008).
		const asleep = leftAsleep(sleeping, wake);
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

	/** A session started, changed, or ended, once the first list of sessions answered. */
	function terminalChanged(change: TerminalChange): void {
		const stopped = timberSessionStopped(state.terminals, change);
		const sessionBefore = state.terminals.find(session => session.id === change.id);
		fetchIfTurnEnded(sessionBefore, change.session);
		// A hook is checked again when a session of its agent starts, so Settings never shows an old answer.
		const isNew = change.session !== null && !state.terminals.some(session => session.id === change.id);
		if (isNew && change.session?.program !== undefined && hookedAgent(change.session.program) !== null) void loadStatusHooks();
		if (change.session) update({ terminals: withTerminal(state.terminals, change.id, change.session) });
		else update(withoutSession(state, change.id));
		terminalSessions.sessionChanged(change, sessionBefore);
		signInEnded(sessionBefore, change);
		botWork.sessionChanged(change.session ?? sessionBefore);
		// What a Timber session such as setup or resolving a rebase changed shows in the repositories. Read them all again,
		// since how it ended does not say which ones it touched.
		if (stopped) void reloadAll("all");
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
			// Heard before the first list: a start answered later must still know a session went, and an agent waiting for
			// setup hears it end. With no session before, no new agent's prompt is told here.
			terminalSessions.sessionChanged(change, undefined);
		}
		update({ terminals, unseenSessions: state.unseenSessions.filter(id => terminals.some(session => session.id === id)) });
		// A Timber session that stopped before the sessions were listed may have changed things after the repositories were read.
		if (stopped) void reloadAll("all");
		terminalSessions.listed();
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
		const result = await terminalSessions.pasteInto(sessionId, message);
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
		return terminalSessions.whyNoPasteAgentNow(listed.repository, listed.worktree) ?? { listed, agent };
	}

	/** Start a new agent found by `newPasteAgent` with text to paste once it is ready. */
	function startPasteAgent(found: Exclude<Awaited<ReturnType<typeof newPasteAgent>>, string>, message: string, size: { cols: number; rows: number }, given: Pick<PasteStart, "dialog" | "words" | "pasted">): Promise<string | null> {
		return terminalSessions.startPasteAgent({ repository: found.listed.repository, worktree: found.listed.worktree, agent: found.agent.name, message, size, ...given });
	}

	/** Start the default agent with a review. With `notes`, the notes it holds go once it pasted them; decisions give it none, so none go. */
	async function startReviewAgentWith(worktreeId: string, message: string, size: { cols: number; rows: number }, withNotes: boolean): Promise<string | null> {
		const found = await newPasteAgent(worktreeId);
		if (typeof found === "string") return found;
		// The notes as they are now are the ones the message holds.
		const notes = withNotes ? state.reviews[worktreeId] ?? [] : [];
		return startPasteAgent(found, message, size, { dialog: withNotes ? "send-review" : "send-decisions", pasted: () => dropSentNotes(worktreeId, notes) });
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
		const result = await terminalSessions.pasteInto(session.id, message);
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
		const problem = await startPasteAgent(target.found, message, request.size, { dialog: "send-rebase-conflicts", words: conflictsWords(backup) });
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
		if (listed === null) return NOT_LISTED_WORKTREE;
		if (state.changes?.worktree !== worktreeId) await readChanges(listed.repository, worktreeId);
		const view = state.changes;
		if (view?.worktree !== worktreeId) return REVIEW_CHANGES_UNREAD;
		if (view.compared !== "base") {
			if (view.base !== null && !view.base.usable) return REVIEW_BASE_UNUSABLE;
			await compareChanges("base");
		}
		const now = state.changes;
		if (now?.worktree !== worktreeId || now.compared !== "base" || now.files === null) return REVIEW_CHANGES_UNREAD;
		const file = reviewedFile(now.files, path);
		if (!file) return notInReviewDiff(path);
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
		if (request.kind === "sync-action" && syncNeedsNoDialog(request)) return;
		// "Open review link" with no link starts with one that arrived while another dialog showed.
		if (request.kind === "open-review-link" && request.link === undefined) {
			const waiting = reviewLinks.takeWaiting();
			if (waiting !== null) return update({ dialog: { kind: "open-review-link", link: waiting } });
		}
		update({ dialog: request });
	}

	/** Keep my computers as the engine listed them. A list it cannot read says nothing about them. */
	function keepComputers(list: ComputerList): ComputerList {
		if (list.problem === null) {
			const shown = list.computers.some(computer => computer.id === state.computer) ? state.computer : null;
			update({ computers: list.computers, computer: shown });
		}
		return list;
	}

	async function listComputers(): Promise<ComputerList> {
		try {
			return keepComputers(await engine.listComputers());
		} catch (error) {
			return { computers: [], problem: messageOf(error) };
		}
	}

	/** Something asked to be seen here: this computer again, before it shows. */
	const here = <T>(show: (value: T) => void) => (value: T) => {
		api.showComputer(null);
		show(value);
	};

	// Named for the steps a question about unsaved edits held back (see ./open-documents.ts).
	const api: AppStore = {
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
			removals.report();
			let heard: TerminalChange[] | null = [];
			const stops = [
				engine.onPhoneRemovalsChanged(rows => void removals.followPhones(rows)),
				// The main checkout's chops file changed: list them again, if they are on screen.
				engine.onChopsChanged(repository => {
					if (state.chops?.repository === repository) void readChops(repository);
				}),
				engine.onChopRan(ran => void rememberRanChop(ran)),
				engine.onRepositoryChanged(repositoryChanged),
				// A phone decided or synced a review (issue 1520), or this window did: the other's shows without a fetch.
				engine.onReviewChanged(({ repository, worktree, login }) => {
					if (login !== null) rememberLogin(repository, login);
					reviewTabs.changed(repository, worktree);
				}),
				...orchestration.subscribe(),
				landing.subscribe(),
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
				engine.onShowSession(here(id => revealSession(id))),
				engine.onShowOrchestration(here(repository => openOrchestration(repository))),
				engine.onReviewLinkArrived(here(() => void reviewLinks.arrived())),
				// The keyring answered late, or was unlocked: my computers can be read now.
				engine.onPhoneStatusChanged(() => void listComputers()),
				// What a Slack bot did goes in its log: who called it or was refused, and its replies. Never a message's text.
				engine.onSlackActivity(activity => botWork.note(activity.repository, activity.bot, describeSlackActivity(activity))),
				// A Slack bot lost or found Slack: read the states again (issue 921).
				engine.onSlackStateChanged(repository => void readSlackStates(repository)),
				engine.onWorktreeHandedOff(handoff => void takeHandoff(handoff)),
				// A newer Timber release came out: ask for the status again, so the banner shows.
				engine.onTimberChanged(() => void findTimber(() => engine.timberStatus())),
				engine.onAppUpdateChanged(appUpdateChanged),
				engine.onSpeechChanged(speechChanged),
				// A Slack message called an issue-mode bot: make its issue and take it (issue 673).
				engine.onSlackCall(call => void botWork.slackCall(call)),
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
				// A phone's Refresh or limit reset (issue 1357): the answer comes from the read just made for it.
				engine.onAgentUsageChanged(() => void loadAgentUsage()),
				// A phone turned a bot on or off, or shows the bots (issue 917): the row, the runner, and what the phones see follow the read.
				engine.onBotsChanged(repository => {
					if (state.repositories.some(each => each.path === repository)) void readBots(repository);
				}),
				// A watch bot's job started, ended, or was queued: its row reads how its jobs stand again.
				engine.onWatchJobsChanged(repository => void readWatchJobs(repository)),
			];
			// What was heard while the first answer was on its way is newer than it.
			const heardFetches = new Set<string>();
			readFetchStatuses(heardFetches);
			void loadLayout();
			void loadPreferences();
			void listComputers();
			void locateAgents();
			void loadAgentUsage();
			void findTimber(() => engine.timberStatus());
			// Entries an earlier version left for Gemini CLI, whose hook the app no longer offers: a banner offers to take them out (issue 1061).
			void loadRetiredHook();
			readAppVersion();
			// Questions asked before this window loaded, as after a reload or a restart.
			void orchestration.readCrewQuestions();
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
			botWork.start();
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
				botWork.stop();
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
		setPlanCollapsed(repository, planId, collapsed) {
			showLayout(choosePlanCollapsed(state.layout, repository, planId, collapsed));
		},
		setSidebarView(view) {
			showLayout(chooseSidebarView(state.layout, view));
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
		revealWorktree,
		showWorktree: worktreeId => select(worktreeId, "workspace"),
		showReview,
		showArena: (repository, arena) => arenaSessions.showArena(repository, arena),
		openBoard,
		openIssue(repository, target) {
			if (showBoard(repository)) void issueBoard.openBoardIssue(repository, target);
		},
		readIssues,
		openOrchestration,
		returnToView,
		openLanding,
		...orchestration.actions,
		...landing.actions,
		pickOrchestrator,
		runOrchestrator,
		readScorecard,
		clearScorecard,
		readBoardTrackers: issueBoard.readBoardTrackers,
		readOpenIssues: issueBoard.readOpenIssues,
		refreshBoard: issueBoard.refreshBoard,
		openIssueDetails: issueBoard.openIssueDetails,
		closeIssueDetails: issueBoard.closeIssueDetails,
		postIssueComment: issueBoard.postIssueComment,
		readIssuePeople: (repository, tracker) => issueBoard.readIssuePeople(repository, tracker),
		async assignIssue(repository, issue, choice) {
			const written = await issueBoard.assignIssue(repository, issue, choice);
			if (written === null) return;
			const said = describeAssigned(written.result, issue.tracker, issue.key, choice);
			showToast(said.text, said.problem);
			await written.settled;
		},
		async changeIssueField(repository, issue, change) {
			const written = await issueBoard.changeIssueField(repository, issue, change);
			if (written === null) return;
			const said = describeFieldChanged(written.result, issue.tracker, issue.key, change);
			showToast(said.text, said.problem);
			await written.settled;
		},
		createBoardIssue: issueBoard.createBoardIssue,
		prepareMove: issueBoard.prepareMove,
		refuseMove: issueBoard.refuseMove,
		moveIssue: async (repository, issue, target) => (await issueBoard.moveIssue(repository, issue, target))?.moved === true,
		pickBoardList: issueBoard.pickBoardList,
		pickBoardTracker: issueBoard.pickBoardTracker,
		pickBoardView(repository, view) {
			const layout = chooseIssueView(state.layout, repository, view);
			if (layout === state.layout) return;
			changeLayout(layout);
			void saveLayout("layout");
		},
		setQuickFilters: issueBoard.setQuickFilters,
		pickBoardMilestone: issueBoard.pickBoardMilestone,
		toggleBoardFilter: issueBoard.toggleBoardFilter,
		toggleSavedFilter: issueBoard.toggleSavedFilter,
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
		undoAction,
		readAlign: request => engine.readAlign(request),
		readForcePush: request => engine.readForcePush(request),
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
		showSidePanel,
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
		arrangeChangesSections,
		resetChangesSectionOrder,
		setCommitDetailsOnHover,
		setPlanLimitsColors,
		setLandingColors,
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
		setChopGroupOpen(repository, id, open) {
			showLayout(chooseChopGroup(state.layout, repository, id, open));
		},
		noteChopRenames(renames) {
			update({ chopRenaming: renames.length === 0 ? null : { renames, list: state.chops?.list ?? null } });
		},
		changeZoom,
		openInEditor,
		dismissEditorProblem() {
			if (state.editorProblem) update({ editorProblem: null });
		},
		closeDiff,
		showStagedOnly,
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
		loadFromDisk: docs.loadFromDisk,
		closeFile: docs.closeFile,
		stepFile,
		takeFileStep,
		showFileAs: (worktreeId, mode) => fileViewer.change(worktreeId, mode === "rendered" ? { mode, goTo: null } : { mode }),
		wentTo: (worktreeId, goTo) => {
			if (state.files[worktreeId]?.goTo === goTo) fileViewer.change(worktreeId, { goTo: null });
		},
		editFile,
		changeDraft: docs.changeDraft,
		keepTab: docs.keepTab,
		saveFile: (worktreeId, options) => fileViewer.save(worktreeId, options),
		toggleTask: (worktreeId, task, done) => fileViewer.toggleTask(worktreeId, task, done),
		discardEdits: docs.discardEdits,
		fileEditMemory: (id, path) => fileViewer.editMemory(id, path),
		answerUnsavedFile: docs.answerUnsavedFile,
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
		async runWatchJob(repository, bot, job) {
			let result: BotSettingResult;
			try {
				result = await engine.runWatchJob(repository, bot, job);
			} catch (error) {
				result = { ok: false, message: notHeard(`back about running ${job}`, error, ". Read the bots again to see how it stands.") };
			}
			if (result.ok && state.dialog?.kind === "run-watch-job") update({ dialog: null });
			// A refusal may mean the bot changed: its row is read again, which reads its jobs too.
			if (result.ok) await readWatchJobs(repository);
			else await readBots(repository);
			return result;
		},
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
			void botWork.retry(repository, bot, key).then(result => {
				if (!result.ok) showToast(result.message, true);
			}, error => showToast(notHeard(`back about retrying ${key}`, error, "."), true));
		},
		dismissBotItem(repository, bot, key) {
			botWork.dismiss(repository, bot, key);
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
			const started = await botWork.startAgent(repository, item, worktree.path, bot.settings.agent);
			if (!started.ok) showToast(started.message, true);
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
		readContainers,
		actOnContainers,
		dismissContainerProblem(group) {
			const { [group]: _put, ...containerProblems } = state.containerProblems;
			update({ containerProblems });
		},
		selectChangedFile: (file, sticky) => selectChangedFile(file, sticky),
		writeIndex,
		discardFiles,
		stashFiles,
		stashAction,
		previewBranchDelete,
		deleteBranch,
		branchDeleteSeen,
		takeKeyboard: changesView.takeKeyboard,
		resolveConflict: request => changesView.resolveConflict(request, () => reloadOne(request.repository)),
		finishOperation: request => changesView.finishOperation(request, () => reloadOne(request.repository)),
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
		showComputer(id) {
			if (id === state.computer || (id !== null && !state.computers.some(computer => computer.id === id))) return;
			update({ computer: id });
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
		changeSearch: searchView.changeSearch,
		searchAgain: searchView.searchAgain,
		searchFocused: searchView.searchFocused,
		replaceMatches: searchView.replaceMatches,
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
		applyDone: removals.apply,
		removeWorktree: removals.remove,
		cleanUpMerged: removals.cleanUp,
		dismissRemoval: removals.dismiss,
		async openTerminal(request) {
			await openTerminal(request);
		},
		startSessionsIn,
		readSetupWait,
		rebaseWorktree,
		mergeInBase,
		showUncommittedChanges,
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
		listSleepingSessions: request => engine.listSleepingSessions(request),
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
		answerTerminal: request => engine.answerTerminal(request),
		resizeTerminal: (id, cols, rows) => engine.resizeTerminal(id, cols, rows),
		async saveTerminalRecording(id) {
			const result = await engine.saveTerminalRecording(id).catch((error: unknown): SaveRecordingResult => ({ outcome: "failed", message: messageOf(error) }));
			if (result.outcome === "saved") showToast(`Saved the recording to ${result.path}`);
			else showToast(`Could not save the recording. ${result.message}`, true);
		},
		async copyText(text) {
			try {
				await engine.writeClipboard(text);
				return true;
			} catch {
				// Nothing was copied. What was to be copied is still there to try again.
				return false;
			}
		},
		async pasteText() {
			try {
				return await engine.readClipboard();
			} catch {
				return null;
			}
		},
		readFileImage: request => engine.readFileImage(request),
		readCommitImage: request => engine.readCommitImage(request),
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
		setContainerExpected(name, expected) {
			// Saved at once: a phone reads the marks from the saved layout (issue 1621).
			showLayout(chooseExpectedContainer(state.layout, name, expected));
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
				void listComputers();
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
				return { enabled: false, running: false, address: null, problem: `Could not ask about the phone bridge: ${messageOf(error)}`, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false } };
			}
		},
		async setPhoneBridge(request) {
			try {
				return await engine.setPhoneBridge(request);
			} catch (error) {
				return { enabled: false, running: false, address: null, problem: `Could not change the phone bridge: ${messageOf(error)}`, fingerprint: null, secureAddress: null, secureProblem: null, notify: false, notifyDone: false, notifyBell: false, permissions: { conflicts: false, edit: false, repositories: false, issues: false, removal: false } };
			}
		},
		// A failure is thrown, not made into a status: Settings keeps the status it shows (the bridge may be running) and says why.
		setPhoneNotify: request => engine.setPhoneNotify(request),
		setPhonePermission: request => engine.setPhonePermission(request),
		testPhoneNotify: request => engine.testPhoneNotify(request),
		newPhoneOffer: request => engine.newPhoneOffer(request),
		endPhoneOffer: () => engine.endPhoneOffer(),
		answerPhoneAsk: request => engine.answerPhoneAsk(request),
		checkPhoneAway: () => engine.checkPhoneAway(),
		onPhoneAsksChanged: listener => engine.onPhoneAsksChanged(listener),
		async listPhones() {
			try {
				return await engine.listPhones();
			} catch {
				return [];
			}
		},
		revokePhone: request => engine.revokePhone(request),
		listComputers,
		addComputer: async request => keepComputers(await engine.addComputer(request)),
		renameComputer: async request => keepComputers(await engine.renameComputer(request)),
		removeComputer: async request => keepComputers(await engine.removeComputer(request)),
		checkComputer: request => engine.checkComputer(request),
		async listPhoneReports() {
			try {
				return await engine.listPhoneReports();
			} catch {
				return [];
			}
		},
		onPhoneReportsChanged: listener => engine.onPhoneReportsChanged(listener),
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
	return api;
}
