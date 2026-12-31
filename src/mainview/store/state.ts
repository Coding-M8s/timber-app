import type { SavedComputer } from "../../shared/computers";
import type { Stash } from "../../shared/repository-facts";
import type { StashAction } from "../../shared/stash-actions";
import type { SearchFilesAnswer } from "../search-files-format";
import type { DeviceKind } from "../../shared/phone/settings";
import type { ListedFrom } from "../file-order";
import type { Landing } from "../../shared/landing";
import type { LandingPlace } from "./landing-reads";
import type { UnsavedFileStep } from "./open-documents";
import { type RemovalRow, removalOf } from "../../shared/removals";
import type { ConflictSheet } from "../../shared/conflict-sheets";
import type { CheckReturnView } from "../../shared/check-return";
import type { FollowUpView } from "../../shared/follow-up";
import type { OrchestratorSwitch } from "../../shared/orchestrator-switch";
import type { ReviewLoopCard } from "../../shared/review-loop";
import type { WorkerLimit } from "../../shared/worker-limit";
import type { DispatchFix } from "../../shared/quick-fix";
import type { DispatchFailure } from "../../shared/dispatch";
import type { DispatchState } from "../../shared/dispatch";
import type { CrewQuestion } from "../../shared/crew";
import type { CrewPlanView } from "../../shared/crew-plan";
import type { FileOverlap } from "../../shared/file-overlaps";
import type { AgentSkillView } from "../../shared/agent-skill";
import type { CommentsRead } from "../review-comments-format";
import type { ReportDecision, ReviewDocument, ReviewRecord } from "../../shared/review-artifact";
import type { SessionsSlept } from "../../shared/sleep";
import type { TimberConfigScope } from "../../shared/timber-config";
import type { BaseEntry } from "../../shared/rebase-command";
import type { RebaseResult } from "../../shared/timber-rebase";
import type { IndexAction } from "../../shared/index-writes";
import type { GitOperation } from "../../shared/commit-staged";
import type { AgentLocation, RepositoryPick } from "../../shared/agent-lookup";
import type { AgentSignIn } from "../../shared/agent-sign-in";
import type { AgentUsage, AgentUsageKeys, UsageResetOutcome } from "../../shared/agent-usage";
import type { RetiredHookView, StatusHookView } from "../../shared/status-hooks";
import type { ChopArrangements, ChopRename } from "../../shared/chop-order";
import type { RecentChops } from "../../shared/recent-chops";
import type { SuggestedIssue } from "../../shared/issue-search";
import type { AppUpdateState } from "../../shared/app-update";
import type { InstallStep } from "../app-update-format";
import type { ReviewersLookup } from "../../shared/reviewers";
import type { PullRequestCreationFailure, PullRequestFields, ReportedPullRequestView, ReviewerFailuresView } from "../pull-request-create-format";
import type { ChopList, ListedChop } from "../../shared/chops";
import type { ListedBot } from "../../shared/bots";
import type { BotWorktree } from "../../shared/bots";
import type { BotsView } from "./bots-state";
import type { ContainerAction, ContainersResult, StrayContainer } from "../../shared/containers";
import type { ContainerActionTarget } from "../container-action-format";
import type { PortClash, PortsResult } from "../../shared/ports";
import type { BaseComparison, Comparison, FileChange, FileChangeTarget, FileDiffResult } from "../../shared/file-changes";
import type { CommitFile, CommitFileDiffResult, CommitFilesResult, CommitSummary, HistoryScope } from "../../shared/commit-history";
import type { GenerateKind, GeneratedText, WorktreePart } from "../../shared/generate-text";
import type { WorktreeFileResult } from "../../shared/worktree-files";
import type { ListedFile } from "../../shared/worktree-file-list";
import type { TextMatch } from "../../shared/worktree-text-search";
import type { JumpPlace } from "../jump-history";
import type { ReviewNote } from "../../shared/review";
import { SIDE_PANEL_ORDER } from "../../shared/side-panel-order";
import { type ShownFirst, shownFirstValue } from "./shown-first";
import { type ChangesSection, OWN_SECTION_ORDER } from "../../shared/changes-sections";
import { type Layout, type SidePanelView, defaultLayout } from "../../shared/layout";
import { type FileTreeState, emptyFileTree } from "../file-tree";
import type { RepositoryFetch } from "../../shared/git-fetch";
import type { IssueLookup } from "../../shared/issues";
import type { IssueBoard } from "./issue-board";
import type { IssueTracker } from "../../shared/model";
import type { Backup, BackupList } from "../../shared/backups";
import type { AgentWorktreeParents } from "../../shared/agent-worktrees";
import type { ArenaList } from "../../shared/arenas";
import type { PullRequestList } from "../../shared/pull-requests";
import type { Repository, TimberFailure, TimberStatus, Worktree } from "../../shared/model";
import { type TurnStarts, editedThisTurn } from "../turn-edits";
import type { AttendedWorktree } from "../../shared/attention";
import { type Preferences, defaultPreferences } from "../../shared/preferences";
import { type SavedSession, isSavedAgent } from "../../shared/saved-sessions";
import type { QuitRequest, TerminalSession } from "../../shared/terminal";
import type { RowSession } from "../terminal-format";
import { sleepingChipName } from "../../shared/sleeping-sessions";
import { sleepingChipBrand } from "../sleeping-chip";
import type { RenderingStatus } from "../../shared/rendering";
import type { SeenStatuses } from "../seen-status";
import { worktreeLabel } from "../format";
import { type WorkingAgent, workingOrder } from "../working-agents";
import { type RepositoryGroups, emptyGroups } from "../../shared/repository-groups";
import type { PortAddresses } from "../../shared/port-addresses";
import type { OrchestratorPlan } from "../../shared/orchestrator";
import type { SpeechStatus } from "../../shared/speech";
import { type IconTarget, type SidebarIcons, emptyIcons } from "../../shared/sidebar-icons";
import { type HeaderTarget, type SidebarTags, emptySidebarTags } from "../../shared/worktree-tags";
import type { SyncActionKind, SyncActionResult } from "../../shared/sync-actions";
import { type RepositoryAgents, pickOf } from "../../shared/repository-agents";
import { type SkippableSync, confirmsSync } from "../../shared/sync-confirm-setting";
import type { SyncOptions } from "../sync-action-format";
import type { SetupWait } from "../../shared/setup-wait";
import type { WorkflowList } from "../../shared/workflows";
import type { ReviewRun } from "../review-run";

/** Null until the first look for Timber has answered. */
export type TimberState =
	| null
	| { known: true; status: TimberStatus }
	| { known: false; message: string };

/** The selected worktree, with the repository it was in. */
export interface Selection {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's identity (`Worktree.id`), not its path. */
	worktree: string;
}

/** Something the app is doing right now. */
export type Operation =
	| { kind: "find-timber" }
	| { kind: "reload-all" }
	| { kind: "reload-repository"; repository: string }
	| { kind: "add-repository" }
	| { kind: "remove-repository"; repository: string }
	/** Starting the editor for a worktree, named by its registered path. */
	| { kind: "open-in-editor"; worktree: string }
	/** Starting a session in a worktree, named by its identity (`Worktree.id`): the shell, the agent named, or the workflow whose agent it is. */
	| { kind: "open-terminal"; worktree: string; agent: string | null }
	/** Ending a terminal session, named by its id. */
	| { kind: "close-terminal"; session: string }
	/** Reading the changed files of a worktree, named by its identity (`Worktree.id`). */
	| { kind: "read-changes"; worktree: string }
	/** Reading the diff of one changed file of a worktree, named by its identity. */
	| { kind: "read-diff"; worktree: string }
	/** Fetching a repository because the person asked, named by the path of its primary checkout. */
	| { kind: "fetch-repository"; repository: string }
	/** A pull or push that runs without its dialog, because its setting skips it, in a worktree named by its registered path. */
	| { kind: "sync-worktree"; action: SkippableSync; repository: string; worktree: string };

/**
 * The changes of one worktree: its changed files as last read, and the diff
 * of the file its diff tab shows. Read only while the Changes view or the
 * diff tab shows, and started afresh for another worktree.
 */
/**
 * The chops of the selected worktree's repository as last read: the same in
 * every worktree of it. Read when another repository is selected, when the
 * saved chops change, when the main checkout's chops file changed
 * (`onChopsChanged`), after every reload of the repository, and on "Read
 * again" in Settings, Chops. The "+" menu, the palette, and "Insert chop"
 * list from it.
 */
export interface ChopsView {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** Null until the first read answered. */
	list: ChopList | null;
}

/**
 * How a file tab shows its file. A Markdown file starts "rendered", and
 * switches between "rendered", "source", and "edit". Any other file is
 * always "edit": it shows in the editor, read-only when it cannot be edited,
 * and its draft starts with the first change.
 */
export type FileMode = "rendered" | "source" | "edit";

/** Why the last save of a file did not write it. */
export type FileSaveProblem =
	/** The file holds other text now, as an agent wrote it. Saving again overwrites it. */
	| { kind: "changed"; message: string }
	| { kind: "failed"; message: string };

/**
 * A place in a file to put the caret, as a terminal link such as
 * `src/a.ts:45:4` gives it: a line and a column, both counted from 1, the
 * column in characters as the status line counts it.
 */
export interface FilePlace {
	line: number;
	column: number | null;
}

/** What a question about unsaved edits holds back until it is answered. */
/** The files a path clicked in a terminal could mean, such as `LoginTest.php` in two folders, and the line written after it. */
export interface TerminalPathChoice {
	/** The path as written. */
	path: string;
	files: ListedFile[];
	at: FilePlace | null;
}

/**
 * What search in files opens with, beyond an empty box: a text, whole words
 * only, the place it was opened from in the text editor, so a line picked
 * from it is a jump that go back returns from, and lines found already, as
 * a name's definitions, shown until the text or whole words change.
 */
export interface SearchFilesStart {
	query?: string | undefined;
	wholeWord?: boolean;
	from?: JumpPlace;
	preset?: { matches: TextMatch[]; about: string };
}

/** What the Search view of one worktree shows, kept while the window is open, so it survives opening a match. */
export interface SearchViewState {
	query: string;
	replacement: string;
	replaceShown: boolean;
	/** How often the same words were asked to be searched again. */
	again: number;
	matchCase: boolean;
	wholeWord: boolean;
	/** The latest answer, for the query and switches it names, which may be older than those above. */
	answer: SearchFilesAnswer | null;
	/** The files whose matches are folded away, by path. */
	folded: readonly string[];
	/** What the last replace did, or null. */
	report: string | null;
	replacing: boolean;
	/** The editor's place a match opened from here is a jump from, as after Shift+F12. */
	from?: JumpPlace | undefined;
}

/** A file open in a file tab of a worktree's panes (issue 746). */
export interface FileView {
	/** The tab's id, such as `doc-3`, shared with diff tabs: it sits in the panes' layout beside session ids. */
	id: string;
	/** The worktree's identity (`Worktree.id`). */
	worktree: string;
	/**
	 * A preview tab: its name is in italics, and the next single-click open in
	 * its pane replaces it. It becomes a normal tab when it is double-clicked,
	 * edited, or dragged to another pane.
	 */
	preview: boolean;
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, as Timber lists it. */
	worktreePath: string;
	/** Relative to the worktree, with `/` between folders, or the complete path of a file outside it (`outside`). */
	path: string;
	/**
	 * True for a file outside the worktree, opened by its complete path or
	 * through a link in the worktree that leads out: read with
	 * `readFileOutside`, read-only, and never saved.
	 */
	outside: boolean;
	/**
	 * Only diff tabs show the file: it was read to be edited in its diff
	 * (issue 1213), and has no tab of its own. Its diff tabs and its file tab
	 * share this one view, and so one draft.
	 */
	diffOnly?: true;
	/** Null while the first read is under way. */
	result: WorktreeFileResult | null;
	mode: FileMode;
	/**
	 * The text being edited, with plain new lines, from the first Edit until
	 * it is discarded. Kept while other tabs show, and shown in every mode.
	 * It holds unsaved edits when it differs from the file as read (see
	 * `hasUnsavedEdits`).
	 */
	draft: string | null;
	/** True while a save is under way. */
	saving: boolean;
	saveProblem: FileSaveProblem | null;
	/**
	 * Where the editor should put the caret next, as a terminal link asked,
	 * until the editor has done it. A new object for every link, so the same
	 * place asked twice is gone to twice. Dropped where no editor will show
	 * the file: a notice in its place, or Markdown switched to Rendered.
	 */
	goTo: FilePlace | null;
	/**
	 * The file changed on disk, or was deleted, while the draft held unsaved
	 * edits: the text and the file as read stay as they were, so a save still
	 * checks against the text the edits started from, and a file tab says
	 * so. Null otherwise, and once the draft holds nothing unsaved.
	 */
	diskChange: "changed" | "deleted" | null;
	/** The list the file was opened from, for Previous and Next (issue 1419), when it was. Not saved across restarts. */
	from?: ListedFrom | undefined;
}

