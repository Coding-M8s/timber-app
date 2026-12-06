import { type IssueList, type IssueListFailureReason, LIST_LIMIT, type Sprint, type SprintSource, isSprintList, issueListArguments } from "../shared/issue-lists";
import { describeCommandLine } from "../shared/command-line";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueTrackers } from "../shared/issue-trackers";
import type { IssueStatusCategory } from "../shared/issues";
import type { IssueTracker } from "../shared/model";
import { BOARD_FILTER_LIMIT } from "../shared/board-filters";
import { SAVED_FILTER_LIMIT } from "../shared/saved-filters";
import { TRACKER_NAMES } from "./issue-format";

/**
 * The words and the shape of the issues board. Pure. The board shows only
 * what Timber listed: the tracker's own status names, the sprint's name, and
 * each issue's assignee. A failure is said quietly, in a word and a line,
 * never as a dialog or a prompt to sign in.
 */

export const ISSUES_ROW_LABEL = "Issues";

export const LIST_LABELS: Record<IssueList, string> = { "sprint": "Current sprint", "assigned": "Assigned to me", "open": "Open issues", "my-sprint": "My issues in the current sprint" };

/** The board's two toggles, in the order they show. */
export const TOGGLE_LABELS = { sprint: "Current sprint", assigned: "Assigned to me" } as const;

/** The board's columns, by the tracker's grouping of each status. */
export type BoardColumnId = "open" | "in-progress" | "done";

const COLUMN_ORDER: readonly BoardColumnId[] = ["open", "in-progress", "done"];
const COLUMN_LABELS: Record<BoardColumnId, string> = { "open": "Open", "in-progress": "In progress", "done": "Done" };
const COLUMN_OF: Record<IssueStatusCategory, BoardColumnId> = { "open": "open", "in-progress": "in-progress", "closed": "done" };

export interface BoardColumn {
	id: BoardColumnId;
	label: string;
	/** The tracker's own status names in this column, in the order the list first has them. */
	statuses: string[];
	issues: SuggestedIssue[];
}

/**
 * The columns of one list. GitHub issues are only open or closed, so a
 * GitHub board has no In progress column. Only a sprint list has a Done
 * column: Assigned to me alone and Open issues hold only issues that are
 * not done, with custom filters ticked too. An issue whose status falls
 * outside those columns still gets its column: nothing Timber listed is
 * ever left out.
 */
export function boardColumns(issues: readonly SuggestedIssue[], list: IssueList, tracker: IssueTracker): BoardColumn[] {
	const done = isSprintList(list);
	const wanted = new Set<BoardColumnId>(COLUMN_ORDER.filter(id => !(id === "in-progress" && tracker === "github") && !(id === "done" && !done)));
	for (const issue of issues) wanted.add(COLUMN_OF[issue.status.category]);
	const columns = COLUMN_ORDER.filter(id => wanted.has(id)).map((id): BoardColumn => ({ id, label: COLUMN_LABELS[id], statuses: [], issues: [] }));
	for (const issue of issues) {
		const column = columns.find(candidate => candidate.id === COLUMN_OF[issue.status.category])!;
		column.issues.push(issue);
		if (issue.status.name !== "" && !column.statuses.includes(issue.status.name)) column.statuses.push(issue.status.name);
	}
	return columns;
}

const SOURCE_WORDS: Record<SprintSource, string> = {
	"jira-board": "Jira board",
	"jira-jql": "saved Jira query",
	"github-iteration": "GitHub project iteration",
	"github-milestone": "GitHub milestone",
	"linear-cycle": "Linear cycle",
};

const count = (issues: number, truncated: boolean) => `${issues}${truncated ? "+" : ""} ${issues === 1 && !truncated ? "issue" : "issues"}`;

