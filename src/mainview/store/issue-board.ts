import { ISSUE_LISTS, type IssueList, type IssueListResult, canAskForLabel, isSprintList, listOf, togglesOf } from "../../shared/issue-lists";
import type { SuggestedIssue } from "../../shared/issue-search";
import { type QuickFilters, filterIssues } from "../../shared/quick-filters";
import type { IssueTrackers } from "../../shared/issue-trackers";
import type { AllowedStatus, IssueStatusesResult } from "../../shared/issue-statuses";
import type { IssueTracker } from "../../shared/model";
import { BOARD_FILTER_LIMIT, type BoardFilter, type BoardFiltersResult, type FilterRef } from "../../shared/board-filters";
import { SAVED_FILTER_LIMIT, type SavedFilter, type SavedFiltersResult } from "../../shared/saved-filters";
import { boardTracker, shownList } from "../issue-board-format";
import type { DetailsPanel } from "./issue-details";
import type { IssuePeopleResult } from "../../shared/issue-people";
import { type BoardMoves, noMoves } from "./issue-moves";
import { type Milestone, type MilestonesResult, NO_MILESTONE } from "../../shared/issue-milestones";
import type { PickedMilestone } from "../../shared/layout";

/**
 * The issues board of one repository, as the store holds it, and what it
 * shows. Pure. Lists are read only when the board opens, when another list or
 * tracker is picked, and on Refresh: never on a timer.
 *
 * Every answer is kept by tracker and list, and by the ticked custom and
 * saved filters for a narrowed list, so an answer that comes back after the person moved on
 * lands where it belongs and never on another list.
 */

/** One answer, and when it came. */
export interface BoardRead {
	result: IssueListResult;
	at: number;
	/** How many changes to the repository's issues the app had made when it was asked (issue 1282). */
	changes?: number;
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
	/** The latest answer about the saved Jira filters the login can see. Undefined until the first read answered. */
	savedFilters: SavedFiltersResult | undefined;
	/** The saved filters of the latest read that found them, kept on screen when a later read failed. */
	foundSavedFilters: readonly SavedFilter[] | null;
	/** The names of the ticked saved filters that turned out to be gone, for the hint, until the ticks change. */
	goneSavedFilters: readonly string[];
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
	/** The fields being set now, by `fieldKey` (issue 634): each field of an issue runs one change at a time. */
	changing: readonly string[];
	/** The latest answer about each tracker's open milestones (issue 636). Missing until the first read answered. */
	milestones: Readonly<Partial<Record<IssueTracker, MilestonesResult>>>;
	/** The milestones of each tracker's latest read that found them, kept on screen when a later read failed. */
	foundMilestones: Readonly<Partial<Record<IssueTracker, readonly Milestone[]>>>;
	/** The name of the picked milestone that turned out to be no longer open, for the hint, until another is picked. */
	goneMilestone: string | null;
}

export const emptyBoard = (): IssueBoard => ({ trackers: undefined, picked: null, latest: {}, good: {}, reading: [], filters: undefined, foundFilters: null, goneFilters: [], savedFilters: undefined, foundSavedFilters: null, goneSavedFilters: [], statuses: undefined, foundStatuses: null, statusesFresh: false, details: null, people: {}, assigning: [], changing: [], milestones: {}, foundMilestones: {}, goneMilestone: null, ...noMoves() });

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
 * The filters that narrow a list: the IDs of the board's custom filters
 * (`--board-filter`) and saved filters (`--filter`), and the milestone's
 * ID or `none` (`--milestone`), or null for all milestones.
 */
export interface ListFilters {
	board: readonly string[];
	saved: readonly string[];
	milestone: string | null;
}

export const NO_FILTERS: ListFilters = { board: [], saved: [], milestone: null };

/** Whether any filter narrows a list. */
export const isNarrowed = (filters: ListFilters) => filters.board.length > 0 || filters.saved.length > 0 || filters.milestone !== null;

/**
 * Where the board keeps the answers of one list: of a tracker, and of the
 * ticked custom and saved filters when there are any. The IDs are sorted,
 * since the same filters ticked in another order read the same issues.
 */
export function boardKey(tracker: IssueTracker, list: IssueList, filters: ListFilters = NO_FILTERS): string {
	const board = filters.board.length === 0 ? "" : ` filters:${[...filters.board].sort().join(",")}`;
	const saved = filters.saved.length === 0 ? "" : ` saved:${[...filters.saved].sort().join(",")}`;
	const milestone = filters.milestone === null ? "" : ` milestone:${filters.milestone}`;
	return `${tracker} ${list}${board}${saved}${milestone}`;
}

