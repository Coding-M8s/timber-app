import { type DiscardResult, type DiscardStep, alsoUnstaged, discardPaths, discardSteps } from "../../shared/discard-files";
import { type FileChangeTarget, sameFileChange } from "../../shared/file-changes";
import { describeGitCommand } from "../../shared/index-writes";
import type { TimberFailure } from "../../shared/model";
import { DISCARD_LIST_CHANGED, DISCARD_REST_CHANGED, describeAlsoUnstaged, discardArea } from "../discard-format";
import { hasUnsavedEdits } from "../file-view-format";
import type { AppState, ChangesView, FileView } from "../store/state";

/** What the dialog reads of the Changes view. */
type ListedChanges = Pick<ChangesView, "worktree" | "compared" | "files" | "hasCommit">;

/**
 * What the Discard dialog shows for its files, worked out from the state
 * alone. Pure, so the dialog's choices can be tested without a window.
 */
export interface DiscardDialogLook {
	/** The files' one group, for the words of the title and buttons, or null when they are of several. */
	area: FileChangeTarget["area"] | null;
	/** One command for each group, in the order they run. */
	steps: DiscardStep[];
	/** Why no command fits some of the files, or null. */
	problem: string | null;
	/** Nothing can run: the list no longer has the files so, or no command fits them. */
	blocked: boolean;
	/** Every command, a line each. */
	command: string;
	/** The path of a file open with unsaved edits that the discard would touch, or null. */
	unsaved: string | null;
	/** The note naming unstaged changes discarded too, other than those the dialog lists itself, or null. */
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

/** The paths, of `paths`, of the worktree's open files that hold unsaved edits. */
export function unsavedAmong(open: readonly FileView[], paths: readonly string[]): string[] {
	return open.filter(view => !view.outside && hasUnsavedEdits(view) && paths.includes(view.path)).map(view => view.path);
}

/** The path of the first of the worktree's open files that holds unsaved edits the discard would lose, or null. */
export function unsavedDiscardPath(open: readonly FileView[], files: readonly FileChangeTarget[]): string | null {
	return unsavedAmong(open, discardPaths(files))[0] ?? null;
}

export function describeDiscardDialog(
	request: { worktree: string; files: readonly FileChangeTarget[] },
	state: { changes: ListedChanges | null; files: AppState["files"] },
	running: boolean,
): DiscardDialogLook {
	const { files } = request;
	const view = uncommittedView(state.changes, request.worktree);
	const listed = view?.files ?? null;
	const steps = discardSteps(files, view?.hasCommit ?? true);
	const problem = steps.map(step => (step.planned.ok ? null : step.planned.message)).find(message => message !== null) ?? null;
	return {
		area: discardArea(files),
		steps,
		problem,
		blocked: !running && (files.length === 0 || !stillListed(files, listed) || problem !== null),
		command: problem === null ? steps.flatMap(step => (step.planned.ok ? [describeGitCommand(step.planned.command)] : [])).join("\n") : "",
		unsaved: unsavedDiscardPath(Object.values(state.files).filter(view => view.worktree === request.worktree), files),
		also: listed === null ? null : describeAlsoUnstaged(alsoUnstaged(files, listed.filter(file => !files.some(own => sameFileChange(own, file))))),
	};
}

/** How the dialog names one file: a rename shows where it came from. */
export function discardFileLabel(file: FileChangeTarget): string {
	return file.previousPath === null ? file.path : `${file.previousPath} → ${file.path}`;
}

/**
 * Run the steps of a discard in turn, and stop at the first that fails.
 * Says which files were discarded, and why the rest was not, or null when
 * every step worked.
 */
export async function runDiscardSteps(steps: readonly Pick<DiscardStep, "files">[], discard: (files: readonly FileChangeTarget[]) => Promise<DiscardResult | null>): Promise<{ discarded: FileChangeTarget[]; failure: TimberFailure | null }> {
	const discarded: FileChangeTarget[] = [];
	for (const { files } of steps) {
		const result = await discard(files);
		if (result?.outcome !== "written") return { discarded, failure: discardFailure(result, discarded.length > 0) };
		discarded.push(...files);
	}
	return { discarded, failure: null };
}

function discardFailure(result: Exclude<DiscardResult, { outcome: "written" }> | null, someRan: boolean): TimberFailure {
	if (result === null) return { command: null, diagnostic: someRan ? DISCARD_REST_CHANGED : DISCARD_LIST_CHANGED, output: null };
	return { command: result.outcome === "failed" ? result.command : null, diagnostic: result.message, output: null };
}