export interface ChangesView {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's identity (`Worktree.id`). */
	worktree: string;
	/** Null until the first read answered. A failed read keeps the last good list. */
	files: readonly FileChange[] | null;
	/** More files changed than are listed. */
	more: boolean;
	/** The comparison `files` come from, as the engine answered. Null until the first read answered. */
	compared: Comparison | null;
	/** Whether the worktree can be compared with its base, from the latest read that worked. */
	base: BaseComparison | null;
	/** Why the latest read failed. Null once one worked. */
	problem: string | null;
	/** Whether the worktree has a commit, from the latest read that worked: before the first one, unstaging is `git rm --cached`. */
	hasCommit: boolean;
	/** The merge, rebase, cherry-pick, or revert in progress, from the latest read that worked: Commit waits until it ends. */
	operation: GitOperation | null;
	/** Whether HEAD is detached, from the latest read that worked: there is no branch to commit on. */
	detached: boolean;
	/** A stage or unstage is running: the list's write buttons and Commit wait for it, as they do for a commit (`writesWait`). */
	writing: boolean;
	/** Counts the stage, unstage, and discard writes whose list was read again after they ended, as ./changes-view.ts counts them, so a read that settles a write always draws the list again and the list takes the keyboard. */
	settledWrites: number;
	/** Why the latest stage or unstage did not happen, with the command when Git ran and failed. Null once one worked, or for another worktree. */
	writeProblem: { action: IndexAction; command: string | null; message: string } | null;
	/** The file whose diff is read: the file of the worktree's diff tab shown last while it is listed, otherwise null. */
	selected: FileChangeTarget | null;
	/** The diff of `selected`. Null while the first read of it runs. A newer read replaces it when it answers. */
	diff: FileDiffResult | null;
	/**
	 * The lines of `selected` on disk, read with its diff, when they are the
	 * new side of that diff: the unchanged lines between its hunks come from
	 * them (see ../diff-unchanged.ts). Null when they cannot be, or were not.
	 */
	unchanged: readonly string[] | null;
}

/** A worktree's latest run of an agent that writes one kind of text (../../shared/generate-text.ts). */
export interface GenerationRun {
	/** The run's id, so a late answer of an earlier run changes nothing. */
	id: string;
	running: boolean;
	/** The agent's name in Settings. */
	by: string;
	/** Text that waits beside the field, as the person typed there or the worktree changed meanwhile. */
	held: GeneratedText | null;
	/** What changed in the worktree meanwhile. */
	changed: readonly WorktreePart[];
	/** As `GenerateTextResult` says. */
	leftOut: number | null;
	/** Whether its text went into the field. */
	filled: boolean;
	/** Why it wrote nothing, with the command when the agent ran. */
	problem: { command: string | null; message: string } | null;
}

/** A worktree's latest commit from the Changes view. */
export interface CommitRun {
	/** The commit is running: the box is read-only, and Commit and the list's write buttons wait. */
	running: boolean;
	/** Why it was not made: what Git and the hooks printed, with the command when Git ran. */
	problem: { command: string | null; message: string } | null;
	/** The commit it made, until the next write in the worktree. */
	committed: { commit: string; short: string } | null;
}

/** Whether the Changes view's writes wait: a stage or unstage runs, or a commit runs in its worktree. */
export function writesWait(state: Pick<AppState, "commitRuns">, view: Pick<ChangesView, "worktree" | "writing">): boolean {
	return view.writing || state.commitRuns[view.worktree]?.running === true;
}

/** How a viewed file is kept: its comparison and the file. */
export const viewedKey = (comparison: Comparison, file: FileChangeTarget) => `${comparison}\0${file.area}\0${file.path}\0${file.previousPath ?? ""}`;

/** Whether a listed file is marked Viewed in its worktree, and has not changed since. */
export function fileViewed(state: Pick<AppState, "viewed">, worktree: string, comparison: Comparison | null, file: FileChange): boolean {
	return comparison !== null && state.viewed[worktree]?.[viewedKey(comparison, file)] === file.version;
}

/**
 * A file of a commit as the window lists it. A stash's untracked files (issue
 * 1609) are in a commit of their own, `from`, which their diff is read from
 * in place of the stash's.
 */
export type ShownCommitFile = CommitFile & { from?: string };

/** `CommitFilesResult` with the files as the window lists them. */
export type ShownFilesResult = Exclude<CommitFilesResult, { outcome: "read" }> | (Omit<Extract<CommitFilesResult, { outcome: "read" }>, "files"> & { files: ShownCommitFile[] });

/** The commit a diff tab is of. With `stash`, it is a stash, and `subject` is its message. */
export type ShownCommit = Pick<CommitSummary, "hash" | "subject"> & { stash?: true };

/**
 * A commit's diff tab (issue 836): one file of a commit chosen in the
 * Changes view's graph, or of a stash chosen in Stashes (issue 1609), against
 * the commit's first parent. Read-only, and apart from the Changes list's
 * diff tabs, which follow the list.
 */
export interface CommitDiffTab {
	/** The tab's id, such as `doc-3`, shared with file and diff tabs. */
	id: string;
	/** The worktree's identity (`Worktree.id`). */
	worktree: string;
	/** The commit, as its row showed it. */
	commit: ShownCommit;
	/** Every file of the commit, for Previous file and Next file. */
	files: readonly ShownCommitFile[];
	/** The file it shows. */
	file: ShownCommitFile;
	/** A preview tab, as for `FileView.preview`. */
	preview: boolean;
	/** The diff, or null while it is read. */
	diff: CommitFileDiffResult | null;
}

/** Where the Changes view's graph reads from, for one worktree (issue 836). */
export interface GraphChoice {
	scope: HistoryScope;
	/** The local branch, for "ref", or the remote branch with its remote, for "remote". */
	ref: string | null;
}

/** Where each worktree's graph reads from before one is chosen: the worktree's own branch. */
export const BRANCH_GRAPH: GraphChoice = { scope: "branch", ref: null };

/** A diff tab of a worktree's panes (issue 746): the changed file whose diff it shows. */
export interface DiffTab {
	/** The tab's id, such as `doc-3`, shared with file tabs. */
	id: string;
	/** The worktree's identity (`Worktree.id`). */
	worktree: string;
	file: FileChangeTarget;
	/** A preview tab, as for `FileView.preview`. */
	preview: boolean;
	/** "Show staged only": what is staged alone, of a staged file that also has unstaged edits. Both together otherwise. */
	stagedOnly?: true;
}

/** A decision the person made on a review that Timber has not answered for yet, or that failed. */
export interface PendingDecision {
	decision: ReportDecision;
	/** `saving` while it waits or runs; `failed` when Timber did not save it, with why. Retry runs it again. */
	state: "saving" | "failed";
	message: string | null;
	/** A `failed` one that was sent and never answered: it may have been saved (issue 1520). */
	lost?: true;
}

/** An older round, read from the review's ref when the person picked it. Read-only. */
export type OlderRound =
	| { round: number; state: "reading" }
	| { round: number; state: "read"; review: ReviewDocument }
	| { round: number; state: "failed"; message: string };

/**
 * A worktree's branch review in the Review tab (issue 662): what Timber
 * answered last, and what the app is doing with it. Everything in `record`
 * is other people's text, shown as text only.
 */
export interface ReviewTab {
	repository: string;
	/** The worktree's registered path, as Timber is asked about it. */
	path: string;
	/** The branch the worktree was on when it was read: another branch is another review. */
	branch: string;
	/** The latest answer, or null before the first. A failed read keeps the last answer and sets `problem`. */
	record: ReviewRecord | null;
	/** Why the latest read did not answer. */
	problem: string | null;
	/** A sync runs: Fetch, Push decisions, or the one after a fetch. */
	syncing: boolean;
	/** Why the latest sync, or the push after a decision, did not reach the remote. Push decisions retries. */
	syncFailure: string | null;
	/** When a sync last brought the remote's copy in, as milliseconds since the epoch. */
	syncedAt: number | null;
	/** The round shown: null for the latest, which takes decisions. */
	round: OlderRound | null;
	/** Decisions waiting for Timber, or that it did not save, by slug. */
	pending: Readonly<Record<string, PendingDecision>>;
}

/** Why a session did not start. It stays until dismissed, or until a session starts in that worktree. */
export interface TerminalProblem {
	/** The worktree's identity (`Worktree.id`). */
	worktree: string;
	/** The agent that did not start, by name, or the workflow whose agent it is, or null for the shell. */
	agent: string | null;
	message: string;
	/** The command that failed, as one line, when it is known. */
	command: string | null;
}

/**
 * The agent a new worktree's sessions start: one saved in Settings, by name,
 * or the agent of a named workflow, which the main process reads again from
 * Timber when it starts. With `agent`, that saved agent starts unless
 * Timber reports then that the workflow sets an agent or turns it off.
 * With `override` too, the person picked that agent in place of the
 * workflow's (issue 769): it starts, and the workflow's agent is not read.
 * `prompt` with `override` is sent to it once it is ready; without one, it
 * replaces the prompt among the workflow's own arguments, and takes it out
 * when empty (issue 1202).
 */
export type SessionAgent = { kind: "saved"; name: string } | { kind: "workflow"; workflow: string; agent?: string; override?: true; prompt?: string; shown?: string | null };

/** Why the latest reload failed. `repository` is null when it was a reload of everything. */
export interface ReloadError {
	repository: string | null;
	message: string;
}

/**
 * Why the latest attempt to add, remove, or reorder repositories left the
 * list as it was. Paths, not names: the interface words it (see format.ts).
 */
export type ListNotice =
	| { kind: "already-listed"; repository: string }
	| { kind: "not-a-repository"; folder: string }
	/** The list comes from the development override. */
	| { kind: "overridden" }
	| { kind: "failed"; action: "add" | "remove" | "reorder" | "group"; message: string }
	/**
	 * A group was not moved, or not made, where it was asked to go: not inside
	 * itself or its own subgroups, not past the deepest level, and not beside a
	 * group with its name (`name`, as saved).
	 */
	| { kind: "group-refused"; reason: "inside-itself" | "too-deep" } | { kind: "group-refused"; reason: "name-taken"; name: string };

/** Why a group name was not saved: it was empty once trimmed, or another group has it, ignoring case. */
export type GroupNameProblem = { kind: "empty" } | { kind: "taken"; name: string };

/**
 * A short note that an operation ended. It disappears on its own. Most say
 * that something worked. A `problem` toast only points at a failure that
 * stays where the person can act on it, such as a removal that ran in the
 * background: the toast never holds the details itself.
 */
export interface Toast {
	id: number;
	text: string;
	problem?: true;
	/** One action the toast offers, such as Undo. Pressing it runs it and dismisses the toast. `title` says what it runs. */
	action?: ToastAction;
}

export interface ToastAction {
	label: string;
	title: string;
	run: () => void;
}

/** Where a removal that Done started stands. */
export type RemovalStatus =
	| { kind: "running" }
	/**
	 * Queued by Clean up merged, which removes one worktree at a time. Its
	 * actions are off as while it runs, and nothing has run for it yet.
	 */
	| { kind: "waiting" }
	/**
	 * Timber did not finish. `gone` is true when the worktree had left the
	 * list once the repository was read again, as after a partial failure in
	 * which the folder was removed and the branch was not.
	 */
	| { kind: "failed"; failure: TimberFailure; gone: boolean };

/**
 * A removal of one worktree with `timber __ide-done apply`, which runs in the
 * background once Remove is pressed. It is named by the repository and the
 * worktree's registered path, which stay the same while the folder is being
 * deleted (its identity does not).
 */
export interface Removal {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree as the list had it when Remove was pressed, so it can be named once it is gone. */
	worktree: Worktree;
	/** What the toast says when the removal worked. */
	toast: string;
	status: RemovalStatus;
}

/** What the New worktree dialog makes: a new branch, a worktree for an existing branch, or an arena (beta, as in Timber). */
export type NewWorktreeMode = "new" | "existing" | "arena";

