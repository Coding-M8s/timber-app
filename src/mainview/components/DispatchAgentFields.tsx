import type { AgentSetting } from "../../shared/agent";
import type { AgentLocation } from "../../shared/agent-lookup";
import type { AgentSignIn } from "../../shared/agent-sign-in";
import type { NotOffered } from "../../shared/dispatch-offer";
import { DEFAULT_EFFORT, type PlannedStart, describeFixedEffort, describeFixedModel, describeUnlisted } from "../dispatch-format";
import type { ModelFields } from "../dispatch-models";
import { agentOptionLabel } from "./worktree-modes/agent-choice";
import { WORKFLOW_AGENT_OPTION, pickOfOption } from "./worktree-modes/dialog-controller";
import { ModelField } from "./worktree-modes/model-field";

/** A Dispatch row's Agent, Model, and Effort fields, for an issue (DispatchDialog.tsx) and a typed task (DispatchTasks.tsx). */

interface DispatchAgentFieldsProps {
	start: PlannedStart;
	/** What a screen reader calls each field. */
	label: (field: "Agent" | "Model" | "Effort") => string;
	disabled: boolean;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	signIns: readonly AgentSignIn[] | null;
	/** The saved agents Dispatch does not offer (issue 1232). */
	notOffered: readonly NotOffered[];
	/** A saved agent's name, null for the workflow's own, or undefined for none. */
	onAgent: (agent: string | null | undefined) => void;
	onFields: (fields: ModelFields) => void;
}

/** The Agent field's value: the workflow's own, a saved agent, or the empty one while none is chosen. */
const agentValue = ({ plan }: PlannedStart) => plan.source === "workflow" ? WORKFLOW_AGENT_OPTION : plan.agent?.name ?? "";

/** The workflow's own agent is offered while the workflow sets one. */
function agentField({ start, label, disabled, agents, locations, signIns, notOffered, onAgent }: DispatchAgentFieldsProps) {
	const { plan } = start;
	const barred = new Set(notOffered.map(agent => agent.name));
	// One the row already comes to, the repository's default, stays in the list, so no other shows as chosen.
	const listed = agents.filter(agent => !barred.has(agent.name) || agent.name === agentValue(start));
	const own = plan.source === "workflow" ? plan : plan.source === "override" ? plan.decided : null;
	return (
		<select className="field-input" aria-label={label("Agent")} value={agentValue(start)} disabled={disabled} onChange={event => onAgent(event.target.value === WORKFLOW_AGENT_OPTION ? null : pickOfOption(event.target.value) ?? undefined)}>
			{own !== null && <option value={WORKFLOW_AGENT_OPTION}>{own.kind === "command" ? "The workflow's agent" : "None, as the workflow says"}</option>}
			{agentValue(start) === "" && <option value="">None</option>}
			{listed.map(agent => <option key={agent.name} value={agent.name} disabled={barred.has(agent.name)}>{agentOptionLabel(agent, locations, signIns)}</option>)}
		</select>
	);
}

/**
 * The Model and Effort fields, under the agent, or what the command fixes in
 * their place (issue 1226). A level belongs to its model, so another model
 * starts at its own.
 */
function modelFields({ start: { model: pick }, label, onFields }: DispatchAgentFieldsProps) {
	if (pick === null) return null;
	const set = (next: Partial<ModelFields>) => onFields({ ...pick.fields, ...next });
	return (
		<>
			{pick.fixedModel === null
				? <ModelField value={pick.fields.model} onChange={model => set({ model, effort: "" })} suggestions={pick.suggestions} toolName={pick.name} disabled={false} placeholder={pick.placeholder} ariaLabel={label("Model")} unmatched={describeUnlisted(pick.name)} />
				: <span className="dispatch-note">{describeFixedModel(pick.fixedModel)}</span>}
			{pick.fixedEffort !== null && <span className="dispatch-note">{describeFixedEffort(pick.fixedEffort)}</span>}
			{pick.levels.length > 0 && (
				<select className="field-input dispatch-effort" aria-label={label("Effort")} value={pick.level} onChange={event => set({ effort: event.target.value })}>
					{pick.defaultLevel && <option value="">{DEFAULT_EFFORT}</option>}
					{pick.levels.map(level => <option key={level} value={level}>{level}</option>)}
				</select>
			)}
		</>
	);
}

export function DispatchAgentFields(props: DispatchAgentFieldsProps) {
	return <>{agentField(props)}{modelFields(props)}</>;
}
