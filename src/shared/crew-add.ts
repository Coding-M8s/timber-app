import { choiceOf, readModelChoice } from "./agent-model";
import { type CrewAddRequest, type CrewRow, type RowIssue, parseWorker, sameBrief } from "./crew-plan";
import type { Role } from "./crews";
import { briefTitle } from "./quick-fix";
import { isFields } from "./timber-record";

/**
 * A task a session asked to have in the plan with `timber crew add` (issue
 * 1343), and the person's answer to it. Pure: what an answer may hold, the
 * task it makes, and what the asking session is told. The work itself is
 * ./crew-add-runner.ts.
 */

export const ADD_REQUEST_TEXT = {
	noOrchestrator: "No orchestrator runs in this repository. Start one from its tile on the Orchestration board, then ask again.",
	proposed: "It is in the plan that waits for the person's approval.",
	asked: "It waits for the person as a task outside the plan already.",
	replaced: "A newer request replaced this one.",
	gone: "This request is gone.",
	unlisted: "Timber could not list the repository. Try again.",
	long: "The plan would be too long to send to the orchestrator. Shorten the brief.",
} as const;

/** What the person decided. `running` is whether the card showed a worker that runs already. */
export type AddAnswer =
	| { approve: false; reason: string }
	/** `hold` is "Do not merge this one" (issue 1554), ticked as it was added. */
	| { approve: true; running: true; hold?: true }
	| { approve: true; running: false; brief: string; agent: string; model?: string; effort?: string; fallback?: Role };

/** An answer as it crossed the bridge, its shape checked, or null. The task it makes is checked as a plan's row is. */
export function readAddAnswer(value: unknown, reasonLimit: (reason: unknown) => reason is string): AddAnswer | null {
	if (!isFields(value)) return null;
	const { approve, running, reason, brief, agent, fallback } = value;
	if (approve === false) return reasonLimit(reason) ? { approve, reason } : null;
	if (approve !== true) return null;
	if (running === true) return { approve, running, ...(value.hold === true ? { hold: true as const } : {}) };
	const choice = readModelChoice(value);
	if (running !== false || typeof brief !== "string" || typeof agent !== "string" || choice === null) return null;
	return { approve, running, brief, agent, ...choice, ...(isFields(fallback) ? { fallback: fallback as unknown as Role } : {}) };
}

/** The issue or the branch a request's task is for. A bare key names no tracker, and no request is saved with one. */
function requestIssue(worker: string): RowIssue {
	const selector = parseWorker(worker)!;
	return "name" in selector ? { kind: "none", branch: selector.name } : { kind: "use", tracker: selector.tracker ?? "github", key: selector.key };
}

/** The task a request is as the person has it now. */
export function requestRow(request: CrewAddRequest, edited: Pick<CrewAddRequest, "brief" | "agent" | "model" | "effort" | "fallback">, id: number): CrewRow {
	const { brief, agent, fallback } = edited;
	const issue = requestIssue(request.worker);
	const title = issue.kind === "none" && brief.trim() !== "" ? briefTitle(brief) : request.worker;
	return { id, title, brief, issue, agent, ...choiceOf(edited), ...(fallback === undefined ? {} : { fallback }) };
}

const takesOver = (role: Role | undefined) => role === undefined ? "" : [role.agent, role.model, role.effort].join("\n");

/** What the person changed of what was asked, in words for the asking session, or "" for nothing. */
export function addChanges(request: CrewAddRequest, row: CrewRow): string {
	const changes = [
		request.brief === "" ? "The person wrote the brief." : sameBrief(request.brief, row.brief) ? null : "The person edited the brief.",
		request.agent === row.agent ? null : `The person gave it to ${row.agent}.`,
		request.model === row.model && request.effort === row.effort ? null : "The person changed the model or effort.",
		takesOver(request.fallback) === takesOver(row.fallback) ? null : "The person changed who takes over at a plan limit.",
	];
	return changes.filter(change => change !== null).join(" ");
}