/** The dialog open over the window. One at a time. */
export type DialogRequest =
	/**
	 * `mode` picks what the dialog starts on: a new branch unless it says
	 * otherwise. `selector` fills in Existing branch's field, as for a review
	 * link's branch that has no worktree here (issue 676). `workflow` is picked
	 * in the Workflow field, as from a row of the Workflows view (issue 831).
	 * `note` is said in Existing branch while its field still holds `selector`.
	 */
	| { kind: "new-worktree"; repository: string; mode?: NewWorktreeMode; selector?: string; workflow?: string; note?: string }
	/** Remove a worktree. `repository` is the path of the primary checkout, `worktree` is `Worktree.id`. */
	| { kind: "done-worktree"; repository: string; worktree: string }
	/** Rebase a worktree with Timber, in a new session. Named as for Done. */
	| RebaseWorktreeRequest
	| MergeWorktreeRequest
	/**
	 * Run a sync action such as Pull in a worktree, after showing its Git
	 * commands. Named as for Done. `ended` is set when a pull ran without the
	 * dialog and Git refused or it failed: the dialog opens on that outcome.
	 */
	| { kind: "sync-action"; action: SyncActionKind; repository: string; worktree: string; ended?: Exclude<SyncActionResult, { outcome: "done" }> }
	/** Have an agent write a pull request's title and description, then open it once the person agreed. Named as for Done. */
	| { kind: "generate-pull-request"; repository: string; worktree: string }
	/** Save the base Timber keeps for a worktree, from the Changes view. Named as for Done. */
	/** `base` is a full ref the field starts as, in place of the saved base (issue 1241). */
	| { kind: "set-base"; repository: string; worktree: string; base?: string }
	/** Remove every linked worktree of one repository whose pull request merged. `repository` is the path of the primary checkout. */
	| { kind: "clean-up-merged"; repository: string }
	/** The same for every repository in a group and its subgroups, at any depth, in one dialog (issue 690). `group` is the group's id. */
	| { kind: "clean-up-merged-group"; group: string }
	/**
	 * Snooze, wake, or remove picked worktrees of one repository after one
	 * confirm (issue 849). `paths` are their registered paths, in the order
	 * drawn; the agent worktrees nested under them are offered in the dialog.
	 */
	| { kind: "picked-worktrees"; action: "snooze" | "wake" | "done"; repository: string; paths: readonly string[] }
	/**
	 * Restore or delete one backup. `backup` is the backup as the person chose
	 * it, kept as it was: a later read of the list never changes what the
	 * dialog asks about. `repository` is the path of the primary checkout.
	 */
	| { kind: "restore-backup"; repository: string; backup: Backup }
	| { kind: "delete-backup"; repository: string; backup: Backup }
	| { kind: "remove-leftover"; repository: string; name: string; reason: string }
	/**
	 * The app's settings, open at one section, or at the first when none is
	 * named. The Repository section can be opened at one repository, named by
	 * the path of its primary checkout, and at one group of its settings, such
	 * as Issue tracking from the Issues board. The Machine section can be
	 * opened at its Bitbucket login, from "PRs need Bitbucket sign-in".
	 * At the Workflows group, `workflow` names the workflow whose form opens,
	 * as from Edit in the Workflows view (issue 831).
	 */
	| { kind: "settings"; section?: SettingsSection; repository?: string; group?: SettingsFocusGroup; workflow?: string; back?: RebaseWorktreeRequest }
	/** Connect a phone (issue 1224). `back` returns to Settings, Phone when it closes. */
	| { kind: "connect-phone"; device?: DeviceKind; back?: "settings" }
	/** The command palette: every worktree and action, searched by typing. */
	| { kind: "palette" }
	/**
	 * Paste a review link, see where it leads, and open it (issue 676), from
	 * the palette or a link clicked on macOS. `link` fills in the field.
	 */
	| { kind: "open-review-link"; link?: string }
	/** Set, change, or remove the icon of a repository or a group, from its menu. */
	| { kind: "sidebar-icon"; target: IconTarget }
	/** Pick a color of one's own for a repository's, a group's, or an arena's header (issue 531), from Custom... in its Color menu. */
	| { kind: "header-color"; target: HeaderTarget }
	/**
	 * Save, change, or clear the address a repository's ports open at (issue
	 * 514), from the Ports list. `repository` is the path of the primary
	 * checkout; `port` is a host port from the list for the preview, or null
	 * when it lists none.
	 */
	| { kind: "port-address"; repository: string; port: number | null }
	/** Choose the tag of a worktree (issue 409), from the palette. `worktree` is `Worktree.id`. */
	| { kind: "set-tag"; repository: string; worktree: string }
	/**
	 * Run a worktree's setup scripts again in a session of their own, after
	 * showing the command, from its menu or the palette. `worktree` is `Worktree.id`.
	 */
	| { kind: "run-setup"; repository: string; worktree: string }
	/** Start a named workflow on a worktree that is there already (issue 1415). */
	| { kind: "start-workflow"; repository: string; worktree: string }
	/** Set up with Timber for a worktree not created with Timber (issue 324): save a base, and optionally link an issue and run setup. */
	| { kind: "adopt-worktree"; repository: string; worktree: string }
	/**
	 * The setup wizard, for the repository named by the path of its primary
	 * checkout, starting on `scope`: the repository's own settings unless it
	 * says machine, as `timber setup --global`.
	 */
	| { kind: "set-up-timber"; repository: string; scope?: TimberConfigScope }
	/**
	 * An open file has unsaved edits, and something would drop them: closing
	 * its tab, loading it from disk, or, for one edited in its diff, moving
	 * the diff tab to another file or comparing with something else. Asks to
	 * save, discard, or keep editing. `file` is the open file's id.
	 */
	| { kind: "unsaved-file"; file: string; then: UnsavedFileStep }
	/** The question before a side of a conflict is kept, or a merge or rebase is continued or aborted. `worktree` is `Worktree.id`. */
	| { kind: "conflict-action"; repository: string; worktree: string; sheet: ConflictSheet }
	/**
	 * Discard the changes of files of one group of a worktree's Uncommitted
	 * list, after asking. `worktree` is `Worktree.id`; `files` are as the list
	 * showed them when Discard was pressed.
	 */
	| { kind: "discard-files"; repository: string; worktree: string; files: readonly FileChangeTarget[] }
	/** Stash files of a worktree's Uncommitted list, as the list showed them when Stash was chosen. `worktree` is `Worktree.id`. */
	| { kind: "stash-files"; repository: string; worktree: string; files: readonly FileChangeTarget[] }
	/** Ask before a Pop, Apply, or Drop of a stash, run in a worktree. `worktree` is `Worktree.id`; `stash` as the list showed it. */
	| { kind: "stash-action"; repository: string; worktree: string; action: StashAction; stash: Stash }
	/** Asks before a branch with no worktree is deleted (issue 1614). */
	| { kind: "delete-branch"; repository: string; branch: string }
	/** Preview a worktree's review notes as one message, and paste it into one of its agents or copy it. `worktree` is `Worktree.id`. */
	| { kind: "send-review"; worktree: string }
	/** Preview the findings the person decided to fix on a branch's review (issue 662) as one message, and paste it into one of the worktree's agents or copy it. `worktree` is `Worktree.id`. */
	| { kind: "send-decisions"; worktree: string }
	/**
	 * Send a paused rebase's conflicts to one of the worktree's agents or a new
	 * one, once Timber has backed the worktree up (issue 779). `worktree` is
	 * `Worktree.id`; `path` is its registered path, which the backup command
	 * names. `conflicts` and `note` are as the Rebase dialog had them, and
	 * `back` reopens that dialog on Cancel.
	 */
	| { kind: "send-rebase-conflicts"; repository: string; worktree: string; path: string; conflicts: readonly string[]; note: string; back?: RebaseWorktreeRequest }
	/** Compare an arena's attempts and keep one. `arena` is the arena's name as Timber lists it. */
	| { kind: "arena-compare"; repository: string; arena: string }
	/**
	 * Show a repository chop's exact text, from `path`, before it first runs or
	 * after it changed, and run it only on confirm. `worktree` is `Worktree.id`.
	 * `chop` is as the main process read it, kept as it was.
	 */
	| {
		kind: "approve-chop"; repository: string; worktree: string; chop: ListedChop; path: string;
		/** For a prompt sent to a running agent: its session id. */
		session?: string;
		/** The text the person edited for this run, which runs once the chop's own text is approved. */
		text?: string;
	}
	/**
	 * Ask where a prompt chop goes: one of the worktree's running agents, or a
	 * new agent. `worktree` is `Worktree.id`; `chop` is the chop's name.
	 */
	| { kind: "send-prompt"; repository: string; worktree: string; chop: string; /** The text the person edited for this run, sent in place of the chop's. */ text?: string }
	/** Write a new bot file from one of Timber's templates, in the repository named by the path of its primary checkout. */
	| { kind: "new-bot"; repository: string }
	/** Connect a bot to its own Slack app (issue 672). The tokens pasted stay in the dialog, never here. */
	| { kind: "slack-connect"; repository: string; bot: string }
	/** Add people of a bot's Slack workspace to its callers. */
	| { kind: "slack-callers"; repository: string; bot: string }
	/**
	 * Show a bot's file before it is approved and turned on. `bot` is as the
	 * list gave it, with the pair of digests the file was read under, and
	 * `text` the file as read while that pair held (or why it could not be
	 * read, in `problem`). Approve approves that pair.
	 */
	| { kind: "approve-bot"; repository: string; bot: ListedBot; text: string | null; problem: string | null; watchFiles: readonly { path: string; text: string }[] }
	| { kind: "run-watch-job"; repository: string; bot: string; job: string; run: readonly string[] }
	/** Search the chops of the selected worktree's repository and run one, from the keyboard. */
	| { kind: "run-chop" }
	/**
	 * Search the files of one worktree and open one in a file tab. `worktree` is `Worktree.id`, the one selected when it opened.
	 * `choice`, from a terminal link that several files end in (issue 535): only those files, opening at the link's line.
	 */
	| { kind: "quick-open"; worktree: string; choice?: TerminalPathChoice }
	/**
	 * Search the text of every file of one worktree and open a matching line in a file tab. `worktree` is `Worktree.id`, the one selected when it opened.
	 * `query`, the text the box starts with, selected, such as the text selected when Ctrl+Shift+F was pressed (issue 760); absent for an empty box. The rest as `SearchFilesStart` says.
	 */
	| ({ kind: "search-files"; worktree: string } & SearchFilesStart)
	/** Asks before replacing every match the Search view of a worktree lists. */
	| { kind: "replace-all"; worktree: string }
	/**
	 * Check out one of an issue's open pull requests from the issues board.
	 * `repository` is the path of the primary checkout; `issue` is the card as
	 * the board listed it, with the pull requests the tracker links to it.
	 */
	| { kind: "check-out-pull-request"; repository: string; issue: SuggestedIssue }
	/**
	 * Start work on an issue from the issues board: `timber new` for it,
	 * linked and assigned. `repository` is the path of the primary checkout;
	 * `issue` is the card as the board listed it.
	 */
	| { kind: "start-work"; repository: string; issue: SuggestedIssue }
	/** Dispatch several issues from the Orchestration board (issue 1091). `repository` is the path of the primary checkout. */
	/** `again` is a quick fix that started nothing (issue 1233), typed into the dialog already. */
	| { kind: "dispatch-issues"; repository: string; again?: DispatchFix & DispatchFailure }
	/** Send the orchestrator a plan from the Orchestration board (issue 1229). `repository` is the path of the primary checkout. */
	| { kind: "plan-orchestrator"; repository: string }
	/** Pick a chat as the orchestrator (issue 1557): a session's or a sleeping chip's id, or null for a new one. */
	| { kind: "pick-orchestrator"; repository: string; chat: string | null }
	/** Hand a run under way over to another agent. */
	| { kind: "switch-orchestrator"; repository: string }
	/**
	 * Make an issue from the issues board (issue 635) with `timber
	 * __app-issue-create`. `repository` is the path of the primary checkout;
	 * `tracker` is the board's tracker when the dialog opened.
	 */
	| { kind: "new-issue"; repository: string; tracker: IssueTracker }
	/**
	 * List the containers an action takes and its Docker command, and run it
	 * once the person agreed (issue 1620). `repository` is the path of the
	 * primary checkout whose read lists them.
	 */
	| { kind: "container-action"; repository: string; action: ContainerAction; target: ContainerActionTarget };

/** The sections of the Settings dialog, in the order they are listed. */
export const SETTINGS_SECTIONS = ["layout", "tags", "theme", "terminal", "rendering", "editor", "agents", "orchestration", "multiplexers", "chops", "shortcuts", "phone", "computers", "speech", "notifications", "fetch", "pull", "about", "executable", "machine", "repository"] as const;
/**
 * Rebase a worktree. `paused` opens it on a rebase already stopped on
 * conflicts, with its files, worktree name, and note, as the Send dialog and
 * Settings give it back when they close (issue 779), since the dialog keeps
 * them only while it is open.
 */
export interface RebaseWorktreeRequest {
	kind: "rebase-worktree";
	repository: string;
	worktree: string;
	paused?: { conflicts: Extract<RebaseResult, { outcome: "conflicts" }>; label: string; note: string };
	/** A full ref the Onto field starts as, in place of the saved base (issue 1241). */
	onto?: string;
}

/** Merge a worktree's base into its branch (issue 1629). `entry` is what the base field starts as, in place of the saved base, as the Rebase dialog's hint gives its Onto. */
export interface MergeWorktreeRequest {
	kind: "merge-worktree";
	repository: string;
	worktree: string;
	entry?: BaseEntry;
}

/** The dialog a closed one gives back, such as the paused Rebase dialog after Send to agent's Cancel or the Settings its link opened. */
export function dialogBack(dialog: DialogRequest | null): DialogRequest | null {
	if (dialog?.kind === "settings" || dialog?.kind === "send-rebase-conflicts") return dialog.back ?? null;
	return null;
}

