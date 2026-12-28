import { type AgentRuleChoices, whyAgentMayNot } from "./agent-rules";
import {
	CHECK_TRY_LIMIT, type CheckReturn, type CheckReturnView, type CheckSent, LOGGED_LIMIT, PENDING_LIMIT_MILLISECONDS, cardView, checkMessage, commitOf, dropped, failingChecks, failsAfterLastTry, forAgent, isOpen, isStale, queued, recordOf, sameCommit, unsentChecks, withRecord,
} from "./check-return";
import { whyOutsidePlan } from "./crew-outside-plan";
import type { SavedDispatches } from "./dispatch-queue";
import { type DispatchClock, SYSTEM_CLOCK } from "./dispatch-runner";
import { FOLLOW_UP_WAITS, type FollowUp, type FollowUpAnswer, type FollowUpSession, type FollowUpTarget, hasResetWait } from "./follow-up";
import { followUpsOf, queueFollowUp, removeOneFirst, whyNoRoom, withoutFollowUps } from "./follow-up-queue";
import type { KnownPullsRead } from "./known-pulls";
import type { CheckRun, PullRequest } from "./pull-requests";
import { loopOf } from "./review-loop";
import { takenOverBy } from "./worker-limit";

/**
 * When a failing check is sent back to its worker (issue 1246): from each
 * read of a repository's pull requests, by itself inside an approved plan, or
 * on a press of the card's button. A part of the follow-up runner
 * (./follow-up-runner.ts), which types the message, so it is never typed into
 * a question and goes once.
 *
 * A message the app queued is typed only after a read of the pull requests
 * that began since the worker last became ready and is at most a minute old,
 * so a check the worker fixed meanwhile is not sent. While something may
 * still change that the app would act on, it asks for a read every 90
 * seconds, also with the window hidden; with background fetching off it asks
 * for none.
 */

/** How old a read may be for a queued message to be typed on it. */
const FRESH_MILLISECONDS = 60_000;
/** How often the pull requests are read while something waits for them. */
export const CHECK_READ_MILLISECONDS = 90_000;
/** The least time between two reads asked for: a Bitbucket repository is not read more often. */
const ASK_MILLISECONDS = 60_000;
/** How long after a new head commit its first check is waited for. */
const NO_CHECKS_MILLISECONDS = 10 * 60_000;
/** How long after a new head commit a check that does not end is waited for. */
const RUNNING_CHECKS_MILLISECONDS = 3 * 60 * 60_000;

/** What failing checks need beside what follow-ups do. */
export interface CheckReturnParts {
	/** The last known pull requests (./known-pulls.ts). */
	pulls: KnownPullsRead;
	/** The end of a failing check's log, or null when there is none to read. */
	checkLog(repository: string, url: string): Promise<string | null>;
	/** Ask for the repository's pull requests to be read again. */
	readAgain(repository: string): void;
	/** Whether background fetching is on. */
	backgroundFetches(): Promise<boolean>;
	/** Tell the person a pull request still fails after the last try. */
	tellStuck(repository: string, worktree: string, pull: number): void;
	/** The system's by default; tests stand in. */
	clock?: DispatchClock;
}

/** What the follow-up runner lends it. */
export interface CheckReturnHost {
	parts: CheckReturnParts;
	read(repository: string): Promise<SavedDispatches>;
	change(repository: string, next: (saved: SavedDispatches) => SavedDispatches): Promise<void>;
	includes(repository: string): Promise<boolean>;
	sessions(worktree: string): FollowUpSession[];
	rules(): Promise<AgentRuleChoices>;
	/** Why nothing is typed at all, or null. */
	whyNothingGoes(): Promise<string | null>;
	newId(): string;
	/** The session a message written on a card is for. */
	writtenTo(sessions: readonly FollowUpSession[], shown: string | null): FollowUpTarget | undefined;
	/** One change at a time per repository. */
	turn<Value>(repository: string, run: () => Promise<Value>): Promise<Value>;
	/** What is held of a repository, dropped with it. */
	memory(repository: string): CheckMemory;
	/** Type what can go, then tell. `pressed` is the id of a message the person asked for just now. */
	lookNow(repository: string, pressed?: string): Promise<void>;
}

