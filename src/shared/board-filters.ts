import type { IssueTracker } from "./model";
import { type IssueSearchFailureReason as IssueListFailureReason, openIssuesRecord } from "./issue-search";
import { type Fields, describeExit, displayText, failureText, isFields } from "./timber-record";

/**
 * Reading a Jira board's custom filters (Jira's quick filters) with
 * `timber __app-issues board-filters`, version 1 of Timber's issue list
 * record (docs/ide-contract.md in the Timber repository, "Board custom
 * filters"), for the issues board's Custom filters menu. Pure: the main
 * process runs Timber and hands the output here (see src/bun/issue-lists.ts).
 * The ticked filters narrow a list of the board with `--board-filter`
 * (./issue-lists.ts, `boardFilters` in `IssueListRequest`).
 */

/** A custom filter as the board names it: Timber's ID for `--board-filter`, and its name. */
export interface FilterRef {
	id: string;
	name: string;
}

/** One custom filter of `[jira].board`. */
export interface BoardFilter extends FilterRef {
	/** Null when the filter has none. */
	description: string | null;
}

/** What Timber answered about the board's custom filters, or why there is no answer. */
export type BoardFiltersResult =
	/** In board order, each filter once. */
	| { ok: true; outcome: "found"; filters: BoardFilter[] }
	| { ok: true; outcome: "failed"; reason: IssueListFailureReason; diagnostic: string }
	/** The Timber found cannot list custom filters: it has no `__app-issues`, or no `board-filters` query. */
	| { ok: false; unsupported: true; message: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; unsupported: false; message: string };

/** What to read: a repository in the app's list, by its primary checkout, and the tracker. Only Jira has custom filters. */
export interface BoardFiltersRequest {
	repository: string;
	tracker: IssueTracker;
}

/** Timber's rule for a custom filter's ID: a whole number from 1 to 18 digits. */
const FILTER_ID = /^[1-9][0-9]{0,17}$/;

export const isFilterId = (value: unknown): value is string => typeof value === "string" && FILTER_ID.test(value);

/** How many `--board-filter` Timber takes on one list. */
export const BOARD_FILTER_LIMIT = 20;

export const FILTER_NAME_LIMIT = 200;
const DESCRIPTION_LIMIT = 300;

export const UNSUPPORTED_FILTERS_MESSAGE = "This Timber cannot list a Jira board's custom filters. A Timber built from its main branch can.";

const REASONS: readonly IssueListFailureReason[] = ["offline", "sign-in-needed", "not-configured", "not-found", "forbidden", "failed"];
const DIAGNOSTIC_LIMIT = 300;
const COMMAND = "timber __app-issues board-filters";

export function boardFiltersArguments(tracker: IssueTracker): string[] {
	return ["__app-issues", "board-filters", "--tracker", tracker];
}

/** A filter's name as shown: trimmed, made safe to show, and never empty. */
export function filterName(name: string, id: string): string {
	const shown = displayText(name.trim(), FILTER_NAME_LIMIT);
	return shown === "" ? `Filter ${id}` : shown;
}

/** Null when the value is not one custom filter. */
export function readBoardFilter(value: unknown): BoardFilter | null {
	if (!isFields(value) || !isFilterId(value.id) || typeof value.name !== "string") return null;
	const { description } = value;
	if (description !== null && typeof description !== "string") return null;
	const shown = description === null ? "" : displayText(description.trim(), DESCRIPTION_LIMIT);
	return { id: value.id, name: filterName(value.name, value.id), description: shown === "" ? null : shown };
}

/** The filters of a list, each once, where it first shows; null when one cannot be read. */
export function readBoardFilterList<Filter extends FilterRef>(value: unknown, readOne: (entry: unknown) => Filter | null): Filter[] | null {
	if (!Array.isArray(value)) return null;
	const read = value.map(readOne);
	if (read.some(filter => filter === null)) return null;
	const seen = new Set<string>();
	return (read as Filter[]).filter(filter => !seen.has(filter.id) && seen.add(filter.id));
}

const failed = (message: string): BoardFiltersResult => ({ ok: false, unsupported: false, message });
const unreadable = (detail: string) => failed(`${COMMAND} did not answer with a record this app can read: ${detail}.`);
const unsupported: BoardFiltersResult = { ok: false, unsupported: true, message: UNSUPPORTED_FILTERS_MESSAGE };

/**
 * Read what one run of `timber __app-issues board-filters --tracker
 * <tracker>` printed. `exitCode` is that process's, or null when it did not
 * exit by itself.
 *
 * A Timber without the query, such as 0.3.0 or 0.4.0, answers a failed
 * record whose `query` is null, as for any query it does not know, and that
 * is read as unsupported, so the board hides the menu. Otherwise an answer
 * is accepted only when it is one version 1 record of `board-filters` for
 * the tracker asked about, whose outcome, fields, and exit code agree, with
 * every filter readable. A filter listed twice is kept once, where it first
 * shows.
 */
export function readBoardFiltersRecord(stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker): BoardFiltersResult {
	const opened = openIssuesRecord(stdout, stderr, exitCode, UNSUPPORTED_FILTERS_MESSAGE);
	if (!opened.ok) return opened;
	const { query, outcome } = opened.record;
	// Checked before the tracker: a Timber that does not know the query names no tracker either.
	if (query === null && outcome === "failed" && exitCode === 1) return unsupported;
	if (query !== "board-filters") return unreadable("it is about another list");
	if (opened.record.tracker !== tracker) return unreadable("it is about another tracker");
	if (outcome !== "found" && outcome !== "failed") return unreadable("its outcome is not one this app knows");
	const expected = outcome === "found" ? 0 : 1;
	if (exitCode !== expected) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	return outcome === "found" ? readFoundFilters(opened.record) : readFailedFilters(opened.record);
}

function readFoundFilters({ boardFilters, issues, sprint, truncated, reason, diagnostic }: Fields): BoardFiltersResult {
	// The list is whole and holds no issues.
	const empty = Array.isArray(issues) && issues.length === 0 && sprint === null && truncated === false;
	if (!empty || reason !== null || diagnostic !== null) return unreadable("its fields do not match its outcome");
	const filters = readBoardFilterList(boardFilters, readBoardFilter);
	if (filters === null) return unreadable("a filter in it cannot be read");
	return { ok: true, outcome: "found", filters };
}

function readFailedFilters(record: Fields): BoardFiltersResult {
	return readFilterFailure(record) ?? unreadable("its fields do not match its outcome");
}

/** A failed filters record's reason and diagnostic, or null when they cannot be read. Shared with the saved filters (./saved-filters.ts). */
export function readFilterFailure({ reason, diagnostic }: Fields): { ok: true; outcome: "failed"; reason: IssueListFailureReason; diagnostic: string } | null {
	if (typeof reason !== "string" || !(REASONS as readonly string[]).includes(reason) || typeof diagnostic !== "string") return null;
	return { ok: true, outcome: "failed", reason: reason as IssueListFailureReason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}

/** The failed answer that says `message`, for a read the app did not hear back about too. */
export { failed as boardFiltersFailed };
