import { issueUpdateCommand } from "../shared/bots";
import type { IssueDetails, IssueDetailsResult } from "../shared/issue-details";
import type { SuggestedIssue } from "../shared/issue-search";
import type { IssueStatusCategory } from "../shared/issues";
import type { IssueLink, IssueTracker } from "../shared/model";
import { githubLink, sameRepository } from "./check-out-format";
import { describeAgo } from "./fetch-format";
import { TRACKER_NAMES, issueKeyLabel } from "./issue-format";
import { issueStatusShown } from "./issue-view-format";
import { NO_MILESTONE_LABEL, NO_PRIORITY } from "./issue-fields-format";
import { describeIssueMilestone } from "./milestone-format";
import type { CommentOutcome } from "./store/issue-details";

/**
 * The words and parts of the issues board's details panel. Pure, so they can
 * be tested without a window. Every name and text is from the tracker and is
 * shown as text only.
 */

export const DETAILS_TEXT = {
	/** Why a task in the description or a comment cannot be ticked, for its box's tooltip. */
	tasksReadOnly: "An issue's tasks are ticked in its tracker.",
	description: "Description",
	noDescription: "No description.",
	comments: "Comments",
	noComments: "No comments yet.",
	commentLabel: "Comment",
	commentPlaceholder: "Leave a comment",
	commentButton: "Comment",
	posting: "Posting",
	posted: "Comment posted.",
	reading: "Reading",
	blocked: "Blocked",
	close: "Close details",
	unknownAuthor: "Someone",
} as const;

/**
 * Whether an issue's details are read and commented on in the panel:
 * always on Jira and Linear, whose keys name the issue; on GitHub only an
 * issue of the selected remote's repository, since Timber reads a number
 * there. A GitHub Project can hold issues of other repositories, and one
 * with the same number here must never be read or commented on in its
 * place: those open in the browser.
 */
export function detailsHere(tracker: IssueTracker, url: string, githubRepository: string | null): boolean {
	if (tracker !== "github") return true;
	const link = githubLink(url);
	return githubRepository !== null && link !== null && link.kind === "issues" && sameRepository(link.repository, githubRepository);
}

/** The heading over an issue's comments where the pull request's own comments are shown too (issue 819). */
export const ISSUE_COMMENTS_HEADING = "Issue comments";

/**
 * Whether details that were read are of the issue the worktree links to: the
 * same tracker and key, and on GitHub the same repository in both addresses,
 * since a GitHub number can belong to another repository than the one Timber
 * reads. Anything else is shown as the browser's to open, never as this issue.
 */
export function detailsAreOf(link: IssueLink | null, details: Pick<IssueDetails, "tracker" | "key" | "url">): boolean {
	if (link === null || link.kind !== "linked" || link.tracker !== details.tracker || link.key !== details.key) return false;
	if (link.tracker !== "github") return true;
	const mine = githubLink(link.url);
	const theirs = githubLink(details.url);
	return mine !== null && theirs !== null && sameRepository(mine.repository, theirs.repository);
}

/** A title's tooltip: what a click does. */
export const describeTitleAction = (here: boolean) => here ? "Show the issue's details" : "Open the issue in the browser: its details are read for this repository's issues only";

/** One field of the chip bar: its name, read by screen readers and shown as the tooltip, and its value. */
export interface DetailChip {
	field: "Status" | "Assignee" | "Priority" | "Sprint" | "Milestone";
	value: string;
	/** The status's category, for its color; the words carry the status. */
	category?: IssueStatusCategory;
}

/**
 * The fields of the chip bar, in the mock's order: Status, Assignee,
 * Priority, Sprint, then Milestone. Status and Assignee are read from the
 * details once found, else from the board's list. Priority is the
 * details' once found, else the list's: No priority when the issue has
 * none on a board that lists it, and nothing when Timber does not say.
 * Sprint is shown when the board knows where the issue is (`sprint` is its
 * words); Milestone when the board's list says. Labels are drawn by the
 * label chips after these.
 */
export function detailChips(listed: SuggestedIssue | null, details: IssueDetails | null, sprint: string | null): DetailChip[] {
	const chips: DetailChip[] = [];
	const status = details !== null ? issueStatusShown(details, details.allowedStatuses) : listed !== null ? issueStatusShown(listed, null) : null;
	if (status !== null) chips.push({ field: "Status", value: status.name, category: status.category });
	const assignee = details !== null ? details.assignee : listed?.assignee ?? null;
	chips.push({ field: "Assignee", value: assignee ?? "Unassigned" });
	const priority = details !== null ? details.priority : listed?.priority;
	if (typeof priority === "string") chips.push({ field: "Priority", value: priority });
	else if (priority === null && listed !== null) chips.push({ field: "Priority", value: NO_PRIORITY });
	if (sprint !== null && listed !== null) chips.push({ field: "Sprint", value: sprint });
	if (listed !== null && listed.milestone !== null) chips.push({ field: "Milestone", value: describeIssueMilestone(listed.milestone) });
	return chips;
}

