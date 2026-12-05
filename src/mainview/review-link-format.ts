import type { RepositoryRemote } from "../shared/engine";
import type { Repository } from "../shared/model";
import { UNSUPPORTED_REVIEW_MESSAGE } from "../shared/review-artifact";
import { type ReviewLink, parseReviewLink, remoteKey, sameRemote } from "../shared/review-link";

/**
 * Where a review link leads in this app (issue 676), worked out without a
 * window: which listed repository has the link's remote, and which of its
 * worktrees is on the link's branch. Nothing here runs anything; the
 * "Open review link" dialog shows the answer and waits for the person.
 */

/** A worktree a link can open: on the link's branch, in a repository with the link's remote. */
export interface ReviewLinkPlace {
	/** The path of the repository's primary checkout. */
	repository: string;
	repositoryName: string;
	/** `Worktree.id`. */
	worktree: string;
	/** The worktree's registered path. */
	path: string;
	/** The names of the repository's remotes the link's remote matched, such as `origin`. */
	remotes: string[];
}

/** What a link leads to: why it is not a link, no repository, no worktree on the branch, or the worktrees on it. */
export type ReviewLinkResolution =
	| { kind: "bad"; message: string }
	| { kind: "no-repository"; link: ReviewLink }
	/** Listed repositories with the remote, none with a worktree on the branch. */
	| { kind: "no-worktree"; link: ReviewLink; repositories: { path: string; name: string }[] }
	| { kind: "found"; link: ReviewLink; places: ReviewLinkPlace[] };

/**
 * Where a link leads, from the listed repositories and the remotes each has
 * (by the path of its primary checkout). A repository that is not there has
 * no worktrees to open. Several places are all returned, never one guessed.
 */
export function resolveReviewLink(text: string, repositories: readonly Repository[], remotes: Readonly<Record<string, readonly RepositoryRemote[]>>): ReviewLinkResolution {
	const read = parseReviewLink(text);
	if (!read.ok) return { kind: "bad", message: read.message };
	const { link } = read;
	const named = (path: string) => (remotes[path] ?? []).filter(remote => sameRemote(remote.url, link.remote)).map(remote => remote.name);
	const matching = repositories.filter(repository => repository.available && named(repository.path).length > 0);
	if (matching.length === 0) return { kind: "no-repository", link };
	const places = matching.flatMap(repository => repository.worktrees
		.filter(worktree => worktree.branch === link.branch)
		.map(worktree => ({ repository: repository.path, repositoryName: repository.name, worktree: worktree.id, path: worktree.path, remotes: named(repository.path) })));
	if (places.length === 0) return { kind: "no-worktree", link, repositories: matching.map(({ path, name }) => ({ path, name })) };
	return { kind: "found", link, places };
}

export const OPEN_REVIEW_LINK_LABEL = "Open review link…";
export const OPEN_REVIEW_LINK_TITLE = "Open review link";
export const COPY_LINK_LABEL = "Copy link";

export const noRepositoryText = (link: ReviewLink): string =>
	`No repository in the list has the remote ${link.remote}. Add a clone of it with Add repository, then open the link again.`;

export const noWorktreeText = (link: ReviewLink, name: string): string =>
	`${name} has no worktree on ${link.branch}. A new worktree can open the branch; Timber needs to find it, so fetch first if a teammate pushed it lately.`;

/** What opening a place does, said before it happens. */
export const placeText = (link: ReviewLink, place: ReviewLinkPlace): string =>
	`Shows round ${link.round} of the review of ${link.branch} in ${place.repositoryName}, at ${place.path}, and syncs it.`;

/** Why a found link cannot be opened now, or null. */
export function openBlockedReason(state: { reviewUnsupported: boolean; timberReady: boolean }): string | null {
	if (!state.timberReady) return "Timber is not ready, so the review cannot be read. See the notice at the top of the window.";
	return state.reviewUnsupported ? UNSUPPORTED_REVIEW_MESSAGE : null;
}

export const linkCopiedText = (link: string): string => `Copied the review link: ${link}`;

/** Why Copy link cannot copy, from the remote the review is shared through, or null. */
export function copyLinkProblem(remote: string | null, remotes: readonly RepositoryRemote[]): { url: string } | { problem: string } {
	if (remote === null) return { problem: "Timber did not name the remote this review is shared through, so there is no link to copy." };
	const found = remotes.find(candidate => candidate.name === remote);
	if (found === undefined) return { problem: `The remote ${remote} was not found in this repository, so there is no link to copy.` };
	if (remoteKey(found.url) === null) return { problem: `The remote ${remote} is a folder on this machine, so a link to it would lead nowhere for anyone else.` };
	return { url: found.url };
}

export const LINK_WAITING_TEXT = `A review link arrived. Close this dialog, then choose ${OPEN_REVIEW_LINK_LABEL} in the command palette to open it.`;

/** How opening a place ended, as the store tells it after the read and the sync. */
export interface OpenedReview {
	/** The rounds the review has, or null when none shows. */
	rounds: readonly number[] | null;
	/** Why the review could not be read, or null. */
	problem: string | null;
	/** The sync failed, and said so already. */
	syncFailed: boolean;
	/** The remote Timber shares the review through, as it named it. */
	remote: string | null;
}

/** After opening a place: why no review showed, or what differs from what the link names. Null when all went as the link said. */
export function openedText(link: ReviewLink, place: Pick<ReviewLinkPlace, "remotes">, opened: OpenedReview): { text: string; problem: boolean } | null {
	const { rounds } = opened;
	if (rounds === null || rounds.length === 0) {
		if (opened.problem !== null) return { text: `The review could not be read: ${opened.problem}`, problem: true };
		// The sync's own toast said why; without a local copy there is nothing more to say.
		if (opened.syncFailed) return null;
		return { text: `There is no review on ${link.branch} yet, so the Review tab does not show.`, problem: false };
	}
	if (opened.remote !== null && !place.remotes.includes(opened.remote))
		return { text: `Timber shares this worktree's reviews through ${opened.remote}, not ${place.remotes.join(" or ")}, which the link names: the review shown may not be the link's.`, problem: true };
	if (!rounds.includes(link.round)) return { text: `The review of ${link.branch} has no round ${link.round}. The latest round, ${Math.max(...rounds)}, shows.`, problem: false };
	return null;
}
