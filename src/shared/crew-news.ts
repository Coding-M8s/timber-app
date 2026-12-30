import { isOpen, sameCommit } from "./check-return";
import type { CrewQuestion } from "./crew";
import { CREW_KEPT, type CrewEvent, type CrewPlanSaved, type CrewPullRecord, type PullStanding, type StuckWhy, keptLast, namesWorker, noCrewPlan, sameWorker } from "./crew-plan";
import { type PullFacts, type Standing, about, standingOf } from "./crew-pull";
import type { SavedDispatches } from "./dispatch-queue";
import type { PullRequest } from "./pull-requests";
import { isRacing } from "./race-attempt";

/**
 * Crew news: what the orchestrator hears of its workers, so each thing is told
 * once, also after a restart. One function per fact, over the saved plan, and
 * nothing else writes its `events`, `sent`, `running`, `reported`, `pulls` or
 * `asked`. Pure: a caller applies one inside its own write. A worker is the
 * same worker however its name is spelled (`sameWorker`).
 *
 * The event a `wait` was given stays first until it is received: `sent` says it
 * is in that reply file, so nothing drops or replaces it.
 */

/** Whether its end was told, so it is not told again until it works again. */
export const toldOf = (plan: CrewPlanSaved, worker: string) => namesWorker(plan.reported, worker);
/** Whether it was seen with a place, so the loss of it means it ended. */
export const isRunning = (plan: CrewPlanSaved, worker: string) => namesWorker(plan.running, worker);

const others = (list: readonly string[], worker: string) => list.filter(each => !sameWorker(each, worker));

/** A plan with one more event. Past the limit the oldest goes, but never the one on its way. */
function withEvent(plan: CrewPlanSaved, event: CrewEvent): CrewPlanSaved {
	const events = [...plan.events, event];
	if (events.length > CREW_KEPT) events.splice(plan.sent === undefined ? 0 : 1, events.length - CREW_KEPT);
	return { ...plan, events };
}

/** A plan whose events hold none of a worker's of these types, but the one on its way. The same plan when none goes. */
function withoutUnread(plan: CrewPlanSaved, worker: string, types: readonly CrewEvent["type"][]): CrewPlanSaved {
	const events = plan.events.filter((event, at) => (at === 0 && plan.sent !== undefined) || !types.includes(event.type) || !sameWorker(event.worker, worker));
	return events.length === plan.events.length ? plan : { ...plan, events };
}

/** A plan that forgot a worker's pull request, so its next one is told of afresh. */
const withoutPulls = (plan: CrewPlanSaved, worker: string): CrewPlanSaved =>
	({ ...plan, pulls: plan.pulls.filter(each => !sameWorker(each.worker, worker)) });

/** It works again: how it goes is told of again. */
export const withWorkerAgain = (plan: CrewPlanSaved, worker: string): CrewPlanSaved =>
	({ ...plan, reported: others(plan.reported, worker), running: others(plan.running, worker) });

/** It was handed out: what nobody read of its last pull request goes. */
export const withWorkerHandedOut = (plan: CrewPlanSaved, worker: string): CrewPlanSaved =>
	withoutUnread(withoutPulls(withWorkerAgain(plan, worker), worker), worker, ["opened", "ready", "stuck"]);

/** It holds a place. */
export const withPlaceHeld = (plan: CrewPlanSaved, worker: string): CrewPlanSaved =>
	toldOf(plan, worker) || isRunning(plan, worker) ? plan : { ...plan, running: keptLast(plan.running, worker) };

/** It ended: it finished with no pull request, or it did not start. */
export const withWorkerEnded = (plan: CrewPlanSaved, event: Exclude<CrewEvent, { type: "question" }>): CrewPlanSaved =>
	({ ...withEvent(plan, event), reported: keptLast(plan.reported, event.worker), running: others(plan.running, event.worker) });

/**
 * A worker that runs was added to the plan (issue 1341), and counts as seen with
 * a place. One not handed out itself starts fresh: what was told under its name
 * was another's.
 */
export function withWorkerAdded(plan: CrewPlanSaved, worker: string, handedOutItself: boolean): CrewPlanSaved {
	const seen = { ...plan, running: keptLast(others(plan.running, worker), worker) };
	return handedOutItself ? seen : withoutPulls({ ...seen, reported: others(seen.reported, worker) }, worker);
}

/** An added worker was taken out: nothing of it is told. `asks` are the ids of its open questions. */
export function withWorkerTakenOut(plan: CrewPlanSaved, worker: string, asks: ReadonlySet<string>): CrewPlanSaved {
	const { sent, ...rest } = plan;
	// The one on its way went with it, so its `wait` cannot take the next one.
	const sentStays = sent !== undefined && plan.events[0] !== undefined && !sameWorker(plan.events[0].worker, worker);
	return {
		...rest,
		events: plan.events.filter(event => !sameWorker(event.worker, worker)),
		...(sentStays ? { sent } : {}),
		running: others(plan.running, worker), reported: others(plan.reported, worker),
		pulls: withoutPulls(plan, worker).pulls, asked: plan.asked.filter(each => !asks.has(each.id)),
	};
}

/** The plan was cleared. An event on its way goes with the rest, so its `wait` cannot take a newer one with it. */
export const withNewsCleared = ({ sent: _sent, ...plan }: CrewPlanSaved): CrewPlanSaved => ({ ...plan, events: [] });

