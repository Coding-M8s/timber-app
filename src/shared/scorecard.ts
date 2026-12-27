import { type DispatchedWorker, type TaskRef, readIssueRef, taskKey, taskRef, isFix } from "./dispatch";
import type { SavedDispatches } from "./dispatch-queue";
import type { FirstChecks, PullRequestHistory } from "./pull-request-history";
import type { PullRequest } from "./pull-requests";
import { fixBranchProblem } from "./quick-fix";
import { isRacing } from "./race-attempt";
import { isFields } from "./timber-record";

/**
 * The scorecard (issue 1248): one entry for each pull request of a
 * dispatched worker, saying which agent, model, and effort level made it,
 * and what became of it. Pure: the entries as they change and as the
 * settings file keeps them. The work is ./scorecard-runner.ts, and the
 * counting is src/mainview/scorecard-format.ts.
 *
 * An entry is made when the pull request is first seen, so a worktree removed
 * before the app saw the merge is still counted. Its dates and first checks
 * come only from `timber __app-pr history`: what is not known is left out,
 * never written as zero. It stays on this computer.
 */
export interface ScorecardEntry {
	/** The pull request's address, which tells entries apart. */
	url: string;
	number: number;
	branch: string;
	/** The worker's worktree, and when it was dispatched (left out for one dispatched before that was kept). */
	worktree: string;
	since?: string;
	/** A pull request opened before this is not a worker's: when the first worker it was seen with was dispatched. */
	after?: string;
	task: TaskRef;
	/** The saved agent that had it last, or null for the workflow's own. */
	agent: string | null;
	workflow: string | null;
	/** The model and effort level it ran with, left out for the agent's own. */
	model?: string;
	effort?: string;
	/** The worker's agent, model, and effort as chosen, so a change is seen without reading its command again. */
	picked: string;
	/** Set when more than one agent worked on the task. */
	several?: "switched" | "raced";
	/** Review loop rounds, left out where the loop did none. */
	rounds?: number;
	/** `skipped` is not counted again: cleared by the person, or opened before the worker was dispatched. */
	state: "open" | "merged" | "closed" | "skipped";
	/** When the app saw it merge, having seen it open before. */
	seen?: string;
	opened?: string;
	merged?: string;
	firstChecks?: FirstChecks;
	/** Its history is read and will not change. */
	final?: true;
	/** Skipped because the person cleared the record, so it was its worker's own. */
	cleared?: true;
}

/** The scorecard of a repository as the window reads it. */
export interface ScorecardRecord {
	repository: string;
	/** The merged pull requests. */
	entries: ScorecardEntry[];
	/** How many of them still have no dates or first checks. */
	unread: number;
	/** Why, when Timber could not say. */
	problem?: string;
}

export type ClearScorecardAnswer = { outcome: "cleared" } | { outcome: "refused"; message: string };

/** The most entries kept for one repository. The oldest counted ones go first; a worker's skipped one stays while the worker does. */
export const SCORECARD_LIMIT = 500;

/** How far this computer's clock may be ahead of the host's. */
const CLOCK_SKEW_MILLISECONDS = 5 * 60_000;

/** The entries with one in place of the one with its address, or added. */
function withEntry(entries: readonly ScorecardEntry[], next: ScorecardEntry): ScorecardEntry[] {
	const at = entries.findIndex(entry => entry.url === next.url);
	if (at >= 0) return entries.map((entry, index) => index === at ? next : entry);
	const all = [...entries, next];
	const over = all.length - SCORECARD_LIMIT;
	if (over <= 0) return all;
	const evicted = new Set(all.filter(entry => entry.state !== "skipped").slice(0, over));
	return all.filter(entry => !evicted.has(entry));
}

/** What a worker was to run with, as one text. */
export const pickedOf = ({ agent, model, effort }: Pick<DispatchedWorker, "agent" | "model" | "effort">) => JSON.stringify([agent, model ?? null, effort ?? null]);

