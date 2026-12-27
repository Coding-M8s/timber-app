import { describeCommandLine } from "./command-line";
import type { Blocker, SuggestedIssue } from "./issue-search";
import type { Repository, SavedBase, Worktree } from "./model";
import type { PullRequestEntry } from "./pull-requests";
import { branchProblem } from "./review-link";

/**
 * Starting a blocked issue from its blocker's branch (issue 1241). Pure: what
 * can be offered, whether it still holds when the issue's turn comes, and what
 * a worker is known to have started from. Nothing here rebases or writes; the
 * work is ./dispatch-runner.ts, and Timber keeps the saved base.
 */

/** The branch a dispatched issue starts from, and the blocker it is the branch of. */
export interface StackFrom {
	/** The blocker's key and address, as its tracker lists them. The address names it: a key alone can be another repository's. */
	key: string;
	url: string;
	/** The branch by its name on the remote, or its local name while it is not published. */
	branch: string;
	/** What `timber new --base` is given: `<remote>/<branch>`, or `refs/heads/<branch>` while it is not published. */
	base: string;
}

/** What a worker started from, and what was heard of it since. */
export interface WorkerStack extends StackFrom {
	/** The blocker's local branch, when it is named otherwise. */
	local?: string;
	/** The base the blocker's own worktree had saved, as a full ref: where to go once the blocker is over. */
	onto?: string;
	/** The blocker's pull request merged, was closed without merging, or its issue was closed and nothing said which. */
	state?: "merged" | "unmerged" | "closed";
	/** The branch the merged pull request went into. */
	into?: string;
	/** The worker's own pull request was seen open into the blocker's branch. */
	targeted?: true;
	/** What the app last wrote as `gh-merge-base` for the worker's branch, so it replaces only that. */
	mergeBase?: string;
}

/** The open issues and the repository they were offered from. */
export interface StartListing {
	issues: readonly SuggestedIssue[];
	/** Whether the tracker has more open issues than were listed. */
	truncated: boolean;
	repository: Pick<Repository, "path" | "worktrees" | "remotes">;
}

/** A GitHub address is the same in any case; another tracker's is compared as it is. */
const address = (url: string) => /^https:\/\/github\.com\//i.test(url) ? url.toLowerCase().replace(/\/$/, "") : url;

export const sameAddress = (one: string, other: string) => address(one) === address(other);

/** Whether a branch name, from Git or a tracker, can go into a command as it is. */
const isBranch = (value: unknown): value is string => typeof value === "string" && !value.startsWith("-") && branchProblem(value) === null;

/** What is run after `timber new` for a start from a blocker's branch: Timber makes up the new branch's name. */
export const mergeBaseCommand = ({ branch }: Pick<StackFrom, "branch">) => describeCommandLine(["git", "config", "branch.NEW-BRANCH.gh-merge-base", branch]);

export const isLocalStart = ({ base }: Pick<StackFrom, "base">) => base.startsWith("refs/heads/");

/** A start as it crossed the bridge or sat in the settings file, with its own fields alone, or null. */
export function readStackFrom(value: unknown): StackFrom | null {
	if (typeof value !== "object" || value === null) return null;
	const { key, url, branch, base } = value as Record<string, unknown>;
	if (typeof key !== "string" || key.trim() === "" || typeof url !== "string" || !url.startsWith("https://")) return null;
	if (!isBranch(branch) || !isBranch(base) || !base.endsWith(`/${branch}`)) return null;
	return { key, url, branch, base };
}

const STATES: readonly string[] = ["merged", "unmerged", "closed"];

/** A worker's start from the settings file. What cannot be read of what was heard since is left out. */
export function readWorkerStack(value: unknown): WorkerStack | null {
	const from = readStackFrom(value);
	if (from === null) return null;
	const { local, onto, state, into, targeted, mergeBase } = value as Record<string, unknown>;
	return {
		...from,
		...(isBranch(local) ? { local } : {}),
		...(isBranch(onto) ? { onto } : {}),
		...(STATES.includes(state as string) ? { state: state as NonNullable<WorkerStack["state"]> } : {}),
		...(isBranch(into) ? { into } : {}),
		...(targeted === true ? { targeted } : {}),
		...(isBranch(mergeBase) ? { mergeBase } : {}),
	};
}

