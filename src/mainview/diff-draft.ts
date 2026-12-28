import { type Comparison, type FileChange, type FileChangeTarget, type FileDiffResult, sameFileChange, unstagedOver } from "../shared/file-changes";
import { fileText, editRefusal, hasUnsavedEdits } from "./file-view-format";
import { fileLines, linesMatchDiff } from "./diff-unchanged";
import type { AppState, DiffTab, FileView } from "./store/state";

/*
 * Editing a file right in its Uncommitted diff (issue 1213): the one open
 * file, and so the one draft, that a file's diff tabs and its file tab
 * share, and which diffs can be edited. Pure, so it can be tested without a
 * window.
 */

/** The open file of a worktree at `path`, whether a file tab shows it or only its diff tabs do (`FileView.diffOnly`), or null. */
export function openFileAt(files: AppState["files"], worktree: string, path: string): FileView | null {
	return Object.values(files).find(view => view.worktree === worktree && view.path === path && !view.outside) ?? null;
}

/** The open file at `path` that only its diff tabs show, or null. */
export function hiddenFileAt(files: AppState["files"], worktree: string, path: string): FileView | null {
	const view = openFileAt(files, worktree, path);
	return view?.diffOnly === true ? view : null;
}

/** The diff tabs that show an open file, whichever of its changes each shows. */
export function diffTabsOfFile(diffs: AppState["diffs"], view: Pick<FileView, "worktree" | "path" | "outside">): DiffTab[] {
	return view.outside ? [] : Object.values(diffs).filter(tab => tab.worktree === view.worktree && tab.file.path === view.path);
}

/** Whether a diff tab holds unsaved edits that no file tab shows. */
export function holdsDraft(files: AppState["files"], tab: Pick<DiffTab, "worktree" | "file">): boolean {
	const view = openFileAt(files, tab.worktree, tab.file.path);
	return view !== null && view.diffOnly === true && hasUnsavedEdits(view);
}

/** The file whose unsaved edits would go if the diff tabs `closing` went, or moved to another file: no tab would show it any more. Null when none would. */
export function draftLostWith(state: Pick<AppState, "files" | "diffs">, closing: readonly string[]): FileView | null {
	return Object.values(state.files).find(view => {
		if (view.diffOnly !== true || !hasUnsavedEdits(view)) return false;
		const tabs = diffTabsOfFile(state.diffs, view);
		return tabs.length > 0 && tabs.every(tab => closing.includes(tab.id));
	}) ?? null;
}

/**
 * The open files once the tabs changed: one that only diff tabs showed goes
 * with the last of them. Should that ever be one with unsaved edits, it gets
 * a file tab instead, so they are never dropped unasked. Undefined when
 * nothing changes.
 */
export function settleDiffFiles(files: AppState["files"], diffs: AppState["diffs"]): AppState["files"] | undefined {
	const alone = Object.values(files).filter(view => view.diffOnly === true && diffTabsOfFile(diffs, view).length === 0);
	if (alone.length === 0) return undefined;
	const settled = { ...files };
	for (const view of alone) {
		if (hasUnsavedEdits(view)) settled[view.id] = withOwnTab(view);
		else delete settled[view.id];
	}
	return settled;
}

/** The file with a tab of its own, from one that only its diff tabs showed. */
export function withOwnTab({ diffOnly: _diffOnly, ...view }: FileView, preview = false): FileView {
	return { ...view, preview };
}

/** Whether a file's change may be edited in its diff, as far as the list says: its new side is a plain file on disk. */
export function changeEditable(file: FileChange, compared: Comparison | null): boolean {
	return compared === "uncommitted" && whyChangeRefused(file) === null;
}

/** Why the kind of a change keeps its diff read-only, or null. */
function whyChangeRefused(file: Pick<FileChange, "kind">): string | null {
	if (file.kind === "deleted") return "The file is deleted, so there is nothing on disk to edit.";
	if (file.kind === "conflicted") return "The file has merge conflicts. Resolve them first, or open it in your editor.";
	if (file.kind === "type-changed") return "The file changed type, such as from a link to a plain file.";
	return null;
}

/** How a diff can be edited: `edit`; `reading`, until the file behind it was read; or `read-only`, with why when there is something to say. */
export type DiffEditing = { kind: "edit" } | { kind: "reading" } | { kind: "read-only"; reason: string | null };

const readOnly = (reason: string | null): DiffEditing => ({ kind: "read-only", reason });

export const TOO_LARGE_TO_EDIT = "The file is over 1 MB or 20,000 lines. Open it in your editor to change it.";
export const NOT_THE_FILE = "The file on disk is not the text this diff shows.";

/** What `diffEditing` goes by. */
export interface EditedDiff {
	file: FileChange;
	listed: readonly FileChange[];
	compared: Comparison | null;
	result: FileDiffResult | null;
	/** The open file behind the diff, or null before it was asked for. */
	view: FileView | null;
	/** Only what is staged shows, of a file that also has unstaged edits. */
	stagedOnly: boolean;
	/** The diff matched the file before, so while one of them was read again and not yet the other, it is still edited. */
	matchedBefore?: boolean;
}

