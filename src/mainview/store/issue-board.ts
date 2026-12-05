import { ISSUE_LISTS, type IssueList, type IssueListResult, canAskForLabel, isSprintList, listOf, togglesOf } from "../../shared/issue-lists";
import type { SuggestedIssue } from "../../shared/issue-search";
import { type QuickFilters, filterIssues } from "../../shared/quick-filters";
import type { IssueTrackers } from "../../shared/issue-trackers";
import type { AllowedStatus, IssueStatusesResult } from "../../shared/issue-statuses";
import type { IssueTracker } from "../../shared/model";
import { BOARD_FILTER_LIMIT, type BoardFilter, type BoardFiltersResult, type FilterRef } from "../../shared/board-filters";
import { boardTracker, shownList } from "../issue-board-format";
import type { DetailsPanel } from "./issue-details";
import type { IssuePeopleResult } from "../../shared/issue-people";
import { type BoardMoves, noMoves } from "./issue-moves";

/**
 * The issues board of one repository, as the store holds it, and what it
 * shows. Pure. Lists are read only when the board opens, when another list or
 * tracker is picked, and on Refresh: never on a timer.
 *
 * Every answer is kept by tracker and list, and by the ticked custom
 * filters for a narrowed list, so an answer that comes back after the person moved on
 * lands where it belongs and never on another list.
 */

/** One answer, and when it came. */
export interface BoardRead {
	result: IssueListResult;
	at: number;
}

/** A list Timber read: found, or none. */
export type GoodRead = BoardRead & { result: Extract<IssueListResult, { ok: true; outcome: "found" | "none" }> };

export interface IssueBoard extends BoardMoves {
	/** The trackers the repository has set up, as last read. Undefined until the first read answered. */
	trackers: IssueTrackers | undefined;
	/** The tracker picked in the board's Tracker field, for this run. Null follows Timber's default. */
	picked: IssueTracker | null;
	/** The latest answer of each list, by `boardKey`. */
	latest: Readonly<Record<string, BoardRead>>;
	/** The latest answer that listed something (found or none), by `boardKey`. A failed read keeps it on screen. */
	good: Readonly<Record<string, GoodRead>>;
	/** The lists being read now, by `boardKey`, and `trackers` and `filters` while those are read. */
	reading: readonly string[];
	/** The latest answer about the Jira board's custom filters. Undefined until the first read answered. */
	filters: BoardFiltersResult | undefined;
	/** The custom filters of the latest read that found them, kept on screen when a later read failed. */
	foundFilters: readonly BoardFilter[] | null;
	/** The names of the ticked filters that turned out to be gone, for the hint, until the ticks change. */
	goneFilters: readonly string[];
	/** The latest answer about the GitHub Project's Status options. Undefined until the first read answered. */
	statuses: IssueStatusesResult | undefined;
	/** The Status options of the latest read that found them, kept on screen when a later read failed. */
	foundStatuses: readonly AllowedStatus[] | null;
	/** Whether `statuses` is of the current trackers: a Refresh makes it stale, and the next Project list reads it again. */
	statusesFresh: boolean;
	/** The details panel beside the board, or null while it is closed (./issue-details.ts). */
	details: DetailsPanel | null;
	/**
	 * Who an issue can be assigned to, by tracker: the latest answer, except
	 * that a failed read keeps a list found before. Missing until the first
	 * read answered.
	 */
	people: Readonly<Partial<Record<IssueTracker, IssuePeopleResult>>>;
	/** The issues being assigned now, by `assignKey`: each runs one assignment at a time. */
	assigning: readonly string[];
}

export const emptyBoard = (): IssueBoard => ({ trackers: undefined, picked: null, latest: {}, good: {}, reading: [], filters: undefined, foundFilters: null, goneFilters: [], statuses: undefined, foundStatuses: null, statusesFresh: false, details: null, people: {}, assigning: [], ...noMoves() });

/** The reading key of the Project's Status options. */
export const STATUSES_KEY = "statuses";