export type SettingsSection = typeof SETTINGS_SECTIONS[number];

/**
 * The groups Settings can be opened at, which take the focus once read:
 * Issue tracking from the Issues board, the Bitbucket login, the Coding
 * assistant, and Agents' Rebase conflicts from the Rebase dialog (issue 779),
 * the machine's or the repository's, whichever `[agent]` is in effect.
 */
export type SettingsFocusGroup = "tracking" | "bitbucket" | "agent" | "workflows" | "rebase-conflicts" | "rebase-conflicts-repository";

/**
 * Every view of a worktree, in the order of their tabs (see `visibleTabs`).
 * Files and diffs open as tabs in the Workspace tab's panes (issue 746). The
 * worktree's changes list is in the side panel.
 */
export const WORKSPACE_TABS = ["workspace", "pull-request", "review"] as const;
export type WorkspaceTab = typeof WORKSPACE_TABS[number];

/** What the main pane can show in place of the selected worktree: a repository's issues board, its Orchestration board (issue 1090), or an arena's dashboard (issue 782), or a repository's Landing screen (issue 1538). */
export type MainView =
	/** Every repository's issues dashboard with a null repository, or one's board (issue 1655). */
	| { kind: "board"; repository: string | null }
	/** Every repository's dashboard with a null repository, or one's board (issue 1654). */
	| { kind: "orchestration"; repository: string | null }
	| { kind: "arena"; repository: string; arena: string }
	| { kind: "landing"; repository: string };

/** Why the layout could not be read on start, or could not be saved. What is on screen stays as it is. */
export interface LayoutProblem {
	action: "read" | "save";
	message: string;
}

/**
 * Why "Open in editor" did not open a worktree. It stays until it is
 * dismissed, or until opening a worktree in the editor next works.
 */
export interface EditorProblem {
	kind: "not-listed" | "not-found" | "failed";
	/** The worktree's registered path. */
	worktree: string;
	/** The file that was to be opened, relative to the worktree, or null for the worktree's folder. */
	file: string | null;
	/** The exact command, as shown, or null when none was built. */
	command: string | null;
	message: string;
}

/** How long a toast stays before it disappears on its own. */
export const TOAST_MILLISECONDS = 5000;
/** How long a toast with an action, such as Undo, stays: long enough to reach its button. */
export const TOAST_ACTION_MILLISECONDS = 15_000;