/** The reading key of the custom filters. */
export const FILTERS_KEY = "filters";

/** The reading key of the saved filters. */
export const SAVED_FILTERS_KEY = "saved-filters";

/** The `reading` key of a tracker's people. */
export const peopleKey = (tracker: IssueTracker) => `people:${tracker}`;

/** The `reading` key of a tracker's open milestones. */
export const milestonesKey = (tracker: IssueTracker) => `milestones:${tracker}`;

/** The board with a tracker's milestones answered. A failure keeps the milestones found before, so the select keeps its choices. */
export function withMilestones(board: IssueBoard, tracker: IssueTracker, result: MilestonesResult): IssueBoard {
	const found = result.ok && result.outcome === "found" ? { ...board.foundMilestones, [tracker]: result.milestones } : board.foundMilestones;
	return { ...board, milestones: { ...board.milestones, [tracker]: result }, foundMilestones: found, reading: board.reading.filter(key => key !== milestonesKey(tracker)) };
}

/**
 * Whether the Milestone filter is not offered on a tracker, as its latest
 * answer says: the Timber found cannot list milestones, so it has no
 * `--milestone` either, or Timber says they are not set up, as Linear
 * without a team.
 */
function milestonesOff(result: MilestonesResult | undefined): boolean {
	if (result === undefined) return false;
	return result.ok ? result.outcome === "failed" && result.reason === "not-configured" : result.unsupported;
}

/**
 * The milestone that narrows the board: the one picked, on its own
 * tracker, once that tracker's milestones were read this run, unless they
 * are not offered. So a Timber without `--milestone` is never asked for
 * one. Named as the latest read names it, since a milestone can be renamed.
 */
export function shownMilestone(board: IssueBoard, tracker: IssueTracker | null, picked: PickedMilestone | undefined): FilterRef | null {
	if (picked === undefined || tracker === null || picked.tracker !== tracker) return null;
	const result = board.milestones[tracker];
	if (result === undefined || milestonesOff(result)) return null;
	const listed = board.foundMilestones[tracker]?.find(one => one.id === picked.id);
	return { id: picked.id, name: listed?.name ?? picked.name };
}

/**
 * Whether the picked milestone is gone: the latest read found the whole
 * list of its tracker's open milestones and it is not in it. A list Timber
 * cut off can leave out one still open, and `none` is never gone.
 */
export function isMilestoneGone(board: IssueBoard, picked: PickedMilestone | undefined): boolean {
	if (picked === undefined || picked.id === NO_MILESTONE) return false;
	const result = board.milestones[picked.tracker];
	if (result?.ok !== true || result.outcome !== "found" || result.truncated) return false;
	return !result.milestones.some(one => one.id === picked.id);
}

/** One choice of the Milestone select, past All milestones: a milestone, with its open count when known, or No milestone. */
export interface MilestoneChoice {
	id: string;
	name: string;
	openIssues: number | null;
}

/** The Milestone select as the board shows it. */
export type MilestoneMenu =
	/** The Timber found cannot list milestones: the select says what it needs. */
	| { kind: "unsupported"; message: string }
	/** Timber says the tracker has no milestones set up here, with its words on why. */
	| { kind: "not-set-up"; reason: string }
	/**
	 * The open milestones found, in Timber's order, then the picked one when
	 * they do not list it; while they are read, or when they could not be,
	 * the picked one alone, so it can still be cleared. `reason` is why they
	 * could not be read.
	 */
	| { kind: "choices"; choices: MilestoneChoice[]; state: "found" | "reading" | "failed"; reason: string };

