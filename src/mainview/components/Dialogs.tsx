import { useAppState } from "../store/react";
import { type DialogRequest, SETTINGS_SECTIONS, timberReady } from "../store/state";
import type { Repository } from "../../shared/model";
import { ApproveBotDialog } from "./ApproveBotDialog";
import { ApproveChopDialog } from "./ApproveChopDialog";
import { NewBotDialog } from "./NewBotDialog";
import { RunWatchJobDialog } from "./RunWatchJobDialog";
import { SlackCallersDialog } from "./SlackCallersDialog";
import { SlackConnectDialog } from "./SlackConnectDialog";
import { CheckOutPullRequestDialog } from "./CheckOutPullRequestDialog";
import { CleanUpMergedDialog } from "./CleanUpMergedDialog";
import { PickedWorktreesDialog } from "./PickedWorktreesDialog";
import { CleanUpMergedGroupDialog } from "./CleanUpMergedGroupDialog";
import { ArenaCompareDialog } from "./ArenaCompareDialog";
import { CommandPalette } from "./CommandPalette";
import { RunChopDialog } from "./RunChopDialog";
import { QuickOpenDialog } from "./QuickOpenDialog";
import { ReplaceAllDialog } from "./ReplaceAllDialog";
import { SearchFilesDialog } from "./SearchFilesDialog";
import { DeleteBackupDialog, RemoveLeftoverDialog, RestoreBackupDialog } from "./BackupDialogs";
import { ContainerActionDialog } from "./ContainerActionDialog";
import { ConflictDialog } from "./ConflictDialog";
import { DiscardFilesDialog } from "./DiscardFilesDialog";
import { StashActionDialog } from "./StashActionDialog";
import { DeleteBranchDialog } from "./DeleteBranchDialog";
import { StashFilesDialog } from "./StashFilesDialog";
import { DoneDialog } from "./DoneDialog";
import { GeneratePullRequestDialog } from "./GeneratePullRequestDialog";
import { NewWorktreeDialog } from "./NewWorktreeDialog";
import { PortAddressDialog } from "./PortAddressDialog";
import { OpenReviewLinkDialog } from "./OpenReviewLinkDialog";
import { MergeDialog } from "./MergeDialog";
import { RebaseDialog } from "./RebaseDialog";
import { AdoptWorktreeDialog } from "./AdoptWorktreeDialog";
import { RunSetupDialog } from "./RunSetupDialog";
import { StartWorkflowDialog } from "./StartWorkflowDialog";
import { SendReviewDialog } from "./ReviewNotes";
import { SetBaseDialog } from "./SetBaseDialog";
import { SendPromptDialog } from "./SendPromptDialog";
import { ConnectPhoneDialog } from "./ConnectPhoneDialog";
import { SettingsDialog } from "./SettingsDialog";
import { SidebarIconDialog } from "./SidebarIconDialog";
import { HeaderColorDialog } from "./HeaderColorDialog";
import { SetTagDialog } from "./TagField";
import { DispatchDialog } from "./DispatchDialog";
import { PlanDialog } from "./PlanDialog";
import { PickOrchestratorDialog } from "./PickOrchestratorDialog";
import { SwitchOrchestratorDialog } from "./SwitchOrchestratorDialog";
import { StartWorkDialog } from "./StartWorkDialog";
import { NewIssueDialog } from "./NewIssueDialog";
import { SetupWizardDialog } from "./SetupWizardDialog";
import { SyncActionDialog } from "./SyncActionDialog";
import { UnsavedFileDialog } from "./UnsavedFileDialog";

/** A dialog that runs in a repository's folder, so the repository has to be listed and there. */
const REPOSITORY_DIALOG_KINDS = ["new-worktree", "restore-backup", "delete-backup", "remove-leftover", "arena-compare", "new-bot", "run-watch-job", "slack-connect", "slack-callers", "check-out-pull-request", "start-work", "dispatch-issues", "plan-orchestrator", "pick-orchestrator", "switch-orchestrator", "new-issue", "set-up-timber", "container-action"] as const satisfies readonly DialogRequest["kind"][];

type RepositoryDialogRequest = Extract<DialogRequest, { kind: (typeof REPOSITORY_DIALOG_KINDS)[number] }>;

const REPOSITORY_DIALOGS: ReadonlySet<DialogRequest["kind"]> = new Set(REPOSITORY_DIALOG_KINDS);

export function needsRepository(dialog: DialogRequest): dialog is RepositoryDialogRequest {
	return REPOSITORY_DIALOGS.has(dialog.kind);
}

