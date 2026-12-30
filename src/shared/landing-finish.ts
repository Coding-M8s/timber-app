// Finishing a landing (issue 1552): once its pull request is merged, what becomes of each branch it landed, and the
// shapes its parts share. Pure. Nothing here removes a worktree: that is Timber's Done, which the window asks as it does
// for Clean up merged. The only command of its own is the one that closes a branch's own pull request.

import { messageOf } from "./error-message";
import { type Landing, describeSetAside } from "./landing";
import { type PullRequestList, pullRequestOf } from "./pull-requests";

/** The landing to finish: the repository's, under the id the person sees. */
export interface LandingFinishRequest {
	repository: string;
	id: string;
}

/** A pull request by its number and its `https` link. */
export interface FinishPullRequest {
	number: number;
	url: string;
}

/** What finishing would do with one branch of a landing. */
export interface FinishBranch {
	branch: string;
	/** `landing` is the landing's own branch, `landed` one it put on main, `set-aside` one it left out. */
	kind: "landing" | "landed" | "set-aside";
	/**
	 * The commit a removal must find it at: where the landing took it from, or for the landing's own branch the commit
	 * the check passed on. Null for a branch that was set aside before the landing read it.
	 */
	head: string | null;
	/** Its worktree's registered path, which Done would remove; null when it is checked out nowhere. */
	worktree: string | null;
	/** Its own open pull request, which finishing closes; null when there is none to close. Never the landing's. */
	pullRequest: FinishPullRequest | null;
	/** Why its open pull request stays open though the branch is finished, such as a host the app cannot close on. */
	note: string | null;
	/** Why it is left alone, with nothing removed or closed; null when it is finished. */
	left: string | null;
}

/**
 * `planned`: the landing's pull request is merged, and each branch says what would happen. `refused`: it is not merged,
 * or that could not be read. Read-only either way.
 */
export type LandingFinishPlanAnswer =
	| { outcome: "planned"; pullRequest: FinishPullRequest; branches: FinishBranch[] }
	| { outcome: "refused"; message: string };

/** One pull request to close, as its row showed it. */
export interface LandedClose {
	branch: string;
	number: number;
	/** The command shown (`landedCloseCommand`). */
	command: string;
}

export interface LandedCloseRequest extends LandingFinishRequest {
	close: LandedClose[];
}

/**
 * `done`: each one was tried, in the order asked: `closed` names the branches whose pull request is closed, and `failed`
 * the others with why. One that fails does not stop the next. `refused`: none was tried.
 */
export type LandedCloseAnswer =
	| { outcome: "done"; closed: string[]; failed: { branch: string; message: string }[] }
	| { outcome: "refused"; message: string };

export const FINISH_LEFT = {
	moved: "It has commits the mass-merge did not have.",
	uncommitted: "Its worktree has uncommitted changes the mass-merge did not have.",
	gone: "The branch is not there any more.",
	nothing: "It has no worktree and no open pull request, so there is nothing to finish.",
	pullRequestMoved: "Its pull request has commits the mass-merge did not have.",
} as const;

export const FINISH_REFUSED = {
	gone: "This mass-merge is not there any more.",
	notOpened: "Only a mass-merge whose pull request is merged can be finished.",
	worktreeGone: "The mass-merge's worktree is not in the list any more, so the app cannot tell whether its pull request is merged.",
} as const;

/** Why a landing whose pull request is not merged cannot be finished. */
export const describeNotMerged = (number: number): string => `Pull request #${number} is not merged yet. Nothing was removed or closed.`;

/** Why a pull request on another host than GitHub stays open. */
/** Why a pull request the host would not show stays as it is. */
export const FINISH_UNREAD = "Its pull request could not be read, so none is closed. Look on the host whether one is open.";

export const FINISH_NOT_GITHUB = "Its pull request is not on GitHub, so the app cannot close it. Close it by hand.";

/** The comment a landed branch's own pull request is closed with. It links the landing's. */
export function landedCloseComment(landing: FinishPullRequest): string {
	return `Merged with other finished branches in #${landing.number} (${landing.url}), which is merged.`;
}

