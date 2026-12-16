import type { IssueTracker } from "./model";
import { APP_ISSUES_COMMAND, type IssueSearchFailureReason, type SuggestedIssue, openIssuesRecord, readListedIssue } from "./issue-search";
import { BOARD_FILTER_LIMIT, type FilterRef, filterName, isFilterId, readBoardFilterList } from "./board-filters";
import { SAVED_FILTER_LIMIT } from "./saved-filters";
import { type Fields, describeExit, displayText, failureText, isFields } from "./timber-record";

/**
 * Reading a list of a tracker's issues with `timber __app-issues sprint`,
 * `sprint --assigned`, `assigned`, or `open`, narrowed on Jira by the
 * board's ticked custom filters with `--board-filter` and by ticked saved
 * filters with `--filter` (./saved-filters.ts), version 1 of Timber's
 * issue list record (docs/ide-contract.md in the Timber repository), for
 * the issues board.
 * Pure: the main process runs Timber and hands the output here (see
 * src/bun/issue-lists.ts).
 *
 * Timber reads the tracker with its own login, so the app never holds a
 * token. The search for suggestions reads the same record (./issue-search.ts).
 */

/**
 * The lists of the board. The board shows two toggles, Current sprint and
 * Assigned to me, and each of their four combinations is one list: neither
 * is `open`, Current sprint alone is `sprint`, Assigned to me alone is
 * `assigned`, and both are `my-sprint`, read with `sprint --assigned`.
 */
export const ISSUE_LISTS = ["sprint", "assigned", "open", "my-sprint"] as const;
export type IssueList = typeof ISSUE_LISTS[number];

/** The lists the New worktree dialog's suggestions are made from, read at the same time: see src/mainview/components/worktree-modes/issue-preload.ts. */
export const SUGGESTION_LISTS = ["open", "assigned", "my-sprint"] as const satisfies readonly IssueList[];
export type SuggestionList = typeof SUGGESTION_LISTS[number];

/** The board's two toggles. */
export interface ListToggles {
	sprint: boolean;
	assigned: boolean;
}

/** The list a combination of the toggles shows. */
export function listOf(toggles: ListToggles): IssueList {
	if (toggles.sprint) return toggles.assigned ? "my-sprint" : "sprint";
	return toggles.assigned ? "assigned" : "open";
}

/** The toggles that show a list. */
export function togglesOf(list: IssueList): ListToggles {
	return { sprint: list === "sprint" || list === "my-sprint", assigned: list === "assigned" || list === "my-sprint" };
}

/** Whether a list is of the current sprint, so its record names the sprint and it has a Done column. */
export const isSprintList = (list: IssueList) => togglesOf(list).sprint;

/** The query Timber's record names for a list: `my-sprint` is `sprint` with `--assigned`. */
export const queryOf = (list: IssueList): "sprint" | "assigned" | "open" => list === "my-sprint" ? "sprint" : list;

/** How many issues `assigned` and `open` ask for. A sprint is listed whole, up to Timber's 500. */
export const LIST_LIMIT = 50;

/**
 * The list's arguments. The tracker is always named, so the board never
 * depends on a default the app did not see. Each ticked custom filter's ID
 * adds a `--board-filter`, and Timber then lists only the board's issues
 * that match every one; the list is otherwise read as without them. Each
 * ticked saved filter's ID adds a `--filter` after them, and Timber adds
 * `(filter = <id>)` to the list's Jira query for each, in the order given. A
 * label limits `open` to the issues carrying it. It is one argument with
 * the option, `--label=<name>`, so a name that starts with `-` is never
 * read as an option, and only `open` takes it. A milestone, an ID or
 * `none` (./issue-milestones.ts), adds `--milestone`, on every list, and
 * Timber then asks the tracker for that milestone's issues alone, so none
 * past the first 50 is missed.
 */
