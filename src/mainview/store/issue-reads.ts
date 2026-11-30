import type { IssueLookup } from "../../shared/issues";
import type { IssueLink, IssueTracker, Repository } from "../../shared/model";

/** A saved link to an issue, as a worktree lists it. */
export type LinkedIssue = Extract<IssueLink, { kind: "linked" }>;

/** The linked issue of every worktree of the available repositories, by worktree id. */
export function linkedIssues(repositories: readonly Repository[]): Map<string, LinkedIssue> {
	return new Map(repositories.flatMap(repository => repository.available ? repository.worktrees : []).flatMap(worktree => worktree.issue?.kind === "linked" ? [[worktree.id, worktree.issue] as const] : []));
}

/** Whether `link` still links the issue that `saved` names. */
export function sameLink(link: IssueLink | null | undefined, saved: { tracker: IssueTracker; key: string }): boolean {
	return link?.kind === "linked" && link.tracker === saved.tracker && link.key === saved.key;
}

/** A lookup that found another issue than the one asked about is a failure. */
export function checkedLookup(lookup: IssueLookup, tracker: IssueTracker, key: string): IssueLookup {
	if (lookup.ok && lookup.outcome === "found" && (lookup.issue.tracker !== tracker || lookup.issue.key !== key)) {
		return { ok: false, message: `timber __app-issue answered about ${lookup.issue.tracker} ${lookup.issue.key}, not the saved ${tracker} ${key}.` };
	}
	return lookup;
}