const CHIP_ORDER: readonly DetailChip["field"][] = ["Status", "Assignee", "Priority", "Sprint", "Milestone"];

/** The chips of fields set from their own menus (issue 634). */
export type SettableChip = "Priority" | "Sprint" | "Milestone";

/** The words of a field that can be set but that the board cannot show yet. */
const UNKNOWN_FIELD: Record<SettableChip, string> = { Priority: NO_PRIORITY, Sprint: "Unknown", Milestone: NO_MILESTONE_LABEL };

/** The chips with one for each field that can be set here and has none yet, so each can still be set, in the mock's order. */
export function withSettableChips(chips: readonly DetailChip[], settable: readonly SettableChip[]): DetailChip[] {
	const missing = settable.filter(field => !chips.some(chip => chip.field === field)).map(field => ({ field, value: UNKNOWN_FIELD[field] }));
	return [...chips, ...missing].sort((one, other) => CHIP_ORDER.indexOf(one.field) - CHIP_ORDER.indexOf(other.field));
}

/**
 * Whether a key closes the panel: Escape, not already handled, and not
 * while a comment is being written (`typed` is the text of the box that has
 * the keyboard, or null), so a draft is never thrown away by it.
 */
export function escapeCloses(key: string, handled: boolean, typed: string | null): boolean {
	return key === "Escape" && !handled && (typed === null || typed.trim() === "");
}

/** The command a comment runs, as it is shown before it runs: the comment itself is left out. */
export function commentCommand(tracker: IssueTracker, key: string): string {
	return issueUpdateCommand(key, { tracker, comment: "" });
}

/** The line under the comment box: what Comment runs. */
export const describeCommentCommand = (tracker: IssueTracker, key: string) => `Comment runs ${commentCommand(tracker, key)}`;

/** When a comment was written, in a few words, with the exact time as the tooltip. Nothing when Timber could not read it. */
export function describeCommentTime(createdAt: string | null, now: number): { text: string; title: string } | null {
	if (createdAt === null) return null;
	const at = Date.parse(createdAt);
	return Number.isNaN(at) ? null : { text: describeAgo(at, now), title: new Date(at).toLocaleString() };
}

/** The line when older comments are not listed. */
export const describeMoreComments = (tracker: IssueTracker) => `Older comments are not shown. Open the issue in ${TRACKER_NAMES[tracker]} to read them.`;

/** The words for opening the issue in the tracker, on the panel's link. */
export const describeOpenInTracker = (tracker: IssueTracker) => `Open in ${TRACKER_NAMES[tracker]}`;

/** The panel's name for screen readers. */
export const describePanel = (tracker: IssueTracker, key: string) => `Details of ${issueKeyLabel(tracker, key)}`;

/**
 * What the panel says when the latest read found nothing: why, and Timber's
 * own words. Null while reading for the first time, or when it found the
 * issue.
 */
export function describeDetailsFailure(latest: IssueDetailsResult | undefined, tracker: IssueTracker): { title: string; detail: string | null } | null {
	if (latest === undefined || (latest.ok && latest.outcome === "found")) return null;
	if (!latest.ok) return latest.unsupported ? { title: latest.message, detail: null } : { title: "Timber could not read the issue's details.", detail: latest.message };
	const reasons: Record<typeof latest.reason, string> = {
		offline: `${TRACKER_NAMES[tracker]} could not be reached.`,
		"sign-in-needed": `Timber needs a ${TRACKER_NAMES[tracker]} login to read the issue.`,
		"not-configured": `${TRACKER_NAMES[tracker]} is not set up for this repository.`,
		"not-found": `${TRACKER_NAMES[tracker]} has no such issue, or hides it from this login.`,
		forbidden: `This ${TRACKER_NAMES[tracker]} login may not read the issue.`,
		failed: "Timber could not read the issue's details.",
	};
	return { title: reasons[latest.reason], detail: latest.diagnostic };
}

/** What the panel says after a comment: posted, or why not, and when it may still have been added, to look before posting again. */
export function describeCommentOutcome(outcome: CommentOutcome): string {
	if (outcome.outcome === "posted") return DETAILS_TEXT.posted;
	return outcome.unknown ? `${outcome.message} It may have been posted: check the comments before posting it again.` : outcome.message;
}
