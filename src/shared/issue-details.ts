import { APP_ISSUE_COMMAND, type Issue, readIssueValue } from "./issues";
import { type AllowedStatus, type IssueDetailsFailure, type IssueStatusesRequest, openIssueDetailsRecord, readAllowedStatuses, unreadableDetails } from "./issue-statuses";
import type { IssueTracker } from "./model";
import { displayText, type Fields, isFields } from "./timber-record";

/**
 * Reading one issue's details for the issues board's details panel, from
 * `timber __app-issue <key> --details`, version 1 of Timber's issue details
 * record (docs/ide-contract.md in the Timber repository). Pure: the main
 * process runs Timber and hands the output here (see
 * src/bun/issue-details.ts). The record is opened as the board's statuses
 * read opens it (./issue-statuses.ts).
 *
 * The description and comments are Markdown written by people on the
 * tracker. They are kept with their line breaks, for the interface to render
 * without raw HTML, and never parsed for meaning here.
 */

/** Which issue to read: a repository in the app's list, by its primary checkout, a tracker, and an issue's key. */
export type IssueDetailsRequest = IssueStatusesRequest;

/** One comment, oldest first. `author` is the person's display name, null for a deleted account or an integration. */
export interface IssueComment {
	id: string;
	author: string | null;
	/** ISO 8601 in UTC, or null when Timber could not read it. */
	createdAt: string | null;
	/** Markdown. */
	body: string;
}

/** One issue as its details panel shows it. Every text is from the tracker: show it as text, and render Markdown without raw HTML. */
export interface IssueDetails extends Issue {
	/** Markdown, or null when the issue has none. */
	description: string | null;
	/** On GitHub, the Status option of the issue's item on `[github].project`; else null. */
	projectStatus: string | null;
	/** The tracker's priority name, or null when it has none or Timber cannot tell. */
	priority: string | null;
	allowedStatuses: AllowedStatus[];
	/** The latest 50, oldest first. */
	comments: IssueComment[];
	/** Whether the issue has older comments than those listed. */
	moreComments: boolean;
}

/** What Timber answered, or why there is no answer. */
export type IssueDetailsResult = { ok: true; outcome: "found"; details: IssueDetails } | IssueDetailsFailure;

export const UNSUPPORTED_DETAILS_MESSAGE = `This Timber has no ${APP_ISSUE_COMMAND} --details. An issue's details need a Timber built from its main branch.`;

/** No description or comment is longer than this; past it, the text is ended with an ellipsis. */
export const DETAILS_TEXT_LIMIT = 65_536;
/** Timber lists the latest 50 comments; anything past this is not a record it would print. */
const COMMENT_COUNT_LIMIT = 100;
const NAME_LIMIT = 100;
const ID_LIMIT = 200;
/** An ISO 8601 time in UTC, as Timber prints one. */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/**
 * A Markdown text from the tracker, made safe to keep: Windows line breaks
 * become `\n`, line breaks and tabs stay, and every other control character
 * becomes U+FFFD, as `displayText` does for one line. Ended with an ellipsis
 * past `DETAILS_TEXT_LIMIT` characters.
 */
export function detailsText(value: string): string {
	const clean = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029]/g, "\uFFFD");
	const characters = Array.from(clean);
	return characters.length > DETAILS_TEXT_LIMIT ? `${characters.slice(0, DETAILS_TEXT_LIMIT - 1).join("")}\u2026` : clean;
}

/** A comment's author: the display name, or null. Undefined when it cannot be read. */
function readAuthor(value: unknown): string | null | undefined {
	if (value === null) return null;
	if (!isFields(value) || typeof value.id !== "string" || typeof value.name !== "string") return undefined;
	const name = displayText(value.name.trim(), NAME_LIMIT);
	return name === "" ? null : name;
}

/** A comment's time: kept when it is an ISO time, else null, as Timber prints null for one it could not read. Undefined when it is not text or null. */
function readTime(value: unknown): string | null | undefined {
	if (value === null) return null;
	if (typeof value !== "string") return undefined;
	return ISO_TIME.test(value) && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** Null when the value is not one comment. */
function readComment(value: unknown): IssueComment | null {
	if (!isFields(value) || typeof value.id !== "string" || typeof value.body !== "string") return null;
	const author = readAuthor(value.author);
	const createdAt = readTime(value.createdAt);
	if (author === undefined || createdAt === undefined) return null;
	return { id: displayText(value.id, ID_LIMIT), author, createdAt, body: detailsText(value.body) };
}

/** The comments of a found issue, or null when any cannot be read. */
function readComments(value: unknown): IssueComment[] | null {
	if (!Array.isArray(value) || value.length > COMMENT_COUNT_LIMIT) return null;
	const comments = value.map(readComment);
	return comments.some(comment => comment === null) ? null : comments as IssueComment[];
}

/** A priority as Timber prints one: its name, or null. Undefined when it cannot be read. */
function readPriority(value: unknown): string | null | undefined {
	if (value === null) return null;
	if (!isFields(value) || typeof value.name !== "string") return undefined;
	const name = displayText(value.name.trim(), NAME_LIMIT);
	return name === "" ? null : name;
}

/** A text that may be absent: kept as `keep` makes it, null when blank. Undefined when it is not text or null. */
function readOptionalText(value: unknown, keep: (text: string) => string): string | null | undefined {
	if (value === null) return null;
	if (typeof value !== "string") return undefined;
	const text = keep(value);
	return text.trim() === "" ? null : text;
}

/** The fields of a found issue beyond the `Issue` part, or null when any cannot be read. */
function readExtras(issue: Fields): Omit<IssueDetails, keyof Issue | "comments"> | null {
	const description = readOptionalText(issue.description, detailsText);
	const projectStatus = readOptionalText(issue.projectStatus, text => displayText(text.trim(), NAME_LIMIT));
	const priority = readPriority(issue.priority);
	const allowedStatuses = readAllowedStatuses(issue);
	const { moreComments } = issue;
	if (description === undefined || projectStatus === undefined || priority === undefined) return null;
	if (allowedStatuses === null || typeof moreComments !== "boolean") return null;
	return { description, projectStatus, priority, allowedStatuses, moreComments };
}

/** The details of a found issue, or why they cannot be read. */
function readFoundIssue(issue: Fields): IssueDetailsResult {
	const shown = readIssueValue(issue);
	if (shown === null) return unreadableDetails("its issue cannot be read");
	const extras = readExtras(issue);
	if (extras === null) return unreadableDetails("its fields cannot be read");
	const comments = readComments(issue.comments);
	if (comments === null) return unreadableDetails("a comment in it cannot be read");
	return { ok: true, outcome: "found", details: { ...shown, ...extras, comments } };
}

/**
 * Read what one run of `timber __app-issue <key> --details --tracker
 * <tracker>` printed: the whole issue, as `openIssueDetailsRecord` opens it,
 * with every part readable. Anything else is a failure, never a guess.
 */
export function readIssueDetailsRecord(stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker, key: string): IssueDetailsResult {
	const opened = openIssueDetailsRecord(stdout, stderr, exitCode, tracker, key, UNSUPPORTED_DETAILS_MESSAGE);
	if (!opened.ok || opened.outcome === "failed") return opened;
	return readFoundIssue(opened.issue);
}
