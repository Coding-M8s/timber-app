import { type QuickOpenRow, RECENT_HEADING, findFiles, recentFirst } from "../mainview/find-files";
import type { FolderListing, WorktreeTree } from "../mainview/file-tree";
import { MAX_PHONE_IMAGE_BYTES } from "../shared/phone/files-params";
import type { ListedFile } from "../shared/worktree-file-list";
import { MAX_FILE_BYTES, MAX_FILE_LINES, type WorktreeFileResult } from "../shared/worktree-files";

/**
 * What the Files tab and the File screen say (issue 822), as plain functions
 * so they are tested without a page: the sentences for a file that is not
 * shown, the search's rows and lines, and what stands where the tree has no
 * rows yet. The sentences are the phone's own: the desktop's tell a person
 * to open the file in their editor or by its complete path, which a phone
 * cannot do.
 */

/** At most this many files show for a search, as in quick open. */
export const SEARCH_LIMIT = 50;

/** A size as a person reads it: bytes up to 1 KB, then KB or MB with one decimal when it is not whole. */
export function sizeLabel(bytes: number): string {
	if (bytes < 1024) return `${bytes} ${bytes === 1 ? "byte" : "bytes"}`;
	const [value, unit] = bytes < 1024 * 1024 ? [bytes / 1024, "KB"] : [bytes / (1024 * 1024), "MB"];
	return `${Number.isInteger(value) ? value : value.toFixed(1)} ${unit}`;
}

/** What the phone says of a picture over its size limit. */
export const phonePictureTooLarge = (bytes: number): string => `This picture is ${sizeLabel(bytes)}. The phone shows pictures up to ${sizeLabel(MAX_PHONE_IMAGE_BYTES)}.`;

/** One line that stands where a file's contents would be, and whether it says something went wrong. */
export interface FileNotice {
	text: string;
	failed: boolean;
}

const notice = (text: string, failed = false): FileNotice => ({ text, failed });

/** Why a file read as text is not shown, or null when it is shown. */
function contentNotice(result: Extract<WorktreeFileResult, { outcome: "read" }>): FileNotice | null {
	const { content } = result;
	switch (content.kind) {
		case "text":
			return content.lines === 0 ? notice("Empty file") : null;
		case "binary":
			return notice("Binary file, not shown");
		case "too-large":
			return notice(tooLarge(content.bytes, content.lines));
		case "image":
			return content.data === null ? notice(phonePictureTooLarge(content.bytes)) : null;
	}
}

function tooLarge(bytes: number, lines: number | null): string {
	const limits = `The phone shows files up to ${sizeLabel(MAX_FILE_BYTES)} and ${MAX_FILE_LINES.toLocaleString("en-US")} lines.`;
	const size = lines === null ? sizeLabel(bytes) : `${lines.toLocaleString("en-US")} lines`;
	return `Too large to show: this file is ${size}. ${limits}`;
}

/**
 * Why a file's answer shows no contents, or null when it shows them. A file
 * that is a picture is judged by the answer of the picture's own read.
 */
export function previewNotice(result: WorktreeFileResult): FileNotice | null {
	switch (result.outcome) {
		case "read":
			return contentNotice(result);
		case "missing":
			return notice("This file is not in the worktree any more. It may have been moved or deleted.");
		case "not-a-file":
			return notice("This is not a plain file, so there is nothing to show.");
		case "outside":
			return notice("This path leads outside the worktree, so it is not shown.", true);
		case "not-listed":
			return notice("Timber does not list this worktree any more, so the file was not read.", true);
		case "failed":
			return notice(`The file could not be read. ${result.message}`, true);
	}
}

/** What the File screen shows from its read. */
export interface FileView {
	/** No answer yet and no failure. */
	loading: boolean;
	/** The answer to draw, or null. */
	result: WorktreeFileResult | null;
	/** Stands in place of the contents, when there are none to draw. */
	notice: FileNotice | null;
	/** Why a re-read failed, shown above what stays on screen. */
	kept: string | null;
}

