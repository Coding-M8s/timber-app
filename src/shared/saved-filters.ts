import type { IssueTracker } from "./model";
import { type IssueSearchFailureReason as IssueListFailureReason, openIssuesRecord } from "./issue-search";
import { type FilterRef, filterName, isFilterId, readBoardFilterList, readFilterFailure } from "./board-filters";
import { type Fields, describeExit, displayText, isFields } from "./timber-record";

/**
 * Reading the saved Jira filters the login can see, its own, starred, and
 * shared ones, with `timber __app-issues filters`, version 1 of Timber's
 * issue list record (docs/ide-contract.md in the Timber repository, "Saved
 * Jira filters"), for the issues board's Custom filters menu (issue 664).
 * Pure: the main process runs Timber and hands the output here (see
 * src/bun/issue-lists.ts). The ticked ones narrow a list with `--filter`
 * (./issue-lists.ts, `savedFilters` in `IssueListRequest`), beside the
 * board's custom filters (./board-filters.ts).
 */

/** One saved filter the login can see. */
export interface SavedFilter extends FilterRef {
	/** The owner's display name, or account ID where the name is blank. Null when Jira did not say. */
	owner: string | null;
	/** The signed-in login owns it. */
	mine: boolean;
	/** The signed-in login starred it. */
	starred: boolean;
}

/** What Timber answered about the saved filters, or why there is no answer. */
export type SavedFiltersResult =
	/** Starred first, then owned, then shared, each once. `truncated` is true when Jira had more than Timber lists (200). */
	| { ok: true; outcome: "found"; filters: SavedFilter[]; truncated: boolean }
	| { ok: true; outcome: "failed"; reason: IssueListFailureReason; diagnostic: string }
	/** The Timber found cannot list saved filters in this shape: it has no `__app-issues`, no `filters` query, or the one before board custom filters. */
	| { ok: false; unsupported: true; message: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; unsupported: false; message: string };

/** What to read: a repository in the app's list, by its primary checkout, and the tracker. Only Jira has saved filters. */
export interface SavedFiltersRequest {
	repository: string;
	tracker: IssueTracker;
}

/** How many `--filter` Timber takes on one list. */
export const SAVED_FILTER_LIMIT = 20;

const OWNER_LIMIT = 100;

export const UNSUPPORTED_SAVED_FILTERS_MESSAGE = "This Timber cannot list saved Jira filters. A Timber built from its main branch can.";

const COMMAND = "timber __app-issues filters";

export function savedFiltersArguments(tracker: IssueTracker): string[] {
	return ["__app-issues", "filters", "--tracker", tracker];
}

/** Null when the value is not one saved filter. */
export function readSavedFilter(value: unknown): SavedFilter | null {
	if (!isFields(value) || !isFilterId(value.id) || typeof value.name !== "string") return null;
	const { owner, mine, starred } = value;
	if ((owner !== null && typeof owner !== "string") || typeof mine !== "boolean" || typeof starred !== "boolean") return null;
	const shown = owner === null ? "" : displayText(owner.trim(), OWNER_LIMIT);
	return { id: value.id, name: filterName(value.name, value.id), owner: shown === "" ? null : shown, mine, starred };
}

const failed = (message: string): SavedFiltersResult => ({ ok: false, unsupported: false, message });
const unreadable = (detail: string) => failed(`${COMMAND} did not answer with a record this app can read: ${detail}.`);
const unsupported: SavedFiltersResult = { ok: false, unsupported: true, message: UNSUPPORTED_SAVED_FILTERS_MESSAGE };

/**
 * Read what one run of `timber __app-issues filters --tracker <tracker>`
 * printed. `exitCode` is that process's, or null when it did not exit by
 * itself.
 *
 * Two older Timbers are read as unsupported, so the board hides the Saved
 * filters group. One released before board custom filters, such as 0.4.0,
 * knows `filters` in an older shape and prints no `boardFilters` field,
 * which every Timber since prints. One between that change and this list
 * answers a failed record whose `query` is null, as for any query it does
 * not know. Otherwise an answer is accepted only when it is one version 1
 * record of `filters` for the tracker asked about, whose outcome, fields,
 * and exit code agree, with every filter readable. A filter listed twice is
 * kept once, where it first shows.
 */
export function readSavedFiltersRecord(stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker): SavedFiltersResult {
	const opened = openIssuesRecord(stdout, stderr, exitCode, UNSUPPORTED_SAVED_FILTERS_MESSAGE);
	if (!opened.ok) return opened;
	const { query, outcome, boardFilters } = opened.record;
	// Checked before the tracker: a Timber that does not know the query names no tracker either.
	if (query === null && outcome === "failed" && exitCode === 1) return unsupported;
	if (query !== "filters") return unreadable("it is about another list");
	if (!Array.isArray(boardFilters)) return unsupported;
	if (opened.record.tracker !== tracker) return unreadable("it is about another tracker");
	if (outcome !== "found" && outcome !== "failed") return unreadable("its outcome is not one this app knows");
	const expected = outcome === "found" ? 0 : 1;
	if (exitCode !== expected) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	if (outcome === "failed") return readFilterFailure(opened.record) ?? unreadable("its fields do not match its outcome");
	return readFoundSavedFilters(opened.record);
}

function readFoundSavedFilters({ filters, issues, sprint, truncated, reason, diagnostic }: Fields): SavedFiltersResult {
	const empty = Array.isArray(issues) && issues.length === 0 && sprint === null;
	if (!empty || typeof truncated !== "boolean" || reason !== null || diagnostic !== null) return unreadable("its fields do not match its outcome");
	const read = readBoardFilterList(filters, readSavedFilter);
	if (read === null) return unreadable("a filter in it cannot be read");
	return { ok: true, outcome: "found", filters: read, truncated };
}

/** The failed answer that says `message`, for a read the app did not hear back about too. */
export { failed as savedFiltersFailed };
