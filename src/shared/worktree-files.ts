/**
 * Reading and saving one file of a worktree, for the File tab. Pure: the
 * main process opens the file (see src/bun/worktree-files.ts) and decides
 * what its bytes are with these functions, and the mock engine and the tests
 * use them too.
 */

import { relativePathProblem } from "./file-changes";
import { type ImageType, MAX_IMAGE_BYTES, imageTypeOf } from "./image-files";

/** Ask for one file of a worktree in a repository from the app's list. */
export interface WorktreeFileRequest {
	/** The path of the repository's primary checkout, as in the app's list. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	/** Relative to the worktree, with `/` between folders. Never absolute, never stepping out with `..`. */
	path: string;
}

/**
 * Ask for a file anywhere on disk by its complete path, to show it read-only
 * in the File tab. Never saved: `writeWorktreeFile` takes only files inside
 * a worktree.
 */
export interface OutsideFileRequest {
	/** A complete (absolute) path, as a terminal or a link printed it. */
	path: string;
}

/** Whether a path is complete (absolute): from the top of the disk, or a Windows drive, not from some folder. */
export function isCompletePath(path: string): boolean {
	return path.startsWith("/") || path.startsWith("\\") || /^[A-Za-z]:/.test(path);
}

/**
 * A complete path with `.` and `..` worked out, keeping its start (`/`, or a
 * Windows drive) and using its own slash. Null when it is not complete, or
 * has a NUL. `..` at the top stays at the top, as the disk reads it.
 */
export function normalCompletePath(path: string): string | null {
	if (!isCompletePath(path) || path.includes("\0")) return null;
	const drive = /^[A-Za-z]:/.test(path) ? path.slice(0, 2) : "";
	const slash = drive !== "" || (path.startsWith("\\") && !path.includes("/")) ? "\\" : "/";
	const resolved: string[] = [];
	for (const part of path.slice(drive.length).split(/[\\/]/)) {
		if (part === "" || part === ".") continue;
		if (part === "..") resolved.pop();
		else resolved.push(part);
	}
	return `${drive}${slash}${resolved.join(slash)}`;
}

/** A file larger than this is not shown. It is read up to one byte past it, so a growing file cannot slip by. */
export const MAX_FILE_BYTES = 1024 * 1024;
/** A file with more lines than this is not shown, so drawing it cannot freeze the window. */
export const MAX_FILE_LINES = 20_000;

/** What a file's bytes are, as the viewer shows them. */
export type FileContent =
	| { kind: "text"; text: string; lines: number }
	/** A NUL byte, or bytes that are not UTF-8. */
	| { kind: "binary" }
	/** More than `MAX_FILE_BYTES` or `MAX_FILE_LINES`. `bytes` is the size the file had when it was looked at. */
	| { kind: "too-large"; bytes: number; lines: number | null }
	/**
	 * A picture, as only `readImageFile` answers: its type, its size, and its
	 * bytes in base64, or null when it is over `MAX_IMAGE_BYTES`.
	 */
	| { kind: "image"; type: ImageType; bytes: number; data: string | null };

export type WorktreeFileResult =
	/**
	 * `path` is the file's path relative to the worktree, as asked. `image` is
	 * the kind of image the file's opening bytes are, when they are one, so
	 * the File tab reads the picture with `readImageFile`; `content` is what
	 * the bytes are as text all the same.
	 */
	| { outcome: "read"; path: string; content: FileContent; image?: ImageType }
	/** Nothing is at that path. */
	| { outcome: "missing"; path: string; message: string }
	/** Something is there, but not a plain file: a folder, a device, or a pipe. */
	| { outcome: "not-a-file"; path: string; message: string }
	/**
	 * The path, or the link it is, leads outside the worktree. `target` is the
	 * real path a link inside the worktree leads to, when that is outside it,
	 * so the window can open that file read-only (`readFileOutside`).
	 */
	| { outcome: "outside"; path: string; message: string; target?: string }
	/** The repository is not in the app's list, Timber does not list the worktree, or its folder is gone. */
	| { outcome: "not-listed"; message: string }
	| { outcome: "failed"; message: string };

