import type { Engine } from "../../shared/engine";
import type { ListedIn } from "../../shared/listed-worktree";
import type { Repository, TimberStatus } from "../../shared/model";
import { type PullRequestComment, type PullRequestComments, commentText } from "../../shared/pull-request-comments";
import type { PullRequestEntry } from "../../shared/pull-requests";
import { worktreeReadRefusal } from "./mock-timber-ready";

/** The part of the engine about review comments. */
export type PullRequestCommentCapabilities = Pick<Engine, "readPullRequestComments">;

export interface PullRequestCommentControls {
	/** Decide what one worktree's comments answer from now on: an answer, or null for the sample. */
	setPullRequestComments(worktree: string, answer: PullRequestComments | null): void;
	/** How many times one worktree's comments were read. */
	pullRequestCommentReads(worktree: string): number;
}

type CommentFields = Partial<PullRequestComment> & Pick<PullRequestComment, "id" | "body">;

/** A sample comment, as the reader makes it: its body safe to show. */
const comment = (fields: CommentFields): PullRequestComment => ({
	replyTo: null,
	author: "mona",
	createdAt: "2026-12-09T10:00:00Z",
	updatedAt: "2026-12-09T10:00:00Z",
	deleted: false,
	path: null,
	newLine: null,
	oldLine: null,
	originalNewLine: null,
	originalOldLine: null,
	outdated: false,
	resolved: false,
	...fields,
	body: commentText(fields.body),
});

/**
 * Sample comments by branch, on the files the sample worktree of that branch
 * lists against its base (./mock-file-changes.ts): an added line with a
 * reply, a removed line, a context line, an unchanged line past the hunk,
 * one outdated, one on a line no longer in the diff, one on the whole file,
 * and a general one, which the diff does not show.
 */
const sampleComments: Readonly<Record<string, PullRequestComment[]>> = {
	"feat/github-issue-lookup": [
		comment({ id: "c1", path: "README.md", newLine: 3, originalNewLine: 3, body: "Why 5 retries? Three was chosen to keep a dead host from holding the queue." }),
		comment({ id: "c2", replyTo: "c1", author: "hubot", createdAt: "2026-12-09T11:30:00Z", updatedAt: "2026-12-09T11:30:00Z", path: "README.md", newLine: 3, originalNewLine: 3, body: "Agreed. Make it a setting rather than a constant." }),
		comment({ id: "c3", path: "README.md", oldLine: 3, originalOldLine: 3, createdAt: "2026-12-09T10:05:00Z", body: "Keep the old default in the changelog, so people know it moved." }),
		comment({ id: "c4", path: "src/changed-1.ts", newLine: 6, originalNewLine: 6, createdAt: "2026-12-09T10:10:00Z", body: "`connect` should take the config as an argument.\n\n<b>Markup</b> shows as text." }),
		comment({ id: "c5", path: "src/changed-1.ts", newLine: null, originalNewLine: 12, outdated: true, createdAt: "2026-12-08T16:00:00Z", body: "This loop never ends when the list is empty." }),
		comment({ id: "c6", path: "src/changed-2.ts", createdAt: "2026-12-09T10:20:00Z", author: null, body: "Split this file: it does two things." }),
		comment({ id: "c7", path: "src/changed-2.ts", newLine: 40, originalNewLine: 40, createdAt: "2026-12-09T10:25:00Z", body: "Typo in the error message." }),
		comment({ id: "c8", createdAt: "2026-12-09T09:00:00Z", resolved: null, body: "Thanks! A few small things." }),
	],
};

/** What Timber would answer for a worktree's pull request entry. */
function sampleCommentsAnswer(entry: PullRequestEntry | null, branch: string | null): PullRequestComments {
	if (branch === null) return { ok: true, outcome: "none", branch: null };
	if (entry?.outcome === "failed") return { ok: true, outcome: "failed", branch, reason: entry.reason, diagnostic: entry.diagnostic };
	if (entry?.outcome !== "found" || (entry.pullRequest.state !== "open" && entry.pullRequest.state !== "draft")) return { ok: true, outcome: "none", branch };
	const { number, url, state } = entry.pullRequest;
	const host = url.startsWith("https://bitbucket.org/") ? "bitbucket" : "github";
	return { ok: true, outcome: "found", branch, host, pullRequest: { number, url, state, headCommit: null }, complete: true, comments: structuredClone(sampleComments[branch] ?? []) };
}

/**
 * Review comments acted out from sample data, for the browser build and
 * tests. As the main process does, the repository must be in the list,
 * Timber ready, and the worktree listed; the answer follows the worktree's
 * pull request as the mock's `__app-pr` would answer it. `listedWorktree` is
 * the mock's own check of a listed worktree, as the app makes it.
 */
export function createMockPullRequestComments(
	listed: (path: string) => Repository | undefined,
	timber: () => TimberStatus,
	entryOf: (repository: string, worktree: string) => PullRequestEntry | null,
	listedWorktree: (repository: string, worktree: string, consequence: string) => ListedIn,
): PullRequestCommentCapabilities & PullRequestCommentControls {
	const chosen = new Map<string, PullRequestComments>();
	const reads = new Map<string, number>();
	return {
		async readPullRequestComments(request) {
			const allowed = worktreeReadRefusal(request, "review comments", listed, timber, reads);
			if ("message" in allowed) return { ok: false, message: allowed.message };
			const found = listedWorktree(request.repository, request.worktree, "No review comments were read.");
			if (!found.ok) return { ok: false, message: found.message };
			const answer = chosen.get(request.worktree);
			return structuredClone(answer ?? sampleCommentsAnswer(entryOf(request.repository, request.worktree), found.worktree.branch));
		},
		setPullRequestComments(worktree, answer) {
			if (answer === null) chosen.delete(worktree);
			else chosen.set(worktree, answer);
		},
		pullRequestCommentReads: worktree => reads.get(worktree) ?? 0,
	};
}
