import type { SuggestedIssue } from "../../../shared/issue-search";
import { issueLinkSelector, issueSelector } from "../../../shared/issue-trackers";
import type { IssueTracker, NewWorktreeRequest } from "../../../shared/model";
import { issueKeyLabel } from "../../issue-format";
import { branchPrefix } from "../../start-work-format";
import { pickedName } from "./issue-suggestions";

/**
 * The issue a pick in New branch's Name links the worktree to (issue 1469),
 * for the window's dialog and the phone's screen alike. Pure.
 *
 * A pick fills Name with the branch Timber said it would generate, and the
 * issue is kept beside it, so the name can be edited without losing the
 * issue: `timber new --branch <name> -- jira:ENG-42`. When Timber gave no
 * name, the pick fills in the selector and there is no link to keep.
 */

/** The issue Name is linked to. */
export type LinkedIssue = Pick<SuggestedIssue, "tracker" | "key">;

/** What a picked issue fills in: the name, and the issue to keep beside it, or null when the name is its selector. */
export function pickOf(issue: Pick<SuggestedIssue, "tracker" | "key" | "generatedBranch">): { name: string; link: LinkedIssue | null } {
	const { tracker, key, generatedBranch } = issue;
	if (generatedBranch === null || issueLinkSelector(tracker, key) === null) return { name: pickedName(issue), link: null };
	return { name: generatedBranch, link: { tracker, key } };
}

/** The name a picked issue fills in. */
export const pickedBranch = (issue: SuggestedIssue): string => pickOf(issue).name;

/**
 * The part of a `timber new` request a Name makes. Linked, the name is the
 * issue's whole selector and what was typed is the branch, whatever the
 * Tracker field says. Otherwise the name is as typed, or prefixed for
 * `tracker` (see `issueSelector`).
 */
export function namedRequest(typed: string, link: LinkedIssue | null, tracker: IssueTracker | null): Pick<NewWorktreeRequest, "name" | "branch"> {
	const text = typed.trim();
	const selector = link === null ? null : issueLinkSelector(link.tracker, link.key);
	return selector === null ? { name: issueSelector(tracker, text) } : { name: selector, branch: text };
}

/** Why a linked name cannot be created, or null: Timber takes only one that starts with the issue's ID. */
export function linkProblem(typed: string, link: LinkedIssue | null): string | null {
	if (link === null) return null;
	const prefix = branchPrefix(link.tracker, link.key);
	return typed.trim().startsWith(prefix) ? null : `The name must start with ${prefix} while it is linked to ${issueKeyLabel(link.tracker, link.key)}. Put that back, or remove the link.`;
}

/** The hint under a linked name. */
export const describeLinkedName = (link: LinkedIssue): string =>
	`The branch to create. You can change what follows ${branchPrefix(link.tracker, link.key)}.`;

/**
 * The tracker a Name suggests issues from: none while a linked name is
 * edited, since it is not something to search for. An empty Name lists the
 * open issues again, so another can be picked.
 */
export function linkedSuggestionTracker(typed: string, link: LinkedIssue | null, tracker: IssueTracker | null): IssueTracker | null {
	return link !== null && typed.trim() !== "" ? null : tracker;
}
