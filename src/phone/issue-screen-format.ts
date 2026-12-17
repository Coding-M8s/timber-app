import type { SuggestedIssue } from "../shared/issue-search";
import type { QuickFilters } from "../shared/quick-filters";
import { listedIssues } from "../mainview/issue-board-body";
import { type ShownColumn } from "../mainview/issue-view-format";
import type { BoardView, LabelRead } from "../mainview/store/issue-board";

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