/** The one picture of the app that every part of the interface reads. Never changed in place. */
export interface AppState {
	timber: TimberState;
	/**
	 * The last good data. A failed reload leaves it as it was, and a repository
	 * whose worktrees Timber could not list keeps the ones it had.
	 */
	repositories: readonly Repository[];
	/** Whether the list of repositories has been read at least once. */
	loaded: boolean;
	selection: Selection | null;
	operations: readonly Operation[];
	error: ReloadError | null;
	/** Null once an add or remove worked, or after the person dismissed it. */
	notice: ListNotice | null;
	/**
	 * The groups the sidebar gathers repositories into, and the group of each
	 * grouped repository. Saved by the engine; a change shows at once and is
	 * put back if its save fails.
	 */
	repositoryGroups: RepositoryGroups;
	/** Why the last group name typed was not saved. Null once one saved, or when editing again. */
	groupNameProblem: GroupNameProblem | null;
	/**
	 * The default agent each repository names, as the engine last read or
	 * saved them, by primary checkout. Null until read: no default agent is
	 * known then, so none starts (`repositoryPick`).
	 */
	repositoryAgents: RepositoryAgents | null;
	/**
	 * Whether an agent started beside a new worktree's setup waits for it
	 * (`wait_for_setup`, issue 527), by primary checkout, as Timber's
	 * settings were last read. Missing until read: the New worktree dialog
	 * then words both ways.
	 */
	setupWaits: Record<string, SetupWait>;
	/**
	 * Whether the repository's agent starts by itself (`[agent] enabled`,
	 * issue 781), by primary checkout, read with `setupWaits`. Missing until
	 * read: the Arena mode then words both ways.
	 */
	agentStarts: Record<string, boolean>;
	/** The icons of repositories and groups, as the engine last saved them. */
	sidebarIcons: SidebarIcons;
	/** The address templates of repositories' ports (issue 514), by primary checkout, as the engine last read or saved them. */
	portAddresses: PortAddresses;
	/** The tags of worktrees and the colors of headers (issue 409), as the engine last read or saved them. */
	sidebarTags: SidebarTags;
	/**
	 * Outcomes, oldest first. A failure is never only a toast: it stays where
	 * the person can act on it, and a toast can at most point there.
	 */
	toasts: readonly Toast[];
	/** My computers (issue 1648), as the engine last listed them: the title bar switches among them. */
	computers: readonly SavedComputer[];
	/**
	 * The one of them the window shows in place of this computer's work (issue 1649), by id, or null for this
	 * computer. Not kept: the app always starts on this one.
	 */
	computer: string | null;
	/**
	 * Removals that run, and removals that failed and are not dismissed yet,
	 * at most one per worktree. Kept in the window only: reloading it forgets
	 * them, while Timber goes on in the main process.
	 */
	removals: readonly Removal[];
	/**
	 * What paired phones have waiting or removing (issue 1346), as the main
	 * process last said. Those rows say so and their actions are off, as for
	 * the window's own; the window neither runs them nor reports them back.
	 */
	phoneRemovals: readonly RemovalRow[];
	/**
	 * The run that deletes several reviews (issue 1184), by primary checkout:
	 * the one under way, or how the last one ended until it is put away. Kept
	 * in the window only.
	 */
	reviewRuns: Readonly<Record<string, ReviewRun>>;
	/**
	 * The sidebar width, the collapsed repository groups, and the dismissed
	 * setup prompts. The engine remembers them between runs; this is what is
	 * on screen now.
	 */
	layout: Layout;
	/** Null once a save worked, or after the person dismissed it. */
	layoutProblem: LayoutProblem | null;
	/**
	 * The app's own settings as last saved, such as the side of the sidebar.
	 * They change only when the engine says a save worked.
	 */
	preferences: Preferences;
	/** The latest plan limit colors while their automatic save runs. */
	planLimitsColorsPending: Preferences["planLimitsColors"] | null;
	planLimitsColorsProblem: string | null;
	/** The colors of a mass-merge as picked and not yet saved, or null. */
	landingColorsPending: Preferences["landingColors"] | null;
	landingColorsProblem: string | null;
	/** Why the saved preferences could not be read on start. Null once a save worked. */
	preferencesProblem: string | null;
	/**
	 * Whether each saved agent's executable was found, as the engine last
	 * said (`Engine.locateAgents`), by name and command. Null until it has
	 * answered. An agent whose command changed since is not known
	 * (`lookupOf` in src/shared/agent-lookup.ts).
	 */
	agentLocations: readonly AgentLocation[] | null;
	/**
	 * Whether each saved agent is signed in, as the engine last said
	 * (`Engine.agentSignIns`), by the row as it was saved then. Null until it
	 * has answered: it is asked only by Settings, Agents and the dialogs that
	 * pick an agent, never at start.
	 */
	agentSignIns: readonly AgentSignIn[] | null;
	/**
	 * The New worktree dialog put aside while an agent's login runs, which
	 * its Sign in started (issue 348): `dialog` is its request, taken out of
	 * `dialog` meanwhile so the window is not held as by an open dialog, and
	 * `session` the login's session, null while it starts. The dialog stays
	 * drawn but closed, with everything in it, and is `dialog` again once that
	 * session ends or is closed, unless another dialog opened meanwhile, which
	 * drops it. Null when none waits.
	 */
	signInWait: { dialog: DialogRequest; session: string | null } | null;
	/**
	 * The plan limits of the saved agents whose clients give them, one for
	 * each account, as the engine last said (`Engine.agentUsage`). Null until
	 * it has answered. Asked at start, when the window gets the focus back,
	 * when the readout opens or is refreshed, all of it or one section, and after Settings changed the
	 * agents; the main process asks each client at most once in 5 minutes.
	 */
	agentUsage: readonly AgentUsage[] | null;
	/** Whether the engine is being asked for `agentUsage`. */
	agentUsageLoading: boolean;
	/**
	 * While `agentUsageLoading`, the row name of the one section whose own
	 * Refresh asked, or null when every section is being read.
	 */
	agentUsageRefreshing: string | null;
	/**
	 * The resets the person used from the readout (Codex), by the name of
	 * the row whose section shows it: whether one is under way, and what the
	 * last came to, or null while it runs. Kept until the app closes.
	 */
	usageResets: Readonly<Record<string, { using: boolean; outcome: UsageResetOutcome | null }>>;
	/**
	 * Which agents have an API key saved for their plan limits, as the engine
	 * last said (`Engine.agentUsageKeys`), never the keys. Null until read,
	 * when Settings, Agents shows.
	 */
	agentUsageKeys: AgentUsageKeys | null;
	/**
	 * How each saved agent reports its status, and its status hook as the
	 * engine last read it (`Engine.statusHooks`), by the row's name. Null
	 * until it has answered.
	 */
	statusHooks: readonly StatusHookView[] | null;
	/**
	 * The entries an earlier version added to Gemini CLI's settings file for
	 * its status hook, which the app no longer offers (issue 1061), as the
	 * engine last read them (`Engine.retiredStatusHook`). Null when there are
	 * none, or until it has answered.
	 */
	retiredHook: RetiredHookView | null;
	/** The person said Later to the retired hook's banner, so it stays away in this run. */
	retiredHookLater: boolean;
	/**
	 * Timber's agent skill as the engine last read it (`Engine.agentSkill`).
	 * Null until it has answered.
	 */
	agentSkill: AgentSkillView | null;
	/**
	 * Preferences chosen and not yet answered by their save
	 * (./shown-first.ts). Read them with `shownChopOrder` and the helpers
	 * beside it, which fall back to the saved `preferences`.
	 */
	shownFirst: ShownFirst;
	/**
	 * Chops just saved under new names, and the chop list shown when they
	 * were saved. While that list still shows, under the old names, the
	 * panel finds their places by the old names, so a renamed chop does not
	 * jump until the list is read again (`chopsPanelModel`).
	 */
	chopRenaming: { renames: readonly ChopRename[]; list: unknown } | null;
	/**
	 * The chop last chosen to run in each repository, by the primary
	 * checkout, from the panel, the palette, the "+" menu, or the chop search,
	 * so the search lists it on top. Kept until the app closes.
	 */
	lastChops: Readonly<Record<string, string>>;
	/**
	 * The preferences as first read, which this run started with. A
	 * preference read only at start keeps using this value until a restart
	 * (see `restartNeededFor` in src/shared/preferences.ts). The defaults when
	 * the read failed, as the main process falls back to them too. Null until
	 * the first read answered.
	 */
	preferencesAtStart: Preferences | null;
	/** The app's own version, for About. Null until the engine has answered. */
	appVersion: string | null;
	/** Where turning speech into text stands, for Settings, Speech (issue 922). Off until the engine has answered. */
	speech: SpeechStatus;
	/** Where updating the app from its GitHub releases stands (see src/shared/app-update.ts). */
	appUpdate: AppUpdateState;
	/** The downloaded update the person said Later to, so the banner stays away for it in this run. Null when none. */
	appUpdateLater: string | null;
	/** Where Restart to update stands, shared by the banner and About, so a failure stays on screen. */
	appUpdateStep: InstallStep;
	/** What the app decided about WebKitGTK's renderer when it started. Null until the engine has answered. */
	rendering: RenderingStatus | null;
	/** Why the last "Open in editor" opened nothing. Null once one worked, or after the person dismissed it. */
	editorProblem: EditorProblem | null;
	/**
	 * The terminal sessions the engine holds, running or exited, as it last
	 * reported them, in the order they started. A worktree can have several.
	 */
	terminals: readonly TerminalSession[];
	/**
	 * The session whose chip is chosen in each worktree, by the worktree's
	 * identity. A worktree that is missing here, or whose chosen session is
	 * gone, shows its first session (see `shownSession`).
	 */
	shownSessions: Readonly<Record<string, string>>;
	/**
	 * The file or diff tab that shows in each worktree's Workspace tab, by the
	 * worktree's identity: the active tab of its focused pane, when that is a
	 * file or a diff (issue 746). A worktree missing here shows its chosen
	 * chip (`shownSessions`). Kept in the window only.
	 */
	shownDocs: Readonly<Record<string, string>>;
	/**
	 * The sessions of the last run, each as a chip that sleeps until it is
	 * shown (see `chipsOf`), and the sessions put to sleep since (issue 533).
	 * Filled when the window learns what was saved, and when a session is put
	 * to sleep: what became of a chip is in `settledChips`.
	 */
	savedChips: readonly SavedChip[];
	/** The ids of the saved chips that started, were closed, or can never start: they sleep no more. */
	settledChips: readonly string[];
	/** The sleeping chips whose start waits for another session start in their worktree, by id. */
	waitingWakes: readonly string[];
	/** The snoozed worktrees, by id (issue 533): their chips stay asleep until the worktree wakes. */
	snoozed: readonly string[];
	/** Why a session cannot be put to sleep now, by id, as last asked (issue 533). A session missing here can, or was not asked about. */
	sleepRefusals: Readonly<Record<string, string>>;
	/** Sessions that printed something since they were last on screen, by id. */
	unseenSessions: readonly string[];
	/**
	 * The sessions shown as Needs you, by id, the one that has waited longest
	 * first, in every repository, whether or not the list has its worktree now
	 * (see ../waiting.ts). Kept from `terminals` by the store; read it through
	 * `waitingSessions`.
	 */
	waitingOrder: readonly string[];
	/**
	 * Each worktree whose agents are in a turn, by id, with the files changed
	 * when the turn started (issue 559, see ../turn-edits.ts). Kept from
	 * `terminals` and `repositories` by the store; read it through
	 * `editedThisTurnOf`.
	 */
	turnStarts: TurnStarts;
	/**
	 * The sessions shown as Done that the person has not seen since, by id,
	 * the one that finished first first (see `withFinishedOrder` in
	 * ../waiting.ts). Read it through `finishedSessions`.
	 */
	finishedOrder: readonly string[];
	/**
	 * The sessions whose Done, Error, or crash the person has seen, with the
	 * state each was seen in (see ../seen-status.ts). Kept from `terminals`
	 * and what is on screen in a focused window by the store.
	 */
	seenStatuses: SeenStatuses;
	terminalProblem: TerminalProblem | null;
	/** The last plan sent to each repository's orchestrator, for the Plan box to hold again when it did not arrive (issue 1229). */
	orchestratorPlans: Readonly<Record<string, OrchestratorPlan>>;
	/**
	 * How many sessions would end, and how many kept sessions would keep
	 * running, when the app was asked to quit, while the question is on
	 * screen. Null when nothing is asked.
	 */
	quitRequest: QuitRequest | null;
	/** Which view of the selected worktree shows. */
	tab: WorkspaceTab;
	/** The changes of the selected worktree as last read, for the Changes view and a diff tab. Null before either first showed. */
	changes: ChangesView | null;
	/**
	 * The diff tabs of every worktree, by tab id, in the order they opened
	 * (issue 746). Kept in the window only, never saved, and forgotten when
	 * their worktree leaves the list.
	 */
	diffs: Readonly<Record<string, DiffTab>>;
	/** The commits' diff tabs of every worktree, by tab id (issue 836). Kept in the window only, never saved. */
	commitDiffs: Readonly<Record<string, CommitDiffTab>>;
	/** Where each worktree's graph reads from, by its identity; "This branch" when it has none. Kept while the window is open. */
	graphChoices: Readonly<Record<string, GraphChoice>>;
	/**
	 * The changed files marked Viewed in each worktree, by its identity: each
	 * by `viewedKey`, with the version the file had when it was marked. A file
	 * whose version changed since is no longer viewed. Kept in the window only.
	 */
	viewed: Readonly<Record<string, Readonly<Record<string, string>>>>;
	/** What is typed in the Changes view's "Filter files" box, by worktree. Kept in the window only. */
	changeFilters: Readonly<Record<string, string>>;
	/** Counts the stashes saved from this window, so the Stashes section reads again. */
	stashWrites: number;
	/** How many deletes of a branch ran, so what lists branches or draws them reads again (issue 1614). */
	branchWrites: number;
	/** A branch just deleted, until the Branches section has moved the keyboard on from its row. */
	deletedBranch: { repository: string; branch: string } | null;
	/** What is typed in the Changes view's commit message box, by worktree, until a commit is made or the worktree is gone. Kept in the window only, while it is open. */
	commitMessages: Readonly<Record<string, string>>;
	/**
	 * Each worktree's latest commit from the Changes view, by its identity:
	 * kept here rather than in `changes`, since hooks may run for minutes
	 * while another worktree shows, and the outcome must be there on return.
	 * Forgotten when the worktree is gone and no commit runs.
	 */
	commitRuns: Readonly<Record<string, CommitRun>>;
	/** Each worktree's latest run of an agent for each kind of text, by its identity. In the window only. */
	generations: Readonly<Record<string, Partial<Record<GenerateKind, GenerationRun>>>>;
	/**
	 * The file tabs of every worktree, by tab id, in the order they opened
	 * (issue 746). Kept in the window only, never saved, and forgotten when
	 * their worktree leaves the list.
	 */
	files: Readonly<Record<string, FileView>>;
	/**
	 * The review notes of each worktree, by its identity, in the order they
	 * were written. Kept in the window only, until sent or discarded, and
	 * never saved: they quote the files. A worktree that leaves the list
	 * takes its notes with it, unless its repository could not be read.
	 */
	reviews: Readonly<Record<string, readonly ReviewNote[]>>;
	/** The Search view of each worktree it was used on, by its id (issue 1661). Never saved. */
	searches: Readonly<Record<string, SearchViewState>>;
	/** Set when the Search view should take the keyboard in its find field, until it did. */
	searchFocus: boolean;
	/**
	 * The pull request's review comments of each worktree, by its id, as the
	 * Base comparison shows them (issue 753): read when Base opens for it and
	 * from Refresh, and kept while the window is open. Other people's text.
	 */
	reviewComments: Readonly<Record<string, CommentsRead>>;
	/** The note a diff tab brings into view once its diff shows, after the person chose its reference in the Review section. Its lines are marked until it is cleared, a moment after. */
	noteInView: { worktree: string; id: string } | null;
	/** The note whose reference was chosen last in the Review section. Its reference stays marked until another is chosen or it goes. */
	chosenNote: { worktree: string; id: string } | null;
	/**
	 * The new lines of a file a diff tab brings into view once its diff,
	 * against the base, shows, after the person chose a review finding's
	 * `path:line` in the Review tab. Marked until it is cleared, a moment after.
	 */
	lineInView: { worktree: string; path: string; from: number; to: number } | null;
	/** Each worktree's branch review (issue 662), by `Worktree.id`, once the Review tab looked for it. */
	reviewTabs: Readonly<Record<string, ReviewTab>>;
	/**
	 * The Timber in use has no `__app-review`, as the last read found: no
	 * Review tab shows, and About says so. Cleared whenever the Timber in use
	 * changes, so a newer one is asked again.
	 */
	reviewUnsupported: boolean;
	/**
	 * How many Review tab fields hold text typed and not saved yet (issue
	 * 951): a note for Other or an answer. It is saved when the person leaves
	 * the field; quitting asks while any is held.
	 */
	reviewTextHeld: number;
	/** The chops of the selected worktree's repository as last read. Null before the first read. */
	chops: ChopsView | null;
	/**
	 * The bots of each repository read so far, by the path of its primary
	 * checkout (./bots-state.ts): the list as last read, and each bot's log,
	 * skip list, and the items that need the person. The list is read when
	 * the Bots view shows another repository, after every reload of a
	 * repository read before, and after New bot, an approval, or a switch.
	 * Kept for the run.
	 */
	bots: Readonly<Record<string, BotsView>>;
	/**
	 * The named workflows of each repository the Workflows view showed, by the
	 * path of its primary checkout, as last read, or why they could not be.
	 * Read when the view shows a repository and when a dialog closes over it,
	 * as Settings may have saved a workflow (issue 831). Kept for the run.
	 */
	workflowLists: Readonly<Record<string, WorkflowList>>;
	/** The file explorer's folders, as last read, and which are open, for each worktree it showed. */
	fileTree: FileTreeState;
	/**
	 * The ports of each worktree read so far, by its registered path, as last
	 * read. A worktree missing here was never read. Read when it is selected,
	 * when its repository reloads, and when the ports list opens; the engine
	 * answers from its last read within a few seconds, and reads nothing while
	 * the window is hidden.
	 */
	ports: Record<string, PortsResult>;
	/** Every host port more than one folder claims, from the latest read of any worktree. Marks the rows of every worktree in one. */
	portClashes: PortClash[];
	/** The containers of each repository read so far, by its path, as last read. Read while the Containers view shows it (issue 1619). */
	containers: Record<string, ContainersResult>;
	/** The machine's stray containers, from the latest read of any repository. None while Docker cannot be read. */
	strayContainers: StrayContainer[];
	/** The action running on each container, by its id, until the read after it (issue 1620). */
	containerActions: Record<string, ContainerAction>;
	/** Why the last action on a group of containers did not do all of it, by the group's worktree path, or empty for those in no worktree. */
	containerProblems: Record<string, string>;
	/** Null when no dialog is open. */
	dialog: DialogRequest | null;
	/**
	 * Where fetching stands for each repository, by the path of its primary
	 * checkout, as the engine last reported it. A repository missing here
	 * has not been fetched since the app started.
	 */
	fetches: Readonly<Record<string, RepositoryFetch>>;
	/**
	 * Each worktree's pull request, by the path of its repository's primary
	 * checkout, as `timber __app-pr` last answered. A repository missing here
	 * was not read yet. Read when a repository is first listed and after each
	 * fetch of it ends, so on the fetch interval and after Fetch now. A
	 * repository with nothing to fetch (`Repository.nothingToFetch`) has no
	 * fetch that ends, so it is read again only after a sync action.
	 */
	pullRequests: Readonly<Record<string, PullRequestList>>;
	/**
	 * Timber's recovery backups, by the path of the repository's primary
	 * checkout, as `timber backup list --json` last answered. A repository
	 * missing here was not read yet. Read when a repository is first listed,
	 * on Refresh, after a restore or delete, and after the repository changed,
	 * at most once in `BACKUP_READ_SPACING_MS` for that.
	 */
	backups: Readonly<Record<string, BackupList>>;
	/**
	 * Each repository's arenas, by the path of its primary checkout, as
	 * `timber __app-arena list` last answered. A repository missing here was
	 * not read yet. Read as backups are: when a repository is first listed,
	 * on Refresh, right after a create or pick, and after the repository
	 * changed, at most once in `ARENA_READ_SPACING_MS` for that.
	 */
	arenas: Readonly<Record<string, ArenaList>>;
	/**
	 * The files each repository's workers both change, by the path of its
	 * primary checkout, as last read while its Orchestration board showed
	 * (issue 1234, see ./file-overlaps.ts).
	 */
	fileOverlaps: Readonly<Record<string, readonly FileOverlap[]>>;
	/**
	 * Which worktrees an agent made, and from which worktree, by repository
	 * path, as the engine's `agentWorktreeParents` last answered (issue 503).
	 * A repository missing here was not read yet, and its rows all show at
	 * the top level. Read after every listing of the repository.
	 */
	agentParents: Readonly<Record<string, AgentWorktreeParents>>;
	/**
	 * The live state of each linked issue, by worktree id, as `timber
	 * __app-issue` last answered, with the saved link it was read for. A
	 * worktree with a linked issue that is missing here was not read yet.
	 * Read when the worktree is first listed with the link or the link
	 * changes, and again after each fetch of its repository ends.
	 */
	issues: Readonly<Record<string, IssueEntry>>;
	/**
	 * What shows in the main pane in place of the selected worktree, or null
	 * for the worktree: a repository's issues board, or an arena's dashboard
	 * (issue 782). Choosing a worktree puts it away. The selected worktree and
	 * its sessions stay as they were. Read what shows through `onScreen`
	 * (../on-screen.ts), which drops one whose repository or arena is gone.
	 */
	main: MainView | null;
	/** The dashboard (null) or board of Orchestration or Issues a worktree was opened from, which its header goes back to (issues 1654 and 1655); null with none. */
	viewReturn: { view: "orchestration" | "issues"; repository: string | null } | null;
	/** Each repository's issues board as last read, by the path of its primary checkout (./issue-board.ts). Kept for the run. */
	issueBoards: Readonly<Record<string, IssueBoard>>;
	/** Where Dispatch stands in each repository (issue 1091), by the path of its primary checkout. Missing until read at launch while Orchestration shows, or something is dispatched. */
	dispatches: Readonly<Record<string, DispatchState>>;
	/** The questions agents wait on with `timber crew ask` (issue 1235), in every repository, oldest first. */
	crewQuestions: readonly CrewQuestion[];
	/** Each repository's orchestrator plan (issue 1238), by the path of its primary checkout. Missing until its board first shows, or the plan changes. */
	crewPlans: Readonly<Record<string, CrewPlanView>>;
	/** The follow-ups that wait for each repository's workers (issue 1239), by the path of its primary checkout. Missing until its board first shows, or one changes. */
	followUps: Readonly<Record<string, readonly FollowUpView[]>>;
	/** Each repository's workers stopped at a plan limit or switched to another agent (issue 1247), by the path of its primary checkout. Missing until its board first shows, or one changes. */
	workerLimits: Readonly<Record<string, readonly WorkerLimit[]>>;
	/** What each repository's worker cards say of failing checks (issue 1246). */
	checkViews: Readonly<Record<string, readonly CheckReturnView[]>>;
	/** Each repository's orchestrator as it can be switched (issue 1249), by its path, as last heard; null with nothing to switch. */
	orchestratorSwitches: Readonly<Record<string, OrchestratorSwitch | null>>;
	/** Where each worker's review loop stands (issue 1245), by repository. */
	reviewLoops: Readonly<Record<string, readonly ReviewLoopCard[]>>;
	/** Each repository's landing (issue 1538), by its path: null with none, absent until it is read. */
	landings: Readonly<Record<string, Landing | null>>;
	/** Which view of a passed landing the person is in, by repository (./landing-reads.ts). */
	landingPlaces: Readonly<Record<string, LandingPlace>>;
	/**
	 * The form in the Pull request tab of each worktree that has no pull
	 * request yet, by worktree id, with its run and how the last one ended.
	 * Kept here and not in the tab, so switching tabs or worktrees while
	 * Timber runs neither loses what was typed nor allows a second run.
	 */
	pullRequestForms: Readonly<Record<string, PullRequestForm>>;
}

