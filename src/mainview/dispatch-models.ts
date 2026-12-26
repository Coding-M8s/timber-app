import { type CommandModels, type ModelChoice, applyModelChoice, commandModels, hasChoice, isModelName } from "../shared/agent-model";
import { agentCommand } from "../shared/agent";
import { type AgentId, agentById } from "../shared/agent-registry";
import type { ArenaModel } from "../shared/arenas";
import { describeCommandLine } from "../shared/command-line";
import type { ArenaModelSuggestions } from "./arena-models-format";
import type { AgentPlan } from "./components/worktree-modes/agent-choice";

/**
 * Dispatch's Model and Effort fields (issue 1226): what a row's agent takes,
 * Timber's model list for it as the fields show it, what they come to, and
 * the command that then runs. Pure, so it is tested without a window.
 */

/** The order levels show in. One not named here follows these, in the list's order. */
const LEVEL_ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
const rankOf = (level: string) => (LEVEL_ORDER.indexOf(level) + 1) || LEVEL_ORDER.length + 1;
const inOrder = (levels: readonly string[]) => [...levels].sort((one, other) => rankOf(one) - rankOf(other));

/** One entry of the Model list: a model, or one name and its levels where each level is a model of its own, as Antigravity and Cursor CLI list them. */
export interface ModelGroup extends ArenaModel {
	/** The model each level is, when the level is part of the name, else null. */
	variants: Readonly<Record<string, string>> | null;
	/** Whether `value` is a model itself, so it needs no level. */
	plain: boolean;
}

/** The name and level of a model whose id says the one level Timber lists for it, or null. A `-fast` after the level is part of the name. */
function variantOf({ value, efforts }: ArenaModel): { name: string; level: string } | null {
	if (efforts?.length !== 1) return null;
	const [level] = efforts as [string];
	const found = new RegExp(`^(.+)-${level}(-fast)?$`).exec(value);
	return found === null ? null : { name: `${found[1]}${found[2] ?? ""}`, level };
}

/** A label without the id Timber repeats after it and the level it names. */
const nameLabel = ({ value, label }: ArenaModel, level: string) => label.replace(` (${value})`, "").replace(new RegExp(`\\s*\\(?\\b${level}\\b\\)?`, "i"), "");

export function modelGroups(models: readonly ArenaModel[]): ModelGroup[] {
	const variants = new Map<string, { level: string; model: ArenaModel }[]>();
	for (const model of models) {
		const found = variantOf(model);
		if (found !== null) variants.set(found.name, [...variants.get(found.name) ?? [], { level: found.level, model }]);
	}
	const groups = new Map<string, ModelGroup>();
	for (const model of models) {
		const name = variantOf(model)?.name ?? model.value;
		if (groups.has(name)) continue;
		const levels = variants.get(name);
		if (levels === undefined) {
			groups.set(name, { ...model, variants: null, plain: true });
			continue;
		}
		const plain = models.find(other => other.value === name);
		const first = inOrder(levels.map(entry => entry.level))[0]!;
		const lowest = levels.find(entry => entry.level === first)!;
		groups.set(name, {
			value: name,
			label: plain?.label ?? nameLabel(lowest.model, first),
			variants: Object.fromEntries(levels.map(entry => [entry.level, entry.model.value])),
			plain: plain !== undefined,
		});
	}
	return [...groups.values()];
}

/** The fields as the person left them, for the agent of the registry they were filled in for: another agent ignores them. */
export interface ModelFields {
	agent: AgentId;
	/** The Model field's text. */
	model: string;
	/** The level picked, or "" for none. */
	effort: string;
}

/** What a row's Model and Effort fields show. */
export interface ModelPick {
	fields: ModelFields;
	/** The agent's name, for the list's notes. */
	name: string;
	/** Timber's tool that lists its models, or null. */
	tool: string | null;
	/** What the command sets already, shown in place of a field, or null. */
	fixedModel: string | null;
	fixedEffort: string | null;
	suggestions: ArenaModelSuggestions | undefined;
	placeholder: string;
	/** The levels to pick from; none for no Effort field. */
	levels: readonly string[];
	/** Whether the agent's own level can be left: not for a model that is only listed with one. */
	defaultLevel: boolean;
	/** The level the Effort field shows. */
	level: string;
}

export interface ModelAsked {
	/** Null when the row's agent takes no model. */
	pick: ModelPick | null;
	/** What is dispatched: nothing for the agent's own. */
	choice: ModelChoice;
	problem: string | null;
	/** The agent's command with the choice, or null without one. */
	command: string | null;
}

const NOTHING_ASKED: ModelAsked = { pick: null, choice: {}, problem: null, command: null };

/** The command of the agent a plan starts, or null without one, as for a phone, which has no saved command. */
function commandOfPlan(plan: AgentPlan): { executable: string; arguments: readonly string[]; chosen: AgentId | undefined } | null {
	if (plan.source === "workflow") return plan.kind === "command" ? { executable: plan.executable, arguments: plan.args, chosen: undefined } : null;
	const built = plan.agent === null ? null : agentCommand(plan.agent);
	return built?.ok ? { executable: built.executable, arguments: built.arguments, chosen: plan.agent!.agent } : null;
}

interface Levels {
	levels: readonly string[];
	defaultLevel: boolean;
	level: string;
	choice: ModelChoice;
}

/**
 * A name whose level is part of the model's name: each level is a model of its
 * own, so a fixed model has none to pick. The very id of a variant, typed or
 * pasted, is that variant until a level is picked. A level the command fixes
 * picks the variant of that level, and leaves none to pick.
 */
