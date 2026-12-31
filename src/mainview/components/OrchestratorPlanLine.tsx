import { PICKER_TEXT } from "../orchestrator-pick-format";
import { planWaits } from "../orchestration-state";
import { useAppState, useStore } from "../store/react";

/** Above the orchestrator's chat (issue 1557): what waits for the person about its plan, which is decided on the board. */
export function OrchestratorPlanLine({ repository }: { repository: string }) {
	const store = useStore();
	const waits = planWaits(useAppState().crewPlans[repository]);
	if (waits.length === 0) return null;
	return (
		<div className="orchestrator-plan-line" role="status">
			<span className="orchestrator-plan-line-text">{waits.map(wait => wait.text.replace(/(?<!\.)\.$/, "")).join(". ")}</span>
			<button type="button" className="text-button" onClick={() => store.openOrchestration(repository)}>{PICKER_TEXT.planLine}</button>
		</div>
	);
}