/**
 * The File screen's view of its read: the last answer, why the latest read
 * failed, if it did. A failed re-read keeps the answer and says why above it;
 * a failed first read is the notice.
 */
export function fileView(result: WorktreeFileResult | null, problem: string | null): FileView {
	if (result === null) return { loading: problem === null, result: null, notice: problem === null ? null : notice(`The file could not be read. ${problem}`, true), kept: null };
	return { loading: false, result, notice: previewNotice(result), kept: problem };
}

/** The picture's caption: its kind and size. */
export function pictureCaption(type: string, bytes: number): string {
	return `${type.toUpperCase()} · ${sizeLabel(bytes)}`;
}

/** What the search has read of the worktree's files. */
export interface FileListRead {
	/** The listing as last read, kept while it is read again. Null before the first answer. */
	files: readonly ListedFile[] | null;
	/** False when some files are not listed (see `MAX_PHONE_LISTED_FILES`). */
	complete: boolean;
	/** Why the last read failed, or null. */
	problem: string | null;
	reading: boolean;
}

export const unreadList = (): FileListRead => ({ files: null, complete: true, problem: null, reading: false });

/** What the Files tab shows for the text in the search field. */
export interface SearchView {
	rows: QuickOpenRow[];
	/** Stands in place of rows, when there are none. */
	line: string | null;
	/** Whether `line` says something went wrong. */
	failed: boolean;
	/** A line under the rows: some files are not searched. */
	note: string | null;
	/** A heading over the rows, or null: "Recently opened" while nothing is typed. */
	heading: string | null;
}

export const INCOMPLETE_LIST_NOTE = "Some files are not listed, so a file may be missing from these matches.";

export const NO_RECENT_LINE = "Files you open show here.";

/** The recent files that are still listed, in the order they were opened. Before the list arrives, as they are. */
function listedRecent(files: readonly ListedFile[] | null, recent: readonly string[]): QuickOpenRow[] {
	const shown = files === null ? recent.map(path => ({ path, ignored: false })) : recentPaths(files, recent);
	return findFiles(shown, "", shown.length);
}

function recentPaths(files: readonly ListedFile[], recent: readonly string[]): ListedFile[] {
	const byPath = new Map(files.map(file => [file.path, file] as const));
	return [...new Set(recent)].flatMap(path => byPath.get(path) ?? []);
}

/**
 * What the search by name shows, or the line that stands in place of rows. With nothing typed: the recent files that
 * are still listed, or a line that says where they will show. With text: the matches, the recent files first.
 */
export function searchView(list: FileListRead, text: string, recent: readonly string[] = []): SearchView {
	const note = list.files !== null && !list.complete ? INCOMPLETE_LIST_NOTE : null;
	if (text.trim() === "") {
		const rows = listedRecent(list.files, recent);
		return rows.length === 0
			? { rows, line: NO_RECENT_LINE, failed: false, note: null, heading: null }
			: { rows, line: null, failed: false, note: null, heading: RECENT_HEADING };
	}
	if (list.files === null) {
		return { rows: [], line: list.problem ?? "Listing the files…", failed: list.problem !== null, note: null, heading: null };
	}
	const rows = recentFirst(list.files, recent, text, SEARCH_LIMIT);
	if (rows.length === 0) return { rows, line: `No files match "${text.trim()}".`, failed: false, note, heading: null };
	return { rows, line: null, failed: false, note, heading: null };
}

/** What stands in place of the tree while the worktree's own folder has no entries to draw: reading it, or why it could not be read. Null once there are entries. */
export function rootLine(tree: WorktreeTree): { text: string; failed: boolean } | null {
	const root: FolderListing | undefined = tree.listings[""];
	if (root?.entries) return null;
	if (root?.failure) return { text: root.failure, failed: true };
	return { text: "Reading files…", failed: false };
}
