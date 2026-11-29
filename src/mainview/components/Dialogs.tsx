import { useAppState } from "../store/react";
import { SETTINGS_SECTIONS, timberReady } from "../store/state";
import { ApproveBotDialog } from "./ApproveBotDialog";
import { ApproveChopDialog } from "./ApproveChopDialog";
import { NewBotDialog } from "./NewBotDialog";
import { CheckOutPullRequestDialog } from "./CheckOutPullRequestDialog";
import { CleanUpMergedDialog } from "./CleanUpMergedDialog";
import { ArenaCompareDialog } from "./ArenaCompareDialog";
import { CommandPalette } from "./CommandPalette";
import { RunChopDialog } from "./RunChopDialog";
import { DeleteBackupDialog, RestoreBackupDialog } from "./BackupDialogs";
import { DiscardFilesDialog } from "./DiscardFilesDialog";
import { DoneDialog } from "./DoneDialog";
import { GeneratePullRequestDialog } from "./GeneratePullRequestDialog";
import { NewWorktreeDialog } from "./NewWorktreeDialog";
import { RebaseDialog } from "./RebaseDialog";
import { SendReviewDialog } from "./ReviewNotes";
import { SetBaseDialog } from "./SetBaseDialog";
import { SendPromptDialog } from "./SendPromptDialog";
import { SettingsDialog } from "./SettingsDialog";
import { SidebarIconDialog } from "./SidebarIconDialog";
import { SetTagDialog } from "./TagField";
import { StartWorkDialog } from "./StartWorkDialog";
import { SetupWizardDialog } from "./SetupWizardDialog";
import { SyncActionDialog } from "./SyncActionDialog";
import { UnsavedFileDialog } from "./UnsavedFileDialog";

/**
 * The dialog the store says is open (`state.dialog`), over the window. One
 * at a time. None is shown until Timber is ready: most of them run Timber,
 * and Settings opens from the sidebar, which shows only then.
 */
export function Dialogs() {
	const state = useAppState();
	const { dialog } = state;
	if (!dialog) return null;
	// Settings opens without a usable Timber too, from the notice, so another Timber can be chosen there.
	if (!timberReady(state) && dialog.kind !== "settings") return null;
	switch (dialog.kind) {
		case "new-worktree": {
			// Timber runs in the repository's folder, so the repository has to be listed and there.
			const repository = state.repositories.find(candidate => candidate.path === dialog.repository && candidate.available);
			return repository ? <NewWorktreeDialog key={`${repository.path}\n${dialog.mode ?? "new"}`} repository={repository} initialMode={dialog.mode ?? "new"} /> : null;
		}
		case "done-worktree":
			// A key per worktree, so a dialog for another one starts from nothing.
			return <DoneDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "rebase-worktree":
			return <RebaseDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "sync-action":
			return <SyncActionDialog key={`${dialog.action}\n${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "generate-pull-request":
			return <GeneratePullRequestDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "set-base":
			return <SetBaseDialog key={`${dialog.repository}\n${dialog.worktree}`} request={dialog} />;
		case "clean-up-merged":
			// It closes itself when the repository is not listed or not there, so the request never lingers unseen.
			return <CleanUpMergedDialog key={dialog.repository} request={dialog} />;
		case "palette":
			return <CommandPalette />;
		case "sidebar-icon":
			// A key per repository or group, so another one starts from nothing. It closes itself when that leaves the list.
			return <SidebarIconDialog key={JSON.stringify(dialog.target)} target={dialog.target} />;
		case "set-tag":
			// A key per worktree, so another one starts from nothing. It closes itself when the worktree leaves the list.
			return <SetTagDialog key={`${dialog.repository}\n${dialog.worktree}`} repository={dialog.repository} worktree={dialog.worktree} />;
		case "run-chop":
			return <RunChopDialog />;
		case "restore-backup":
		case "delete-backup": {
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per backup, so another one starts from nothing.
			const repository = state.repositories.find(candidate => candidate.path === dialog.repository && candidate.available);
			if (!repository) return null;
			const key = `${dialog.repository}\n${dialog.backup.id}`;
			return dialog.kind === "restore-backup" ? <RestoreBackupDialog key={key} request={dialog} /> : <DeleteBackupDialog key={key} request={dialog} />;
		}
		case "settings":
			// A key per section asked for, so asking for another one while Settings is open opens it there.
			return <SettingsDialog key={`${dialog.section ?? ""}\n${dialog.repository ?? ""}\n${dialog.group ?? ""}`} initialSection={dialog.section ?? SETTINGS_SECTIONS[0]} />;
		case "unsaved-file":
			// A key per worktree and step, so another question starts from nothing.
			return <UnsavedFileDialog key={`${dialog.worktree}\n${JSON.stringify(dialog.then)}`} worktree={dialog.worktree} then={dialog.then} />;
		case "discard-files":
			// A key per worktree and files, so another discard starts from nothing.
			return <DiscardFilesDialog key={`${dialog.worktree}\n${JSON.stringify(dialog.files)}`} request={dialog} />;
		case "send-review":
			// A key per worktree, so another review starts from nothing.
			return <SendReviewDialog key={dialog.worktree} worktree={dialog.worktree} />;
		case "arena-compare": {
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per arena, so another starts from nothing.
			const repository = state.repositories.find(candidate => candidate.path === dialog.repository && candidate.available);
			if (!repository) return null;
			return <ArenaCompareDialog key={`${repository.path}\n${dialog.arena}`} request={dialog} />;
		}
		case "approve-chop":
			// A key per chop text, so a changed text is a new question.
			return <ApproveChopDialog key={`${dialog.repository}\n${dialog.chop.name}\n${dialog.chop.text}`} request={dialog} />;
		case "new-bot": {
			// Timber writes the file in the repository's folder, so the repository has to be listed and there.
			const repository = state.repositories.find(candidate => candidate.path === dialog.repository && candidate.available);
			return repository ? <NewBotDialog key={repository.path} repository={repository.path} /> : null;
		}
		case "approve-bot":
			// A key per pair of digests, so a changed file is a new question.
			return <ApproveBotDialog key={`${dialog.repository}\n${dialog.bot.name}\n${dialog.bot.digest}\n${dialog.bot.workflowDigest}`} request={dialog} />;
		case "send-prompt":
			// A key per chop and worktree, so another prompt starts from nothing.
			return <SendPromptDialog key={`${dialog.worktree}\n${dialog.chop}`} request={dialog} />;
		case "check-out-pull-request": {
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per issue, so another starts from nothing.
			const repository = state.repositories.find(candidate => candidate.path === dialog.repository && candidate.available);
			return repository ? <CheckOutPullRequestDialog key={`${dialog.repository}\n${dialog.issue.url}`} request={dialog} /> : null;
		}
		case "start-work": {
			// Timber runs in the repository's folder, so the repository has to be listed and there. A key per issue, so another starts from nothing.
			const repository = state.repositories.find(candidate => candidate.path === dialog.repository && candidate.available);
			return repository ? <StartWorkDialog key={`${dialog.repository}\n${dialog.issue.url}`} request={dialog} repository={repository} /> : null;
		}
		case "set-up-timber": {
			// Timber reads and saves the repository's settings in its folder, so it has to be listed and there.
			const repository = state.repositories.find(candidate => candidate.path === dialog.repository && candidate.available);
			return repository ? <SetupWizardDialog key={repository.path} repository={repository} /> : null;
		}
	}
}