function variantLevels(group: ModelGroup, variants: Readonly<Record<string, string>>, named: string, picked: string, { fixedModel, fixedEffort }: CommandModels): Levels {
	if (fixedModel !== null) return { levels: [], defaultLevel: true, level: "", choice: {} };
	const levels = inOrder(Object.keys(variants));
	const typed = levels.find(level => variants[level] === named);
	const fallback = typed ?? (group.plain ? "" : levels.includes("medium") ? "medium" : levels[0]!);
	const asked = fixedEffort === null ? picked : typed ?? fixedEffort;
	const level = levels.includes(asked) ? asked : fallback;
	return { levels: fixedEffort === null ? levels : [], defaultLevel: group.plain && typed === undefined, level, choice: { model: variants[level] ?? group.value } };
}

/** A typed or listed model, or none, with a level of its own option: those Timber lists for it, else the agent's. */
function optionLevels(group: ModelGroup | undefined, model: string, picked: string, offered: readonly string[] | null): Levels {
	const levels = offered === null ? [] : inOrder(group?.efforts?.length ? group.efforts : offered);
	const level = levels.includes(picked) ? picked : "";
	return { levels, defaultLevel: true, level, choice: { ...(model === "" ? {} : { model }), ...(level === "" ? {} : { effort: level }) } };
}

/** The levels of the model named, the one picked among them, and the model and level that are then dispatched. */
function levelsOf(groups: readonly ModelGroup[], takes: CommandModels, text: string, picked: string): Levels {
	const { fixedModel, fixedEffort, models } = takes;
	const named = fixedModel ?? text;
	const group = groups.find(one => one.value === named || Object.values(one.variants ?? {}).includes(named));
	if (group?.variants != null) return variantLevels(group, group.variants, named, picked, takes);
	return optionLevels(group, fixedModel === null ? text : "", picked, fixedEffort === null ? models.effort?.levels ?? null : null);
}

/** The text of the fields filled in for this agent; another agent's are left aside, and untouched ones start at `initial`. */
const fieldsFor = (fields: ModelFields | undefined, agent: AgentId, initial: ModelChoice): ModelFields =>
	fields?.agent === agent ? fields : { agent, model: initial.model ?? "", effort: initial.effort ?? "" };

function placeholderOf({ arenaModelExample }: ReturnType<typeof agentById>): string {
	return arenaModelExample?.required === true ? arenaModelExample.model : "Default model";
}

/** The command with the choice as one line, as it then runs, or null when nothing was chosen. */
function chosenCommand({ executable, arguments: args, chosen }: NonNullable<ReturnType<typeof commandOfPlan>>, choice: ModelChoice): string | null {
	return hasChoice(choice) ? describeCommandLine([executable, ...applyModelChoice(executable, args, chosen, choice).arguments]) : null;
}

/**
 * Why part of a wanted model and effort does not reach the command of the
 * agent a plan starts, as the end of a sentence, or null. `sent` is what is
 * asked for in its place.
 */
export function whyChoiceDropped(plan: AgentPlan, wanted: ModelChoice, sent: ModelChoice): string | null {
	const command = commandOfPlan(plan);
	// A level that is part of the model's name, as Antigravity CLI's, went with the model asked for.
	const folded = wanted.model !== undefined && sent.model !== undefined && sent.model !== wanted.model;
	if (command === null || folded) return null;
	const { problem } = applyModelChoice(command.executable, command.arguments, command.chosen, wanted);
	if (problem !== null) return problem;
	const fixed = commandModels(command.executable, command.arguments, command.chosen)?.fixedEffort;
	return wanted.effort === undefined || sent.effort === wanted.effort || fixed === wanted.effort ? null : `its model takes no effort level ${wanted.effort}`;
}

/** `initial` is what the fields start at, such as a crew role's model and effort (issue 1231). */
export function modelAsked(plan: AgentPlan, fields: ModelFields | undefined, lists: Readonly<Record<string, ArenaModelSuggestions>>, initial: ModelChoice = {}): ModelAsked {
	const command = commandOfPlan(plan);
	// A phone has no saved command: what was wanted goes as it is, for the desktop to add.
	if (command === null) return { ...NOTHING_ASKED, choice: initial };
	const takes = commandModels(command.executable, command.arguments, command.chosen);
	if (takes === null) return NOTHING_ASKED;
	const agent = agentById(takes.agent);
	const mine = fieldsFor(fields, takes.agent, initial);
	const tool = agent.arenaTool;
	const list = tool === null ? undefined : lists[tool];
	const groups = list?.state === "listed" ? modelGroups(list.models) : [];
	const text = takes.fixedModel === null ? mine.model.trim() : "";
	const { levels, defaultLevel, level, choice } = levelsOf(groups, takes, text, mine.effort);
	const pick: ModelPick = {
		fields: mine, name: agent.name, tool, fixedModel: takes.fixedModel, fixedEffort: takes.fixedEffort, levels, defaultLevel, level,
		// Timber's advice speaks of a tool's own effort setting, which the field beside it replaces.
		suggestions: list?.state === "listed" ? { state: "listed", models: groups, warning: null } : list,
		placeholder: placeholderOf(agent),
	};
	if (text !== "" && !isModelName(text)) return { pick, choice: {}, problem: "A model name is one line of at most 256 characters that does not start with \"-\".", command: null };
	return { pick, choice, problem: null, command: chosenCommand(command, choice) };
}
