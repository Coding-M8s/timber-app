import {
	type MergeFacts, type MergeRead, type MergeReadRequest, type MergeVerdict, factsSeen, inTurnOrder, judgeMerge, mergeCommand,
} from "./auto-merge";
import { PENDING_LIMIT_MILLISECONDS, sameCommit } from "./check-return";
import {
	CONFLICT_TRY_LIMIT, type MergeChoices, type MergeRecord, type PlannedWorker, type Waits, mergeRecordOf, mergesOf, mergesPlan, plannedWorkers, withMergeRecord, withoutMessages, workerWaits, type WorkerNow,
} from "./crew-merge";
import { PAUSED } from "./crew-plan";
import { loopCovers } from "./crew-pull";
import type { DispatchedWorker } from "./dispatch";
import type { SavedDispatches } from "./dispatch-queue";
import type { DispatchParts } from "./dispatch-runner";
import { messageOf } from "./error-message";
import type { FollowUpSession } from "./follow-up";
import { followUpsOf, queueFollowUp } from "./follow-up-queue";
import type { KnownPullsRead } from "./known-pulls";
import type { Landing } from "./landing";
import type { Repository, Worktree } from "./model";
import type { Preferences } from "./preferences";
import type { PullRequest, PullRequestList } from "./pull-requests";
import { loopOf } from "./review-loop";
import { createRunnerCycle } from "./runner-cycle";
import { type SyncTarget, syncTargetOf } from "./sync-actions";
import { displayText } from "./timber-record";
import { type RebaseRequest, type RebaseResult, rebaseResultArguments } from "./timber-rebase";
import { publishResultArguments } from "./timber-publish";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "./timber-result";

/**
 * Merging an approved plan's pull requests by itself (issue 1554), one at a
 * time in each repository. The main process and the mock engine run this same
 * code over their own parts (`MergeMachine`).
 *
 * - Every merge, rebase and push goes by a fresh read of GitHub, and what
 *   stops them is read again right before each.
 * - What runs is saved before it runs, and the head the app's own rebase made
 *   is saved before it is pushed. Only that commit is ever pushed, so a quit at
 *   any moment merges and pushes nothing twice.
 * - The app resolves no conflict: its worker is told to.
 */

/** How often the pull requests are read while something may be merged. */
export const MERGE_LOOK_MILLISECONDS = 60_000;

/** How long GitHub may give nothing to go by for a pull request before the person is told. */
export const UNREAD_LIMIT_MILLISECONDS = 5 * MERGE_LOOK_MILLISECONDS;

/** How often a merge is read back before it counts as not shown. */
const READ_BACK_TRIES = 3;

export type MergeAttempt = { ok: true } | { ok: false; message: string };

/** The push of the app's own rebase: exactly `to`, over exactly `from`. */
export interface MergePush {
	from: string;
	to: string;
	branch: string;
	target: SyncTarget;
}

/** What the machine does for a merge: `gh`, Timber and Git. */
export interface MergeMachine {
	/** Why nothing can be merged on this computer, as with no `gh`, or null. */
	unavailable(): Promise<string | null>;
	read(repository: string, request: MergeReadRequest): Promise<MergeRead>;
	merge(repository: string, facts: MergeFacts): Promise<MergeAttempt>;
	rebase(request: RebaseRequest): Promise<RebaseResult>;
	/** Abort the rebase of `branch` from `head` that `timber rebase` left paused, only while it is that one. */
	abort(repository: string, worktree: string, of: { branch: string; head: string }): Promise<boolean>;
	push(repository: string, worktree: string, push: MergePush): Promise<MergeAttempt>;
}

export interface AutoMergeParts {
	saved: DispatchParts["saved"];
	repositories(): Promise<readonly string[]>;
	includes(repository: string): Promise<boolean>;
	/** The repository as it is now, or null when it is not listed. */
	find(repository: string): Promise<Repository | null>;
	sessions(worktree: string): FollowUpSession[];
	pulls: KnownPullsRead;
	readPullRequests(repository: string): Promise<PullRequestList>;
	/** Whether the sessions are known and stay. */
	ready(): boolean;
	elsewhere(): string | null;
	preferences(): Promise<Preferences>;
	/** The repository's landing (issue 1537), or null. */
	landing(repository: string): Promise<Landing | null>;
	newId(): string;
	machine: MergeMachine;
	/** What is saved of a repository's merging changed. */
	changed(repository: string): void;
	clock?: { now(): number; later(milliseconds: number, run: () => void): () => void };
}

