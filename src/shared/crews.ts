/**
 * Roles and crews (issue 1231). A role is a saved agent with a model and an
 * effort level; a crew is a named set of roles. One crew is the default and a
 * repository can name another. Kept in the app's preferences, by name, never
 * in the repository. Pure.
 */
import { type ModelChoice, choiceOf, readModelChoice } from "./agent-model";
import { LABEL_NAME_LIMIT } from "./issue-lists";
import { sameLabel } from "./quick-filters";
import { cleanSessionName } from "./terminal";
import { displayText } from "./timber-record";

export const ROLE_NAMES = ["orchestrator", "implementer", "reviewer"] as const;
export type RoleName = typeof ROLE_NAMES[number];

/** A saved agent, by its name in Settings, Agents, with what was chosen for it. */
export interface Role extends ModelChoice {
	agent: string;
}

/** One of a crew's three roles, with who takes over at a plan limit (issue 1247), a saved agent of another provider. */
export interface CrewRole extends Role {
	fallback?: Role;
}

/** A role that builds the issues with a label, in place of the implementer (issue 1240). */
export interface LabelRule extends Role {
	label: string;
}

/**
 * A role left out uses the repository's default agent. `rules` are in the
 * order they are tried, and left out when there are none.
 */
export type Crew = { name: string; rules?: readonly LabelRule[] } & Partial<Record<RoleName, CrewRole>>;

export interface CrewSettings {
	list: readonly Crew[];
	/** The crew of every repository that names none, or "" for no crew. */
	default: string;
	/** The crew a repository uses instead, by the path of its primary checkout. */
	repositories: Readonly<Record<string, string>>;
}

/** The most crews the list can hold. */
export const CREW_LIMIT = 20;

/** The most label rules a crew can hold. */
export const RULE_LIMIT = 20;

/** A rule's label, made as a listed issue's is (./issue-search.ts) so that the two can match, or "" for none. */
export const cleanLabel = (text: string) => text.trim() === "" ? "" : displayText(text.trim(), LABEL_NAME_LIMIT);

/** The first rule whose label an issue has, or null. Labels that were not read match none. */
export function ruleFor<Rule extends LabelRule>(rules: readonly Rule[], labels: readonly string[] | null): Rule | null {
	return rules.find(rule => labels?.some(label => sameLabel(label.trim(), rule.label)) === true) ?? null;
}

export const noCrews = (): CrewSettings => ({ list: [], default: "", repositories: {} });

/** The crew a repository uses, or null for none. */
export function crewFor({ list, default: fallback, repositories }: CrewSettings, repository: string): Crew | null {
	const name = Object.hasOwn(repositories, repository) ? repositories[repository] : fallback;
	return list.find(crew => crew.name === name) ?? null;
}

/** A repository's role, or null when its crew sets none. */
export const roleFor = (settings: CrewSettings, repository: string, role: RoleName): CrewRole | null => crewFor(settings, repository)?.[role] ?? null;

/** What is wrong with a crew's name beside the other crews' names, or null when it can be saved. */
export function crewNameProblem(name: string, others: readonly string[]): string | null {
	const cleaned = cleanSessionName(name);
	if (cleaned === null) return "Give the crew a name.";
	const folded = cleaned.toLocaleLowerCase();
	return others.some(other => cleanSessionName(other)?.toLocaleLowerCase() === folded) ? `Another crew is already called "${cleaned}".` : null;
}

/** The settings without a repository that left the app. */
export function forgetCrewRepository(settings: CrewSettings, path: string): CrewSettings {
	return { ...settings, repositories: Object.fromEntries(Object.entries(settings.repositories).filter(([named]) => named !== path)) };
}

/**
 * The crews once saved agents were renamed, all at once, from each old name to
 * its new one. A role on an agent that was removed keeps its name, so it can
 * say so, unless another agent takes that name in the same save: then the role
 * is left out rather than moved to an agent nobody chose for it.
 */
export function renameRoleAgents(settings: CrewSettings, renames: ReadonlyMap<string, string>): CrewSettings {
	const taken = new Set(renames.values());
	const after = <Held extends Role>(role: Held): Held | null => {
		const name = renames.get(role.agent);
		if (name !== undefined) return { ...role, agent: name };
		return taken.has(role.agent) ? null : role;
	};
	const afterRole = ({ fallback, ...role }: CrewRole): CrewRole | null => {
		const kept = after<Role>(role);
		const other = fallback === undefined ? null : after(fallback);
		return kept === null || other === null ? kept : { ...kept, fallback: other };
	};
	return { ...settings, list: settings.list.map(crew => withRoles(crew.name, role => crew[role] === undefined ? null : afterRole(crew[role]), (crew.rules ?? []).flatMap(rule => after(rule) ?? []))) };
}

