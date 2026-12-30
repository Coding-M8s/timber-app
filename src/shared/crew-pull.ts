import { CHECK_TRY_LIMIT, PENDING_LIMIT_MILLISECONDS, failsAfterLastTry, forAgent, recordOf, sameCommit } from "./check-return";
import { handedOutRow } from "./crew-outside-plan";
import type { CrewPullRecord, CrewResult, PullStanding, StuckWhy } from "./crew-plan";
import type { Role } from "./crews";
import type { DispatchedWorker } from "./dispatch";
import type { SavedDispatches } from "./dispatch-queue";
import type { PullRequest } from "./pull-requests";
import { isRacing } from "./race-attempt";
import { type ReviewLoopRecord, type StopWhy, loopOf, newLoop } from "./review-loop";
import { takenOverBy } from "./worker-limit";

/**
 * Where a worker's pull request stands for the orchestrator (issue 1376):
 * `opened`, then `ready` once its checks and its review passed, or `stuck`
 * when nothing moves it on by itself. Pure: what of that is new is
 * ./crew-news.ts's to say. Everything timed is measured between reads, never
 * against the clock, so an old read is never taken for how things are now.
 */

/** How long a commit shows no check before it counts as passed: a commit just pushed has none yet. */
export const CHECKS_APPEAR_MILLISECONDS = 2 * 60_000;

/** The reviewer of the review loop for a worktree's worker, or null where no loop covers it (issue 1245). */
export function loopCovers(saved: SavedDispatches, worktree: string): Role | null {
	const reviewer = saved.crewPlan?.approved?.reviewer;
	const worker = saved.workers.find(one => one.worktree === worktree);
	// An attempt of a race (issue 1244) is reviewed only once the person picked it.
	return reviewer === undefined || handedOutRow(saved, worktree) === undefined || (worker !== undefined && isRacing(worker)) ? null : reviewer;
}

/** A worker's pull request as last read, with what says where it stands. */
export interface PullFacts {
	worker: string;
	task: Pick<DispatchedWorker, "worktree" | "attempt">;
	pull: PullRequest;
	/** When that read began. */
	readAt: number;
	/** The review loop's limit; 0 with the loop off. */
	rounds: number;
	/** The worker holds no place. */
	idle: boolean;
	/** The worker holds no place, and the read began after it gave it up. */
	ended: boolean;
	result: CrewResult;
}

const STOPPED: Record<StopWhy, string> = {
	limit: "the review loop reached its limit",
	unchanged: "the worker ended its turn after a review without a new commit",
	removed: "the message with the review's points was removed",
	unclear: "the review named no point to fix and did not pass",
	"no-review": "no review came of the round",
};

export interface Standing {
	standing: PullStanding;
	reason?: StuckWhy;
	text: string;
}

export const about = ({ number, url }: PullRequest, words: string, notes: readonly string[] = []) => [`Pull request #${number} ${words}: ${url}`, ...notes].join(" ");

const stuck = (pull: PullRequest, reason: StuckWhy, why: string): Standing => ({ standing: "stuck", reason, text: about(pull, `is stuck, ${why}`) });

/** Whether its checks passed. None at all count as passed once they had time to appear. */
const checksPassed = ({ checks, since }: NonNullable<CrewPullRecord["read"]>, readAt: number) =>
	checks === "passing" || (checks === "none" && readAt - since >= CHECKS_APPEAR_MILLISECONDS);

/** `marked`: this commit was told stuck on its checks already, so a restart does not take that back before a later read. */
function whyStuckOnChecks(saved: SavedDispatches, { task: { worktree }, pull, idle, ended }: PullFacts, marked: boolean): Standing | null {
	const record = forAgent(recordOf(saved.checkReturns ?? [], worktree, pull.number), takenOverBy(saved.switches, worktree));
	const waits = (saved.followUps ?? []).some(each => each.worktree === worktree && each.check !== undefined);
	return failsAfterLastTry(record, pull, (ended || (marked && idle)) && !waits) ? stuck(pull, "checks", `a check still fails after ${CHECK_TRY_LIMIT} tries to send it back`) : null;
}

function readyText(pull: PullRequest, loop: ReviewLoopRecord | null): string {
	const reviewed = loop?.state.kind === "passed";
	const passed = pull.checks.summary === "none" ? "it has no checks" : "its checks passed";
	const newer = loop?.state.kind === "passed" && loop.state.commit !== undefined && pull.headCommit !== undefined && !sameCommit(loop.state.commit, pull.headCommit);
	return about(pull, `is ready, ${passed}${reviewed ? " and the review passed" : ""}`, [
		...(newer ? ["The branch has commits newer than the review."] : []),
		...(pull.state === "draft" ? ["It is still a draft."] : []),
		...(pull.mergeable === "conflicting" ? ["It conflicts with its base branch."] : []),
	]);
}

/** Where an open pull request stands. */
export function standingOf(saved: SavedDispatches, facts: PullFacts, read: NonNullable<CrewPullRecord["read"]>, told: string | undefined): Standing {
	const { pull, readAt, rounds, task: { worktree } } = facts;
	const onChecks = whyStuckOnChecks(saved, facts, told === `checks:${read.commit}`);
	if (onChecks !== null) return onChecks;
	const loop = rounds > 0 && loopCovers(saved, worktree) !== null ? loopOf(saved, worktree) ?? newLoop(worktree) : null;
	if (loop?.state.kind === "stopped") return stuck(pull, "review", STOPPED[loop.state.why]);
	if (read.checks === "pending" && readAt - read.since >= PENDING_LIMIT_MILLISECONDS) return stuck(pull, "pending", "its checks are still pending after 30 minutes");
	const reviewed = loop === null || loop.state.kind === "passed" || loop.state.kind === "taken";
	return reviewed && checksPassed(read, readAt) ? { standing: "ready", text: readyText(pull, loop) } : { standing: "opened", text: about(pull, "is open") };
}