export function issueListArguments(list: IssueList, tracker: IssueTracker, boardFilters: readonly string[] = [], label: string | null = null, savedFilters: readonly string[] = [], milestone: string | null = null): string[] {
	const options = list === "my-sprint" ? ["--assigned"] : list === "sprint" ? [] : ["--limit", String(LIST_LIMIT)];
	const labelled = label !== null && list === "open" ? [`--label=${label}`] : [];
	const inMilestone = milestone === null ? [] : ["--milestone", milestone];
	return ["__app-issues", queryOf(list), "--tracker", tracker, ...options, ...labelled, ...boardFilters.flatMap(id => ["--board-filter", id]), ...savedFilters.flatMap(id => ["--filter", id]), ...inMilestone];
}

/** Timber takes a label name of at most this many characters (Unicode code points). */
export const LABEL_NAME_LIMIT = 100;
const NOT_IN_A_NAME = /[\p{Cc}\u2028\u2029]/u;

/**
 * Whether Timber takes a text as `--label`: 1 to 100 code points, not only
 * spaces, with no control characters or line and paragraph separators.
 * It is passed as given, never trimmed.
 */
export function isLabelName(value: unknown): value is string {
	if (typeof value !== "string") return false;
	const length = Array.from(value).length;
	return length > 0 && length <= LABEL_NAME_LIMIT && value.trim() !== "" && !NOT_IN_A_NAME.test(value);
}

/**
 * Whether the tracker can be asked for a label's open issues with this
 * name. GitHub reads a comma as several labels that must all be present,
 * so Timber refuses a name with one there.
 */
export const canAskForLabel = (tracker: IssueTracker, label: string) => isLabelName(label) && !(tracker === "github" && label.includes(","));

/**
 * What to list: a repository in the app's list, by its primary checkout, one
 * list, and one tracker. With `boardFilters`, the IDs of a Jira board's
 * ticked custom filters, only the board's issues matching all of them show.
 * With `savedFilters`, the IDs of ticked saved Jira filters, only the issues
 * matching all of them show too.
 */
export interface IssueListRequest {
	repository: string;
	list: IssueList;
	tracker: IssueTracker;
	boardFilters?: string[];
	savedFilters?: string[];
	/** Only on `open`: the issues carrying this label, as the tracker matches it, without case (see `isLabelName`). */
	label?: string;
	/** The issues in one milestone, by its ID, or in none, `none`, in the shape the tracker takes (see `isMilestoneFilter`). */
	milestone?: string;
}

/**
 * The filter IDs a request over the bridge names, each once, or null when
 * they are not Timber's: not a list, more than Timber takes (`limit`), or
 * an ID that is not a whole number. Board custom filters and saved filters
 * follow the same rule, each with its own limit of 20.
 */
function requestedFilterIds(value: unknown, limit: number): string[] | null {
	if (value === undefined) return [];
	if (!Array.isArray(value) || !value.every(isFilterId)) return null;
	const once = [...new Set(value as string[])];
	return once.length <= limit ? once : null;
}

/** The board custom filter IDs a request over the bridge names: see `requestedFilterIds`. */
export const requestedBoardFilters = (value: unknown) => requestedFilterIds(value, BOARD_FILTER_LIMIT);

/** The saved filter IDs a request over the bridge names: see `requestedFilterIds`. */
export const requestedSavedFilters = (value: unknown) => requestedFilterIds(value, SAVED_FILTER_LIMIT);

/** Where a sprint came from, as Timber names it. */
export type SprintSource = "jira-board" | "jira-jql" | "github-iteration" | "github-milestone" | "linear-cycle";

/** The sprint, iteration, milestone, or cycle a sprint list is of. `name` is null for a saved Jira query. */
export interface Sprint {
	name: string | null;
	source: SprintSource;
}

/** The same reasons as a search: see `IssueSearchFailureReason`. `not-configured` means the list is not set up here. */
export type IssueListFailureReason = IssueSearchFailureReason;