/** The board with the latest answer about the Project's Status options kept. A failure leaves the options found before as they were. */
export function withStatuses(board: IssueBoard, result: IssueStatusesResult): IssueBoard {
	return {
		...board,
		statuses: result,
		foundStatuses: result.ok && result.outcome === "found" ? result.statuses : board.foundStatuses,
		statusesFresh: true,
		reading: board.reading.filter(key => key !== STATUSES_KEY),
	};
}

/**
 * Where the board keeps the answers of one list: of a tracker, and of the
 * ticked custom filters when there are any. The IDs are sorted, since the
 * same filters ticked in another order read the same issues.
 */
export const boardKey = (tracker: IssueTracker, list: IssueList, filters: readonly string[] = []) =>
	filters.length === 0 ? `${tracker} ${list}` : `${tracker} ${list} filters:${[...filters].sort().join(",")}`;

/** The reading key of the custom filters. */
export const FILTERS_KEY = "filters";

/** The `reading` key of a tracker's people. */
export const peopleKey = (tracker: IssueTracker) => `people:${tracker}`;

/** The `assigning` key of an issue. Jira and Linear keys are compared without case, as Timber reads them. */
export const assignKey = (tracker: IssueTracker, key: string) => `${tracker}:${tracker === "github" ? key : key.toUpperCase()}`;

/** The board with a tracker's people answered. A failure keeps a list found before, so the menu keeps its people. */
export function withPeople(board: IssueBoard, tracker: IssueTracker, result: IssuePeopleResult): IssueBoard {
	const before = board.people[tracker];
	const keep = !(result.ok && result.outcome === "found") && before?.ok === true && before.outcome === "found";
	return { ...board, people: { ...board.people, [tracker]: keep ? before : result }, reading: board.reading.filter(key => key !== peopleKey(tracker)) };
}

/** The board with an issue's assignment started, or done. */
export function withAssigning(board: IssueBoard, key: string, assigning: boolean): IssueBoard {
	const others = board.assigning.filter(each => each !== key);
	return { ...board, assigning: assigning ? [...others, key] : others };
}

/** The tracker and list of a `boardKey`, plain or of a filter. */
function listOfKey(key: string): { tracker: string; list: string } {
	const [tracker = "", list = ""] = key.split(" ");
	return { tracker, list };
}

const isGood = (read: BoardRead): read is GoodRead => read.result.ok && (read.result.outcome === "found" || read.result.outcome === "none");

const notConfigured = (read: BoardRead | undefined) => read !== undefined && read.result.ok && read.result.outcome === "failed" && read.result.reason === "not-configured";

/**
 * The newest answer of the sprint family of a tracker: `sprint` and
 * `my-sprint`, plain or narrowed by any custom filters, which all need the
 * same setting.
 */
function newestSprintRead(board: IssueBoard, tracker: IssueTracker): BoardRead | undefined {
	let newest: BoardRead | undefined;
	for (const [key, read] of Object.entries(board.latest)) {
		const parts = listOfKey(key);
		if (parts.tracker !== tracker || !(ISSUE_LISTS as readonly string[]).includes(parts.list) || !isSprintList(parts.list as IssueList)) continue;
		if (newest === undefined || read.at >= newest.at) newest = read;
	}
	return newest;
}

/**
 * The lists of a tracker that Timber said are not set up. The lists of the
 * sprint family need the same setting, so they are not set up together,
 * when the newest answer of the family says so. Under custom filters
 * (`filtered`) only the sprint can be missing: the board stands in for the
 * Jira project Open issues needs, and Assigned to me needs no setting.
 */
export function hiddenLists(board: IssueBoard, tracker: IssueTracker, filtered = false): IssueList[] {
	const sprintHidden = notConfigured(newestSprintRead(board, tracker));
	return ISSUE_LISTS.filter(list => isSprintList(list) ? sprintHidden : !filtered && notConfigured(board.latest[boardKey(tracker, list)]));
}

