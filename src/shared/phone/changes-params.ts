import type { IssueDetailsRequest } from "../issue-details";
import { isIssueKeyOf } from "../issue-statuses";
import type { IssueRequest } from "../issues";
import type { IssueTracker } from "../model";
import type { PullRequestCommentsRequest } from "../pull-request-comments";
import { ISSUE_TRACKERS } from "../timber-ls";
import type { DiffImageSide, FileImageRequest } from "../diff-images";
import type { ChangeArea, Comparison, FileChangeTarget, FileChangesRequest, FileDiffRequest } from "../file-changes";

/**
 * Reads what a phone sent for readFileChanges and readFileDiff. The phone
 * may ask only for the base or the uncommitted comparison and for the areas
 * that comparison lists, so anything else is refused with a reason instead
 * of being changed into something else. The base is never named: the main
 * process uses the one Timber saved for the worktree. Pure; a bad shape throws an Error,
 * which the bridge answers as an error.
 */

/** The areas a write may name: only the Uncommitted list's, never the base's. */
const WRITE_AREAS: readonly ChangeArea[] = ["conflicted", "staged", "unstaged", "untracked"];

/** The areas a diff may be read in, by what the phone compares with. */
const DIFF_AREAS: Record<Comparison, readonly ChangeArea[]> = {
	uncommitted: WRITE_AREAS,
	base: ["conflicted", "base", "untracked"],
};

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export function text(record: Record<string, unknown>, key: string): string {
	const value = record[key];
	if (typeof value !== "string") throw new Error(`The request needs ${key} as text.`);
	return value;
}

/** The request for the changed files of a worktree. Throws when it is not exactly that. */
export function readChangesParams(params: unknown): FileChangesRequest {
	if (!isRecord(params)) throw new Error("The request needs repository, worktree, and compare.");
	const repository = text(params, "repository");
	const worktree = text(params, "worktree");
	const { compare } = params;
	if (compare !== "base" && compare !== "uncommitted") throw new Error("A phone may only compare with the base or the last commit (compare: base or uncommitted).");
	return { repository, worktree, compare };
}

/**
 * A request that names a repository and one of its worktrees, as the pull request comments' and the linked issue's
 * reads do: both text and not empty, and nothing else passed on. Throws when it is not exactly that.
 */
export function readWorktreeRequestParams(params: unknown): PullRequestCommentsRequest & IssueRequest {
	if (!isRecord(params)) throw new Error("The request needs repository and worktree.");
	const repository = text(params, "repository");
	const worktree = text(params, "worktree");
	if (repository === "") throw new Error("The request needs repository as text that is not empty.");
	if (worktree === "") throw new Error("The request needs worktree as text that is not empty.");
	return { repository, worktree };
}

/** The request for an issue's details: a repository, one of the three trackers, and a key of that tracker's shape. Throws when it is not exactly that. */
export function readIssueDetailsParams(params: unknown): IssueDetailsRequest {
	if (!isRecord(params)) throw new Error("The request needs repository, tracker, and key.");
	const repository = text(params, "repository");
	if (repository === "") throw new Error("The request needs repository as text that is not empty.");
	const tracker = text(params, "tracker");
	if (!(ISSUE_TRACKERS as readonly string[]).includes(tracker)) throw new Error("The request needs tracker as github, jira, or linear.");
	const key = text(params, "key");
	if (!isIssueKeyOf(tracker as IssueTracker, key)) throw new Error("The request needs key in the shape of that tracker's issue keys.");
	return { repository, tracker: tracker as IssueTracker, key };
}

/** The request for the diff of one listed file. Throws when it is not exactly that. */
export function readDiffParams(params: unknown): FileDiffRequest {
	const request = readChangesParams(params);
	return { ...request, file: readFileTarget((params as Record<string, unknown>).file, DIFF_AREAS[request.compare]) };
}

/** The side of a diff whose picture is asked for. Throws when it is neither. */
export function readImageSide(params: unknown): DiffImageSide {
	const side = isRecord(params) ? params.side : undefined;
	if (side !== "before" && side !== "after") throw new Error("The request needs side as before or after.");
	return side;
}

/** The request for one side of a listed file's picture: the diff's request and the side. Throws when it is not exactly that. */
export function readFileImageParams(params: unknown): FileImageRequest {
	return { ...readDiffParams(params), side: readImageSide(params) };
}

/** One file as the phone names it, in one of `areas`, which are the Uncommitted list's unless given. Throws when it is not exactly that. */
export function readFileTarget(file: unknown, areas: readonly ChangeArea[] = WRITE_AREAS): FileChangeTarget {
	if (!isRecord(file)) throw new Error("The request needs file with area, path, and previousPath.");
	const area = file.area;
	if (typeof area !== "string" || !areas.includes(area as ChangeArea)) throw new Error(`A phone may only ask for the ${areas.join(", ")} area here.`);
	const path = text(file, "path");
	const previousPath = file.previousPath;
	if (previousPath !== null && typeof previousPath !== "string") throw new Error("The request needs previousPath as text or null.");
	return { area: area as ChangeArea, path, previousPath };
}
