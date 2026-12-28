import { type KeyboardEvent, type RefObject, useMemo } from "react";
import { type FileChange, type FileDiffResult, unstagedOver } from "../../shared/file-changes";
import { editableText } from "../../shared/worktree-files";
import { type DiffBasis, type DiffEditing, diffBasis, diffEditing, openFileAt, showsStagedOnly } from "../diff-draft";
import { fileLines } from "../diff-unchanged";
import { editableFileText, hasUnsavedEdits } from "../file-view-format";
import type { AppState, ChangesView, DiffTab, FileView } from "../store/state";
import type { AppStore } from "../store/store";
import type { FileEditMemory } from "../text-editor-format";
import type { DiffEditorHandle, EditedText } from "./DiffEditor";
import { fileViewerDiskNote } from "./file-viewer-parts";
import { DiskChangeNote, SaveProblem } from "./FileSaveNotes";
import { fileKey } from "./KindLetter";

/*
 * Around a diff that is edited where it shows (issue 1213): whether it can
 * be, what its text is laid out against, Save and Discard in its title, and
 * the lines under the title that say what it shows and why it cannot be
 * edited. The editor is ./DiffEditor.tsx; the rules are in ../diff-draft.ts.
 */

export const SHOW_STAGED_ONLY = "Show staged only";
export const SHOW_ALL_EDITS = "Show all edits";
export const COMBINED_NOTE = "Staged and unstaged edits together. A commit takes only what is staged.";
export const STAGED_ONLY_NOTE = "Only what is staged, which is not the file on disk now. Read-only here.";
export const UNLISTED_NOTE = "This file is no longer listed as changed. Your edits are kept here.";
export const SAVE_STAGED_TITLE = "Save to the file on disk (Ctrl+S). What is staged stays as it is.";

/** What the diff's editor is made from. */
export interface EditedDiffText {
	view: FileView;
	memory: FileEditMemory;
	text: EditedText;
	basis: DiffBasis | null;
}

/** A diff tab's file as it can be edited. */
export interface DiffFile {
	editing: DiffEditing;
	/** The open file behind the diff, or null. */
	view: FileView | null;
	unsaved: boolean;
	/** Set while the diff shows in the editor. */
	edited: EditedDiffText | null;
	/** Of a staged file with unstaged edits: whether both show, or what is staged alone. Null for any other. */
	staged: "both" | "only" | null;
	/** The diff to draw, and the whole file it is of, for its unchanged lines. */
	result: FileDiffResult | null;
	lines: readonly string[] | null;
}

const NO_LINES: readonly string[] = [];

/** The memory of a file whose text can be laid out against a diff, or null. */
function memoryOf(store: AppStore, view: FileView | null): FileEditMemory | null {
	if (view === null || (view.draft === null && editableFileText(view) === null)) return null;
	return store.fileEditMemory(view.id, view.path);
}

/**
 * The diff the file's text is laid out against, kept with its undo history:
 * after a save it is the diff of the text before, until that is read again.
 */
function basisKept(memory: FileEditMemory | null, key: string, result: FileDiffResult | null, view: FileView | null): DiffBasis | null {
	if (memory === null) return null;
	const basis = diffBasis(memory.diffBasis, key, result, view);
	if (basis !== null) memory.diffBasis = basis;
	return basis;
}

function editedText(view: FileView, memory: FileEditMemory, basis: DiffBasis | null, laidOver: readonly string[]): EditedDiffText {
	const base = editableFileText(view) ?? "";
	return { view, memory, basis, text: { draft: view.draft ?? base, base, laidOver } };
}

/** Of a staged file with unstaged edits: whether both show, or what is staged alone. */
function stagedShown(file: FileChange, listed: readonly FileChange[], stagedOnly: boolean): DiffFile["staged"] {
	if (unstagedOver(file, listed) === null) return null;
	return stagedOnly ? "only" : "both";
}

/** How a diff tab's file is edited here, or why it is not. */
export function useDiffFile({ store, state, changes, file, tab }: { store: AppStore; state: AppState; changes: ChangesView; file: FileChange; tab: DiffTab }): DiffFile {
	const view = openFileAt(state.files, tab.worktree, file.path);
	const listed = changes.files ?? [];
	const stagedOnly = showsStagedOnly(tab, file, listed);
	const memory = stagedOnly ? null : memoryOf(store, view);
	const basis = basisKept(memory, `${changes.compared ?? ""}\0${fileKey(file)}`, changes.diff, view);
	const editing = diffEditing({ file, listed, compared: changes.compared, result: changes.diff, view, stagedOnly, matchedBefore: basis !== null });
	const lines = useMemo(() => (basis === null ? null : fileLines(basis.text)), [basis]);
	const laidOver = useMemo(() => (basis === null ? NO_LINES : editableText(basis.text).split("\n")), [basis]);
	const known = { editing, view, unsaved: view !== null && hasUnsavedEdits(view), staged: stagedShown(file, listed, stagedOnly) };
	if (editing.kind !== "edit" || view === null || memory === null) return { ...known, edited: null, result: changes.diff, lines: changes.unchanged };
	return { ...known, edited: editedText(view, memory, basis, laidOver), result: basis?.result ?? null, lines };
}

