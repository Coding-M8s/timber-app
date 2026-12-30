import { sameCommit } from "./check-return";
import type { CrewPlanView, CrewPullRecord } from "./crew-plan";
import { sameWorker } from "./crew-plan";
import { CHECKS_APPEAR_MILLISECONDS, loopCovers } from "./crew-pull";
import { handedOutRow } from "./crew-outside-plan";
import type { DispatchedWorker } from "./dispatch";
import type { SavedDispatches } from "./dispatch-queue";
import type { PullRequest, PullRequestHost } from "./pull-requests";
import { isRacing } from "./race-attempt";
import { loopOf } from "./review-loop";
import { isFields } from "./timber-record";

/**
 * The crew's side of merging by itself (issue 1554): which workers of the
 * approved plan may be merged, what is saved of each, and what its card says.
 * Pure. Whether GitHub's pull request may be merged is ./auto-merge.ts's to
 * say, and the work ./auto-merge-runner.ts's.
 */

/** How often a worker is told to resolve its conflicts before the person is asked. */
export const CONFLICT_TRY_LIMIT = 3;

/** What is kept of one worker's pull request. */
export interface MergeRecord {
	/** The worker's worktree, by its path. */
	worktree: string;
	worker: string;
	pull: number;
	url: string;
	/** Since when it has been ready, which is its place in the order. */
	since: number;
	/**
	 * The app's own clean rebase: the head it replaced, the head it made once
	 * it is known, the checks that had passed before, and when. Only `to` is
	 * ever pushed.
	 */
	rebase?: { from: string; to?: string; checks: string[]; at: number; pushed?: true; stopped?: true };
	/** The commit the review passed on, kept over the app's own rebases. */
	reviewed?: string;
	/** A message about conflicts: the head they were on, and the message's id. `sent` once it was entered. */
	conflict?: { head: string; message: string; sent?: true };
	/** Messages entered in a row that did not resolve the conflicts. */
	conflicts: number;
	/** A merge or rebase GitHub or Timber refused. Not tried again until what it saw changes. */
	refused?: { seen: string; why: string };
	/** Why it is not merged now. `person`: it waits for them. */
	waits?: { why: string; person: boolean };
	/** What runs now. */
	step?: "rebasing" | "merging";
	/** It is the next one to be merged. */
	next?: true;
	/** The command that runs, shown before it does. */
	command?: string;
	merged?: true;
}

export interface SavedMerges {
	pulls: MergeRecord[];
	/** The merge commit the app made last, which the default branch must show before the next merge. */
	last?: string;
}

export const noMerges = (): SavedMerges => ({ pulls: [] });
export const mergesOf = (saved: Pick<SavedDispatches, "merges">): SavedMerges => saved.merges ?? noMerges();
export const mergeRecordOf = (saved: Pick<SavedDispatches, "merges">, worktree: string): MergeRecord | undefined =>
	mergesOf(saved).pulls.find(each => each.worktree === worktree);

/** The saved value with a worktree's record replaced, or taken out with null. */
export function withMergeRecord(saved: SavedDispatches, worktree: string, record: MergeRecord | null): SavedDispatches {
	const merges = mergesOf(saved);
	const others = merges.pulls.filter(each => each.worktree !== worktree);
	const kept = record === null ? others : merges.pulls.some(each => each.worktree === worktree)
		? merges.pulls.map(each => each.worktree === worktree ? record : each)
		: [...others, record];
	return { ...saved, merges: { ...merges, pulls: kept } };
}

/** The saved value once the message about a worker's conflicts was entered into it: a try that now runs. */
export function withConflictSent(saved: SavedDispatches, message: string): SavedDispatches {
	const record = mergesOf(saved).pulls.find(each => each.conflict?.message === message);
	return record === undefined ? saved : withMergeRecord(saved, record.worktree, { ...record, conflict: { ...record.conflict!, sent: true } });
}

/** Whether the approved plan says to merge. */
export const mergesPlan = (saved: Pick<SavedDispatches, "crewPlan">): boolean => saved.crewPlan?.approved?.merge === true;

/** Whether a worker's merge waits on the person: what its notification says, and what puts it in Needs you (issue 1654). */
export const mergeWaitsForPerson = ({ crewPlan }: Pick<SavedDispatches, "crewPlan">, record: MergeRecord | undefined): boolean =>
	crewPlan?.paused !== true && record?.merged !== true && record?.waits?.person === true;

/** The plan's workers that hold a worktree, each with its task's row. */
export const plannedWorkers = (saved: SavedDispatches) => saved.workers.flatMap(task => {
	const row = handedOutRow(saved, task.worktree);
	return task.delegated === undefined || row === undefined ? [] : [{ task, row, worker: task.delegated }];
});

export type PlannedWorker = ReturnType<typeof plannedWorkers>[number];

