/**
 * What the app watches of a crew run for notifications (issue 1514): which
 * workers are muted while their orchestrator leads, and what waits on the
 * person (./crew-notices.ts words it). Built by ./orchestration-wiring.ts for
 * both engines, over its own parts.
 */
import type { CrewQuestion } from "./crew";
import { mergesOf, mergesPlan, plannedWorkers } from "./crew-merge";
import type { CrewNoticeItem } from "./crew-notices";
import { workerOfTask } from "./crew-outside-plan";
import type { DispatchClock } from "./dispatch-runner";
import type { SavedDispatches } from "./dispatch-queue";
import type { DispatchedWorker } from "./dispatch";
import type { KnownPullsRead } from "./known-pulls";
import type { Preferences } from "./preferences";
import { allStopped, isRacing } from "./race-attempt";
import { describeTaskCount, shownStatus, stillWorking } from "./session-status";
import { type Muting, folderName } from "./status-notices";
import type { TerminalSession } from "./terminal";

/** How long a worker stays stopped with no pull request before the person is told. */
export const STOPPED_WORKER_MILLISECONDS = 5 * 60_000;
/** How long a worker's question waits for an idle orchestrator to wake to it, before the person is told. */
export const QUESTION_HOLD_MILLISECONDS = 10_000;

/** Whether a question is the person's: at once, only while no orchestrator is at work on it, or not. */
export type PersonsQuestion = "now" | "unled" | null;

export interface CrewWatchParts {
	/** The repositories in the app's list, by path. */
	repositories(): Promise<readonly string[]>;
	saved: { read(repository: string): Promise<SavedDispatches> };
	preferences(): Promise<Preferences>;
	/** The sessions there are now. */
	sessions(): readonly TerminalSession[];
	/** Whether the sessions the host kept were taken over, at launch. */
	sessionsKnown(): boolean;
	/** Whether this copy may act: the sessions are known and stay, and no other copy has the queue. */
	ready(): boolean;
	/** Whether an orchestrator leads the repository, or one is being switched for another. */
	leads(repository: string): boolean;
	/** Whether an agent sleeps in the worktree. */
	asleep(repository: string, worktree: string): Promise<boolean>;
	/** Whether the app still holds a session. */
	has(session: string): boolean;
	questions(): readonly CrewQuestion[];
	personsQuestion(question: CrewQuestion): Promise<PersonsQuestion>;
	pulls: KnownPullsRead;
	readPullRequests(repository: string): Promise<unknown>;
	/** Everything that waits on the person now, in every repository. Told after each look, so also when only the muted set changed. */
	tell(items: CrewNoticeItem[]): void;
	clock: DispatchClock;
}

export interface CrewWatch extends Muting {
	/** Look again: something this goes by changed. Looks run one at a time. */
	look(): Promise<void>;
	/** The preferences were saved. */
	saved(preferences: Preferences): void;
	/** Whether a look has been made since the sessions were known, so what waits is known. */
	looked(): boolean;
}

/** Whether an agent's session has nothing more to do by itself. An error is told of already. */
function isStopped(session: TerminalSession): boolean {
	const { kind } = shownStatus(session);
	if (kind === "done" || kind === "idle") return !stillWorking(session);
	return kind === "stopped" || kind === "crashed";
}

/** The agent sessions of a worktree, and the shells their ended agents left. Reviewers are not its worker's. */
const agentsOf = (sessions: readonly TerminalSession[], worktree: string) =>
	sessions.filter(session => session.path === worktree && session.reviewer !== true && (session.kind === "agent" || session.endedAgent !== undefined));

const item = (kind: CrewNoticeItem["kind"], repository: string, key: string, text: string, who = ""): CrewNoticeItem => ({ kind, repository, key, who, text });

/** What a repository's plan card waits on. */
function planItems(repository: string, { crewPlan }: SavedDispatches, has: (session: string) => boolean): CrewNoticeItem[] {
	if (crewPlan === undefined) return [];
	const { proposed, asks, adds = [] } = crewPlan;
	return [
		// A plan whose session is gone takes no decision.
		...proposed !== undefined && has(proposed.session) ? [item("plan", repository, proposed.id, proposed.goal || describeTaskCount(proposed.rows.length))] : [],
		...asks.map(ask => item("delegate", repository, ask.id, `${ask.worker}: ${ask.reason}`)),
		...adds.map(add => item("add", repository, add.id, `${add.from} asks for ${add.worker}.`)),
	];
}

/** The pull requests the plan would merge that need the person (issue 1554), one item for each reason. */
const mergeItems = (repository: string, saved: SavedDispatches): CrewNoticeItem[] => {
	if (!mergesPlan(saved) || saved.crewPlan?.paused === true) return [];
	const planned = new Set(plannedWorkers(saved).map(each => each.task.worktree));
	return mergesOf(saved).pulls.flatMap(({ worktree, worker, waits, merged }) =>
		planned.has(worktree) && merged !== true && waits?.person === true ? [item("merge", repository, `${worktree} ${waits.why}`, waits.why, worker)] : []);
};

