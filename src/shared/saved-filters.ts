import type { IssueTracker } from "./model";
import { APP_ISSUES_COMMAND, type IssueSearchFailureReason as IssueListFailureReason, SUPPORTED_APP_ISSUES_SCHEMA_VERSION } from "./issue-search";
import { type Fields, describeExit, displayText, failureText, isFields, openRecord } from "./timber-record";

/**
 * Reading a Jira account's saved filters with `timber __app-issues filters`,
 * version 1 of Timber's issue list record (docs/ide-contract.md in the
 * Timber repository, "Saved Jira filters"), for the issues board's Saved
 * filter select. Pure: the main process runs Timber and hands the output
 * here (see src/bun/issue-lists.ts). One filter's issues are read as a list
 * of the board (./issue-lists.ts, `filter` in `IssueListRequest`).
 */

/** A saved filter as the board names it: Timber's ID for `filter <id>`, and its name. */
export interface FilterRef {
	id: string;
	name: string;
}

/** One saved filter of the signed-in Jira account: starred, owned, or both. */
export interface SavedFilter extends FilterRef {
	/** The owner's display name, or null when Jira does not say. */
	owner: string | null;
	starred: boolean;
	ownedByMe: boolean;
}

/** What Timber answered about the account's saved filters, or why there is no answer. */
export type SavedFiltersResult =
	/** Starred filters first, in Jira's order, then the other owned ones by name. Each filter once. */
	| { ok: true; outcome: "found"; filters: SavedFilter[] }
	| { ok: true; outcome: "failed"; reason: IssueListFailureReason; diagnostic: string }
	/** The Timber found cannot list saved filters: it has no `__app-issues`, or no `filters` query. */
	| { ok: false; unsupported: true; message: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; unsupported: false; message: string };

/** What to read: a repository in the app's list, by its primary checkout, and the tracker. Only Jira has saved filters. */
export interface SavedFiltersRequest {
	repository: string;
	tracker: IssueTracker;
}

/** Timber's rule for a filter's ID: a whole number from 1 to 18 digits. */
const FILTER_ID = /^[1-9][0-9]{0,17}$/;

export const isFilterId = (value: unknown): value is string => typeof value === "string" && FILTER_ID.test(value);

export const FILTER_NAME_LIMIT = 200;

export const UNSUPPORTED_FILTERS_MESSAGE = "This Timber cannot list saved Jira filters. A Timber built from its main branch can.";

const REASONS: readonly IssueListFailureReason[] = ["offline", "sign-in-needed", "not-configured", "not-found", "forbidden", "failed"];
const DIAGNOSTIC_LIMIT = 300;
const UNKNOWN_TO_TIMBER = /^error: unknown command '__app-issues'/m;

export function savedFiltersArguments(tracker: IssueTracker): string[] {
	return ["__app-issues", "filters", "--tracker", tracker];
}

/** A filter's name as shown: trimmed, made safe to show, and never empty. */
export function filterName(name: string, id: string): string {
	const shown = displayText(name.trim(), FILTER_NAME_LIMIT);
	return shown === "" ? `Filter ${id}` : shown;
}

/** Null when the value is not one saved filter. */
export function readSavedFilter(value: unknown): SavedFilter | null {
	if (!isFields(value) || !isFilterId(value.id) || typeof value.name !== "string") return null;
	const { owner, starred, ownedByMe } = value;
	if ((owner !== null && typeof owner !== "string") || typeof starred !== "boolean" || typeof ownedByMe !== "boolean") return null;
	const shownOwner = owner === null ? null : displayText(owner.trim(), FILTER_NAME_LIMIT);
	return { id: value.id, name: filterName(value.name, value.id), owner: shownOwner === "" ? null : shownOwner, starred, ownedByMe };
}

const failed = (message: string): SavedFiltersResult => ({ ok: false, unsupported: false, message });
const unreadable = (detail: string) => failed(`${APP_ISSUES_COMMAND} filters did not answer with a record this app can read: ${detail}.`);
const unsupported: SavedFiltersResult = { ok: false, unsupported: true, message: UNSUPPORTED_FILTERS_MESSAGE };

/**
 * Read what one run of `timber __app-issues filters --tracker <tracker>`
 * printed. `exitCode` is that process's, or null when it did not exit by
 * itself.
 *
 * A Timber without the query, such as 0.3.0, answers a failed record whose
 * `query` is null, as for any query it does not know, and that is read as
 * unsupported, so the board hides the select. Otherwise an answer is
 * accepted only when it is one version 1 record of `filters` for the
 * tracker asked about, whose outcome, fields, and exit code agree, with
 * every filter readable. A filter listed twice is kept once, where it first
 * shows.
 */
export function readSavedFiltersRecord(stdout: string, stderr: string, exitCode: number | null, tracker: IssueTracker): SavedFiltersResult {
	if (exitCode === 1 && stdout.trim() === "" && UNKNOWN_TO_TIMBER.test(stderr)) return unsupported;
	const opened = openRecord(stdout, stderr, exitCode, APP_ISSUES_COMMAND, SUPPORTED_APP_ISSUES_SCHEMA_VERSION);
	if (!opened.ok) return "message" in opened ? failed(opened.message) : unreadable(opened.detail);
	const { query, outcome } = opened.record;
	// Checked before the tracker: a Timber that does not know the query names no tracker either.
	if (query === null && outcome === "failed" && exitCode === 1) return unsupported;
	if (query !== "filters") return unreadable("it is about another list");
	if (opened.record.tracker !== tracker) return unreadable("it is about another tracker");
	if (outcome !== "found" && outcome !== "failed") return unreadable("its outcome is not one this app knows");
	const expected = outcome === "found" ? 0 : 1;
	if (exitCode !== expected) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	return outcome === "found" ? readFoundFilters(opened.record) : readFailedFilters(opened.record);
}

function readFoundFilters({ filters, reason, diagnostic }: Fields): SavedFiltersResult {
	if (!Array.isArray(filters) || reason !== null || diagnostic !== null) return unreadable("its fields do not match its outcome");
	const read = filters.map(readSavedFilter);
	if (read.some(filter => filter === null)) return unreadable("a filter in it cannot be read");
	const seen = new Set<string>();
	const once = (read as SavedFilter[]).filter(filter => !seen.has(filter.id) && seen.add(filter.id));
	return { ok: true, outcome: "found", filters: once };
}

function readFailedFilters({ reason, diagnostic }: Fields): SavedFiltersResult {
	if (typeof reason !== "string" || !(REASONS as readonly string[]).includes(reason) || typeof diagnostic !== "string") return unreadable("its fields do not match its outcome");
	return { ok: true, outcome: "failed", reason: reason as IssueListFailureReason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}