/** What the Milestone select offers on a tracker. */
export function milestoneMenu(board: IssueBoard, tracker: IssueTracker, picked: PickedMilestone | undefined): MilestoneMenu {
	const result = board.milestones[tracker];
	if (result !== undefined && !result.ok && result.unsupported) return { kind: "unsupported", message: result.message };
	if (result?.ok === true && result.outcome === "failed" && result.reason === "not-configured") return { kind: "not-set-up", reason: result.diagnostic };
	const found = board.foundMilestones[tracker] ?? null;
	// A milestone with no open issue would only lengthen the menu, so it is offered only when picked; one the tracker did not count stays.
	const offered = (found ?? []).filter(one => one.openIssues !== 0 || (picked?.tracker === tracker && picked.id === one.id));
	const listed: MilestoneChoice[] = offered.map(({ id, name, openIssues }) => ({ id, name, openIssues }));
	const own = picked !== undefined && picked.tracker === tracker && picked.id !== NO_MILESTONE && !listed.some(one => one.id === picked.id);
	const choices = own ? [...listed, { id: picked.id, name: picked.name, openIssues: null }] : listed;
	if (found !== null) return { kind: "choices", choices, state: "found", reason: "" };
	if (result === undefined || board.reading.includes(milestonesKey(tracker))) return { kind: "choices", choices, state: "reading", reason: "" };
	return { kind: "choices", choices, state: "failed", reason: result.ok ? (result.outcome === "failed" ? result.diagnostic : "") : result.message };
}

/** The `assigning` key of an issue. Jira and Linear keys are compared without case, as Timber reads them. */
export const assignKey = (tracker: IssueTracker, key: string) => `${tracker}:${tracker === "github" ? key : key.toUpperCase()}`;

/** The board with a tracker's people answered. A failure keeps a list found before, so the menu keeps its people. */
export function withPeople(board: IssueBoard, tracker: IssueTracker, result: IssuePeopleResult): IssueBoard {
	const before = board.people[tracker];
	const keep = !(result.ok && result.outcome === "found") && before?.ok === true && before.outcome === "found";
	return { ...board, people: { ...board.people, [tracker]: keep ? before : result }, reading: board.reading.filter(key => key !== peopleKey(tracker)) };
}

/** The `changing` key of one field of an issue. */
export const fieldKey = (tracker: IssueTracker, key: string, field: string) => `${assignKey(tracker, key)}:${field}`;

/** The board with a change of an issue's field started, or done. */
export function withChanging(board: IssueBoard, key: string, changing: boolean): IssueBoard {
	const others = board.changing.filter(each => each !== key);
	return { ...board, changing: changing ? [...others, key] : others };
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
	/** The ticked saved filters that narrow the list shown, in the order ticked; empty for none. */
	savedFilters: FilterRef[];
	/** The milestone that narrows the list shown, by its ID or `none`, or null for all milestones. */
	milestone: FilterRef | null;
}

/** The filters that narrow the list a view shows. */
export const viewFilters = (view: Pick<BoardView, "filters" | "savedFilters" | "milestone">): ListFilters => ({ board: filterIds(view.filters), saved: filterIds(view.savedFilters), milestone: view.milestone?.id ?? null });

/**
 * Whether a kind of filter is not offered, as its latest answer says: the
 * Timber found cannot list them, or Timber says they are not set up, as
 * custom filters without `[jira].board`.
 */
function filtersOff(result: BoardFiltersResult | SavedFiltersResult | undefined): boolean {
	if (result === undefined) return false;
	return result.ok ? result.outcome === "failed" && result.reason === "not-configured" : result.unsupported;
}

/** The ticked filters of one kind that apply: on Jira, once that kind was read this run and is offered, named as the latest read names them. */
function appliedFilters(result: BoardFiltersResult | SavedFiltersResult | undefined, found: readonly FilterRef[] | null, tracker: IssueTracker | null, ticked: readonly FilterRef[] | undefined): FilterRef[] {
	if (ticked === undefined || ticked.length === 0 || tracker !== "jira" || result === undefined || filtersOff(result)) return [];
	return ticked.map(filter => {
		const listed = found?.find(one => one.id === filter.id);
		return listed === undefined ? { id: filter.id, name: filter.name } : { id: listed.id, name: listed.name };
	});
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
	return appliedFilters(board.filters, board.foundFilters, tracker, ticked);
}

/**
 * The saved filters that narrow the board, the same way: the ticked ones,
 * on Jira, once the saved filters were read this run, unless the Timber
 * found cannot list them, so a Timber without `--filter` is never asked
 * for one.
 */
export function shownSavedFilters(board: IssueBoard, tracker: IssueTracker | null, ticked: readonly FilterRef[] | undefined): FilterRef[] {
	return appliedFilters(board.savedFilters, board.foundSavedFilters, tracker, ticked);
}

/** The reading key of a repository the dashboard of every repository reads, or has waiting to be read. */
export const DASHBOARD_KEY = "dashboard";

/** The reading keys that are not of a list. */
const NOT_LISTS: readonly string[] = [FILTERS_KEY, SAVED_FILTERS_KEY, STATUSES_KEY, DASHBOARD_KEY];

