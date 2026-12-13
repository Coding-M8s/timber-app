import { MAX_PATH_LENGTH } from "./action-params";
import { isRecord } from "./changes-params";

/** The worktree a phone shows, and wants to hear edits of (issue 867). */
export interface WatchedWorktree {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path. */
	worktree: string;
}

function path(record: Record<string, unknown>, key: string): string {
	const value = record[key];
	if (typeof value !== "string" || value === "") throw new Error(`The request needs ${key} as text.`);
	if (value.length > MAX_PATH_LENGTH) throw new Error(`${key} is longer than a path may be.`);
	return value;
}

/**
 * Reads what a phone sent to watch a worktree: its repository and worktree, or
 * null to stop watching. Nothing else is kept. Whether the main process lists
 * the worktree is decided there, where it is checked again. Pure; a bad shape
 * throws an Error, which the bridge answers as an error.
 */
export function readWatchWorktreeParams(params: unknown): WatchedWorktree | null {
	if (params === null) return null;
	if (!isRecord(params)) throw new Error("The request needs repository and worktree, or null.");
	return { repository: path(params, "repository"), worktree: path(params, "worktree") };
}
