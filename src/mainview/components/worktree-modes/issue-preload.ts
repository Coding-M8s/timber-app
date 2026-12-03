import { type IssueListResult, SUGGESTION_LISTS, type SuggestionList } from "../../../shared/issue-lists";
import { type IssueSearchFailureReason, type SuggestedIssue, issueMatch } from "../../../shared/issue-search";
import type { IssueTracker } from "../../../shared/model";
import { TRACKING_SETTINGS_PLACE, describeSuggestionList } from "../../issue-board-format";
import { TRACKER_NAMES } from "../../issue-format";
import { otherAssignee } from "../../start-work-format";

/**
 * The issues the New worktree dialog reads when it opens, for its Name
 * suggestions, and what is listed from them. Pure.
 *
 * Three lists of one tracker are read at the same time: `open`, `assigned`,
 * so the person's own issues are never lost to `open`'s cap, and
 * `my-sprint`, so the person's sprint issues come first. The suggestions
 * are the open issues among them that are the person's or unassigned:
 * an issue Timber says is someone else's is left out, by the rule Start
 * work uses (`otherAssignee`), and one whose assignment nobody can tell is
 * kept.
 */

/** The lists read for the suggestions (`SUGGESTION_LISTS`). */
export const PRELOADED_LISTS = SUGGESTION_LISTS;
export type PreloadedList = SuggestionList;

/** Each list's answer, or "reading" while it is read. */
export type Preload = Record<PreloadedList, IssueListResult | "reading">;

export const READING_PRELOAD: Preload = { "open": "reading", "assigned": "reading", "my-sprint": "reading" };

/** The quiet line while nothing is listed yet. */
export const OPENING_READ_HINT = "Reading open issues";

export const UNSUPPORTED_HINT = "Issue suggestions need a Timber built from its main branch.";

/** Why the tracker gave no issues, for a search and for a list alike. */
export function reasonHint(tracker: IssueTracker, reason: IssueSearchFailureReason): string {
	const name = TRACKER_NAMES[tracker];
	switch (reason) {
		case "offline": return `No suggestions: ${name} could not be reached.`;
		case "sign-in-needed": return tracker === "github"
			? "No suggestions: GitHub needs a sign-in. Run gh auth login."
			: `No suggestions: ${name} needs a sign-in. Set it up in ${TRACKING_SETTINGS_PLACE}.`;
		case "not-configured": return `No suggestions: ${name} is not set up for searching.`;
		case "not-found":
		case "forbidden": return `No suggestions: this ${name} login cannot search these issues.`;
		case "failed": return `No suggestions: ${name} did not answer the search.`;
	}
}

const found = (read: IssueListResult | "reading"): SuggestedIssue[] => read !== "reading" && read.ok && read.outcome === "found" ? read.issues : [];
const identity = (issue: Pick<SuggestedIssue, "tracker" | "key">) => `${issue.tracker}:${issue.key}`;
const notSomeoneElses = (issue: SuggestedIssue) => otherAssignee(issue) === null;

/**
 * The issues to suggest from what was read: open issues that are not
 * someone else's, once each, the person's sprint issues first, then their
 * other issues, then the rest. My sprint's issues that are not done count
 * too, so the list shows as soon as the sprint answers.
 */
export function preloadedIssues(preload: Preload): SuggestedIssue[] {
	const sprint = found(preload["my-sprint"]).filter(issue => issue.status.category !== "closed");
	const assigned = found(preload.assigned);
	const sprintKeys = new Set(sprint.map(identity));
	const assignedKeys = new Set(assigned.map(identity));
	const group = (issue: SuggestedIssue) => sprintKeys.has(identity(issue)) ? 0 : issue.assignedToMe === true || assignedKeys.has(identity(issue)) ? 1 : 2;
	const seen = new Set<string>();
	const all = [...found(preload.open), ...assigned, ...sprint].filter(issue => {
		const key = identity(issue);
		if (seen.has(key) || !notSomeoneElses(issue)) return false;
		seen.add(key);
		return true;
	});
	// Array sort is stable, so each group keeps the order the lists gave.
	return all.sort((a, b) => group(a) - group(b));
}

/** The preloaded issues that match typed text, on key or title words, in their order. */
export const localMatches = (issues: readonly SuggestedIssue[], text: string): SuggestedIssue[] => issues.filter(issue => issueMatch(issue, text) !== null);

/**
 * Whether the preloaded issues settle typed text with no search: some
 * match, and `open` was read whole. A capped or unread `open` can miss a
 * match, so then Timber is asked too.
 */
export function settlesText(preload: Preload | undefined, matches: readonly SuggestedIssue[]): boolean {
	const open = preload?.open;
	if (open === undefined || open === "reading" || !open.ok || matches.length === 0) return false;
	return open.outcome === "none" || (open.outcome === "found" && !open.truncated);
}

/** A search's issues under the local matches: never someone else's, never twice, and never moving a local match. */
export function mergeUnder(local: readonly SuggestedIssue[], searched: readonly SuggestedIssue[]): SuggestedIssue[] {
	const listed = new Set(local.map(identity));
	return [...local, ...searched.filter(issue => notSomeoneElses(issue) && !listed.has(identity(issue)))];
}

/** Where the highlighted issue is in a list rebuilt around it, so a list that fills in never moves the highlight to another issue. -1 when it is gone. */
export function keptHighlight(before: readonly SuggestedIssue[], highlighted: number, after: readonly SuggestedIssue[]): number {
	const issue = before[highlighted];
	if (issue === undefined) return -1;
	return after.findIndex(candidate => identity(candidate) === identity(issue));
}

/** The quiet line for a list that could not be read, or null for one that was. */
function failureHint(tracker: IssueTracker, read: IssueListResult | "reading"): string | null {
	if (read === "reading" || (read.ok && read.outcome !== "failed")) return null;
	if (!read.ok) return read.unsupported ? UNSUPPORTED_HINT : `No suggestions: could not list ${TRACKER_NAMES[tracker]} issues.`;
	return reasonHint(tracker, read.reason);
}

/** What an empty Name shows: the list under its caption, that it is still read, or a quiet line for why nothing is listed. */
export type PreloadNote =
	| { kind: "list"; issues: SuggestedIssue[]; caption: string }
	| { kind: "reading" }
	| { kind: "hint"; hint: string };

/**
 * What an empty Name shows from what was read so far. The list shows as
 * soon as one read has an issue to list, and fills in as the others
 * answer. With nothing to list, the line waits for `open` and `assigned`,
 * not for the sprint, which only orders the list and whose issues are mine
 * and so in `assigned` too, and then names `open`'s failure, else
 * `assigned`'s, else says there is nothing. A missing sprint is not told.
 */
export function preloadNote(tracker: IssueTracker, preload: Preload): PreloadNote {
	const issues = preloadedIssues(preload);
	const { open } = preload;
	if (issues.length > 0) {
		const truncated = open !== "reading" && open.ok && open.outcome === "found" && open.truncated;
		const incomplete = failureHint(tracker, open) !== null;
		return { kind: "list", issues, caption: describeSuggestionList(tracker, issues.length, truncated, incomplete) };
	}
	if (open === "reading" || preload.assigned === "reading") return { kind: "reading" };
	const hint = failureHint(tracker, open) ?? failureHint(tracker, preload.assigned);
	return { kind: "hint", hint: hint ?? `No open issue in ${TRACKER_NAMES[tracker]} is yours or unassigned.` };
}
