import type { CrewAskDecision, CrewPauseRequest, CrewPlanDecision } from "../shared/crew-plan";
import type { PhoneEngine } from "../shared/phone/methods";
import { type Sent, sent } from "./dispatch-send";
import { NOT_CONNECTED } from "./socket-engine";

/**
 * Sends a decision on the orchestrator's plan, or Pause, once (issue 1243), as
 * a dispatch is sent (./dispatch-send.ts): nothing is sent again by itself.
 */

export const sendPlanDecision = (engine: Pick<PhoneEngine, "decideCrewPlan">, decision: CrewPlanDecision): Promise<Sent> => sent(engine.decideCrewPlan(decision));
export const sendPlanTask = (engine: Pick<PhoneEngine, "decideCrewTask">, decision: CrewAskDecision): Promise<Sent> => sent(engine.decideCrewTask(decision));
export const sendPlanPause = (engine: Pick<PhoneEngine, "pauseCrew">, request: CrewPauseRequest): Promise<Sent> => sent(engine.pauseCrew(request));

/** Said after a clear with no answer (issue 1560). */
export const CLEAR_UNKNOWN = "It is not known whether the plan was cleared. Look at it again when the board has read it.";

/** Clears the approved plan the sheet was opened for, once (issue 1560). */
export async function sendPlanClear(engine: Pick<PhoneEngine, "decideCrewPlan">, { repository, planId }: { repository: string; planId: string }): Promise<Sent> {
	const result = await sent(engine.decideCrewPlan({ repository, planId, decision: "clear" }), CLEAR_UNKNOWN);
	return result.outcome === "refused" && result.message === NOT_CONNECTED ? { outcome: "refused", message: `${NOT_CONNECTED} Nothing was cleared.` } : result;
}