/** New worktree, keyed per mode, filled-in branch, and picked workflow, so another request starts from nothing. */
function newWorktreeDialog(dialog: Extract<DialogRequest, { kind: "new-worktree" }>, repository: Repository) {
	const { mode = "new", selector, workflow, note } = dialog;
	const key = [repository.path, mode, ...(selector === undefined ? [] : [selector]), ...(workflow === undefined ? [] : [`workflow ${workflow}`])].join("\n");
	return <NewWorktreeDialog key={key} repository={repository} initialMode={mode} {...(selector === undefined ? {} : { selector })} {...(workflow === undefined ? {} : { workflow })} {...(note === undefined ? {} : { note })} />;
}

type BotDialogRequest = Extract<RepositoryDialogRequest, { kind: "new-bot" | "run-watch-job" | "slack-connect" | "slack-callers" }>;

const isBotDialog = (dialog: RepositoryDialogRequest): dialog is BotDialogRequest =>
	dialog.kind === "new-bot" || dialog.kind === "run-watch-job" || dialog.kind === "slack-connect" || dialog.kind === "slack-callers";

/** A dialog about a repository's bots. */
function botDialog(dialog: BotDialogRequest, repository: Repository) {
	switch (dialog.kind) {
		case "run-watch-job":
			// The job's command runs in the repository's folder, so the repository has to be listed and there.
			return <RunWatchJobDialog key={`${repository.path}\n${dialog.bot}\n${dialog.job}`} request={dialog} />;
		case "new-bot":
			// Timber writes the file in the repository's folder, so the repository has to be listed and there.
			return <NewBotDialog key={repository.path} repository={repository.path} />;
		case "slack-connect":
			// The bot is found in the repository's list, so the repository has to be listed and there. A key per bot, so another starts from nothing.
			return <SlackConnectDialog key={`${repository.path}\n${dialog.bot}`} repository={repository.path} bot={dialog.bot} />;
		case "slack-callers":
			// The bot file is written in the repository's folder, so the repository has to be listed and there. A key per bot.
			return <SlackCallersDialog key={`${repository.path}\n${dialog.bot}`} repository={repository.path} bot={dialog.bot} />;
	}
}

/** A dialog shown only once its repository is listed and there. */
export function repositoryDialog(dialog: RepositoryDialogRequest, repository: Repository) {
	if (isBotDialog(dialog)) return botDialog(dialog, repository);
	switch (dialog.kind) {
		case "new-worktree":
			// Timber runs in the repository's folder, so the repository has to be listed and there.
			return newWorktreeDialog(dialog, repository);
		case "restore-backup":
		case "delete-backup": {
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per backup, so another one starts from nothing.
			const key = `${dialog.repository}\n${dialog.backup.id}`;
			return dialog.kind === "restore-backup" ? <RestoreBackupDialog key={key} request={dialog} /> : <DeleteBackupDialog key={key} request={dialog} />;
		}
		case "remove-leftover":
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per entry, so another one starts from nothing.
			return <RemoveLeftoverDialog key={`${dialog.repository}\n${dialog.name}`} request={dialog} />;
		case "arena-compare":
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per arena, so another starts from nothing.
			return <ArenaCompareDialog key={`${repository.path}\n${dialog.arena}`} request={dialog} />;
		case "check-out-pull-request":
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per issue, so another starts from nothing.
			return <CheckOutPullRequestDialog key={`${dialog.repository}\n${dialog.issue.url}`} request={dialog} />;
		case "start-work":
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per issue, so another starts from nothing.
			return <StartWorkDialog key={`${dialog.repository}\n${dialog.issue.url}`} request={dialog} repository={repository} />;
		case "dispatch-issues":
			// Timber runs in the repository's folder, so the repository has to be listed and there.
			return <DispatchDialog key={repository.path} repository={repository} again={dialog.again} />;
		case "plan-orchestrator":
			// The orchestrator runs in the repository's folder, so the repository has to be listed and there.
			return <PlanDialog key={repository.path} repository={repository} />;
		case "pick-orchestrator":
			return <PickOrchestratorDialog key={`${repository.path}\n${dialog.chat ?? ""}`} repository={repository} chat={dialog.chat} />;
		case "switch-orchestrator":
			return <SwitchOrchestratorDialog key={repository.path} repository={repository} />;
		case "new-issue":
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per tracker, so another starts from nothing.
			return <NewIssueDialog key={`${dialog.repository}\n${dialog.tracker}`} request={dialog} repository={repository} />;
		case "set-up-timber":
			// Timber reads and saves the repository's settings in its folder, so it has to be listed and there.
			return <SetupWizardDialog key={[repository.path, dialog.scope].join("\n")} repository={repository} initialScope={dialog.scope} />;
		case "container-action":
			// It acts on what the repository's read lists. A key per action and target, so another one starts from nothing.
			return <ContainerActionDialog key={JSON.stringify(dialog)} request={dialog} />;
	}
}