/** Timber's words on what sets up a list that is not set up: for the sprint, those of the newest answer of its family. */
export function hiddenDiagnostic(board: IssueBoard, tracker: IssueTracker, list: IssueList): string {
	const read = isSprintList(list) ? newestSprintRead(board, tracker) : board.latest[boardKey(tracker, list)];
	return read !== undefined && read.result.ok && read.result.outcome === "failed" && read.result.reason === "not-configured" ? read.result.diagnostic : "";
}

/** One toggle as the board shows it: on or off, and, when it cannot be flipped, the list that is not set up in the way. */
export interface BoardToggle {
	on: boolean;
	/** The list flipping it would show, when that list is not set up. Null when it can be flipped. */
	blockedBy: IssueList | null;
}

/** The board's two toggles over the list shown, or over the remembered one when no list is set up. */
export function boardToggles(list: IssueList, hidden: readonly IssueList[]): { sprint: BoardToggle; assigned: BoardToggle } {
	const toggles = togglesOf(list);
	const toggle = (flipped: IssueList, on: boolean): BoardToggle => ({ on, blockedBy: hidden.includes(flipped) ? flipped : null });
	return {
		sprint: toggle(listOf({ ...toggles, sprint: !toggles.sprint }), toggles.sprint),
		assigned: toggle(listOf({ ...toggles, assigned: !toggles.assigned }), toggles.assigned),
	};
}

/** What the board shows now. */
export interface BoardView {
	/** Null when no tracker is set up, or while the trackers are read for the first time. */
	tracker: IssueTracker | null;
	/** The list shown, or null when none is set up for the tracker. */
	list: IssueList | null;
	/** The lists the picker leaves out, because they are not set up. */
	hidden: IssueList[];
	/** The latest answer of the list shown, when there is one. */
	latest: BoardRead | null;
	/** The latest answer of the list shown that listed something, kept on screen when a later read failed. */
	good: GoodRead | null;
	/** Whether the list shown, or the trackers, are being read. */
	reading: boolean;
	/** The ticked custom filters that narrow the list shown, in board order; empty for the toggles alone. */
	filters: FilterRef[];
}

/**
 * Whether the board has no custom filters to offer, as the latest answer
 * says: the Timber found cannot list them, or Timber says they are not set
 * up, as without `[jira].board`.
 */
function filtersOff(board: IssueBoard): boolean {
	const result = board.filters;
	if (result === undefined) return false;
	return result.ok ? result.outcome === "failed" && result.reason === "not-configured" : result.unsupported;
}

/** The IDs of some filters, for a read and its key. */
export const filterIds = (filters: readonly FilterRef[]) => filters.map(filter => filter.id);

/**
 * The custom filters that narrow the board: the ticked ones, on a Jira
 * board, once the board's filters were read this run, unless the Timber
 * found cannot list custom filters or the board has none set up. So a
 * Timber without `--board-filter` is never asked for one. Named as the
 * latest read of the board's filters names them, since a filter can be
 * renamed.
 */
export function shownFilters(board: IssueBoard, tracker: IssueTracker | null, ticked: readonly FilterRef[] | undefined): FilterRef[] {
	if (ticked === undefined || ticked.length === 0 || tracker !== "jira" || board.filters === undefined || filtersOff(board)) return [];
	return ticked.map(filter => {
		const listed = board.foundFilters?.find(one => one.id === filter.id);
		return listed === undefined ? { id: filter.id, name: filter.name } : { id: listed.id, name: listed.name };
	});
}

export function boardView(board: IssueBoard, remembered: IssueList | undefined, ticked?: readonly FilterRef[]): BoardView {
	const tracker = boardTracker(board.trackers, board.picked);
	if (tracker === null) return { tracker, list: null, hidden: [], latest: null, good: null, reading: board.reading.includes("trackers"), filters: [] };
	const filters = shownFilters(board, tracker, ticked);
	const hidden = hiddenLists(board, tracker, filters.length > 0);
	const list = shownList(remembered, hidden);
	if (list === null) {
		// Every list is not set up: the latest of the remembered one says why.
		const latest = board.latest[boardKey(tracker, remembered ?? "sprint")] ?? null;
		return { tracker, list, hidden, latest, good: null, reading: board.reading.some(key => key !== FILTERS_KEY && key !== STATUSES_KEY), filters };
	}
	const key = boardKey(tracker, list, filterIds(filters));
	return {
		tracker, list, hidden, filters,
		latest: board.latest[key] ?? null,
		good: board.good[key] ?? null,
		reading: board.reading.includes(key) || board.reading.includes("trackers"),
	};
}

