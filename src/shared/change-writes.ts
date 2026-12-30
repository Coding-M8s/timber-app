/**
 * Whether a stage, unstage, or discard from the Changes view may run, and the
 * command it runs: the decision the main process (../bun/file-changes.ts)
 * and the mock engine (../mainview/engine/mock-file-changes.ts) both make
 * with these functions. Each takes the request and the listing as Git reports
 * it now, and answers a refusal or the plan. Pure, so it is tested without a
 * repository; reading the listing and running the command are the adapters'.
 */

import { type DiscardRequest, canDiscard, discardCommand } from "./discard-files";
import { type FileChange, type FileChangeTarget, relativePathProblem, sameFileChange } from "./file-changes";
import { isNestedRepository, nestedRepositoryNoDiff, nestedRepositoryNotDiscarded, nestedRepositoryNotStaged, requestedPathProblem } from "./nested-repository";
import { type GitCommand, type IndexAction, type IndexWriteRequest, canWriteIndex, indexCommand } from "./index-writes";

/** What ends a refused stage or unstage. */
export const NOT_WRITTEN: Record<IndexAction, string> = { stage: "Nothing was staged.", unstage: "Nothing was unstaged." };

/** What ends a refused discard. */
export const NOT_DISCARDED = "Nothing was discarded.";

/**
 * Whether a write request from the window can be read at all: the repository
 * and the worktree as text, and the command shown as a list of words. Only
 * text becomes an argument, since the request comes over the bridge. A
 * stage, unstage, discard, or commit that cannot be read is "not complete".
 */
export function writeRequestReadable(request: unknown): request is { repository: string; worktree: string; shown: string[] } {
	const { repository, worktree, shown } = (request ?? {}) as { repository?: unknown; worktree?: unknown; shown?: unknown };
	return typeof repository === "string" && typeof worktree === "string" && Array.isArray(shown) && shown.every(word => typeof word === "string");
}

/** Said when `writeRequestReadable` turns a request down, before what was not done. */
export const INCOMPLETE_REQUEST = "The request is not complete.";

/** The Uncommitted list a write is decided against, as Git reports it now. */
export interface ChangeListing {
	files: readonly FileChange[];
	/** Whether the status was too long to read whole: then nothing is written. */
	truncated: boolean;
	/** Whether HEAD names a commit. Before the first commit, unstaging and discarding work differently. */
	hasCommit: boolean;
}

/** The command to run with the listed changes it names, in the request's order, or why nothing may run, ended by what was not done. */
export type ChangeWritePlan = { ok: true; command: GitCommand; files: FileChange[] } | { ok: false; message: string };

/**
 * Why the files a request names cannot be written, or null when there is at
 * least one and each is complete, with paths inside the worktree. A rename's
 * old path is checked as its new one is.
 */
export function requestedFilesProblem(files: readonly FileChangeTarget[]): string | null {
	if (files.length === 0) return "No file was named.";
	for (const file of files) {
		if (typeof file?.path !== "string" || (file.previousPath !== null && typeof file.previousPath !== "string")) return "A file in the request is not complete.";
		const problem = requestedTargetProblem(file);
		if (problem !== null) return problem;
	}
	return null;
}

/**
 * Why one requested change's paths cannot name a listed entry, or null when
 * they can: its path as `requestedPathProblem` checks it, so a nested
 * repository's trailing `/` is allowed, and a rename's old path strictly.
 */
export function requestedTargetProblem(file: FileChangeTarget): string | null {
	return requestedPathProblem(file) ?? (file.previousPath === null ? null : relativePathProblem(file.previousPath));
}

/** Said when a diff request is refused before Git runs, after the reason: what the main process and the mock both say. */
export const NO_CHANGES_READ = "No changes were read.";

/**
 * Why a diff request's file is answered without running Git, or null when
 * Git is asked: its paths name no listed entry, or it is a nested
 * repository, which has no diff (issue 1586).
 */
export function diffTargetProblem(file: FileChangeTarget): string | null {
	const problem = requestedTargetProblem(file);
	if (problem !== null) return `${problem} ${NO_CHANGES_READ}`;
	return isNestedRepository(file) ? nestedRepositoryNoDiff(file.path).text : null;
}