interface Waiting {
	repository: string;
	worktree: string;
	pull: PullRequest;
	record: CheckReturn;
}

const refused = (message: string): FollowUpAnswer => ({ outcome: "refused", message });
const recordsOf = (saved: SavedDispatches) => saved.checkReturns ?? [];
/** The message about a worktree's checks that waits, also one the person edited. */
const waitingFor = (saved: SavedDispatches, worktree: string) => followUpsOf(saved).find(entry => entry.worktree === worktree && entry.check !== undefined);
/** One whose text may be in the agent's input already, which is never dropped. */
const mayBeTyped = (entry: FollowUp) => entry.problem !== undefined || entry.sending === true;

/** What this run holds of one repository's failing checks. */
export function checkMemory() {
	const memory = {
		/** When each worker last became ready, by its worktree. */
		readyAt: new Map<string, number>(),
		/** When a failure, and a head commit, were first seen, by worktree and commit. */
		failedSince: new Map<string, number>(),
		headSince: new Map<string, number>(),
		/** When a read was last asked for. */
		askedAt: -Infinity,
		/** Calls off the timer that asks for the next read. */
		off: undefined as (() => void) | undefined,
		/** The repository was removed: work still running sets no timer. */
		discarded: false,
		discard() {
			memory.discarded = true;
			memory.off?.();
		},
	};
	return memory;
}

export type CheckMemory = ReturnType<typeof checkMemory>;

