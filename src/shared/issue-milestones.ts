import type { IssueTracker } from "./model";
import { type IssueMilestone, readMilestoneRef } from "./issue-milestone";
import { readBoardFilterList } from "./board-filters";
import { type IssueSearchFailureReason as IssueListFailureReason, openIssuesRecord } from "./issue-search";
import { type Fields, describeExit, failureText, isFields } from "./timber-record";

/**
 * One idea of a milestone across trackers (issue 636): a GitHub milestone,
 * a Jira fix version, or a Linear project. Reading the open ones with
 * `timber __app-issues milestones`, version 1 of Timber's issue list record
 * (docs/ide-contract.md in the Timber repository, "Milestones"), for the
 * issues board's Milestone select, and reading the milestone each listed
 * issue carries. Pure: the main process runs Timber and hands the output
 * here (see src/bun/issue-lists.ts). A pick narrows a list with
 * `--milestone` (./issue-lists.ts, `milestone` in `IssueListRequest`).
 */

/** One open milestone, as `milestones` lists it. */
export interface Milestone extends IssueMilestone {
	/** YYYY-MM-DD, or null when none is set. */
	dueOn: string | null;
	/** The tracker's count of open issues in it, or null when it could not be read. */
	openIssues: number | null;
}

/** What Timber answered about the open milestones, or why there is no answer. */
export type MilestonesResult =
	/** By due date, undated last, then by name, each once. `truncated`: the tracker has more than Timber read. */
	| { ok: true; outcome: "found"; milestones: Milestone[]; truncated: boolean }
	| { ok: true; outcome: "failed"; reason: IssueListFailureReason; diagnostic: string }
	/** The Timber found cannot list them: it has no `__app-issues`, or no `milestones` query. */
	| { ok: false; unsupported: true; message: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; unsupported: false; message: string };

/** What to read: a repository in the app's list, by its primary checkout, and the tracker. */
export interface MilestonesRequest {
	repository: string;
	tracker: IssueTracker;
}

/** The `--milestone` value for issues in no milestone. */
export const NO_MILESTONE = "none";

export const UNSUPPORTED_MILESTONES_MESSAGE = "This Timber cannot list milestones. The Milestone filter needs a Timber built from its main branch.";

const DIAGNOSTIC_LIMIT = 300;
const REASONS: readonly IssueListFailureReason[] = ["offline", "sign-in-needed", "not-configured", "not-found", "forbidden", "failed"];
const COMMAND = "timber __app-issues milestones";
const DUE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A milestone ID as each tracker spells it, as Timber checks it before reading a login. */
const MILESTONE_IDS: Readonly<Record<IssueTracker, RegExp>> = {
	github: /^[1-9][0-9]{0,9}$/,
	jira: /^[1-9][0-9]{0,17}$/,
	linear: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
};

/** Whether Timber takes this as `--milestone` on the tracker: `none`, or an ID in the tracker's shape. */
export function isMilestoneFilter(tracker: IssueTracker, value: unknown): value is string {
	return typeof value === "string" && (value === NO_MILESTONE || MILESTONE_IDS[tracker].test(value));
}

export function milestonesArguments(tracker: IssueTracker): string[] {
	return ["__app-issues", "milestones", "--tracker", tracker];
}

/** Null when the value is not one open milestone. */
function readMilestone(value: unknown): Milestone | null {
	const ref = readMilestoneRef(value);
	if (ref === null || !isFields(value)) return null;
	const { dueOn, openIssues } = value;
	if (!(dueOn === null || (typeof dueOn === "string" && DUE_DATE.test(dueOn)))) return null;
	if (!(openIssues === null || (typeof openIssues === "number" && Number.isSafeInteger(openIssues) && openIssues >= 0))) return null;
	return { ...ref, dueOn, openIssues };
}

const failed = (message: string): MilestonesResult => ({ ok: false, unsupported: false, message });
const unreadable = (detail: string) => failed(`${COMMAND} did not answer with a record this app can read: ${detail}.`);

/**
 * Read what one run of `timber __app-issues milestones --tracker <tracker>`
 * printed. `exitCode` is that process's, or null when it did not exit by
 * itself.
 *
 * A Timber without the query, such as 0.4.0, answers a failed record whose
 * `query` is null, as for any query it does not know, and that is read as
 * unsupported: the board then says what the Milestone filter needs.
 * Otherwise an answer is accepted only when it is one version 1 record of
 * `milestones` for the tracker asked about, whose outcome, fields, and exit
 * code agree, with every milestone readable. One listed twice is kept once,
 * where it first shows.
 */
export function readMilestonesRecord(stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker): MilestonesResult {
	const opened = openIssuesRecord(stdout, stderr, exitCode, UNSUPPORTED_MILESTONES_MESSAGE);
	if (!opened.ok) return opened;
	const { query, outcome } = opened.record;
	// Checked before the tracker: a Timber that does not know the query names no tracker either.
	if (query === null && outcome === "failed" && exitCode === 1) return { ok: false, unsupported: true, message: UNSUPPORTED_MILESTONES_MESSAGE };
	if (query !== "milestones") return unreadable("it is about another list");
	if (opened.record.tracker !== tracker) return unreadable("it is about another tracker");
	if (outcome !== "found" && outcome !== "failed") return unreadable("its outcome is not one this app knows");
	if (exitCode !== (outcome === "found" ? 0 : 1)) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	return outcome === "found" ? readFound(opened.record) : readFailed(opened.record);
}

function readFound({ milestones, issues, sprint, truncated, reason, diagnostic }: Fields): MilestonesResult {
	const empty = Array.isArray(issues) && issues.length === 0 && sprint === null && typeof truncated === "boolean";
	if (!empty || reason !== null || diagnostic !== null) return unreadable("its fields do not match its outcome");
	const read = readBoardFilterList(milestones, readMilestone);
	if (read === null) return unreadable("a milestone in it cannot be read");
	return { ok: true, outcome: "found", milestones: read, truncated: truncated as boolean };
}

function readFailed({ reason, diagnostic }: Fields): MilestonesResult {
	if (typeof reason !== "string" || !(REASONS as readonly string[]).includes(reason) || typeof diagnostic !== "string") return unreadable("its fields do not match its outcome");
	return { ok: true, outcome: "failed", reason: reason as IssueListFailureReason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}

/** The failed answer that says `message`, for a read the app did not hear back about too. */
export { failed as milestonesFailed };
