import { commitBlocker } from "../../shared/commit-staged";
import type { FileChange } from "../../shared/file-changes";
import type { GeneratorChoice } from "../../shared/generate-text";
import type { Repository, Worktree } from "../../shared/model";
import { COMMITTING, commitStateOf } from "../commit-format";
import { commitBlockerOf, describeGenerated, describeGenerating, generatorOf, pullRequestBlockerOf } from "../generate-format";
import { type SyncControl, describeSyncControls } from "../sync-action-format";
import { type AppState, type ChangesView, type CommitRun, type GenerationRun, syncOptionsOf, writesWait } from "../store/state";

/**
 * What the commit box shows for one worktree, worked out from the state
 * alone. Pure, so its choices can be tested without a window.
 */
export interface CommitBoxLook {
	message: string;
	/** Why Commit cannot commit, or null when it can. */
	blocker: string | null;
	running: boolean;
	disabled: boolean;
	committed: CommitRun["committed"];
	problem: CommitRun["problem"];
	generator: GeneratorChoice;
	generation: GenerationRun | undefined;
	generateBlocker: string | null;
	pullBlocker: string | null;
	/** The line beside Commit. */
	note: string;
	/** The row's Push, offered after a commit when the row offers one. */
	push: SyncControl | undefined;
}

/** The line beside Commit: the commit that runs, the agent that writes, or why Commit waits. */
export function commitNote(running: boolean, generation: GenerationRun | undefined, blocker: string | null): string {
	if (running) return COMMITTING;
	if (generation?.running) return describeGenerating(generation.by, "commit");
	return blocker ?? (generation?.filled ? describeGenerated(generation) : "");
}

export function commitBoxLook(state: AppState, repository: Repository, worktree: Worktree, view: ChangesView & { files: readonly FileChange[] }): CommitBoxLook {
	const message = state.commitMessages[worktree.id] ?? "";
	const blocker = commitBlocker(commitStateOf(view, message));
	const run = state.commitRuns[worktree.id];
	const running = run?.running === true;
	const committed = run?.committed ?? null;
	const generator = generatorOf(state);
	const generations = state.generations[worktree.id];
	const generation = generations?.commit;
	return {
		message,
		blocker,
		running,
		disabled: blocker !== null || writesWait(state, view),
		committed,
		problem: run?.problem ?? null,
		generator,
		generation,
		generateBlocker: commitBlockerOf(generator, commitStateOf(view, ""), running),
		pullBlocker: pullRequestBlockerOf(generator, worktree, state.pullRequests[repository.path], state.pullRequestForms[worktree.id], generations?.["pull-request"]?.running),
		note: commitNote(running, generation, blocker),
		push: committed === null ? undefined : describeSyncControls(worktree, syncOptionsOf(state, repository.path, worktree.path)).find(control => control.action === "push"),
	};
}