/** Why a task of the plan is never merged by the app, or null. */
export function whyNeverMerged(task: DispatchedWorker): string | null {
	if (task.approvedAlone === true) return "It was started outside the plan.";
	return isRacing(task) ? "Pick in its race first." : null;
}

/** The crew's record of a worker's pull request (issue 1376). */
export const crewPullOf = (saved: SavedDispatches, worker: string, worktree: string): CrewPullRecord | undefined =>
	saved.crewPlan?.pulls.find(each => each.worktree === worktree && sameWorker(each.worker, worker));

/** Whether it is `ready` for exactly the commit its pull request is at. */
export function readyOn(record: CrewPullRecord | undefined, head: string): boolean {
	const commit = record?.read?.commit;
	return record?.standing === "ready" && commit !== undefined && commit !== "" && sameCommit(commit, head);
}

export interface WorkerNow {
	task: DispatchedWorker;
	worker: string;
	pull: PullRequest;
	/** When the last read of the pull requests began. */
	readAt: number;
	/** It was not sent back, and no session in its worktree works or asks, or may. */
	idle: boolean;
}

export interface MergeChoices {
	/** The review loop's limit; 0 with the loop off. */
	rounds: number;
	/** The person lets passing checks alone merge commits the review never saw. */
	unreviewed: boolean;
}

export interface Waits {
	why: string;
	person: boolean;
}

const forPerson = (why: string): Waits => ({ why, person: true });
const meanwhile = (why: string): Waits => ({ why, person: false });

/** Whether the review passed on this head, or on what the app's own rebase made it from. */
function reviewedHead(saved: SavedDispatches, worktree: string, head: string): boolean {
	const state = loopOf(saved, worktree)?.state;
	if (state?.kind !== "passed" || state.commit === undefined) return false;
	if (sameCommit(state.commit, head)) return true;
	const record = mergeRecordOf(saved, worktree);
	const made = record?.rebase;
	if (made === undefined || record!.reviewed === undefined || !sameCommit(record!.reviewed, state.commit)) return false;
	return sameCommit(made.from, head) || (made.to !== undefined && sameCommit(made.to, head));
}

/** Why neither a check nor the review vouches for this commit, or null. */
function unvouched(saved: SavedDispatches, { task: { worktree }, worker, pull, readAt }: WorkerNow, { rounds, unreviewed }: MergeChoices): Waits | null {
	const covered = rounds > 0 && loopCovers(saved, worktree) !== null;
	if (covered && loopOf(saved, worktree)?.state.kind === "taken") return forPerson("You took over its review.");
	const reviewed = covered && reviewedHead(saved, worktree, pull.headCommit!);
	if (covered && !reviewed && !unreviewed) return forPerson("It has commits the reviewer has not seen.");
	const { summary } = pull.checks;
	if (summary === "none") return reviewed ? null : forPerson("It has no checks, and no review of this commit passed.");
	// A check that ran fast may pass before a slower one is listed.
	const since = crewPullOf(saved, worker, worktree)!.read!.since;
	return readAt - since < CHECKS_APPEAR_MILLISECONDS ? meanwhile("Its checks have just passed.") : null;
}

/** Why a worker of the plan is not merged now, by what the app knows of it, or null when GitHub is asked next. */
export function workerWaits(saved: SavedDispatches, now: WorkerNow, choices: MergeChoices): Waits | null {
	const { task, worker, pull, idle } = now;
	const never = whyNeverMerged(task);
	if (never !== null) return forPerson(never);
	const record = crewPullOf(saved, worker, task.worktree);
	if (pull.headCommit === undefined || !readyOn(record, pull.headCommit)) return meanwhile("");
	if ((saved.followUps ?? []).some(each => each.worktree === task.worktree)) return meanwhile("A message waits for the worker.");
	if (!idle) return meanwhile("Its agent is at work, or what it does is not known.");
	return unvouched(saved, now, choices);
}

/** What a worker's card says of merging. */
export interface MergeCard {
	worker: string;
	worktree: string;
	words: string;
	needsYou: boolean;
	/** Whether it waits on the person (`mergeWaitsForPerson`). `needsYou` also marks a line that only says why the app never merges it. */
	asks?: true;
	/** "Do not merge this one" is on. */
	held: boolean;
	/** It was merged, so there is nothing to hold back. */
	merged: boolean;
	command?: string;
}

/** Merging as a repository's plan card and worker cards show it. */
export interface CrewMergeView {
	on: boolean;
	cards: MergeCard[];
	/** Why the tick is not offered here, as on Bitbucket. */
	unavailable?: string;
}

/** A press of the person's about merging, on the approved plan. No agent's command makes one. */
export interface CrewMergeRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	planId: string;
	change: { kind: "plan"; on: boolean } | { kind: "worker"; worker: string; merge: boolean };
}