/** The Custom filters menu as the board shows it. */
export type FilterMenu =
	/** Not on a Jira board, a Timber that cannot list custom filters, or a board without them set up. */
	| { kind: "hidden" }
	/** The board's filters, in board order, then any ticked one they do not list yet. */
	| { kind: "choices"; filters: readonly FilterRef[]; state: "found" | "reading" | "failed"; reason: string };

/**
 * What the menu offers. While the filters are read, or when they could not
 * be, the ticked ones are offered alone, so they can still be unticked;
 * `reason` is Timber's words on why they could not be read.
 */
export function filterMenu(board: IssueBoard, tracker: IssueTracker | null, ticked: readonly FilterRef[]): FilterMenu {
	if (tracker !== "jira" || filtersOff(board)) return { kind: "hidden" };
	const found = board.foundFilters ?? [];
	const extra = ticked.filter(filter => !found.some(one => one.id === filter.id));
	const filters = [...found.map(({ id, name }) => ({ id, name })), ...extra];
	const result = board.filters;
	if (board.foundFilters !== null) return { kind: "choices", filters, state: "found", reason: "" };
	if (result === undefined || board.reading.includes(FILTERS_KEY)) return { kind: "choices", filters, state: "reading", reason: "" };
	const reason = result.ok ? (result.outcome === "failed" ? result.diagnostic : "") : result.message;
	return { kind: "choices", filters, state: "failed", reason };
}

/**
 * The ticked filters with one ticked or unticked, in board order (those the
 * board does not list yet after them), or null when it would tick more
 * than Timber takes.
 */
export function toggledFilters(board: IssueBoard, ticked: readonly FilterRef[], filter: FilterRef): FilterRef[] | null {
	const on = ticked.some(one => one.id === filter.id);
	if (!on && ticked.length >= BOARD_FILTER_LIMIT) return null;
	const next = on ? ticked.filter(one => one.id !== filter.id) : [...ticked, { id: filter.id, name: filter.name }];
	const order = (board.foundFilters ?? []).map(one => one.id);
	const place = (one: FilterRef) => order.includes(one.id) ? order.indexOf(one.id) : order.length;
	return next.map((one, index) => ({ one, index })).sort((a, b) => place(a.one) - place(b.one) || a.index - b.index).map(({ one }) => one);
}

/** A filter's description, when the latest read gave it one. */
export function filterDescription(board: IssueBoard, id: string): string | null {
	return board.foundFilters?.find(filter => filter.id === id)?.description ?? null;
}

/** The board with the latest answer about the custom filters kept. A failure leaves the filters found before as they were. */
export function withFilters(board: IssueBoard, result: BoardFiltersResult): IssueBoard {
	return {
		...board,
		filters: result,
		foundFilters: result.ok && result.outcome === "found" ? result.filters : board.foundFilters,
		reading: board.reading.filter(key => key !== FILTERS_KEY),
	};
}

/**
 * The ticked filters that are gone: the latest read found the board's
 * filters and they are not among them. None while that cannot be told.
 */
export function goneFilters(board: IssueBoard, ticked: readonly FilterRef[]): FilterRef[] {
	if (board.foundFilters === null || board.filters?.ok !== true || board.filters.outcome !== "found") return [];
	const found = board.foundFilters;
	return ticked.filter(filter => !found.some(one => one.id === filter.id));
}

/** The board with one answer kept. A failure leaves the last good answer as it was. */
export function withRead(board: IssueBoard, key: string, read: BoardRead): IssueBoard {
	return {
		...board,
		latest: { ...board.latest, [key]: read },
		good: isGood(read) ? { ...board.good, [key]: read } : board.good,
		reading: board.reading.filter(other => other !== key),
	};
}

