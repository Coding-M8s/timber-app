import { CHECK_TRY_LIMIT, PENDING_LIMIT_MILLISECONDS, failsAfterLastTry, forAgent, isOpen, recordOf, sameCommit } from "./check-return";
import { handedOutRow } from "./crew-outside-plan";
import { type CrewEvent, type CrewPlanSaved, type CrewPullRecord, type CrewResult, type PullStanding, type StuckWhy, keptLast, sameWorker } from "./crew-plan";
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
 * when nothing moves it on by itself. Pure: the work is
 * ./crew-plan-runner.ts. Everything timed is measured between reads, never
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

interface Standing {
	standing: PullStanding;
	reason?: StuckWhy;
	text: string;
}

const about = ({ number, url }: PullRequest, words: string, notes: readonly string[] = []) => [`Pull request #${number} ${words}: ${url}`, ...notes].join(" ");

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
function standingOf(saved: SavedDispatches, facts: PullFacts, read: NonNullable<CrewPullRecord["read"]>, told: string | undefined): Standing {
	const { pull, readAt, rounds, task: { worktree } } = facts;
	const onChecks = whyStuckOnChecks(saved, facts, told === `checks:${read.commit}`);
	if (onChecks !== null) return onChecks;
	const loop = rounds > 0 && loopCovers(saved, worktree) !== null ? loopOf(saved, worktree) ?? newLoop(worktree) : null;
	if (loop?.state.kind === "stopped") return stuck(pull, "review", STOPPED[loop.state.why]);
	if (read.checks === "pending" && readAt - read.since >= PENDING_LIMIT_MILLISECONDS) return stuck(pull, "pending", "its checks are still pending after 30 minutes");
	const reviewed = loop === null || loop.state.kind === "passed" || loop.state.kind === "taken";
	return reviewed && checksPassed(read, readAt) ? { standing: "ready", text: readyText(pull, loop) } : { standing: "opened", text: about(pull, "is open") };
}

/** Since when the reads have shown this commit with these checks. */
function seen(record: CrewPullRecord, pull: PullRequest, readAt: number): NonNullable<CrewPullRecord["read"]> {
	const commit = pull.headCommit ?? "";
	const checks = pull.checks.summary;
	const last = record.read;
	const same = last !== undefined && last.checks === checks && sameOf(last.commit, commit);
	return { commit, checks, since: same ? last.since : readAt };
}

/** Whether two marks name one commit. Without a commit, only another without one. */
const sameOf = (one: string, other: string) => one === "" || other === "" ? one === other : sameCommit(one, other);

/** A plan whose events hold none of a worker's of these types, but the one on its way to a `wait`. */
function without(plan: CrewPlanSaved, worker: string, types: readonly CrewEvent["type"][]): CrewPlanSaved {
	const events = plan.events.filter((event, at) => (at === 0 && plan.sent !== undefined) || !types.includes(event.type) || !sameWorker(event.worker, worker));
	return events.length === plan.events.length ? plan : { ...plan, events };
}

/** What a plan says of a worker's pull request, as it is being worked out. */
interface Told {
	plan: CrewPlanSaved;
	record: CrewPullRecord;
}

function queue({ plan }: Told, { worker, result, pull }: PullFacts, type: PullStanding, text: string, reason?: StuckWhy): CrewPlanSaved {
	const event: CrewEvent = {
		type, worker, text, ...(reason === undefined ? {} : { reason }), ...result,
		pullRequest: { number: pull.number, url: pull.url, state: pull.state },
	};
	return { ...plan, events: keptLast(plan.events, event) };
}

/**
 * The record of this pull request, and whether `opened` is still to be told.
 * A record an older version's plan was given takes its first pull request
 * over silently: that version told of it as `finished`.
 */
function recordFor(plan: CrewPlanSaved, { worker, task, pull }: PullFacts): { record: CrewPullRecord; isNew: boolean } {
	const kept = plan.pulls.find(each => sameWorker(each.worker, worker));
	if (kept !== undefined && kept.pull === undefined) return { record: kept, isNew: false };
	const same = kept !== undefined && kept.worktree === task.worktree && kept.pull!.number === pull.number;
	return same ? { record: kept, isNew: false } : { record: { worker }, isNew: true };
}

/** Tell `opened` for a new pull request, or in place of a `finished` nobody read. */
function withOpened(told: Told, facts: PullFacts, isNew: boolean): CrewPlanSaved {
	// A kept racer's `finished` says which one the person kept (issue 1244), and stays.
	const plan = facts.task.attempt === undefined ? without(told.plan, facts.worker, ["finished"]) : told.plan;
	return isNew || plan !== told.plan ? queue({ ...told, plan }, facts, "opened", about(facts.pull, isOpen(facts.pull) ? "is open" : `is ${facts.pull.state}`)) : plan;
}

/** Take back an unread `ready` or `stuck` that no longer holds, so it may be told again. */
function withStaleTaken(told: Told, facts: PullFacts, standing: Standing | null, commit: string): Told {
	const { record } = told;
	let { plan } = told;
	const next = { ...record };
	if (record.ready !== undefined && (standing?.standing !== "ready" || !sameOf(record.ready, commit))) {
		const taken = without(plan, facts.worker, ["ready"]);
		if (taken !== plan) delete next.ready;
		plan = taken;
	}
	if (record.stuck !== undefined && record.stuck !== `${standing?.reason}:${commit}`) {
		plan = without(plan, facts.worker, ["stuck"]);
		delete next.stuck;
	}
	return { plan, record: next };
}

/** Tell `ready` once for a commit, and `stuck` once for what it is stuck on. */
function withStanding(told: Told, facts: PullFacts, standing: Standing, commit: string): Told {
	const { record } = told;
	if (standing.standing === "ready" && (record.ready === undefined || !sameOf(record.ready, commit))) {
		return { plan: queue(told, facts, "ready", standing.text), record: { ...record, ready: commit } };
	}
	const key = `${standing.reason}:${commit}`;
	if (standing.standing !== "stuck" || record.stuck === key) return told;
	const { ready: _again, ...rest } = record;
	return { plan: queue(told, facts, "stuck", standing.text, standing.reason), record: { ...rest, stuck: key } };
}

/** The plan with what a read of a worker's pull request says of it: its record, and what is new for `wait`. */
export function withPullNews(saved: SavedDispatches, plan: CrewPlanSaved, facts: PullFacts): CrewPlanSaved {
	const { worker, task, pull, readAt } = facts;
	const { record: before, isNew } = recordFor(plan, facts);
	const read = seen(before, pull, readAt);
	const standing = isOpen(pull) ? standingOf(saved, facts, read, before.stuck) : null;
	let told: Told = { plan, record: before };
	told = { ...told, plan: withOpened(told, facts, isNew) };
	told = withStaleTaken(told, facts, standing, read.commit);
	if (standing !== null) told = withStanding(told, facts, standing, read.commit);
	const { standing: _was, reason: _why, ...kept } = told.record;
	const record: CrewPullRecord = {
		...kept, worker, worktree: task.worktree, pull: { number: pull.number, url: pull.url, state: pull.state }, read,
		...(standing === null ? {} : { standing: standing.standing, ...(standing.reason === undefined ? {} : { reason: standing.reason }) }),
	};
	const at = plan.pulls.findIndex(each => sameWorker(each.worker, worker));
	const pulls = at < 0 ? keptLast(plan.pulls, record) : plan.pulls.map((each, index) => index === at ? record : each);
	const running = told.plan.running.filter(each => each !== worker);
	return { ...told.plan, pulls, running: running.length === told.plan.running.length ? told.plan.running : running };
}