const sameWorker = (entry: ScorecardEntry, worker: DispatchedWorker) =>
	entry.worktree === worker.worktree && entry.since === worker.since && taskKey(entry.task) === taskKey(worker);

type WorkerRecords = Pick<SavedDispatches, "workers" | "reviews" | "switches">;

/** Whether an entry of the worker was one of its own finished pull requests. One opened before its dispatch never was. */
const usedRounds = ({ state, cleared }: ScorecardEntry) => state === "merged" || state === "closed" || cleared === true;

/**
 * The entry with its worker's review rounds and whether more than one agent
 * worked on it, as they are saved now. Only its own worker's: a later one of
 * the same worktree says nothing about it. Rounds are kept per worktree, so a
 * second pull request of one worker has none of its own, and the first one is
 * left as it was once there is a second.
 */
function withWorkerFacts(entry: ScorecardEntry, { workers, reviews, switches }: WorkerRecords, entries: readonly ScorecardEntry[]): ScorecardEntry {
	const worker = workers.find(each => sameWorker(entry, each));
	if (worker === undefined) return entry;
	const at = entries.findIndex(each => each.url === entry.url);
	const later = at >= 0 && entries.slice(at + 1).some(each => (each.state === "open" || usedRounds(each)) && sameWorker(each, worker));
	if (later) return entry;
	const rounds = reviews?.find(record => record.worktree === entry.worktree)?.rounds ?? 0;
	const earlier = entries.slice(0, Math.max(at, 0)).some(each => usedRounds(each) && sameWorker(each, worker));
	const switched = (switches?.find(record => record.worktree === entry.worktree)?.history.length ?? 0) > 1;
	const several = worker.attempt !== undefined ? "raced" : switched ? "switched" : entry.several;
	return { ...entry, ...(rounds > 0 && !earlier ? { rounds } : {}), ...(several === undefined ? {} : { several }) };
}

/** The model and effort level a worker's command sets, with what was chosen (`picked`) when it was read. */
export interface RanWith {
	picked: string;
	model?: string;
	effort?: string;
}

/** A pull request of a worker, as a read of the list showed it. `ran` is null when its command was not read. */
export interface SeenPull {
	worktree: string;
	branch: string;
	pull: Pick<PullRequest, "url" | "number" | "state">;
	ran: RanWith | null;
}

const stateOf = (state: PullRequest["state"]): "open" | "merged" | "closed" => state === "draft" ? "open" : state;

/** The parts that are there. */
const defined = <Parts extends Record<string, unknown>>(parts: Parts) =>
	Object.fromEntries(Object.entries(parts).filter(([, value]) => value !== undefined)) as { [Part in keyof Parts]?: Exclude<Parts[Part], undefined> };

/** Whether a listing's pull request needs no command read: it is frozen, or noted for this worker's choice. */
export const isNoted = (entries: readonly ScorecardEntry[], worker: DispatchedWorker, url: string): boolean => entries.some(entry =>
	entry.url === url && (entry.state === "merged" || entry.state === "skipped" || (sameWorker(entry, worker) && entry.picked === pickedOf(worker))));

/** The model and effort level: those noted for this choice, else chosen, else set by the command. Null while that is not read. */
function ranFor(known: ScorecardEntry | undefined, worker: DispatchedWorker, ran: RanWith | null): { model?: string | undefined; effort?: string | undefined } | null {
	const picked = pickedOf(worker);
	if (known !== undefined && sameWorker(known, worker) && known.picked === picked) return known;
	const read = ran?.picked === picked ? ran : null;
	const model = worker.model ?? read?.model;
	const effort = worker.effort ?? read?.effort;
	// Not read yet: it is noted once it is, never as the agent's own.
	return read === null && (model === undefined || effort === undefined) ? null : { model, effort };
}

/**
 * What an entry keeps of the one before. From an earlier worker of the same
 * task, as when an issue is dispatched again while its pull request is open,
 * the work was handed on: it counts for the one that has it now.
 */
