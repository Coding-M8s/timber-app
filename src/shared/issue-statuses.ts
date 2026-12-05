import { issueLinkSelector } from "./issue-trackers";
import { APP_ISSUE_COMMAND, type IssueStatusCategory } from "./issues";
import type { IssueTracker } from "./model";
import { describeExit, displayText, failureText, type Fields, isFields, openRecord } from "./timber-record";

/**
 * Reading the statuses one issue can move to, from `timber __app-issue <key>
 * --details`, version 1 of Timber's issue details record
 * (docs/ide-contract.md in the Timber repository). Pure: the main process
 * runs Timber and hands the output here (see src/bun/issue-statuses.ts).
 *
 * The issues board reads them once for a GitHub Project: there they are the
 * options of the Project's Status field in board order, the same for every
 * issue on it, and they become the board's columns. Only `allowedStatuses`
 * is kept; the rest of the record (description, comments, priority) is for
 * the issue's details, read elsewhere.
 */
export const SUPPORTED_ISSUE_DETAILS_SCHEMA_VERSION = 1;

/** The details command's arguments. The key has the whole shape of the tracker's issue, so it never reads as an option. */
export function issueDetailsArguments(tracker: IssueTracker, key: string): string[] {
	return ["__app-issue", key, "--details", "--tracker", tracker];
}

/** Which issue to read the statuses of: a repository in the app's list, by its primary checkout, a tracker, and an issue's key. */
export interface IssueStatusesRequest {
	repository: string;
	tracker: IssueTracker;
	key: string;
}

/** Whether a request names an issue Timber can read: the key has the whole shape of the tracker's issue. */
export const isIssueKeyOf = (tracker: IssueTracker, key: string) => issueLinkSelector(tracker, key) !== null;

/**
 * One status, as the tracker spells it. On GitHub a Project's options have
 * no category of their own: Timber calls the first `open`, the last
 * `closed`, and those between `in-progress`.
 */
export interface AllowedStatus {
	name: string;
	category: IssueStatusCategory;
}

/**
 * Why Timber could not read the issue: those of `__app-issue`, and
 * `not-configured` when no tracker applies or the Project has no Status
 * field. Without the `read:project` scope GitHub's answer is `forbidden`.
 */
export type IssueStatusesFailureReason = "offline" | "sign-in-needed" | "not-configured" | "not-found" | "forbidden" | "failed";

/** What Timber answered, or why there is no answer. */
export type IssueStatusesResult =
	| { ok: true; outcome: "found"; statuses: AllowedStatus[] }
	| { ok: true; outcome: "failed"; reason: IssueStatusesFailureReason; diagnostic: string }
	/** The Timber found has no `__app-issue --details`. */
	| { ok: false; unsupported: true; message: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; unsupported: false; message: string };

export const UNSUPPORTED_STATUSES_MESSAGE = `This Timber has no ${APP_ISSUE_COMMAND} --details. Columns by a GitHub Project's Status need a Timber built from its main branch.`;

const CATEGORIES: readonly IssueStatusCategory[] = ["open", "in-progress", "closed"];
const REASONS: readonly IssueStatusesFailureReason[] = ["offline", "sign-in-needed", "not-configured", "not-found", "forbidden", "failed"];
const DIAGNOSTIC_LIMIT = 300;
/** Timber takes status names of at most 100 characters. */
const NAME_LIMIT = 100;
/** No workflow or Project has more statuses than this. Anything past it is not a record Timber would print. */
const STATUS_COUNT_LIMIT = 100;
/** A Timber older than `--details` rejects the option, with no record. */
const DETAILS_UNKNOWN_TO_TIMBER = /^error: unknown option '--details'/m;

const oneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);
const failed = (message: string): IssueStatusesResult => ({ ok: false, unsupported: false, message });
const unreadable = (detail: string) => failed(`${APP_ISSUE_COMMAND} --details did not answer with a record this app can read: ${detail}.`);

/** Null when the value is not one status. */
function readStatus(value: unknown): AllowedStatus | null {
	if (!isFields(value) || typeof value.name !== "string" || value.name.trim() === "" || !oneOf(CATEGORIES, value.category)) return null;
	return { name: displayText(value.name, NAME_LIMIT), category: value.category };
}

/** The key as Timber checks it: a Jira or Linear key in upper case. */
const checkedKey = (tracker: IssueTracker, key: string) => tracker === "github" ? key : key.toUpperCase();

/**
 * Read what one run of `timber __app-issue <key> --details --tracker
 * <tracker>` printed. `exitCode` is that process's, or null when it did not
 * exit by itself.
 *
 * Timber exits with 0 for found and with 1 for failed, printing its record
 * either way. An answer is accepted only when it is one version 1 record of
 * the issue and tracker asked about, whose outcome, fields, and exit code
 * agree, with every status readable. Anything else is a failure, never a
 * guess.
 */
export function readIssueStatusesRecord(stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker, key: string): IssueStatusesResult {
	if (exitCode === 1 && stdout.trim() === "" && DETAILS_UNKNOWN_TO_TIMBER.test(stderr)) return { ok: false, unsupported: true, message: UNSUPPORTED_STATUSES_MESSAGE };
	const opened = openRecord(stdout, stderr, exitCode, `${APP_ISSUE_COMMAND} --details`, SUPPORTED_ISSUE_DETAILS_SCHEMA_VERSION);
	if (!opened.ok) return failed("message" in opened ? opened.message : `${APP_ISSUE_COMMAND} --details did not answer with a record this app can read: ${opened.detail}.`);
	const { record } = opened;
	if (record.key !== checkedKey(tracker, key)) return unreadable("it is about another issue");
	if (record.tracker !== tracker) return unreadable("it is about another tracker");
	const { outcome } = record;
	if (outcome !== "found" && outcome !== "failed") return unreadable("its outcome is not one this app knows");
	if (exitCode !== (outcome === "failed" ? 1 : 0)) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	return outcome === "failed" ? readFailedDetails(record) : readFoundDetails(record);
}

function readFailedDetails(record: Fields): IssueStatusesResult {
	const { issue, reason, diagnostic } = record;
	if (issue !== null || !oneOf(REASONS, reason) || typeof diagnostic !== "string") return unreadable("its fields do not match its outcome");
	return { ok: true, outcome: "failed", reason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}

function readFoundDetails(record: Fields): IssueStatusesResult {
	const { issue, reason, diagnostic } = record;
	if (reason !== null || diagnostic !== null || !isFields(issue)) return unreadable("its fields do not match its outcome");
	const { allowedStatuses } = issue;
	if (!Array.isArray(allowedStatuses) || allowedStatuses.length > STATUS_COUNT_LIMIT) return unreadable("its statuses cannot be read");
	const statuses = allowedStatuses.map(readStatus);
	if (statuses.some(status => status === null)) return unreadable("a status in it cannot be read");
	return { ok: true, outcome: "found", statuses: statuses as AllowedStatus[] };
}
