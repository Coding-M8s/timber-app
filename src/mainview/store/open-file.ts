import { type WorktreeFileResult, isMarkdownPath } from "../../shared/worktree-files";
import { canEditFile, editableFileText, fileText, hasUnsavedEdits, openFileMode, outsideResult, sameFileResult } from "../file-view-format";
import { type AppState, type FileMode, type FilePlace, type FileView, mainShown } from "./state";

/** Whether a change to the state may open, close, or move files and diffs, so the File and diff tabs are settled again. */
export function movesOpenFiles(change: Partial<AppState>): boolean {
	return change.tab !== undefined || change.selection !== undefined || change.files !== undefined || change.diffs !== undefined || change.repositories !== undefined;
}

/** A read that failed, or a worktree not listed for a moment, says nothing new about the file. */
export function unheardRead(result: WorktreeFileResult): boolean {
	return result.outcome === "failed" || result.outcome === "not-listed";
}

/** Whether the open file is no longer the one a read began for, or a save under way says what the file is. */
export function readOutdated(now: FileView, view: FileView): boolean {
	return now.saving || now.path !== view.path || now.outside !== view.outside || now.worktreePath !== view.worktreePath;
}

/** What a read of the open file changes: nothing, some fields of the view, or the whole view. */
export type FileReadStep =
	| { kind: "keep" }
	| { kind: "change"; change: Partial<FileView> }
	/** The file is now a link that leads out, and the view shows its target. */
	| { kind: "leads-out"; view: FileView }
	| { kind: "show"; view: FileView };

const KEEP: FileReadStep = { kind: "keep" };

/**
 * What the answer of a read of the open file, `now`, changes. `leadsTo` is
 * the target outside the worktree that a link there led to, read in its
 * place, or null.
 */
export function fileReadStep(now: FileView, result: WorktreeFileResult, leadsTo: string | null): FileReadStep {
	return stepWithoutLoad(now, result) ?? (leadsTo === null ? shownStep(now, result) : leadsOutStep(now, result, leadsTo));
}

/** The step of a read that loads nothing new into the view, or null when the file as read shows. */
function stepWithoutLoad(now: FileView, result: WorktreeFileResult): FileReadStep | null {
	// The next check reads again, and the text shown, and unsaved edits, stay. Only a file never read yet shows why.
	if (unheardRead(result) && (now.result?.outcome === "read" || hasUnsavedEdits(now))) return KEEP;
	// The same as shown: nothing is loaded into the editor again. The disk is back to what the edits started from.
	if (sameFileResult(now.result, result)) return now.diskChange !== null ? { kind: "change", change: { diskChange: null } } : KEEP;
	// Unsaved edits are never touched by what happened on disk: the file as read stays what a save checks against, so
	// newer text is reported as a change, never written over, and the File tab offers Load from disk and Save over it.
	if (hasUnsavedEdits(now)) {
		const diskChange = result.outcome === "missing" ? "deleted" : "changed";
		return now.diskChange !== diskChange ? { kind: "change", change: { diskChange } } : KEEP;
	}
	return null;
}

/**
 * The file is now a link that leads out: its target shows read-only in its place, and a draft, which holds nothing
 * unsaved, goes with the editor.
 */
function leadsOutStep(now: FileView, result: WorktreeFileResult, leadsTo: string): FileReadStep {
	const goTo = fileText({ result }) === null ? null : now.goTo;
	return { kind: "leads-out", view: { ...now, path: leadsTo, outside: true, mode: openFileMode(leadsTo, goTo), draft: null, diskChange: null, result, goTo } };
}

/**
 * Nothing unsaved: the new text shows in place. The editor's memory stays, so the editor keeps its caret line, scroll,
 * and search (TextEditor follows `base`). A draft, or Markdown's Edit, follows the file while it can be edited.
 * A file shown as a notice, such as binary or too large, has no lines to go to.
 */
function shownStep(now: FileView, result: WorktreeFileResult): FileReadStep {
	const shown: FileView = { ...now, result, diskChange: null, saveProblem: null, ...(fileText({ result }) === null ? { goTo: null } : {}) };
	const editing = now.draft !== null || (isMarkdownPath(now.path) && now.mode === "edit");
	const draft = editing && canEditFile(shown) ? editableFileText(shown) : null;
	return { kind: "show", view: { ...shown, draft } };
}

/** Whether `open` is the file asked for: `wanted` in the worktree at `worktreePath`, or outside it. */
export function isOpenAlready(open: FileView, wanted: string | null, outside: boolean, worktreePath: string): boolean {
	return wanted !== null && open.path === wanted && open.outside === outside && open.worktreePath === worktreePath;
}

/** Where the file open already goes to, and how it shows, when it is asked for again, with a place to go to or not. */
export function reopened(open: FileView, place: FilePlace | null): { goTo: FilePlace | null; mode: FileMode } {
	// A click without a line drops a place not gone to yet, so the file shows where it was left.
	const goTo = place !== null && (open.result === null || fileText(open) !== null || open.draft !== null) ? place : null;
	// Rendered has no lines: an edited file goes back to Edit, where its draft can be typed in, any other to Source.
	const mode = goTo !== null && open.mode === "rendered" ? (open.draft !== null ? "edit" : openFileMode(open.path, goTo)) : open.mode;
	return { goTo, mode };
}

/** The tab a file opened in a worktree goes back to when it closes. */
export function fileFrom(state: Pick<AppState, "selection" | "main" | "repositories" | "arenas" | "tab">, worktreeId: string, open: FileView | undefined): FileView["from"] {
	const shownHere = state.selection?.worktree === worktreeId && mainShown(state) === null;
	return shownHere && state.tab !== "file" ? state.tab : open?.from ?? "workspace";
}

/** What a new file to open asks for. `wanted` is the path that opens, or null when `path` does not open. */
export interface NewFile {
	repository: string;
	worktreePath: string;
	path: string;
	wanted: string | null;
	outside: boolean;
	from: FileView["from"];
	place: FilePlace | null;
}

/** The view of a file just opened, before its first read. */
export function newFileView(file: NewFile): FileView {
	const shownPath = file.wanted ?? file.path;
	// A path that does not open has no lines to go to.
	const goTo = file.wanted === null ? null : file.place;
	return {
		repository: file.repository, worktreePath: file.worktreePath, path: shownPath, outside: file.outside, from: file.from, result: file.wanted === null ? outsideResult(file.path) : null,
		mode: openFileMode(shownPath, goTo), draft: null, saving: false, saveProblem: null, diskChange: null, goTo,
	};
}
