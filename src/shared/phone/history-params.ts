import type { CommitImageRequest } from "../diff-images";
import { type CommitFileDiffRequest, type CommitFilesRequest, type CommitHistoryRequest, commitFileProblem, historyRequestProblem } from "../commit-history";
import { isCommitHash, relativePathProblem } from "../file-changes";
import { asRecord, only, path } from "./action-params";
import { readImageSide, text } from "./changes-params";

/**
 * Reads what a phone sent for the commit history of issue 818: a page of it,
 * the files of one commit, and one file's diff in it. They are the window's
 * own reads (issue 836), held to what the phone's screens ask: the history of
 * the worktree's own HEAD, never of another branch or of all of them. Commits
 * are named by full hashes only, never by a ref, a range, or another revision
 * expression. The main process checks each request again. Pure; a bad shape
 * throws an Error, which the bridge answers as an error without calling the
 * handler.
 */

/** A page of the commits a worktree's HEAD holds: the first one, or a later one from the commit the first started from. Throws when it is not exactly that. */
export function readCommitHistoryParams(params: unknown): CommitHistoryRequest {
	const record = asRecord(params, "the commit history");
	only(record, ["repository", "worktree", "scope", "ref", "tips", "skip"], "the commit history");
	if (record.scope !== "branch" || record.ref !== null) throw new Error("A phone may only ask for the history of the worktree's own branch (scope: branch, ref: null).");
	const page = { scope: "branch", ref: null, tips: record.tips, skip: record.skip } as Pick<CommitHistoryRequest, "scope" | "ref" | "tips" | "skip">;
	const problem = historyRequestProblem(page);
	if (problem !== null) throw new Error(problem);
	if (page.tips !== null && page.tips.length !== 1) throw new Error("The history of one branch starts from one commit.");
	return { repository: path(record, "repository"), worktree: path(record, "worktree"), ...page };
}

/** The worktree and the commit, by its full hash, of a request for one commit. */
function commitOf(record: Record<string, unknown>): CommitFilesRequest {
	const commit = text(record, "commit");
	if (!isCommitHash(commit)) throw new Error("The request needs commit as a full commit hash, 40 or 64 lowercase hexadecimal characters.");
	return { repository: path(record, "repository"), worktree: path(record, "worktree"), commit };
}

/** A path inside the worktree, as the phone's file calls take one. */
function insidePath(record: Record<string, unknown>, key: string): string {
	const value = path(record, key);
	const problem = relativePathProblem(value);
	if (problem !== null) throw new Error(problem);
	return value;
}

/** The request for the files of one commit. Throws when it is not exactly that. */
export function readCommitFilesParams(params: unknown): CommitFilesRequest {
	const record = asRecord(params, "a commit's files");
	only(record, ["repository", "worktree", "commit"], "a commit's files");
	return commitOf(record);
}

/** The request for one file's diff in a commit: the file as the commit's list names it, with relative paths that never lead out. Throws when it is not exactly that. */
export function readCommitFileDiffParams(params: unknown): CommitFileDiffRequest {
	const record = asRecord(params, "a commit's diff");
	only(record, ["repository", "worktree", "commit", "file"], "a commit's diff");
	const file = asRecord(record.file, "a commit's file");
	only(file, ["kind", "path", "previousPath"], "a commit's file");
	const problem = commitFileProblem(file);
	if (problem !== null) throw new Error(problem);
	const named = { kind: file.kind as CommitFileDiffRequest["file"]["kind"], path: insidePath(file, "path"), previousPath: file.previousPath === null ? null : insidePath(file, "previousPath") };
	return { ...commitOf(record), file: named };
}

/** The request for one side of a commit's picture (issue 1528): the diff's request and the side. Throws when it is not exactly that. */
export function readCommitImageParams(params: unknown): CommitImageRequest {
	const { side, ...diff } = asRecord(params, "a commit's picture");
	return { ...readCommitFileDiffParams(diff), side: readImageSide({ side }) };
}
