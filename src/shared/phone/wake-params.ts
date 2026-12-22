import type { SleepingSessionsRequest, WakeSessionRequest } from "../sleeping-sessions";
import { MAX_PATH_LENGTH } from "./action-params";
import { isRecord, text } from "./changes-params";

/**
 * Reads what a phone sent to list and wake sleeping sessions (issue 1164).
 * Each reader answers a fresh value of exactly the shape it knows. No shape
 * here carries a command, an agent, a conversation, or a restore tag: a
 * session is named by its place and the key it was listed with. Pure; a bad
 * shape throws an Error, which the bridge answers without calling the handler.
 */

/** The most saved sessions a worktree can hold is far below this. */
const MAX_INDEX = 10_000;

function exactly(params: unknown, keys: readonly string[], what: string): Record<string, unknown> {
	if (!isRecord(params) || Object.keys(params).length !== keys.length || !keys.every(key => Object.hasOwn(params, key))) throw new Error(`The request to ${what} needs ${keys.join(", ")} and nothing else.`);
	return params;
}

function place(record: Record<string, unknown>): SleepingSessionsRequest {
	const read = (key: "repository" | "worktree") => {
		const value = text(record, key);
		if (value === "" || value.length > MAX_PATH_LENGTH || /[\0\r\n]/.test(value)) throw new Error(`The request needs ${key} as a path.`);
		return value;
	};
	return { repository: read("repository"), worktree: read("worktree") };
}

/** The worktree to list. Throws when it is not exactly that. */
export function readSleepingSessionsParams(params: unknown): SleepingSessionsRequest {
	return place(exactly(params, ["repository", "worktree"], "list sleeping sessions"));
}

/** The session to wake. Throws when it is not exactly that. */
export function readWakeSessionParams(params: unknown): WakeSessionRequest {
	const record = exactly(params, ["repository", "worktree", "index", "key"], "wake a session");
	const { index } = record;
	if (typeof index !== "number" || !Number.isSafeInteger(index) || index < 0 || index > MAX_INDEX) throw new Error("The request needs index as a session's place in the list.");
	const key = text(record, "key");
	if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("The request needs key as it was listed.");
	return { ...place(record), index, key };
}