/** Whether a reading key is of a list: not of filters, statuses, people, or milestones. */
const isListKey = (key: string) => !NOT_LISTS.includes(key) && !key.startsWith("people:") && !key.startsWith("milestones:");

export function boardView(board: IssueBoard, remembered: IssueList | undefined, ticked?: readonly FilterRef[], tickedSaved?: readonly FilterRef[], picked?: PickedMilestone): BoardView {
	const tracker = boardTracker(board.trackers, board.picked);
	if (tracker === null) return { tracker, list: null, hidden: [], latest: null, good: null, reading: board.reading.includes("trackers"), filters: [], savedFilters: [], milestone: null };
	const filters = shownFilters(board, tracker, ticked);
	const savedFilters = shownSavedFilters(board, tracker, tickedSaved);
	const milestone = shownMilestone(board, tracker, picked);
	const hidden = hiddenLists(board, tracker, filters.length > 0 || savedFilters.length > 0);
	const list = shownList(remembered, hidden);
	if (list === null) {
		// Every list is not set up: the latest of the remembered one says why.
		const latest = board.latest[boardKey(tracker, remembered ?? "sprint")] ?? null;
		return { tracker, list, hidden, latest, good: null, reading: board.reading.some(isListKey), filters, savedFilters, milestone };
	}
	const key = boardKey(tracker, list, viewFilters({ filters, savedFilters, milestone }));
	return {
		tracker, list, hidden, filters, savedFilters, milestone,
		latest: board.latest[key] ?? null,
		good: board.good[key] ?? null,
		reading: board.reading.includes(key) || board.reading.includes("trackers"),
	};
}

/** One group of the Custom filters menu: the board's custom filters, or the saved filters. */
export type FilterGroup =
	/** Not offered: a Timber that cannot list them, or, for custom filters, a board without them set up. */
	| { kind: "hidden" }
	/** The filters found, in their order, then any ticked one they do not list. */
	| { kind: "choices"; filters: readonly FilterRef[]; state: "found" | "reading" | "failed"; reason: string };

/** The Custom filters menu as the board shows it. */
export type FilterMenu =
	/** Not on a Jira board, or neither kind of filter is offered. */
	| { kind: "hidden" }
	| { kind: "choices"; board: FilterGroup; saved: FilterGroup };

/**
 * What one group offers. While its filters are read, or when they could
 * not be, the ticked ones are offered alone, so they can still be
 * unticked; `reason` is Timber's words on why they could not be read.
 */
function filterGroup(result: BoardFiltersResult | SavedFiltersResult | undefined, found: readonly FilterRef[] | null, reading: boolean, ticked: readonly FilterRef[]): FilterGroup {
	if (filtersOff(result)) return { kind: "hidden" };
	const listed = found ?? [];
	const extra = ticked.filter(filter => !listed.some(one => one.id === filter.id));
	const filters = [...listed.map(({ id, name }) => ({ id, name })), ...extra];
	if (found !== null) return { kind: "choices", filters, state: "found", reason: "" };
	if (result === undefined || reading) return { kind: "choices", filters, state: "reading", reason: "" };
	const reason = result.ok ? (result.outcome === "failed" ? result.diagnostic : "") : result.message;
	return { kind: "choices", filters, state: "failed", reason };
}

/** What the menu offers: on Jira, the board's custom filters and the saved filters, each group when it is offered. */
export function filterMenu(board: IssueBoard, tracker: IssueTracker | null, ticked: readonly FilterRef[], tickedSaved: readonly FilterRef[] = []): FilterMenu {
	if (tracker !== "jira") return { kind: "hidden" };
	const boardGroup = filterGroup(board.filters, board.foundFilters, board.reading.includes(FILTERS_KEY), ticked);
	const saved = filterGroup(board.savedFilters, board.foundSavedFilters, board.reading.includes(SAVED_FILTERS_KEY), tickedSaved);
	return boardGroup.kind === "hidden" && saved.kind === "hidden" ? { kind: "hidden" } : { kind: "choices", board: boardGroup, saved };
}

/**
 * The ticked filters with one ticked or unticked, in board order (those the
 * board does not list yet after them), or null when it would tick more
 * than Timber takes.
 */
