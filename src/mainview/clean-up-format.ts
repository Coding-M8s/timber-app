import type { Repository, Worktree } from "../shared/model";
import { type PullRequestList, pullRequestOf } from "../shared/pull-requests";
import { DONE_PREVIEW_MINUTES, type DonePreview, describeDoneApply } from "../shared/timber-done";
import { describeUnpublishedCommits, filesLost } from "./done-format";
import { worktreeLabel } from "./format";

/**
 * Words and rules for Clean up merged, which removes every linked worktree
 * of one repository whose pull request merged. Pure. As in the Done dialog,
 * nothing here decides what is safe to delete: Timber previews each
 * worktree, and this only sorts its answers into Ready and Skipped, so a
 * worktree with files or commits that would be lost is left for its own Done
 * dialog.
 */

export const CLEAN_UP_LABEL = "Clean up merged";

/** What the action does, as its tooltip wherever it is offered. */
export const CLEAN_UP_TITLE = "Remove the worktrees of this repository whose pull request merged, after a preview of each";

/**
 * How many worktrees one run previews at most. The main process holds 128
 * previews (`HELD_PREVIEWS` in src/bun/done.ts), and dialogs opened while a
 * run waits take some of them, as does each Preview again and each flip of
 * the review switch, so a run uses no more than a quarter.
 */
export const CLEAN_UP_LIMIT = 32;

export const NO_MERGED_REASON = "No linked worktree in this repository has a merged pull request.";
export const PULL_REQUESTS_UNREAD_REASON = "The pull requests of this repository have not been read, so none is known to be merged.";
export const REPOSITORY_UNAVAILABLE_REASON = "The repository's folder is missing, so nothing in it can be removed.";
export const OVER_LIMIT_REASON = `Only ${CLEAN_UP_LIMIT} worktrees are previewed at a time. Run ${CLEAN_UP_LABEL} again once these are done.`;
export const BEING_REMOVED_ALREADY = "Timber is removing this worktree already.";
export const LIST_OLDER_REASON = "Its branch is at another commit than the list says, so the list may not show commits that would be lost. Refresh the list and preview again.";

/** How many previews are asked for at once. Each is a process with a time limit, so a long list waits its turn. */
export const CLEAN_UP_PREVIEWS_AT_ONCE = 4;

/**
 * The linked worktrees of the repository whose pull request merged, in the
 * order of the list. The pull request has to be for the branch the worktree
 * has now, since the pull requests can be older than a branch switch. The
 * primary checkout is never one.
 */
export function mergedCandidates(repository: Repository, pullRequests: PullRequestList | undefined): Worktree[] {
	if (!repository.available) return [];
	return repository.worktrees.filter(worktree => {
		if (worktree.primary || worktree.branch === null) return false;
		const entry = pullRequestOf(pullRequests, worktree.path);
		return entry?.outcome === "found" && entry.branch === worktree.branch && entry.pullRequest.state === "merged";
	});
}

/** Why Clean up merged cannot be chosen for the repository, or null when it can. */
export function cleanUpUnavailableReason(repository: Repository, pullRequests: PullRequestList | undefined): string | null {
	if (!repository.available) return REPOSITORY_UNAVAILABLE_REASON;
	if (pullRequests === undefined || !pullRequests.ok) return PULL_REQUESTS_UNREAD_REASON;
	return mergedCandidates(repository, pullRequests).length === 0 ? NO_MERGED_REASON : null;
}

/** What Clean up merged for a group does, as its description wherever it is offered (issue 690). */
export const GROUP_CLEAN_UP_TITLE = "Remove the worktrees whose pull request merged, in every repository of this group and its subgroups, after a preview of each";

export const EMPTY_GROUP_REASON = "No repository is in this group or its subgroups.";
export const GROUP_UNAVAILABLE_REASON = "The folder of every repository in this group is missing, so nothing in them can be removed.";
export const GROUP_PULL_REQUESTS_UNREAD_REASON = "The pull requests of a repository in this group have not been read, and no other has a merged one.";
export const NO_MERGED_IN_GROUP_REASON = "No linked worktree in a repository of this group or its subgroups has a merged pull request.";

