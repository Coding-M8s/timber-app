import type { PullRequestState } from "./pull-requests";
import type { ShownStatusKind } from "./session-status";

/**
 * The groups of the Orchestration board (issue 1090): where each worker, a
 * worktree linked to an issue, stands. Pure, and shared, so the desktop's
 * board, its sidebar row, and the phone (issue 1093) group workers by the
 * same rule.
 */
export type WorkerGroup = "needs-you" | "merged" | "pull-request" | "working" | "idle";

/** What the board draws in turn: the groups of workers, and the queued issues, which have no worker yet (issue 1092). */
export type BoardGroup = WorkerGroup | "queued";

/** What decides a worker's group: its newest agent session's status, and its pull request's state. */
export interface WorkerStanding {
	/** The shown status of the worker's newest agent session, or null when it has none, as when its agent sleeps or never started. */
	agent: ShownStatusKind | null;
	/** The state of the worker's pull request, or null when it has none or it could not be read. */
	pullRequest: PullRequestState | null;
	/** Whether an agent in the worktree waits for an answer to `timber crew ask` (issue 1235). */
	asks?: boolean;
}

/**
 * The one group a worker is in. The first rule that fits decides: its agent
 * needs you or asks a question, whatever its pull request says; its pull request is merged; it
 * has an open or draft pull request; its agent works, or runs without
 * reporting a status; and otherwise it is idle, as when its agent is done,
 * ended, asleep, or not started. A pull request closed without merging puts
 * it in neither pull request group.
 */
export function workerGroup({ agent, pullRequest, asks }: WorkerStanding): WorkerGroup {
	if (agent === "needs-you" || asks === true) return "needs-you";
	if (pullRequest === "merged") return "merged";
	if (pullRequest === "open" || pullRequest === "draft") return "pull-request";
	if (agent === "working" || agent === "unknown") return "working";
	return "idle";
}

/** The order the board draws its groups in, top to bottom. */
export const WORKER_GROUP_ORDER: readonly BoardGroup[] = ["needs-you", "pull-request", "working", "queued", "idle", "merged"];

/** Each group's name, as its heading on the board says it. */
export const WORKER_GROUP_NAMES: Readonly<Record<BoardGroup, string>> = {
	"needs-you": "Needs you",
	"pull-request": "Pull request open",
	"working": "Working",
	"queued": "Queued",
	"idle": "Idle",
	"merged": "Merged",
};

const SUMMARY_WORDS: Readonly<Record<BoardGroup, (count: number) => string>> = {
	"needs-you": count => count === 1 ? "1 needs you" : `${count} need you`,
	"pull-request": count => count === 1 ? "1 pull request open" : `${count} pull requests open`,
	"working": count => `${count} working`,
	"queued": count => `${count} queued`,
	"idle": count => `${count} idle`,
	"merged": count => `${count} merged`,
};

/** How many are in each group. */
export function countWorkerGroups(groups: readonly BoardGroup[]): Record<BoardGroup, number> {
	const counts: Record<BoardGroup, number> = { "needs-you": 0, "merged": 0, "pull-request": 0, "working": 0, "queued": 0, "idle": 0 };
	for (const group of groups) counts[group] += 1;
	return counts;
}

/**
 * The board's summary line, in the board's order, leaving out a group with
 * none: "1 needs you, 1 pull request open, 2 working, 1 queued, 1 merged".
 * A queued issue is "queued" in `groups`. "No workers" when there is nothing.
 */
export function describeWorkerSummary(groups: readonly BoardGroup[]): string {
	const counts = countWorkerGroups(groups);
	const parts = WORKER_GROUP_ORDER.flatMap(group => counts[group] === 0 ? [] : [SUMMARY_WORDS[group](counts[group])]);
	return parts.length === 0 ? "No workers" : parts.join(", ");
}
