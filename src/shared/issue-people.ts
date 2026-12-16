import type { IssueTracker } from "./model";
import { readBoardFilterList } from "./board-filters";
import { type IssueSearchFailureReason as IssueListFailureReason, openIssuesRecord } from "./issue-search";
import { type Fields, describeExit, displayText, failureText, isFields } from "./timber-record";

/**
 * Reading the people an issue can be assigned to with `timber __app-issues
 * people`, version 1 of Timber's issue list record (docs/ide-contract.md in
 * the Timber repository, "Assignable people"), for the issues board's
 * Assign to menu. Pure: the main process runs Timber and hands the output
 * here (see src/bun/issue-lists.ts). Assigning one runs `__app-issue-update
 * --assignee` with the person's `id` (./bots.ts, `IssueUpdate`).
 */

/** One person the tracker allows as an assignee. */
export interface IssuePerson {
	/** What the tracker assigns by: a GitHub login, a Jira account ID, or a Linear user ID. */
	id: string;
	/** The name to show: the login on GitHub, else the display name. */
	name: string;
	/** Whether this is the signed-in account; null for everyone when Timber could not read that account. */
	me: boolean | null;
}

/** What Timber answered about who can be assigned, or why there is no answer. */
export type IssuePeopleResult =
	/** In Timber's order, by name, each person once. `truncated`: the tracker has more than Timber read. */
	| { ok: true; outcome: "found"; people: IssuePerson[]; truncated: boolean }
	| { ok: true; outcome: "failed"; reason: IssueListFailureReason; diagnostic: string }
	/** The Timber found cannot list them: it has no `__app-issues`, or no `people` query. */
	| { ok: false; unsupported: true; message: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; unsupported: false; message: string };

/** What to read: a repository in the app's list, by its primary checkout, and the tracker. */
export interface IssuePeopleRequest {
	repository: string;
	tracker: IssueTracker;
}

export const UNSUPPORTED_PEOPLE_MESSAGE = "This Timber cannot list the people an issue can be assigned to. A Timber built from its main branch can.";

const NAME_LIMIT = 100;
const DIAGNOSTIC_LIMIT = 300;
const REASONS: readonly IssueListFailureReason[] = ["offline", "sign-in-needed", "not-configured", "not-found", "forbidden", "failed"];
const COMMAND = "timber __app-issues people";

export function issuePeopleArguments(tracker: IssueTracker): string[] {
	return ["__app-issues", "people", "--tracker", tracker];
}

/** Null when the value is not one person. A blank name shows the ID. */
function readPerson(value: unknown): IssuePerson | null {
	if (!isFields(value) || typeof value.id !== "string" || value.id === "" || typeof value.name !== "string") return null;
	if (!(value.me === null || typeof value.me === "boolean")) return null;
	const name = displayText(value.name.trim(), NAME_LIMIT);
	return { id: value.id, name: name === "" ? displayText(value.id, NAME_LIMIT) : name, me: value.me };
}

const failed = (message: string): IssuePeopleResult => ({ ok: false, unsupported: false, message });
const unreadable = (detail: string) => failed(`${COMMAND} did not answer with a record this app can read: ${detail}.`);

/**
 * Read what one run of `timber __app-issues people --tracker <tracker>`
 * printed. `exitCode` is that process's, or null when it did not exit by
 * itself.
 *
 * A Timber without the query, such as 0.4.0, answers a failed record whose
 * `query` is null, as for any query it does not know, and that is read as
 * unsupported: the board then offers only Assign to me and Unassigned.
 * Otherwise an answer is accepted only when it is one version 1 record of
 * `people` for the tracker asked about, whose outcome, fields, and exit code
 * agree, with every person readable. A person listed twice is kept once,
 * where they first show.
 */
export function readIssuePeopleRecord(stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker): IssuePeopleResult {
	const opened = openIssuesRecord(stdout, stderr, exitCode, UNSUPPORTED_PEOPLE_MESSAGE);
	if (!opened.ok) return opened;
	const { query, outcome } = opened.record;
	// Checked before the tracker: a Timber that does not know the query names no tracker either.
	if (query === null && outcome === "failed" && exitCode === 1) return { ok: false, unsupported: true, message: UNSUPPORTED_PEOPLE_MESSAGE };
	if (query !== "people") return unreadable("it is about another list");
	if (opened.record.tracker !== tracker) return unreadable("it is about another tracker");
	if (outcome !== "found" && outcome !== "failed") return unreadable("its outcome is not one this app knows");
	const expected = outcome === "found" ? 0 : 1;
	if (exitCode !== expected) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	return outcome === "found" ? readFound(opened.record) : readFailed(opened.record);
}

function readFound({ people, issues, sprint, truncated, reason, diagnostic }: Fields): IssuePeopleResult {
	const empty = Array.isArray(issues) && issues.length === 0 && sprint === null && typeof truncated === "boolean";
	if (!empty || reason !== null || diagnostic !== null) return unreadable("its fields do not match its outcome");
	const read = readBoardFilterList(people, readPerson);
	if (read === null) return unreadable("a person in it cannot be read");
	return { ok: true, outcome: "found", people: read, truncated: truncated as boolean };
}

function readFailed({ reason, diagnostic }: Fields): IssuePeopleResult {
	if (typeof reason !== "string" || !(REASONS as readonly string[]).includes(reason) || typeof diagnostic !== "string") return unreadable("its fields do not match its outcome");
	return { ok: true, outcome: "failed", reason: reason as IssueListFailureReason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}

/** The failed answer that says `message`, for a read the app did not hear back about too. */
export { failed as issuePeopleFailed };