/** How many lines a text has, counted as an editor counts them: a last line without a new line still counts, an empty text has none. */
export function countLines(text: string): number {
	if (text === "") return 0;
	let count = 1;
	for (let index = text.indexOf("\n"); index !== -1; index = text.indexOf("\n", index + 1)) count++;
	return text.endsWith("\n") ? count - 1 : count;
}

/** The lines of a text to draw, without the empty one after a final new line. */
export function textLines(text: string): string[] {
	if (text === "") return [];
	const lines = text.split(/\r?\n/);
	if (lines.at(-1) === "") lines.pop();
	return lines;
}

/**
 * What a file is, from its first bytes. `size` is the size the file had,
 * which can be more than `bytes` holds when only the start was read.
 */
export function fileContentOf(bytes: Uint8Array, size: number): FileContent {
	if (bytes.includes(0)) return { kind: "binary" };
	if (size > MAX_FILE_BYTES || bytes.length > MAX_FILE_BYTES) return { kind: "too-large", bytes: Math.max(size, bytes.length), lines: null };
	let text: string;
	try {
		text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
	} catch {
		return { kind: "binary" };
	}
	const lines = countLines(text);
	if (lines > MAX_FILE_LINES) return { kind: "too-large", bytes: bytes.length, lines };
	return { kind: "text", text, lines };
}

/** The answer of a read of a file's first bytes: what they are as text, and the kind of image they are, if one. */
export function readAnswer(path: string, bytes: Uint8Array, size: number): WorktreeFileResult {
	const image = imageTypeOf(bytes);
	return { outcome: "read", path, content: fileContentOf(bytes, size), ...(image === null ? {} : { image }) };
}

/** Bytes as base64, in pieces, so a large image does not overflow the call stack. */
export function base64Of(bytes: Uint8Array): string {
	let binary = "";
	for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
	return btoa(binary);
}

/**
 * What a file read as an image is: the picture, with its bytes, when its
 * opening bytes are an image the File tab shows and it is not over
 * `MAX_IMAGE_BYTES`; the picture without bytes when it is; otherwise, as
 * when it was written over with something else since, what its first bytes
 * are as text. `bytes` may hold only the start when `size` is over the limit.
 */
export function imageContentOf(bytes: Uint8Array, size: number): FileContent {
	const type = imageTypeOf(bytes);
	if (type === null) return fileContentOf(bytes.subarray(0, MAX_FILE_BYTES + 1), size);
	if (size > MAX_IMAGE_BYTES || bytes.length > MAX_IMAGE_BYTES) return { kind: "image", type, bytes: Math.max(size, bytes.length), data: null };
	return { kind: "image", type, bytes: bytes.length, data: base64Of(bytes) };
}

/** Folders split by either slash, so a Windows path is read as one too. */
const parts = (path: string) => path.split(/[\\/]/).filter(part => part !== "");

/**
 * A path from a terminal or elsewhere as a path relative to the worktree,
 * with `/` between folders, or null when it is not one: empty, stepping out
 * of the worktree, or absolute and not inside it. A relative path is taken
 * from the worktree's folder; `./` and `name/../` are worked out first.
 * Only words: the main process checks again, links included.
 */
export function worktreeRelativePath(worktree: string, path: string): string | null {
	if (path === "" || path.includes("\0")) return null;
	const rest = isCompletePath(path) ? partsInside(worktree, path) : parts(path);
	const resolved = rest === null ? null : resolveParts(rest);
	if (resolved === null || resolved.length === 0) return null;
	const relative = resolved.join("/");
	return relativePathProblem(relative) === null ? relative : null;
}

/** The parts of an absolute path below the worktree, or null when it is not inside it. Drive letters match in any case. */
function partsInside(worktree: string, path: string): string[] | null {
	const base = parts(worktree);
	const given = parts(path);
	const windowsPath = /^[A-Za-z]:/.test(worktree);
	const same = (a: string, b: string) => windowsPath ? a.toLowerCase() === b.toLowerCase() : a === b;
	if (given.length <= base.length || !base.every((part, index) => same(part, given[index]!))) return null;
	return given.slice(base.length);
}

/** The parts with `.` and `..` worked out, or null when a `..` steps out. */
function resolveParts(rest: readonly string[]): string[] | null {
	const resolved: string[] = [];
	for (const part of rest) {
		if (part === ".") continue;
		if (part !== "..") resolved.push(part);
		else if (resolved.length === 0) return null;
		else resolved.pop();
	}
	return resolved;
}

