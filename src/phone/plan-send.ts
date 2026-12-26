import type { CrewAskDecision, CrewPauseRequest, CrewPlanDecision } from "../shared/crew-plan";
import type { PhoneEngine } from "../shared/phone/methods";
import { type Sent, sent } from "./dispatch-send";

/**
 * Sends a decision on the orchestrator's plan, or Pause, once (issue 1243), as
 * a dispatch is sent (./dispatch-send.ts): nothing is sent again by itself.
 */

export const sendPlanDecision = (engine: Pick<PhoneEngine, "decideCrewPlan">, decision: CrewPlanDecision): Promise<Sent> => sent(engine.decideCrewPlan(decision));
export const sendPlanTask = (engine: Pick<PhoneEngine, "decideCrewTask">, decision: CrewAskDecision): Promise<Sent> => sent(engine.decideCrewTask(decision));
export const sendPlanPause = (engine: Pick<PhoneEngine, "pauseCrew">, request: CrewPauseRequest): Promise<Sent> => sent(engine.pauseCrew(request));