export function createCheckReturns(host: CheckReturnHost) {
	const { parts } = host;
	const clock = parts.clock ?? SYSTEM_CLOCK;
	/** The workers whose logs are being read. */
	const reading = new Set<string>();
	let background = true;

	const keyOf = (worktree: string, commit: string) => `${worktree}\0${commit}`;

	/**
	 * A worktree's pull request as last read: null with none, undefined where
	 * it is not known. One kept past a failed lookup counts as not known here:
	 * nothing is typed, queued, or dropped on checks that may have moved on.
	 */
	function pullOf(repository: string, worktree: string): PullRequest | null | undefined {
		const { pull, failed } = parts.pulls.of(repository, worktree);
		return failed === null ? pull : undefined;
	}

	/** What counts as sent to the agent that has the worker now. */
	const sentFor = (saved: SavedDispatches, worktree: string, pull: number) => forAgent(recordOf(recordsOf(saved), worktree, pull), takenOverBy(saved.switches, worktree));

	/** The session the app may send to by itself: the plan's agent, running, inside the approved unpaused plan, where its provider allows it. */
	function automaticSession(saved: SavedDispatches, choices: AgentRuleChoices, worktree: string): FollowUpSession | null {
		if (saved.crewPlan?.paused === true) return null;
		// Judged by the plan's own check, which knows who took over at a limit (issue 1247) and a race's winner, whose session has no name (issue 1244).
		const session = host.sessions(worktree).find(each => whyOutsidePlan(saved, worktree, each.name ?? "") === null);
		if (session === undefined) return null;
		return whyAgentMayNot({ agent: session.agent, name: session.name ?? "this agent", act: "follow-up", by: "app", inApprovedPlan: true }, choices) === null ? session : null;
	}

	/** Why the message about these checks cannot be typed on what was last read, or null. */
	function gate(repository: string, entry: FollowUp): string | null {
		const { worktree } = entry;
		const readAt = parts.pulls.readAt(repository);
		const pull = pullOf(repository, worktree);
		// The worker limit's own read may show it stale before any read here dropped it.
		const stale = entry.check !== undefined && !mayBeTyped(entry) && (pull === null || pull !== undefined && isStale(entry.check, pull));
		const fresh = readAt !== undefined && readAt >= (host.memory(repository).readyAt.get(worktree) ?? 0) && clock.now() - readAt <= FRESH_MILLISECONDS && pull !== undefined && !stale;
		return fresh ? null : FOLLOW_UP_WAITS[background ? "unread" : "unreadOff"];
	}

	function views(repository: string, saved: SavedDispatches, choices: AgentRuleChoices): CheckReturnView[] {
		return parts.pulls.found(repository).flatMap(([worktree]) => {
			const pull = pullOf(repository, worktree);
			if (!pull || worktree === repository) return [];
			const record = sentFor(saved, worktree, pull.number);
			const fresh = pull.headCommit !== undefined && commitOf(record, pull.headCommit) === undefined;
			const view = cardView({
				worktree, pull, record,
				waiting: waitingFor(saved, worktree) !== undefined,
				automatic: fresh && automaticSession(saved, choices, worktree) !== null,
			});
			return view === null ? [] : [view];
		});
	}

	/** Drop the waiting messages whose checks no longer fail. */
	async function cancel(repository: string): Promise<void> {
		const saved = await host.read(repository);
		const stale = followUpsOf(saved).filter(entry => {
			if (entry.from !== "checks" || entry.check === undefined || mayBeTyped(entry)) return false;
			const pull = pullOf(repository, entry.worktree);
			return pull !== undefined && (pull === null || isStale(entry.check, pull));
		});
		if (stale.length === 0) return;
		await host.change(repository, current => stale.reduce((next, { id, worktree, check }) => {
			const record = recordsOf(next).find(each => each.worktree === worktree && each.pull === check!.pull);
			return {
				...withoutFollowUps(next, each => each.id === id),
				...(record === undefined ? {} : { checkReturns: withRecord(recordsOf(next), dropped(record, check!.commit)) }),
			};
		}, current));
	}

	/** The pull requests that fail on a new commit after the last try, each told of once. */
	async function tellStuck(repository: string): Promise<void> {
		const saved = await host.read(repository);
		const stuck = recordsOf(saved).filter(record => {
			if (record.told === true || record.tries < CHECK_TRY_LIMIT) return false;
			const pull = pullOf(repository, record.worktree);
			return pull?.number === record.pull && failsAfterLastTry(sentFor(saved, record.worktree, record.pull), pull, false);
		});
		if (stuck.length === 0) return;
		// Saved first, so a restart does not tell of it again.
		await host.change(repository, current => ({ ...current, checkReturns: recordsOf(current).map(record => stuck.some(each => each.worktree === record.worktree) ? { ...record, told: true as const } : record) }));
		for (const { worktree, pull } of stuck) parts.tellStuck(repository, worktree, pull);
	}

	const loggedRuns = async (repository: string, runs: readonly CheckRun[]) => Promise.all(runs.map(async (run, index) => ({
		run, log: index < LOGGED_LIMIT && run.url !== null ? await parts.checkLog(repository, run.url).catch(() => null) : null,
	})));

	/** Why a message about a worker's failing checks cannot be queued now, or null. */
	function whyNotQueued(saved: SavedDispatches, pull: PullRequest | null | undefined, worktree: string): string | null {
		if (pull === undefined) return "Its pull request is not read yet. Press Fetch now.";
		if (pull === null || !isOpen(pull)) return "It has no open pull request.";
		if (pull.headCommit === undefined) return "Timber did not say which commit failed, so nothing was sent.";
		const record = sentFor(saved, worktree, pull.number);
		if (unsentChecks(record, pull).length === 0) return "No check fails that was not sent for this commit.";
		if (record.tries >= CHECK_TRY_LIMIT) return `Sent ${CHECK_TRY_LIMIT} times already.`;
		if (waitingFor(saved, worktree) !== undefined) return "A message about these checks waits already.";
		const full = whyNoRoom(saved, { worktree, from: "checks" });
		return full === null ? null : removeOneFirst(full);
	}

	/**
	 * Read the logs, then queue the message with what still holds. `still`
	 * answers why not, judged again after the logs. The logs are read outside
	 * the repository's turn, which Timber may hold up for seconds.
	 */
	async function queue(repository: string, worktree: string, still: (saved: SavedDispatches, pull: PullRequest) => string | null, entryOf: (saved: SavedDispatches) => Pick<FollowUp, "approved" | "target">, press: boolean): Promise<FollowUpAnswer> {
		const before = await host.read(repository);
		const pull = pullOf(repository, worktree);
		const why = whyNotQueued(before, pull, worktree) ?? still(before, pull!);
		if (why !== null) return refused(why);
		if (reading.has(worktree)) return refused("Timber is reading the logs already.");
		reading.add(worktree);
		try {
			const commit = pull!.headCommit!;
			const logged = await loggedRuns(repository, unsentChecks(sentFor(before, worktree, pull!.number), pull!));
			return await host.turn(repository, async () => {
				const saved = await host.read(repository);
				const now = pullOf(repository, worktree);
				const late = whyNotQueued(saved, now, worktree) ?? still(saved, now!);
				if (late !== null) return refused(late);
				const record = sentFor(saved, worktree, now!.number);
				const failing = new Set(unsentChecks(record, now!).map(run => run.name));
				const checks = logged.filter(({ run }) => failing.has(run.name));
				if (!sameCommit(now!.headCommit!, commit) || checks.length === 0) return refused("The checks changed meanwhile. Nothing was sent.");
				const check: CheckSent = { pull: now!.number, commit: now!.headCommit!, names: checks.map(({ run }) => run.name) };
				const entry: FollowUp = { id: host.newId(), worktree, from: "checks", text: checkMessage(now!.number, checks), check, ...entryOf(saved) };
				const full = await queueFollowUp(host, repository, entry, current => ({
					...current,
					checkReturns: withRecord(recordsOf(current), queued(sentFor(current, worktree, check.pull), check.commit)),
				}));
				// The review loop, which the limit does not stop, may have filled it since it was judged.
				if (full !== null) return refused(removeOneFirst(full));
				await host.lookNow(repository, press ? entry.id : undefined);
				return { outcome: "done" } as const;
			});
		} finally {
			reading.delete(worktree);
		}
	}

	/** A worker the app may act for by itself, with its open pull request, on a commit nothing was queued for. */
	function candidates(repository: string, saved: SavedDispatches, choices: AgentRuleChoices): Waiting[] {
		// The worker limit's own read tells nobody, so what it saw is noted here.
		note(repository);
		return saved.workers.flatMap(({ worktree, delegated }) => {
			const pull = pullOf(repository, worktree);
			if (delegated === undefined || !pull || !isOpen(pull) || pull.headCommit === undefined || automaticSession(saved, choices, worktree) === null) return [];
			const record = sentFor(saved, worktree, pull.number);
			if (record.tries >= CHECK_TRY_LIMIT || commitOf(record, pull.headCommit) !== undefined || waitingFor(saved, worktree) !== undefined) return [];
			return [{ repository, worktree, pull, record }];
		});
	}

	/** Whether a failure is to be sent now: no check still runs, or it has waited long enough for them. */
	function due({ repository, worktree, pull }: Waiting): boolean {
		if (failingChecks(pull).length === 0) return false;
		return pull.checks.pending === 0 || clock.now() - (host.memory(repository).failedSince.get(keyOf(worktree, pull.headCommit!)) ?? clock.now()) >= PENDING_LIMIT_MILLISECONDS;
	}

	/** Send by itself what is due, inside the approved plan. */
	async function automatic(repository: string): Promise<void> {
		if (await host.whyNothingGoes() !== null) return;
		const [saved, choices] = await Promise.all([host.read(repository), host.rules()]);
		await Promise.all(candidates(repository, saved, choices).filter(due).map(({ worktree }) => queue(
			repository, worktree,
			(current, pull) => automaticSession(current, choices, worktree) !== null && commitOf(sentFor(current, worktree, pull.number), pull.headCommit!) === undefined ? null : "It is not sent by itself.",
			current => {
				const session = automaticSession(current, choices, worktree);
				return session === null ? {} : { target: host.writtenTo(host.sessions(worktree), session.id)! };
			},
			false,
		)));
	}

	function ask(repository: string): void {
		const memory = host.memory(repository);
		if (clock.now() - memory.askedAt < ASK_MILLISECONDS) return;
		memory.askedAt = clock.now();
		parts.readAgain(repository);
	}

	/** Whether checks of a candidate may still end, or appear. */
	function stillComing({ repository, worktree, pull }: Waiting): boolean {
		const age = clock.now() - (host.memory(repository).headSince.get(keyOf(worktree, pull.headCommit!)) ?? 0);
		return pull.checks.pending > 0 ? age < RUNNING_CHECKS_MILLISECONDS : pull.checks.summary === "none" && age < NO_CHECKS_MILLISECONDS;
	}

	/** Ask for a read where a queued message needs one now, and set the timer while something is waited for. */
	async function schedule(repository: string): Promise<void> {
		// Taken first, so a removal during any of the reads below is seen.
		const memory = host.memory(repository);
		if (!await host.includes(repository)) return;
		background = await parts.backgroundFetches();
		if (!background || await host.whyNothingGoes() !== null) return;
		const [saved, choices] = await Promise.all([host.read(repository), host.rules()]);
		const waiting = followUpsOf(saved).filter(entry => entry.from === "checks" && entry.held !== true && !mayBeTyped(entry) && !hasResetWait(followUpsOf(saved), entry.worktree) && loopOf(saved, entry.worktree)?.state.kind !== "reviewing" && host.sessions(entry.worktree).length > 0);
		if (memory.discarded) return;
		if (waiting.some(entry => gate(repository, entry) !== null)) ask(repository);
		if (memory.off !== undefined || (waiting.length === 0 && !candidates(repository, saved, choices).some(stillComing))) return;
		memory.off = clock.later(CHECK_READ_MILLISECONDS, () => {
			memory.off = undefined;
			ask(repository);
			void schedule(repository).catch(() => {});
		});
	}

	/** What was seen of a worktree's earlier commits is not needed again. */
	function forgetEarlier({ headSince, failedSince }: CheckMemory, worktree: string, kept: string): void {
		const prefix = keyOf(worktree, "");
		for (const seen of [headSince, failedSince]) {
			for (const key of seen.keys()) if (key !== kept && key.startsWith(prefix)) seen.delete(key);
		}
	}

	/** Note when each failure and head commit were first seen. */
	function note(repository: string): void {
		const memory = host.memory(repository);
		const { headSince, failedSince } = memory;
		for (const [worktree, pull] of parts.pulls.found(repository)) {
			if (pull.headCommit === undefined) continue;
			const key = keyOf(worktree, pull.headCommit);
			forgetEarlier(memory, worktree, key);
			if (!headSince.has(key)) headSince.set(key, clock.now());
			if (failingChecks(pull).length > 0 && !failedSince.has(key)) failedSince.set(key, clock.now());
		}
	}

	/** A read of the repository's pull requests was taken. */
	async function heard(repository: string): Promise<void> {
		if (!await host.includes(repository)) return;
		note(repository);
		background = await parts.backgroundFetches();
		await host.turn(repository, async () => {
			if (await host.whyNothingGoes() === null) {
				await cancel(repository);
				await tellStuck(repository);
			}
			await host.lookNow(repository);
		});
		await again(repository);
	}

	/** Send what is due and wait for what is not, as after an approval or a Pause. */
	async function again(repository: string): Promise<void> {
		if (parts.pulls.readAt(repository) === undefined) return;
		await automatic(repository);
		await schedule(repository);
	}

	/** The card's button: send the checks that fail now and were not sent for this commit. */
	const press = (repository: string, worktree: string, session: string | null) => queue(
		repository, worktree,
		// The primary checkout is the orchestrator's, never a worker.
		() => worktree === repository ? "That is not a worker's worktree." : null,
		() => {
			const target = host.writtenTo(host.sessions(worktree), session);
			return { approved: true, ...(target === undefined ? {} : { target }) };
		},
		true,
	);

	return {
		automaticSession,
		views,
		gate,
		heard,
		again,
		schedule,
		press,
		/** A worker's agent ended a turn, or was found ready: only a read that begins from now is typed on. */
		ready(repository: string, worktree: string) {
			host.memory(repository).readyAt.set(worktree, clock.now());
		},
		hasRead: (repository: string) => parts.pulls.readAt(repository) !== undefined,
	};
}
