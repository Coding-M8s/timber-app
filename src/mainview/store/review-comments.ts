import type { Engine } from "../../shared/engine";
import type { Worktree } from "../../shared/model";
import { type PullRequestList, pullRequestOf } from "../../shared/pull-requests";
import type { CommentsRead } from "../review-comments-format";

/*
 * The pull request's review comments of each worktree (issue 753), read
 * when the Base comparison opens for it and again from Refresh, and kept per
 * worktree while the window is open. The latest read wins. The store
 * composes it (see ./store.ts); the Changes view and the diff tab only draw.
 */

export interface ReviewCommentsHost {
	engine: Pick<Engine, "readPullRequestComments">;
	state(): { reviewComments: Readonly<Record<string, CommentsRead>>; pullRequests: Readonly<Record<string, PullRequestList>> };
	update(patch: { reviewComments: Readonly<Record<string, CommentsRead>> }): void;
	worktreeOf(repositoryPath: string, worktreeId: string): Worktree | null;
	/** What to say when the engine did not answer about `what`. */
	unheard(what: string, error: unknown): string;
}

/**
 * Whether the pull request list already says the worktree has no open pull
 * request, so there is nothing to read. Not known, or failed, is not a no:
 * Timber is asked then, and says itself.
 */
export function knownWithoutPullRequest(list: PullRequestList | undefined, worktree: Pick<Worktree, "path">): boolean {
	const entry = pullRequestOf(list, worktree.path);
	if (entry === null) return false;
	if (entry.outcome === "none") return true;
	return entry.outcome === "found" && entry.pullRequest.state !== "open" && entry.pullRequest.state !== "draft";
}

/**
 * What a read of a worktree's comments does now: nothing, when they are kept
 * for its branch and Refresh did not ask; answer none at once, for a detached
 * HEAD or, without Refresh, a branch the pull request list says has no open
 * pull request; or ask Timber.
 */
export function plannedRead(worktree: Pick<Worktree, "path" | "branch">, kept: CommentsRead | undefined, list: PullRequestList | undefined, force: boolean): "keep" | "none" | "ask" {
	if (!force && kept !== undefined && kept.branch === worktree.branch) return "keep";
	if (worktree.branch === null || (!force && knownWithoutPullRequest(list, worktree))) return "none";
	return "ask";
}

export function createReviewComments(host: ReviewCommentsHost) {
	const tickets = new Map<string, number>();
	const keep = (worktreeId: string, read: CommentsRead) => host.update({ reviewComments: { ...host.state().reviewComments, [worktreeId]: read } });

	/**
	 * Read a worktree's comments. Without `force`, only when none are kept
	 * for its branch now, and not when the pull request list says it has no
	 * open pull request. Refresh forces it: Timber is asked whatever the list says.
	 */
	async function read(repositoryPath: string, worktreeId: string, force: boolean): Promise<void> {
		const worktree = host.worktreeOf(repositoryPath, worktreeId);
		if (worktree === null) return;
		const { branch } = worktree;
		const kept = host.state().reviewComments[worktreeId];
		const plan = plannedRead(worktree, kept, host.state().pullRequests[repositoryPath], force);
		if (plan === "keep") return;
		// A newer read wins, also over one still running.
		const ticket = (tickets.get(worktreeId) ?? 0) + 1;
		tickets.set(worktreeId, ticket);
		if (plan === "none") return keep(worktreeId, { branch, reading: false, answer: { ok: true, outcome: "none", branch } });
		// The last answer stays shown while the new one is read, unless it was for another branch.
		keep(worktreeId, { branch, reading: true, answer: kept?.branch === branch ? kept.answer : null });
		let answer: CommentsRead["answer"];
		try {
			answer = await host.engine.readPullRequestComments({ repository: repositoryPath, worktree: worktree.path });
		} catch (error) {
			answer = { ok: false, message: host.unheard("the review comments", error) };
		}
		if (tickets.get(worktreeId) !== ticket) return;
		keep(worktreeId, { branch, reading: false, answer });
	}

	return {
		/** The Base comparison opened for a worktree: read its comments unless they are kept. */
		openReviewComments: (repositoryPath: string, worktreeId: string) => read(repositoryPath, worktreeId, false),
		/** Refresh: read them again, with the Timber command the button showed. */
		refreshReviewComments: (repositoryPath: string, worktreeId: string) => read(repositoryPath, worktreeId, true),
	};
}
