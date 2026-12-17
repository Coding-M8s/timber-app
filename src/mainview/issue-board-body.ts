import { type IssueList, isSprintList } from "../shared/issue-lists";
import type { SuggestedIssue } from "../shared/issue-search";
import type { AllowedStatus } from "../shared/issue-statuses";
import type { IssueTracker } from "../shared/model";
import { NO_CURRENT_SPRINT, NO_TRACKER, boardColumns, describeEmptyList, describeHiddenList, describeListFailure, describePartial, emptyFiltered, offersTrackingSettings } from "./issue-board-format";
import { TRACKER_NAMES } from "./issue-format";
import { type ShownColumn, projectColumns, projectStatusesFor, statusGroupColumns, trackerColumns } from "./issue-view-format";
import { emptyInMilestone } from "./milestone-format";
import { type BoardView, type GoodRead, type IssueBoard, hiddenDiagnostic } from "./store/issue-board";
import { boardStatuses } from "./store/issue-moves";

/**
 * What the issues board shows in its body, decided once for the window and
 * for the phone page (issue 919), so both say the same of one tracker and
 * lay the same list out in the same columns. Pure.
 */

/** Why there are no issues to show: a title, and what is known of it. */
export interface QuietBody {
	kind: "quiet";
	title: string;
	text?: string | undefined;
	detail?: string | null | undefined;
	command?: string | null | undefined;
	/** Whether Issue tracking settings is where what is missing is set. */
	settings: boolean;
}

export type BoardBody =
	| { kind: "loading" }
	| QuietBody
	/** A list with issues in it. */
	| { kind: "issues"; good: GoodRead; list: IssueList; tracker: IssueTracker };

const quiet = (words: Omit<QuietBody, "kind" | "settings">, settings = false): QuietBody => ({ kind: "quiet", ...words, settings });

/** While no tracker applies: the trackers are read, could not be, or none is set up. */
function noTrackerBody(trackers: IssueBoard["trackers"]): BoardBody {
	if (trackers === undefined) return { kind: "loading" };
	if (!trackers.ok) return quiet({ title: "The issue trackers could not be read.", detail: trackers.message });
	return quiet(NO_TRACKER, true);
}

function unsupportedBody(version: string | null): BoardBody {
	return quiet({ title: "The issues board needs a Timber built from its main branch.", text: version === null ? undefined : `This Timber is ${version}. No Timber release has timber __app-issues yet.` });
}

function noListBody({ latest }: BoardView, tracker: IssueTracker): BoardBody {
	const reason = latest?.result.ok && latest.result.outcome === "failed" ? latest.result.diagnostic : null;
	return quiet({ title: `No list is set up for ${TRACKER_NAMES[tracker]}.`, detail: reason }, true);
}

/** For the last good list: its issues, or why it is empty. */
function goodBody(view: BoardView, good: GoodRead, list: IssueList, tracker: IssueTracker): BoardBody {
	if (good.result.outcome === "none") return quiet(isSprintList(list) ? NO_CURRENT_SPRINT : describeEmptyList(list, tracker));
	if (good.result.issues.length > 0) return { kind: "issues", good, list, tracker };
	const filtered = view.filters.length > 0 || view.savedFilters.length > 0;
	const empty = filtered ? emptyFiltered(view.savedFilters.length > 0) : view.milestone !== null ? emptyInMilestone(view.milestone) : describeEmptyList(list, tracker);
	// Joined from two lists by a Timber without --assigned: an empty board may still be missing some of mine.
	return quiet({ title: empty.title, text: good.result.partial ? describePartial(tracker) : empty.text });
}

/** While no good list is known: the latest answer's failure, or that it is read. */
function unreadBody({ latest }: BoardView, tracker: IssueTracker): BoardBody {
	if (latest === null) return { kind: "loading" };
	const { result } = latest;
	if (!result.ok) return quiet({ title: "Timber could not list the issues.", detail: result.message });
	if (result.outcome !== "failed") return { kind: "loading" };
	const failure = describeListFailure(result.reason, tracker);
	return quiet({ title: failure.title, text: failure.text, detail: result.diagnostic, command: failure.command }, offersTrackingSettings(result.reason));
}

/** The board's body. `version` is the Timber found, when known, named when it is too old. */
export function boardBodyOf(view: BoardView, trackers: IssueBoard["trackers"], version: string | null): BoardBody {
	const { tracker, list, latest, good } = view;
	if (tracker === null) return noTrackerBody(trackers);
	if (latest !== null && !latest.result.ok && latest.result.unsupported) return unsupportedBody(version);
	if (list === null) return noListBody(view, tracker);
	return good !== null ? goodBody(view, good, list, tracker) : unreadBody(view, tracker);
}

/** The issues of the list shown, before any quick filter. */
export const listedIssues = ({ good }: Pick<BoardView, "good">): readonly SuggestedIssue[] => good?.result.outcome === "found" ? good.result.issues : [];

/** The GitHub Project's Status options the Board is laid out by, when it is. */
export function projectStatusesOf(view: BoardView, board: IssueBoard): readonly AllowedStatus[] | null {
	return view.tracker === "github" ? projectStatusesFor(listedIssues(view), board.foundStatuses) : null;
}

/**
 * The Board's columns: one per Project Status option; one per status of a
 * Jira or Linear board (`trackerStatuses`), so a drop on a column moves
 * the issue there; else, for GitHub without a Project, Open and Done. They
 * are of the whole list and the statuses learned, so a filter or a move
 * never takes a column away.
 */
export function boardColumnsOf(board: IssueBoard, view: BoardView, issues: readonly SuggestedIssue[], list: IssueList, tracker: IssueTracker): ShownColumn[] {
	const projectStatuses = projectStatusesOf(view, board);
	if (projectStatuses !== null) return projectColumns(issues, projectStatuses);
	if (tracker === "github") return statusGroupColumns(boardColumns(issues, list, tracker));
	return trackerColumns(issues, boardStatuses(board, tracker, listedIssues(view)) ?? []);
}

/** A hint per list that is not set up. */
export interface BoardHint { list: IssueList; id: string; text: string }

/** Each list that is not set up, in Timber's words on what adds it. The sprint's hint stands for both sprint lists. */
export function boardHints({ tracker, hidden }: BoardView, board: IssueBoard): BoardHint[] {
	if (tracker === null) return [];
	return hidden.filter(one => one !== "my-sprint").map(one => ({ list: one, id: `board-hint-${one}`, text: describeHiddenList(one, tracker, hiddenDiagnostic(board, tracker, one)) }));
}
