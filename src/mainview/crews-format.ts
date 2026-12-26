import { type AgentSetting, findAgent } from "../shared/agent";
import { type ModelChoice, choiceOf } from "../shared/agent-model";
import { type AgentLocation, lookupOf } from "../shared/agent-lookup";
import type { AgentSignInKinds } from "../shared/agent-rules";
import { CREW_LIMIT, type Crew, type CrewSettings, ROLE_NAMES, type Role, type RoleName, crewNameProblem, sameRole } from "../shared/crews";
import { programByName, whyNoRole, whySettingNotInRole } from "../shared/dispatch-offer";
import { cleanSessionName } from "../shared/terminal";
import type { ArenaModelSuggestions } from "./arena-models-format";
import type { AgentPlan } from "./components/worktree-modes/agent-choice";
import { deletedRole, whyRoleAgentMissing } from "./crew-role-format";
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
	reviewerHint: "Nothing in the app starts a reviewer yet.",
	full: `There can be ${CREW_LIMIT} crews.`,
} as const;

export const ROLE_LABELS: Readonly<Record<RoleName, string>> = { orchestrator: "Orchestrator", implementer: "Implementer", reviewer: "Reviewer" };

export const defaultCrewLabel = (name: string | null) => `Use the default (${name ?? CREWS_TEXT.noCrew})`;

/** A role as its fields hold it. `agent` is "" for the default agent. */
export interface RoleDraft {
	agent: string;
	model: string;
	effort: string;
}

/** A crew as edited. `key` stays through a rename, so what points at it does too. */
export interface CrewDraft {
	key: string;
	name: string;
	roles: Readonly<Record<RoleName, RoleDraft>>;
}

export interface CrewsDraft {
	crews: readonly CrewDraft[];
	/** The default crew's key, or "" for none. */
	default: string;
	/** The key of the crew each repository uses instead, by its path. */
	repositories: Readonly<Record<string, string>>;
}

const NO_ROLE: RoleDraft = { agent: "", model: "", effort: "" };
const roleDraft = (role: Role | undefined): RoleDraft => role === undefined ? NO_ROLE : { agent: role.agent, model: role.model ?? "", effort: role.effort ?? "" };
const rolesOf = (of: (role: RoleName) => RoleDraft): Record<RoleName, RoleDraft> => Object.fromEntries(ROLE_NAMES.map(role => [role, of(role)])) as Record<RoleName, RoleDraft>;

/** The draft of the saved crews, each keyed by its saved name. */
export function crewsDraftOf({ list, default: fallback, repositories }: CrewSettings): CrewsDraft {
	return {
		crews: list.map(crew => ({ key: `saved ${crew.name}`, name: crew.name, roles: rolesOf(role => roleDraft(crew[role])) })),
		default: fallback === "" ? "" : `saved ${fallback}`,
		repositories: Object.fromEntries(Object.entries(repositories).map(([path, name]) => [path, `saved ${name}`])),
	};
}

export function addCrew(draft: CrewsDraft): CrewsDraft {
	const next = 1 + Math.max(0, ...draft.crews.map(crew => Number(/^new (\d+)$/.exec(crew.key)?.[1] ?? 0)));
	return { ...draft, crews: [...draft.crews, { key: `new ${next}`, name: "", roles: rolesOf(() => NO_ROLE) }] };
}

const changeCrew = (draft: CrewsDraft, key: string, change: (crew: CrewDraft) => CrewDraft): CrewsDraft =>
	({ ...draft, crews: draft.crews.map(crew => crew.key === key ? change(crew) : crew) });

export const renameCrew = (draft: CrewsDraft, key: string, name: string): CrewsDraft => changeCrew(draft, key, crew => ({ ...crew, name }));

