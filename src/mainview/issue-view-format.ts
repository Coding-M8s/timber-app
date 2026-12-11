import type { SuggestedIssue } from "../shared/issue-search";
import type { AllowedStatus, IssueStatusesResult } from "../shared/issue-statuses";
import type { IssueTrackers } from "../shared/issue-trackers";
import type { IssueView } from "../shared/layout";
import type { IssueStatusCategory } from "../shared/issues";
import type { IssueTracker } from "../shared/model";
import type { BoardColumn, BoardColumnId } from "./issue-board-format";
import type { ThemeTagColor } from "../shared/worktree-tags";

/**
 * The shape and words of the issues board's two views, a Board of columns
 * and a List of rows, and of the parts an issue shows in both: its labels,
 * its assignee's initials, and its status. Pure. The label chip and the
 * initials are made to be used again by an issue's details and its menus.
 */

export const VIEW_LABELS: Record<IssueView, string> = { board: "Board", list: "List" };

/**
 * The view the board shows: the one chosen for the repository, else a List
 * for GitHub without a Project, whose issues are only open or closed, so
 * columns add little, and a Board for everything else.
 */
export function shownIssueView(remembered: IssueView | undefined, tracker: IssueTracker | null, trackers: IssueTrackers | undefined): IssueView {
	if (remembered !== undefined) return remembered;
	return tracker === "github" && trackers?.ok === true && trackers.githubProject === null ? "list" : "board";
}

/** One column of the Board: its words, the tracker's status names in it, and its issues. */
export interface ShownColumn {
	id: string;
	label: string;
	/** The tracker's own status names in this column, shown beside it. None for a Project's column, which is one status. */
	statuses: string[];
	/** The category its dot shows, or none for No status. */
	category: IssueStatusCategory | null;
	issues: SuggestedIssue[];
}

const CATEGORY_OF_COLUMN: Record<BoardColumnId, IssueStatusCategory> = { "open": "open", "in-progress": "in-progress", "done": "closed" };

/** The Open, In progress, and Done columns, each with the category its dot shows. */
export const statusGroupColumns = (columns: readonly BoardColumn[]): ShownColumn[] => columns.map(column => ({ ...column, category: CATEGORY_OF_COLUMN[column.id] }));

export const NO_STATUS = "No status";

/**
 * One column per status, in the order given, each with the issues whose
 * status (`statusOf`) it is, compared without case. Empty columns show
 * too. An issue with no status, or one not among them, goes in No status,
 * first, so nothing Timber listed is left out.
 */
function columnsByStatus(
	issues: readonly SuggestedIssue[], statuses: readonly AllowedStatus[],
	statusOf: (issue: SuggestedIssue) => string | null, idOf: (status: AllowedStatus, index: number) => string,
): ShownColumn[] {
	const columns = statuses.map((status, index): ShownColumn => ({ id: idOf(status, index), label: status.name, statuses: [], category: status.category, issues: [] }));
	const none: ShownColumn = { id: "no-status", label: NO_STATUS, statuses: [], category: null, issues: [] };
	const byName = new Map(statuses.map((status, index) => [status.name.toLowerCase(), columns[index]!] as const));
	for (const issue of issues) {
		const status = statusOf(issue);
		const column = status === null ? undefined : byName.get(status.toLowerCase());
		(column ?? none).issues.push(issue);
	}
	return none.issues.length > 0 ? [none, ...columns] : columns;
}

/**
 * The columns of a list read from a GitHub Project: one per option of its
 * Status field, in board order, each with the issues whose Project Status
 * it is, as on GitHub; an issue with no Status, or one the Project no
 * longer has, goes in No status, first, as GitHub puts it.
 */
export function projectColumns(issues: readonly SuggestedIssue[], statuses: readonly AllowedStatus[]): ShownColumn[] {
	return columnsByStatus(issues, statuses, issue => issue.projectStatus, (_status, index) => `status-${index}`);
}

const CATEGORY_RANK: Record<IssueStatusCategory, number> = { "open": 0, "in-progress": 1, "closed": 2 };

/**
 * The statuses known with `more` added: each new one, by name without
 * case, after those known, which keep their place, so a column never moves
 * once shown.
 */
export function learnStatuses(known: readonly AllowedStatus[], more: readonly AllowedStatus[]): AllowedStatus[] {
	const learned = [...known];
	for (const status of more) {
		if (!learned.some(one => one.name.toLowerCase() === status.name.toLowerCase())) learned.push({ name: status.name, category: status.category });
	}
	return learned;
}

/**
 * The statuses a Jira or Linear Board has columns for: those the board
 * learned this run (statuses Timber said issues can move to, and those
 * listed), with those of the issues listed now, by category (open, in
 * progress, done) and in the order learned within one.
 */
export function trackerStatuses(known: readonly AllowedStatus[], issues: readonly Pick<SuggestedIssue, "status">[]): AllowedStatus[] {
	const all = learnStatuses(known, issues.map(issue => issue.status));
	return all.map((status, index) => ({ status, index }))
		.sort((a, b) => CATEGORY_RANK[a.status.category] - CATEGORY_RANK[b.status.category] || a.index - b.index)
		.map(entry => entry.status);
}

/** The columns of a Jira or Linear Board: one per status (`trackerStatuses`), each with the issues in it. */
export function trackerColumns(issues: readonly SuggestedIssue[], statuses: readonly AllowedStatus[]): ShownColumn[] {
	return columnsByStatus(issues, statuses, issue => issue.status.name, status => `status:${status.name.toLowerCase()}`);
}