/** One worktree's form for `timber pr`, and its latest run. */
export interface PullRequestForm extends PullRequestFields {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, the selector given to Timber. */
	worktree: string;
	/** The commit the title was read for. A new commit reads its subject again. */
	head: string | null;
	/** The issue key the title was made with (`titleKeyOf` the saved link). A link attached, changed, or removed later makes the title again. */
	titleKey: string | null;
	/** The last subject read, so a new key makes the title again without reading. It may be an earlier head's when a later read gave no answer. Null until one is read. */
	subject: string | null;
	/** The person typed a title, so the last commit's subject, read later, does not replace it. */
	titleEdited: boolean;
	/** `timber pr` runs: the fields are disabled and nothing else can be submitted. */
	running: boolean;
	/** Why the latest run opened nothing. Null while one runs, and once one worked. */
	failure: PullRequestCreationFailure | null;
	/** The pull request the latest run created or found, until the tab can show it from the pull requests read. */
	reported: ReportedPullRequestView | null;
	/**
	 * The reviewers the latest run could not request on the pull request it
	 * created or found. Unlike `reported`, a read of the pull requests keeps
	 * it: it lasts until it is put away or the next run.
	 */
	reviewerFailures: ReviewerFailuresView | null;
	/** Who Timber says can review, for the Reviewers field's suggestions. Read in the background, so the form never waits for it. */
	suggested: ReviewersRead;
}

/** Reading who can review a worktree's pull request with `timber __app-reviewers`. */
export interface ReviewersRead {
	/** The last answer, kept while a new read runs. Null until the first one answers. */
	lookup: ReviewersLookup | null;
	/** The number of the read that runs, so only its answer is kept. Null when none runs. */
	reading: number | null;
	/** The commit the last read was started for: code owners follow the files the branch changed, so a new commit reads again. */
	head: string | null;
	/** When the last answer came, in milliseconds since 1970. */
	answeredAt: number;
}

/** What Timber answered for one worktree's linked issue, and which link it answered for. */
export interface IssueEntry {
	tracker: IssueTracker;
	key: string;
	lookup: IssueLookup;
}

export const initialState: AppState = {
	timber: null,
	repositories: [],
	loaded: false,
	selection: null,
	operations: [],
	error: null,
	notice: null,
	repositoryGroups: emptyGroups(),
	groupNameProblem: null,
	repositoryAgents: null,
	setupWaits: {},
	agentStarts: {},
	sidebarIcons: emptyIcons(),
	portAddresses: {},
	sidebarTags: emptySidebarTags(),
	toasts: [],
	computers: [],
	computer: null,
	removals: [],
	phoneRemovals: [],
	reviewRuns: {},
	layout: defaultLayout(),
	layoutProblem: null,
	preferences: defaultPreferences(),
	planLimitsColorsPending: null,
	planLimitsColorsProblem: null,
	landingColorsPending: null,
	landingColorsProblem: null,
	preferencesProblem: null,
	agentLocations: null,
	agentSignIns: null,
	signInWait: null,
	agentUsage: null,
	agentUsageLoading: false,
	agentUsageRefreshing: null,
	usageResets: {},
	agentUsageKeys: null,
	statusHooks: null,
	retiredHook: null,
	retiredHookLater: false,
	agentSkill: null,
	shownFirst: {},
	chopRenaming: null,
	lastChops: {},
	preferencesAtStart: null,
	appVersion: null,
	speech: { kind: "off", model: false },
	appUpdate: { kind: "idle" },
	appUpdateLater: null,
	appUpdateStep: { kind: "offer" },
	rendering: null,
	editorProblem: null,
	terminals: [],
	shownSessions: {},
	shownDocs: {},
	savedChips: [],
	settledChips: [],
	waitingWakes: [],
	snoozed: [],
	sleepRefusals: {},
	unseenSessions: [],
	waitingOrder: [],
	turnStarts: {},
	finishedOrder: [],
	seenStatuses: {},
	terminalProblem: null,
	orchestratorPlans: {},
	quitRequest: null,
	tab: "workspace",
	changes: null,
	diffs: {},
	commitDiffs: {},
	graphChoices: {},
	viewed: {},
	changeFilters: {},
	commitMessages: {},
	stashWrites: 0,
	branchWrites: 0,
	deletedBranch: null,
	commitRuns: {},
	generations: {},
	files: {},
	reviews: {},
	searches: {},
	searchFocus: false,
	reviewComments: {},
	noteInView: null,
	chosenNote: null,
	lineInView: null,
	reviewTabs: {},
	reviewUnsupported: false,
	reviewTextHeld: 0,
	chops: null,
	bots: {},
	workflowLists: {},
	fileTree: emptyFileTree(),
	ports: {},
	portClashes: [],
	containers: {},
	strayContainers: [],
	containerActions: {},
	containerProblems: {},
	dialog: null,
	fetches: {},
	pullRequests: {},
	issues: {},
	main: null,
	viewReturn: null,
	issueBoards: {},
	dispatches: {},
	crewQuestions: [],
	crewPlans: {},
	followUps: {},
	workerLimits: {},
	checkViews: {},
	orchestratorSwitches: {},
	reviewLoops: {},
	landings: {},
	landingPlaces: {},
	backups: {},
	arenas: {},
	fileOverlaps: {},
	agentParents: {},
	pullRequestForms: {},
};

/** What is known of the Timber in use, or null while it is still looked for. */
export function knownTimberStatus(state: Pick<AppState, "timber">): TimberStatus | null {
	return state.timber?.known === true ? state.timber.status : null;
}

/** Nothing that depends on Timber is offered until a usable one is found. */
export function timberReady(state: Pick<AppState, "timber">): boolean {
	return state.timber?.known === true && state.timber.status.state === "ready";
}

/**
 * Whether chops are in use and offered in the window: the "Use chops"
 * setting is on and Timber is ready. The title bar's Chops button, the chops
 * panel, and every chop shortcut ask this, so turning chops off in Settings
 * removes them all at once and keeps the saved chops.
 */
export function chopsEnabled(state: AppState): boolean {
	return state.preferences.useChops && timberReady(state);
}

/**
 * The chops the window offers anywhere: the palette, the "+" menu and the
 * empty pane, "Insert chop", and running one. Null while "Use chops" is off,
 * so turning chops off removes every way to see or run one. The list is
 * still read and kept, so it is back at once when chops are turned on.
 */
export function offeredChops(state: AppState): AppState["chops"] {
	return state.preferences.useChops ? state.chops : null;
}

/** The chop order the panel shows: the one a waiting save asked for, or the saved one. */
export function shownChopOrder(state: Pick<AppState, "shownFirst" | "preferences">): ChopArrangements {
	return shownFirstValue(state, "chopOrder");
}

/** The chops run lately in each repository: with the one a waiting save adds, or the saved ones. */
export function shownRecentChops(state: Pick<AppState, "shownFirst" | "preferences">): RecentChops {
	return shownFirstValue(state, "recentChops");
}

/** Every view of the side panel in the person's order, offered now or not: the one a waiting save asked for, or the saved one. */
export function shownSidePanelOrder(state: Pick<AppState, "shownFirst" | "preferences">): readonly SidePanelView[] {
	return SIDE_PANEL_ORDER.full(shownFirstValue(state, "sidePanelOrder"));
}

/** Every section of the Changes view in the person's order, hidden or not: the one a waiting save asked for, or the saved one. */
export function shownSectionOrder(state: Pick<AppState, "shownFirst" | "preferences">): readonly ChangesSection[] {
	return OWN_SECTION_ORDER.full(shownFirstValue(state, "changesSectionOrder"));
}

/** Whether a view is offered: the chops only while they are in use, and Search only while Find and replace is on. */
export function offersSidePanelView(state: AppState, view: SidePanelView): boolean {
	if (view === "chops") return chopsEnabled(state);
	return view !== "search" || state.preferences.findAndReplace;
}

/** The views the side panel offers, in the order of its rail (`shownSidePanelOrder`). */
export function offeredSidePanelViews(state: AppState): readonly SidePanelView[] {
	return shownSidePanelOrder(state).filter(view => offersSidePanelView(state, view));
}

/**
 * What the side panel beside the workspace shows: the chops, the files, or
 * the changes, as the person last chose. With chops off, a panel left on
 * the chops names the files.
 */
export function sidePanelView(state: AppState): SidePanelView {
	const view = state.layout.sidePanel;
	return offersSidePanelView(state, view) ? view : "files";
}

/**
 * Whether the side panel is drawn beside the workspace: Timber is ready, the
 * person showed it, and what it shows is offered. A panel left on the chops
 * stays hidden while chops are off, rather than showing the files unasked.
 */
export function sidePanelShown(state: AppState): boolean {
	return timberReady(state) && state.layout.chopsOpen && offersSidePanelView(state, state.layout.sidePanel);
}

/** Whether the chops panel is drawn beside the workspace: chops are in use and the person showed it. */
export function chopsPanelShown(state: AppState): boolean {
	return sidePanelShown(state) && sidePanelView(state) === "chops";
}

/** Whether the file explorer is drawn beside the workspace. */
export function filesPanelShown(state: AppState): boolean {
	return sidePanelShown(state) && sidePanelView(state) === "files";
}

/** Whether the Changes view is drawn beside the workspace. */
export function changesPanelShown(state: AppState): boolean {
	return sidePanelShown(state) && sidePanelView(state) === "changes";
}

/** Whether the Bots view is drawn beside the workspace. */
/** The worktrees bots took in a repository that are listed now, by path and branch, so a new worktree at an old path is not taken for the bot's. */
export function listedBotWorktreesOf(state: Pick<AppState, "repositories" | "bots">, repository: string, links: readonly BotWorktree[] = state.bots[repository]?.worktrees ?? []): BotWorktree[] {
	const worktrees = state.repositories.find(candidate => candidate.path === repository)?.worktrees ?? [];
	return links.filter(link => worktrees.some(worktree => worktree.path === link.worktree && worktree.branch === link.branch));
}

/** The name of the bot that took a listed worktree, for its badge, or null. */
export function botOfWorktree(state: Pick<AppState, "repositories" | "bots">, repository: string, worktree: string): string | null {
	return listedBotWorktreesOf(state, repository).find(link => link.worktree === worktree)?.bot ?? null;
}

export function botsPanelShown(state: AppState): boolean {
	return sidePanelShown(state) && sidePanelView(state) === "bots";
}

/** Whether the Workflows view is drawn beside the workspace. */
export function workflowsPanelShown(state: AppState): boolean {
	return sidePanelShown(state) && sidePanelView(state) === "workflows";
}

/** Whether the Containers view is drawn beside the workspace. */
export function containersPanelShown(state: AppState): boolean {
	return sidePanelShown(state) && sidePanelView(state) === "containers";
}

/** A file or diff tab of a worktree's panes (issue 746). */
export type DocTab = { kind: "file"; view: FileView } | { kind: "diff"; diff: DiffTab } | { kind: "commit"; diff: CommitDiffTab };

/** The id of a file or diff tab. */
export const docId = (doc: DocTab): string => (doc.kind === "file" ? doc.view.id : doc.diff.id);

/** A file or diff tab by its id, or null. */
export function docById(state: Pick<AppState, "files" | "diffs" | "commitDiffs">, id: string): DocTab | null {
	const view = state.files[id];
	if (view && view.diffOnly !== true) return { kind: "file", view };
	const diff = state.diffs[id];
	if (diff) return { kind: "diff", diff };
	const commit = state.commitDiffs[id];
	return commit ? { kind: "commit", diff: commit } : null;
}

/** The file and diff tabs of a worktree, in the order they opened. */
export function docsOf(state: Pick<AppState, "files" | "diffs" | "commitDiffs">, worktreeId: string): DocTab[] {
	const docs: DocTab[] = [
		...Object.values(state.files).filter(view => view.worktree === worktreeId && view.diffOnly !== true).map(view => ({ kind: "file" as const, view })),
		...Object.values(state.diffs).filter(diff => diff.worktree === worktreeId).map(diff => ({ kind: "diff" as const, diff })),
		...Object.values(state.commitDiffs).filter(diff => diff.worktree === worktreeId).map(diff => ({ kind: "commit" as const, diff })),
	];
	return docs.sort((a, b) => docOrder(docId(a)) - docOrder(docId(b)));
}

