import { useEffect, useId, useRef } from "react";
import type { AgentSetting } from "../../../shared/agent";
import type { AgentLocation } from "../../../shared/agent-lookup";
import type { AgentSignIn } from "../../../shared/agent-sign-in";
import { LABEL_NAME_LIMIT } from "../../../shared/issue-lists";
import { CREW_LIMIT, crewNameProblem, ROLE_NAMES, type RoleName, RULE_LIMIT } from "../../../shared/crews";
import {
	CREWS_TEXT, type CrewRow, type CrewsDraft, type CrewsModel, type RoleDraft, type RoleRow, type RuleRow, ROLE_LABELS,
	addCrew, addRule, barredFromRoles, editFallback, editRole, editRule, moveRule, pickCrew, removeCrew, removeRule, renameCrew, defaultCrewLabel,
} from "../../crews-format";
import { agentOptionLabel } from "../worktree-modes/agent-choice";
import { ModelEffortFields } from "../DispatchFields";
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

/** One set of agent, model and effort fields: a role's, or a label rule's. */
interface Fields {
	row: RoleRow;
	agentLabel: string;
	/** What the model and effort are of, for their names. */
	of: string;
	/** What the choice of no agent is called. */
	none: string;
	edit: (change: Partial<RoleDraft>) => void;
	/** Saved agents this field may not pick, and why in a word. */
	barredHere?: { names: readonly string[]; why: string };
}

/** The Agent field. An agent that can hold no role stays listed, and one no longer saved stays chosen. */
function agentSelect({ row, agentLabel, none, edit, barredHere }: Fields, { agents, locations, signIns, barred }: CrewsGroupProps) {
	const { agent } = row.draft;
	return (
		<select className="field-input" aria-label={agentLabel} value={agent} onChange={event => edit({ agent: event.target.value })}>
			<option value="">{none}</option>
			{agents.map(one => {
				const refused = barred.some(other => other.name === one.name) ? "not allowed" : barredHere?.names.includes(one.name) === true ? barredHere.why : null;
				return <option key={one.name} value={one.name} disabled={refused !== null}>{refused === null ? agentOptionLabel(one, locations, signIns) : `${one.name} (${refused})`}</option>;
			})}
			{agent !== "" && !agents.some(one => one.name === agent) && <option value={agent}>{`${agent} (not saved)`}</option>}
		</select>
	);
}

/** Who takes over from a role at a plan limit (issue 1247). */
function fallbackField(crew: CrewRow, role: RoleName, props: CrewsGroupProps) {
	const row = crew.roles[role].fallback;
	if (row === null) return null;
	const whose = `${ROLE_LABELS[role].toLocaleLowerCase()} of ${nameOf(crew.name)}`;
	const fields: Fields = {
		row, agentLabel: `${CREWS_TEXT.fallback}, ${whose}`, of: `fallback of ${whose}`, none: CREWS_TEXT.noFallback,
		edit: change => props.onChange(editFallback(props.draft, crew.key, role, change)), barredHere: { names: row.barred, why: CREWS_TEXT.sameProvider },
	};
	return (
		<>
			<span className="field-hint">{CREWS_TEXT.fallback}</span>
			<div className="crew-role-fields">
				{agentSelect(fields, props)}
				{modelFields(fields)}
			</div>
			<span className="field-hint">{role === "orchestrator" ? CREWS_TEXT.orchestratorFallbackHint : CREWS_TEXT.fallbackHint}</span>
			{row.problem !== null && <span className="field-hint error">{row.problem}</span>}
			{row.note !== null && <span className="field-hint" role="status">{row.note}</span>}
		</>
	);
}

/** The Model and Effort fields of an agent that takes them, or what its command fixes in their place. */
function modelFields({ row: { pick, draft: typed }, of, edit }: Fields) {
	if (pick === null) return null;
	return (
		<ModelEffortFields
			pick={pick} model={typed.model} modelLabel={`Model for ${of}`} effortLabel={`Effort for ${of}`}
			noteClass="field-hint" effortClass="field-input" onModel={model => edit({ model, effort: "" })} onEffort={effort => edit({ effort })}
		/>
	);
}

function roleField(crew: CrewRow, role: RoleName, props: CrewsGroupProps) {
	const row = crew.roles[role];
	const fields: Fields = {
		row, agentLabel: `${ROLE_LABELS[role]} agent of ${nameOf(crew.name)}`, of: `${ROLE_LABELS[role].toLocaleLowerCase()} of ${nameOf(crew.name)}`,
		none: CREWS_TEXT.defaultAgent, edit: change => props.onChange(editRole(props.draft, crew.key, role, change)),
	};
	return (
		<fieldset key={role} className="list-field">
			<legend className="field-label">{ROLE_LABELS[role]}</legend>
			<div className="crew-role-fields">
				{agentSelect(fields, props)}
				{modelFields(fields)}
			</div>
			{role === "reviewer" && <span className="field-hint">{CREWS_TEXT.reviewerHint}</span>}
			{row.problem !== null && <span className="field-hint error">{row.problem}</span>}
			{row.note !== null && <span className="field-hint" role="status">{row.note}</span>}
			{fallbackField(crew, role, props)}
		</fieldset>
	);
}

