import type { IssueUpdateResult } from "../../shared/bots";
import type { IssueDetails, IssueDetailsResult } from "../../shared/issue-details";
import type { IssueTracker } from "../../shared/model";
import { githubLink, sameRepository } from "../check-out-format";
import { issueKeyLabel } from "../issue-format";

/**
 * The issues board's details panel, as the store holds it for one
 * repository. Pure. The panel shows one issue at a time, named by its
 * tracker and key, and on GitHub by its address too, since a Project can
 * hold issues of other repositories with the same number. Each read is
 * numbered: only the answer to the newest read of the issue shown lands, so
 * an answer that comes back late, or after another issue was opened, lands
 * nowhere.
 */

/** Which issue the panel shows, and what the board knew of it when it was opened, so the panel has a title before the read answers. */
export interface DetailsTarget {
	tracker: IssueTracker;
	key: string;
	url: string;
	title: string;
}

/** How the last comment went: posted, or why not, and whether it may still have been added. */
export type CommentOutcome =
	| { outcome: "posted" }
	| { outcome: "failed"; message: string; unknown: boolean };

export interface DetailsPanel {
	target: DetailsTarget;
	/** The latest answer about this issue. Undefined until the first read answered. */
	latest: IssueDetailsResult | undefined;
	/** The details of the latest read that found them, kept on screen when a later read failed. */
	found: IssueDetails | null;
	reading: boolean;
	/** The number of the newest read; an answer to an older one is dropped. */
	read: number;
	posting: boolean;
	/** How the last comment went, until the next one or another issue. */
	comment: CommentOutcome | null;
}

/** Whether the panel shows the issue named. Jira and Linear keys are compared without case, as Timber reads them. */
export function showsIssue(panel: DetailsPanel | null, tracker: IssueTracker, key: string): panel is DetailsPanel {
	if (panel === null || panel.target.tracker !== tracker) return false;
	return tracker === "github" ? panel.target.key === key : panel.target.key.toUpperCase() === key.toUpperCase();
}

/** Whether the panel shows an issue of the board's list: by key, and on GitHub by its address too. */
export function showsListed(panel: DetailsPanel | null, issue: Pick<DetailsTarget, "tracker" | "key" | "url">): panel is DetailsPanel {
	if (!showsIssue(panel, issue.tracker, issue.key)) return false;
	return issue.tracker !== "github" || panel.target.url.toLowerCase() === issue.url.toLowerCase();
}

/** The panel opened on an issue, with a new read numbered. The same issue again keeps what was read of it. */
export function openedPanel(panel: DetailsPanel | null, target: DetailsTarget): DetailsPanel {
	const read = (panel?.read ?? 0) + 1;
	if (showsListed(panel, target)) return { ...panel, reading: true, read };
	return { target, latest: undefined, found: null, reading: true, read, posting: false, comment: null };
}

/** A found answer about a GitHub issue of another repository than the one opened is not this issue's. */
function checkedAnswer(target: DetailsTarget, result: IssueDetailsResult): IssueDetailsResult {
	if (target.tracker !== "github" || !result.ok || result.outcome !== "found") return result;
	const asked = githubLink(target.url);
	const answered = githubLink(result.details.url);
	if (asked !== null && answered !== null && sameRepository(asked.repository, answered.repository)) return result;
	return { ok: false, unsupported: false, message: `Timber read ${issueKeyLabel("github", target.key)} of another repository than this issue's, so nothing of it is shown.` };
}

/** The panel with the answer to its newest read kept. A failure leaves the details found before as they were. */
export function withDetails(panel: DetailsPanel | null, read: number, result: IssueDetailsResult): DetailsPanel | null {
	if (panel === null || panel.read !== read) return panel;
	const answer = checkedAnswer(panel.target, result);
	const found = answer.ok && answer.outcome === "found" ? answer.details : panel.found;
	return { ...panel, latest: answer, found, reading: false };
}

/** The panel posting a comment on the issue shown. */
export function withPosting(panel: DetailsPanel | null, tracker: IssueTracker, key: string): DetailsPanel | null {
	return showsIssue(panel, tracker, key) ? { ...panel, posting: true, comment: null } : panel;
}

/**
 * How one `__app-issue-update --comment` went. Posted only when Timber
 * says the comment was added. A run stopped or cut off may have added it;
 * a failure before the comment's turn did not.
 */
export function commentOutcome(result: IssueUpdateResult): CommentOutcome {
	if (result.outcome === "updated") {
		return result.comment === "added" ? { outcome: "posted" } : { outcome: "failed", message: "Timber did not add the comment.", unknown: false };
	}
	if (result.detail?.comment === "added") return { outcome: "posted" };
	const unknown = result.reason === "stopped" || result.reason === "offline" || result.reason === "unreadable" || (result.reason === "failed" && result.detail === null);
	return { outcome: "failed", message: result.message, unknown };
}

/** The panel with how a comment went, when it is about the issue shown. */
export function withPosted(panel: DetailsPanel | null, tracker: IssueTracker, key: string, outcome: CommentOutcome): DetailsPanel | null {
	return showsIssue(panel, tracker, key) ? { ...panel, posting: false, comment: outcome } : panel;
}
