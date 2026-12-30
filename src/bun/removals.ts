import { randomUUID } from "node:crypto";
import { BEING_REMOVED_ALREADY } from "../shared/removals";
import { worktreeLabel } from "../shared/worktree-label";
import { messageOf } from "../shared/error-message";
import { REMOVAL_OUTPUT_LIMIT, failureText } from "../shared/failure-text";
import type { Repository } from "../shared/model";
import type { EndedRemovals, PhoneRemovals, RemovalRow, StartRemovals, StartRemovalsResult } from "../shared/removals";
import { type DoneApplyRequest, type DoneApplyResult, type DoneReviewOutcome, doneRemovedWorktree, reviewsNotDone } from "../shared/timber-done";
import type { WhyNot } from "./repository-list";

/**
 * The one record of which worktrees are being removed (issue 1346), and the
 * queue of the phones' Clean up merged. One instance for the app, so a run
 * outlives its phone's connection and a bridge that stops and starts.
 *
 * - A removal holds its worktree from before Timber starts until it ends,
 *   whoever asked: the window's Done, a phone's Done, or the queue. A second
 *   one is refused here, before it uses up its preview.
 * - The queue removes one worktree at a time, across repositories and phones.
 * - What the window has running or waiting is only as it last said
 *   (`windowRemoving`). It refuses phones, never the window itself.
 * - A send of a review's decisions is refused for a worktree anyone removes or
 *   has waiting (`holds`, issue 1603), and so is a phone's start of a session
 *   there, or its run of a chop (issue 1623).
 * - Everything is in memory: quitting the app ends a run and loses its result.
 */

/** How many removals of all phones may wait at once. A preview holds for a few minutes, so more would not get their turn. */
export const MAX_WAITING_REMOVALS = 64;

/** How many ends one phone keeps until it dismisses them. The oldest go first. */
const MAX_ENDED = 10;

const NO_LONGER_PAIRED = "This phone is no longer paired.";

export interface RemovalSources {
	/** A phone's Done of one worktree (./phone-removal.ts), with every check it makes. `whyNot` is asked right before Timber starts. */
	apply(request: DoneApplyRequest, whyNot: WhyNot): Promise<DoneApplyResult>;
	/** Whether the preview of this id says the removal may delete the branch's review. Asked before `apply` uses the preview up. */
	mayDeleteReview(preview: string): boolean;
	/** Whether this phone is still paired. */
	paired(deviceId: string): boolean;
	/** Why no phone's removal may start now, such as the permission being off, or null. */
	whyStopped(): string | null;
	/** The repository as the list has it, to name what a run removes. */
	describe(repository: string): Promise<Pick<Repository, "name" | "worktrees"> | null>;
	/** A queued removal ended, however it ended: the repository is read again. */
	settled(repository: string): void;
	tellWindow(): void;
	tellPhones(): void;
}

export interface Removals {
	/** Run `work`, which removes the worktree, holding it meanwhile. Refused, with nothing run, when another removal holds it. */
	run(request: { repository: string; path: string }, by: "window" | "phone", work: () => Promise<DoneApplyResult>): Promise<DoneApplyResult>;
	/** Queue a phone's removals. */
	start(deviceId: string, request: StartRemovals): StartRemovalsResult;
	/** What the window runs or has waiting, all of it, each time it changes. */
	windowRemoving(rows: readonly RemovalRow[]): void;
	/** Whether the worktree waits to be removed or is being removed, the window's own included, whoever asks. */
	holds(repository: string, path: string): boolean;
	/** The phones' removals that wait or run, which the window draws beside its own. */
	phoneRows(): RemovalRow[];
	read(deviceId: string): PhoneRemovals;
	dismiss(deviceId: string, id: string): void;
	/** A phone was removed or a switch turned off: end every waiting removal that may not start now. */
	recheck(): void;
}

interface Run {
	id: string;
	deviceId: string;
	repository: string;
	listed: Promise<Pick<Repository, "name" | "worktrees"> | null>;
	left: number;
	removed: number;
	failures: { path: string; problem: string }[];
	reviews: { path: string; review: DoneReviewOutcome; asked: boolean }[];
}

interface Item {
	run: Run;
	path: string;
	preview: string;
	status: RemovalRow["status"];
}

const keyOf = (repository: string, path: string) => `${repository}\0${path}`;
const rowOf = (item: Item): RemovalRow => ({ repository: item.run.repository, path: item.path, status: item.status });