/** Names in quotes, joined as a sentence lists them: "“A”", "“A” and “B”", "“A”, “B”, and “C”". */
export function quotedNames(names: readonly string[]): string {
	const quoted = names.map(name => `\u201c${name}\u201d`);
	if (quoted.length <= 2) return quoted.join(" and ");
	return `${quoted.slice(0, -1).join(", ")}, and ${quoted.at(-1)}`;
}

/** How many ticked filters the summary names before it counts the rest. */
const NAMED_FILTERS = 3;

/** The ticked filters as the summary names them: the first three, then how many more. */
function namedFilters(names: readonly string[]): string {
	if (names.length <= NAMED_FILTERS) return quotedNames(names);
	const more = names.length - NAMED_FILTERS;
	return `${names.slice(0, NAMED_FILTERS).map(name => `\u201c${name}\u201d`).join(", ")}, and ${more} more`;
}

/**
 * The line under the board's title, such as "Sprint 42, Jira board, 12
 * issues", or "Sprint 42, Jira board, assigned to you, 3 issues" with both
 * toggles on. Ticked custom filters, then ticked saved filters, are named
 * before the count, such as "Open issues on the Jira board, matching “To
 * Do” and “Bugs”, 4 issues". A list narrowed by saved filters alone is read
 * through Jira's search, not the board: "Open issues in Jira, matching
 * “Needs My attention”, 3 issues". `partial` adds that the list may be
 * incomplete.
 */
export function describeListSummary(list: IssueList, tracker: IssueTracker, sprint: Sprint | null, issues: number, truncated: boolean, partial = false, filters: readonly string[] = [], savedFilters: readonly string[] = []): string {
	const mine = list === "my-sprint" ? ", assigned to you" : "";
	const names = [...filters, ...savedFilters];
	const matching = names.length > 0 ? `, matching ${namedFilters(names)}` : "";
	const incomplete = partial ? ", may be incomplete" : "";
	if (isSprintList(list) && sprint !== null) {
		const name = sprint.name === null ? `The ${SOURCE_WORDS[sprint.source]}` : `${sprint.name}, ${SOURCE_WORDS[sprint.source]}`;
		return `${name}${mine}${matching}, ${count(issues, truncated)}${incomplete}`;
	}
	// Narrowed by custom filters, a list holds only the board's issues.
	const place = filters.length > 0 ? `on the ${TRACKER_NAMES[tracker]} board` : `in ${TRACKER_NAMES[tracker]}`;
	return `${LIST_LABELS[list]} ${place}${matching}, ${count(issues, truncated)}${incomplete}`;
}

/**
 * The line above the New worktree dialog's suggestions under an empty Name:
 * the tracker's open issues that are the person's or unassigned, such as
 * "Open issues in GitHub, yours or unassigned, 23 issues". `truncated` adds
 * the board's "+" when the open issues were capped, and `incomplete` says
 * the open issues could not be read, so only the person's are listed.
 */
export function describeSuggestionList(tracker: IssueTracker, issues: number, truncated: boolean, incomplete: boolean): string {
	return `${LIST_LABELS.open} in ${TRACKER_NAMES[tracker]}, yours or unassigned, ${count(issues, truncated)}${incomplete ? ", may be incomplete" : ""}`;
}

/** The line for my issues in the sprint from a Timber without `sprint --assigned`, which the app joined from two lists. */
export function describePartial(tracker: IssueTracker): string {
	const others = tracker === "github" ? ", issues of other repositories in the project," : "";
	return `This Timber cannot list only your issues in the sprint, so these are the sprint's issues among the first ${LIST_LIMIT} open issues assigned to you. Done issues${others} and any past those ${LIST_LIMIT} may be missing. A Timber built from its main branch lists them all.`;
}

/** The short label beside the sidebar's Issues row: the sprint's name, once a read found one. */
export function sprintLabel(sprint: Sprint | null): string | null {
	return sprint?.name ?? null;
}

/** The line at the end of a list the tracker cut off. */
export function describeTruncated(list: IssueList, tracker: IssueTracker): string {
	return isSprintList(list)
		? `${TRACKER_NAMES[tracker]} has more issues in this sprint than Timber lists.`
		: `The first ${LIST_LIMIT} are shown. ${TRACKER_NAMES[tracker]} has more.`;
}

