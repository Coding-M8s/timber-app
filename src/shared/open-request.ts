/**
 * The checks of a request to open a terminal session that the main process
 * (../bun/terminals-parts.ts) and the mock engine
 * (../mainview/engine/mock-terminals.ts) make alike.
 */
import { type OpenTerminalRequest, type OpenTerminalResult, pasteProblem } from "./terminal";
import { isWorkflowName } from "./workflows";

/** A request `open` turns down, with the answer it gives. */
export type OpenRefusal = { ok: false; result: OpenTerminalResult };

/** A review from the window, as the prompt chop it becomes: pasted with no Enter. */
export type ReviewChop = { kind: "prompt"; text: string; review: true };

/** Whether the request also asks for Timber setup, an arena attempt, or a workflow's agent. */
export const startsOther = (request: OpenTerminalRequest) =>
	request.timberWorktreeSetup !== undefined || request.arenaAttempt !== undefined || request.workflowAgent !== undefined;

/**
 * A review from the window goes to a fresh agent from Settings only, as a
 * prompt with no Enter, and never with another chop. Answers the chop to
 * start with.
 */
export function reviewChopOf<Chop>(request: OpenTerminalRequest, chop: Chop | undefined): { ok: true; chop: Chop | ReviewChop | undefined } | OpenRefusal {
	if (request.review === undefined) return { ok: true, chop };
	const fresh = chop === undefined && typeof request.agent === "string" && !startsOther(request) && request.resume === undefined && request.restore === undefined;
	if (!fresh) return { ok: false, result: { outcome: "failed", message: "A review goes to a new agent from Settings only. Nothing was started." } };
	const problem = pasteProblem(request.review);
	if (problem !== null) return { ok: false, result: { outcome: "failed", message: `The review cannot be pasted: ${problem} Nothing was started.` } };
	return { ok: true, chop: { kind: "prompt", text: request.review, review: true } };
}

/** Only names are read from a request for a workflow's agent, the workflow's and the pick's: the command comes from Timber. */
export function workflowRequestReadable(request: OpenTerminalRequest): boolean {
	const workflowAgent = request.workflowAgent;
	if (workflowAgent === undefined) return true;
	return typeof workflowAgent === "object" && workflowAgent !== null && isWorkflowName(workflowAgent.workflow)
		&& (workflowAgent.agent === undefined || typeof workflowAgent.agent === "string")
		&& request.agent === undefined && request.timberWorktreeSetup === undefined && request.arenaAttempt === undefined;
}
