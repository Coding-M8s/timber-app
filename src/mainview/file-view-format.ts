import type { AppState, FileMode, FilePlace, FileView, UnsavedFileStep } from "./store/state";
import type { Worktree } from "../shared/model";
import { type QuitRequest, describeKeptRunning, describeQuitRequest } from "../shared/terminal";
import { type ImageType, MAX_IMAGE_BYTES, imageAddress } from "../shared/image-files";
import { type FileContent, MAX_FILE_BYTES, MAX_FILE_LINES, type WorktreeFileResult, type WorktreeFileWriteResult, editableText, isCompletePath, isMarkdownPath, lineEndingProblem, textToSave, worktreeRelativePath } from "../shared/worktree-files";

/**
 * A file tab's rules and words. Pure, so they can be tested without a
 * window.
 */

/** The last part of a path, as a file tab is named. */
export function fileName(path: string): string {
	return path.slice(path.lastIndexOf("/") + 1) || path;
}

/** A file tab's name: the open file's name, or "File" while none is open. */
export function fileTabLabel(view: FileView | undefined): string {
	return view ? fileName(view.path) : "File";
}

const sizeWords = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`;

/**
 * What the viewer shows in place of the text, or null when it shows the
 * text, or the picture of an image.
 * Every refusal names the file and what to do instead.
 */
export function describeFileNotice(result: WorktreeFileResult): { title: string; text: string } | null {
	switch (result.outcome) {
		case "read": {
			const { content } = result;
			if (content.kind === "text") return null;
			if (content.kind === "binary") return { title: "Not a text file", text: `${result.path} is binary, so it is not shown here. Open it in your editor or another app.` };
			if (content.kind === "image") {
				if (content.data !== null) return null;
				return { title: "Too large to show", text: `${result.path} is too large to show here. It is ${sizeWords(content.bytes)}; the viewer shows images up to ${sizeWords(MAX_IMAGE_BYTES)}. Open it in another app.` };
			}
			const limit = content.lines !== null && content.bytes <= MAX_FILE_BYTES
				? `It has ${content.lines.toLocaleString("en-US")} lines; the viewer shows up to ${MAX_FILE_LINES.toLocaleString("en-US")}.`
				: `It is ${sizeWords(content.bytes)}; the viewer shows up to ${sizeWords(MAX_FILE_BYTES)}.`;
			return { title: "Too large to show", text: `${result.path} is too large to show here. ${limit} Open it in your editor.` };
		}
		case "missing":
			return { title: "File not found", text: result.message };
		case "not-a-file":
			return { title: "Not a file", text: result.message };
		case "outside":
			return { title: "Outside this worktree", text: `${result.message} A path that steps out of the worktree does not open; its complete path opens it read-only.` };
		case "not-listed":
			return { title: "Worktree not available", text: result.message };
		case "failed":
			return { title: "Could not read the file", text: result.message };
	}
}

/** The picture of the open file, when it is an image read whole: the address it shows from, its type, and its size. Null otherwise. */
export function fileImage(view: Pick<FileView, "result">): { address: string; type: ImageType; bytes: number } | null {
	const { result } = view;
	if (result?.outcome !== "read" || result.content.kind !== "image" || result.content.data === null) return null;
	let image = images.get(result.content);
	if (image === undefined) {
		const { type, bytes, data } = result.content;
		image = { address: imageAddress(type, data), type, bytes };
		images.set(result.content, image);
	}
	return image;
}

// Worked out once per read, since a file tab draws often and an image's address may be 27 MB of text.
const images = new WeakMap<object, { address: string; type: ImageType; bytes: number }>();

/**
 * What a file tab's title line says of a picture: its width and height in
 * pixels once it has drawn, when it has them (an SVG may have none), and its
 * size on disk.
 */
export function describeImageSize(bytes: number, natural: { width: number; height: number } | null): string {
	const size = bytes < 1024 ? `${bytes} bytes` : sizeWords(bytes);
	if (natural === null || natural.width === 0 || natural.height === 0) return size;
	return `${natural.width} × ${natural.height} px, ${size}`;
}

/** What a toast says after a file tab's Copy path (issue 1418), with the path as it was put on the clipboard, or was to be. */
export function describeFilePathCopy(path: string, copied: boolean): string {
	return copied ? `Copied the path ${path}.` : `The path ${path} could not be put on the clipboard.`;
}

/** The entries of a record by worktree whose worktree is still listed, or undefined when every one is. */
export function listedOnly<T>(record: Readonly<Record<string, T>>, listed: ReadonlySet<string>): Record<string, T> | undefined {
	const ids = Object.keys(record);
	const kept = ids.filter(id => listed.has(id));
	return kept.length === ids.length ? undefined : Object.fromEntries(kept.map(id => [id, record[id]!]));
}

/**
 * The file, diff, and commits' diff tabs after a change to the state: those
 * of worktrees that left the list are forgotten, and a worktree's shown tab that is gone
 * gives way to its chosen chip. Null when nothing needs to change.
 */
export function settleTabs(state: Pick<AppState, "files" | "diffs" | "commitDiffs" | "shownDocs" | "repositories">): Partial<Pick<AppState, "files" | "diffs" | "commitDiffs" | "shownDocs">> | null {
	const change: Partial<Pick<AppState, "files" | "diffs" | "commitDiffs" | "shownDocs">> = forgetUnlisted(state);
	const files = change.files ?? state.files;
	const diffs = change.diffs ?? state.diffs;
	const commitDiffs = change.commitDiffs ?? state.commitDiffs;
	const shown = Object.entries(state.shownDocs).filter(([worktree, id]) => (files[id]?.worktree ?? diffs[id]?.worktree ?? commitDiffs[id]?.worktree) === worktree);
	if (shown.length !== Object.keys(state.shownDocs).length) change.shownDocs = Object.fromEntries(shown);
	return Object.keys(change).length === 0 ? null : change;
}

/** The file, diff, and commits' diff tabs without those of worktrees that left the list, each only when it changes. */
export function forgetUnlisted(state: Pick<AppState, "files" | "diffs" | "commitDiffs" | "repositories">): Partial<Pick<AppState, "files" | "diffs" | "commitDiffs">> {
	const change: Partial<Pick<AppState, "files" | "diffs" | "commitDiffs">> = {};
	if (Object.keys(state.files).length === 0 && Object.keys(state.diffs).length === 0 && Object.keys(state.commitDiffs).length === 0) return change;
	const listed = new Set(state.repositories.flatMap(repository => repository.worktrees.map(worktree => worktree.id)));
	const kept = <Tab extends { id: string; worktree: string }>(tabs: Readonly<Record<string, Tab>>): Record<string, Tab> | undefined => {
		const left = Object.values(tabs).filter(tab => listed.has(tab.worktree));
		return left.length === Object.keys(tabs).length ? undefined : Object.fromEntries(left.map(tab => [tab.id, tab]));
	};
	const files = kept(state.files);
	const diffs = kept(state.diffs);
	const commitDiffs = kept(state.commitDiffs);
	if (files) change.files = files;
	if (diffs) change.diffs = diffs;
	if (commitDiffs) change.commitDiffs = commitDiffs;
	return change;
}

/**
 * A path to open, relative to the worktree, or null when it is not inside it.
 * An absolute path may start with the worktree's registered path or its real
 * one, since a program may print either, as on macOS under /private.
 */
export function pathInWorktree(worktree: Pick<Worktree, "path" | "canonicalPath">, path: string): string | null {
	const relative = worktreeRelativePath(worktree.path, path);
	if (relative !== null || worktree.canonicalPath === null || worktree.canonicalPath === worktree.path) return relative;
	return isCompletePath(path) ? worktreeRelativePath(worktree.canonicalPath, path) : null;
}

/** Why the viewer was asked to open a path that steps out of the worktree without being complete. */
export function outsideResult(path: string): WorktreeFileResult {
	return { outcome: "outside", path, message: `${path} is not inside this worktree.` };
}

/**
 * Whether two reads of a file answered the same, so the second changes
 * nothing on screen: the same outcome and text, or the same kind of
 * content or refusal with the same words.
 */
export function sameFileResult(left: WorktreeFileResult | null, right: WorktreeFileResult): boolean {
	if (left === null || left.outcome !== right.outcome) return false;
	if (left.outcome === "read" && right.outcome === "read") return left.path === right.path && sameContent(left.content, right.content);
	return JSON.stringify(left) === JSON.stringify(right);
}

/** Whether two reads found the same bytes: the same text, the same picture, or the same kind of content that shows none. */
function sameContent(a: FileContent, b: FileContent): boolean {
	if (a.kind === "text" && b.kind === "text") return a.text === b.text;
	if (a.kind === "too-large" && b.kind === "too-large") return a.bytes === b.bytes && a.lines === b.lines;
	if (a.kind === "image" && b.kind === "image") return a.type === b.type && a.bytes === b.bytes && a.data === b.data;
	return a.kind === b.kind;
}

/** The text of the file as last read or saved, or null when it is not text. */
export function fileText(view: Pick<FileView, "result">): string | null {
	const { result } = view;
	return result?.outcome === "read" && result.content.kind === "text" ? result.content.text : null;
}

// Worked out once per read, since the store asks after every change and a file may be 1 MiB.
const editTexts = new WeakMap<object, string>();
const endingProblems = new WeakMap<object, string | null>();

/** The text of the file as last read or saved, as it is edited: with plain new lines. Null when it is not text. */
export function editableFileText(view: Pick<FileView, "result">): string | null {
	const { result } = view;
	if (result?.outcome !== "read" || result.content.kind !== "text") return null;
	let text = editTexts.get(result.content);
	if (text === undefined) {
		text = editableText(result.content.text);
		editTexts.set(result.content, text);
	}
	return text;
}

/**
 * The text an editor shows as Git should see it, with the file's own line
 * endings: as it is on disk while nothing changed, so a file that mixes
 * endings is not taken for changed, else as a save would write it. Null when
 * the file was not read as text.
 */
export function shownTextForGit(view: Pick<FileView, "result">, shown: string): string | null {
	const { result } = view;
	if (result?.outcome !== "read" || result.content.kind !== "text") return null;
	const { text } = result.content;
	return shown === editableFileText(view) ? text : textToSave(text, shown);
}

/** Why a file outside the worktree shows read-only. */
export const OUTSIDE_READ_ONLY = "It is outside this worktree. Open it in your own editor to change it.";

/**
 * Why a file read as text cannot be edited here, or null when it can, or is
 * not text at all (the viewer says why in place of the text): it is outside
 * the worktree, or its line endings could not be saved as they were.
 */
export function editRefusal(view: Pick<FileView, "result"> & Partial<Pick<FileView, "outside">>): string | null {
	const { result } = view;
	if (result?.outcome !== "read" || result.content.kind !== "text") return null;
	if (view.outside) return OUTSIDE_READ_ONLY;
	let problem = endingProblems.get(result.content);
	if (problem === undefined) {
		problem = lineEndingProblem(result.content.text);
		endingProblems.set(result.content, problem);
	}
	return problem === null ? null : `${problem} Open it in your editor to change it.`;
}

/** Whether the file can be edited here: any file of the worktree read as text, unless its line endings could not be saved as they were. */
export function canEditFile(view: Pick<FileView, "result"> & Partial<Pick<FileView, "outside">>): boolean {
	return fileText(view) !== null && editRefusal(view) === null;
}

/** The mode a file opens in: Markdown rendered, anything else in the editor, which is how it shows. */
export function initialFileMode(path: string): FileMode {
	return isMarkdownPath(path) ? "rendered" : "edit";
}

/** The mode a file opens in from a link: Markdown with a line to go to shows its source, since Rendered has no lines. */
export function openFileMode(path: string, goTo: FilePlace | null): FileMode {
	return goTo !== null && isMarkdownPath(path) ? "source" : initialFileMode(path);
}

/**
 * Why no task of the rendered file can be ticked now, as its disabled boxes'
 * tooltips say, or null when a Markdown file read as text can be ticked. The
 * file cannot be edited here, a save runs, or it holds unsaved edits, which
 * a tick would save too.
 */
export function tickRefusal(view: Pick<FileView, "result" | "outside" | "saving" | "draft">): string | null {
	const refusal = editRefusal(view);
	if (refusal !== null) return `This file is read-only here. ${refusal}`;
	if (view.saving) return "This file is being saved.";
	return hasUnsavedEdits(view) ? "This file has unsaved edits. Save or discard them to tick a task." : null;
}

/**
 * Whether a task of the rendered file can be ticked, which saves it at once:
 * a Markdown file read as text, with no `tickRefusal`.
 */
export function canTickTasks(view: Pick<FileView, "path" | "result" | "outside" | "saving" | "draft">): boolean {
	return isMarkdownPath(view.path) && canEditFile(view) && tickRefusal(view) === null;
}

/** Whether the file holds edits that are not saved: a draft that differs from the file as read, or any draft once the file is no longer text. */
export function hasUnsavedEdits(view: Pick<FileView, "draft" | "result">): boolean {
	if (view.draft === null) return false;
	const text = editableFileText(view);
	return text === null || text !== view.draft;
}

/** What a file tab says when the file changed on disk, or was deleted, while it held unsaved edits; null otherwise. */
export function describeDiskChange(view: Pick<FileView, "path" | "diskChange">): string | null {
	if (view.diskChange === "changed") return `${view.path} changed on disk since you started editing. Your edits are kept here, and the text on disk is not shown.`;
	if (view.diskChange === "deleted") return `${view.path} was deleted on disk since you started editing. Your edits are kept here, but cannot be saved while the file is gone.`;
	return null;
}

/** A file tab's tooltip: the open file's path, and that it has unsaved edits while it does. */
export function fileTabTitle(view: Pick<FileView, "path" | "draft" | "result">): string {
	return hasUnsavedEdits(view) ? `${view.path} (unsaved)` : view.path;
}

/** How many open files hold unsaved edits, as quitting asks about. */
export function unsavedFileCount(files: AppState["files"]): number {
	return Object.values(files).filter(hasUnsavedEdits).length;
}

/** The paths of the open files that hold unsaved edits, in a stable order. */
export function unsavedFilePaths(files: AppState["files"]): string[] {
	return Object.values(files).filter(hasUnsavedEdits).map(view => view.path).sort();
}

/** A line about files whose unsaved edits would be lost, or null when there are none. */
export function describeUnsavedFiles(paths: readonly string[]): string | null {
	if (paths.length === 0) return null;
	if (paths.length === 1) return `${fileName(paths[0]!)} has unsaved edits, which will be lost.`;
	return `${paths.length} files have unsaved edits, which will be lost.`;
}

/** What would drop a file's unsaved edits, as the question about them says it. */
function unsavedStepWords(then: UnsavedFileStep): string {
	switch (then.kind) {
		case "close":
		case "close-diff":
			return "Closing it";
		case "load":
			return "Loading it from disk";
		case "step":
			return then.by === 1 ? "Opening the next file" : "Opening the previous file";
		case "compare":
			return "Switching Compare with";
	}
}

/** The question about one file's unsaved edits, by what would drop them. */
export function describeUnsavedFileQuestion(path: string, then: UnsavedFileStep): { title: string; text: string } {
	const name = fileName(path);
	const what = unsavedStepWords(then);
	return { title: `Save ${name}?`, text: `${path} has edits that are not saved. ${what} drops them unless you save first.` };
}

/** The view after a save answered: the file as saved, or why it was not. */
export function afterSave(view: FileView, answer: WorktreeFileWriteResult): FileView {
	switch (answer.outcome) {
		case "saved":
			// The file is what was just saved, so what happened on disk before is behind it.
			return { ...view, saving: false, saveProblem: null, diskChange: null, result: { outcome: "read", path: answer.path, content: answer.content } };
		case "changed":
			return { ...view, saving: false, saveProblem: { kind: "changed", message: answer.message } };
		case "too-large":
			return { ...view, saving: false, saveProblem: { kind: "failed", message: answer.message } };
		case "missing":
		case "not-a-file":
		case "outside":
			// Every refusal says nothing was written, once.
			return { ...view, saving: false, saveProblem: { kind: "failed", message: /\bsaved\b/.test(answer.message) ? answer.message : `${answer.message} Nothing was saved.` } };
		case "not-listed":
		case "failed":
			return { ...view, saving: false, saveProblem: { kind: "failed", message: answer.message } };
	}
}

/**
 * The question before quitting: about the sessions that still run, as the
 * main process counted them, and the files with unsaved edits in the window.
 */
export function describeQuitQuestion(live: number, unsavedPaths: readonly string[], kept = 0, review: string | null = null, groups: Pick<QuitRequest, "multiplexers" | "notSaved"> = {}): { title: string; text: string; stay: string } {
	const files = describeUnsavedFiles(unsavedPaths);
	// The Review tab's line (issue 951), from describeUnsavedReview, follows the files'.
	const unsaved = files === null ? review : review === null ? files : `${files} ${review}`;
	const keeps = describeKeptRunning(kept);
	if (live <= 0) {
		const text = [unsaved, keeps === "" ? null : keeps].filter(part => part !== null).join(" ");
		return { title: "Quit Timber?", text: text === "" ? "Nothing is running." : text, stay: "Keep editing" };
	}
	const sessions = describeQuitRequest(live, kept, groups);
	return { title: sessions.title, text: unsaved === null ? sessions.text : `${sessions.text} ${unsaved}`, stay: "Keep running" };
}