/** The line for a list with nothing in it. */
export function describeEmptyList(list: IssueList, tracker: IssueTracker): { title: string; text: string } {
	if (list === "sprint") return { title: "Nothing in the current sprint", text: `The sprint has no issues in ${TRACKER_NAMES[tracker]}.` };
	if (list === "my-sprint") return { title: "Nothing assigned to you in the current sprint", text: `Your ${TRACKER_NAMES[tracker]} issues in the sprint show here, in every status.` };
	if (list === "assigned") return { title: "Nothing assigned to you", text: `Open ${TRACKER_NAMES[tracker]} issues assigned to you show here.` };
	return { title: "No open issues", text: `Open ${TRACKER_NAMES[tracker]} issues show here, newest first.` };
}

/** The line for a list narrowed by custom filters with nothing in it. */
export const EMPTY_FILTERED = { title: "Nothing matches the ticked custom filters", text: "Only the board's issues that match every ticked filter show. Untick one, or turn a toggle off, to see more." };

/**
 * The line for a list narrowed by a saved filter with nothing in it. Open
 * issues and Assigned to me keep `[jira].project` beside a saved filter,
 * and a filter shared by someone else is often about another project.
 */
export const EMPTY_SAVED_FILTERED = {
	title: "Nothing matches the ticked filters",
	text: "Only issues that match every ticked filter show. A saved filter may cover other projects than this repository's, so it can match nothing here. Untick one, or turn a toggle off, to see more.",
};

/** The line for a narrowed list with nothing in it: of saved filters when one is ticked, else of the board's. */
export const emptyFiltered = (savedTicked: boolean) => savedTicked ? EMPTY_SAVED_FILTERED : EMPTY_FILTERED;

/** The Custom filters menu's button, its search box, and what the menu says when it lists none. */
export const CUSTOM_FILTERS_LABEL = "Custom filters";
export const SEARCH_FILTERS_LABEL = "Search custom filters";
export const READING_FILTERS = "Reading the board's custom filters...";
export const NO_BOARD_FILTERS = "This Jira board has no custom filters. A team-managed board has none.";
export const BOARD_ONLY_NOTE = "While a board filter is ticked, only the board's issues that match every ticked one show.";
export const BOARD_FILTERS_HEADING = "Board filters";
export const SAVED_FILTERS_HEADING = "Saved filters";
export const READING_SAVED_FILTERS = "Reading your saved filters...";
export const NO_SAVED_FILTERS = "Jira has no saved filters of yours, and none shared with you.";
export const NO_FILTERS_AT_ALL = "This Jira board has no custom filters, and Jira has no saved filters of yours or shared with you. A team-managed board has no custom filters: save a filter in Jira to use it here.";
export const STARRED_MARK = "Starred";
export const SAVED_FILTER_LIMIT_NOTE = `Timber applies at most ${SAVED_FILTER_LIMIT} saved filters at once. Untick one to tick another.`;
/** Timber lists the starred ones first, so starring one in Jira brings it into the first 200. */
export const SAVED_FILTERS_CUT = "Jira has more saved filters than Timber lists. Star one in Jira to list it here.";
export const FILTER_LIMIT_NOTE = `Timber applies at most ${BOARD_FILTER_LIMIT} at once. Untick one to tick another.`;

/** The button's name for a screen reader, with how many are ticked. */
export function describeFiltersButton(ticked: number): string {
	return ticked === 0 ? CUSTOM_FILTERS_LABEL : `${CUSTOM_FILTERS_LABEL}, ${ticked} ticked`;
}

/** What the menu says when a search matches none of the board's filters. */
export function describeNoFilterMatch(text: string): string {
	return `No custom filters match \u201c${text.trim()}\u201d.`;
}