/** The words of Clean up merged for a group, named as the sidebar names it ("Work › Client A"). */
export function describeGroupCleanUpLabel(group: string): string {
	return `${CLEAN_UP_LABEL} in ${group}`;
}

/** The repositories among these that Clean up merged can run in, in their order. */
export function cleanUpRepositories<Item extends Repository>(repositories: readonly Item[], pullRequests: Readonly<Record<string, PullRequestList | undefined>>): Item[] {
	return repositories.filter(repository => cleanUpUnavailableReason(repository, pullRequests[repository.path]) === null);
}

/**
 * Why Clean up merged cannot be chosen for a group whose repositories, at
 * any depth, are these, or null when one of them can run it.
 */
export function groupCleanUpUnavailableReason(repositories: readonly Repository[], pullRequests: Readonly<Record<string, PullRequestList | undefined>>): string | null {
	if (repositories.length === 0) return EMPTY_GROUP_REASON;
	if (cleanUpRepositories(repositories, pullRequests).length > 0) return null;
	const available = repositories.filter(repository => repository.available);
	if (available.length === 0) return GROUP_UNAVAILABLE_REASON;
	if (available.some(repository => cleanUpUnavailableReason(repository, pullRequests[repository.path]) === PULL_REQUESTS_UNREAD_REASON)) return GROUP_PULL_REQUESTS_UNREAD_REASON;
	return NO_MERGED_IN_GROUP_REASON;
}