function carried(known: ScorecardEntry | undefined, worker: DispatchedWorker): Partial<ScorecardEntry> {
	if (known === undefined || taskKey(known.task) !== taskKey(worker)) return defined({ after: worker.since });
	if (sameWorker(known, worker)) return defined({ after: known.after, several: known.several, rounds: known.rounds });
	return defined({ after: known.after, several: known.picked === pickedOf(worker) ? known.several : "switched" as const });
}

/** The entry of a worker that still has its pull request open, or a new one. Null while what it ran with is not read. */
function openEntry(known: ScorecardEntry | undefined, worker: DispatchedWorker, { branch, pull, ran }: SeenPull): ScorecardEntry | null {
	const facts = ranFor(known, worker, ran);
	if (facts === null) return null;
	return {
		url: pull.url, number: pull.number, branch, worktree: worker.worktree,
		task: taskRef(worker), agent: worker.agent, workflow: worker.workflow, picked: pickedOf(worker),
		...defined({ since: worker.since, model: facts.model, effort: facts.effort, opened: known?.opened }),
		...carried(known, worker),
		state: "open",
	};
}

/** An entry now merged or closed, with its history to be read again. When it merged is noted only for one the app had open before. */
function ended(entry: ScorecardEntry, state: "merged" | "closed", sawOpen: boolean, now: string): ScorecardEntry {
	const { final: _final, ...own } = entry;
	return { ...own, state, ...(state === "merged" && sawOpen ? { seen: now } : {}) };
}

/**
 * The entries once a pull request of a worker was seen. A merged one is
 * frozen, and so is a closed one unless it is open again or merged after all,
 * so a worker dispatched again on the same branch never takes it. A racing
 * attempt is not counted until it is picked.
 */
export function withSeenPull(entries: readonly ScorecardEntry[], records: WorkerRecords, seen: SeenPull, now: string): ScorecardEntry[] {
	const worker = records.workers.find(each => each.worktree === seen.worktree);
	const known = entries.find(entry => entry.url === seen.pull.url);
	// One added to the plan that Dispatch did not make (issue 1341) is not counted.
	if (worker === undefined || worker.added === "outside" || isRacing(worker) || known?.state === "skipped" || known?.state === "merged") {
		return known === undefined ? [...entries] : withEntry(entries, withWorkerFacts(known, records, entries));
	}
	const state = stateOf(seen.pull.state);
	// Merged or closed where this worker may never have had it open, as after it was closed, or on a branch name
	// used again: it stays with the worker that did.
	if (known !== undefined && state !== "open" && (known.state === "closed" || !sameWorker(known, worker))) {
		return known.state === state ? [...entries] : withEntry(entries, ended(known, state, known.state === "open", now));
	}
	const open = openEntry(known, worker, seen);
	if (open === null) return [...entries];
	const next = state === "open" ? open : ended(open, state, known?.state === "open", now);
	const added = withEntry(entries, next);
	return withEntry(added, withWorkerFacts(next, records, added));
}

/** Whether Timber should be asked for an entry's history: a merged one without it, or an open one the latest listing no longer shows. */
export const needsHistory = (entry: ScorecardEntry, listed: ReadonlySet<string> | undefined): boolean =>
	entry.final !== true && (entry.state === "merged" || (entry.state === "open" && listed !== undefined && !listed.has(entry.url)));

/**
 * The entries once Timber answered for one. Another pull request, or none,
 * means the branch moved on: nothing more will be read. One opened before any
 * worker it was seen with was dispatched is not theirs.
 */
export function withHistory(entries: readonly ScorecardEntry[], url: string, history: PullRequestHistory | null): ScorecardEntry[] {
	const entry = entries.find(each => each.url === url);
	if (entry === undefined || entry.state === "skipped") return [...entries];
	if (history === null || history.number !== entry.number) return withEntry(entries, { ...entry, final: true });
	if (entry.after !== undefined && Date.parse(history.createdAt) < Date.parse(entry.after) - CLOCK_SKEW_MILLISECONDS) return withEntry(entries, { ...entry, state: "skipped" });
	const { createdAt, mergedAt, firstChecks } = history;
	const { merged: _merged, firstChecks: _checks, ...rest } = entry;
	const state = stateOf(history.state);
	return withEntry(entries, {
		...rest, state, opened: createdAt,
		...(mergedAt === null ? {} : { merged: mergedAt }),
		...(firstChecks === null ? {} : { firstChecks }),
		// Checks that still run are read again.
		...(state === "merged" && firstChecks !== "pending" ? { final: true as const } : {}),
	});
}