/** A crew with the roles `of` gives, and these rules. */
function withRoles(name: string, of: (role: RoleName) => CrewRole | null, rules: readonly LabelRule[]): Crew {
	const crew: Crew = { name, ...(rules.length === 0 ? {} : { rules }) };
	for (const role of ROLE_NAMES) {
		const found = of(role);
		if (found !== null) crew[role] = found;
	}
	return crew;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A role from outside, or null when it cannot be read. */
function readRole(value: unknown): Role | null {
	if (!isRecord(value)) return null;
	const { agent } = value;
	const choice = readModelChoice(value);
	return typeof agent !== "string" || agent === "" || cleanSessionName(agent) !== agent || choice === null ? null : { agent, ...choice };
}

/** A crew's role from outside, or null when it or its fallback cannot be read. */
function readCrewRole(value: unknown): { role: CrewRole | null; whole: boolean } {
	const role = readRole(value);
	const given = isRecord(value) ? value.fallback : undefined;
	const fallback = given === undefined ? null : readRole(given);
	return { role: role === null || fallback === null ? role : { ...role, fallback }, whole: role !== null && (given === undefined || fallback !== null) };
}

/** A label rule from outside, or null when it cannot be read. */
function readRule(value: unknown): LabelRule | null {
	const role = readRole(value);
	const label = isRecord(value) ? value.label : undefined;
	return role === null || typeof label !== "string" || label === "" || cleanLabel(label) !== label ? null : { label, ...role };
}

/** A crew's rules from outside, those that can be read, and whether that is all of them. */
function readRules(value: unknown): { rules: LabelRule[]; whole: boolean } {
	if (value === undefined) return { rules: [], whole: true };
	if (!Array.isArray(value)) return { rules: [], whole: false };
	const rules = value.slice(0, RULE_LIMIT).flatMap(entry => readRule(entry) ?? []);
	return { rules, whole: rules.length === value.length };
}

/** A crew from outside, with whether every role and rule in it was read, or null when the crew itself cannot be. */
function readCrew(value: unknown, others: readonly Crew[]): { crew: Crew; whole: boolean } | null {
	if (!isRecord(value) || typeof value.name !== "string" || cleanSessionName(value.name) !== value.name) return null;
	if (crewNameProblem(value.name, others.map(other => other.name)) !== null) return null;
	const roles = ROLE_NAMES.map(role => [role, value[role] === undefined ? { role: null, whole: true } : readCrewRole(value[role])] as const);
	const read = new Map(roles);
	const { rules, whole } = readRules(value.rules);
	return { crew: withRoles(value.name, role => read.get(role)?.role ?? null, rules), whole: whole && roles.every(([, found]) => found.whole) };
}

/** Every crew of a list that can be read, and whether that is the whole list. */
function readList(list: unknown): { crews: Crew[]; whole: boolean } {
	if (!Array.isArray(list)) return { crews: [], whole: false };
	let whole = list.length <= CREW_LIMIT;
	const crews: Crew[] = [];
	for (const entry of list.slice(0, CREW_LIMIT)) {
		const read = readCrew(entry, crews);
		whole &&= read?.whole === true;
		if (read !== null) crews.push(read.crew);
	}
	return { crews, whole };
}

/** Each repository's own crew, of those that name one there is, and whether that is all of them. */
function readPicks(repositories: unknown, named: (name: unknown) => boolean): { picks: Record<string, string>; whole: boolean } {
	if (!isRecord(repositories)) return { picks: {}, whole: false };
	const picks = Object.entries(repositories);
	const kept = picks.filter((pick): pick is [string, string] => pick[0] !== "" && named(pick[1]));
	return { picks: Object.fromEntries(kept), whole: kept.length === picks.length };
}

/** What can be read of the settings, and whether that is all of it. */
function readParts(value: unknown): { settings: CrewSettings; whole: boolean } {
	const { list, default: fallback, repositories } = isRecord(value) ? value : {};
	const read = readList(list);
	const named = (name: unknown): name is string => read.crews.some(crew => crew.name === name);
	const picked = readPicks(repositories, named);
	const whole = read.whole && picked.whole && (fallback === "" || named(fallback));
	return { settings: { list: read.crews, default: named(fallback) ? fallback : "", repositories: picked.picks }, whole };
}

/** The crews preference from outside, or undefined when any of it cannot be read, so a save never keeps half of what was asked. */
export function readCrewSettings(value: unknown): CrewSettings | undefined {
	const { settings, whole } = readParts(value);
	return whole ? settings : undefined;
}

/** What is kept of a saved value that cannot be read whole: every crew and role that can be. */
export const salvageCrewSettings = (value: unknown): CrewSettings => readParts(value).settings;

/** The crews as they go into the settings file. */
export function writeCrewSettings({ list, default: fallback, repositories }: CrewSettings): CrewSettings {
	const copy = (role: Role): Role => ({ agent: role.agent, ...choiceOf(role) });
	const copyRole = (role: CrewRole): CrewRole => ({ ...copy(role), ...(role.fallback === undefined ? {} : { fallback: copy(role.fallback) }) });
	return {
		list: list.map(crew => withRoles(crew.name, role => crew[role] === undefined ? null : copyRole(crew[role]), (crew.rules ?? []).map(rule => ({ label: rule.label, ...copy(rule) })))),
		default: fallback,
		repositories: { ...repositories },
	};
}

export const sameRole = (one: Role | undefined, other: Role | undefined): boolean =>
	one?.agent === other?.agent && one?.model === other?.model && one?.effort === other?.effort;

/** Whether two crew roles are the same, their fallbacks too. */
export const sameCrewRole = (one: CrewRole | undefined, other: CrewRole | undefined): boolean => sameRole(one, other) && sameRole(one?.fallback, other?.fallback);

/** Whether two crews have the same rules in the same order. */
const sameRules = (one: readonly LabelRule[] = [], other: readonly LabelRule[] = []) =>
	one.length === other.length && one.every((rule, index) => rule.label === other[index]!.label && sameRole(rule, other[index]));

export function sameCrewSettings(one: CrewSettings, other: CrewSettings): boolean {
	const paths = Object.keys(one.repositories);
	return one.default === other.default
		&& paths.length === Object.keys(other.repositories).length && paths.every(path => one.repositories[path] === other.repositories[path])
		&& one.list.length === other.list.length && one.list.every((crew, index) => {
			const twin = other.list[index]!;
			return crew.name === twin.name && sameRules(crew.rules, twin.rules) && ROLE_NAMES.every(role => sameCrewRole(crew[role], twin[role]));
		});
}
