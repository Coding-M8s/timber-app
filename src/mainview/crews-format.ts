import { type AgentSetting, findAgent } from "../shared/agent";
import { type ModelChoice, choiceOf } from "../shared/agent-model";
import { type AgentLocation, lookupOf } from "../shared/agent-lookup";
import { type AgentSignInKinds, providerOf } from "../shared/agent-rules";
import { CREW_LIMIT, type Crew, type CrewRole, type CrewSettings, type LabelRule, ROLE_NAMES, RULE_LIMIT, type Role, type RoleName, cleanLabel, crewNameProblem, sameRole } from "../shared/crews";
import { programByName, whyNoRole, whySettingNotInRole } from "../shared/dispatch-offer";
import { sameLabel } from "../shared/quick-filters";
import { agentOfSetting, fallbackProblem } from "../shared/worker-limit";
import { cleanSessionName } from "../shared/terminal";
import type { ArenaModelSuggestions } from "./arena-models-format";
import type { AgentPlan } from "./components/worktree-modes/agent-choice";
import { deletedRole, roleHolder, ruleHolder, whyCrewAgentMissing } from "../shared/crew-role-words";
import { type ModelPick, modelAsked, whyChoiceDropped } from "./dispatch-models";

/**
 * Settings, Orchestration, "Crews" (issue 1231): the draft of the crews the
 * person edits, what each role's fields show, and what Save then keeps. Pure,
 * so it is tested without a window.
 */

export const CREWS_TEXT = {
	group: "Crews",
	groupDescription: "A crew names which agent leads, which one builds, and which one reviews, each with a model and effort. A role left on the default agent uses the repository's own.",
	name: "Name",
	add: "Add crew",
	remove: "Delete",
	defaultCrew: "Default crew",
	byRepository: "Crew by repository",
	noCrew: "No crew",
	defaultAgent: "Default agent",
	unnamed: "Unnamed crew",
	reviewerHint: "Reviews the pull request of each task of an approved plan. With none, the default agent does.",
	fallback: "If it hits its limit",
	noFallback: "Ask me",
	fallbackHint: "Offered first when this agent stops at its plan limit. Approving a plan that names it lets Timber start it.",
	orchestratorFallbackHint: "Offered first when the orchestrator stops at its plan limit. Timber never switches it by itself.",
	sameProvider: "same provider",
	full: `There can be ${CREW_LIMIT} crews.`,
	rules: "Rules by label",
	rulesHint: "Dispatch builds an issue with the agent of the first rule whose label it has, in place of the implementer.",
	label: "Label",
	addRule: "Add rule",
	moveUp: "Move up",
	moveDown: "Move down",
	removeRule: "Remove",
	pickAgent: "Pick an agent",
	labelNeeded: "Give the rule a label.",
	agentNeeded: "Pick an agent for the rule.",
	neverUsed: "An earlier rule has this label, so this one is never used.",
	rulesFull: `A crew can have ${RULE_LIMIT} rules.`,
} as const;

export const ROLE_LABELS: Readonly<Record<RoleName, string>> = { orchestrator: "Orchestrator", implementer: "Implementer", reviewer: "Reviewer" };

export const defaultCrewLabel = (name: string | null) => `Use the default (${name ?? CREWS_TEXT.noCrew})`;

/** A role as its fields hold it. `agent` is "" for the default agent. */
export interface RoleDraft {
	agent: string;
	model: string;
	effort: string;
	/** Who takes over at a limit (issue 1247). Only a role that names an agent has one. */
	fallback?: RoleDraft;
}

/** A label rule as its fields hold it (issue 1240). `key` stays when it moves. */
export interface RuleDraft extends RoleDraft {
	key: string;
	label: string;
}

/** A crew as edited. `key` stays through a rename, so what points at it does too. */
export interface CrewDraft {
	key: string;
	name: string;
	roles: Readonly<Record<RoleName, RoleDraft>>;
	/** In the order they are tried. */
	rules: readonly RuleDraft[];
}