/**
 * Save new text into one file of a worktree, from the File tab's edit mode.
 * Only a file that is there already, and only that file.
 */
export interface WorktreeFileWriteRequest extends WorktreeFileRequest {
	/** The whole new text, as it goes on disk, line endings included. */
	text: string;
	/**
	 * The text the window read and edited from, as `readWorktreeFile` gave
	 * it. When the file holds something else now, nothing is written, so a
	 * change made meanwhile, as by an agent, is not overwritten unasked.
	 * Null overwrites whatever is there.
	 */
	expected: string | null;
}

export type WorktreeFileWriteResult =
	/** The file now holds the text. `content` is the file as read back after the write. */
	| { outcome: "saved"; path: string; content: FileContent }
	/** The file holds something other than `expected`, so nothing was written. `content` is what it holds now. */
	| { outcome: "changed"; path: string; content: FileContent; message: string }
	/** The text is over `MAX_FILE_BYTES` or `MAX_FILE_LINES`, so the viewer could not open it again. Nothing was written. */
	| { outcome: "too-large"; path: string; message: string }
	| Exclude<WorktreeFileResult, { outcome: "read" }>;

/** Whether a file is Markdown, by its name, so the File tab shows it rendered as well as its source. */
export function isMarkdownPath(path: string): boolean {
	return /\.(md|markdown)$/i.test(path);
}

/**
 * Whether a text ends its lines with CR LF throughout. The editor gives back
 * plain new lines, so such a text is edited with them and saved with CR LF
 * again (`textToSave`).
 */
export function usesCrLf(text: string): boolean {
	const crlf = text.split("\r\n").length - 1;
	return crlf > 0 && crlf === text.split("\n").length - 1;
}

/**
 * Why a text may not be edited here, or null when it may: its line endings
 * could not be saved as they were. The editor turns every CR LF and lone CR
 * into a plain new line, and a save puts back one kind of ending for the
 * whole file, so a file that mixes CR LF with LF, or has a lone CR, would
 * come back changed on lines nobody touched.
 */
export function lineEndingProblem(text: string): string | null {
	const lf = text.split("\n").length - 1;
	const crlf = text.split("\r\n").length - 1;
	const cr = text.split("\r").length - 1;
	if (cr > crlf) return "It has a carriage return that does not end a line, which editing here would change.";
	if (crlf > 0 && crlf < lf) return "Its lines end in both CR LF and LF, and saving here would make them all one kind.";
	return null;
}

/** The text a file is edited as: its lines ended by plain new lines. */
export function editableText(text: string): string {
	return text.replace(/\r\n/g, "\n");
}

/** The text to save from an edited one, with the line endings the file had when it was read. */
export function textToSave(original: string, edited: string): string {
	const plain = edited.replace(/\r\n/g, "\n");
	return usesCrLf(original) ? plain.replace(/\n/g, "\r\n") : plain;
}

/** What ends a save that was refused. */
export const NOT_SAVED = "Nothing was saved.";

/**
 * The answer when the file on disk is no longer the text the editor opened
 * (`expected`), so saving would write over a change made elsewhere, or null
 * when it may be saved. With `expected` null, the editor saves over whatever
 * is there. The main process and the mock engine both ask this of what they
 * read just before writing.
 */
export function changedOnDisk(path: string, expected: string | null, now: FileContent): Extract<WorktreeFileWriteResult, { outcome: "changed" }> | null {
	if (expected === null || (now.kind === "text" && now.text === expected)) return null;
	return { outcome: "changed", path, content: now, message: `${path} changed on disk since it was opened. ${NOT_SAVED}` };
}

/** Why a text may not be saved, or null when it may: over the limits the viewer reads. */
export function textToSaveProblem(text: string): string | null {
	const bytes = new TextEncoder().encode(text).length;
	if (bytes > MAX_FILE_BYTES) return `The text is ${Math.ceil(bytes / 1024)} KB; files up to ${MAX_FILE_BYTES / 1024} KB can be saved here.`;
	const lines = countLines(text);
	if (lines > MAX_FILE_LINES) return `The text has ${lines.toLocaleString("en-US")} lines; files up to ${MAX_FILE_LINES.toLocaleString("en-US")} lines can be saved here.`;
	return null;
}