/** Everything after `gh` that closes pull request `number` with the comment. */
export function landedCloseArguments(number: number, landing: FinishPullRequest): string[] {
	return ["pr", "close", String(number), "--comment", landedCloseComment(landing)];
}

const quoted = (argument: string): string => (/^[\w./:=@-]+$/.test(argument) ? argument : `'${argument.replaceAll("'", "'\\''")}'`);

/** The command as it is shown before it runs. It runs as an executable and its arguments, never through a shell. */
export function landedCloseCommand(number: number, landing: FinishPullRequest): string {
	return ["gh", ...landedCloseArguments(number, landing)].map(quoted).join(" ");
}

/** Why a landing has no pull request that could have been merged, or null when it has one open or merged. */
export function whyNotOpened({ phase, pullRequest }: Landing): string | null {
	return phase === "opened" && pullRequest !== null ? null : FINISH_REFUSED.notOpened;
}

/** Why the landing's pull request is not known to be merged, or null when it is. */
export function whyNotMerged(landing: Landing, worktrees: readonly { path: string }[], list: PullRequestList): string | null {
	if (!worktrees.some(worktree => worktree.path === landing.worktree)) return FINISH_REFUSED.worktreeGone;
	if (!list.ok) return list.message;
	const entry = pullRequestOf(list, landing.worktree!);
	const { number } = landing.pullRequest!;
	const merged = entry?.outcome === "found" && entry.pullRequest.number === number && entry.pullRequest.state === "merged";
	return merged ? null : describeNotMerged(number);
}

/** What became of a branch since the landing took it. */
export type FinishTrouble = keyof Pick<typeof FINISH_LEFT, "gone" | "moved" | "uncommitted">;

/** What the engine found of a landing's branches. */
export interface FinishFacts {
	/** The commit the landing took the branch at, or null when it read none. */
	taken(branch: string): string | null;
	/** The path of the worktree that has the branch, or null. */
	worktreeOf(branch: string): string | null;
	trouble(branch: string): FinishTrouble | null;
	/** Whether the pull request's head is the commit the landing took. */
	sameHead(branch: string, taken: string, headCommit: string): boolean;
}

/** A landed branch's own open or draft pull request, found by its worktree. */
function ownPullRequest(list: PullRequestList, branch: string, worktree: string | null) {
	const entry = worktree === null ? null : pullRequestOf(list, worktree);
	if (entry?.outcome !== "found" || entry.branch !== branch) return null;
	return entry.pullRequest.state === "open" || entry.pullRequest.state === "draft" ? entry.pullRequest : null;
}

/** Whether the host did not answer for the worktree, so an open pull request may be there unseen. */
const unread = (list: PullRequestList, worktree: string): boolean => pullRequestOf(list, worktree)?.outcome === "failed";

/** What finishing does with the pull request of a branch that is at the commit the landing took. */
function withPullRequest(found: FinishBranch, own: ReturnType<typeof ownPullRequest>, list: PullRequestList): FinishBranch {
	if (own !== null) return list.ok && list.host === "bitbucket" ? { ...found, note: FINISH_NOT_GITHUB } : { ...found, pullRequest: { number: own.number, url: own.url } };
	if (found.worktree === null) return { ...found, left: FINISH_LEFT.nothing };
	return { ...found, note: unread(list, found.worktree) ? FINISH_UNREAD : null };
}

function landedBranch(branch: string, list: PullRequestList, facts: FinishFacts): FinishBranch {
	const head = facts.taken(branch);
	const worktree = facts.worktreeOf(branch);
	const found: FinishBranch = { branch, kind: "landed", head, worktree, pullRequest: null, note: null, left: null };
	const trouble = facts.trouble(branch);
	if (trouble !== null) return { ...found, left: FINISH_LEFT[trouble] };
	const own = ownPullRequest(list, branch, worktree);
	if (own?.headCommit !== undefined && !facts.sameHead(branch, head!, own.headCommit)) return { ...found, left: FINISH_LEFT.pullRequestMoved };
	return withPullRequest(found, own, list);
}

