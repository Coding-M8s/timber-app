import type { FinishOperationRequest, FinishOperationResult, ResolveConflictRequest, ResolveConflictResult } from "../shared/conflicts";
import { type ConflictSheet, describeFinished, describeResolved } from "../shared/conflict-sheets";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { ActionOutcome } from "./action-plan";

/**
 * Running a conflict action from the phone's Changes tab (issue 817): what
 * each sheet says and sends is ../shared/conflict-sheets.ts, the window's too.
 */

/** How a sheet's action ended: closed with a line over the list, or kept open with why it did not work. */
export type ConflictRun = { done: true; note: string } | { done: false; outcome: ActionOutcome };

const stopped = (tone: "refused" | "failed", text: string): ConflictRun => ({ done: false, outcome: { tone, title: null, text, files: [], link: null, shell: false } });

function finishRun(request: FinishOperationRequest, result: FinishOperationResult): ConflictRun {
	if (result.outcome === "refused" || result.outcome === "failed") return stopped(result.outcome, result.message);
	return { done: true, note: describeFinished(request, result) };
}

function resolveRun(request: ResolveConflictRequest, result: ResolveConflictResult): ConflictRun {
	return result.outcome === "written" ? { done: true, note: describeResolved(request) } : stopped(result.outcome, result.message);
}

/** Runs a sheet's action on the desktop and says how it ended. An error, such as no answer, is a failure in its own words. */
export async function runConflict(engine: Pick<PhoneEngine, "resolveConflict" | "finishOperation">, { action }: ConflictSheet): Promise<ConflictRun> {
	try {
		return action.kind === "resolve"
			? resolveRun(action.request, await engine.resolveConflict(action.request))
			: finishRun(action.request, await engine.finishOperation(action.request));
	} catch (error) {
		return stopped("failed", messageOf(error));
	}
}