/**
 * The issue whose details give the Project's Status options: the first one
 * on the Project (it has a Project Status) that is of this repository,
 * since Timber looks a number up in the selected remote's repository, and
 * a Project can hold issues of others. Null when there is none.
 */
export function projectIssueKey(issues: readonly SuggestedIssue[], githubRepository: string | null): string | null {
	if (githubRepository === null) return null;
	const prefix = `https://github.com/${githubRepository}/issues/`.toLowerCase();
	return issues.find(issue => issue.projectStatus !== null && issue.url.toLowerCase().startsWith(prefix))?.key ?? null;
}

/** The Project's Status options to lay the Board out by, when the statuses read found them and the list carries Project statuses. */
export function projectStatusesFor(issues: readonly SuggestedIssue[], found: readonly AllowedStatus[] | null): readonly AllowedStatus[] | null {
	return found !== null && found.length > 0 && issues.some(issue => issue.projectStatus !== null) ? found : null;
}

/**
 * The line under the pickers when the Project's Status options could not
 * be read, so the Board shows Open and Done. Null when they were, or were
 * not asked for.
 */
export function describeStatusesNotRead(result: IssueStatusesResult | undefined): string | null {
	if (result === undefined || (result.ok && result.outcome === "found")) return null;
	if (!result.ok && result.unsupported) return "Columns by the Project's Status need a Timber built from its main branch, with timber __app-issue --details. The board shows Open and Done.";
	const why = result.ok ? result.diagnostic : result.message;
	return `Timber could not read the Project's Status options, so the board shows Open and Done. ${why}`.trim();
}

/**
 * The status an issue shows: its Project Status when it has one, else the
 * tracker's status. A Project Status takes the category of the Project's
 * option of that name, so one in progress is blue as on Jira; without the
 * options, or for a Status the Project no longer has, it keeps the issue's
 * own open or closed.
 */
export function issueStatusShown(issue: Pick<SuggestedIssue, "projectStatus" | "status">, options: readonly AllowedStatus[] | null): AllowedStatus {
	if (issue.projectStatus === null) return issue.status;
	return { name: issue.projectStatus, category: optionNamed(options, issue.projectStatus)?.category ?? issue.status.category };
}

/** How many labels a Board card shows before "+N more": a card can be as narrow as 240px. */
export const CARD_LABEL_LIMIT = 3;

/** How many labels a List row shows before "+N more", so many labels never widen the table. */
export const ROW_LABEL_LIMIT = 4;

/** The labels a card or row shows, and how many more it has. Unknown labels show none. */
export function shownLabels(labels: readonly string[] | null, limit = CARD_LABEL_LIMIT): { shown: string[]; more: number } {
	const all = labels ?? [];
	return { shown: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}

/** The accessible name of the "+N more" button, which shows the rest of an issue's labels. */
export function moreLabelsName(more: number): string {
	return `Show ${more} more ${more === 1 ? "label" : "labels"}`;
}

/**
 * The theme tag color a label is shown with. Timber sends label names only,
 * so a name always gets the same one of the five, whatever its case: a
 * small hash of its characters.
 */
export function labelColor(name: string): ThemeTagColor {
	let hash = 0;
	for (const character of name.toLowerCase()) hash = (hash * 31 + character.codePointAt(0)!) >>> 0;
	return (hash % 5 + 1) as ThemeTagColor;
}

/**
 * The initials an assignee is shown with: the first letters of the first
 * two words of the name, or the first two letters of a one-word name such
 * as a login, in capitals. "?" when the name has no letter or digit.
 */
export function initialsOf(name: string): string {
	const words = name.split(/[^\p{L}\p{N}]+/u).filter(word => word !== "");
	if (words.length === 0) return "?";
	const letters = words.length >= 2 ? [Array.from(words[0]!)[0]!, Array.from(words[1]!)[0]!] : Array.from(words[0]!).slice(0, 2);
	return letters.join("").toUpperCase();
}

/**
 * How much of a sprint's listed issues are done. Laid out by a Project's
 * options, done is the Status in a closed option, as the last column says;
 * otherwise the tracker's closed.
 */
export function sprintProgress(issues: readonly Pick<SuggestedIssue, "projectStatus" | "status">[], options: readonly AllowedStatus[] | null): { done: number; total: number } {
	const category = (issue: Pick<SuggestedIssue, "projectStatus" | "status">) => options === null ? issue.status.category : projectCategory(issue, options);
	return { done: issues.filter(issue => category(issue) === "closed").length, total: issues.length };
}

/** On a Project's Board an issue is in its option's column, and one with no Status in No status, which is not done. */
function projectCategory(issue: Pick<SuggestedIssue, "projectStatus" | "status">, options: readonly AllowedStatus[]) {
	return issue.projectStatus === null ? "open" : optionNamed(options, issue.projectStatus)?.category ?? "open";
}

/** The Project's option of this name, compared without case, as the columns match it. */
const optionNamed = (options: readonly AllowedStatus[] | null, name: string) => options?.find(one => one.name.toLowerCase() === name.toLowerCase());

/** The progress in words, beside its bar. A sprint cut off says "+", as its count does. */
export function describeSprintProgress({ done, total }: { done: number; total: number }, truncated: boolean): string {
	return `${done} of ${total}${truncated ? "+" : ""} done`;
}
