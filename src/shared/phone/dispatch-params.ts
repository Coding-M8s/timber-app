import { type DispatchIssue, type DispatchRequest, WORKERS_AT_ONCE_MOST, readDispatchRequest } from "../dispatch";
import { type DispatchQueueRequest, QUEUE_LIMIT, readDispatchQueueRequest } from "../dispatch-queue";
import { MAX_NAME_LENGTH, asRecord, limited, only, path } from "./action-params";
import { SHOWN_LENGTH } from "./dispatch-shown";

/**
 * Reads what a phone sent for the calls of issue 1094: dispatching issues,
 * and starting or removing a queued one. Each must be exactly the request
 * below: a key that is not named is refused, so a phone can send no command,
 * prompt, base, or branch. `shown` is a digest of what the phone showed, which
 * the desktop only compares. Pure; a bad shape throws an Error, which the
 * bridge answers as an error without calling the handler.
 */

const nameOrNull = (record: Record<string, unknown>, key: string): string | null => record[key] === null ? null : limited(record, key, MAX_NAME_LENGTH);

/** One issue's choices, as names alone, and the digest of what the phone showed. What the names may be is `readDispatchRequest`'s. */
function issueOf(value: unknown): Omit<DispatchIssue, "tracker"> & { tracker: unknown; shown: string } {
	const record = asRecord(value, "an issue to dispatch");
	only(record, ["tracker", "key", "workflow", "agent", "model", "effort", "shown"], "an issue to dispatch");
	// Left out for the agent's own model and effort (issue 1226).
	const choice = {
		...(Object.hasOwn(record, "model") ? { model: limited(record, "model", MAX_NAME_LENGTH) } : {}),
		...(Object.hasOwn(record, "effort") ? { effort: limited(record, "effort", MAX_NAME_LENGTH) } : {}),
	};
	return { tracker: record.tracker, key: limited(record, "key", MAX_NAME_LENGTH), workflow: nameOrNull(record, "workflow"), agent: nameOrNull(record, "agent"), ...choice, shown: limited(record, "shown", SHOWN_LENGTH) };
}

/** The issues to dispatch, each with a workflow's name or null, an agent's name or null, and what was shown of it, and perhaps the limit. Throws when it is not exactly that. */
export function readDispatchParams(params: unknown): DispatchRequest {
	const record = asRecord(params, "a dispatch");
	only(record, ["repository", "issues", "limit"], "a dispatch");
	const { issues } = record;
	if (!Array.isArray(issues) || issues.length === 0 || issues.length > QUEUE_LIMIT) throw new Error(`The request needs from 1 to ${QUEUE_LIMIT} issues.`);
	const read = issues.map(issueOf);
	const request = readDispatchRequest({ repository: path(record, "repository"), issues: read, ...(Object.hasOwn(record, "limit") ? { limit: record.limit ?? null } : {}) });
	if (request === null) throw new Error(`The request needs issues by tracker and key, none twice, each with a workflow and an agent by name or null, and a limit from 1 to ${WORKERS_AT_ONCE_MOST} or none.`);
	// `readDispatchRequest` keeps what an issue is, never what was shown of it.
	return { ...request, issues: request.issues.map((issue, index) => ({ ...issue, shown: read[index]!.shown })) };
}

/** A model list asked for (issue 1237): a repository and a tool's name, which the desktop checks against its own. */
export function readArenaModelsParams(params: unknown): { repository: string; tool: string } {
	const record = asRecord(params, "a list of models");
	only(record, ["repository", "tool"], "a list of models");
	return { repository: path(record, "repository"), tool: limited(record, "tool", MAX_NAME_LENGTH) };
}

/** Start now or Remove for one queued issue: never the limit alone, nor a new look at what the issues wait for. Throws when it is not exactly that. */
export function readQueueChangeParams(params: unknown): DispatchQueueRequest {
	const record = asRecord(params, "a change to the queue");
	only(record, ["repository", "change"], "a change to the queue");
	const change = asRecord(record.change, "a change to the queue");
	only(change, ["kind", "issue"], "a change to the queue");
	const issue = asRecord(change.issue, "a queued issue");
	// A quick fix is named by its branch alone (issue 1233). A phone can start or remove one, never make one.
	const fix = Object.hasOwn(issue, "branch");
	only(issue, fix ? ["branch"] : ["tracker", "key"], "a queued issue");
	const named = fix ? { branch: limited(issue, "branch", MAX_NAME_LENGTH) } : { tracker: issue.tracker, key: limited(issue, "key", MAX_NAME_LENGTH) };
	const request = readDispatchQueueRequest({ repository: path(record, "repository"), change: { kind: change.kind, issue: named } });
	if (request === null || (request.change.kind !== "start" && request.change.kind !== "remove")) throw new Error("The request needs a change of start or remove, with the issue's tracker and key, or the quick fix's branch.");
	return request;
}
