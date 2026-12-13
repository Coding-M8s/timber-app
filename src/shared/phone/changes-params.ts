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

/** The request for the diff of one listed file. Throws when it is not exactly that. */
export function readDiffParams(params: unknown): FileDiffRequest {
	const request = readChangesParams(params);
	return { ...request, file: readFileTarget((params as Record<string, unknown>).file, DIFF_AREAS[request.compare]) };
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