const ruleId = (crew: CrewRow, rule: string, part: string) => `crew-rule ${crew.key} ${rule} ${part}`;
const addRuleId = (crew: CrewRow) => `crew-rule-add ${crew.key}`;

/** Where the keyboard goes once the button pressed is gone or off. */
type FocusNext = (id: string) => void;

/** A rule's Move up, Move down, and Remove. */
function ruleButtons(crew: CrewRow, rule: RuleRow, at: number, { draft, onChange }: CrewsGroupProps, focus: FocusNext) {
	const of = `rule ${at + 1} of ${nameOf(crew.name)}`;
	const move = (by: -1 | 1, part: "up" | "down", label: string, end: number) => (
		<button type="button" id={ruleId(crew, rule.key, part)} className="button quiet" aria-label={`${label}, ${of}`} disabled={at === end} onClick={() => {
			// At the end it reaches, this button is off: the other one takes the keyboard.
			focus(ruleId(crew, rule.key, at + by === end ? (part === "up" ? "down" : "up") : part));
			onChange(moveRule(draft, crew.key, rule.key, by));
		}}>{label}</button>
	);
	return (
		<div className="crew-rule-buttons">
			{move(-1, "up", CREWS_TEXT.moveUp, 0)}
			{move(1, "down", CREWS_TEXT.moveDown, crew.rules.length - 1)}
			<button type="button" className="button quiet" aria-label={`${CREWS_TEXT.removeRule}, ${of}`} onClick={() => {
				focus(addRuleId(crew));
				onChange(removeRule(draft, crew.key, rule.key));
			}}>{CREWS_TEXT.removeRule}</button>
		</div>
	);
}

/** One label rule: its label, its agent with a model and effort, and its buttons. */
function ruleField(crew: CrewRow, rule: RuleRow, at: number, props: CrewsGroupProps, focus: FocusNext) {
	const of = `rule ${at + 1} of ${nameOf(crew.name)}`;
	const fields: Fields = {
		row: rule, agentLabel: `Agent for ${of}`, of, none: CREWS_TEXT.pickAgent,
		edit: change => props.onChange(editRule(props.draft, crew.key, rule.key, change)),
	};
	// A rule just added is not wrong before anything was typed.
	const untouched = rule.label === "" && rule.draft.agent === "";
	return (
		<li key={rule.key} className="crew-rule">
			<div className="crew-role-fields">
				<input className="field-input" aria-label={`${CREWS_TEXT.label} for ${of}`} placeholder={CREWS_TEXT.label} maxLength={LABEL_NAME_LIMIT} value={rule.label} onChange={event => props.onChange(editRule(props.draft, crew.key, rule.key, { label: event.target.value }))} />
				{agentSelect(fields, props)}
				{modelFields(fields)}
			</div>
			{rule.missing !== null && <span className={untouched ? "field-hint" : "field-hint error"}>{rule.missing}</span>}
			{rule.problem !== null && <span className="field-hint error">{rule.problem}</span>}
			{rule.note !== null && <span className="field-hint" role="status">{rule.note}</span>}
			{ruleButtons(crew, rule, at, props, focus)}
		</li>
	);
}

/** The crew's rules by label (issue 1240), in the order they are tried. */
function crewRules(crew: CrewRow, props: CrewsGroupProps, focus: FocusNext) {
	const full = crew.rules.length >= RULE_LIMIT;
	return (
		<fieldset className="list-field">
			<legend className="field-label">{CREWS_TEXT.rules}</legend>
			<span className="field-hint">{CREWS_TEXT.rulesHint}</span>
			{crew.rules.length > 0 && <ol className="crew-rules">{crew.rules.map((rule, at) => ruleField(crew, rule, at, props, focus))}</ol>}
			<div><button type="button" id={addRuleId(crew)} className="button quiet" aria-label={`${CREWS_TEXT.addRule} to ${nameOf(crew.name)}`} disabled={full} onClick={() => props.onChange(addRule(props.draft, crew.key))}>{CREWS_TEXT.addRule}</button></div>
			{full && <span className="field-hint">{CREWS_TEXT.rulesFull}</span>}
		</fieldset>
	);
}

function crewCard(crew: CrewRow, props: CrewsGroupProps, focus: FocusNext, onRemove: () => void) {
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
					{crewRules(crew, props, focus)}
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
	// A deleted card or rule takes its button with it, so the keyboard goes to the one named.
	const next = useRef<string | null>(null);
	useEffect(() => {
		if (next.current !== null) document.getElementById(next.current)?.focus();
		next.current = null;
	});
	const focus = (id: string) => {
		next.current = id;
	};
	return (
		<SettingsGroup title={CREWS_TEXT.group} description={CREWS_TEXT.groupDescription}>
			{barred.map(({ name, why }) => <p key={name} className="field-hint">{`${name} can hold no role. ${why}`}</p>)}
			{model.rows.length > 0 && (
				<ul className="settings-cards">
					{model.rows.map(crew => crewCard(crew, props, focus, () => {
						focus(addId);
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