export interface CrewsDraft {
	crews: readonly CrewDraft[];
	/** The default crew's key, or "" for none. */
	default: string;
	/** The key of the crew each repository uses instead, by its path. */
	repositories: Readonly<Record<string, string>>;
}

const NO_ROLE: RoleDraft = { agent: "", model: "", effort: "" };
const roleDraft = (role: CrewRole | undefined): RoleDraft => role === undefined ? NO_ROLE : {
	agent: role.agent, model: role.model ?? "", effort: role.effort ?? "",
	...(role.fallback === undefined ? {} : { fallback: roleDraft(role.fallback) }),
};
const rolesOf = (of: (role: RoleName) => RoleDraft): Record<RoleName, RoleDraft> => Object.fromEntries(ROLE_NAMES.map(role => [role, of(role)])) as Record<RoleName, RoleDraft>;

/** The draft of the saved crews, each keyed by its saved name. */
export function crewsDraftOf({ list, default: fallback, repositories }: CrewSettings): CrewsDraft {
	return {
		crews: list.map(crew => ({
			key: `saved ${crew.name}`, name: crew.name, roles: rolesOf(role => roleDraft(crew[role])),
			rules: (crew.rules ?? []).map((rule, index) => ({ key: `saved ${index}`, label: rule.label, ...roleDraft(rule) })),
		})),
		default: fallback === "" ? "" : `saved ${fallback}`,
		repositories: Object.fromEntries(Object.entries(repositories).map(([path, name]) => [path, `saved ${name}`])),
	};
}

/** A key no other of these has. */
const newKey = (others: readonly { key: string }[]) => `new ${1 + Math.max(0, ...others.map(other => Number(/^new (\d+)$/.exec(other.key)?.[1] ?? 0)))}`;

export function addCrew(draft: CrewsDraft): CrewsDraft {
	return { ...draft, crews: [...draft.crews, { key: newKey(draft.crews), name: "", roles: rolesOf(() => NO_ROLE), rules: [] }] };
}

const changeCrew = (draft: CrewsDraft, key: string, change: (crew: CrewDraft) => CrewDraft): CrewsDraft =>
	({ ...draft, crews: draft.crews.map(crew => crew.key === key ? change(crew) : crew) });

export const renameCrew = (draft: CrewsDraft, key: string, name: string): CrewsDraft => changeCrew(draft, key, crew => ({ ...crew, name }));

/** A role's fields with a change. Another agent starts with its own model and effort. */
const changed = <Fields extends RoleDraft>(fields: Fields, change: Partial<Fields>): Fields =>
	({ ...fields, ...(change.agent !== undefined && change.agent !== fields.agent ? NO_ROLE : {}), ...change });

export function editRole(draft: CrewsDraft, key: string, role: RoleName, change: Partial<RoleDraft>): CrewsDraft {
	return changeCrew(draft, key, crew => ({ ...crew, roles: { ...crew.roles, [role]: changed(crew.roles[role], change) } }));
}

export function editFallback(draft: CrewsDraft, key: string, role: RoleName, change: Partial<RoleDraft>): CrewsDraft {
	return changeCrew(draft, key, crew => ({ ...crew, roles: { ...crew.roles, [role]: { ...crew.roles[role], fallback: changed(crew.roles[role].fallback ?? NO_ROLE, change) } } }));
}

const changeRules = (draft: CrewsDraft, key: string, change: (rules: readonly RuleDraft[]) => readonly RuleDraft[]): CrewsDraft =>
	changeCrew(draft, key, crew => ({ ...crew, rules: change(crew.rules) }));

/** A rule after the others, so it takes nothing from them. */
export const addRule = (draft: CrewsDraft, key: string): CrewsDraft =>
	changeRules(draft, key, rules => [...rules, { key: newKey(rules), label: "", ...NO_ROLE }]);

export const editRule = (draft: CrewsDraft, key: string, rule: string, change: Partial<RuleDraft>): CrewsDraft =>
	changeRules(draft, key, rules => rules.map(one => one.key === rule ? changed(one, change) : one));

