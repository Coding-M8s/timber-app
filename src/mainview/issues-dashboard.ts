/*
 * What the dashboard of every repository's issues shows (issue 1655), drawn
 * from the boards the store holds: each repository's open issues, those in
 * progress first, and how many are open. Pure.
 */
import type { SuggestedIssue } from "../shared/issue-search";
import type { AllowedStatus } from "../shared/issue-statuses";
import { shownOrder } from "../shared/repository-groups";
import { type QuietBody, boardBodyOf } from "./issue-board-body";
import { detailsHere } from "./issue-details-format";
import { TRACKER_NAMES } from "./issue-format";
import { issueStatusShown, projectStatusesFor } from "./issue-view-format";
import { boardWord } from "./components/issues-board-parts";
import { DASHBOARD_KEY, type BoardView, type IssueBoard, boardKey, boardView, emptyBoard } from "./store/issue-board";
import { type AppState, rowSessionsOf } from "./store/state";
import { type RowSessionMark, describeRowSessions, markUrgency } from "./terminal-format";

/** How many issues a card lists before "more". */
export const CARD_ISSUE_LIMIT = 4;

export const ISSUES_DASHBOARD_TEXT = {
	rowTitle: "Open issues in every repository",
	tab: "Dashboard",
	tabs: "Which repository",
	refresh: "Refresh",
	refreshTitle: "Read every repository's issues again",
	openBoard: "Open board",
	openBoardOf: (name: string) => `Open the Issues board of ${name}`,
	reading: "Reading",
	none: "No repositories to read issues of.",
	back: "Back to Issues",
} as const;

/** A count of open issues, marked with "+" when there may be more. */
export const describeCount = (count: number, complete: boolean) => `${count}${complete ? "" : "+"}`;

/** The button under a card's issues, or null when the card lists them all. */
export function describeMore(shown: number, count: number, complete: boolean): string | null {
	if (count > shown) return `${describeCount(count - shown, complete)} more`;
	return complete ? null : "More on the board";
}

/** An issue's status as its row says it, and its place in the card: in progress first, then in review, then the rest. */
export interface DashboardStatus {
	name: string;
	/** The row's class, which colors the words. */
	look: "in-progress" | "review" | "open" | "closed";
}

const LOOK_RANK: Record<DashboardStatus["look"], number> = { "in-progress": 0, "review": 1, "open": 2, "closed": 3 };

export function dashboardStatus(issue: Pick<SuggestedIssue, "projectStatus" | "status">, options: readonly AllowedStatus[] | null): DashboardStatus {
	const { name, category } = issueStatusShown(issue, options);
	// Trackers have no category of their own for review: it is in progress, told apart by its name.
	return { name, look: category === "in-progress" && /review/i.test(name) ? "review" : category };
}

export interface DashboardIssue {
	issue: SuggestedIssue;
	status: DashboardStatus;
}

export interface RepositoryIssues {
	path: string;
	name: string;
	/** The tracker's name, or null while none applies. */
	tracker: string | null;
	/** The open issues last read, those in progress first. */
	issues: DashboardIssue[];
	/** How many of them are open, or null when they were never read. */
	count: number | null;
	/** Whether `count` is all of them: not cut off, and the latest read did not fail. */
	complete: boolean;
	/** Whether the list the issues are from was cut off. */
	cut: boolean;
	/** Whether this repository has nothing to count: its trackers are read and none is set up. */
	untracked: boolean;
	/** Why no issues show, when there are none to show. */
	quiet: QuietBody | null;
	/** What to say beside issues read before, when the latest read failed. */
	failed: { text: string; title: string } | null;
	reading: boolean;
}

/** The board of one repository as its card reads it: the open list of the tracker, with no filters, whatever the board itself shows. */
function openView(board: IssueBoard): BoardView {
	const view = boardView(board, "open");
	if (view.tracker === null) return view;
	const key = boardKey(view.tracker, "open");
	return { ...view, list: "open", filters: [], savedFilters: [], milestone: null, latest: board.latest[key] ?? null, good: board.good[key] ?? null, reading: board.reading.includes(key) };
}

/** The open issues with the Project Status the sprint read for each: Timber's GitHub open list carries none. */
function withSprintStatuses(issues: readonly SuggestedIssue[], board: IssueBoard): readonly SuggestedIssue[] {
	const sprint = board.good[boardKey("github", "sprint")]?.result;
	if (sprint?.outcome !== "found") return issues;
	const statuses = new Map(sprint.issues.map(issue => [issue.url, issue.projectStatus]));
	return issues.map(issue => ({ ...issue, projectStatus: issue.projectStatus ?? statuses.get(issue.url) ?? null }));
}