/**
 * The menu's filters whose names hold the searched text, case ignored, in
 * board order. Empty text keeps them all.
 */
export function matchingFilters<Filter extends { name: string }>(filters: readonly Filter[], text: string): Filter[] {
	const wanted = text.trim().toLowerCase();
	return wanted === "" ? [...filters] : filters.filter(filter => filter.name.toLowerCase().includes(wanted));
}

/** How a saved filter that is not the login's own is marked, with its owner when Jira named one. */
export function describeSharedBy(owner: string | null): string {
	return owner === null ? "Shared" : `Shared by ${owner}`;
}

/** The words under a saved filter's name in the menu: starred, and whose it is when it is not the login's own. Null for neither. */
export function describeSavedMarks(marks: { owner: string | null; mine: boolean; starred: boolean } | null): string | null {
	if (marks === null) return null;
	const words = [...(marks.starred ? [STARRED_MARK] : []), ...(marks.mine ? [] : [describeSharedBy(marks.owner)])];
	return words.length === 0 ? null : words.join(", ");
}

/** The hint under the pickers when the saved filters could not be read, with Timber's reason. */
export function describeSavedFiltersNotRead(reason: string): string {
	return `Timber could not read the saved filters. ${reason}`.trim();
}

/** The hint under the pickers for ticked saved filters that are no longer among those Jira shows the login. */
export function describeGoneSavedFilters(names: readonly string[]): string {
	const one = names.length === 1;
	return `${quotedNames(names)} ${one ? "is" : "are"} no longer ${one ? "a saved filter" : "saved filters"} you can see in Jira, so ${one ? "it is" : "they are"} no longer ticked.`;
}

/** One group of the Custom filters menu as its note sees it: not offered, or its state and how many it holds, shows under the search, and has ticked. */
export type FilterGroupNote =
	| { kind: "hidden" }
	| { kind: "choices"; state: "found" | "reading" | "failed"; reason: string; total: number; shown: number; ticked: number; truncated?: boolean };

/**
 * The one line under the menu's filters: what is being read or could not
 * be, else that there are no filters at all, else that the search matches
 * none, else that a group has as many ticked as Timber takes, each with
 * its own limit, then that Timber cut the saved filters off. Empty when
 * there is nothing to say. A group found empty beside one with filters says
 * nothing: its heading is simply not drawn.
 */
export function describeFilterMenuNote(board: FilterGroupNote, saved: FilterGroupNote, text: string): string {
	const cut = saved.kind === "choices" && saved.truncated === true ? SAVED_FILTERS_CUT : "";
	return [menuNote(board, saved, text), cut].filter(line => line !== "").join(" ");
}

/** The menu's line before any word that the saved filters were cut off. */
function menuNote(board: FilterGroupNote, saved: FilterGroupNote, text: string): string {
	const pending = [
		groupPending(board, READING_FILTERS, describeFiltersNotRead),
		groupPending(saved, READING_SAVED_FILTERS, describeSavedFiltersNotRead),
	].filter(line => line !== "");
	if (pending.length > 0) return pending.join(" ");
	const groups = [board, saved].flatMap(group => group.kind === "choices" ? [group] : []);
	if (groups.every(group => group.total === 0)) return noFiltersNote(board, saved);
	if (groups.every(group => group.shown === 0)) return describeNoFilterMatch(text);
	const full = (group: FilterGroupNote, limit: number) => group.kind === "choices" && group.ticked >= limit;
	return [full(board, BOARD_FILTER_LIMIT) ? FILTER_LIMIT_NOTE : "", full(saved, SAVED_FILTER_LIMIT) ? SAVED_FILTER_LIMIT_NOTE : ""].filter(line => line !== "").join(" ");
}

/** What a group says while it is read, or once it could not be; empty once found or when hidden. */
function groupPending(group: FilterGroupNote, reading: string, notRead: (reason: string) => string): string {
	if (group.kind === "hidden" || group.state === "found") return "";
	return group.state === "reading" ? reading : notRead(group.reason);
}

