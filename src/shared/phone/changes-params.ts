import type { ChangeArea, FileChangeTarget, FileChangesRequest, FileDiffRequest } from "../file-changes";

/**
 * Reads what a phone sent for readFileChanges and readFileDiff. The phone
 * may ask only for the uncommitted comparison and for the areas that
 * comparison lists, so anything else is refused with a reason instead of
 * being changed into something else. Pure; a bad shape throws an Error,
 * which the bridge answers as an error.
 */

const PHONE_AREAS: readonly ChangeArea[] = ["conflicted", "staged", "unstaged", "untracked"];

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
	if (params.compare !== "uncommitted") throw new Error("A phone may only compare with the last commit (compare: uncommitted).");
	return { repository, worktree, compare: "uncommitted" };
}

/** The request for the diff of one listed file. Throws when it is not exactly that. */
export function readDiffParams(params: unknown): FileDiffRequest {
	const request = readChangesParams(params);
	return { ...request, file: readFileTarget((params as Record<string, unknown>).file) };
}

/** One file of the Uncommitted list as the phone names it. Throws when it is not exactly that. */
export function readFileTarget(file: unknown): FileChangeTarget {
	if (!isRecord(file)) throw new Error("The request needs file with area, path, and previousPath.");
	const area = file.area;
	if (typeof area !== "string" || !PHONE_AREAS.includes(area as ChangeArea)) throw new Error("A phone may only ask for the conflicted, staged, unstaged, or untracked area.");
	const path = text(file, "path");
	const previousPath = file.previousPath;
	if (previousPath !== null && typeof previousPath !== "string") throw new Error("The request needs previousPath as text or null.");
	return { area: area as ChangeArea, path, previousPath };
}
