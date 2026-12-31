import { type ApprovedPlan, type CrewRow, type WorkerPull, rowWorker, sameWorker } from "./crew-plan";
import { workerOfTask } from "./crew-outside-plan";
import { type DispatchState, type DispatchTask, notStartedWorkers } from "./dispatch";
import { isRacing } from "./race-attempt";

/** Where an approved row stands. `queued` has the queue's words for it, and `unmade` neither waits nor has a worker. */
export type RowStanding =
	| { kind: "not-handed-out" | "racing" | "pick" | "failed" | "unmade" | "finished" | "running" }
	| { kind: "queued"; held: string | undefined };

/** An approved row's standing, read by its words and by what a phone's clear counts (issue 1560). */
export function rowStanding(row: CrewRow, dispatches: DispatchState | undefined): RowStanding {
	if (row.delegatedBy === undefined) return { kind: "not-handed-out" };
	const worker = rowWorker(row)!;
	const is = (task: DispatchTask) => workerOfTask(task) === worker;
	const queued = dispatches?.queue.find(is);
	if (queued !== undefined) return { kind: "queued", held: queued.held };
	// A race (issue 1244) has a worker for each agent until the person picks, and one that did not start is not the row's failure.
	const made = dispatches?.workers.find(is);
	const racing = dispatches?.workers.filter(worker => is(worker) && isRacing(worker)) ?? [];
	if (racing.length > 0) return { kind: racing.every(worker => worker.attempt!.stopped === true) ? "pick" : "racing" };
	if (dispatches !== undefined && notStartedWorkers(dispatches).includes(worker)) return { kind: "failed" };
	if (made === undefined) return { kind: "unmade" };
	return { kind: made.place === undefined ? "finished" : "running" };
}

/**
 * Whether a task of an approved plan still needs the orchestrator: it is not
 * handed out, has not started or ended, or its pull request waits to be ready.
 */
function rowUnderWay(row: CrewRow, dispatches: DispatchState, pulls: readonly WorkerPull[]): boolean {
	const { kind } = rowStanding(row, dispatches);
	if (kind !== "finished" && kind !== "running" && kind !== "unmade") return true;
	const worker = rowWorker(row)!;
	const state = pulls.find(each => sameWorker(each.worker, worker))?.state;
	if (state === undefined) return kind === "running";
	return state === "running" || state === "opened" || state === "stuck";
}

/**
 * Whether an approved plan's work is not finished (issue 1557), which is when
 * no other chat can be picked as the orchestrator. The window and the engine
 * ask the same.
 */
export function planUnderWay(approved: ApprovedPlan | null, dispatches: DispatchState | undefined, pulls: readonly WorkerPull[] = []): boolean {
	if (approved === null) return false;
	// Before Dispatch was read, nothing says a task is finished.
	if (dispatches === undefined) return approved.rows.length > 0;
	return approved.rows.some(row => rowUnderWay(row, dispatches, pulls));
}