const counted = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * What removing a candidate would cost, from its preview and the list, or
 * null when nothing would be lost. A "loss" names files or commits that would
 * be deleted. An "unknown" is a state in which that cannot be said, so the
 * worktree is never removed without its own look. Ignored files never count:
 * they are deleted with the folder, as Done does by default.
 *
 * A deleted upstream is no loss. That is the usual state after a pull
 * request merged and GitHub deleted its branch, and Timber's own `timber
 * done` removes such a worktree as well. Its row says what that means for
 * commits made after the merge (`describeReadyWarning`).
 *
 * What the list says about commits is checked only when the preview is for
 * the commit the list has, since Timber's removal never asks about them.
 */
export function lossOf(preview: DonePreview, worktree: Pick<Worktree, "sync" | "head">): { kind: "loss" | "unknown"; reason: string } | null {
	const { changes } = preview.worktree;
	const unknown = (reason: string) => ({ kind: "unknown" as const, reason });
	const loss = (reason: string) => ({ kind: "loss" as const, reason });
	// What the list says about commits is only as new as the list. Timber deletes the branch without asking about them.
	if (preview.worktree.head !== worktree.head) return unknown(LIST_OLDER_REASON);
	if (changes.kind !== "known") return unknown("Timber could not read its files, so it may hold changes.");
	if (filesLost(preview) > 0) {
		const parts = [changes.modified.length > 0 ? `${counted(changes.modified.length, "modified file")}` : "", changes.untracked.length > 0 ? `${counted(changes.untracked.length, "untracked file")}` : ""].filter(Boolean);
		return loss(`It has ${parts.join(" and ")}, which would be deleted.`);
	}
	const { sync } = worktree;
	if (sync === null) return unknown("Git could not say how its branch stands against its upstream.");
	if (sync.kind === "unpublished") return loss("Its branch was never published, so its commits would be deleted.");
	if (sync.kind === "tracking" && sync.ahead > 0) return loss(`${counted(sync.ahead, "commit")} ${sync.ahead === 1 ? "is" : "are"} not on ${sync.upstream} as of the last fetch, and would be deleted.`);
	return null;
}

/**
 * Why the preview of a candidate makes it one for Clean up merged to skip,
 * or null when it is Ready: any loss or unknown (`lossOf`), so a worktree
 * with files or commits that would be lost is left for its own Done dialog.
 */
export function skipReason(preview: DonePreview, worktree: Pick<Worktree, "sync" | "head">): string | null {
	return lossOf(preview, worktree)?.reason ?? null;
}

/** What a Ready row adds about commits: only for a deleted upstream, the one state that removes without asking. */
export function describeReadyWarning(preview: DonePreview, worktree: Pick<Worktree, "sync">): string | null {
	return worktree.sync?.kind === "gone" ? describeUnpublishedCommits(preview, worktree.sync) : null;
}

/**
 * The commands Remove runs, one `apply` per ticked Ready worktree, in the
 * order they run. `ready` counts the Ready rows, ticked or not, to say why
 * nothing runs.
 */
export function describeCleanUpCommands(paths: readonly string[], ready: number): string {
	if (paths.length > 0) return paths.map(describeDoneApply).join("\n");
	return ready === 0 ? "Nothing is ready, so Remove runs nothing." : "No worktree is ticked, so Remove runs nothing.";
}

/** The words of Remove, for the number of ticked Ready rows it removes. */
export function describeCleanUpSubmit(ticked: number): string {
	return ticked === 0 ? "Remove" : `Remove ${counted(ticked, "worktree")}`;
}

/** How many of the `total` worktrees sent to Remove went. */
export function describeCleanUpCount(repository: string, removed: number, total: number): string {
	if (removed === total) return `Removed ${counted(removed, "merged worktree")} from ${repository}.`;
	return removed === 0 ? `No merged worktree was removed from ${repository}.` : `Removed ${removed} of ${counted(total, "merged worktree")} from ${repository}.`;
}

/** The toast once a run ended. `failed` counts the worktrees that were not removed, each of which the sidebar shows. */
export function describeCleanUpEnded(repository: string, removed: number, failed: number): string {
	const head = describeCleanUpCount(repository, removed, removed + failed);
	return failed === 0 ? head : `${head} ${failed === 1 ? "1 did" : `${failed} did`} not finish: the sidebar shows what Timber said.`;
}

/** What Remove does with each folder's ignored files. */
export const CLEAN_UP_IGNORED_NOTE = "Ignored files in each folder are deleted with it, as Done does by default.";

/** How long the previews on screen hold. */
export const CLEAN_UP_EXPIRY_NOTE = `Timber accepts each preview for ${DONE_PREVIEW_MINUTES} minutes from now. A worktree whose turn comes later than that is not removed, and its row says so.`;

/**
 * The words of the header button that opens Clean up merged, for the
 * repository's `count` merged worktrees that no removal has taken yet.
 */
export function describeCleanUpButton(repository: string, count: number): string {
	return `${CLEAN_UP_LABEL}: ${counted(count, "worktree")} in ${repository} ${count === 1 ? "has a" : "have"} merged pull request${count === 1 ? "" : "s"}. Previews each before anything is removed.`;
}

/** The dialog's title. */
export function describeCleanUpTitle(repository: string): string {
	return `Clean up merged worktrees in ${repository}`;
}

/** What a Ready row says will go: the folder, and the local branch when it is on one. */
export function describeReadyEffect(worktree: Worktree): string {
	return worktree.branch === null ? `The folder of ${worktreeLabel(worktree)} is removed. It is on no branch.` : `The folder and the local branch ${worktree.branch} are removed.`;
}

/**
 * What a Ready row says about the sessions that still run in its worktree,
 * or null when none does. Removing a worktree ends its sessions, as Done
 * does, once Timber reports it removed.
 */
export function describeReadySessions(running: number): string | null {
	if (running === 0) return null;
	return running === 1 ? "A session is running in it. Removing it ends the session and everything running in it." : `${running} sessions are running in it. Removing it ends them and everything running in them.`;
}

/** What the dialog says above Remove about every session Remove ends, or null when none runs in a ticked Ready worktree. */
export function describeCleanUpSessionsTotal(running: number): string | null {
	if (running === 0) return null;
	return `Remove ends ${counted(running, "running session")} in the ticked worktrees, and everything running in ${running === 1 ? "it" : "them"}. A worktree that is not removed keeps its sessions.`;
}
