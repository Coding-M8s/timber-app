import type { FileChange } from "../../shared/file-changes";
import { isMarkdownPath } from "../../shared/worktree-files";
import { firstEntry } from "../changes-format";
import { canEditFile, describeDiskChange, describeFileNotice, editRefusal, editableFileText, fileImage, hasUnsavedEdits } from "../file-view-format";
import type { ChangesView, FileMode, FileView } from "../store/state";

/**
 * What a file tab shows for one file, worked out from its view alone. Pure,
 * so a file tab's choices can be tested without a window.
 */
export interface FileViewerLook {
	/** The file's text as read, when it can be shown as text. */
	onDisk: string | null;
	editable: boolean;
	/** Why the file is read-only here, or null when it is not. */
	refusal: string | null;
	markdown: boolean;
	/** What shows: the draft while there is one, in every mode, so Rendered previews it. */
	text: string | null;
	mode: FileMode;
	notice: { title: string; text: string } | null;
	unsaved: boolean;
	/** The file changed on disk while it held unsaved edits, or null. */
	diskNote: string | null;
	/** The picture that shows in place of text when the file is an image, view-only, or null. */
	image: ReturnType<typeof fileImage>;
}

/** Any file but Markdown is always in the editor; Markdown's Edit waits for its draft. */
export function fileViewerMode(view: Pick<FileView, "path" | "mode" | "draft">): FileMode {
	if (!isMarkdownPath(view.path)) return "edit";
	return view.mode === "edit" && view.draft === null ? "source" : view.mode;
}

/** A save that found the file changed, or gone, says so itself; otherwise unsaved edits over a changed file get a note. */
export function fileViewerDiskNote(view: FileView, unsaved: boolean): string | null {
	if (!unsaved || view.saveProblem?.kind === "changed") return null;
	if (view.diskChange === "deleted" && view.saveProblem !== null) return null;
	return describeDiskChange(view);
}

export function describeFileViewer(view: FileView): FileViewerLook {
	const onDisk = editableFileText(view);
	const unsaved = hasUnsavedEdits(view);
	return {
		onDisk,
		editable: canEditFile(view),
		refusal: editRefusal(view),
		markdown: isMarkdownPath(view.path),
		text: view.draft ?? onDisk,
		mode: fileViewerMode(view),
		notice: view.result === null || view.draft !== null ? null : describeFileNotice(view.result),
		unsaved,
		diskNote: fileViewerDiskNote(view, unsaved),
		image: view.draft === null ? fileImage(view) : null,
	};
}

/** Which of the title's controls show: the Markdown switch, the read-only one, and Save with Discard (or Done). */
export function fileViewerControls(view: Pick<FileView, "draft">, look: Pick<FileViewerLook, "markdown" | "editable" | "onDisk">): { modeSwitch: boolean; readOnly: boolean; save: boolean } {
	const drafting = view.draft !== null;
	const modeSwitch = look.markdown && (look.editable || drafting);
	return {
		modeSwitch,
		readOnly: !modeSwitch && look.onDisk !== null && !look.editable && !drafting,
		save: look.markdown ? drafting : look.editable || drafting,
	};
}

/** The change Diff opens for a file tab: the file's first entry in the Changes view's list, or null when it is not listed there (issue 1419). */
export function fileDiffEntry(changes: Pick<ChangesView, "worktree" | "files"> | null, view: Pick<FileView, "worktree" | "path" | "outside">): FileChange | null {
	if (view.outside || changes?.worktree !== view.worktree || changes.files === null) return null;
	return firstEntry(changes.files, view.path) ?? null;
}
