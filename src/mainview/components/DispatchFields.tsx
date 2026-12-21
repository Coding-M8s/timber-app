import type { Workflow } from "../../shared/workflows";
import { LIMIT_CHOICES, LIMIT_HINT, LIMIT_LABEL, QUEUE_RUNS_TEXT } from "../dispatch-queue-format";

/** The parts that the desktop's Dispatch dialog and the phone's Dispatch screen share. */

/** Workers at once, with its hint. */
export function DispatchLimitField({ limit, disabled, onLimit }: { limit: number; disabled?: boolean; onLimit: (limit: number) => void }) {
	return (
		<div className="field dispatch-limit">
			<label className="field-label" htmlFor="dispatch-limit">{LIMIT_LABEL}</label>
			<select id="dispatch-limit" className="field-input" aria-describedby="dispatch-limit-hint" value={limit} disabled={disabled} onChange={event => onLimit(Number(event.target.value))}>
				{LIMIT_CHOICES.map(choice => <option key={choice} value={choice}>{choice}</option>)}
			</select>
			<span id="dispatch-limit-hint" className="field-hint">{LIMIT_HINT} {QUEUE_RUNS_TEXT}</span>
		</div>
	);
}

/** An issue's workflow choices, none first. */
export function DispatchWorkflowOptions({ workflows }: { workflows: readonly Pick<Workflow, "name">[] }) {
	return (
		<>
			<option value="">None</option>
			{workflows.map(({ name }) => <option key={name} value={name}>{name}</option>)}
		</>
	);
}