/** One of the dialogs about a worktree. */
const WORKTREE_DIALOG_KINDS = ["adopt-worktree", "done-worktree", "run-setup", "start-workflow", "rebase-worktree", "merge-worktree", "sync-action", "generate-pull-request", "set-base", "set-tag", "unsaved-file", "discard-files", "stash-files", "stash-action", "conflict-action", "send-review", "send-decisions", "send-rebase-conflicts", "send-prompt"] as const satisfies readonly DialogRequest["kind"][];

type WorktreeDialogRequest = Extract<DialogRequest, { kind: (typeof WORKTREE_DIALOG_KINDS)[number] }>;

const WORKTREE_DIALOGS: ReadonlySet<DialogRequest["kind"]> = new Set(WORKTREE_DIALOG_KINDS);

export function aboutWorktree(dialog: DialogRequest): dialog is WorktreeDialogRequest {
	return WORKTREE_DIALOGS.has(dialog.kind);
}

export function worktreeDialog(dialog: WorktreeDialogRequest) {
	switch (dialog.kind) {
		case "done-worktree":
			// A key per worktree, so a dialog for another one starts from nothing.
			return <DoneDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "adopt-worktree":
			// A key per worktree, so a dialog for another one starts from nothing.
			return <AdoptWorktreeDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "run-setup":
			// A key per worktree, so a dialog for another one starts from nothing.
			return <RunSetupDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "start-workflow":
			// A key per worktree, so a dialog for another one starts from nothing.
			return <StartWorkflowDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "rebase-worktree":
			return <RebaseDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "merge-worktree":
			return <MergeDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "sync-action":
			return <SyncActionDialog key={`${dialog.action}\n${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "generate-pull-request":
			return <GeneratePullRequestDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "set-base":
			return <SetBaseDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "set-tag":
			// A key per worktree, so another one starts from nothing. It closes itself when the worktree leaves the list.
			return <SetTagDialog key={`${dialog.repository}\n${dialog.worktree}`} repository={dialog.repository} worktree={dialog.worktree} />;
		case "unsaved-file":
			// A key per file tab and step, so another question starts from nothing.
			return <UnsavedFileDialog key={`${dialog.file}\n${JSON.stringify(dialog.then)}`} file={dialog.file} then={dialog.then} />;
		case "discard-files":
			// A key per worktree and files, so another discard starts from nothing.
			return <DiscardFilesDialog key={`${dialog.worktree}\n${JSON.stringify(dialog.files)}`} request={dialog} />;
		case "stash-files":
			return <StashFilesDialog key={`${dialog.worktree}\n${JSON.stringify(dialog.files)}`} request={dialog} />;
		case "stash-action":
			// A key per worktree, action, and stash, so another one starts from nothing.
			return <StashActionDialog key={`${dialog.action}\n${dialog.worktree}\n${dialog.stash.index} ${dialog.stash.hash}`} request={dialog} />;
		case "conflict-action":
			// A key per worktree and action, so another question starts from nothing.
			return <ConflictDialog key={`${dialog.worktree}\n${JSON.stringify(dialog.sheet.action)}`} sheet={dialog.sheet} />;
		case "send-review":
			// A key per worktree, so another review starts from nothing.
			return <SendReviewDialog key={dialog.worktree} worktree={dialog.worktree} />;
		case "send-decisions":
			// The same dialog, for the decisions on a branch's review (issue 662); the notes stay.
			return <SendReviewDialog key={`decisions ${dialog.worktree}`} worktree={dialog.worktree} source="decisions" />;
		case "send-rebase-conflicts":
			// The same dialog, for a paused rebase's conflicts, sent only once Timber backed the worktree up (issue 779).
			return <SendReviewDialog key={`rebase ${dialog.worktree}`} worktree={dialog.worktree} source="rebase" rebase={dialog} />;
		case "send-prompt":
			// A key per chop and worktree, so another prompt starts from nothing.
			return <SendPromptDialog key={`${dialog.worktree}\n${dialog.chop}`} request={dialog} />;
	}
}

/** The dialogs about neither one worktree nor a repository that has to be there. */
export function otherDialog(dialog: Exclude<DialogRequest, RepositoryDialogRequest | WorktreeDialogRequest | { kind: "picked-worktrees" | "connect-phone" | "delete-branch" }>) {
	switch (dialog.kind) {
		case "clean-up-merged":
			// It closes itself when the repository is not listed or not there, so the request never lingers unseen.
			return <CleanUpMergedDialog key={dialog.repository} request={dialog} />;
		case "clean-up-merged-group":
			// It closes itself when the group is not known or none of its repositories has a merged worktree.
			return <CleanUpMergedGroupDialog key={`group:${dialog.group}`} request={dialog} />;
		case "palette":
			return <CommandPalette />;
		case "open-review-link":
			// A key per link handed over, so a link clicked while the dialog shows starts it afresh.
			return <OpenReviewLinkDialog key={dialog.link ?? ""} request={dialog} />;
		case "sidebar-icon":
			// A key per repository or group, so another one starts from nothing. It closes itself when that leaves the list.
			return <SidebarIconDialog key={JSON.stringify(dialog.target)} target={dialog.target} />;
		case "header-color":
			// A key per repository or group, so another one starts from nothing. It closes itself when that leaves the list.
			return <HeaderColorDialog key={JSON.stringify(dialog.target)} target={dialog.target} />;
		case "port-address":
			// A key per repository, so another one starts from nothing. It closes itself when that leaves the list.
			return <PortAddressDialog key={dialog.repository} request={dialog} />;
		case "run-chop":
			return <RunChopDialog />;
		case "quick-open":
			// A key per worktree and choice, so quick open for another one, or another link, lists its files anew.
			return <QuickOpenDialog key={JSON.stringify([dialog.worktree, dialog.choice])} worktree={dialog.worktree} choice={dialog.choice} />;
		case "replace-all":
			return <ReplaceAllDialog key={dialog.worktree} worktree={dialog.worktree} />;
		case "search-files":
			// A key per worktree, so the box for another one starts from nothing.
			return <SearchFilesDialog key={dialog.worktree} worktree={dialog.worktree} start={dialog} />;
		case "settings":
			// A key per section asked for, so asking for another one while Settings is open opens it there.
			return <SettingsDialog key={`${dialog.section ?? ""}\n${dialog.repository ?? ""}\n${dialog.group ?? ""}`} initialSection={dialog.section ?? SETTINGS_SECTIONS[0]} />;
		case "approve-chop":
			// A key per chop text, so a changed text is a new question.
			return <ApproveChopDialog key={`${dialog.repository}\n${dialog.chop.name}\n${dialog.chop.text}`} request={dialog} />;
		case "approve-bot":
			// A key per pair of digests, so a changed file is a new question.
			return <ApproveBotDialog key={`${dialog.repository}\n${dialog.bot.name}\n${dialog.bot.digest}\n${dialog.bot.workflowDigest}`} request={dialog} />;
	}
}

/** The dialog for a request, or null while its repository is not listed or not there. */
export function dialogFor(dialog: DialogRequest, repositories: readonly Repository[]) {
	if (aboutWorktree(dialog)) return worktreeDialog(dialog);
	// The confirm for picked worktrees (issue 849) closes itself when the repository is not listed or none of the worktrees is left.
	if (dialog.kind === "picked-worktrees") return <PickedWorktreesDialog key={`${dialog.action}\n${dialog.paths.join("\n")}`} request={dialog} />;
	if (dialog.kind === "connect-phone") return <ConnectPhoneDialog key={dialog.device ?? "phone"} request={dialog} />;
	// It names its repository and branch itself. A key per branch, so another one starts from nothing.
	if (dialog.kind === "delete-branch") return <DeleteBranchDialog key={`${dialog.repository}\n${dialog.branch}`} request={dialog} />;
	if (!needsRepository(dialog)) return otherDialog(dialog);
	const repository = repositories.find(candidate => candidate.path === dialog.repository && candidate.available);
	return repository ? repositoryDialog(dialog, repository) : null;
}

/**
 * The dialog the store says is open (`state.dialog`), over the window. One
 * at a time. None is shown until Timber is ready: most of them run Timber,
 * and Settings opens from the sidebar, which shows only then.
 */
export function Dialogs() {
	const state = useAppState();
	// A New worktree dialog put aside for a login (issue 348) stays drawn, closed, in the same place, so nothing typed in it is lost.
	const dialog = state.dialog ?? state.signInWait?.dialog ?? null;
	if (!dialog) return null;
	// Settings opens without a usable Timber too, from the notice, so another Timber can be chosen there.
	// Connect a phone opens from Settings, so it is shown where Settings is.
	if (!timberReady(state) && dialog.kind !== "settings" && dialog.kind !== "connect-phone") return null;
	return dialogFor(dialog, state.repositories);
}