function readMergeChange(value: unknown): CrewMergeRequest["change"] | null {
	if (!isFields(value)) return null;
	const { kind, on, worker, merge } = value;
	if (kind === "plan") return typeof on === "boolean" ? { kind, on } : null;
	return kind === "worker" && typeof worker === "string" && typeof merge === "boolean" ? { kind, worker, merge } : null;
}

/** The request as it crossed the bridge, checked, or null. */
export function readCrewMergeRequest(value: unknown): CrewMergeRequest | null {
	if (!isFields(value) || typeof value.repository !== "string" || typeof value.planId !== "string") return null;
	const change = readMergeChange(value.change);
	return change === null ? null : { repository: value.repository, planId: value.planId, change };
}

/**
 * The saved value without the messages about conflicts that were not entered
 * yet, of one worktree or of all: nothing of it is merged, so nothing asks for
 * a force push.
 */
export function withoutMessages(saved: SavedDispatches, worktree?: string): SavedDispatches {
	const goes = (each: NonNullable<SavedDispatches["followUps"]>[number]) => each.from === "merge" && (worktree === undefined || each.worktree === worktree);
	const gone = new Set((saved.followUps ?? []).filter(goes).map(each => each.id));
	if (gone.size === 0) return saved;
	const pulls = mergesOf(saved).pulls.map(record => {
		const { conflict, ...rest } = record;
		return conflict === undefined || !gone.has(conflict.message) ? record : { ...rest, conflicts: Math.max(0, record.conflicts - 1) };
	});
	return { ...saved, followUps: saved.followUps!.filter(each => !gone.has(each.id)), merges: { ...mergesOf(saved), pulls } };
}

/** The saved value with the tick set. Turned on, what was refused is tried again. */
export function withPlanMerge(saved: SavedDispatches, on: boolean): SavedDispatches {
	const approved = saved.crewPlan?.approved;
	if (approved === undefined) return saved;
	const { merge: _was, ...plan } = approved;
	const crewPlan = { ...saved.crewPlan!, approved: on ? { ...plan, merge: true as const } : plan };
	if (!on) return { ...withoutMessages(saved), crewPlan };
	if (saved.merges === undefined) return { ...saved, crewPlan };
	const { last: _last, pulls } = saved.merges;
	return { ...saved, crewPlan, merges: { pulls: pulls.map(({ refused: _refused, waits: _waits, ...record }) => record) } };
}

/** The saved value with "Do not merge this one" set for a worker of the plan, or null when it has no such worker. */
export function withWorkerMerge(saved: SavedDispatches, worker: string, merge: boolean): SavedDispatches | null {
	const approved = saved.crewPlan?.approved;
	const id = plannedWorkers(saved).find(each => sameWorker(each.worker, worker))?.row.id;
	if (approved === undefined || id === undefined) return null;
	const rows = approved.rows.map(row => {
		if (row.id !== id) return row;
		const { noMerge: _was, ...rest } = row;
		return merge ? rest : { ...rest, noMerge: true as const };
	});
	const next = { ...saved, crewPlan: { ...saved.crewPlan!, approved: { ...approved, rows } } };
	const worktree = plannedWorkers(saved).find(each => each.row.id === id)!.task.worktree;
	return merge ? next : withoutMessages(next, worktree);
}

export const MERGE_TEXT = {
	tick: "Merge when ready",
	/** What the tick means, shown beside it wherever it is. */
	means: "The app merges each pull request of this plan into the default branch once it is ready, one at a time, and rebases the ones that fall behind. It reads the pull requests while this is on. No agent can turn it on.",
	added: "Its pull request merges when ready.",
	/** Said, with the tick to keep them back, where workers that run already are added. */
	addedMany: "Their pull requests merge when ready.",
	hold: "Do not merge this one",
	waits: "Merges when ready",
	next: "Next to merge",
	rebasing: "Rebasing",
	merging: "Merging",
	merged: "Merged",
	held: "Not merged by the app: you kept it back.",
	person: (why: string) => `Waits for you: ${why}`,
	bitbucket: "Merging by itself works on GitHub only, and this repository is on Bitbucket.",
} as const;

/** Why the tick is not offered for a repository, or null. */
export const whyNoMerging = (host: PullRequestHost | undefined): string | null => host === "bitbucket" ? MERGE_TEXT.bitbucket : null;