/** What Timber answered, or why there is no answer. */
export type IssueListResult =
	/**
	 * `sprint` is set for a sprint list and null for the others. `truncated` is
	 * true when the tracker had more issues than listed. `partial` is set only
	 * on `my-sprint` from a Timber without `--assigned`: the app kept the
	 * sprint's issues found in the `assigned` list, which can miss some of
	 * mine (see `intersectMySprint`). `boardFilters` is set only on a list
	 * narrowed by custom filters: those applied, as Timber named them, in
	 * board order. `savedFilters` is set only on a list narrowed by saved
	 * filters: those applied, as Timber named them, in the order asked.
	 */
	| { ok: true; outcome: "found"; issues: SuggestedIssue[]; truncated: boolean; sprint: Sprint | null; partial?: true; boardFilters?: FilterRef[]; savedFilters?: FilterRef[] }
	/** For a sprint: it is set up, but nothing is current. For the other lists: nothing in them. */
	| { ok: true; outcome: "none" }
	| { ok: true; outcome: "failed"; reason: IssueListFailureReason; diagnostic: string }
	/** The Timber found has no `__app-issues`. */
	| { ok: false; unsupported: true; message: string }
	/** Timber could not be run, or its answer could not be read. */
	| { ok: false; unsupported: false; message: string };

const REASONS: readonly IssueListFailureReason[] = ["offline", "sign-in-needed", "not-configured", "not-found", "forbidden", "failed"];
const OUTCOMES = ["found", "none", "failed"] as const;
const SOURCES: readonly SprintSource[] = ["jira-board", "jira-jql", "github-iteration", "github-milestone", "linear-cycle"];
const DIAGNOSTIC_LIMIT = 300;
const SPRINT_NAME_LIMIT = 100;
/** A Timber older than `sprint --assigned` rejects the option as one without the command rejects that (see `openIssuesRecord`). */
const ASSIGNED_UNKNOWN_TO_TIMBER = /^error: unknown option '--assigned'/m;
/** A Timber older than `open --label`, such as 0.2.0, rejects it the same way, naming the option with its value. */
const LABEL_UNKNOWN_TO_TIMBER = /^error: unknown option '--label[=']/m;

/**
 * Whether a run of `sprint --assigned` came from a Timber without the
 * option: exit 1, nothing printed, and Commander's words on standard error.
 * Anything else, a crash included, is read as usual and never falls back.
 */
export function isAssignedOptionUnknown(stdout: string, stderr: string, exitCode: number | null): boolean {
	return exitCode === 1 && stdout.trim() === "" && ASSIGNED_UNKNOWN_TO_TIMBER.test(stderr);
}

/**
 * Whether a run of `open --label=<name>` came from a Timber without the
 * option: exit 1, nothing printed, and Commander's words on standard error.
 */
export function isLabelOptionUnknown(stdout: string, stderr: string, exitCode: number | null): boolean {
	return exitCode === 1 && stdout.trim() === "" && LABEL_UNKNOWN_TO_TIMBER.test(stderr);
}

/** What a Timber without `open --label` is told by: the board then matches the label only among the issues it read. */
export const UNSUPPORTED_LABEL_MESSAGE = "This Timber cannot ask the tracker for a label's open issues. Timber 0.3.0 or newer can.";

export const UNSUPPORTED_LIST_MESSAGE = `This Timber has no ${APP_ISSUES_COMMAND}. The issues board needs a Timber built from its main branch.`;

const oneOf = <Value extends string>(values: readonly Value[], value: unknown): value is Value => typeof value === "string" && (values as readonly string[]).includes(value);
const failed = (message: string): IssueListResult => ({ ok: false, unsupported: false, message });
const unreadable = (detail: string) => failed(`${APP_ISSUES_COMMAND} did not answer with a record this app can read: ${detail}.`);

/** Null when the value is not a sprint. */
function readSprint(value: unknown): Sprint | null {
	if (!isFields(value) || !oneOf(SOURCES, value.source)) return null;
	const { name } = value;
	if (name === null) return { name: null, source: value.source };
	if (typeof name !== "string") return null;
	const shown = displayText(name.trim(), SPRINT_NAME_LIMIT);
	return { name: shown === "" ? null : shown, source: value.source };
}

