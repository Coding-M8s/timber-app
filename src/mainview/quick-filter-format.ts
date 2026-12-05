import type { IssueTracker } from "../shared/model";
import { TRACKER_NAMES } from "./issue-format";
import type { LabelRead, ShownIssues } from "./store/issue-board";

/** The words of the issues board's quick filters (issue 630). */
export const QUICK_FILTERS_TEXT = {
	toolbar: "Quick filters",
	search: "Search issues",
	searchPlaceholder: "Search title or key",
	label: "Label",
	anyLabel: "All labels",
	labelsUnknown: "This Timber does not list the issues' labels, so there are none to choose from.",
	blocked: "Blocked",
	blockedHint: "Only the issues blocked by an open issue or labeled blocked",
	blockedUnknown: "This Timber does not say which issues are blocked.",
	people: "Filter by assignee",
	unassigned: "Unassigned",
	clear: "Clear filters",
	noMatch: { title: "No issues match these filters", text: "Change the search, Label, Blocked, or people, or clear the filters, to see more." },
} as const;

/** The tooltip and name of a person's button. */
export const personTitle = (name: string | null) => name === null ? "Show unassigned issues" : `Show issues assigned to ${name}`;

/** How many show of the list, while a quick filter is set. */
export const describeShown = ({ issues, total }: ShownIssues) => `Showing ${issues.length} of ${total}`;

/**
 * The line about the label asked of the tracker, or null when there is
 * nothing to say: it answered, or none is asked. Until it answers, and when
 * it cannot, the label is matched among the issues read.
 */
export function describeLabelRead(read: LabelRead | null, tracker: IssueTracker, total: number): string | null {
	if (read === null) return null;
	const name = TRACKER_NAMES[tracker];
	const among = `the label is matched among the ${total} issues read`;
	const latest = read.latest;
	if (latest === null || (read.reading && read.good === null)) return `Asking ${name} for every open issue labeled ${read.label}. Until it answers, ${among}.`;
	if (!latest.result.ok) return latest.result.unsupported ? `${latest.result.message} Until then, ${among}.` : `Timber could not ask ${name} for the issues labeled ${read.label}, so ${among}: ${latest.result.message}`;
	if (latest.result.outcome === "failed" && read.good === null) return `${name} did not list the issues labeled ${read.label}, so ${among}: ${latest.result.diagnostic}`;
	return null;
}
