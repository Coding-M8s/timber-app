import { NOT_ADDED, judgeAdd } from "../shared/crew-added";
import { issueWorker, rowWorker, sameWorker } from "../shared/crew-plan";
import { workerOfTask } from "../shared/crew-outside-plan";
import type { Worktree } from "../shared/model";
import { type AppState, sleepsAnAgent } from "./store/state";

/** Whether a worker is in the orchestrator's plan, or may be added to it (issue 1341). Pure. */

export const MEMBERSHIP_TEXT = {
	add: "Add to plan",
	confirm: "Add it",
	cancel: "Cancel",
	remove: "Remove from plan",
	removeTitle: "Nothing is stopped. The orchestrator hears no more of it.",
	added: "In the orchestrator's plan.",
	running: "Running workers",
} as const;

export type Membership =
	| { kind: "added"; worker: string }
	| { kind: "addable" }
	/** It cannot be added: handed out already, or for `why`. */
	| { kind: "not"; why: string };

type Sources = Pick<AppState, "dispatches" | "crewPlans" | "terminals" | "savedChips" | "settledChips" | "arenas">;

/** The name of the added worker in a worktree, by its record or by its row, or null. */
function addedName(state: Sources, repository: string, { path, issue }: Pick<Worktree, "path" | "issue">): string | null {
	const record = state.dispatches[repository]?.workers.find(worker => worker.worktree === path);
	if (record !== undefined) return record.added === undefined ? null : workerOfTask(record);
	if (issue?.kind !== "linked") return null;
	const worker = issueWorker(issue.tracker, issue.key);
	const row = state.crewPlans[repository]?.approved?.rows.find(each => each.added !== undefined && sameWorker(rowWorker(each) ?? "", worker));
	// One with a record in another worktree is that one's.
	return row === undefined || state.dispatches[repository]?.workers.some(each => sameWorker(workerOfTask(each), worker)) ? null : worker;
}

/** Null where there is nothing to say: the board is not read yet, or the worktree is no worker. */
export function membershipOf(state: Sources, repository: string, worktree: Pick<Worktree, "id" | "path" | "issue">): Membership | null {
	const dispatches = state.dispatches[repository];
	if (dispatches === undefined) return null;
	const added = addedName(state, repository, worktree);
	if (added !== null) return { kind: "added", worker: added };
	const judged = judgeAdd({
		repository, saved: { workers: dispatches.workers, queue: dispatches.queue }, rows: state.crewPlans[repository]?.approved?.rows ?? [],
		sessions: state.terminals.filter(session => session.repository === repository), asleep: sleepsAnAgent(state, worktree.id), arenas: state.arenas[repository],
	}, worktree);
	if (judged.ok) return { kind: "addable" };
	return judged.why === NOT_ADDED.notWorker ? null : { kind: "not", why: judged.why };
}
