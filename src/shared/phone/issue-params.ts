import type { IssueUpdate, IssueUpdateResult } from "../bots";
import type { IssueCreateRequest, IssueCreateResult } from "../issue-create";
import type { IssuePeopleRequest } from "../issue-people";
import { isIssueKeyOf } from "../issue-statuses";
import type { IssueTracker } from "../model";
import { MAX_BODY_LENGTH, MAX_NAME_LENGTH, asRecord, limited, only, path, readIssueMoveParams, readMoveSupportParams, trackerOf } from "./action-params";

/**
 * What a phone sends to make an issue, comment on one, and assign one (issue
 * 1166), taken only in these shapes. Pure; a bad shape throws an Error,
 * which the bridge answers without calling the handler.
 *
 * A create and a comment carry an `attempt`, an id the page makes for one
 * press of the button. The desktop runs an attempt once: after a lost
 * answer the page asks how it went (`readIssueAttempt`) and never sends the
 * write again (src/bun/phone-attempts.ts).
 */

/** How an attempt went: `unknown` when the desktop never got it, or started again since. */
export type IssueAttempt =
	| { state: "ended"; result: IssueCreateResult | IssueUpdateResult }
	| { state: "failed"; message: string }
	| { state: "unknown" };

/** The window's two issue writes as the page makes them, with the attempt they are, and how an earlier one went. */
export interface PhoneIssueWrites {
	createIssue(repository: string, request: IssueCreateRequest, attempt?: string): Promise<IssueCreateResult>;
	updateIssue(repository: string, key: string, update: IssueUpdate, attempt?: string): Promise<IssueUpdateResult>;
	/** How an attempt went, once it ended. Changes nothing. */
	readIssueAttempt(attempt: string): Promise<IssueAttempt>;
}

/** How long the page waits for a create, as long as the window: the desktop waits up to 120 seconds for Timber. */
export const ISSUE_CREATE_WAIT_MS = 150_000;

const ATTEMPT = /^[A-Za-z0-9_-]{16,64}$/;

/** The id of an attempt, as the page makes one. */
export function readIssueAttemptParams(params: unknown): string {
	if (typeof params !== "string" || !ATTEMPT.test(params)) throw new Error("The request needs attempt as an id of 16 to 64 letters and digits.");
	return params;
}

/** Text a command line can carry: at most `limit` characters, not blank, with no NUL. */
function argument(record: Record<string, unknown>, key: string, limit: number): string {
	const value = limited(record, key, limit);
	if (value.includes("\0")) throw new Error(`The request needs ${key} without a NUL character.`);
	return value;
}

/** Whose issues' people to list. Throws when it is not exactly that. */
export const readIssuePeopleParams = (params: unknown): IssuePeopleRequest => readMoveSupportParams(params);

/** Whether a part of a new issue was left out, or is the one word a phone may send for it. */
function isOnly(value: unknown, word: string, key: string): boolean {
	if (value === undefined) return false;
	if (value !== word) throw new Error(`A phone sends ${key} only as ${word}.`);
	return true;
}

/** A new issue: its tracker, title, and description, assigned to the person or put in the current sprint or not, and nothing else. */
export function readIssueCreateParams(params: unknown): { repository: string; request: IssueCreateRequest & { tracker: IssueTracker }; attempt: string } {
	const record = asRecord(params, "a new issue");
	only(record, ["repository", "request", "attempt"], "a new issue");
	const asked = asRecord(record.request, "a new issue");
	only(asked, ["tracker", "title", "body", "assignee", "sprint"], "a new issue");
	const { body } = asked;
	if (typeof body !== "string" || body.length > MAX_BODY_LENGTH) throw new Error(`The request needs body as text of at most ${MAX_BODY_LENGTH} characters.`);
	const request: IssueCreateRequest & { tracker: IssueTracker } = { tracker: trackerOf(asked), title: argument(asked, "title", MAX_NAME_LENGTH), body };
	if (isOnly(asked.assignee, "me", "assignee")) request.assignee = "me";
	if (isOnly(asked.sprint, "current", "sprint")) request.sprint = "current";
	return { repository: path(record, "repository"), request, attempt: readIssueAttemptParams(record.attempt) };
}

/** What a phone may change of an issue: its status, a comment more, or who it is assigned to, one at a time, with the tracker always named. */
export interface PhoneIssueUpdate {
	repository: string;
	key: string;
	update: IssueUpdate & { tracker: IssueTracker };
	/** Only with a comment: the others may run twice and change nothing more. */
	attempt?: string;
}

/** A comment on an issue, or who it is assigned to. Throws when it is not exactly one of them. */
function readCommentOrAssignee(params: unknown): PhoneIssueUpdate {
	const record = asRecord(params, "an issue's change");
	const update = asRecord(record.update, "an issue's change");
	const commenting = "comment" in update;
	const what = commenting ? "a comment" : "an assignee";
	only(record, commenting ? ["repository", "key", "update", "attempt"] : ["repository", "key", "update"], what);
	only(update, ["tracker", commenting ? "comment" : "assignee"], what);
	const tracker = trackerOf(update);
	const key = limited(record, "key", MAX_NAME_LENGTH);
	if (!isIssueKeyOf(tracker, key)) throw new Error("The request needs key in the shape of that tracker's issue keys.");
	const issue = { repository: path(record, "repository"), key };
	if (commenting) return { ...issue, update: { tracker, comment: argument(update, "comment", MAX_BODY_LENGTH) }, attempt: readIssueAttemptParams(record.attempt) };
	return { ...issue, update: { tracker, assignee: argument(update, "assignee", MAX_NAME_LENGTH) } };
}

const has = (value: unknown, key: string): boolean => typeof value === "object" && value !== null && key in value;

/** One change of an issue. Throws when it is not exactly a move (issue 919), a comment, or an assignment. */
export function readIssueUpdateParams(params: unknown): PhoneIssueUpdate {
	const update = has(params, "update") ? (params as { update: unknown }).update : null;
	return has(update, "comment") || has(update, "assignee") ? readCommentOrAssignee(params) : readIssueMoveParams(params);
}

/** The permission a change of an issue needs, once its params were read: a move needs none (issue 919). */
export const issueUpdatePermission = (params: unknown): "issues" | null => {
	const { update } = params as PhoneIssueUpdate;
	return update.comment === undefined && update.assignee === undefined ? null : "issues";
};