/** The arena a branch is an attempt of, as Timber names one (`arena/<name>/<label>`), or null. */
const arenaOfBranch = (branch: string) => /^arena\/([^/]+)\/[^/]+$/.exec(branch)?.[1] ?? null;

/** The linked worktrees of a blocker that are on a branch. The primary checkout is never one. */
function worktreesOf(url: string, { path, worktrees }: StartListing["repository"]): (Worktree & { branch: string })[] {
	const linked = worktrees.filter((worktree): worktree is Worktree & { branch: string } =>
		worktree.path !== path && worktree.branch !== null && worktree.issue?.kind === "linked" && sameAddress(worktree.issue.url, url));
	// Several attempts of one arena are a race nobody picked in (issue 1244): none of them is the blocker's branch yet.
	return linked.filter(({ branch }) => arenaOfBranch(branch) === null || linked.filter(other => arenaOfBranch(other.branch) === arenaOfBranch(branch)).length === 1);
}

/**
 * The remote branch a worktree's branch is published as, or null when it is
 * not. A branch that tracks the base it was made from, as one made from a
 * remote branch may, is not published under that name.
 */
export function publishedAs({ sync, base }: Worktree): { remote: string; branch: string } | null {
	if (sync?.kind !== "tracking" || sync.remote === undefined) return null;
	const prefix = `refs/remotes/${sync.remote}/`;
	if (!sync.upstreamRef?.startsWith(prefix) || (base?.kind === "assigned" && base.ref === sync.upstreamRef)) return null;
	const branch = sync.upstreamRef.slice(prefix.length);
	return isBranch(branch) ? { remote: sync.remote, branch } : null;
}

/** The branches of the open pull requests from this repository that the tracker links to a listed issue. */
const pullBranches = (issue: SuggestedIssue | undefined) =>
	[...new Set((issue?.pullRequests ?? []).filter(pull => pull.fromFork === false && isBranch(pull.branch)).map(pull => pull.branch))];

const listedAs = (url: string, issues: readonly SuggestedIssue[]) => issues.find(issue => sameAddress(issue.url, url));

/**
 * What an issue with one open blocker can start from: the branch of the
 * blocker's worktree, or else of its one open pull request, where the
 * repository has one remote to read it from. Null when there is none.
 */
export function offeredStart(issue: Pick<SuggestedIssue, "blockedBy">, { issues, repository }: StartListing): StackFrom | null {
	const [blocker, ...rest] = issue.blockedBy ?? [];
	if (blocker === undefined || rest.length > 0) return null;
	const [worktree] = worktreesOf(blocker.url, repository);
	return worktree === undefined ? fromPull(blocker, issues, repository.remotes) : fromWorktree(blocker, worktree);
}

function fromWorktree({ key, url }: Blocker, worktree: Worktree & { branch: string }): StackFrom | null {
	const published = publishedAs(worktree);
	const branch = published?.branch ?? worktree.branch;
	return readStackFrom({ key, url, branch, base: published === null ? `refs/heads/${branch}` : `${published.remote}/${branch}` });
}

function fromPull({ key, url }: Blocker, issues: readonly SuggestedIssue[], remotes: readonly string[] | undefined): StackFrom | null {
	const branches = pullBranches(listedAs(url, issues));
	if (branches.length !== 1 || remotes?.length !== 1) return null;
	return readStackFrom({ key, url, branch: branches[0], base: `${remotes[0]}/${branches[0]}` });
}

/** What the app keeps of a start as its worker is made: the blocker's local branch and saved base, from its worktree while it is there. */
export function workerStack(from: StackFrom, repository: StartListing["repository"] | null): WorkerStack {
	const [worktree] = repository === null ? [] : worktreesOf(from.url, repository);
	if (worktree === undefined) return { ...from };
	const onto = worktree.base?.kind === "assigned" ? worktree.base.ref : null;
	return { ...from, ...(worktree.branch === from.branch ? {} : { local: worktree.branch }), ...(onto === null ? {} : { onto }) };
}

