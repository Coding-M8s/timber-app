import type { AgentSetting } from "../../shared/agent";
import type { AgentLocation } from "../../shared/agent-lookup";
import { RACE_LEAST } from "../../shared/racers";
import { type DispatchRow, type RowChoice, type RowChoices, fieldOf } from "../../mainview/dispatch-format";
import type { ModelFields } from "../../mainview/dispatch-models";
import { type PlannedRacer, type RaceSources, type RacerDraft, RACE_TEXT, RACE_WIDEST, firstRacers, leftOutOfRaces, whyCannotRace } from "../../mainview/race-format";
import { ModelEffortFields } from "../../mainview/components/DispatchFields";
import { agentOptionLabel } from "../../mainview/components/worktree-modes/agent-choice";

/**
 * A race on the phone's Dispatch screen (issue 1324): the desktop dialog's
 * Race box and its agents (src/mainview/components/RaceFields.tsx), judged by
 * the same rules, in the phone's parts. Holds no state.
 */

/** What the screen's rows are raced with: what a race is judged against, the saved agents, and the choices, which hold each race's agents. */
export interface Racing {
	sources: RaceSources;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	choices: RowChoices;
}

interface RaceChoiceProps {
	row: DispatchRow;
	racing: Racing;
	disabled: boolean;
	onChange: (change: Partial<RowChoice>) => void;
}

/** A ticked issue's Race box, and while it is raced its agents, each with its model and effort. */
export function RaceChoice(props: RaceChoiceProps) {
	const { row, racing: { sources, agents, choices }, disabled, onChange } = props;
	const { issue, plan } = row;
	const drafts = choices[row.key]?.racers;
	const toggle = (on: boolean) => onChange({ racers: on ? firstRacers(plan.source === "workflow" ? undefined : plan.agent?.name, agents, sources) : undefined });
	const cannot = row.race === null && (sources.unsupported || agents.length === 0);
	return (
		<>
			<label className="dispatch-race">
				<input type="checkbox" aria-label={fieldOf(RACE_TEXT.race, issue.tracker, issue.key)} checked={row.race !== null} disabled={disabled || cannot} onChange={event => toggle(event.target.checked)} />
				{RACE_TEXT.race}
			</label>
			{sources.unsupported && <p className="field-hint">{RACE_TEXT.unsupported}</p>}
			{row.race !== null && drafts !== undefined && <RaceAgents {...props} racers={row.race.racers} drafts={drafts} />}
		</>
	);
}

interface RaceAgentsProps extends RaceChoiceProps {
	racers: readonly PlannedRacer[];
	drafts: readonly RacerDraft[];
}

function RaceAgents(props: RaceAgentsProps) {
	const { row: { key }, racing: { sources, agents }, racers, drafts, disabled, onChange } = props;
	return (
		<div className="dispatch-racers" data-race={key}>
			{racers.map((racer, at) => <RacerFields key={at} {...props} racer={racer} at={at} />)}
			{drafts.length < RACE_WIDEST && (
				<button type="button" className="button-second" data-action="add-racer" disabled={disabled} onClick={() => onChange({ racers: [...drafts, { agent: drafts[drafts.length - 1]!.agent }] })}>{RACE_TEXT.add}</button>
			)}
			<p className="field-hint">{RACE_TEXT.hint}</p>
			{leftOutOfRaces(agents, sources).map(why => <p key={why} className="field-hint" data-left-out="true">{why}</p>)}
		</div>
	);
}

function RacerFields({ row: { issue }, racing: { sources, agents, locations }, racer, drafts, at, disabled, onChange }: RaceAgentsProps & { racer: PlannedRacer; at: number }) {
	const set = (next: RacerDraft) => onChange({ racers: drafts.map((draft, index) => index === at ? next : draft) });
	const label = (field: "Agent" | "Model" | "Effort" | "Remove") => `${fieldOf(field, issue.tracker, issue.key)}, racer ${at + 1}`;
	const { model: pick } = racer;
	const setFields = (next: Partial<ModelFields>) => set({ agent: racer.agent, fields: { ...pick!.fields, ...next } });
	return (
		<div className="dispatch-racer" data-racer={at + 1}>
			<select name="dispatch-racer" className="field-input" aria-label={label("Agent")} value={racer.agent} disabled={disabled} onChange={event => set({ agent: event.target.value })}>
				{agents.map(agent => <option key={agent.name} value={agent.name} disabled={whyCannotRace(agent.name, agents, sources) !== null}>{agentOptionLabel(agent, locations)}</option>)}
			</select>
			{pick !== null && (
				<div className="dispatch-model">
					<ModelEffortFields
						pick={pick} model={pick.fields.model} modelLabel={label("Model")} effortLabel={label("Effort")} disabled={disabled}
						noteClass="sheet-note" effortClass="field-input dispatch-effort" onModel={model => setFields({ model, effort: "" })} onEffort={effort => setFields({ effort })}
					/>
				</div>
			)}
			{drafts.length > RACE_LEAST && (
				<button type="button" className="button-second" aria-label={label("Remove")} disabled={disabled} onClick={() => onChange({ racers: drafts.filter((_, index) => index !== at) })}>{RACE_TEXT.remove}</button>
			)}
		</div>
	);
}
