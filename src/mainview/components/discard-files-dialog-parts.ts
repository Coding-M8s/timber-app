import { type DiscardPlan, alsoUnstaged, discardPaths } from "../../shared/discard-files";
import { type FileChangeTarget, sameFileChange } from "../../shared/file-changes";
import { describeGitCommand } from "../../shared/index-writes";
import { describeAlsoUnstaged } from "../discard-format";
import { hasUnsavedEdits } from "../file-view-format";
import { shownDiscardPlan } from "../store/changes-view";
import type { AppState, ChangesView, FileView } from "../store/state";

/** What the dialog reads of the Changes view. */
type ListedChanges = Pick<ChangesView, "worktree" | "compared" | "files" | "hasCommit">;

/**
 * What the Discard dialog shows for its files, worked out from the state
 * alone. Pure, so the dialog's choices can be tested without a window.
 */
export interface DiscardDialogLook {
	area: FileChangeTarget["area"];
	planned: DiscardPlan;
	/** Nothing can run: the list no longer has the files so, or no command fits them. */
	blocked: boolean;
	command: string;
	/** The path of a file open with unsaved edits that the discard would touch, or null. */
	unsaved: string | null;
	/** The note naming unstaged changes discarded too, or null. */
	also: string | null;
}

/** The Changes view's uncommitted list for the worktree, or null when it shows something else. */
function uncommittedView(changes: ListedChanges | null, worktree: string): ListedChanges | null {
	return changes?.worktree === worktree && changes.compared === "uncommitted" ? changes : null;
}

/** Whether `listed` still has every one of `files`. */
function stillListed(files: readonly FileChangeTarget[], listed: readonly FileChangeTarget[] | null): boolean {
	return listed !== null && files.every(file => listed.some(candidate => sameFileChange(candidate, file)));
}

/** The path of the first of the worktree's open files that holds unsaved edits the discard would lose, or null. */
export function unsavedDiscardPath(open: readonly FileView[], files: readonly FileChangeTarget[]): string | null {
	const paths = discardPaths(files);
	return open.find(view => !view.outside && hasUnsavedEdits(view) && paths.includes(view.path))?.path ?? null;
}

export function describeDiscardDialog(
	request: { worktree: string; files: readonly FileChangeTarget[] },
	state: { changes: ListedChanges | null; files: AppState["files"] },
	running: boolean,
): DiscardDialogLook {
	const { files } = request;
	const view = uncommittedView(state.changes, request.worktree);
	const listed = view?.files ?? null;
	const planned = shownDiscardPlan(view, files);
	return {
		area: files[0]?.area ?? "unstaged",
		planned,
		blocked: !running && (!stillListed(files, listed) || !planned.ok),
		command: planned.ok ? describeGitCommand(planned.command) : "",
		unsaved: unsavedDiscardPath(Object.values(state.files).filter(view => view.worktree === request.worktree), files),
		also: listed === null ? null : describeAlsoUnstaged(alsoUnstaged(files, listed)),
	};
}

/** How the dialog names one file: a rename shows where it came from. */
export function discardFileLabel(file: FileChangeTarget): string {
	return file.previousPath === null ? file.path : `${file.previousPath} → ${file.path}`;
}
