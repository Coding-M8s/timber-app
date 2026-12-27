import { type CrewRow, fallbackNote } from "../../shared/crew-plan";
import { programByName } from "../../shared/dispatch-offer";
import type { RowChange } from "../crew-plan-format";
import { type PlanAgents, askedModel } from "../crew-plan-rows";
import { ModelEffortFields } from "./DispatchFields";
import { agentOptionLabel } from "./worktree-modes/agent-choice";

export const FALLBACK_LABEL = "If it hits its limit";
export const ASK_AT_LIMIT = "Ask me";

export interface PlanAgentFieldsProps {
	row: CrewRow;
	/** How a screen reader names the task, such as "task 2". */
	of: string;
	from: PlanAgents;
	/** The class of the fields together, and of a line that says what the command fixes. */
	className: string;
	noteClass: string;
	disabled?: boolean;
	edit: (change: RowChange) => void;
}

/** The agent of a plan's task, with the Model and Effort it takes, in the window and on a phone. */
export function PlanAgentFields({ row, of, from, className, noteClass, disabled = false, edit }: PlanAgentFieldsProps) {
	const { agents, locations, signIns } = from;
	const pick = askedModel(row, from)?.pick ?? null;
	// An agent deleted since the plan was made stays on the list, so the field never shows another in its place.
	const unsaved = row.agent !== "" && !agents.some(agent => agent.name === row.agent);
	const fallback = row.fallback?.agent ?? "";
	const note = row.fallback === undefined ? "" : fallbackNote(row.agent, row.fallback, { agents, programOf: programByName, kinds: from.kinds });
	return (
		<div className={className}>
			<select className="field-input" aria-label={`Agent for ${of}`} value={row.agent} disabled={disabled} onChange={event => edit({ agent: event.target.value })}>
				{row.agent === "" && <option value="">Pick an agent</option>}
				{agents.map(agent => <option key={agent.name} value={agent.name}>{agentOptionLabel(agent, locations, signIns)}</option>)}
				{unsaved && <option value={row.agent}>{`${row.agent} (not saved)`}</option>}
			</select>
			{pick !== null && (
				<ModelEffortFields
					pick={pick} model={row.model ?? ""} modelLabel={`Model for ${of}`} effortLabel={`Effort for ${of}`} noteClass={noteClass} effortClass="field-input" disabled={disabled}
					onModel={model => edit({ model: model === "" ? undefined : model, effort: undefined })} onEffort={effort => edit({ effort: effort === "" ? undefined : effort })}
				/>
			)}
			<label className="plan-fallback">
				<span className={noteClass}>{FALLBACK_LABEL}</span>
				<select className="field-input" aria-label={`${FALLBACK_LABEL}, ${of}`} value={fallback} disabled={disabled} onChange={event => edit({ fallback: event.target.value === "" ? undefined : { agent: event.target.value } })}>
					<option value="">{ASK_AT_LIMIT}</option>
					{agents.filter(agent => agent.name !== row.agent).map(agent => <option key={agent.name} value={agent.name}>{agentOptionLabel(agent, locations, signIns)}</option>)}
					{fallback !== "" && !agents.some(agent => agent.name === fallback && agent.name !== row.agent) && <option value={fallback}>{fallback}</option>}
				</select>
			</label>
			{note !== "" && <span className={noteClass}>{note}</span>}
		</div>
	);
}
