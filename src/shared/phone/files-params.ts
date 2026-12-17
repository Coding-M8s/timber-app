import { relativePathProblem } from "../file-changes";
import type { WorktreeFilesRequest } from "../worktree-file-list";
import type { WorktreeFileRequest } from "../worktree-files";
import { type WorktreeTextSearchRequest, textQueryProblem } from "../worktree-text-search";
import { type WorktreeFolderRequest, folderPathProblem } from "../worktree-folders";
import { MAX_PATH_LENGTH } from "./action-params";
import { isRecord, text } from "./changes-params";

/**
 * Reads what a phone sent for the file browser of issue 822: the entries of
 * one folder, every file's path, and one file as text or as a picture. Each
 * reader answers a fresh object with exactly the keys it knows, so a key a
 * request carries beyond them never reaches the main process. A path is
 * checked here by its words (`relativePathProblem`); the main process checks
 * it again, links included. `readImageFile` is the desktop's call that reads
 * any complete path on the disk when it is asked without a worktree, so a
 * request here must always name one. Pure; a bad shape throws an Error,
 * which the bridge answers as an error without calling the handler.
 * Issue 915 adds `readTextSearchParams`, a search of the text of a
 * worktree's files.
 */

/**
 * The most a phone is sent of a picture, in bytes. A picture over it is
 * answered without its bytes (`data: null`), since the bridge closes a
 * phone's socket when Bun cannot send a message of this size at once (16 MB,
 * and base64 adds a third).
 */
export const MAX_PHONE_IMAGE_BYTES = 5 * 1024 * 1024;

/** The most files a phone is sent in one listing. The list is ordered with the files Git does not ignore first, so the cut takes ignored ones first. */
export const MAX_PHONE_LISTED_FILES = 20_000;

/** A non-empty text of at most `MAX_PATH_LENGTH` code units. */
function place(record: Record<string, unknown>, key: string): string {
	const value = text(record, key);
	if (value === "") throw new Error(`The request needs ${key} as text that is not empty.`);
	if (value.length > MAX_PATH_LENGTH) throw new Error(`The request needs ${key} of at most ${MAX_PATH_LENGTH} characters.`);
	return value;
}

function asRecord(params: unknown, what: string): Record<string, unknown> {
	if (!isRecord(params)) throw new Error(`The request for ${what} needs its fields.`);
	return params;
}

function flag(record: Record<string, unknown>, key: string): boolean {
	const value = record[key];
	if (typeof value !== "boolean") throw new Error(`The request needs ${key} as true or false.`);
	return value;
}

/** One folder of a worktree. `folder` is "" for the worktree's own folder. Throws when it is not exactly that. */
export function readFolderParams(params: unknown): WorktreeFolderRequest {
	const record = asRecord(params, "a folder");
	const folder = text(record, "folder");
	if (folder.length > MAX_PATH_LENGTH) throw new Error(`The request needs folder of at most ${MAX_PATH_LENGTH} characters.`);
	const problem = folderPathProblem(folder);
	if (problem !== null) throw new Error(problem);
	return { repository: place(record, "repository"), worktree: place(record, "worktree"), folder, ignored: flag(record, "ignored") };
}

/** Every file of a worktree. Throws when it is not exactly that. */
export function readFileListParams(params: unknown): WorktreeFilesRequest {
	const record = asRecord(params, "the files");
	return { repository: place(record, "repository"), worktree: place(record, "worktree"), ignored: flag(record, "ignored") };
}

/** One file of a worktree, to read as text or as a picture. Always names a worktree. Throws when it is not exactly that. */
export function readFileParams(params: unknown): WorktreeFileRequest {
	const record = asRecord(params, "a file");
	const path = place(record, "path");
	const problem = relativePathProblem(path);
	if (problem !== null) throw new Error(problem);
	return { repository: place(record, "repository"), worktree: place(record, "worktree"), path };
}

/**
 * A search of the text of a worktree's files (issue 915): the query, refused
 * for the reason `textQueryProblem` gives, and an optional `wholeWord` that
 * must be true or false when present. The key is left out when absent.
 * Throws when it is not exactly that.
 */
export function readTextSearchParams(params: unknown): WorktreeTextSearchRequest {
	const record = asRecord(params, "a text search");
	const query = text(record, "query");
	const problem = textQueryProblem(query);
	if (problem !== null) throw new Error(problem);
	const request: WorktreeTextSearchRequest = { repository: place(record, "repository"), worktree: place(record, "worktree"), query };
	if (record.wholeWord !== undefined) request.wholeWord = flag(record, "wholeWord");
	return request;
}