export function toggledFilters(board: IssueBoard, ticked: readonly FilterRef[], filter: FilterRef): FilterRef[] | null {
	const next = toggledRefs(ticked, filter, BOARD_FILTER_LIMIT);
	if (next === null) return null;
	const order = (board.foundFilters ?? []).map(one => one.id);
	const place = (one: FilterRef) => order.includes(one.id) ? order.indexOf(one.id) : order.length;
	return next.map((one, index) => ({ one, index })).sort((a, b) => place(a.one) - place(b.one) || a.index - b.index).map(({ one }) => one);
}

/** Ticks with one ticked, at the end, or unticked; null when it would tick more than `limit`. */
function toggledRefs(ticked: readonly FilterRef[], filter: FilterRef, limit: number): FilterRef[] | null {
	const on = ticked.some(one => one.id === filter.id);
	if (!on && ticked.length >= limit) return null;
	return on ? ticked.filter(one => one.id !== filter.id) : [...ticked, { id: filter.id, name: filter.name }];
}

/**
 * The ticked saved filters with one ticked or unticked, in the order ticked,
 * or null when it would tick more than Timber takes. Their order does not
 * change what is listed, and the order Jira lists them in changes with a star.
 */
export const toggledSavedFilters = (ticked: readonly FilterRef[], filter: FilterRef) => toggledRefs(ticked, filter, SAVED_FILTER_LIMIT);

/** Whether the latest read of the saved filters found them cut off at Timber's 200. */
export const savedFiltersCut = (board: IssueBoard) => board.savedFilters?.ok === true && board.savedFilters.outcome === "found" && board.savedFilters.truncated;

/** How a saved filter is marked in the menu: starred, and whose it is when it is not the login's own. Null when the latest read did not list it. */
export function savedFilterMarks(board: IssueBoard, id: string): Pick<SavedFilter, "owner" | "mine" | "starred"> | null {
	const found = board.foundSavedFilters?.find(filter => filter.id === id);
	return found === undefined ? null : { owner: found.owner, mine: found.mine, starred: found.starred };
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

/** The board with the latest answer about the saved filters kept. A failure leaves the filters found before as they were. */
export function withSavedFilters(board: IssueBoard, result: SavedFiltersResult): IssueBoard {
	return {
		...board,
		savedFilters: result,
		foundSavedFilters: result.ok && result.outcome === "found" ? result.filters : board.foundSavedFilters,
		reading: board.reading.filter(key => key !== SAVED_FILTERS_KEY),
	};
}

/**
 * The ticked saved filters that are gone: the latest read found the whole
 * list and they are not in it. A list Timber cut off at 200 can leave out
 * a filter that is still there, so then none is gone.
 */
export function goneSavedFilters(board: IssueBoard, ticked: readonly FilterRef[]): FilterRef[] {
	const result = board.savedFilters;
	if (result?.ok !== true || result.outcome !== "found" || result.truncated) return [];
	return ticked.filter(filter => !result.filters.some(one => one.id === filter.id));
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

/** One list to read: of the tracker alone, or narrowed by the IDs of custom and saved filters. */
export interface BoardListRead {
	list: IssueList;
	filters: ListFilters;
}

/**
 * The lists a Refresh, or opening the board, reads: the one shown, with
 * the custom filters that narrow it, and each one hidden as not set up, plain, so
 * a list set up since shows again. Asking Timber about a list that is still
 * not set up contacts nothing. A sprint that is not set up is asked about
 * once, as `sprint`, never as `my-sprint` too, which a Timber without
 * `--assigned` reads in two runs.
 */
export function listsToRead(board: IssueBoard, remembered: IssueList | undefined, ticked?: readonly FilterRef[], tickedSaved?: readonly FilterRef[], picked?: PickedMilestone): BoardListRead[] {
	const view = boardView(board, remembered, ticked, tickedSaved, picked);
	if (view.tracker === null) return [];
	const reads: BoardListRead[] = view.list === null ? [] : [{ list: view.list, filters: viewFilters(view) }];
	for (const list of view.hidden) {
		if (list !== "my-sprint" && !reads.some(read => read.list === list && !isNarrowed(read.filters))) reads.push({ list, filters: NO_FILTERS });
	}
	return reads;
}

/** The reading key of the open issues carrying a label, under the ticked filters, apart from the list's own. */
export const labelKey = (tracker: IssueTracker, filters: ListFilters, label: string) => `${boardKey(tracker, "open", filters)} label:${label}`;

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
	const key = labelKey(view.tracker, viewFilters(view), label);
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
