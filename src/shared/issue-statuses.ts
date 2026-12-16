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
 * is kept here; the whole record is read for the issue's details panel in
 * ./issue-details.ts, through the same `openIssueDetailsRecord`.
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

/** Why a details record gives no issue: Timber's reason, or no answer at all. Shared by every read of the record. */
export type IssueDetailsFailure =
	| { ok: true; outcome: "failed"; reason: IssueStatusesFailureReason; diagnostic: string }
	/** The Timber found has no `__app-issue --details`. */
	| { ok: false; unsupported: true; message: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; unsupported: false; message: string };

/** What Timber answered, or why there is no answer. */
export type IssueStatusesResult = { ok: true; outcome: "found"; statuses: AllowedStatus[] } | IssueDetailsFailure;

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
const failed = (message: string): IssueDetailsFailure => ({ ok: false, unsupported: false, message });

/** The failure for a record this app cannot read, saying why. */
export const unreadableDetails = (detail: string): IssueDetailsFailure => failed(`${APP_ISSUE_COMMAND} --details did not answer with a record this app can read: ${detail}.`);

/** Null when the value is not one status. */
function readStatus(value: unknown): AllowedStatus | null {
	if (!isFields(value) || typeof value.name !== "string" || value.name.trim() === "" || !oneOf(CATEGORIES, value.category)) return null;
	return { name: displayText(value.name, NAME_LIMIT), category: value.category };
}

/** The statuses a found issue allows, in Timber's order, or null when any cannot be read. */
export function readAllowedStatuses(issue: Fields): AllowedStatus[] | null {
	const { allowedStatuses } = issue;
	if (!Array.isArray(allowedStatuses) || allowedStatuses.length > STATUS_COUNT_LIMIT) return null;
	const statuses = allowedStatuses.map(readStatus);
	return statuses.some(status => status === null) ? null : statuses as AllowedStatus[];
}

/** The key as Timber checks it: a Jira or Linear key in upper case. */
const checkedKey = (tracker: IssueTracker, key: string) => tracker === "github" ? key : key.toUpperCase();

/**
 * Open what one run of `timber __app-issue <key> --details --tracker
 * <tracker>` printed, up to the found issue. `exitCode` is that process's,
 * or null when it did not exit by itself. `unsupported` is what to say when
 * the Timber found has no `--details`.
 *
 * Timber exits with 0 for found and with 1 for failed, printing its record
 * either way. An answer is accepted only when it is one version 1 record of
 * the issue and tracker asked about, whose outcome, fields, and exit code
 * agree. Anything else is a failure, never a guess.
 */
export function openIssueDetailsRecord(
	stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker, key: string, unsupported: string,
): { ok: true; outcome: "found"; issue: Fields } | IssueDetailsFailure {
	if (exitCode === 1 && stdout.trim() === "" && DETAILS_UNKNOWN_TO_TIMBER.test(stderr)) return { ok: false, unsupported: true, message: unsupported };
	const opened = openRecord(stdout, stderr, exitCode, `${APP_ISSUE_COMMAND} --details`, SUPPORTED_ISSUE_DETAILS_SCHEMA_VERSION);
	if (!opened.ok) return "message" in opened ? failed(opened.message) : unreadableDetails(opened.detail);
	const { record } = opened;
	if (record.key !== checkedKey(tracker, key)) return unreadableDetails("it is about another issue");
	if (record.tracker !== tracker) return unreadableDetails("it is about another tracker");
	const { outcome } = record;
	if (outcome !== "found" && outcome !== "failed") return unreadableDetails("its outcome is not one this app knows");
	if (exitCode !== (outcome === "failed" ? 1 : 0)) return unreadableDetails(`it ${describeExit(exitCode)}, which does not match its outcome`);
	return outcome === "failed" ? readFailedDetails(record) : readFoundDetails(record);
}

function readFailedDetails(record: Fields): IssueDetailsFailure {
	const { issue, reason, diagnostic } = record;
	if (issue !== null || !oneOf(REASONS, reason) || typeof diagnostic !== "string") return unreadableDetails("its fields do not match its outcome");
	return { ok: true, outcome: "failed", reason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}

function readFoundDetails(record: Fields): { ok: true; outcome: "found"; issue: Fields } | IssueDetailsFailure {
	const { issue, reason, diagnostic } = record;
	if (reason !== null || diagnostic !== null || !isFields(issue)) return unreadableDetails("its fields do not match its outcome");
	return { ok: true, outcome: "found", issue };
}

/**
 * Read the statuses one issue allows from what one run of `timber
 * __app-issue <key> --details --tracker <tracker>` printed, as
 * `openIssueDetailsRecord` opens it, with every status readable.
 */
export function readIssueStatusesRecord(stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker, key: string): IssueStatusesResult {
	const opened = openIssueDetailsRecord(stdout, stderr, exitCode, tracker, key, UNSUPPORTED_STATUSES_MESSAGE);
	if (!opened.ok || opened.outcome === "failed") return opened;
	const statuses = readAllowedStatuses(opened.issue);
	if (statuses === null) return unreadableDetails(Array.isArray(opened.issue.allowedStatuses) && opened.issue.allowedStatuses.length <= STATUS_COUNT_LIMIT ? "a status in it cannot be read" : "its statuses cannot be read");
	return { ok: true, outcome: "found", statuses };
}

/** The failed answer that says `message`, for a read the app did not hear back about too. */
export { failed as issueDetailsFailed };