/** Tab ids count up (`doc-1`, `doc-2`): their number is the order they opened in. */
const docOrder = (id: string): number => Number(id.slice(id.lastIndexOf("-") + 1)) || 0;

/** The file tabs of a worktree, in the order they opened. */
export function fileTabsOf(state: Pick<AppState, "files">, worktreeId: string): FileView[] {
	return Object.values(state.files).filter(view => view.worktree === worktreeId && view.diffOnly !== true).sort((a, b) => docOrder(a.id) - docOrder(b.id));
}

/** The file or diff tab that shows in a worktree's Workspace tab, or null when its chosen chip does. */
export function shownDoc(state: Pick<AppState, "files" | "diffs" | "commitDiffs" | "shownDocs">, worktreeId: string): DocTab | null {
	const id = state.shownDocs[worktreeId];
	return id === undefined ? null : docById(state, id);
}

/**
 * Whether a button or a shortcut may show, switch, or hide the side panel
 * with this view now: Timber is ready, the view is offered (chops in use,
 * for the chops), and no dialog or quit question has the keyboard, as for
 * the command palette.
 */
export function canToggleSidePanel(state: AppState, view: SidePanelView): boolean {
	return timberReady(state) && offersSidePanelView(state, view) && state.dialog === null && state.quitRequest === null;
}

/** Whether the Chops button or its shortcut may show or hide the chops panel now (`canToggleSidePanel`). */
export function canToggleChopsPanel(state: AppState): boolean {
	return canToggleSidePanel(state, "chops");
}

export function isRunning(state: AppState, kind: Operation["kind"]): boolean {
	return state.operations.some(operation => operation.kind === kind);
}

/** How `Store.readChanges` was asked. */
export interface ReadChangesOptions {
	/** The read follows a new picture of the repository (the reader of the Changes view asks so, whatever started the reload). */
	follows?: boolean;
}

/**
 * Whether a read of the changes that follows a reload draws nothing: no
 * spinner, dim, or announcement. Only when the file watch started that
 * reload (`asked` is false), and the view already lists this worktree, so
 * there is a list to keep. A first read, a switch of Compare with (a read of
 * its own, not one that follows), and what follows the person's own Refresh,
 * stage, commit, or discard stay shown. The comparison read is the one the
 * list already has, whether it is the one chosen or Uncommitted because the
 * base cannot be used.
 */
export function readsQuietly(view: ChangesView | null, worktree: string, asked: boolean): boolean {
	return !asked && view !== null && view.worktree === worktree && view.files !== null;
}

/**
 * Whether a worktree's Changes view is being read again for the person: its
 * changed files, or its repository (the tab's Refresh), or every repository
 * (the sidebar's Refresh). Reads and reloads the file watch starts are not
 * operations, so they never count (see `readsQuietly`).
 */
export function changesBusy(state: AppState, repository: string, worktree: string): boolean {
	return state.operations.some(operation =>
		operation.kind === "reload-all"
		|| (operation.kind === "read-changes" && operation.worktree === worktree)
		|| (operation.kind === "reload-repository" && operation.repository === repository));
}

function firstWorktree(repositories: readonly Repository[]): Selection | null {
	for (const repository of repositories) {
		const worktree = repository.worktrees[0];
		if (worktree) return { repository: repository.path, worktree: worktree.id };
	}
	return null;
}

/** The selection for picking the worktree with this identity, or null when no repository has it. */
export function selectionFor(repositories: readonly Repository[], worktreeId: string): Selection | null {
	const repository = repositories.find(candidate => candidate.worktrees.some(worktree => worktree.id === worktreeId));
	return repository ? { repository: repository.path, worktree: worktreeId } : null;
}

/**
 * What to show for a repository after reading it again. A read in which
 * Timber could not list the worktrees brings its diagnostic and no worktrees,
 * so the last good list stays on screen beside the diagnostic, and with it
 * what that list said about having nothing to fetch and the remotes it named
 * its bases with.
 */
export function keepLastGood(previous: Repository | undefined, next: Repository): Repository {
	if (next.failure === null || !previous || previous.worktrees.length === 0) return next;
	const { nothingToFetch: _unknown, remotes: _unread, ...rest } = next;
	return {
		...rest, worktrees: previous.worktrees,
		...previous.nothingToFetch ? { nothingToFetch: true as const } : {},
		...previous.remotes ? { remotes: previous.remotes } : {},
	};
}

/**
 * The selection to hold after the data changed.
 *
 * The selected worktree stays selected for as long as it exists. When it is
 * gone, for example after `timber done`, the selection moves to the primary
 * checkout of the repository it was in. When that repository is gone too, or
 * nothing was selected yet, it moves to the first worktree in the list.
 */
export function reconcileSelection(repositories: readonly Repository[], previous: Selection | null): Selection | null {
	if (!previous) return firstWorktree(repositories);
	const kept = selectionFor(repositories, previous.worktree);
	if (kept) return kept;
	const repository = repositories.find(candidate => candidate.path === previous.repository);
	const fallback = repository?.worktrees.find(worktree => worktree.primary) ?? repository?.worktrees[0];
	if (repository && fallback) return { repository: repository.path, worktree: fallback.id };
	return firstWorktree(repositories);
}

/** The selection for arriving at a repository: its primary checkout. Null when it has no worktree. */
export function selectionForRepository(repositories: readonly Repository[], repositoryPath: string): Selection | null {
	const repository = repositories.find(candidate => candidate.path === repositoryPath);
	const worktree = repository?.worktrees.find(candidate => candidate.primary) ?? repository?.worktrees[0];
	return repository && worktree ? { repository: repository.path, worktree: worktree.id } : null;
}

/** The selected worktree and its repository as data, or null when nothing is selected. */
export function selectedWorktree(state: Pick<AppState, "selection" | "repositories">): { repository: Repository; worktree: Worktree } | null {
	if (!state.selection) return null;
	const { repository: repositoryPath, worktree: worktreeId } = state.selection;
	const repository = state.repositories.find(candidate => candidate.path === repositoryPath);
	const worktree = repository?.worktrees.find(candidate => candidate.id === worktreeId);
	return repository && worktree ? { repository, worktree } : null;
}

/**
 * A session of the last run, shown as a chip before it starts. Its `id` is
 * the chip's own, never a session's, so it can sit in `shownSessions`.
 */
export interface SavedChip {
	/** Such as `saved-3`. */
	id: string;
	repository: string;
	/** The worktree's identity (`Worktree.id`). */
	worktree: string;
	/** The worktree's registered path. */
	path: string;
	/** The index into the worktree's saved sessions. */
	index: number;
	saved: SavedSession;
	/**
	 * For a session put to sleep in this run that had no saved chip (issue
	 * 533): where its chip stood among the worktree's chips, so it keeps its
	 * place asleep and once it starts again.
	 */
	place?: number;
}

/** A chip of a worktree: a session that exists, or a saved one that sleeps. */
export type Chip = { kind: "session"; session: TerminalSession } | { kind: "sleeping"; chip: SavedChip };

/** The id a chip is chosen by in `shownSessions`: a session's, or a sleeping chip's. */
export function chipId(chip: Chip): string {
	return chip.kind === "session" ? chip.session.id : chip.chip.id;
}

/**
 * The chips of a worktree, in order: those of saved sessions by their saved
 * index, each the session that opened it again if there is one, else a
 * sleeping chip unless it is settled; then the other sessions, in the order
 * they started.
 */
export function chipsOf(state: Pick<AppState, "terminals" | "savedChips" | "settledChips">, worktreeId: string): Chip[] {
	const sessions = sessionsOf(state, worktreeId);
	const used = new Set<string>();
	const chips: Chip[] = [];
	/** The chips of sessions put to sleep in this run, with the place each keeps. */
	const placed: { chip: Chip; place: number }[] = [];
	const saved = state.savedChips.filter(chip => chip.worktree === worktreeId).sort((a, b) => a.index - b.index);
	for (const chip of saved) {
		const session = sessions.find(candidate => candidate.restored?.worktree === worktreeId && candidate.restored.index === chip.index);
		let shown: Chip | null = null;
		if (session) {
			used.add(session.id);
			shown = { kind: "session", session };
		} else if (!state.settledChips.includes(chip.id)) shown = { kind: "sleeping", chip };
		if (shown === null) continue;
		if (chip.place === undefined) chips.push(shown);
		else placed.push({ chip: shown, place: chip.place });
	}
	for (const session of sessions) if (!used.has(session.id)) chips.push({ kind: "session", session });
	for (const { chip, place } of placed.sort((a, b) => a.place - b.place)) chips.splice(Math.min(place, chips.length), 0, chip);
	return chips;
}

/** A worktree's sleeping chips, in chip order. */
export function sleepingOf(state: Pick<AppState, "terminals" | "savedChips" | "settledChips">, worktreeId: string): SavedChip[] {
	return chipsOf(state, worktreeId).flatMap(chip => chip.kind === "sleeping" ? [chip.chip] : []);
}

/**
 * Whether a worktree has a sleeping chip of an agent: one from Settings, or
 * one typed into a Terminal chip, such as an arena attempt's agent saved at
 * quit (issue 791), which Start brings back in its conversation.
 */
export function sleepsAnAgent(state: Pick<AppState, "terminals" | "savedChips" | "settledChips">, worktreeId: string): boolean {
	return chipsOf(state, worktreeId).some(chip => chip.kind === "sleeping" && isSavedAgent(chip.chip.saved));
}

/**
 * The worktrees where an agent's turn runs (issue 559), less the selected
 * one, which the main process checks for edits already: it checks these too,
 * so their rows' editing marks keep up. As the part of `Attention` that says
 * so.
 */
export function busyWorktrees(state: Pick<AppState, "turnStarts" | "repositories">, selected: Pick<AttendedWorktree, "id"> | null): { busy?: AttendedWorktree[] } {
	const busy = state.repositories.flatMap(repository => repository.worktrees
		.filter(worktree => worktree.id !== selected?.id && Object.hasOwn(state.turnStarts, worktree.id))
		.map(worktree => ({ repository: repository.path, worktree: worktree.path, id: worktree.id })));
	// Left out when there are none, as `Attention.busy` allows.
	return busy.length === 0 ? {} : { busy };
}

/** How many files the turn of an agent on a worktree changed, for its row's editing mark, or null when it shows none (see ../turn-edits.ts). */
export function editedThisTurnOf(state: Pick<AppState, "turnStarts" | "terminals">, worktree: Worktree): number | null {
	return editedThisTurn(state.turnStarts, worktree, state.terminals);
}

/**
 * What a worktree's row shows marks for (issue 554), in the order of its
 * chips, so a sleeping chip's mark turns into its session's mark in the same
 * place once it starts: each session, and each sleeping chip of an agent. A
 * sleeping shell shows nothing, as a running shell with no status shows no
 * mark.
 */
export function rowSessionsOf(state: Pick<AppState, "terminals" | "savedChips" | "settledChips" | "preferences">, worktreeId: string): RowSession[] {
	return chipsOf(state, worktreeId).flatMap((chip): RowSession[] => {
		if (chip.kind === "session") return [chip.session];
		const { id, saved } = chip.chip;
		return saved.kind === "agent" ? [{ sleeping: true, id, name: sleepingChipName(saved), brand: sleepingChipBrand(saved, state.preferences.agents) }] : [];
	});
}

/** Whether a sleeping chip stays asleep when it is shown (issue 533): it was put to sleep, or its worktree is snoozed. Start, a click on it, or a press that names it wakes it (issue 1221). */
export function staysAsleep(state: Pick<AppState, "snoozed">, chip: SavedChip): boolean {
	return chip.saved.asleep === true || state.snoozed.includes(chip.worktree);
}

/** Whether a worktree shows as snoozed: it was snoozed and still has a chip. Closing its last chip ends the snooze. */
export function isSnoozed(state: Pick<AppState, "snoozed" | "terminals" | "savedChips" | "settledChips">, worktreeId: string): boolean {
	return state.snoozed.includes(worktreeId) && chipsOf(state, worktreeId).length > 0;
}

/**
 * What sessions put to sleep change (issue 533): each session's chip turns
 * into its sleeping chip in the same place, chosen if the session was. One
 * that came from a saved chip takes that chip again; another gets a new chip
 * with the id `newId` gives, keeping its place. Its worktree is snoozed with
 * them when `snoozed` names it.
 */