/** The open issues of one repository, as its card shows them. `version` is the Timber found, when known. */
export function repositoryIssues(board: IssueBoard, repository: { path: string; name: string }, version: string | null): RepositoryIssues {
	const view = openView(board);
	const body = boardBodyOf(view, board.trackers, version);
	const good = view.good?.result ?? null;
	const found = good?.outcome === "found" ? good.issues : [];
	const listed = view.tracker === "github" ? withSprintStatuses(found, board) : found;
	const options = view.tracker === "github" ? projectStatusesFor(listed, board.foundStatuses) : null;
	const issues = listed.map(issue => ({ issue, status: dashboardStatus(issue, options) })).sort((one, other) => LOOK_RANK[one.status.look] - LOOK_RANK[other.status.look]);
	const untracked = view.tracker === null && board.trackers?.ok === true;
	const current = view.good !== null && view.latest === view.good;
	const cut = good?.outcome === "found" && good.truncated;
	return {
		path: repository.path,
		name: repository.name,
		tracker: view.tracker === null ? null : TRACKER_NAMES[view.tracker],
		issues,
		count: good === null ? null : listed.length,
		complete: untracked || (current && !cut),
		cut,
		untracked,
		quiet: body.kind === "quiet" ? body : null,
		// Also beside "no open issues": a read before may have found none.
		failed: boardWord(view),
		reading: view.reading || board.reading.includes("trackers") || board.reading.includes(DASHBOARD_KEY),
	};
}

/** Every repository whose folder is there, in the order the sidebar shows them. */
export function allIssues(state: Pick<AppState, "repositories" | "repositoryGroups" | "issueBoards" | "timber">): RepositoryIssues[] {
	const version = state.timber?.known && state.timber.status.state === "ready" ? state.timber.status.version : null;
	const listed = new Map(state.repositories.filter(repository => repository.available).map(repository => [repository.path, repository]));
	return shownOrder([...listed.keys()], state.repositoryGroups).map(path => repositoryIssues(state.issueBoards[path] ?? emptyBoard(), listed.get(path)!, version));
}

export interface IssueTotal {
	count: number;
	complete: boolean;
}

/** The open issues of every repository, or null while none was read. */
export function totalIssues(repositories: readonly Pick<RepositoryIssues, "count" | "complete">[]): IssueTotal | null {
	if (repositories.every(repository => repository.count === null)) return null;
	return { count: repositories.reduce((sum, repository) => sum + (repository.count ?? 0), 0), complete: repositories.every(repository => repository.complete) };
}

/** The count in words, for the row and the dashboard's header. */
export function describeTotal(total: IssueTotal): string {
	const words = `${describeCount(total.count, total.complete)} open ${total.count === 1 && total.complete ? "issue" : "issues"}`;
	return total.complete ? words : `${words}. There may be more: a repository was not read, or a list was cut off.`;
}

export function describeDashboardSummary(total: IssueTotal | null, repositories: number): string {
	const among = `${repositories} ${repositories === 1 ? "repository" : "repositories"}`;
	return total === null ? among : `${describeCount(total.count, total.complete)} open in ${among}`;
}

export function describeCardSummary({ tracker, count, complete }: Pick<RepositoryIssues, "tracker" | "count" | "complete">): string {
	const open = count === null ? null : `${describeCount(count, complete)} open`;
	return [tracker, open].filter(part => part !== null).join(" · ");
}

/** Whether an issue's details are read here: not those of a GitHub issue of another repository, which opens in the browser. */
export function opensHere(board: IssueBoard | undefined, issue: Pick<SuggestedIssue, "tracker" | "url">): boolean {
	const trackers = board?.trackers;
	return detailsHere(issue.tracker, issue.url, trackers?.ok ? trackers.githubRepository : null);
}

/** The agent of a worktree that asks most of the person, or null when it has none. */
export function worktreeAgentMark(state: AppState, worktree: string): RowSessionMark | null {
	const { marks } = describeRowSessions(rowSessionsOf(state, worktree), state.seenStatuses);
	return [...marks].sort((one, other) => markUrgency(one) - markUrgency(other))[0] ?? null;
}

/** The agent's mark for an issue's worktree, among the worktrees of its repository. */
export function issueAgentMark(state: AppState, repository: string, issue: Pick<SuggestedIssue, "worktree">): RowSessionMark | null {
	const path = issue.worktree?.path;
	if (path === undefined) return null;
	const worktree = state.repositories.find(candidate => candidate.path === repository)?.worktrees.find(candidate => candidate.path === path);
	return worktree === undefined ? null : worktreeAgentMark(state, worktree.id);
}