export const removeRule = (draft: CrewsDraft, key: string, rule: string): CrewsDraft =>
	changeRules(draft, key, rules => rules.filter(one => one.key !== rule));

/** A rule one place up (-1) or down (1). One already at that end stays. */
export function moveRule(draft: CrewsDraft, key: string, rule: string, by: -1 | 1): CrewsDraft {
	return changeRules(draft, key, rules => {
		const from = rules.findIndex(one => one.key === rule);
		const to = from + by;
		if (from < 0 || to < 0 || to >= rules.length) return rules;
		const moved = [...rules];
		[moved[from], moved[to]] = [moved[to]!, moved[from]!];
		return moved;
	});
}

/** Without a crew: the default is no crew again, and its repositories use the default. */
export function removeCrew(draft: CrewsDraft, key: string): CrewsDraft {
	return {
		crews: draft.crews.filter(crew => crew.key !== key),
		default: draft.default === key ? "" : draft.default,
		repositories: Object.fromEntries(Object.entries(draft.repositories).filter(([, picked]) => picked !== key)),
	};
}

/** A repository's crew, or the default with "". */
export function pickCrew(draft: CrewsDraft, repository: string, key: string): CrewsDraft {
	const { [repository]: _earlier, ...others } = draft.repositories;
	return { ...draft, repositories: key === "" ? others : { ...others, [repository]: key } };
}

/** What a role's fields are worked out against. */
export interface CrewSources {
	saved: CrewSettings;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	signInKinds: AgentSignInKinds;
	lists: Readonly<Record<string, ArenaModelSuggestions>>;
}

export interface RoleRow {
	/** The Model and Effort fields, or null when the agent takes none. */
	pick: ModelPick | null;
	/** What the fields are filled in with, for the fields' own text. */
	draft: RoleDraft;
	/** What is wrong with what was typed, which keeps Save off, or null. */
	problem: string | null;
	/** What else the person should know, or null. */
	note: string | null;
}

/** A crew role's fields, with those of who takes over from it. */
export interface CrewRoleRow extends RoleRow {
	/** Null while the role is the default agent, which names no one. */
	fallback: (RoleRow & { barred: readonly string[] }) | null;
}

export interface RuleRow extends RoleRow {
	key: string;
	/** The Label field's text. */
	label: string;
	/** What keeps Save off besides a typed model, or null. */
	missing: string | null;
}

export interface CrewRow {
	key: string;
	name: string;
	problem: string | null;
	roles: Readonly<Record<RoleName, CrewRoleRow>>;
	rules: readonly RuleRow[];
}

const planOf = (agent: AgentSetting): AgentPlan => ({ source: "pick", agent, workflow: null, unread: false });

const savedRole = (saved: CrewSettings, key: string, role: RoleName): CrewRole | undefined => saved.list.find(crew => `saved ${crew.name}` === key)?.[role];

/** What one set of fields is for: a role, or a label's rule, whose agent builds as the implementer does. */
interface Held {
	role: RoleName;
	/** What a sentence calls its agent. */
	holder: string;
	/** What a deleted agent's sentence says. */
	deleted: (agent: string) => string;
}

const heldRole = (role: RoleName): Held => ({ role, holder: roleHolder(role), deleted: agent => `${deletedRole(role, agent)}, so the default agent is used.` });
const heldRule = (label: string): Held => ({ role: "implementer", holder: ruleHolder(label), deleted: agent => `${agent}, ${ruleHolder(label)}, is not saved in Settings, Agents, so the implementer is used.` });

