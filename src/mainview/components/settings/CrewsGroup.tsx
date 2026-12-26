import { useEffect, useId, useRef } from "react";
import type { AgentSetting } from "../../../shared/agent";
import type { AgentLocation } from "../../../shared/agent-lookup";
import type { AgentSignIn } from "../../../shared/agent-sign-in";
import { CREW_LIMIT, crewNameProblem, ROLE_NAMES, type RoleName } from "../../../shared/crews";
import {
	CREWS_TEXT, type CrewRow, type CrewsDraft, type CrewsModel, type RoleRow, ROLE_LABELS,
	addCrew, barredFromRoles, editRole, pickCrew, removeCrew, renameCrew, defaultCrewLabel,
} from "../../crews-format";
import { DEFAULT_EFFORT, describeFixedEffort, describeFixedModel, describeUnlisted } from "../../dispatch-format";
import { agentOptionLabel } from "../worktree-modes/agent-choice";
import { ModelField } from "../worktree-modes/model-field";
import { SettingsCard, SettingsGroup, SettingsRows } from "./SettingsSection";

export interface CrewsGroupProps {
	draft: CrewsDraft;
	model: CrewsModel;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	signIns: readonly AgentSignIn[] | null;
	/** The saved agents that can hold no role, with their provider's reason. */
	barred: ReturnType<typeof barredFromRoles>;
	repositories: readonly { path: string; name: string }[];
	onChange: (draft: CrewsDraft) => void;
}

const nameOf = (name: string) => name.trim() === "" ? CREWS_TEXT.unnamed : name.trim();

/** A role's Agent field. An agent that can hold no role stays listed, and one no longer saved stays chosen. */
function agentSelect(crew: CrewRow, role: RoleName, row: RoleRow, props: CrewsGroupProps) {
	const { draft, agents, locations, signIns, barred, onChange } = props;
	const { agent } = row.draft;
	return (
		<select className="field-input" aria-label={`${ROLE_LABELS[role]} agent of ${nameOf(crew.name)}`} value={agent} onChange={event => onChange(editRole(draft, crew.key, role, { agent: event.target.value }))}>
			<option value="">{CREWS_TEXT.defaultAgent}</option>
			{agents.map(one => {
				const out = barred.some(other => other.name === one.name);
				return <option key={one.name} value={one.name} disabled={out}>{out ? `${one.name} (not allowed)` : agentOptionLabel(one, locations, signIns)}</option>;
			})}
			{agent !== "" && !agents.some(one => one.name === agent) && <option value={agent}>{`${agent} (not saved)`}</option>}
		</select>
	);
}

/** The Model and Effort fields of a role whose agent takes them, or what its command fixes in their place. */
function modelFields(crew: CrewRow, role: RoleName, { pick, draft: typed }: RoleRow, { draft, onChange }: CrewsGroupProps) {
	if (pick === null) return null;
	const of = `${ROLE_LABELS[role].toLocaleLowerCase()} of ${nameOf(crew.name)}`;
	return (
		<>
			{pick.fixedModel === null
				? <ModelField value={typed.model} onChange={model => onChange(editRole(draft, crew.key, role, { model, effort: "" }))} suggestions={pick.suggestions} toolName={pick.name} disabled={false} placeholder={pick.placeholder} ariaLabel={`Model for ${of}`} unmatched={describeUnlisted(pick.name)} />
				: <span className="field-hint">{describeFixedModel(pick.fixedModel)}</span>}
			{pick.fixedEffort !== null && <span className="field-hint">{describeFixedEffort(pick.fixedEffort)}</span>}
			{pick.levels.length > 0 && (
				<select className="field-input" aria-label={`Effort for ${of}`} value={pick.level} onChange={event => onChange(editRole(draft, crew.key, role, { effort: event.target.value }))}>
					{pick.defaultLevel && <option value="">{DEFAULT_EFFORT}</option>}
					{pick.levels.map(level => <option key={level} value={level}>{level}</option>)}
				</select>
			)}
		</>
	);
}