/**
 * The listed change for each requested file, in the request's order, or the
 * first problem `problemOf` finds with a file and its listed change, which
 * is undefined when the file is not listed.
 */
export function listedChanges(
	files: readonly FileChangeTarget[],
	listed: readonly FileChange[],
	problemOf: (file: FileChangeTarget, current: FileChange | undefined) => string | null,
): { ok: true; files: FileChange[] } | { ok: false; message: string } {
	const found: FileChange[] = [];
	for (const file of files) {
		const current = listed.find(candidate => sameFileChange(candidate, file));
		const problem = problemOf(file, current);
		if (problem !== null) return { ok: false, message: problem };
		// problemOf always finds a problem with a file that is not listed; this only narrows the type.
		if (!current) return { ok: false, message: `${file.path} is not listed in this worktree.` };
		found.push(current);
	}
	return { ok: true, files: found };
}

/** Why a requested file cannot be staged or unstaged, given its listed change, or null when it can. */
export function indexWriteProblem(action: IndexAction, file: FileChangeTarget, current: FileChange | undefined): string | null {
	if (!current || !canWriteIndex(action, current.area)) return `${file.path} is no longer ${action === "stage" ? "a change that can be staged" : "staged"} in this worktree.`;
	if (isNestedRepository(current)) return nestedRepositoryNotStaged(current.path);
	return null;
}

/** Why a requested file cannot be discarded, given its listed change, or null when it can. */
export function discardProblem(file: FileChangeTarget, current: FileChange | undefined, hasCommit: boolean): string | null {
	if (!current || !canDiscard(current.area, hasCommit)) return `${file.path} is no longer a change that can be discarded in this worktree.`;
	if (isNestedRepository(current)) return nestedRepositoryNotDiscarded(current.path);
	return null;
}

/**
 * The listed change for each file a request names, after the checks every
 * write makes first: the files are a list (the request comes over the
 * bridge), complete, with paths inside the worktree, and the listing was
 * read whole. Or the first problem.
 */
function listedForWrite(
	request: Pick<IndexWriteRequest, "files">,
	listing: ChangeListing,
	problemOf: (file: FileChangeTarget, current: FileChange | undefined) => string | null,
): { ok: true; files: FileChange[] } | { ok: false; message: string } {
	const files: readonly FileChangeTarget[] = Array.isArray(request?.files) ? request.files : [];
	const problem = requestedFilesProblem(files) ?? (listing.truncated ? "The status of this worktree is too long to read whole." : null);
	return problem === null ? listedChanges(files, listing.files, problemOf) : { ok: false, message: problem };
}

/**
 * The command that stages or unstages the files a request names: every file
 * must be listed now, in a group that can take the action, or nothing runs.
 * The paths come from the listing, never from the request.
 */
export function planIndexWrite(action: IndexAction, request: Pick<IndexWriteRequest, "files">, listing: ChangeListing): ChangeWritePlan {
	const found = listedForWrite(request, listing, (file, current) => indexWriteProblem(action, file, current));
	if (!found.ok) return { ok: false, message: `${found.message} ${NOT_WRITTEN[action]}` };
	return { ok: true, command: indexCommand(action, found.files, listing.hasCommit), files: found.files };
}

/**
 * The command that discards the files a request names: every file must be
 * listed now, all in one group that can be discarded, or nothing runs. An
 * untracked folder, as Git lists a nested repository, is never deleted.
 */
export function planDiscard(request: Pick<DiscardRequest, "files">, listing: ChangeListing): ChangeWritePlan {
	const refuse = (message: string): ChangeWritePlan => ({ ok: false, message: `${message} ${NOT_DISCARDED}` });
	const found = listedForWrite(request, listing, (file, current) => discardProblem(file, current, listing.hasCommit));
	if (!found.ok) return refuse(found.message);
	const planned = discardCommand(found.files, listing.hasCommit);
	return planned.ok ? { ...planned, files: found.files } : refuse(planned.message);
}
