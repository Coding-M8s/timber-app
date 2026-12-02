import { ISSUE_LISTS, type IssueList, type IssueListResult, isSprintList, listOf, togglesOf } from "../../shared/issue-lists";
import type { IssueTrackers } from "../../shared/issue-trackers";
import type { IssueTracker } from "../../shared/model";
import type { FilterRef, SavedFilter, SavedFiltersResult } from "../../shared/saved-filters";
import { boardTracker, shownList } from "../issue-board-format";

/**
 * The issues board of one repository, as the store holds it, and what it
 * shows. Pure. Lists are read only when the board opens, when another list or
 * tracker is picked, and on Refresh: never on a timer.
 *
 * Every answer is kept by tracker and list, and by saved filter for a
 * filter's list, so an answer that comes back after the person moved on
 * lands where it belongs and never on another list.
 */

/** One answer, and when it came. */
export interface BoardRead {
	result: IssueListResult;
	at: number;
}

/** A list Timber read: found, or none. */
export type GoodRead = BoardRead & { result: Extract<IssueListResult, { ok: true; outcome: "found" | "none" }> };

export interface IssueBoard {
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
	/** The latest answer about the Jira account's saved filters. Undefined until the first read answered. */
	filters: SavedFiltersResult | undefined;
	/** The saved filters of the latest read that found them, kept on screen when a later read failed. */
	foundFilters: readonly SavedFilter[] | null;
	/** The name of the remembered filter that turned out to be gone, for the hint, until another is picked. */
	goneFilter: string | null;
}

export const emptyBoard = (): IssueBoard => ({ trackers: undefined, picked: null, latest: {}, good: {}, reading: [], filters: undefined, foundFilters: null, goneFilter: null });

/** Where the board keeps the answers of one list: of a tracker, and of a saved filter when one is named. */
export const boardKey = (tracker: IssueTracker, list: IssueList, filter: string | null = null) => filter === null ? `${tracker} ${list}` : `${tracker} ${list} filter:${filter}`;

/** The reading key of the saved filters. */
export const FILTERS_KEY = "filters";

/** The tracker and list of a `boardKey`, plain or of a filter. */
function listOfKey(key: string): { tracker: string; list: string } {
	const [tracker = "", list = ""] = key.split(" ");
	return { tracker, list };
}

const isGood = (read: BoardRead): read is GoodRead => read.result.ok && (read.result.outcome === "found" || read.result.outcome === "none");

const notConfigured = (read: BoardRead | undefined) => read !== undefined && read.result.ok && read.result.outcome === "failed" && read.result.reason === "not-configured";

/**
 * The newest answer of the sprint family of a tracker: `sprint` and
 * `my-sprint`, plain or of any saved filter with Current sprint on, which
 * all need the same setting.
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
 * when the newest answer of the family says so. Under a saved filter
 * (`filtered`) only the sprint can be missing: the filter's own list stands
 * in for Open issues and Assigned to me, which need no other setting.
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
	/** The saved filter whose issues are shown, narrowed by the toggles, or null for the toggles alone. */
	filter: FilterRef | null;
}

/** Whether the Timber found cannot list saved filters, as the latest answer says. */
const filtersUnsupported = (board: IssueBoard) => board.filters !== undefined && !board.filters.ok && board.filters.unsupported;

/**
 * The saved filter the board shows: the remembered one, on a Jira board,
 * unless the Timber found cannot list saved filters. Named as the latest
 * list of the account's filters names it, since a filter can be renamed.
 */
export function shownFilter(board: IssueBoard, tracker: IssueTracker | null, remembered: FilterRef | undefined): FilterRef | null {
	if (remembered === undefined || tracker !== "jira" || filtersUnsupported(board)) return null;
	const listed = board.foundFilters?.find(filter => filter.id === remembered.id);
	return listed === undefined ? remembered : { id: listed.id, name: listed.name };
}