export interface AutoMergeRunner {
	/** Do what can be done of a repository's merging now. */
	look(repository: string): Promise<void>;
	lookAll(): void;
	/** A worker's worktree is being rebased or pushed by the app, so nothing is typed to it. */
	busy(worktree: string): boolean;
	/** The repository was removed. */
	forget(repository: string): void;
}

/** One worker whose pull request is open, with what the turn goes by. */
interface Candidate {
	task: DispatchedWorker;
	worker: string;
	pull: PullRequest;
	record: MergeRecord;
	since: number;
	holds: boolean;
}

/** What a step came to: `held` keeps the repository's turn, `next` passes it on. */
type Turn = "held" | "next";

const person = (why: string): Waits => ({ why, person: true });
const meanwhile = (why: string): Waits => ({ why, person: false });

const ACTIVE_LANDING: ReadonlySet<Landing["phase"]> = new Set(["planning", "creating", "combining", "checking", "searching", "ready", "opening"]);
const LANDING_WAITS = "A landing is running or waits for approval.";
/** The states of a pull request there is nothing left to do with. */
const DONE: ReadonlySet<PullRequest["state"] | undefined> = new Set(["merged", "closed"] as const);

/** A record without what a merge, a rebase or a wait left on it. Which one is next is `markNext`'s alone. */
function settled({ step: _step, command: _command, waits: _waits, ...record }: MergeRecord): MergeRecord {
	return record;
}

const waiting = (record: MergeRecord, waits: Waits): MergeRecord => ({ ...settled(record), waits });

/** A record without the app's own rebase, and the review it carried over. */
function unrebased({ rebase: _rebase, reviewed: _reviewed, ...record }: MergeRecord): MergeRecord {
	return record;
}

/** The record for a pull request at `head`: the app's rebase says nothing of commits somebody else pushed since. */
function current(record: MergeRecord, head: string | undefined): MergeRecord {
	const made = record.rebase;
	const its = made === undefined || head === undefined || sameCommit(head, made.from) || (made.to !== undefined && sameCommit(head, made.to));
	return its ? record : unrebased(record);
}

/** The time a rebased pull request's checks have does not run while nothing is merged: it starts over after. */
function timed(record: MergeRecord, stopped: boolean, now: number): MergeRecord {
	const made = record.rebase;
	if (made === undefined) return record;
	if (stopped) return { ...record, rebase: { ...made, stopped: true } };
	if (made.stopped !== true) return record;
	const { stopped: _stopped, ...rest } = made;
	return { ...record, rebase: { ...rest, at: now } };
}

/** `record`, unless the message it names was entered since it was read. */
const newest = (record: MergeRecord, saved: MergeRecord | undefined): MergeRecord =>
	saved?.conflict?.sent === true && record.conflict?.message === saved.conflict.message ? { ...record, conflict: saved.conflict } : record;

/** What the worker is told to do about a pull request with conflicts. */
export const conflictMessage = (base: string, head: string, branch: string): string => [
	"This pull request has conflicts with the default branch, so the app cannot merge it.",
	"",
	`1. Run \`git fetch\`, then \`${describeTimberCommand(["rebase", "--base", base, "--", branch])}\`.`,
	"2. Resolve every conflict, keeping what both sides meant, then `git add` the files and run `git rebase --continue`.",
	"3. Run the tests for what you touched.",
	`4. Push with \`${describeTimberCommand(["publish", `--force-with-lease=${head}`, "--", branch])}\`. The approved plan covers this force push of your own branch.`,
].join("\n");

/** The ref a rebase onto the default branch names, or null when the worktree's saved base is it already. */
function ontoOf({ base }: Worktree, remote: string, branch: string): string | null {
	return base?.kind === "assigned" && base.ref === `refs/remotes/${remote}/${branch}` ? null : `${remote}/${branch}`;
}

const clean = ({ changes }: Worktree) => changes.kind === "known" && changes.modified.length + changes.untracked.length === 0;

