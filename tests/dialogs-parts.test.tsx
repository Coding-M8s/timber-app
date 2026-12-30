import { describe, expect, test } from "bun:test";
import type { ElementType, ReactElement } from "react";
import { ContainerActionDialog } from "../src/mainview/components/ContainerActionDialog";
import { ApproveBotDialog } from "../src/mainview/components/ApproveBotDialog";
import { ApproveChopDialog } from "../src/mainview/components/ApproveChopDialog";
import { ArenaCompareDialog } from "../src/mainview/components/ArenaCompareDialog";
import { DeleteBackupDialog, RemoveLeftoverDialog, RestoreBackupDialog } from "../src/mainview/components/BackupDialogs";
import { CheckOutPullRequestDialog } from "../src/mainview/components/CheckOutPullRequestDialog";
import { CleanUpMergedDialog } from "../src/mainview/components/CleanUpMergedDialog";
import { CommandPalette } from "../src/mainview/components/CommandPalette";
import { dialogFor } from "../src/mainview/components/Dialogs";
import { ConflictDialog } from "../src/mainview/components/ConflictDialog";
import { DiscardFilesDialog } from "../src/mainview/components/DiscardFilesDialog";
import { DoneDialog } from "../src/mainview/components/DoneDialog";
import { GeneratePullRequestDialog } from "../src/mainview/components/GeneratePullRequestDialog";
import { NewBotDialog } from "../src/mainview/components/NewBotDialog";
import { NewWorktreeDialog } from "../src/mainview/components/NewWorktreeDialog";
import { RebaseDialog } from "../src/mainview/components/RebaseDialog";
import { SendReviewDialog } from "../src/mainview/components/ReviewNotes";
import { RunChopDialog } from "../src/mainview/components/RunChopDialog";
import { SendPromptDialog } from "../src/mainview/components/SendPromptDialog";
import { SetBaseDialog } from "../src/mainview/components/SetBaseDialog";
import { SettingsDialog } from "../src/mainview/components/SettingsDialog";
import { SetupWizardDialog } from "../src/mainview/components/SetupWizardDialog";
import { SidebarIconDialog } from "../src/mainview/components/SidebarIconDialog";
import { StartWorkDialog } from "../src/mainview/components/StartWorkDialog";
import { NewIssueDialog } from "../src/mainview/components/NewIssueDialog";
import { SyncActionDialog } from "../src/mainview/components/SyncActionDialog";
import { SetTagDialog } from "../src/mainview/components/TagField";
import { UnsavedFileDialog } from "../src/mainview/components/UnsavedFileDialog";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { type DialogRequest, SETTINGS_SECTIONS } from "../src/mainview/store/state";

const REPOSITORY = sampleRepositories[0]!;
const R = REPOSITORY.path;
const shown = (dialog: unknown, repositories = sampleRepositories) => dialogFor(dialog as DialogRequest, repositories) as ReactElement | null;