/** Save the file from its diff, with what was typed last. */
export function saveDiffFile(store: AppStore, { edited }: Pick<DiffFile, "edited">, handle: RefObject<DiffEditorHandle | null>, options?: { overwrite: boolean }): void {
	if (edited === null) return;
	handle.current?.commit();
	const now = store.getState().files[edited.view.id];
	if (now && hasUnsavedEdits(now) && !now.saving) void store.saveFile(now.id, options);
}

export const isSaveKey = ({ key, ctrlKey, metaKey, shiftKey, altKey }: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">) =>
	key.toLowerCase() === "s" && (ctrlKey || metaKey) && !shiftKey && !altKey;

/** Ctrl+S (Cmd+S on macOS) saves from anywhere in the diff while it can be edited. */
export function onSaveKey(event: KeyboardEvent, store: AppStore, shown: DiffFile, handle: RefObject<DiffEditorHandle | null>): void {
	if (shown.edited === null || !isSaveKey(event)) return;
	event.preventDefault();
	saveDiffFile(store, shown, handle);
}

/** Unsaved, Save, and Discard, first among the diff's buttons and only while there is something to save. */
export function DiffSaveButtons({ store, file, shown, handle }: { store: AppStore; file: FileChange; shown: DiffFile; handle: RefObject<DiffEditorHandle | null> }) {
	const { view, unsaved, edited } = shown;
	if (view === null || edited === null || !unsaved) return null;
	return (
		<>
			<span className="file-unsaved">Unsaved</span>
			<button type="button" className="button primary diff-editor" disabled={view.saving} title={file.area === "staged" ? SAVE_STAGED_TITLE : "Save (Ctrl+S)"} onClick={() => saveDiffFile(store, shown, handle)}>
				{view.saving ? "Saving" : "Save"}
			</button>
			<button type="button" className="button quiet diff-editor" disabled={view.saving} title="Drop the edits that are not saved" onClick={() => store.discardEdits(view.id)}>Discard</button>
		</>
	);
}

/** What a staged file's diff shows, with the way to the other. */
function StagedNote({ store, tab, staged, unsaved }: { store: AppStore; tab: string; staged: DiffFile["staged"]; unsaved: boolean }) {
	if (staged === null) return null;
	const only = staged === "only";
	return (
		<div className="diff-layout-note diff-staged-note">
			<p role="status">{only ? STAGED_ONLY_NOTE : COMBINED_NOTE}</p>
			<button type="button" className="button quiet" disabled={!only && unsaved} title={!only && unsaved ? "Save or discard your edits first" : only ? "Show the unstaged edits too" : "Show only what a commit would take"} onClick={() => void store.showStagedOnly(tab, !only)}>
				{only ? SHOW_ALL_EDITS : SHOW_STAGED_ONLY}
			</button>
		</div>
	);
}

/** The lines under a diff's title: what a save ran into, what a staged file shows, and why the diff is read-only. */
export function DiffFileNotes({ store, tab, shown, unlisted, handle }: { store: AppStore; tab: string; shown: DiffFile; unlisted: boolean; handle: RefObject<DiffEditorHandle | null> }) {
	const saveOver = () => saveDiffFile(store, shown, handle, { overwrite: true });
	const { editing, view, unsaved, staged, edited } = shown;
	return (
		<>
			{edited !== null && view !== null && <SaveProblem store={store} view={view} onSaveOver={saveOver} />}
			{edited !== null && view !== null && <DiskChangeNote store={store} view={view} onSaveOver={saveOver} note={fileViewerDiskNote(view, unsaved)} />}
			{unlisted && <div className="diff-layout-note"><p role="status">{UNLISTED_NOTE}</p></div>}
			<StagedNote store={store} tab={tab} staged={staged} unsaved={unsaved} />
			{editing.kind === "read-only" && editing.reason !== null && <p className="file-edit-refusal">Read-only here. {editing.reason}</p>}
		</>
	);
}