export function createRemovals(sources: RemovalSources): Removals {
	/** The queue, in order. An item leaves it once it ended. */
	let queue: Item[] = [];
	/** The worktrees `run` holds now. */
	const claims = new Map<string, { row: RemovalRow; by: "window" | "phone" }>();
	let windowRows: readonly RemovalRow[] = [];
	const ended = new Map<string, EndedRemovals[]>();
	let working = false;

	/** A callback that throws, such as a send over a socket that just closed, must not stop the queue or keep a claim. */
	const quietly = (callback: () => void) => {
		try {
			callback();
		} catch (error) {
			console.warn(`A removal's news was not passed on: ${messageOf(error)}`);
		}
	};
	const tellPhones = () => quietly(() => sources.tellPhones());
	const tellBoth = () => {
		quietly(() => sources.tellWindow());
		tellPhones();
	};
	const queued = (repository: string, path: string) => queue.some(item => item.run.repository === repository && item.path === path);
	const held = (repository: string, path: string, by: "window" | "phone") =>
		claims.has(keyOf(repository, path)) || queued(repository, path) || (by === "phone" && windowRows.some(row => row.repository === repository && row.path === path));
	const whyNot = (deviceId: string): string | null => sources.paired(deviceId) ? sources.whyStopped() : NO_LONGER_PAIRED;

	async function finish(run: Run): Promise<void> {
		const listed = await run.listed;
		if (!sources.paired(run.deviceId)) return;
		const label = (path: string) => {
			const worktree = listed?.worktrees.find(each => each.path === path);
			return worktree ? worktreeLabel(worktree) : path;
		};
		const end: EndedRemovals = {
			id: run.id,
			repository: run.repository,
			name: listed?.name ?? run.repository,
			removed: run.removed,
			failures: run.failures.map(({ path, problem }) => ({ label: label(path), problem })),
			reviews: run.reviews.flatMap(({ path, review, asked }) => reviewsNotDone(label(path), review, asked)),
		};
		ended.set(run.deviceId, [...ended.get(run.deviceId) ?? [], end].slice(-MAX_ENDED));
		tellPhones();
	}

	function end(item: Item, problem: string | null): void {
		queue = queue.filter(each => each !== item);
		const { run } = item;
		if (problem === null) run.removed += 1;
		else run.failures.push({ path: item.path, problem });
		run.left -= 1;
		if (run.left === 0) void finish(run);
	}

	/** Removes the item's worktree: null, or why it was not removed. What became of its review is kept for the run's end. */
	async function remove({ run, path, preview }: Item): Promise<string | null> {
		const reason = whyNot(run.deviceId);
		if (reason !== null) return reason;
		try {
			const asked = sources.mayDeleteReview(preview);
			const result = await sources.apply({ repository: run.repository, path, preview }, () => whyNot(run.deviceId));
			if (result.review) run.reviews.push({ path, review: result.review, asked });
			// A review the remote would not delete fails the run of a worktree that is gone (`doneRemovedWorktree`).
			return result.outcome === "removed" || doneRemovedWorktree(result) ? null : failureText(result.failure, REMOVAL_OUTPUT_LIMIT);
		} catch (error) {
			return `The removal did not answer, so what it did is unknown: ${messageOf(error)}`;
		}
	}

	async function work(): Promise<void> {
		if (working) return;
		working = true;
		for (let item = queue[0]; item !== undefined; item = queue[0]) {
			item.status = "removing";
			tellBoth();
			end(item, await remove(item));
			quietly(() => sources.settled(item.run.repository));
			tellBoth();
		}
		working = false;
	}

	return {
		async run({ repository, path }, by, remove) {
			if (held(repository, path, by)) return { outcome: "failed", ran: false, failure: { command: null, diagnostic: BEING_REMOVED_ALREADY, output: null } };
			const key = keyOf(repository, path);
			claims.set(key, { row: { repository, path, status: "removing" }, by });
			const told = by === "phone" ? tellBoth : tellPhones;
			told();
			try {
				return await remove();
			} finally {
				claims.delete(key);
				told();
			}
		},
		start(deviceId, { repository, worktrees }) {
			const stopped = whyNot(deviceId);
			if (stopped !== null) return { outcome: "refused", message: stopped };
			if (queue.length + worktrees.length > MAX_WAITING_REMOVALS) return { outcome: "refused", message: `The desktop has ${queue.length} removals waiting already. Try again when some have ended.` };
			const run: Run = { id: randomUUID(), deviceId, repository, listed: sources.describe(repository).catch(() => null), left: worktrees.length, removed: 0, failures: [], reviews: [] };
			for (const { path, preview } of worktrees) {
				if (held(repository, path, "phone")) {
					run.failures.push({ path, problem: BEING_REMOVED_ALREADY });
					run.left -= 1;
				} else queue.push({ run, path, preview, status: "waiting" });
			}
			if (run.left === 0) void finish(run);
			tellBoth();
			void work();
			return { outcome: "started" };
		},
		windowRemoving(rows) {
			windowRows = rows;
			tellPhones();
		},
		holds: (repository, path) => held(repository, path, "phone"),
		phoneRows: () => [...queue.map(rowOf), ...[...claims.values()].filter(claim => claim.by === "phone").map(claim => claim.row)],
		read(deviceId) {
			const rows = new Map<string, RemovalRow>();
			// The queue last, so its status stands over what the window or a claim says of the same worktree.
			for (const row of [...windowRows, ...[...claims.values()].map(claim => claim.row), ...queue.map(rowOf)]) rows.set(keyOf(row.repository, row.path), row);
			return { active: [...rows.values()], ended: ended.get(deviceId) ?? [] };
		},
		dismiss(deviceId, id) {
			ended.set(deviceId, (ended.get(deviceId) ?? []).filter(run => run.id !== id));
			tellPhones();
		},
		recheck() {
			for (const deviceId of [...ended.keys()]) if (!sources.paired(deviceId)) ended.delete(deviceId);
			for (const item of queue.filter(each => each.status === "waiting")) {
				const reason = whyNot(item.run.deviceId);
				if (reason !== null) end(item, reason);
			}
			tellBoth();
		},
	};
}