type QuestionEvent = Extract<CrewEvent, { type: "question" }>;

/** The events without the questions at their head that were answered. */
function stillOpen(events: readonly CrewEvent[], open: readonly CrewQuestion[]): CrewEvent[] {
	const first = events.findIndex(event => event.type !== "question" || open.some(question => question.id === event.questionId));
	return first < 0 ? [] : events.slice(first);
}

/** The oldest open question of a worker the plan handed out that this orchestrator was not given. */
function untold({ workers }: SavedDispatches, { asked, passed }: CrewPlanSaved, open: readonly CrewQuestion[], session: string): QuestionEvent | null {
	for (const question of open) {
		// One left to the person stays theirs, also for the next orchestrator.
		// One given to another session is told again: a repository has one orchestrator, so that one is not it any more.
		if (passed.includes(question.id) || asked.some(each => each.id === question.id && each.session === session)) continue;
		// A racer's (issue 1244) are the person's alone to answer.
		const asker = workers.find(task => task.worktree === question.path);
		const worker = asker === undefined || isRacing(asker) ? undefined : asker.delegated;
		if (worker !== undefined) return { type: "question", worker, questionId: question.id, text: question.text };
	}
	return null;
}

/**
 * A `wait` asks for what is next. `head` is what its reply holds, and stays
 * first until it is received. With no `head`, events nobody can be given were
 * dropped. Null when there is nothing to change. `open` are the repository's
 * open questions, and `pullStates` says that its Timber reads `ready` and `stuck`.
 */
export function withEventGiven(saved: SavedDispatches, { session, id }: { session: string; id: string }, open: readonly CrewQuestion[], pullStates: boolean): { plan: CrewPlanSaved; head: CrewEvent | undefined } | null {
	const plan = saved.crewPlan ?? noCrewPlan();
	const { sent, ...rest } = plan;
	// One event waits for one `wait` at a time. One an ended orchestrator never read holds nothing up.
	if (plan.events.length > 0 && sent !== undefined && sent.id !== id && sent.session === session) return null;
	// A question answered while it waited to be read is not given to another `wait`.
	// An older Timber cannot read `ready` or `stuck`, so they are dropped for it.
	const readable = pullStates ? plan.events : plan.events.filter(event => event.type !== "ready" && event.type !== "stuck");
	const waiting = sent?.id === id ? plan.events : stillOpen(readable, open);
	const question = waiting.length === 0 ? untold(saved, plan, open, session) : null;
	const events = question === null ? waiting : [question];
	const [head] = events;
	if (head === undefined) return events.length === plan.events.length ? null : { plan: { ...rest, events }, head };
	const asked = head.type === "question" ? keptLast(plan.asked.filter(each => each.id !== head.questionId), { id: head.questionId, session }) : plan.asked;
	return { plan: { ...rest, events, asked, sent: { session, id } }, head };
}

/**
 * A `wait` was received once its request is gone from its session's folder,
 * whose requests are `ids`. The same plan when none was.
 */
export function withEventReceived(plan: CrewPlanSaved, session: string, ids: ReadonlySet<string>): CrewPlanSaved {
	const { sent, ...rest } = plan;
	// Another session's folder never holds these ids, and says nothing of them.
	if (sent === undefined || sent.session !== session || ids.has(sent.id)) return plan;
	return { ...rest, events: rest.events.slice(1) };
}

/** A question the orchestrator was given got no answer through it, so a command that runs again is told it again. */
export const withQuestionUntold = (plan: CrewPlanSaved, questionId: string): CrewPlanSaved =>
	({ ...plan, asked: plan.asked.filter(each => each.id !== questionId) });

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

/** What a plan says of a worker's pull request, as it is being worked out. */
interface Told {
	plan: CrewPlanSaved;
	record: CrewPullRecord;
}

function queue({ plan }: Told, { worker, result, pull }: PullFacts, type: PullStanding, text: string, reason?: StuckWhy): CrewPlanSaved {
	return withEvent(plan, {
		type, worker, text, ...(reason === undefined ? {} : { reason }), ...result,
		pullRequest: { number: pull.number, url: pull.url, state: pull.state },
	});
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
	const plan = facts.task.attempt === undefined ? withoutUnread(told.plan, facts.worker, ["finished"]) : told.plan;
	return isNew || plan !== told.plan ? queue({ ...told, plan }, facts, "opened", about(facts.pull, isOpen(facts.pull) ? "is open" : `is ${facts.pull.state}`)) : plan;
}

/** Take back an unread `ready` or `stuck` that no longer holds, so it may be told again. */
function withStaleTaken(told: Told, facts: PullFacts, standing: Standing | null, commit: string): Told {
	const { record } = told;
	let { plan } = told;
	const next = { ...record };
	if (record.ready !== undefined && (standing?.standing !== "ready" || !sameOf(record.ready, commit))) {
		const taken = withoutUnread(plan, facts.worker, ["ready"]);
		if (taken !== plan) delete next.ready;
		plan = taken;
	}
	if (record.stuck !== undefined && record.stuck !== `${standing?.reason}:${commit}`) {
		plan = withoutUnread(plan, facts.worker, ["stuck"]);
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

/** News of its pull request, as a read found it: its record, and what is new for `wait`. */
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
	return { ...told.plan, pulls, running: others(told.plan.running, worker) };
}