function cardWords(task: DispatchedWorker, held: boolean, record: MergeRecord | undefined, merged: boolean): Pick<MergeCard, "words" | "needsYou" | "command"> {
	const says = (words: string, needsYou = false) => ({ words, needsYou, ...(record?.command === undefined ? {} : { command: record.command }) });
	if (merged) return { words: MERGE_TEXT.merged, needsYou: false };
	if (held) return says(MERGE_TEXT.held);
	const never = whyNeverMerged(task);
	if (never !== null) return says(MERGE_TEXT.person(never), true);
	if (record?.step !== undefined) return says(record.step === "rebasing" ? MERGE_TEXT.rebasing : MERGE_TEXT.merging);
	const waits = record?.waits;
	if (waits !== undefined && waits.why !== "") return waits.person ? says(MERGE_TEXT.person(waits.why), true) : says(`${MERGE_TEXT.waits}. ${waits.why}`);
	return says(record?.next === true ? MERGE_TEXT.next : MERGE_TEXT.waits);
}

/** Where each worker of the plan stands, from what is saved. `pull` is a worktree's pull request as last read. */
export function mergeView(saved: SavedDispatches, pull: (worktree: string) => PullRequest | undefined): CrewMergeView {
	if (!mergesPlan(saved)) return { on: false, cards: [] };
	const cards = plannedWorkers(saved).flatMap(({ task, row, worker }): MergeCard[] => {
		const { worktree } = task;
		const record = mergeRecordOf(saved, worktree);
		const state = pull(worktree)?.state ?? crewPullOf(saved, worker, worktree)?.pull?.state;
		const merged = state === "merged" || record?.merged === true;
		if (state === "closed") return [];
		const held = row.noMerge === true;
		const asks = !held && !merged && mergeWaitsForPerson(saved, record) ? { asks: true as const } : {};
		return [{ worker, worktree, held, merged, ...asks, ...cardWords(task, held, record, merged) }];
	});
	return { on: true, cards };
}

/**
 * A worktree's line of the plan, as its card draws it, with what "Do not merge
 * this one" sends; null when the plan merges nothing of it.
 */
export function mergeCardOf(view: CrewPlanView | null | undefined, worktree: string): { card: MergeCard; hold: (held: boolean) => CrewMergeRequest } | null {
	const card = view?.merge?.cards.find(each => each.worktree === worktree);
	const planId = view?.approved?.id;
	if (view === null || view === undefined || card === undefined || planId === undefined) return null;
	return { card, hold: held => ({ repository: view.repository, planId, change: { kind: "worker", worker: card.worker, merge: !held } }) };
}

const isText = (value: unknown): value is string => typeof value === "string";

function readRebase(value: unknown): MergeRecord["rebase"] {
	if (!isFields(value) || !isText(value.from) || typeof value.at !== "number" || !Array.isArray(value.checks)) return undefined;
	const { from, to, at, checks, pushed, stopped } = value;
	return { from, at, checks: checks.filter(isText), ...(isText(to) ? { to } : {}), ...(pushed === true ? { pushed: true as const } : {}), ...(stopped === true ? { stopped: true as const } : {}) };
}

function readConflict(value: unknown): MergeRecord["conflict"] {
	if (!isFields(value) || !isText(value.head) || !isText(value.message)) return undefined;
	return { head: value.head, message: value.message, ...(value.sent === true ? { sent: true as const } : {}) };
}

/** A part that is there with what was read of it, or nothing. */
const kept = <Key extends string, Value>(key: Key, value: Value | undefined): { [Name in Key]?: Value } =>
	(value === undefined ? {} : { [key]: value }) as { [Name in Key]?: Value };

function readRecord(value: unknown): MergeRecord[] {
	if (!isFields(value)) return [];
	const { worktree, worker, pull, url, since, conflicts, reviewed, refused, waits, step, command, merged, next } = value;
	if (!isText(worktree) || !isText(worker) || !isText(url) || typeof pull !== "number" || typeof since !== "number") return [];
	return [{
		worktree, worker, pull, url, since, conflicts: typeof conflicts === "number" ? conflicts : 0,
		...kept("rebase", readRebase(value.rebase)), ...kept("conflict", readConflict(value.conflict)), ...kept("reviewed", isText(reviewed) ? reviewed : undefined),
		...kept("refused", isFields(refused) && isText(refused.seen) && isText(refused.why) ? { seen: refused.seen, why: refused.why } : undefined),
		...kept("waits", isFields(waits) && isText(waits.why) ? { why: waits.why, person: waits.person === true } : undefined),
		...kept("step", step === "rebasing" || step === "merging" ? step as "rebasing" | "merging" : undefined), ...kept("command", isText(command) ? command : undefined),
		...(merged === true ? { merged: true as const } : {}), ...(next === true ? { next: true as const } : {}),
	}];
}

/** What the settings file holds, or null with nothing. One record that cannot be read is dropped on its own. */
export function readSavedMerges(value: unknown): SavedMerges | null {
	if (!isFields(value)) return null;
	const pulls = Array.isArray(value.pulls) ? value.pulls.flatMap(readRecord) : [];
	const last = isText(value.last) ? value.last : undefined;
	return pulls.length === 0 && last === undefined ? null : { pulls, ...(last === undefined ? {} : { last }) };
}
