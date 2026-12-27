import type { AgentSetting } from "../../shared/agent";
import type { AgentLocation } from "../../shared/agent-lookup";
import type { AgentSignIn } from "../../shared/agent-sign-in";
import type { ModelFields } from "../dispatch-models";
import { type PlannedRace, type PlannedRacer, type RaceSources, type RacerDraft, RACE_TEXT, RACE_WIDEST, leftOutOfRaces, whyCannotRace } from "../race-format";
import { RACE_LEAST } from "../../shared/racers";
import { ModelEffortFields } from "./DispatchFields";
import { agentOptionLabel } from "./worktree-modes/agent-choice";

/** A race's agents (issue 1244), each with its model and effort: in the Dispatch dialog and on the plan card. Holds no state. */

export interface RaceFieldsProps {
	race: PlannedRace;
	drafts: readonly RacerDraft[];
	sources: RaceSources;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	signIns: readonly AgentSignIn[] | null;
	/** What a screen reader calls a field of the racer at a place, from 1. */
	label: (field: "Agent" | "Model" | "Effort" | "Remove", racer: number) => string;
	disabled?: boolean;
	onChange: (drafts: RacerDraft[]) => void;
}

function racerFields(props: RaceFieldsProps, racer: PlannedRacer, at: number) {
	const { drafts, agents, locations, signIns, sources, label, disabled = false, onChange } = props;
	const set = (next: RacerDraft) => onChange(drafts.map((draft, index) => index === at ? next : draft));
	const { model: pick } = racer;
	const setFields = (next: Partial<ModelFields>) => set({ agent: racer.agent, fields: { ...pick!.fields, ...next } });
	return (
		<div className="race-racer" key={at}>
			<select className="field-input" aria-label={label("Agent", at + 1)} value={racer.agent} disabled={disabled} onChange={event => set({ agent: event.target.value })}>
				{agents.map(agent => <option key={agent.name} value={agent.name} disabled={whyCannotRace(agent.name, agents, sources) !== null}>{agentOptionLabel(agent, locations, signIns)}</option>)}
			</select>
			{pick !== null && (
				<ModelEffortFields
					pick={pick} model={pick.fields.model} modelLabel={label("Model", at + 1)} effortLabel={label("Effort", at + 1)} disabled={disabled}
					noteClass="dispatch-note" effortClass="field-input dispatch-effort" onModel={model => setFields({ model, effort: "" })} onEffort={effort => setFields({ effort })}
				/>
			)}
			{drafts.length > RACE_LEAST && (
				<button type="button" className="button quiet" aria-label={label("Remove", at + 1)} disabled={disabled} onClick={() => onChange(drafts.filter((_, index) => index !== at))}>{RACE_TEXT.remove}</button>
			)}
		</div>
	);
}

export function RaceFields(props: RaceFieldsProps) {
	const { race, drafts, sources, agents, disabled = false, onChange } = props;
	return (
		<div className="race-fields">
			{race.racers.map((racer, at) => racerFields(props, racer, at))}
			{drafts.length < RACE_WIDEST && (
				<div><button type="button" className="button quiet" disabled={disabled} onClick={() => onChange([...drafts, { agent: drafts[drafts.length - 1]!.agent }])}>{RACE_TEXT.add}</button></div>
			)}
			<span className="dispatch-note">{RACE_TEXT.hint}</span>
			{leftOutOfRaces(agents, sources).map(why => <span key={why} className="dispatch-note">{why}</span>)}
		</div>
	);
}