/** Null when the value is not one applied custom filter. */
function readFilterRef(value: unknown): FilterRef | null {
	if (!isFields(value) || !isFilterId(value.id) || typeof value.name !== "string") return null;
	return { id: value.id, name: filterName(value.name, value.id) };
}

/**
 * The custom filters a found record says it applied, when they are exactly
 * those asked for, or null.
 */
function readAppliedFilters(value: unknown, asked: readonly string[]): FilterRef[] | null {
	const applied = readBoardFilterList(value, readFilterRef);
	if (applied === null || applied.length !== new Set(asked).size || !applied.every(filter => asked.includes(filter.id))) return null;
	return applied;
}

/**
 * Read what one run of `timber __app-issues <list> --tracker <tracker>`,
 * with a `--board-filter` per ID in `boardFilters`, printed. `exitCode` is
 * that process's, or null when it did not exit by itself.
 *
 * Timber exits with 0 for found or none and with 1 for failed, printing its
 * record either way. An answer is accepted only when it is one version 1
 * record of the list and tracker asked about, whose outcome, fields, and exit
 * code agree, with every issue readable. Anything else is a failure, never a
 * guess.
 */
export function readIssueListRecord(stdout: string, stderr: string, exitCode: number | null, list: IssueList, tracker: IssueTracker, boardFilters: readonly string[] = [], savedFilters: readonly string[] = []): IssueListResult {
	const opened = openIssuesRecord(stdout, stderr, exitCode, UNSUPPORTED_LIST_MESSAGE);
	if (!opened.ok) return opened;
	const { record } = opened;
	const { query, issues, truncated } = record;
	if (query !== queryOf(list)) return unreadable("it is about another list");
	if (record.tracker !== tracker) return unreadable("it is about another tracker");
	if (!Array.isArray(issues) || typeof truncated !== "boolean") return unreadable("its issues cannot be read");
	return readListOutcome(record, issues, truncated, exitCode, list, { board: boardFilters, saved: savedFilters });
}

/** The filter IDs a list was asked for: the board's custom filters and saved filters. */
interface AskedFilters {
	board: readonly string[];
	saved: readonly string[];
}

/** A list record of the list and tracker asked about, read by its outcome. */
function readListOutcome(record: Fields, issues: unknown[], truncated: boolean, exitCode: number | null, list: IssueList, asked: AskedFilters): IssueListResult {
	const { outcome, reason, diagnostic } = record;
	if (!oneOf(OUTCOMES, outcome)) return unreadable("its outcome is not one this app knows");
	if (exitCode !== (outcome === "failed" ? 1 : 0)) return unreadable(`it ${describeExit(exitCode)}, which does not match its outcome`);
	if (outcome === "failed") return readFailedList(record, issues);
	if (reason !== null || diagnostic !== null) return unreadable("its fields do not match its outcome");
	if (outcome === "none") return readEmptyList(record, issues);
	return readFoundList(record, issues, truncated, list, asked);
}

/** A failed list's reason and diagnostic, once its exit code matched. */
function readFailedList(record: Fields, issues: unknown[]): IssueListResult {
	const { reason, diagnostic, sprint } = record;
	if (issues.length !== 0 || sprint !== null || !oneOf(REASONS, reason) || typeof diagnostic !== "string") return unreadable("its fields do not match its outcome");
	return { ok: true, outcome: "failed", reason, diagnostic: failureText(diagnostic, DIAGNOSTIC_LIMIT) };
}

/** A list with nothing in it. */
function readEmptyList(record: Fields, issues: unknown[]): IssueListResult {
	if (issues.length !== 0 || record.sprint !== null) return unreadable("its fields do not match its outcome");
	return { ok: true, outcome: "none" };
}