/** What the menu says with no filter in any group it shows. */
function noFiltersNote(board: FilterGroupNote, saved: FilterGroupNote): string {
	if (board.kind === "hidden") return NO_SAVED_FILTERS;
	return saved.kind === "hidden" ? NO_BOARD_FILTERS : NO_FILTERS_AT_ALL;
}

/**
 * The command that lists what the board shows, as the menu's foot shows
 * it: `timber` and the list's arguments with the filters that apply now, a
 * `--board-filter` per ticked custom filter and a `--filter` per ticked
 * saved filter, and `--milestone` for the milestone picked.
 */
export function describeListCommand(list: IssueList, tracker: IssueTracker, boardFilters: readonly string[], savedFilters: readonly string[], milestone: string | null = null): string {
	return describeCommandLine(["timber", ...issueListArguments(list, tracker, boardFilters, null, savedFilters, milestone)]);
}

/** The hint under the pickers when the custom filters could not be read, with Timber's reason. */
export function describeFiltersNotRead(reason: string): string {
	return `Timber could not read the board's custom filters. ${reason}`.trim();
}

/** The hint under the pickers for ticked filters that are no longer on the board. */
export function describeGoneFilters(names: readonly string[]): string {
	const one = names.length === 1;
	return `${quotedNames(names)} ${one ? "is" : "are"} no longer ${one ? "a custom filter" : "custom filters"} of the Jira board, so ${one ? "it is" : "they are"} no longer ticked.`;
}

/** The button that opens Settings at the repository's Issue tracking, where the default tracker, the Jira site, the sprint, project, milestone, and team, and the Jira and Linear logins are set. */
export const OPEN_TRACKING_SETTINGS = "Open Issue tracking settings";

/** Where Issue tracking is, in words, for text that points there. */
export const TRACKING_SETTINGS_PLACE = "Settings, Repository, Issue tracking";

/**
 * Whether a list that failed for this reason offers Issue tracking
 * settings: one not set up, one whose board, project, milestone, or team
 * Timber cannot find, and one with no usable login, which is saved or
 * replaced there for Jira and Linear, and tested there for GitHub.
 */
export function offersTrackingSettings(reason: IssueListFailureReason): boolean {
	return reason === "not-configured" || reason === "not-found" || reason === "sign-in-needed";
}

/**
 * The line for a tracker with no usable login, and the command to run in a
 * terminal when Settings cannot sign in: Jira and Linear logins are saved
 * in Settings, and saving there reads the board again; a GitHub login comes
 * from the GitHub CLI, which Settings can only test. For Jira, Timber says
 * the same when no site is set. Saving in Settings reads an open board
 * again, but a test of the login saves nothing, so each ends with Refresh.
 */
function signInNeeded(tracker: IssueTracker): { text: string; command: string | null } {
	if (tracker === "github") return { text: `${TRACKING_SETTINGS_PLACE} can test the GitHub login. To sign in, run gh auth login in a terminal, or set GH_TOKEN, then Refresh.`, command: "gh auth login" };
	if (tracker === "jira") return { text: `Check the Jira site and its login in ${TRACKING_SETTINGS_PLACE}, then Refresh.`, command: null };
	return { text: `Check or replace the Linear key in ${TRACKING_SETTINGS_PLACE}, then Refresh.`, command: null };
}

export const NO_CURRENT_SPRINT = { title: "No current sprint", text: "The sprint is set up, and nothing is running in it right now." };