/** Each branch of a merged landing: those it landed, those it set aside, and its own last. */
export function finishBranches(landing: Landing, list: PullRequestList, facts: FinishFacts): FinishBranch[] {
	const setAside = landing.setAside.map(({ branch, reason }): FinishBranch =>
		({ branch, kind: "set-aside", head: facts.taken(branch), worktree: facts.worktreeOf(branch), pullRequest: null, note: null, left: `It was set aside: ${describeSetAside(reason)}` }));
	const trouble = facts.trouble(landing.branch);
	const own: FinishBranch = { branch: landing.branch, kind: "landing", head: landing.commit, worktree: landing.worktree, pullRequest: null, note: null, left: trouble === null ? null : FINISH_LEFT[trouble] };
	return [...landing.landed.map(entry => landedBranch(entry.branch, list, facts)), ...setAside, own];
}

const FINISH_INCOMPLETE = "The request to close pull requests is not complete.";
const FINISH_UNDER_WAY = "Pull requests of this mass-merge are being closed already.";
export const FINISH_CHANGED = "It is not what was shown any more. Look again.";

/** Whether a close request, which comes over the bridge, has its shape. */
function isCloseRequest(request: LandedCloseRequest): boolean {
	const text = (value: unknown) => typeof value === "string" && value !== "";
	return text(request?.repository) && text(request.id) && Array.isArray(request.close)
		&& request.close.every(entry => text(entry?.branch) && Number.isSafeInteger(entry.number) && text(entry.command));
}

/** What closing one branch's pull request needs of an engine. */
export interface LandedCloser {
	/** Adds a step to the landing, with the command before it runs. */
	step(text: string, command?: string): void;
	/** Runs `gh` with these arguments; answers why it failed, or null. */
	close(entry: LandedClose, args: string[]): Promise<string | null>;
}

/** Closes each pull request asked that the fresh plan still shows as asked, one after another. */
async function closeLandedOf(plan: Extract<LandingFinishPlanAnswer, { outcome: "planned" }>, asked: readonly LandedClose[], closer: LandedCloser): Promise<LandedCloseAnswer> {
	const closed: string[] = [];
	const failed: { branch: string; message: string }[] = [];
	for (const entry of asked) {
		const { branch, number, command } = entry;
		const found = plan.branches.find(candidate => candidate.branch === branch && candidate.kind === "landed" && candidate.left === null);
		if (found?.pullRequest?.number !== number || command !== landedCloseCommand(number, plan.pullRequest)) {
			failed.push({ branch, message: FINISH_CHANGED });
			continue;
		}
		closer.step(`Closing pull request #${number} of ${branch}`, command);
		const why = await closer.close(entry, landedCloseArguments(number, plan.pullRequest)).catch((error: unknown) => messageOf(error));
		if (why === null) {
			closed.push(branch);
			closer.step(`Closed pull request #${number} of ${branch}`);
		} else {
			failed.push({ branch, message: why });
			closer.step(`Could not close pull request #${number} of ${branch}: ${why}`);
		}
	}
	return { outcome: "done", closed, failed };
}

/**
 * `closeLandedPullRequests` over an engine's own plan: its shape checked, one at a time for a repository, and planned
 * afresh before anything is closed. `closer` is asked for once the plan says the landing is merged.
 */
export function createLandedClose(
	plan: (request: LandingFinishRequest) => Promise<LandingFinishPlanAnswer>,
	closer: (request: LandedCloseRequest) => LandedCloser,
): (request: LandedCloseRequest) => Promise<LandedCloseAnswer> {
	/** Repositories whose landed pull requests are being closed. */
	const closing = new Set<string>();
	const refused = (message: string): LandedCloseAnswer => ({ outcome: "refused", message });
	return async request => {
		if (!isCloseRequest(request)) return refused(FINISH_INCOMPLETE);
		const { repository } = request;
		if (closing.has(repository)) return refused(FINISH_UNDER_WAY);
		closing.add(repository);
		try {
			const planned = await plan(request);
			return planned.outcome === "planned" ? await closeLandedOf(planned, request.close, closer(request)) : planned;
		} catch (error) {
			return refused(messageOf(error));
		} finally {
			closing.delete(repository);
		}
	};
}