/** A found list's sprint, filters, and issues, checked against the list and the filters asked about. */
function readFoundList(record: Fields, issues: unknown[], truncated: boolean, list: IssueList, asked: AskedFilters): IssueListResult {
	let read: Sprint | null = null;
	if (isSprintList(list)) {
		read = readSprint(record.sprint);
		if (read === null) return unreadable("its sprint cannot be read");
	} else if (record.sprint !== null) {
		return unreadable("its fields do not match its outcome");
	}
	const applied = readAllApplied(record, asked);
	if (typeof applied === "string") return unreadable(applied);
	const listed = issues.map(readListedIssue);
	if (listed.some(issue => issue === null)) return unreadable("an issue in it cannot be read");
	// The record of `sprint --assigned` is shaped as `sprint`'s, so only this shows the filter was applied: Timber marks every issue in it as mine.
	if (list === "my-sprint" && listed.some(issue => issue!.assignedToMe !== true)) return unreadable("an issue in it is not assigned to you");
	const found: IssueListResult = { ok: true, outcome: "found", issues: listed as SuggestedIssue[], truncated, sprint: read };
	return { ...found, ...applied };
}

/**
 * The filters a found record says it applied, of each kind asked for, as
 * the result names them, or what is wrong. A Timber before custom or saved
 * filters has no such field, so each is read only when that kind was asked
 * for: `boardFilters` for custom filters, `filters` for saved ones.
 */
function readAllApplied(record: Fields, asked: AskedFilters): { boardFilters?: FilterRef[]; savedFilters?: FilterRef[] } | string {
	const board = asked.board.length === 0 ? undefined : readAppliedFilters(record.boardFilters, asked.board);
	if (board === null) return "it applied other custom filters";
	const saved = asked.saved.length === 0 ? undefined : readAppliedFilters(record.filters, asked.saved);
	if (saved === null) return "it applied other saved filters";
	return { ...(board === undefined ? {} : { boardFilters: board }), ...(saved === undefined ? {} : { savedFilters: saved }) };
}

/**
 * My issues in the current sprint from a Timber without `sprint --assigned`,
 * out of its `sprint` and `assigned` answers. A sprint that is not found
 * (none, failed, or not read) is the answer as it is. Each sprint issue
 * whose `assignedToMe` is known is kept or dropped by it. Only when some
 * issue's is unknown is the `assigned` list needed: such an issue is kept
 * when that list has its address. The address, not the key, because a
 * GitHub project can hold issues of several repositories.
 *
 * That last way is lossy, so the result is then `partial`: `assigned` holds
 * only open issues, at most `LIST_LIMIT` of them, and on GitHub only the
 * selected remote's repository. When it was not read, its failure is the
 * answer, except that its `not-configured` is said as `failed`, since only a
 * sprint that is not set up hides the Current sprint toggle.
 */
export function intersectMySprint(sprint: IssueListResult, assigned: IssueListResult | null): IssueListResult {
	if (!sprint.ok || sprint.outcome !== "found") return sprint;
	const unknown = sprint.issues.some(issue => issue.assignedToMe === null);
	if (!unknown) return { ...sprint, issues: sprint.issues.filter(issue => issue.assignedToMe === true) };
	if (assigned === null || !assigned.ok) return assigned ?? failed("The issues assigned to you were not read.");
	if (assigned.outcome === "failed") return assigned.reason === "not-configured" ? { ...assigned, reason: "failed" } : assigned;
	const mine = new Set(assigned.outcome === "found" ? assigned.issues.map(issue => issue.url) : []);
	const issues = sprint.issues
		.filter(issue => issue.assignedToMe === true || (issue.assignedToMe === null && mine.has(issue.url)))
		.map(issue => ({ ...issue, assignedToMe: true }));
	return { ok: true, outcome: "found", issues, truncated: sprint.truncated, sprint: sprint.sprint, partial: true };
}

/** The failed answer that says `message`, for a read the app did not hear back about too. */
export { failed as issueListFailed };