/** Why a saved agent may not hold the role, is not there to start, or leaves part of the choice out. */
function noteOf({ role, holder }: Held, setting: AgentSetting, chosen: ModelChoice, sent: ModelChoice, sources: CrewSources): string | null {
	const barred = whySettingNotInRole(role, setting, programByName, sources.signInKinds);
	if (barred !== null) return barred;
	// Not known yet is nothing to warn about here: Settings says where each agent was found.
	if (lookupOf(sources.locations, setting) !== null) {
		const missing = whyCrewAgentMissing(holder, setting, sources.locations);
		if (missing !== null) return missing;
	}
	const dropped = whyChoiceDropped(planOf(setting), chosen, sent);
	return dropped === null ? null : `The model or effort is left out for ${setting.name}: ${dropped}.`;
}

/** One role or rule: what its fields show, and what Save keeps of it, or undefined for the default agent. `before` is what is saved of it. */
function roleModel(held: Held, before: Role | undefined, draft: RoleDraft, sources: CrewSources): { row: RoleRow; role: Role | undefined } {
	if (draft.agent === "") return { row: { pick: null, draft, problem: null, note: null }, role: undefined };
	const wanted = choiceOf({ model: draft.model === "" ? undefined : draft.model, effort: draft.effort === "" ? undefined : draft.effort });
	const unchanged = before !== undefined && sameRole(before, { agent: draft.agent, ...wanted }) ? before : undefined;
	const setting = findAgent(sources.agents, draft.agent);
	if (setting === null) {
		return { row: { pick: null, draft, problem: null, note: held.deleted(draft.agent) }, role: { agent: draft.agent, ...wanted } };
	}
	const asked = modelAsked(planOf(setting), undefined, sources.lists, wanted);
	const note = noteOf(held, setting, wanted, asked.choice, sources);
	// One nobody touched is kept as saved, whatever the model list says by now.
	return { row: { pick: asked.pick, draft, problem: asked.problem, note }, role: unchanged ?? { agent: draft.agent, ...asked.choice } };
}

const heldFallback = (role: RoleName): Held => ({ role, holder: `the fallback of ${roleHolder(role)}`, deleted: agent => `${agent}, the fallback of ${roleHolder(role)}, is not saved in Settings, Agents, so Timber asks at a limit.` });

/** The saved agents that cannot take over from `agent`: itself, its provider's, and those whose account cannot be told. */
function barredFrom(agent: string, { agents, signInKinds }: CrewSources): string[] {
	const provider = (setting: AgentSetting) => providerOf(agentOfSetting(setting, programByName), signInKinds);
	const from = findAgent(agents, agent);
	const taken = from === null ? null : provider(from);
	return agents.filter(setting => setting.name === agent || provider(setting) === null || provider(setting) === taken).map(setting => setting.name);
}

/** One crew role with its fallback: what both show, and what Save keeps. */
function crewRoleModel(name: RoleName, before: CrewRole | undefined, draft: RoleDraft, sources: CrewSources): { row: CrewRoleRow; role: CrewRole | undefined } {
	const { fallback: typed, ...own } = draft;
	const { fallback: saved, ...kept } = before ?? { agent: "" };
	const { row, role } = roleModel(heldRole(name), before === undefined ? undefined : kept, own, sources);
	if (role === undefined) return { row: { ...row, draft, fallback: null }, role };
	const next = roleModel(heldFallback(name), saved, typed ?? NO_ROLE, sources);
	const cannot = next.role === undefined || findAgent(sources.agents, next.role.agent) === null
		? null
		: fallbackProblem(role.agent, next.role, { agents: sources.agents, programOf: programByName, kinds: sources.signInKinds });
	return {
		row: { ...row, draft, fallback: { ...next.row, note: cannot ?? next.row.note, barred: barredFrom(role.agent, sources) } },
		role: next.role === undefined ? role : { ...role, fallback: next.role },
	};
}