/** The quiet word for a list that could not be read, beside the board's title, and the line for when nothing was read before. */
export function describeListFailure(reason: IssueListFailureReason, tracker: IssueTracker): { word: string; title: string; text: string; command: string | null } {
	const name = TRACKER_NAMES[tracker];
	switch (reason) {
		case "offline": return { word: "offline", title: `Could not reach ${name}.`, text: "Check the connection, then Refresh.", command: null };
		case "sign-in-needed": return { word: "sign-in needed", title: tracker === "jira" ? "Timber has no usable Jira site or login." : `Timber has no usable login for ${name}.`, ...signInNeeded(tracker) };
		case "not-found": return { word: "not found", title: `Timber cannot find what this list reads in ${name}.`, text: "Check the board, project, milestone, or team in Timber's settings.", command: null };
		case "forbidden": return { word: "no access", title: `Timber's ${name} login may not read this list.`, text: "Timber's reason is below.", command: null };
		case "not-configured": return { word: "not set up", title: `This list is not set up for ${name}.`, text: "Timber's reason is below.", command: null };
		case "failed": return { word: "not read", title: `Timber could not read this list from ${name}.`, text: "Timber's reason is below.", command: null };
	}
}

/**
 * The hint under the toggles for one list that is not set up, with Timber's
 * own words on which setting adds it. The app does not guess the setting:
 * Timber knows what each list of each tracker needs. The sprint's hint
 * stands for both sprint lists.
 */
export function describeHiddenList(list: IssueList, tracker: IssueTracker, diagnostic: string): string {
	const label = isSprintList(list) ? LIST_LABELS.sprint : LIST_LABELS[list];
	return `${label} is not set up for ${TRACKER_NAMES[tracker]}. ${diagnostic}`.trim();
}

/** Why a toggle cannot be flipped: flipping it would show a list that is not set up. */
export function describeBlockedToggle(on: boolean, blockedBy: IssueList, tracker: IssueTracker): string {
	const name = TRACKER_NAMES[tracker];
	if (isSprintList(blockedBy)) return `${LIST_LABELS.sprint} is not set up for ${name}.`;
	return `Turning this ${on ? "off" : "on"} shows ${LIST_LABELS[blockedBy]}, which is not set up for ${name}.`;
}

/**
 * The list the board shows: the one remembered for the repository, unless
 * it is not set up, then the first that is, in the order Current sprint,
 * Assigned to me, Open issues, both. Null when no list is set up. The
 * remembered toggles are kept, so a list that is set up again later shows
 * again.
 */
export function shownList(remembered: IssueList | undefined, hidden: readonly IssueList[]): IssueList | null {
	const fallbacks: IssueList[] = ["sprint", "assigned", "open", "my-sprint"];
	const order: IssueList[] = remembered === undefined ? fallbacks : [remembered, ...fallbacks];
	return order.find(list => !hidden.includes(list)) ?? null;
}

/** The tracker the board reads: the one picked on the board when it is still set up, else Timber's default, else the first set up. */
export function boardTracker(trackers: IssueTrackers | undefined, picked: IssueTracker | null): IssueTracker | null {
	if (trackers === undefined || !trackers.ok) return null;
	if (picked !== null && trackers.available.includes(picked)) return picked;
	if (trackers.defaultTracker !== null) return trackers.defaultTracker;
	return trackers.available[0] ?? null;
}

/** The trackers the board's Tracker field offers: none unless two or more are set up. */
export function boardTrackerChoices(trackers: IssueTrackers | undefined): IssueTracker[] {
	return trackers?.ok && trackers.available.length >= 2 ? trackers.available : [];
}

/** The words of one of the Tracker field's options. Timber's default says so. */
export function boardTrackerOption(trackers: IssueTrackers | undefined, tracker: IssueTracker): string {
	return trackers?.ok && trackers.defaultTracker === tracker ? `${TRACKER_NAMES[tracker]} (default)` : TRACKER_NAMES[tracker];
}

export const NO_TRACKER = {
	title: "No issue tracker is set up",
	text: `Set up Jira or Linear in ${TRACKING_SETTINGS_PLACE}: a Jira site and its login, or a Linear key. GitHub issues need a github.com remote on this repository. Then Refresh.`,
};

/** The quiet word for when the latest read ended in a failure that is not a tracker's reason, such as a Timber that could not be run. */
export const LIST_NOT_READ = "not read";