describe("the dialog for a request", () => {
	test("each dialog about a worktree, keyed so another one starts from nothing", () => {
		const cases: [unknown, ElementType, string][] = [
			[{ kind: "done-worktree", repository: R, worktree: "w" }, DoneDialog, `${R}\nw`],
			[{ kind: "rebase-worktree", repository: R, worktree: "w" }, RebaseDialog, `${R}\nw`],
			[{ kind: "sync-action", action: "pull", repository: R, worktree: "w" }, SyncActionDialog, `pull\n${R}\nw`],
			[{ kind: "generate-pull-request", repository: R, worktree: "w" }, GeneratePullRequestDialog, `${R}\nw`],
			[{ kind: "set-base", repository: R, worktree: "w" }, SetBaseDialog, `${R}\nw`],
			[{ kind: "set-tag", repository: R, worktree: "w" }, SetTagDialog, `${R}\nw`],
			[{ kind: "unsaved-file", file: "doc-1", then: { kind: "close" } }, UnsavedFileDialog, `doc-1\n{"kind":"close"}`],
			[{ kind: "discard-files", repository: R, worktree: "w", files: [] }, DiscardFilesDialog, "w\n[]"],
			[{ kind: "conflict-action", repository: R, worktree: "w", sheet: { action: null } }, ConflictDialog, "w\nnull"],
			[{ kind: "send-review", worktree: "w" }, SendReviewDialog, "w"],
			[{ kind: "send-prompt", worktree: "w", chop: "c" }, SendPromptDialog, "w\nc"],
		];
		for (const [request, type, key] of cases) {
			const element = shown(request);
			expect(element?.type).toBe(type);
			expect(element?.key).toBe(key);
		}
		expect(shown({ kind: "set-tag", repository: R, worktree: "w" })?.props).toEqual({ repository: R, worktree: "w" });
	});

	test("the dialogs about neither", () => {
		const cases: [unknown, ElementType, string | null][] = [
			[{ kind: "clean-up-merged", repository: R }, CleanUpMergedDialog, R],
			[{ kind: "palette" }, CommandPalette, null],
			[{ kind: "sidebar-icon", target: { kind: "group", name: "g" } }, SidebarIconDialog, JSON.stringify({ kind: "group", name: "g" })],
			[{ kind: "run-chop" }, RunChopDialog, null],
			[{ kind: "settings" }, SettingsDialog, "\n\n"],
			[{ kind: "settings", section: "repository", repository: R, group: "tracking" }, SettingsDialog, `repository\n${R}\ntracking`],
			[{ kind: "approve-chop", repository: R, worktree: "w", chop: { name: "n", text: "t" }, path: "p" }, ApproveChopDialog, `${R}\nn\nt`],
			[{ kind: "approve-bot", repository: R, bot: { name: "b", digest: "d", workflowDigest: "e" } }, ApproveBotDialog, `${R}\nb\nd\ne`],
		];
		for (const [request, type, key] of cases) {
			const element = shown(request);
			expect(element?.type).toBe(type);
			expect(element?.key).toBe(key);
		}
		expect((shown({ kind: "settings" })?.props as { initialSection: string }).initialSection).toBe(SETTINGS_SECTIONS[0]);
	});

	test("each dialog that runs in a repository's folder, once it is listed and there", () => {
		const cases: [unknown, ElementType, string][] = [
			[{ kind: "new-worktree", repository: R }, NewWorktreeDialog, `${R}\nnew`],
			[{ kind: "new-worktree", repository: R, mode: "arena" }, NewWorktreeDialog, `${R}\narena`],
			[{ kind: "new-worktree", repository: R, mode: "existing", selector: "feat/x" }, NewWorktreeDialog, `${R}\nexisting\nfeat/x`],
			[{ kind: "new-worktree", repository: R, workflow: "review" }, NewWorktreeDialog, `${R}\nnew\nworkflow review`],
			[{ kind: "restore-backup", repository: R, backup: { id: "b1" } }, RestoreBackupDialog, `${R}\nb1`],
			[{ kind: "delete-backup", repository: R, backup: { id: "b1" } }, DeleteBackupDialog, `${R}\nb1`],
			[{ kind: "remove-leftover", repository: R, name: ".incomplete-x", reason: "r" }, RemoveLeftoverDialog, `${R}\n.incomplete-x`],
			[{ kind: "arena-compare", repository: R, arena: "a" }, ArenaCompareDialog, `${R}\na`],
			[{ kind: "new-bot", repository: R }, NewBotDialog, R],
			[{ kind: "check-out-pull-request", repository: R, issue: { url: "u" } }, CheckOutPullRequestDialog, `${R}\nu`],
			[{ kind: "start-work", repository: R, issue: { url: "u" } }, StartWorkDialog, `${R}\nu`],
			[{ kind: "new-issue", repository: R, tracker: "jira" }, NewIssueDialog, `${R}\njira`],
			[{ kind: "container-action", repository: R, action: "stop", target: { kind: "unlinked" } }, ContainerActionDialog, JSON.stringify({ kind: "container-action", repository: R, action: "stop", target: { kind: "unlinked" } })],
			[{ kind: "set-up-timber", repository: R }, SetupWizardDialog, `${R}\n`],
			[{ kind: "set-up-timber", repository: R, scope: "machine" }, SetupWizardDialog, `${R}\nmachine`],
		];
		for (const [request, type, key] of cases) {
			const element = shown(request);
			expect(element?.type).toBe(type);
			expect(element?.key).toBe(key);
			expect(shown(request, [])).toBeNull();
			expect(shown(request, [{ ...REPOSITORY, available: false }])).toBeNull();
		}
		expect(shown({ kind: "new-worktree", repository: R, mode: "existing" })?.props).toEqual({ repository: REPOSITORY, initialMode: "existing" });
		expect(shown({ kind: "set-up-timber", repository: R, scope: "machine" })?.props).toEqual({ repository: REPOSITORY, initialScope: "machine" });
	});
});
