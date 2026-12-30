import type { MergeFacts } from "../../shared/auto-merge";
import type { MergeMachine } from "../../shared/auto-merge-runner";
import type { PullRequest, PullRequestList } from "../../shared/pull-requests";

/**
 * The pretend GitHub that "Merge when ready" (issue 1554) reads and merges in
 * the browser build and the tests: the mock's own pull requests, merged by
 * changing them. Nothing falls behind on its own, so it rebases nothing unless
 * a test says a pull request is behind or has conflicts.
 */

export interface MergingControls {
	/** What the pretend GitHub says of one pull request beside what its list does, or null for nothing. */
	setMergeFacts(url: string, facts: Partial<MergeFacts> | null): void;
	/** The addresses merged, in order. */
	merged(): string[];
}

export interface MockMergingPulls {
	/** A repository's pull requests as they are now, without counting as a read. */
	listNow(repository: string): PullRequestList | null;
	/** Show the pull request at `url` as merged from now on. */
	mergedPull(repository: string, url: string): void;
}

export function createMockMerging(pulls: MockMergingPulls): MergeMachine & MergingControls {
	const chosen = new Map<string, Partial<MergeFacts>>();
	const merged: string[] = [];

	function find(repository: string, url: string): PullRequest | null {
		const list = pulls.listNow(repository);
		if (list === null || !list.ok) return null;
		const entry = list.worktrees.find(each => each.outcome === "found" && each.pullRequest.url === url);
		return entry?.outcome === "found" ? entry.pullRequest : null;
	}

	/** The pull request as `gh` would report it, going by what the mock's list says of it. */
	function factsOf(pull: PullRequest, head: string): MergeFacts {
		const { summary, runs } = pull.checks;
		return {
			url: pull.url,
			number: pull.number,
			state: pull.state === "merged" || pull.state === "closed" ? pull.state : "open",
			draft: pull.state === "draft",
			head: pull.headCommit ?? head,
			baseBranch: pull.baseBranch,
			crossRepository: false,
			defaultBranch: "main",
			defaultTip: `${merged.length}`.padStart(40, "0"),
			behindBy: 0,
			missesLast: false,
			method: "squash",
			mergeCommit: pull.state === "merged" ? `${pull.number}`.padStart(40, "f") : null,
			changesRequested: pull.review === "changes-requested",
			unresolvedThreads: 0,
			moreThreads: false,
			mergeState: "CLEAN",
			mergeQueue: false,
			rollup: summary === "none" ? null : summary === "passing" ? "SUCCESS" : summary === "failing" ? "FAILURE" : "PENDING",
			passed: runs.filter(run => run.status === "passing").map(run => run.name),
			moreChecks: false,
			...chosen.get(pull.url),
		};
	}

	return {
		setMergeFacts(url, facts) {
			if (facts === null) chosen.delete(url);
			else chosen.set(url, facts);
		},
		merged: () => [...merged],
		unavailable: async () => null,
		async read(repository, { url, head }) {
			const pull = find(repository, url);
			return pull === null ? { ok: false, message: "GitHub could not be read: no such pull request." } : { ok: true, facts: factsOf(pull, head) };
		},
		async merge(repository, { url }) {
			merged.push(url);
			pulls.mergedPull(repository, url);
			return { ok: true };
		},
		rebase: async () => ({ outcome: "refused", failure: { command: null, diagnostic: "The browser build rebases nothing by itself.", output: null } }),
		abort: async () => false,
		push: async () => ({ ok: true }),
	};
}
