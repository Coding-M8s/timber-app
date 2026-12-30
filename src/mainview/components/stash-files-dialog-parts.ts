import type { FileChange, FileChangeTarget } from "../../shared/file-changes";
import { sameFileChange } from "../../shared/file-changes";
import { describeGitCommand } from "../../shared/index-writes";
import { LAST_COMMIT, filesToStash, planStash, stagedAndUnstaged, stashLine, type StashResult, whyNoStash } from "../../shared/stash-files";
import { countFiles } from "../changes-selection";
import type { AppState, ChangesView } from "../store/state";
import type { SubmissionOutcome } from "../store/submission";
import { unsavedAmong } from "./discard-files-dialog-parts";

/** What the dialog reads of the Changes view. */
type ListedChanges = Pick<ChangesView, "worktree" | "compared" | "files" | "hasCommit">;

/** Said when the list no longer has the files the dialog was asked about. */
export const STASH_LIST_CHANGED = "The list of changes is no longer what it was, so nothing is stashed. Close this and select the files again.";

/** What the Stash dialog shows, worked out from the state alone. Pure, so it can be tested without a window. */
export interface StashDialogLook {
	/** Every change that goes: the picked ones, and the others of their paths. */
	files: FileChange[];
	/** Why nothing can run, or null. */
	problem: string | null;
	/** Every command, a line each. */
	command: string;
	/** The commands' arguments, as the request carries them. */
	shown: string[][];
	/** The paths whose staged and unstaged changes both go. */
	both: string[];
	/** The paths of open files with unsaved edits, which the stash does not have. */
	unsaved: string[];
}

const blocked = (problem: string): StashDialogLook => ({ files: [], problem, command: "", shown: [], both: [], unsaved: [] });

export function describeStashDialog(
	request: { worktree: string; files: readonly FileChangeTarget[] },
	state: { changes: ListedChanges | null; files: AppState["files"] },
	branch: string,
	message: string,
): StashDialogLook {
	const view = state.changes?.worktree === request.worktree && state.changes.compared === "uncommitted" ? state.changes : null;
	const listed = view?.files ?? null;
	if (view === null || listed === null || !request.files.every(file => listed.some(candidate => sameFileChange(candidate, file)))) return blocked(STASH_LIST_CHANGED);
	const why = whyNoStash(listed, view.hasCommit);
	if (why !== null) return blocked(why);
	const decided = planStash(filesToStash(request.files, listed), stashLine(message, branch, LAST_COMMIT));
	if (!decided.ok) return blocked(decided.message);
	const { files, commands, tracked, untracked } = decided.plan;
	const open = Object.values(state.files).filter(file => file.worktree === request.worktree);
	return {
		files,
		problem: null,
		command: commands.map(describeGitCommand).join("\n"),
		shown: commands.map(command => command.args),
		both: stagedAndUnstaged(files),
		unsaved: unsavedAmong(open, [...tracked, ...untracked]),
	};
}

/** One line for each path: a file listed both as staged and unstaged is one file here, with where it was renamed from. */
export function byPath(files: readonly FileChange[]): FileChange[] {
	const lines = new Map<string, FileChange>();
	for (const file of files) {
		if (!lines.has(file.path) || file.previousPath !== null) lines.set(file.path, file);
	}
	return [...lines.values()];
}

/**
 * How the dialog takes a stash's end. `saved` says a stash was, or may have
 * been, made without putting every file back, so it is not offered again.
 */
export function stashOutcome(result: StashResult | null, count: number): { outcome: SubmissionOutcome; saved: boolean } {
	if (result?.outcome === "written") return { outcome: { ok: true, toast: `Stashed ${countFiles(count)}` }, saved: false };
	const command = result === null || result.outcome === "refused" ? null : result.command;
	const diagnostic = result === null ? STASH_LIST_CHANGED : result.message;
	return { outcome: { ok: false, failure: { command, diagnostic, output: null } }, saved: result?.outcome === "saved-not-cleared" };
}
