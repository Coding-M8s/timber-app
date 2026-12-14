import type { IssueComment, IssueDetailsResult } from "../shared/issue-details";
import type { IssueLookup } from "../shared/issues";
import type { IssueLink } from "../shared/model";
import { type IssueDescription, describeIssue } from "../mainview/issue-format";
import { describeDetailsFailure, describeMoreComments, describeTitleAction, detailsAreOf } from "../mainview/issue-details-format";
import type { Read } from "./use-read";

/**
 * What the Pull request tab of the Worktree screen (issue 819) shows of the
 * worktree's linked issue, from the two reads it makes: the issue's status and
 * title (`readIssue`) and its description and comments (`readIssueDetails`).
 * Pure. Every text is from the tracker and is shown as plain text.
 */

/** The issue's details: not read yet, why they could not be, belonging to another repository's issue, or read. */
export type IssueBody =
	| { kind: "unlinked" }
	| { kind: "waiting" }
	| { kind: "failed"; title: string; detail: string | null }
	| { kind: "elsewhere"; sentence: string }
	| { kind: "found"; description: string; comments: IssueComment[]; moreSentence: string | null };

export interface IssueView {
	issue: IssueDescription;
	body: IssueBody;
	/** How many comments the heading counts, or null when none were read. */
	count: number | null;
}

/**
 * The lookup of a read: its answer, or a failure that says why the promise was refused. Undefined before the first,
 * and for an issue found under another link than the one saved now, so a new link never shows the old one's title.
 */
function lookupOf(link: IssueLink & { kind: "linked" }, read: Pick<Read<IssueLookup>, "result" | "problem">): IssueLookup | undefined {
	if (read.problem !== null) return { ok: false, message: read.problem };
	const { result } = read;
	if (result?.ok && result.outcome === "found" && (result.issue.tracker !== link.tracker || result.issue.key !== link.key)) return undefined;
	return result ?? undefined;
}

function bodyOf(link: IssueLink & { kind: "linked" }, read: Pick<Read<IssueDetailsResult>, "result" | "problem">): IssueBody {
	const result: IssueDetailsResult | null = read.problem === null ? read.result : { ok: false, unsupported: false, message: read.problem };
	if (result === null) return { kind: "waiting" };
	const failure = describeDetailsFailure(result, link.tracker);
	if (failure !== null) return { kind: "failed", ...failure };
	if (!result.ok || result.outcome !== "found") return { kind: "waiting" };
	const { details } = result;
	// An answer for another link than the saved one is not used.
	if (details.tracker !== link.tracker || details.key !== link.key) return { kind: "waiting" };
	if (!detailsAreOf(link, details)) return { kind: "elsewhere", sentence: describeTitleAction(false) };
	return { kind: "found", description: details.description ?? "", comments: details.comments, moreSentence: details.moreComments ? describeMoreComments(link.tracker) : null };
}

/** What the issue sections show, or null for a worktree with no issue linked. */
export function describeIssueView(link: IssueLink | null, lookup: Pick<Read<IssueLookup>, "result" | "problem">, details: Pick<Read<IssueDetailsResult>, "result" | "problem">): IssueView | null {
	const entry = link?.kind === "linked" ? { tracker: link.tracker, key: link.key, lookup: lookupOf(link, lookup) } : undefined;
	const issue = describeIssue(link, entry?.lookup === undefined ? undefined : { tracker: entry.tracker, key: entry.key, lookup: entry.lookup });
	if (issue === null || link === null || link.kind !== "linked") return issue === null ? null : { issue, body: { kind: "unlinked" }, count: null };
	const body = bodyOf(link, details);
	return { issue, body, count: body.kind === "found" ? body.comments.length : null };
}