export function createAutoMergeRunner(parts: AutoMergeParts): AutoMergeRunner {
	// Nothing is told from the cycle: each save that changes something says so itself.
	const cycle = createRunnerCycle({ parts: { ...parts, tell: () => {} }, view: async () => null, empty: () => null });
	const { turn } = cycle;
	const now = () => parts.clock?.now() ?? Date.now();
	/** The worktrees a rebase or push of the app's runs in. */
	const rebasing = new Set<string>();
	/** Since when GitHub gave nothing to go by for a worker, by its worktree. */
	const unread = new Map<string, number>();

	/** The app is done with a worktree: what waited for that is looked at again. */
	function freed(repository: string, worktree: string): void {
		rebasing.delete(worktree);
		parts.changed(repository);
	}

	/** Save one record, telling only a change. */
	async function save(repository: string, worktree: string, record: MergeRecord | null, also: (saved: SavedDispatches) => SavedDispatches = saved => saved): Promise<void> {
		let changed = false;
		await parts.saved.change(repository, saved => {
			const next = also(withMergeRecord(saved, worktree, record === null ? null : newest(record, mergeRecordOf(saved, worktree))));
			changed = JSON.stringify(next) !== JSON.stringify(saved);
			return changed ? next : saved;
		});
		if (changed) parts.changed(repository);
	}

	/** Why the landing of a repository holds merging back (issue 1537), or null. */
	async function landingWaits(repository: string): Promise<Waits | null> {
		const landing = await parts.landing(repository);
		if (landing === null) return null;
		if (ACTIVE_LANDING.has(landing.phase)) return meanwhile(LANDING_WAITS);
		if (landing.phase !== "opened" || landing.worktree === null) return null;
		const state = parts.pulls.of(repository, landing.worktree).pull?.state;
		if (state === "merged" || state === "closed") return null;
		const listed = await parts.find(repository);
		return listed?.worktrees.some(worktree => worktree.path === landing.worktree)
			? meanwhile("A landing's pull request is open.")
			: person("A landing's worktree is gone, and whether its pull request is over is not known. Forget the landing.");
	}

	/** Why nothing of a repository is merged now, but for Pause, or null. */
	async function stopped(repository: string): Promise<Waits | null> {
		if (!parts.ready()) return meanwhile("Timber is still looking for its sessions.");
		const elsewhere = parts.elsewhere();
		if (elsewhere !== null) return meanwhile(elsewhere);
		if (!(await parts.preferences()).showOrchestration) return meanwhile("Orchestration is off.");
		const unavailable = await parts.machine.unavailable();
		return unavailable === null ? await landingWaits(repository) : person(unavailable);
	}

	async function choices(): Promise<MergeChoices> {
		const { reviewRounds, mergeUnreviewed } = await parts.preferences();
		return { rounds: reviewRounds, unreviewed: mergeUnreviewed };
	}

	const paused = (saved: SavedDispatches) => saved.crewPlan?.paused === true ? meanwhile(PAUSED) : null;

	/** Whether no agent works, asks or starts in a worker's worktree, or may, and it was not sent back. */
	const idle = ({ worktree, back }: DispatchedWorker) => back === undefined && !parts.sessions(worktree).some(session =>
		session.asks || session.state === "working" || session.state === "blocked"
		|| session.block === "starting" || session.block === "awaiting" || session.block === "busy" || session.block === "asking" || session.block === "unknown");

	/**
	 * Why the app may not go on with a worker it is about to merge, rebase or
	 * push at `head`. All of it is judged again, and what is saved is read last,
	 * so a press made while the rest was read counts.
	 */
	async function withdrawn(repository: string, { task: { worktree }, pull }: Candidate, head: string): Promise<Waits | null> {
		const stop = await stopped(repository);
		const chosen = await choices();
		const saved = await parts.saved.read(repository);
		if (!mergesPlan(saved)) return meanwhile("");
		const found = plannedWorkers(saved).find(each => each.task.worktree === worktree);
		if (found === undefined || found.row.noMerge === true) return meanwhile("");
		const worker: WorkerNow = { task: found.task, worker: found.worker, pull: { ...pull, headCommit: head }, readAt: parts.pulls.readAt(repository) ?? now(), idle: idle(found.task) };
		return paused(saved) ?? stop ?? workerWaits(saved, worker, chosen);
	}

	/** What one look goes by for every worker of a repository. */
	interface Look {
		repository: string;
		saved: SavedDispatches;
		/** Why nothing of the repository is merged now, or null. */
		stop: Waits | null;
		chosen: MergeChoices;
		readAt: number;
	}

	/** Forget a closed pull request's record, with any message about its conflicts not entered yet. */
	const drop = (repository: string, worktree: string) => save(repository, worktree, null, saved => withoutMessages(saved, worktree));

	/** Record a merge, and the commit the default branch must show before the next one. */
	async function recordMerged(repository: string, record: MergeRecord, facts: MergeFacts | null): Promise<void> {
		const last = facts !== null && facts.baseBranch === facts.defaultBranch ? facts.mergeCommit : null;
		await save(repository, record.worktree, { ...settled(record), merged: true }, saved => {
			const next = withoutMessages(saved, record.worktree);
			return last === null ? next : { ...next, merges: { ...mergesOf(next), last } };
		});
	}

	/** Note a pull request found merged on one the app had a record of. */
	async function noteMerged(repository: string, kept: MergeRecord | undefined, head: string): Promise<void> {
		if (kept === undefined || kept.merged === true) return;
		const read = await parts.machine.read(repository, { url: kept.url, head, last: null });
		await recordMerged(repository, kept, read.ok ? read.facts : null);
	}

	/** A rebase of the app's that a quit left paused: the worktree has no branch, so no pull request shows for it. */
	async function cutShort(repository: string, record: MergeRecord | undefined): Promise<void> {
		if (record?.step !== "rebasing") return;
		const worktree = (await parts.find(repository))?.worktrees.find(each => each.path === record.worktree);
		if (worktree?.detached === true) await save(repository, record.worktree, waiting(record, person("Its rebase was cut short. Finish or abort it in the worktree.")));
	}

	/** Why one worker's pull request waits, or null. */
	function waitsOf({ saved, stop, chosen, readAt }: Look, task: DispatchedWorker, worker: string, pull: PullRequest, record: MergeRecord): Waits | null {
		if (stop !== null) return stop;
		// A conflict its worker was told of is judged by GitHub's read, whatever vouches for the head it left.
		const tried = record.conflict?.sent === true && idle(task) && !followUpsOf(saved).some(each => each.worktree === task.worktree);
		return tried ? null : workerWaits(saved, { task, worker, pull, readAt, idle: idle(task) }, chosen);
	}

	/** The one the app rebased keeps its turn while its checks run again, until it needs the person. */
	function holdsTurn(record: MergeRecord, kept: MergeRecord | undefined, waits: Waits | null): boolean {
		// Also once an earlier look's read of GitHub said it needs them, so it does not take the turn back.
		return record.rebase !== undefined && waits?.person !== true && kept?.waits?.person !== true && record.refused === undefined;
	}

	/** Save why one that waits does, and say whether it still has a place in the order. */
	async function keepWaiting(look: Look, record: MergeRecord, kept: MergeRecord | undefined, waits: Waits, holds: boolean): Promise<boolean> {
		// What GitHub did not answer is timed afresh once it is asked again.
		unread.delete(record.worktree);
		const late = holds && look.stop === null && now() - record.rebase!.at >= PENDING_LIMIT_MILLISECONDS;
		const why = late ? person("Its checks or review did not finish after the rebase.") : waits;
		// Nothing was ever ready of one with no record, and there is nothing to say.
		if (kept !== undefined || why.why !== "") await save(look.repository, record.worktree, waiting(record, why));
		return holds && !late && look.stop === null;
	}

	/**
	 * The open pull request of a worker of the plan, with what was recorded of
	 * it. Null once there is nothing to merge of it now, with that recorded.
	 */
	async function openPull(look: Look, { task: { worktree } }: PlannedWorker): Promise<{ pull: PullRequest; kept: MergeRecord | undefined } | null> {
		const pull = parts.pulls.of(look.repository, worktree).pull;
		const before = mergeRecordOf(look.saved, worktree);
		if (pull === null || pull === undefined) {
			await cutShort(look.repository, before);
			return null;
		}
		const kept = before !== undefined && before.pull === pull.number ? current(before, pull.headCommit) : undefined;
		if (pull.state === "open") return { pull, kept };
		if (pull.state === "merged") await noteMerged(look.repository, kept, pull.headCommit ?? "");
		else if (before !== undefined) await drop(look.repository, worktree);
		return null;
	}

	/** One worker of the plan, its record saved with why it waits, or null when it takes no turn. */
	async function candidate(look: Look, planned: PlannedWorker): Promise<Candidate | null> {
		const open = await openPull(look, planned);
		if (open === null) return null;
		const { repository } = look;
		const { task, row, worker } = planned;
		const { pull, kept } = open;
		const fresh: MergeRecord = kept ?? { worktree: task.worktree, worker, pull: pull.number, url: pull.url, since: now(), conflicts: 0 };
		const record = timed(fresh, look.stop !== null, now());
		if (row.noMerge === true) {
			if (kept !== undefined) await save(repository, task.worktree, settled(record));
			return null;
		}
		const waits = waitsOf(look, task, worker, pull, record);
		const holds = holdsTurn(record, kept, waits);
		// Its place in the order is from when it was ready, not from when it was first seen.
		const since = waits === null && kept?.waits?.why === "" ? now() : record.since;
		const found = { task, worker, pull, since, holds };
		if (waits !== null) return await keepWaiting(look, record, kept, waits, holds) ? { ...found, record: waiting(record, waits) } : null;
		const ready = { ...record, since };
		if (kept === undefined) await save(repository, task.worktree, ready);
		return { ...found, record: settled(ready) };
	}

	/** Each worker of the plan that may take the turn. */
	async function candidates(repository: string, saved: SavedDispatches): Promise<Candidate[]> {
		const look: Look = { repository, saved, stop: paused(saved) ?? await stopped(repository), chosen: await choices(), readAt: parts.pulls.readAt(repository) ?? now() };
		const found: Candidate[] = [];
		for (const planned of plannedWorkers(saved)) {
			const one = await candidate(look, planned);
			if (one !== null) found.push(one);
		}
		return found;
	}

	/** Queue the message about a pull request's conflicts, unless its worker was told too often. */
	async function sendConflict(repository: string, { task: { worktree }, record }: Candidate, facts: MergeFacts): Promise<Turn> {
		const before = record.conflict;
		if (before !== undefined && before.sent !== true) {
			await save(repository, worktree, waiting(record, person("You removed the message about its conflicts.")));
			return "next";
		}
		const { conflict: _conflict, refused: _refused, ...rest } = unrebased(settled(record));
		if (rest.conflicts >= CONFLICT_TRY_LIMIT) {
			const why = `${CONFLICT_TRY_LIMIT} tries did not resolve its conflicts.`;
			// Not rebased into the same conflicts again until something of it changes.
			await save(repository, worktree, { ...waiting(rest, person(why)), refused: { seen: factsSeen(facts), why } });
			return "next";
		}
		const found = (await parts.find(repository))?.worktrees.find(each => each.path === worktree);
		if (found === undefined || found.branch === null) {
			await save(repository, worktree, waiting(record, person("It has conflicts, and its worktree is on no branch.")));
			return "next";
		}
		const base = `${syncTargetOf(found.sync ?? null)?.remote ?? "origin"}/${facts.defaultBranch}`;
		const id = parts.newId();
		const message = { id, worktree, from: "merge" as const, text: conflictMessage(base, facts.head, found.branch) };
		const next: MergeRecord = { ...rest, conflicts: rest.conflicts + 1, conflict: { head: facts.head, message: id }, waits: meanwhile("Its worker resolves conflicts.") };
		const full = await queueFollowUp(parts.saved, repository, message, saved => withMergeRecord(saved, worktree, next));
		if (full !== null) await save(repository, worktree, waiting(record, person(full)));
		else parts.changed(repository);
		return "next";
	}

	/** Merge exactly the commit that was judged, and read back what GitHub then shows. */
	async function merge(repository: string, candidate: Candidate, facts: MergeFacts): Promise<Turn> {
		const { worktree } = candidate.task;
		const record: MergeRecord = { ...settled(candidate.record), step: "merging", command: mergeCommand(facts) };
		await save(repository, worktree, record);
		const stop = await withdrawn(repository, candidate, facts.head);
		if (stop !== null) {
			await save(repository, worktree, waiting(record, stop));
			return "held";
		}
		const attempt = await parts.machine.merge(repository, facts);
		const readBack = () => parts.machine.read(repository, { url: facts.url, head: facts.head, last: null });
		let after = await readBack();
		for (let tries = 1; tries < READ_BACK_TRIES && !(after.ok && after.facts.state === "merged"); tries++) after = await readBack();
		if (after.ok && after.facts.state === "merged") {
			await recordMerged(repository, record, after.facts);
			// So the plan, the cards and `timber crew status` show it merged.
			void parts.readPullRequests(repository).catch(() => {});
			return "held";
		}
		const why = attempt.ok ? "GitHub does not show the merge yet." : displayText(attempt.message, 300);
		await save(repository, worktree, { ...waiting(record, person(why)), refused: { seen: factsSeen(facts), why } });
		return "held";
	}

	/** A step that failed waits for the person, and is not tried again until the pull request changes. */
	async function refuse(repository: string, { task: { worktree } }: Candidate, record: MergeRecord, facts: MergeFacts, message: string): Promise<Turn> {
		const why = displayText(message, 300);
		await save(repository, worktree, { ...waiting(record, person(why)), refused: { seen: factsSeen(facts), why } });
		return "next";
	}

	/** Push the head the app's rebase made, and nothing else. */
	async function push(repository: string, candidate: Candidate, record: MergeRecord, facts: MergeFacts, worktree: Worktree, target: SyncTarget): Promise<Turn> {
		const { from, to } = record.rebase!;
		const command = describeTimberCommand(publishResultArguments(worktree.path, RESULT_FILE_PLACEHOLDER, from));
		await save(repository, worktree.path, { ...settled(record), step: "rebasing", command });
		const stop = await withdrawn(repository, candidate, from);
		if (stop !== null) {
			await save(repository, worktree.path, waiting(record, stop));
			return "held";
		}
		const pushed = await parts.machine.push(repository, worktree.path, { from, to: to!, branch: worktree.branch!, target });
		if (!pushed.ok) return refuse(repository, candidate, record, facts, pushed.message);
		await save(repository, worktree.path, settled({ ...record, rebase: { ...record.rebase!, at: now(), pushed: true } }));
		void parts.readPullRequests(repository).catch(() => {});
		return "held";
	}

	/** The worktree of a candidate with its upstream, or why the app cannot rebase it. */
	async function rebasable(repository: string, path: string, head: string): Promise<{ worktree: Worktree; target: SyncTarget } | string> {
		const worktree = (await parts.find(repository))?.worktrees.find(each => each.path === path);
		const target = syncTargetOf(worktree?.sync ?? null);
		if (worktree === undefined || worktree.branch === null || target === null) return "Its worktree has no branch with an upstream.";
		if (worktree.head === null || !sameCommit(worktree.head, head)) return "Its worktree is not at the pull request's commit.";
		return clean(worktree) ? { worktree, target } : "Its worktree has uncommitted changes.";
	}

	/** Abort what the rebase left paused, and tell the worker to resolve the conflicts. */
	async function conflicted(repository: string, candidate: Candidate, record: MergeRecord, facts: MergeFacts, branch: string): Promise<Turn> {
		const { worktree } = candidate.task;
		if (!await parts.machine.abort(repository, worktree, { branch, head: facts.head })) {
			await save(repository, worktree, waiting(record, person("Its rebase stopped on conflicts and is still paused.")));
			return "next";
		}
		return sendConflict(repository, { ...candidate, record }, facts);
	}

	/** What a `timber rebase` came to. `candidate.record` is the record as it was before it. */
	async function rebased(repository: string, candidate: Candidate, record: MergeRecord, facts: MergeFacts, result: RebaseResult, { worktree, target }: { worktree: Worktree; target: SyncTarget }): Promise<Turn> {
		const before = candidate.record;
		if (result.outcome === "conflicts") return conflicted(repository, candidate, before, facts, worktree.branch!);
		if (result.outcome === "up-to-date") return refuse(repository, candidate, before, facts, "Timber says it is up to date, and GitHub says it is behind.");
		if (result.outcome !== "rebased") return refuse(repository, candidate, before, facts, result.failure.diagnostic);
		const head = (await parts.find(repository))?.worktrees.find(each => each.path === worktree.path)?.head;
		if (head === null || head === undefined) return refuse(repository, candidate, before, facts, "It was rebased, and its new commit could not be read.");
		const made: MergeRecord = { ...record, conflicts: 0, rebase: { ...record.rebase!, to: head } };
		await save(repository, worktree.path, made);
		return push(repository, candidate, made, facts, { ...worktree, head }, target);
	}

	/** Bring a pull request that fell behind up to date: `timber rebase`, then `timber publish` with a lease. */
	async function rebase(repository: string, candidate: Candidate, facts: MergeFacts): Promise<Turn> {
		const { task: { worktree: path }, record: before } = candidate;
		const at = await rebasable(repository, path, facts.head);
		if (typeof at === "string") {
			await save(repository, path, waiting(before, person(at)));
			return "next";
		}
		const saved = await parts.saved.read(repository);
		const onto = ontoOf(at.worktree, at.target.remote, facts.defaultBranch);
		const passed = loopCovers(saved, path) === null ? undefined : loopOf(saved, path)?.state;
		// What the review vouched for is carried only from the head the app's own last rebase made.
		const carried = before.rebase?.to !== undefined && sameCommit(before.rebase.to, facts.head) ? before.reviewed : undefined;
		const reviewed = passed?.kind === "passed" && passed.commit !== undefined && sameCommit(passed.commit, facts.head) ? passed.commit : carried;
		const record: MergeRecord = {
			...unrebased(settled(before)), step: "rebasing", rebase: { from: facts.head, checks: facts.passed, at: now() },
			...(reviewed === undefined ? {} : { reviewed }),
			command: describeTimberCommand(rebaseResultArguments({ worktree: path, onto }, RESULT_FILE_PLACEHOLDER)),
		};
		rebasing.add(path);
		try {
			await save(repository, path, record);
			const stop = await withdrawn(repository, candidate, facts.head);
			if (stop !== null) {
				await save(repository, path, waiting(before, stop));
				return "held";
			}
			const result = await parts.machine.rebase({ repository, worktree: path, onto });
			return await rebased(repository, candidate, record, facts, result, at);
		} finally {
			freed(repository, path);
		}
	}

	/** A rebase of the app's that was not pushed, or was cut short by a quit. Null when the head is to be judged as it is. */
	async function unpushed(repository: string, candidate: Candidate, facts: MergeFacts): Promise<Turn | null> {
		const { task: { worktree: path }, record } = candidate;
		const made = record.rebase;
		if (made === undefined || (made.to !== undefined && sameCommit(facts.head, made.to))) return null;
		// The read right after a push may still show the old head: it is not pushed a second time.
		if (made.pushed === true) {
			const late = now() - made.at >= PENDING_LIMIT_MILLISECONDS;
			return wait(repository, candidate, late ? person("GitHub does not show the pushed commit.") : meanwhile("Waiting for GitHub to show the pushed commit."));
		}
		// The pull request is still at `made.from`: a head somebody else pushed dropped the rebase in `candidate`.
		const at = made.to !== undefined ? await rebasable(repository, path, made.to) : null;
		if (at !== null && typeof at !== "string") {
			rebasing.add(path);
			try {
				return await push(repository, candidate, record, facts, at.worktree, at.target);
			} finally {
				freed(repository, path);
			}
		}
		const local = (await parts.find(repository))?.worktrees.find(each => each.path === path)?.head;
		// Nothing was rewritten: it starts over.
		if (made.to === undefined && local === facts.head) {
			await save(repository, path, unrebased(settled(record)));
			return "held";
		}
		await save(repository, path, waiting(unrebased(record), person("Its rebased commit was not pushed. Push the worktree, or reset it.")));
		return "next";
	}

	/** What a pull request's checks still owe after the app's rebase: every check that had passed, again. */
	function owed({ rebase }: MergeRecord, facts: MergeFacts): Waits | null {
		if (rebase?.to === undefined) return null;
		const missing = rebase.checks.filter(name => !facts.passed.includes(name));
		if (missing.length === 0) return null;
		if (now() - rebase.at < PENDING_LIMIT_MILLISECONDS) return meanwhile("Waiting for its checks to run again.");
		return person(`These checks have not passed since the rebase: ${displayText(missing.join(", "), 300)}.`);
	}

	/** Save why one does not go on. */
	async function wait(repository: string, { task: { worktree }, record, holds }: Candidate, waits: Waits): Promise<Turn> {
		await save(repository, worktree, waiting(record, waits));
		return !waits.person && holds ? "held" : "next";
	}

	/** A pull request GitHub says is over: merged, or closed. */
	async function over(repository: string, { task: { worktree }, record }: Candidate, facts: MergeFacts, merged: boolean): Promise<Turn> {
		if (!merged) {
			await drop(repository, worktree);
			return "next";
		}
		await recordMerged(repository, record, facts);
		void parts.readPullRequests(repository).catch(() => {});
		return "next";
	}

	/** Merge or rebase one GitHub's read bars nothing of, unless a rebase or a refusal comes first. */
	async function go(repository: string, candidate: Candidate, facts: MergeFacts, verdict: MergeVerdict["kind"]): Promise<Turn> {
		const { task: { worktree }, record } = candidate;
		// The head is judged like any other from the next look. One that can be merged ends the tries; one still
		// to be rebased may yet conflict there, and counts on.
		if (record.conflict?.sent === true) {
			const { conflict: _conflict, ...resolved } = record;
			await save(repository, worktree, { ...settled(resolved), conflicts: verdict === "merge" ? 0 : record.conflicts });
			return "next";
		}
		if (record.refused?.seen === factsSeen(facts)) return wait(repository, candidate, person(record.refused.why));
		const { refused: _refused, conflict: _conflict, ...fresh } = record;
		const going = { ...candidate, record: fresh };
		const resumed = await unpushed(repository, going, facts);
		if (resumed !== null) return resumed;
		const pending = owed(fresh, facts);
		if (pending !== null) return wait(repository, going, pending);
		return verdict === "merge" ? merge(repository, going, facts) : rebase(repository, going, facts);
	}

	/** Do what GitHub's read of one candidate says. */
	async function act(repository: string, candidate: Candidate, facts: MergeFacts, verdict: MergeVerdict): Promise<Turn> {
		if (verdict.kind === "again") return unreadable(repository, candidate, verdict.why);
		unread.delete(candidate.task.worktree);
		if (verdict.kind === "merged" || verdict.kind === "closed") return over(repository, candidate, facts, verdict.kind === "merged");
		if (verdict.kind === "wait") return wait(repository, candidate, verdict);
		if (verdict.kind === "conflict") return sendConflict(repository, candidate, facts);
		return go(repository, candidate, facts, verdict.kind);
	}

	/** GitHub gave nothing to go by: wait a while with the turn held, then tell the person and pass it on. */
	async function unreadable(repository: string, { task: { worktree }, record }: Candidate, why: string): Promise<Turn> {
		const since = unread.get(worktree) ?? now();
		unread.set(worktree, since);
		const late = now() - since >= UNREAD_LIMIT_MILLISECONDS;
		await save(repository, worktree, waiting(record, late ? person(why) : meanwhile(why)));
		return late ? "next" : "held";
	}

	/** Read one candidate's pull request on GitHub and do what it says. */
	async function take(repository: string, candidate: Candidate): Promise<Turn> {
		const { pull, record } = candidate;
		const saved = await parts.saved.read(repository);
		const expected = pull.headCommit ?? "";
		const read = await parts.machine.read(repository, { url: pull.url, head: expected, last: mergesOf(saved).last ?? null });
		if (!read.ok) return unreadable(repository, candidate, displayText(read.message, 300));
		// A conflict's worker pushes a head nothing has judged yet.
		const head = record.conflict?.sent === true ? read.facts.head : expected;
		return act(repository, candidate, read.facts, judgeMerge(read.facts, { url: pull.url, number: pull.number, head }));
	}

	/** Read the pull requests again while a worker's may still be merged. */
	function wake(repository: string, saved: SavedDispatches): void {
		const open = saved.crewPlan?.paused !== true && plannedWorkers(saved).some(({ task, row }) =>
			row.noMerge !== true && mergeRecordOf(saved, task.worktree)?.merged !== true && !DONE.has(parts.pulls.of(repository, task.worktree).pull?.state));
		cycle.wake(repository, mergesPlan(saved) && open ? [now() + MERGE_LOOK_MILLISECONDS] : [], () => {
			void parts.readPullRequests(repository).catch(() => {}).then(() => look(repository));
		});
	}

	async function lookNow(repository: string): Promise<void> {
		const saved = await parts.saved.read(repository);
		if (mergesPlan(saved) && await parts.includes(repository)) {
			const ordered = inTurnOrder(await candidates(repository, saved));
			let tried = 0;
			for (const candidate of ordered) {
				tried++;
				// One that only holds its place, as while its checks run again, lets nobody by and does nothing.
				if (candidate.record.waits !== undefined || await take(repository, candidate) === "held") break;
			}
			await clearUntried(repository, ordered.slice(tried));
			await markNext(repository);
		}
		wake(repository, await parts.saved.read(repository));
	}

	/** Those whose turn did not come only wait for it: what an earlier look said of them no longer holds. */
	async function clearUntried(repository: string, untried: readonly Candidate[]): Promise<void> {
		for (const { task: { worktree }, record } of untried) await save(repository, worktree, record);
	}

	/** Say which one is merged next. */
	async function markNext(repository: string): Promise<void> {
		const saved = await parts.saved.read(repository);
		const planned = new Set(plannedWorkers(saved).map(each => each.task.worktree));
		const open = mergesOf(saved).pulls.filter(record => planned.has(record.worktree) && record.merged !== true && (record.waits === undefined || record.rebase !== undefined && !record.waits.person));
		const [first] = inTurnOrder(open.map(record => ({ record, since: record.since, holds: record.rebase !== undefined && record.waits?.person !== true })));
		for (const record of mergesOf(saved).pulls) {
			const next = record === first?.record;
			if ((record.next === true) === next) continue;
			const { next: _next, ...rest } = record;
			await save(repository, record.worktree, next ? { ...rest, next } : rest);
		}
	}

	async function look(repository: string): Promise<void> {
		const saved = await parts.saved.read(repository);
		if (saved.crewPlan?.approved === undefined && saved.merges === undefined) return;
		await turn(repository, () => lookNow(repository).catch(error => {
			// What could not be read or saved is tried again at the next look.
			console.warn(`Merging when ready stopped for a moment: ${messageOf(error)}`);
		}));
	}

	return {
		look,
		lookAll: () => cycle.lookAll(look),
		busy: worktree => rebasing.has(worktree),
		forget: repository => cycle.forget(repository),
	};
}