export function boardView(board: IssueBoard, remembered: IssueList | undefined, rememberedFilter?: FilterRef): BoardView {
	const tracker = boardTracker(board.trackers, board.picked);
	if (tracker === null) return { tracker, list: null, hidden: [], latest: null, good: null, reading: board.reading.includes("trackers"), filter: null };
	const filter = shownFilter(board, tracker, rememberedFilter);
	const hidden = hiddenLists(board, tracker, filter !== null);
	const list = shownList(remembered, hidden);
	if (list === null) {
		// Every list is not set up: the latest of the remembered one says why.
		const latest = board.latest[boardKey(tracker, remembered ?? "sprint")] ?? null;
		return { tracker, list, hidden, latest, good: null, reading: board.reading.some(key => key !== FILTERS_KEY), filter };
	}
	const key = boardKey(tracker, list, filter?.id ?? null);
	return {
		tracker, list, hidden, filter,
		latest: board.latest[key] ?? null,
		good: board.good[key] ?? null,
		reading: board.reading.includes(key) || board.reading.includes("trackers"),
	};
}

/** The Saved filter select as the board shows it. */
export type FilterPicker =
	/** Not on a Jira board, or the Timber found cannot list saved filters. */
	| { kind: "hidden" }
	/** The first read of the filters is under way. */
	| { kind: "reading" }
	/** The account has no starred or owned filters. */
	| { kind: "empty" }
	/** The filters could not be read, and none is remembered: Timber's words on why. */
	| { kind: "failed"; reason: string }
	/** None, then these: the filters read, or only the remembered one when they could not be read. */
	| { kind: "choices"; filters: readonly SavedFilter[] };

export function filterPicker(board: IssueBoard, tracker: IssueTracker | null, filter: FilterRef | null): FilterPicker {
	if (tracker !== "jira" || filtersUnsupported(board)) return { kind: "hidden" };
	const remembered: SavedFilter[] = filter === null ? [] : [{ ...filter, owner: null, starred: false, ownedByMe: false }];
	if (board.foundFilters !== null) {
		const listed = filter === null || board.foundFilters.some(one => one.id === filter.id) ? board.foundFilters : [...board.foundFilters, ...remembered];
		return listed.length === 0 ? { kind: "empty" } : { kind: "choices", filters: listed };
	}
	if (filter !== null) return { kind: "choices", filters: remembered };
	if (board.filters === undefined) return { kind: "reading" };
	const result = board.filters;
	return { kind: "failed", reason: result.ok ? (result.outcome === "failed" ? result.diagnostic : "") : result.message };
}

/** The board with the latest answer about the saved filters kept. A failure leaves the filters found before as they were. */
export function withFilters(board: IssueBoard, result: SavedFiltersResult): IssueBoard {
	return {
		...board,
		filters: result,
		foundFilters: result.ok && result.outcome === "found" ? result.filters : board.foundFilters,
		reading: board.reading.filter(key => key !== FILTERS_KEY),
	};
}

/**
 * Whether a remembered filter is gone: the account's filters were found
 * and it is not among them, as for a filter deleted, unshared, or
 * unstarred and not owned. False while that cannot be told.
 */
export function filterGone(board: IssueBoard, filter: FilterRef): boolean {
	return board.foundFilters !== null && board.filters?.ok === true && board.filters.outcome === "found" && !board.foundFilters.some(one => one.id === filter.id);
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

/** One list to read: of the tracker alone, or of a saved filter. */
export interface BoardListRead {
	list: IssueList;
	filter: string | null;
}

/**
 * The lists a Refresh, or opening the board, reads: the one shown, of the
 * saved filter shown if any, and each one hidden as not set up, plain, so
 * a list set up since shows again. Asking Timber about a list that is still
 * not set up contacts nothing. A sprint that is not set up is asked about
 * once, as `sprint`, never as `my-sprint` too, which a Timber without
 * `--assigned` reads in two runs.
 */
export function listsToRead(board: IssueBoard, remembered: IssueList | undefined, rememberedFilter?: FilterRef): BoardListRead[] {
	const view = boardView(board, remembered, rememberedFilter);
	if (view.tracker === null) return [];
	const reads: BoardListRead[] = view.list === null ? [] : [{ list: view.list, filter: view.filter?.id ?? null }];
	for (const list of view.hidden) {
		if (list !== "my-sprint" && !reads.some(read => read.list === list && read.filter === null)) reads.push({ list, filter: null });
	}
	return reads;
}