/** The board with a read of `key` started. */
export function withReading(board: IssueBoard, key: string): IssueBoard {
	return board.reading.includes(key) ? board : { ...board, reading: [...board.reading, key] };
}

/** One list to read: of the tracker alone, or narrowed by the IDs of custom filters. */
export interface BoardListRead {
	list: IssueList;
	filters: string[];
}

/**
 * The lists a Refresh, or opening the board, reads: the one shown, with
 * the custom filters that narrow it, and each one hidden as not set up, plain, so
 * a list set up since shows again. Asking Timber about a list that is still
 * not set up contacts nothing. A sprint that is not set up is asked about
 * once, as `sprint`, never as `my-sprint` too, which a Timber without
 * `--assigned` reads in two runs.
 */
export function listsToRead(board: IssueBoard, remembered: IssueList | undefined, ticked?: readonly FilterRef[]): BoardListRead[] {
	const view = boardView(board, remembered, ticked);
	if (view.tracker === null) return [];
	const reads: BoardListRead[] = view.list === null ? [] : [{ list: view.list, filters: filterIds(view.filters) }];
	for (const list of view.hidden) {
		if (list !== "my-sprint" && !reads.some(read => read.list === list && read.filters.length === 0)) reads.push({ list, filters: [] });
	}
	return reads;
}

/** The reading key of the open issues carrying a label, under the ticked custom filters, apart from the list's own. */
export const labelKey = (tracker: IssueTracker, filters: readonly string[], label: string) => `${boardKey(tracker, "open", filters)} label:${label}`;

/** The read of the open issues carrying the chosen label, as the board holds it. */
export interface LabelRead {
	label: string;
	key: string;
	latest: BoardRead | null;
	good: GoodRead | null;
	reading: boolean;
}

/**
 * The label the tracker is asked about with `open --label`: the chosen
 * one, when Open issues were read and cut off, so the label's issues may
 * not all be among them. Every other list is matched in the app: a sprint
 * is read whole, and Timber takes `--label` only on `open`. Null too for a
 * name Timber would refuse, such as a GitHub label with a comma.
 */
export function askedLabel(view: BoardView, quick: QuickFilters): string | null {
	if (view.tracker === null || view.list !== "open" || quick.label === null) return null;
	if (view.good?.result.outcome !== "found" || !view.good.result.truncated) return null;
	return canAskForLabel(view.tracker, quick.label) ? quick.label : null;
}

/** The read of the label asked about, or null when none is. */
export function labelRead(board: IssueBoard, view: BoardView, quick: QuickFilters): LabelRead | null {
	const label = askedLabel(view, quick);
	if (label === null || view.tracker === null) return null;
	const key = labelKey(view.tracker, filterIds(view.filters), label);
	return { label, key, latest: board.latest[key] ?? null, good: board.good[key] ?? null, reading: board.reading.includes(key) };
}

/** The issues the board shows under the quick filters, and how many the list holds before them. */
export interface ShownIssues {
	issues: SuggestedIssue[];
	/** The issues of the list read, before the quick filters. */
	total: number;
	/** Whether the tracker had more than were read: of the label's read when it answered, else of the list. */
	truncated: boolean;
}

/**
 * The list's issues that match the quick filters. When the label's own
 * read answered, its issues stand in for the list's, so a label is found
 * past where the list was cut off; until then, or when it could not be
 * read, the label is matched among the issues read.
 */
export function shownIssues(good: GoodRead, label: LabelRead | null, quick: QuickFilters): ShownIssues {
	const listed = good.result.outcome === "found" ? good.result : null;
	const total = listed?.issues.length ?? 0;
	const answered = label?.good?.result ?? null;
	if (answered !== null) {
		return answered.outcome === "found"
			? { issues: filterIssues(answered.issues, quick), total, truncated: answered.truncated }
			: { issues: [], total, truncated: false };
	}
	return { issues: filterIssues(listed?.issues ?? [], quick), total, truncated: listed?.truncated ?? false };
}