/** A role with a change. Another agent starts with its own model and effort. */
export function editRole(draft: CrewsDraft, key: string, role: RoleName, change: Partial<RoleDraft>): CrewsDraft {
	return changeCrew(draft, key, crew => ({
		...crew,
		roles: { ...crew.roles, [role]: change.agent !== undefined && change.agent !== crew.roles[role].agent ? { ...NO_ROLE, agent: change.agent } : { ...crew.roles[role], ...change } },
	}));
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

export interface CrewRow {
	key: string;
	name: string;
	problem: string | null;
	roles: Readonly<Record<RoleName, RoleRow>>;
}

const planOf = (agent: AgentSetting): AgentPlan => ({ source: "pick", agent, workflow: null, unread: false });

const savedRole = (saved: CrewSettings, key: string, role: RoleName): Role | undefined => saved.list.find(crew => `saved ${crew.name}` === key)?.[role];

/** Why a saved agent may not hold the role, is not there to start, or leaves part of the choice out. */
function noteOf(role: RoleName, setting: AgentSetting, chosen: ModelChoice, sent: ModelChoice, sources: CrewSources): string | null {
	const barred = whySettingNotInRole(role, setting, programByName, sources.signInKinds);
	if (barred !== null) return barred;
	// Not known yet is nothing to warn about here: Settings says where each agent was found.
	if (lookupOf(sources.locations, setting) !== null) {
		const missing = whyRoleAgentMissing(role, setting, sources.locations);
		if (missing !== null) return missing;
	}
	const dropped = whyChoiceDropped(planOf(setting), chosen, sent);
	return dropped === null ? null : `The model or effort is left out for ${setting.name}: ${dropped}.`;
}

/** One role: what its fields show, and what Save keeps of it, or undefined for the default agent. */
function roleModel(key: string, role: RoleName, draft: RoleDraft, sources: CrewSources): { row: RoleRow; role: Role | undefined } {
	if (draft.agent === "") return { row: { pick: null, draft, problem: null, note: null }, role: undefined };
	const wanted = choiceOf({ model: draft.model === "" ? undefined : draft.model, effort: draft.effort === "" ? undefined : draft.effort });
	const before = savedRole(sources.saved, key, role);
	const unchanged = before !== undefined && sameRole(before, { agent: draft.agent, ...wanted }) ? before : undefined;
	const setting = findAgent(sources.agents, draft.agent);
	if (setting === null) {
		return { row: { pick: null, draft, problem: null, note: `${deletedRole(role, draft.agent)}, so the default agent is used.` }, role: { agent: draft.agent, ...wanted } };
	}
	const asked = modelAsked(planOf(setting), undefined, sources.lists, wanted);
	const note = noteOf(role, setting, wanted, asked.choice, sources);
	// One nobody touched is kept as saved, whatever the model list says by now.
	return { row: { pick: asked.pick, draft, problem: asked.problem, note }, role: unchanged ?? { agent: draft.agent, ...asked.choice } };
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
		const roles = ROLE_NAMES.map(role => [role, roleModel(crew.key, role, crew.roles[role], sources)] as const);
		const saved: Crew = { name };
		for (const [role, model] of roles) {
			if (model.role !== undefined) saved[role] = model.role;
		}
		const rows = Object.fromEntries(roles.map(([role, model]) => [role, model.row])) as Record<RoleName, RoleRow>;
		return { row: { key: crew.key, name: crew.name, problem, roles: rows }, crew: saved };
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
	const valid = built.length <= CREW_LIMIT && built.every(({ row }) => row.problem === null && ROLE_NAMES.every(role => row.roles[role].problem === null));
	return { rows: built.map(({ row }) => row), settings, valid };
}

/** The Timber tools whose model lists the fields need, space separated. */
export const toolsOf = ({ rows }: CrewsModel) => rows.flatMap(row => ROLE_NAMES.flatMap(role => row.roles[role].pick?.tool ?? [])).join(" ");

/** The saved agents whose provider rules keep them out of every role, with why. */
export function barredFromRoles(agents: readonly AgentSetting[], signInKinds: AgentSignInKinds): { name: string; why: string }[] {
	return agents.flatMap(setting => {
		const why = whyNoRole(setting, programByName, signInKinds);
		return why === null ? [] : [{ name: setting.name, why }];
	});
}