/** A diff and the file it was read with, the diff's new side: what an edited text is laid out against. */
export interface DiffBasis {
	/** The change the diff is of. */
	key: string;
	result: Extract<FileDiffResult, { outcome: "read" }>;
	/** The file's text as read, with its own line breaks. */
	text: string;
}

/** The basis of a file's diff now: the diff read with the file as read, or while they do not match, as after a save, the last that did. */
export function diffBasis(last: DiffBasis | null, key: string, result: FileDiffResult | null, view: FileView | null): DiffBasis | null {
	const kept = last?.key === key ? last : null;
	const text = view === null ? null : fileText(view);
	if (text === null || result?.outcome !== "read") return kept;
	if (kept?.result === result && kept.text === text) return kept;
	return newSideIs(result, text) ? { key, result, text } : kept;
}

/**
 * Whether a diff can be edited, and why not. A diff compared with the base,
 * and one that shows a notice in place of its lines, say nothing new.
 */
export function diffEditing({ file, listed, compared, result, view, stagedOnly, matchedBefore = false }: EditedDiff): DiffEditing {
	const unsaved = view !== null && hasUnsavedEdits(view);
	// Text that no file tab shows always stays in reach.
	if (unsaved && view.diffOnly === true) return { kind: "edit" };
	if (compared !== "uncommitted" || stagedOnly) return readOnly(null);
	if (unsaved) return { kind: "edit" };
	const refused = whyChangeRefused(file) ?? whyOtherChangeRefused(file, listed);
	if (refused !== null) return readOnly(refused);
	if (result?.outcome !== "read" || result.diff.kind !== "text" || result.diff.sections.length !== 1) return readOnly(null);
	if (view === null || view.result === null) return { kind: "reading" };
	return fileEditing(view, result, matchedBefore);
}

/** Why the file on disk keeps a staged diff read-only: it was deleted or changed type there since. */
function whyOtherChangeRefused(file: FileChange, listed: readonly FileChange[]): string | null {
	if (file.area !== "staged" || unstagedOver(file, listed) !== null) return null;
	const other = listed.find(candidate => candidate.area === "unstaged" && candidate.path === file.path);
	return other === undefined ? null : whyChangeRefused(other);
}

/** Whether the file read from disk can be edited under a text diff. */
function fileEditing(view: FileView, result: Extract<FileDiffResult, { outcome: "read" }>, matchedBefore: boolean): DiffEditing {
	const { result: read } = view;
	if (read?.outcome === "read" && read.content.kind === "too-large") return readOnly(TOO_LARGE_TO_EDIT);
	const text = fileText(view);
	if (text === null) return readOnly(read?.outcome === "read" || read === null ? null : read.message);
	const refusal = editRefusal(view);
	if (refusal !== null) return readOnly(refusal);
	if (matchedBefore || newSideIs(result, text)) return { kind: "edit" };
	// A change with no lines, as of the file's mode alone, shows none to edit.
	return readOnly(result.diff.kind === "text" && result.diff.sections[0]!.hunks.length === 0 ? null : NOT_THE_FILE);
}

/** Whether a text diff's new side is `text`, the file as read. A diff with no lines, as of an empty new file, says nothing against it only when the file is empty too. */
export function newSideIs(result: FileDiffResult | null, text: string): boolean {
	if (result?.outcome !== "read" || result.diff.kind !== "text" || result.diff.sections.length !== 1) return false;
	if (result.diff.sections[0]!.hunks.length === 0) return text === "";
	return linesMatchDiff(result.diff, fileLines(text));
}

/** Whether a diff tab shows only what is staged now: it was asked to, and the file has unstaged edits left out. */
export function showsStagedOnly(tab: Pick<DiffTab, "stagedOnly">, file: FileChange, listed: readonly FileChange[]): boolean {
	return tab.stagedOnly === true && unstagedOver(file, listed) !== null;
}

/** Whether a diff tab of an open file can take over its unsaved edits when its file tab closes: the file is listed under Uncommitted, and can be edited there. */
export function diffMayHold(state: Pick<AppState, "changes" | "diffs">, view: FileView): boolean {
	const { changes } = state;
	if (changes?.worktree !== view.worktree || !changes.files) return false;
	const { files, compared } = changes;
	return diffTabsOfFile(state.diffs, view).some(tab => files.some(file => sameFileChange(file, tab.file) && changeEditable(file, compared)) && !(tab.stagedOnly === true && files.some(file => sameFileChange(file, tab.file) && unstagedOver(file, files) !== null)));
}

/** The change whose diff shows, when its file should be read to edit it there, and is not open yet. */
export function diffFileToRead(state: Pick<AppState, "changes" | "diffs" | "files">): FileChangeTarget | null {
	const { changes } = state;
	const selected = changes?.selected;
	if (!changes || !selected) return null;
	const listed = changes.files?.find(file => sameFileChange(file, selected));
	if (listed === undefined || !changeEditable(listed, changes.compared)) return null;
	if (!Object.values(state.diffs).some(tab => tab.worktree === changes.worktree && sameFileChange(tab.file, selected))) return null;
	return openFileAt(state.files, changes.worktree, selected.path) === null ? selected : null;
}