export function withSleptSessions(state: Pick<AppState, "terminals" | "savedChips" | "settledChips" | "shownSessions" | "unseenSessions" | "snoozed" | "sleepRefusals">, slept: SessionsSlept, newId: () => string): Pick<AppState, "terminals" | "savedChips" | "settledChips" | "shownSessions" | "unseenSessions" | "snoozed" | "sleepRefusals"> {
	let next = { ...state };
	for (const { id, tag, saved } of slept.slept) {
		const session = next.terminals.find(candidate => candidate.id === id);
		const existing = next.savedChips.find(chip => chip.worktree === tag.worktree && chip.index === tag.index);
		let chipIdNow: string;
		if (existing !== undefined) {
			chipIdNow = existing.id;
			next.savedChips = next.savedChips.map(chip => chip === existing ? { ...chip, saved } : chip);
			next.settledChips = next.settledChips.filter(settled => settled !== existing.id);
		} else {
			if (session === undefined) continue;
			chipIdNow = newId();
			const place = chipsOf(next, tag.worktree).findIndex(chip => chipId(chip) === id);
			next.savedChips = [...next.savedChips, { id: chipIdNow, repository: session.repository, worktree: tag.worktree, path: session.path, index: tag.index, saved, ...(place < 0 ? {} : { place }) }];
		}
		const { [id]: _refusal, ...sleepRefusals } = next.sleepRefusals;
		next = {
			...next,
			terminals: withTerminal(next.terminals, id, null),
			unseenSessions: next.unseenSessions.filter(candidate => candidate !== id),
			shownSessions: next.shownSessions[tag.worktree] === id ? { ...next.shownSessions, [tag.worktree]: chipIdNow } : next.shownSessions,
			sleepRefusals,
		};
	}
	if (slept.snoozed !== null && !next.snoozed.includes(slept.snoozed)) next.snoozed = [...next.snoozed, slept.snoozed];
	return next;
}

/**
 * The worktree `from` is now `to`, at `path`, as after an arena's winner took
 * its name and Timber moved its folder (issue 530): its sleeping chips, the
 * chip chosen in it, its snooze, and the selection go along. The engine's
 * saved sessions are moved with `moveSavedSessions`, so each chip's tag
 * names `to` too.
 */
export function withWorktreeMoved(state: Pick<AppState, "savedChips" | "settledChips" | "shownSessions" | "snoozed" | "selection">, from: string, to: string, path: string): Pick<AppState, "savedChips" | "shownSessions" | "snoozed" | "selection"> {
	const { [from]: shown, ...shownSessions } = state.shownSessions;
	return {
		savedChips: state.savedChips.map(chip => chip.worktree === from && !state.settledChips.includes(chip.id) ? { ...chip, worktree: to, path } : chip),
		shownSessions: shown === undefined ? state.shownSessions : { ...shownSessions, [to]: shown },
		snoozed: state.snoozed.map(id => id === from ? to : id),
		selection: state.selection?.worktree === from ? { ...state.selection, worktree: to } : state.selection,
	};
}

/**
 * The chip chosen in a worktree: the one chosen last, or the first when that
 * one is gone or none was chosen. A chip chosen while it slept is the session
 * it started as. Null when the worktree has no chip.
 */
export function shownChip(state: Pick<AppState, "terminals" | "savedChips" | "settledChips" | "shownSessions">, worktreeId: string): Chip | null {
	const chips = chipsOf(state, worktreeId);
	const chosen = state.shownSessions[worktreeId];
	const started = state.savedChips.find(chip => chip.id === chosen);
	const found = chips.find(chip => chipId(chip) === chosen)
		?? (started ? chips.find(chip => chip.kind === "session" && chip.session.restored?.worktree === worktreeId && chip.session.restored.index === started.index) : undefined);
	return found ?? chips[0] ?? null;
}

/** Whether the chosen chip of a worktree sleeps and waits for its turn to start (`waitingWakes`). */
export function wakeAwaited(state: Pick<AppState, "terminals" | "savedChips" | "settledChips" | "shownSessions" | "waitingWakes">, worktreeId: string): boolean {
	const shown = shownChip(state, worktreeId);
	return shown?.kind === "sleeping" && state.waitingWakes.includes(shown.chip.id);
}

/** As `shownNow`, for a session that just started: nothing while the chosen chip waits to start, as the person chose it since (issue 1400). */
export function shownUnlessAwaited(state: Parameters<typeof shownNow>[0] & Parameters<typeof wakeAwaited>[0], session: TerminalSession): Partial<ReturnType<typeof shownNow>> {
	return wakeAwaited(state, session.worktree) ? {} : shownNow(state, session);
}

/** What puts a worktree's chosen chip back on screen in place of a file or diff tab: nothing when none showed. */
export function chipOverDocs(state: Pick<AppState, "shownDocs">, worktreeId: string): Partial<Pick<AppState, "shownDocs">> {
	if (state.shownDocs[worktreeId] === undefined) return {};
	const { [worktreeId]: _shown, ...shownDocs } = state.shownDocs;
	return { shownDocs };
}

/** A session put on screen in its worktree, and what it printed so far counted as seen. */
export function shownNow(state: Pick<AppState, "shownSessions" | "shownDocs" | "unseenSessions">, session: TerminalSession): Pick<AppState, "shownSessions" | "unseenSessions"> & Partial<Pick<AppState, "shownDocs">> {
	return {
		shownSessions: { ...state.shownSessions, [session.worktree]: session.id },
		...chipOverDocs(state, session.worktree),
		unseenSessions: state.unseenSessions.filter(id => id !== session.id),
	};
}

/** The sessions of a worktree, named by its identity, running or exited, in the order they started. */
export function sessionsOf(state: Pick<AppState, "terminals">, worktreeId: string): TerminalSession[] {
	return state.terminals.filter(session => session.worktree === worktreeId);
}

/** How many sessions of a worktree still run. */
export function runningSessionCount(state: Pick<AppState, "terminals">, worktreeId: string): number {
	return sessionsOf(state, worktreeId).filter(session => session.state.kind === "running").length;
}

/**
 * The session whose chip is chosen in a worktree (see `shownChip`). Null when
 * the worktree has no chip, and when the chosen one sleeps.
 */
export function shownSession(state: Pick<AppState, "terminals" | "savedChips" | "settledChips" | "shownSessions">, worktreeId: string): TerminalSession | null {
	const chip = shownChip(state, worktreeId);
	return chip?.kind === "session" ? chip.session : null;
}

/** What the main pane keeps showing after the list was read again: nothing of a repository that left the list. */
export function keptMain(main: MainView | null, repositories: readonly Repository[]): MainView | null {
	return main !== null && (main.repository === null || repositories.some(repository => repository.path === main.repository)) ? main : null;
}

/**
 * The sessions that need the person and can be shown now, the one that has
 * waited longest first: those whose worktree the list has. The title bar's
 * count, the palette, and the shortcut all read these, so the count is what
 * the shortcut can reach.
 */
export function waitingSessions(state: Pick<AppState, "waitingOrder" | "terminals" | "repositories">): readonly string[] {
	return reachable(state, state.waitingOrder);
}

/** The finished sessions not seen yet that can be shown now, the one that finished first first, as for `waitingSessions`. */
export function finishedSessions(state: Pick<AppState, "finishedOrder" | "terminals" | "repositories">): readonly string[] {
	return reachable(state, state.finishedOrder);
}

/** Where the shortcut goes, in order: every session that needs the person, then every finished one. */
export function sessionsToVisit(state: Pick<AppState, "waitingOrder" | "finishedOrder" | "terminals" | "repositories">): readonly string[] {
	return [...waitingSessions(state), ...finishedSessions(state)];
}

/**
 * The working agents that can be shown now, the one that has worked longest
 * first: those whose worktree the list has (issue 561). The title bar's
 * working button, its menu, the palette, and the next-working shortcut all
 * read these, so the count is what the shortcut can reach. Derived from the
 * sessions each time: when each started working comes with the session.
 */
export function workingSessions(state: Pick<AppState, "terminals" | "repositories">): readonly string[] {
	return reachable(state, workingOrder(state.terminals));
}

/** The working agents to show, in the order of `workingSessions`. */
export function workingAgents(state: Pick<AppState, "terminals" | "repositories">): WorkingAgent[] {
	return workingSessions(state).flatMap(id => {
		const session = state.terminals.find(candidate => candidate.id === id);
		const repository = state.repositories.find(candidate => candidate.worktrees.some(worktree => worktree.id === session?.worktree));
		const worktree = repository?.worktrees.find(candidate => candidate.id === session?.worktree);
		return session && repository && worktree ? [{ session, repository: repository.name, branch: worktreeLabel(worktree) }] : [];
	});
}

function reachable(state: Pick<AppState, "terminals" | "repositories">, order: readonly string[]): readonly string[] {
	return order.filter(id => {
		const session = state.terminals.find(candidate => candidate.id === id);
		return session !== undefined && selectionFor(state.repositories, session.worktree) !== null;
	});
}

type Without = Pick<AppState, "terminals" | "shownSessions" | "unseenSessions" | "savedChips" | "settledChips">;

/**
 * Take a session, or a sleeping chip, away, with what points at it. A saved
 * chip never sleeps again once its session is gone. When it was the chosen
 * one of its worktree, the chip after it is chosen, or else the one before
 * it; a sleeping one stays asleep until it is shown and started.
 */
export function withoutSession(state: Without, id: string): Without {
	const session = state.terminals.find(candidate => candidate.id === id);
	const sleeping = state.savedChips.find(candidate => candidate.id === id);
	const worktree = session?.worktree ?? sleeping?.worktree;
	const terminals = withTerminal(state.terminals, id, null);
	const unseenSessions = state.unseenSessions.filter(candidate => candidate !== id);
	const opened = session?.restored === undefined ? undefined : state.savedChips.find(chip => chip.worktree === session.restored!.worktree && chip.index === session.restored!.index);
	const settled = sleeping ?? opened;
	const settledChips = settled === undefined || state.settledChips.includes(settled.id) ? state.settledChips : [...state.settledChips, settled.id];
	const kept = { terminals, unseenSessions, savedChips: state.savedChips, settledChips };
	if (worktree === undefined || state.shownSessions[worktree] !== id) return { ...kept, shownSessions: state.shownSessions };
	const chips = chipsOf(state, worktree);
	const at = chips.findIndex(chip => chipId(chip) === id);
	const next = chips[at + 1] ?? chips[at - 1];
	const shownSessions = { ...state.shownSessions };
	if (next) shownSessions[worktree] = chipId(next);
	else delete shownSessions[worktree];
	return { ...kept, shownSessions };
}

/**
 * Put a session the engine reported in its place, or take it away when
 * `session` is null. A session that changed keeps its place, so chips never
 * move; a new one goes last.
 */
export function withTerminal(terminals: readonly TerminalSession[], id: string, session: TerminalSession | null): readonly TerminalSession[] {
	if (!session) return terminals.filter(candidate => candidate.id !== id);
	const index = terminals.findIndex(candidate => candidate.id === id);
	if (index === -1) return [...terminals, session];
	return terminals.map((candidate, at) => at === index ? session : candidate);
}

/** The removal of the worktree at this registered path in this repository, running or failed, or null. */
export function removalAt(state: Pick<AppState, "removals">, repository: string, path: string): Removal | null {
	return state.removals.find(removal => removal.repository === repository && removal.worktree.path === path) ?? null;
}

/** How Pull and Push behave for a worktree: whether each asks first in its repository, and whether one without a dialog runs there now. */
export function syncOptionsOf(state: Pick<AppState, "preferences" | "operations">, repository: string, worktree: string): SyncOptions {
	const runs = (action: SkippableSync) => state.operations.some(operation => operation.kind === "sync-worktree" && operation.action === action && operation.repository === repository && operation.worktree === worktree);
	return {
		pullAsks: confirmsSync(state.preferences.pull, repository),
		pulling: runs("pull"),
		pushAsks: confirmsSync(state.preferences.push, repository),
		pushing: runs("push"),
	};
}

/** How the removal of the worktree at this registered path stands, the window's own or a phone's, or null when there is none. */
export function removalStatusOf(state: Pick<AppState, "removals" | "phoneRemovals">, repository: string, path: string): RemovalStatus | null {
	const own = removalAt(state, repository, path)?.status;
	if (own !== undefined && own.kind !== "failed") return own;
	const phone = removalOf(state.phoneRemovals, repository, path);
	if (phone === null) return own ?? null;
	return { kind: phone === "removing" ? "running" : "waiting" };
}

/**
 * Whether Timber is removing the worktree at this registered path right now,
 * or a Clean up merged, here or on a phone, has it queued. Its actions are off
 * meanwhile.
 */
export function isBeingRemoved(state: Pick<AppState, "removals" | "phoneRemovals">, repository: string, path: string): boolean {
	const kind = removalStatusOf(state, repository, path)?.kind;
	return kind === "running" || kind === "waiting";
}

/** The default agent a repository names, by its primary checkout, as `defaultAgent` takes it: null for none, undefined while not read. */
export function repositoryPick(state: Pick<AppState, "repositoryAgents">, repository: string): RepositoryPick {
	return state.repositoryAgents === null ? undefined : pickOf(state.repositoryAgents, repository);
}
