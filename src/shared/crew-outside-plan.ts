import { type CrewRow, issueWorker, rowWorker, sameWorker } from "./crew-plan";
import { type DispatchTask, isFix } from "./dispatch";
import type { SavedDispatches } from "./dispatch-queue";
import { takenOverBy } from "./worker-limit";

/** The worker a queued task or a worker of Dispatch's is, whoever started it. */
export const workerOfTask = (task: DispatchTask) => task.delegated ?? (isFix(task) ? `worker:${task.branch}` : issueWorker(task.tracker, task.key));

/**
 * Why a follow-up of the orchestrator's for a worktree is outside the approved
 * plan (issue 1239), or null inside it: the plan has a task for its worker
 * that was handed out, and the agent there is the task's, or the one that
 * took the worker over at a limit (issue 1247). With no `agent`
 * running to judge, only the worker is. What the words ask for is not judged.
 */
export function whyOutsidePlan(saved: SavedDispatches, worktree: string, agent: string | null): string | null {
	if (saved.crewPlan?.approved === undefined) return "No plan is approved.";
	const row = handedOutRow(saved, worktree);
	if (row === undefined) return "This worker is not in the approved plan.";
	const names = plannedNames(saved, worktree, row);
	if (names.length === 0) return "The person has not picked in its race yet.";
	// An arena's session (issue 1244) runs no saved agent, so it has no name to judge.
	const arenas = agent === "" && row.racers !== undefined && takenOverBy(saved.switches, worktree) === null;
	return agent === null || arenas || names.includes(agent) ? null : `The plan gives this worker to ${names[0]}.`;
}

/**
 * The agent a worker the person approved outside the plan (issue 1529) was
 * approved on, or the one that took it over at a limit, or undefined for a
 * worker never approved so. Null where none is named.
 */
export function approvedAgent({ workers, switches }: SavedDispatches, worktree: string): string | null | undefined {
	const task = workers.find(worker => worker.worktree === worktree);
	return task?.approvedAlone === true ? takenOverBy(switches, worktree) ?? task.agent : undefined;
}

/** The names a message to a worktree's worker is meant for: the agent the person approved alone, else the plan's. */
export function meantNames(saved: SavedDispatches, worktree: string): (string | null)[] {
	const alone = approvedAgent(saved, worktree);
	if (alone !== undefined) return [alone];
	const row = handedOutRow(saved, worktree);
	return row === undefined ? [takenOverBy(saved.switches, worktree)] : plannedNames(saved, worktree, row);
}

/**
 * Why a `timber crew send` to a worktree waits for the person, or null. The
 * approval of a task outside the plan covers its worker while that agent runs
 * there (issue 1529), whatever the plan says. Any other is judged by the plan.
 */
export function whyMessageOutsidePlan(saved: SavedDispatches, worktree: string, agent: string | null): string | null {
	const alone = approvedAgent(saved, worktree);
	if (alone === undefined) return whyOutsidePlan(saved, worktree, agent);
	return agent === null || agent === alone ? null : `You approved this worker for ${alone ?? "another agent"}.`;
}

/**
 * The names the plan's agent may run under in a worktree: the row's agent. A
 * raced row (issue 1244) has one only once the person picked: the kept
 * attempt's label or its saved agent. An arena's own session has no name,
 * which `whyOutsidePlan` allows for.
 */
export function plannedNames({ workers, switches }: SavedDispatches, worktree: string, row: CrewRow): string[] {
	// One that took over at a limit (issue 1247) is the plan's from then on.
	const given = takenOverBy(switches, worktree);
	if (given !== null) return [given];
	if (row.racers === undefined) return [row.agent];
	const task = workers.find(worker => worker.worktree === worktree);
	if (!task?.attempt?.kept) return [];
	return [task.attempt.label, ...(task.agent === null ? [] : [task.agent])];
}

/** The row of the approved plan a worktree's worker was handed out from, or undefined. */
export function handedOutRow({ workers, crewPlan }: SavedDispatches, worktree: string): CrewRow | undefined {
	const task = workers.find(worker => worker.worktree === worktree);
	const worker = task === undefined ? null : workerOfTask(task);
	if (worker === null) return undefined;
	return crewPlan?.approved?.rows.find(candidate => {
		const named = rowWorker(candidate);
		return candidate.delegatedBy !== undefined && named !== null && sameWorker(named, worker);
	});
}