/** The entries once the person cleared the record: what finished is not counted again, and open work still is once it merges. */
export function clearedScorecard(entries: readonly ScorecardEntry[], workers: readonly DispatchedWorker[]): ScorecardEntry[] {
	const kept = new Set(workers.map(worker => worker.worktree));
	return entries.flatMap((entry): ScorecardEntry[] => {
		if (entry.state === "open") return [entry];
		// Only a worker still listed could be seen with it again.
		return kept.has(entry.worktree) ? [{ ...entry, state: "skipped", ...(entry.state === "skipped" ? {} : { cleared: true as const }) }] : [];
	});
}

/** The entries as worktrees are removed: each gets its worker's last rounds first, and what was only kept for a worker goes with it. */
export function scorecardAfterRemoval(saved: SavedDispatches, still: (worktree: string) => boolean): ScorecardEntry[] {
	const entries = saved.scorecard ?? [];
	return entries.flatMap(entry => {
		if (still(entry.worktree)) return [entry];
		return entry.state === "skipped" ? [] : [withWorkerFacts(entry, saved, entries)];
	});
}

const STATES: readonly ScorecardEntry["state"][] = ["open", "merged", "closed", "skipped"];
const CHECKS: readonly FirstChecks[] = ["passing", "failing", "pending", "none"];

const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/** A saved task: an issue's tracker and key, or a quick fix's branch. */
function readTask(value: unknown): TaskRef | null {
	if (!isFields(value)) return null;
	if (!("branch" in value)) return readIssueRef(value);
	const { branch } = value;
	return typeof branch === "string" && fixBranchProblem(branch) === null ? { branch } : null;
}

/** The optional parts of a saved entry, each left out when it cannot be read. */
function readParts({ since, after, model, effort, several, rounds, seen, opened, merged, firstChecks, final, cleared }: Record<string, unknown>): Partial<ScorecardEntry> {
	const texts = Object.entries({ since, after, model, effort, seen, opened, merged }).filter(([, value]) => isText(value));
	return {
		...Object.fromEntries(texts),
		...(several === "switched" || several === "raced" ? { several } : {}),
		...(Number.isSafeInteger(rounds) && (rounds as number) > 0 ? { rounds: rounds as number } : {}),
		...(CHECKS.includes(firstChecks as FirstChecks) ? { firstChecks: firstChecks as FirstChecks } : {}),
		...(final === true ? { final } : {}),
		...(cleared === true ? { cleared } : {}),
	};
}

function readEntry(value: unknown): ScorecardEntry | null {
	if (!isFields(value)) return null;
	const { url, number, branch, worktree, agent, workflow, picked, state } = value;
	const task = readTask(value.task);
	if (!isText(url) || !Number.isSafeInteger(number) || !isText(branch) || !isText(worktree) || !isText(picked)) return null;
	if (task === null || (agent !== null && !isText(agent)) || (workflow !== null && !isText(workflow)) || !STATES.includes(state as ScorecardEntry["state"])) return null;
	return {
		url, number: number as number, branch, worktree, agent, workflow, picked,
		task: isFix(task) ? { branch: task.branch } : task,
		state: state as ScorecardEntry["state"],
		...readParts(value),
	};
}

/** A repository's scorecard from the settings file. An entry that cannot be read is dropped on its own. */
export const readScorecardEntries = (value: unknown): ScorecardEntry[] =>
	Array.isArray(value) ? value.flatMap(each => readEntry(each) ?? []) : [];