/** The orchestrator's messages that wait for Send or Remove. */
const messageItems = (repository: string, { followUps = [] }: SavedDispatches): CrewNoticeItem[] => followUps.flatMap(entry =>
	entry.from === "orchestrator" && entry.ask !== undefined && entry.approved !== true ? [item("follow-up", repository, entry.id, `${folderName(entry.worktree)}: ${entry.ask.why}`)] : []);

/** The races whose every attempt stopped with none kept, one item each. */
function raceItems(repository: string, workers: readonly DispatchedWorker[]): CrewNoticeItem[] {
	const attempts = workers.filter(task => task.delegated !== undefined && task.attempt !== undefined);
	const races = new Map(attempts.map(task => [task.attempt!.arena, task.delegated!]));
	return [...races].flatMap(([arena, worker]) => {
		const racers = attempts.filter(task => task.attempt!.arena === arena);
		return racers.every(isRacing) && allStopped(racers) ? [item("race", repository, arena, "Every racer stopped.", worker)] : [];
	});
}

export function createCrewWatch(parts: CrewWatchParts): CrewWatch {
	const { clock } = parts;
	/** The worktrees of the handed out workers, as last read, by repository. */
	let handedOut = new Map<string, Set<string>>();
	let preferences: Pick<Preferences, "showOrchestration" | "muteWorkerNotifications"> | null = null;
	let looked = false;
	/** Since when each worker has been stopped. */
	const stopped = new Map<string, number>();
	/** When each repository's pull requests were last asked for. */
	const askedPulls = new Map<string, number>();
	/** The questions told of, which stay while they are open, and since when each held one has waited. */
	const asked = new Set<string>();
	const heldSince = new Map<string, number>();
	/** The next time something comes due, and what calls its timer off. */
	let wake: number | null = null;
	let cancel: (() => void) | null = null;
	let running: Promise<void> | null = null;
	let again = false;

	const due = (at: number) => {
		wake = wake === null ? at : Math.min(wake, at);
	};

	/** Whether an open question is the person's to be told of now. Told once, it stays theirs. */
	async function toldOfQuestion(question: CrewQuestion): Promise<boolean> {
		if (asked.has(question.id)) return true;
		const whose = await parts.personsQuestion(question);
		if (whose === null) heldSince.delete(question.id);
		if (whose === null || (whose === "unled" && !waitedOut(question.id))) return false;
		asked.add(question.id);
		return true;
	}

	/** Whether a question no orchestrator is at work on has waited long enough for one to wake to it. */
	function waitedOut(id: string): boolean {
		const since = heldSince.get(id) ?? clock.now();
		heldSince.set(id, since);
		const over = since + QUESTION_HOLD_MILLISECONDS;
		if (clock.now() >= over) return true;
		due(over);
		return false;
	}

	async function questionItems(repository: string, open: readonly CrewQuestion[]): Promise<CrewNoticeItem[]> {
		const items: CrewNoticeItem[] = [];
		for (const question of open) {
			if (question.repository !== repository || !await toldOfQuestion(question)) continue;
			items.push(item("question", repository, question.id, question.text, `${question.name} in ${folderName(question.path)}`));
		}
		return items;
	}

	/** Forget the questions that were answered or are gone. */
	function forgetClosed(open: readonly CrewQuestion[]): void {
		for (const id of [...asked, ...heldSince.keys()]) {
			if (open.some(question => question.id === id)) continue;
			asked.delete(id);
			heldSince.delete(id);
		}
	}

	/** Whether a handed out worker has stopped with nothing of its own left to say or send. */
	async function stoppedNow(repository: string, task: DispatchedWorker, saved: SavedDispatches, open: readonly CrewQuestion[]): Promise<boolean> {
		if (task.delegated === undefined || isRacing(task)) return false;
		const { worktree } = task;
		if ((saved.followUps ?? []).some(entry => entry.worktree === worktree) || open.some(question => question.path === worktree)) return false;
		const agents = agentsOf(parts.sessions(), worktree);
		// One the person has seen is known to them already.
		if (agents.length > 0) return agents.every(session => isStopped(session) && session.seen === undefined);
		// One that was put to sleep after it stopped stays so; one the person closed does not.
		return stopped.has(worktree) && await parts.asleep(repository, worktree);
	}

	/** Ask for a repository's pull requests, no sooner than 5 minutes after the last time, as a failed read would be asked again. */
	function askPulls(repository: string): void {
		const asked = askedPulls.get(repository);
		if (asked === undefined || clock.now() >= asked + STOPPED_WORKER_MILLISECONDS) {
			askedPulls.set(repository, clock.now());
			void parts.readPullRequests(repository).catch(() => {});
		}
		due(askedPulls.get(repository)! + STOPPED_WORKER_MILLISECONDS);
	}

	/**
	 * Whether a worker stopped since `at` has no pull request. No read may come
	 * by itself, as with the window hidden, so one is asked for while that is
	 * not known from a read since the stop.
	 */
	function withoutPull(repository: string, worktree: string, at: number): boolean {
		const { pull, failed } = parts.pulls.of(repository, worktree);
		const read = (parts.pulls.readAt(repository) ?? -Infinity) >= at;
		if (read && failed === null && pull !== undefined) return pull === null;
		// None can ever be looked up there, so there is nothing to ask again.
		if (!read || failed !== "not-github") askPulls(repository);
		return false;
	}

	async function stoppedItem(repository: string, task: DispatchedWorker, saved: SavedDispatches, open: readonly CrewQuestion[]): Promise<CrewNoticeItem[]> {
		const { worktree } = task;
		if (!await stoppedNow(repository, task, saved, open)) {
			stopped.delete(worktree);
			return [];
		}
		const at = stopped.get(worktree) ?? clock.now();
		stopped.set(worktree, at);
		const ready = at + STOPPED_WORKER_MILLISECONDS;
		if (clock.now() < ready) due(ready);
		if (clock.now() < ready || !withoutPull(repository, worktree, at)) return [];
		const name = folderName(worktree);
		return [item("stopped", repository, `${worktree}@${at}`, `${name} has been stopped for 5 minutes.`, workerOfTask(task) ?? name)];
	}

	async function itemsOf(repository: string, saved: SavedDispatches, open: readonly CrewQuestion[]): Promise<CrewNoticeItem[]> {
		const items = [...planItems(repository, saved, parts.has), ...messageItems(repository, saved), ...mergeItems(repository, saved), ...raceItems(repository, saved.workers), ...await questionItems(repository, open)];
		for (const task of saved.workers) items.push(...await stoppedItem(repository, task, saved, open));
		return items;
	}

	/** What waits in every repository, noting each one's handed out workers. */
	async function survey(ready: boolean): Promise<{ items: CrewNoticeItem[]; workers: Map<string, Set<string>>; worktrees: Set<string> }> {
		const items: CrewNoticeItem[] = [];
		const workers = new Map<string, Set<string>>();
		const worktrees = new Set<string>();
		const open = parts.questions();
		forgetClosed(open);
		for (const repository of await parts.repositories()) {
			const saved = await parts.saved.read(repository);
			workers.set(repository, new Set(saved.workers.flatMap(task => task.delegated === undefined ? [] : [task.worktree])));
			for (const task of saved.workers) worktrees.add(task.worktree);
			if (ready) items.push(...await itemsOf(repository, saved, open));
		}
		return { items, workers, worktrees };
	}

	async function pass(): Promise<void> {
		const { showOrchestration, muteWorkerNotifications } = await parts.preferences();
		preferences = { showOrchestration, muteWorkerNotifications };
		const ready = parts.ready();
		// Asked now: sessions that become known during the look were not listed by it.
		const known = parts.sessionsKnown();
		wake = null;
		const found = showOrchestration ? await survey(ready) : { items: [], workers: new Map<string, Set<string>>(), worktrees: new Set<string>() };
		handedOut = found.workers;
		for (const worktree of [...stopped.keys()]) if (!found.worktrees.has(worktree)) stopped.delete(worktree);
		cancel?.();
		cancel = wake === null ? null : clock.later(Math.max(0, wake - clock.now()), () => void look());
		// A copy that may not act has nothing waiting, and knows as much once its sessions are known.
		looked ||= known;
		parts.tell(found.items);
	}

	function look(): Promise<void> {
		again = true;
		running ??= (async () => {
			while (again) {
				again = false;
				// What could not be read is read again at the next change.
				await pass().catch(() => {});
			}
			running = null;
		})();
		return running;
	}

	const muted = () => preferences !== null && preferences.showOrchestration && preferences.muteWorkerNotifications;

	return {
		look,
		saved({ showOrchestration, muteWorkerNotifications }) {
			preferences = { showOrchestration, muteWorkerNotifications };
			void look();
		},
		looked: () => looked,
		mutes(session, state) {
			if (!muted() || (state !== "done" && state !== "crashed") || session.reviewer === true) return false;
			// A shell an agent left reports for whatever runs in it, which is not the worker's: only the agent's crash is.
			const worker = session.kind === "agent" || (state === "crashed" && session.endedAgent !== undefined);
			return worker && handedOut.get(session.repository)?.has(session.path) === true && parts.leads(session.repository);
		},
		// With muting turned off nothing is summarized: what was muted is forgotten.
		leads: repository => !muted() || parts.leads(repository),
	};
}
