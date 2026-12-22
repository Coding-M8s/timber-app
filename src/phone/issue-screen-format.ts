import type { SuggestedIssue } from "../shared/issue-search";
import type { QuickFilters } from "../shared/quick-filters";
import { type BoardBody, boardBodyOf, boardColumnsOf, listedIssues, projectStatusesOf } from "../mainview/issue-board-body";
import { type ShownColumn } from "../mainview/issue-view-format";
import { type BoardView, type LabelRead, boardView, labelRead, shownIssues } from "../mainview/store/issue-board";
import { withMovesShown } from "../mainview/store/issue-moves";
import type { PhoneBoard } from "./issue-board";

/** The decisions and words of the phone's issues screen (issue 919), kept apart from its markup so they are tested without a browser. */

export const ISSUES_TEXT = {
	title: "Issues",
	filters: "Filters",
	refresh: "Refresh",
	reading: "Reading the issues",
	lists: "Lists",
	columns: "Columns",
	emptyColumn: "No issues here.",
	done: "Done",
	gone: "This issue is not in the list shown now.",
	notConnected: "Not connected to Timber.",
} as const;

/** The Issues row of an open repository on Workspace, for a screen reader. */
export const describeIssuesButton = (repository: string) => `Issues of ${repository}`;

/** The column shown: the one chosen while the board has it, else the first with issues, else the first. */
export function shownColumn(columns: readonly ShownColumn[], chosen: string | null): ShownColumn | null {
	return columns.find(column => column.id === chosen) ?? columns.find(column => column.issues.length > 0) ?? columns[0] ?? null;
}

/** What the board shows: its state with the view and the label's read made from it. */
export interface LaidBoard extends PhoneBoard {
	view: BoardView;
	label: LabelRead | null;
}

/** What the body holds: the columns under the filters, or null when there is no issue to lay out. */
export function columnsOf({ board, view, label, quick, column }: LaidBoard, body: BoardBody) {
	if (body.kind !== "issues") return null;
	const found = shownIssues(body.good, label, quick);
	const columns = boardColumnsOf(board, view, withMovesShown(found.issues, board.moving), body.list, body.tracker);
	return { found, columns, column: shownColumn(columns, column), showStatus: body.tracker === "github" && projectStatusesOf(view, board) === null };
}

/** The column that shows the issue at an address (issue 1166), by id, or null when the board as it is now shows it nowhere. */
export function placeOnBoard(state: PhoneBoard, url: string): string | null {
	const view = boardView(state.board, state.list);
	const laid = columnsOf({ ...state, view, label: labelRead(state.board, view, state.quick) }, boardBodyOf(view, state.board.trackers, null));
	return laid?.columns.find(({ issues }) => issues.some(issue => issue.url === url))?.id ?? null;
}

/** How many filters the Filters sheet holds that are set: the label, Blocked, and each person. Search is on the screen itself. */
export const filtersSet = (quick: QuickFilters): number => (quick.label === null ? 0 : 1) + (quick.blocked ? 1 : 0) + quick.people.length;

/** The issues the filters' choices come from: the list read, then those of the label's own read that it does not hold, as on the desktop. */
export function choiceIssues(view: BoardView, label: LabelRead | null): readonly SuggestedIssue[] {
	const listed = listedIssues(view);
	const labelled = label?.good?.result.outcome === "found" ? label.good.result.issues : [];
	if (labelled.length === 0) return listed;
	const known = new Set(listed.map(issue => issue.url));
	return [...listed, ...labelled.filter(issue => !known.has(issue.url))];
}