/** One rule of a crew, after `earlier` labels, against the rule saved under its key. */
function ruleModel(saved: LabelRule | undefined, draft: RuleDraft, earlier: readonly string[], sources: CrewSources): { row: RuleRow; rule: LabelRule | undefined } {
	const label = cleanLabel(draft.label);
	const { row, role } = roleModel(heldRule(label), saved, draft, sources);
	const missing = label === "" ? CREWS_TEXT.labelNeeded : draft.agent === "" ? CREWS_TEXT.agentNeeded : null;
	const never = label !== "" && earlier.some(other => sameLabel(other, label));
	return {
		row: { ...row, key: draft.key, label: draft.label, missing, note: never ? CREWS_TEXT.neverUsed : row.note },
		// `role` may be the saved rule itself, so the label typed comes last.
		rule: role === undefined || label === "" ? undefined : { ...role, label },
	};
}

/** A crew's rules as their fields show them, and as Save keeps them. */
function rulesModel(key: string, drafts: readonly RuleDraft[], sources: CrewSources): { rows: RuleRow[]; rules: LabelRule[] } {
	const saved = sources.saved.list.find(crew => `saved ${crew.name}` === key)?.rules ?? [];
	const built = drafts.map((draft, index) => ruleModel(saved.find((_, at) => `saved ${at}` === draft.key), draft, drafts.slice(0, index).map(other => cleanLabel(other.label)), sources));
	return { rows: built.map(one => one.row), rules: built.flatMap(one => one.rule ?? []) };
}

export interface CrewsModel {
	rows: readonly CrewRow[];
	/** What Save keeps. */
	settings: CrewSettings;
	/** Whether every name and field can be saved. */
	valid: boolean;
}

/** The draft as its fields show it, and as Save keeps it. */
export function crewsModel(draft: CrewsDraft, sources: CrewSources): CrewsModel {
	const built = draft.crews.map(crew => {
		const name = cleanSessionName(crew.name) ?? "";
		const problem = crewNameProblem(crew.name, draft.crews.filter(other => other.key !== crew.key).map(other => other.name));
		const roles = ROLE_NAMES.map(role => [role, crewRoleModel(role, savedRole(sources.saved, crew.key, role), crew.roles[role], sources)] as const);
		const { rows: ruleRows, rules } = rulesModel(crew.key, crew.rules, sources);
		const saved: Crew = { name, ...(rules.length === 0 ? {} : { rules }) };
		for (const [role, model] of roles) {
			if (model.role !== undefined) saved[role] = model.role;
		}
		const rows = Object.fromEntries(roles.map(([role, model]) => [role, model.row])) as Record<RoleName, CrewRoleRow>;
		return { row: { key: crew.key, name: crew.name, problem, roles: rows, rules: ruleRows }, crew: saved };
	});
	const nameOf = new Map(built.map(({ row, crew }) => [row.key, crew.name]));
	const settings: CrewSettings = {
		list: built.map(({ crew }) => crew),
		default: nameOf.get(draft.default) ?? "",
		repositories: Object.fromEntries(Object.entries(draft.repositories).flatMap(([path, key]) => {
			const name = nameOf.get(key);
			return name === undefined ? [] : [[path, name] as const];
		})),
	};
	const valid = built.length <= CREW_LIMIT && built.every(({ row }) => row.problem === null && ROLE_NAMES.every(role => row.roles[role].problem === null && (row.roles[role].fallback?.problem ?? null) === null)
		&& row.rules.length <= RULE_LIMIT && row.rules.every(rule => rule.missing === null && rule.problem === null));
	return { rows: built.map(({ row }) => row), settings, valid };
}

/** The Timber tools whose model lists the fields need, space separated. */
export const toolsOf = ({ rows }: CrewsModel) => rows
	.flatMap(row => [...ROLE_NAMES.flatMap(role => [row.roles[role], ...(row.roles[role].fallback === null ? [] : [row.roles[role].fallback!])]), ...row.rules])
	.flatMap(fields => fields.pick?.tool ?? []).join(" ");

/** The saved agents whose provider rules keep them out of every role, with why. */
export function barredFromRoles(agents: readonly AgentSetting[], signInKinds: AgentSignInKinds): { name: string; why: string }[] {
	return agents.flatMap(setting => {
		const why = whyNoRole(setting, programByName, signInKinds);
		return why === null ? [] : [{ name: setting.name, why }];
	});
}
