import type { FileChange } from "../../shared/file-changes";
import { type GenerateTextResult, type GeneratorChoice, describeChanged, describeGenerateCommand } from "../../shared/generate-text";
import type { Repository } from "../../shared/model";
import { describeLeftOut, describeUncommitted } from "../generate-format";
import type { PullRequestCreationFailure, PullRequestCreationView } from "../pull-request-create-format";
import type { ChangesView } from "../store/state";
import type { SubmissionOutcome } from "../store/submission";

export type Draft =
	| { state: "writing" }
	| { state: "failed"; command: string | null; message: string }
	| { state: "written"; title: string; body: string; note: string };

/** The dialog's heading, labels, and whether its button can publish, for the draft on screen. */
export function pullRequestDialogLook(draft: Draft, failed: Pick<PullRequestCreationFailure, "title"> | null, listed: boolean) {
	const written = draft.state === "written" ? draft : null;
	return {
		written,
		title: written ? "Open this pull request?" : "Writing the pull request",
		failureTitle: failed?.title ?? "The pull request was not opened",
		canSubmit: written !== null && listed && written.title.trim() !== "",
		cancelLabel: draft.state === "failed" ? "Close" : "Cancel",
	};
}

/** The agent that writes, named for the dialog, with its command; "The agent" with none when there is no agent to run. */
export function pullRequestWriter(choice: GeneratorChoice): { name: string; command: string } {
	return choice.ok ? { name: choice.generator.setting.name, command: describeGenerateCommand(choice.generator) } : { name: "The agent", command: "" };
}

/** What the dialog shows once the agent answered. */
export function draftOf(result: GenerateTextResult, by: string): Draft {
	if (result.outcome === "generated" && result.text.kind === "pull-request") {
		const changed = result.changed.length === 0 ? "" : ` While it wrote, ${describeChanged(result.changed)} changed, so it may not fit what is there now.`;
		return { state: "written", title: result.text.title, body: result.text.body, note: `Written by ${by}. Nothing has been published. Cancel leaves the form's title and description as they were.${describeLeftOut(result.leftOut)}${changed}` };
	}
	if (result.outcome === "failed") return { state: "failed", command: result.command, message: result.message };
	return { state: "failed", command: null, message: result.outcome === "refused" ? result.message : "It was stopped." };
}

/** How the submission ends once the store tried to open the pull request. */
export function publishOutcome(shown: PullRequestCreationView | null): SubmissionOutcome {
	if (shown?.failure) return { ok: false, failure: shown.failure.failure };
	if (!shown) return { ok: false, failure: { command: null, diagnostic: "The pull request is already being created, or the worktree left the list. Nothing was run.", output: null } };
	return { ok: true, toast: shown.toast ?? `Pull request #${shown.reported?.number ?? ""} was already open` };
}

/** The note about uncommitted files, while the Changes view shows them for this worktree. */
export function uncommittedNote(changes: Pick<ChangesView, "worktree" | "compared" | "files"> | null, worktree: string): string | null {
	if (changes?.worktree !== worktree || changes.compared !== "uncommitted") return null;
	return describeUncommitted(new Set((changes.files ?? []).map((file: FileChange) => file.path)).size);
}

/** Whether the worktree is still in the list. */
export function worktreeListed(repositories: readonly Repository[], repository: string, worktree: string): boolean {
	return repositories.find(candidate => candidate.path === repository)?.worktrees.some(candidate => candidate.id === worktree) === true;
}