function roleField(crew: CrewRow, role: RoleName, props: CrewsGroupProps) {
	const row = crew.roles[role];
	return (
		<fieldset key={role} className="list-field">
			<legend className="field-label">{ROLE_LABELS[role]}</legend>
			<div className="crew-role-fields">
				{agentSelect(crew, role, row, props)}
				{modelFields(crew, role, row, props)}
			</div>
			{role === "reviewer" && <span className="field-hint">{CREWS_TEXT.reviewerHint}</span>}
			{row.problem !== null && <span className="field-hint error">{row.problem}</span>}
			{row.note !== null && <span className="field-hint" role="status">{row.note}</span>}
		</fieldset>
	);
}

function crewCard(crew: CrewRow, props: CrewsGroupProps, onRemove: () => void) {
	const { draft, onChange } = props;
	// A crew just added is not wrong before anything was typed.
	const problem = crew.name === "" ? null : crewNameProblem(crew.name, draft.crews.filter(other => other.key !== crew.key).map(other => other.name));
	return (
		<SettingsCard
			key={crew.key}
			className="crew-card"
			fields={(
				<>
					<label className="field">
						<span className="field-label">{CREWS_TEXT.name}</span>
						<input className="field-input" value={crew.name} aria-invalid={crew.problem !== null} onChange={event => onChange(renameCrew(draft, crew.key, event.target.value))} />
					</label>
					{crew.name === "" && crew.problem !== null && <span className="field-hint">{crew.problem}</span>}
					{problem !== null && <span className="field-hint error">{problem}</span>}
					{ROLE_NAMES.map(role => roleField(crew, role, props))}
					<div><button type="button" className="button quiet" aria-label={`${CREWS_TEXT.remove} ${nameOf(crew.name)}`} onClick={onRemove}>{CREWS_TEXT.remove}</button></div>
				</>
			)}
		/>
	);
}

/** Which crew is the default, and which each repository uses instead. */
function crewPicks({ draft, repositories, onChange }: CrewsGroupProps) {
	const options = draft.crews.map(crew => <option key={crew.key} value={crew.key}>{nameOf(crew.name)}</option>);
	const fallback = draft.crews.find(crew => crew.key === draft.default);
	return (
		<SettingsRows>
			<label className="field">
				<span className="field-label">{CREWS_TEXT.defaultCrew}</span>
				<select className="field-input" value={draft.default} onChange={event => onChange({ ...draft, default: event.target.value })}>
					<option value="">{CREWS_TEXT.noCrew}</option>
					{options}
				</select>
			</label>
			{repositories.length > 0 && (
				<fieldset className="settings-choice">
					<legend className="field-label">{CREWS_TEXT.byRepository}</legend>
					{repositories.map(({ path, name }) => (
						<label key={path} className="field">
							<span className="field-label">{name}</span>
							<select className="field-input" value={draft.repositories[path] ?? ""} onChange={event => onChange(pickCrew(draft, path, event.target.value))}>
								<option value="">{defaultCrewLabel(fallback === undefined ? null : nameOf(fallback.name))}</option>
								{options}
							</select>
						</label>
					))}
				</fieldset>
			)}
		</SettingsRows>
	);
}

/**
 * Settings, Orchestration, "Crews" (issue 1231): a card for each crew with
 * its three roles, then the default crew and each repository's. Holds no
 * state of the crews; the section saves them.
 */
export function CrewsGroup(props: CrewsGroupProps) {
	const { draft, model, barred, onChange } = props;
	const addId = useId();
	// A deleted card takes its button with it, so the keyboard goes to Add crew.
	const removed = useRef(false);
	useEffect(() => {
		if (removed.current) document.getElementById(addId)?.focus();
		removed.current = false;
	});
	return (
		<SettingsGroup title={CREWS_TEXT.group} description={CREWS_TEXT.groupDescription}>
			{barred.map(({ name, why }) => <p key={name} className="field-hint">{`${name} can hold no role. ${why}`}</p>)}
			{model.rows.length > 0 && (
				<ul className="settings-cards">
					{model.rows.map(crew => crewCard(crew, props, () => {
						removed.current = true;
						onChange(removeCrew(draft, crew.key));
					}))}
				</ul>
			)}
			<div><button type="button" id={addId} className="button quiet" disabled={draft.crews.length >= CREW_LIMIT} onClick={() => onChange(addCrew(draft))}>{CREWS_TEXT.add}</button></div>
			{draft.crews.length >= CREW_LIMIT && <p className="field-hint">{CREWS_TEXT.full}</p>}
			{model.rows.length > 0 && crewPicks(props)}
		</SettingsGroup>
	);
}