/**
 * Whether the start an issue was queued with still holds: `keep`, also when
 * nothing could tell; `gone` when the blocker no longer blocks it, so it
 * starts from the default base; `unoffered` when it still blocks it and has
 * the branch no more, so the issue waits as any blocked one does.
 */
export function judgeStart(from: StackFrom, issue: Pick<SuggestedIssue, "blocked" | "blockedBy">, listing: StartListing | null): "keep" | "gone" | "unoffered" {
	if (issue.blocked === null || issue.blockedBy === null) return "keep";
	if (!issue.blockedBy.some(blocker => sameAddress(blocker.url, from.url))) return "gone";
	if (listing === null || mayOffer(from, listing)) return "keep";
	return "unoffered";
}

/** Whether the blocker has the branch, or the answer does not say. */
function mayOffer({ url, branch }: StackFrom, { issues, truncated, repository }: StartListing): boolean {
	const worktrees = worktreesOf(url, repository);
	if (worktrees.some(worktree => worktree.branch === branch || publishedAs(worktree)?.branch === branch)) return true;
	const listed = listedAs(url, issues);
	if (listed === undefined) return truncated;
	return listed.pullRequests === null || pullBranches(listed).includes(branch);
}

/** The branch a saved base names, by its name on its remote or here, or null for a commit or none. */
function baseBranchOf(base: SavedBase | null): string | null {
	if (base?.kind !== "assigned") return null;
	return /^refs\/(?:heads|remotes\/[^/]+)\/(.+)$/.exec(base.ref)?.[1] ?? null;
}

/** Whether a worktree's saved base is still the blocker's branch. */
export function savedOnBlocker(base: SavedBase | null, stack: Pick<WorkerStack, "branch" | "local">): boolean {
	if (base?.kind !== "assigned") return false;
	const name = baseBranchOf(base);
	return name === stack.branch || base.ref === `refs/heads/${stack.local ?? stack.branch}`;
}

/**
 * What `gh-merge-base` should be for a saved base: its branch, null to unset
 * it for a commit, or undefined when the base says nothing and it stays.
 */
export function mergeBaseFor(base: SavedBase | null, stack: Pick<WorkerStack, "branch" | "local">): string | null | undefined {
	if (savedOnBlocker(base, stack)) return stack.branch;
	if (base?.kind === "commit") return null;
	return baseBranchOf(base) ?? undefined;
}

/** What one read of the pull requests says of the blocker's own, or the stack as it was. */
function heardBlocker(stack: WorkerStack, { state, baseBranch }: Extract<PullRequestEntry, { outcome: "found" }>["pullRequest"]): WorkerStack {
	if (stack.state === "merged") return stack;
	if (state === "merged") return { ...stack, state, ...(isBranch(baseBranch) ? { into: baseBranch } : {}) };
	if (state === "closed") return { ...stack, state: "unmerged" };
	// Opened again, it was not closed after all. What the issue said (`closed`) stands: only the issue takes it back.
	if (stack.state !== "unmerged") return stack;
	const { state: _over, ...open } = stack;
	return open;
}

/** A worker's stack after a read of its repository's pull requests: the blocker's, by its branch, and the worker's own. */
export function heardPulls(stack: WorkerStack, worktree: string, entries: readonly PullRequestEntry[]): WorkerStack {
	return entries.reduce<WorkerStack>((heard, entry) => {
		if (entry.outcome !== "found") return heard;
		if (entry.path !== worktree) return entry.branch === heard.branch || entry.branch === heard.local ? heardBlocker(heard, entry.pullRequest) : heard;
		const { state, baseBranch } = entry.pullRequest;
		return (state === "open" || state === "draft") && baseBranch === heard.branch ? { ...heard, targeted: true } : heard;
	}, stack);
}

/** A worker's stack after its blocker's issue was read. A closed issue says no more than that; what a pull request said stands. */
export function heardIssue(stack: WorkerStack, closed: boolean): WorkerStack {
	if (stack.state === "merged" || stack.state === "unmerged") return stack;
	if (closed) return { ...stack, state: "closed" };
	const { state: _over, ...open } = stack;
	return open;
}
