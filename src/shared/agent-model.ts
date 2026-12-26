import { type AgentEffort, type AgentId, type AgentModels, agentById } from "./agent-registry";
import { agentProgram } from "./agent-resume";
import { agentWordsOf, startsWithEnv } from "./env-command";

/**
 * The model and effort level chosen for a dispatched agent (issue 1226), and
 * what they add to its command. Pure: the window shows the command this
 * makes, and the main process starts it, from the same function. How each
 * agent takes them is its row's `models` in ./agent-registry.ts, and no model
 * is named here.
 */

/** Both left out, an agent starts as its command says. */
export interface ModelChoice {
	/** The value the agent's model flag gets, as the agent or Timber lists it. */
	model?: string;
	/** The level, for an agent with an option for one. A level in a model's name is part of `model`. */
	effort?: string;
}

/** The longest model name, as Timber takes one. */
const MODEL_NAME_LIMIT = 256;

/** Whether a value can be given as a model: one word of the command that never reads as an option. */
export const isModelName = (value: unknown): value is string =>
	typeof value === "string" && value !== "" && value.length <= MODEL_NAME_LIMIT && value === value.trim() && !value.startsWith("-") && !/[\u0000-\u001f\u007f-\u009f]/.test(value);

/** Only letters, so a level reads the same as a flag's value and inside a quoted config value. Which levels exist is the agent's to say. */
export const isEffortLevel = (value: unknown): value is string => typeof value === "string" && /^[a-z]{1,16}$/.test(value);

/** The choice alone, with no key for what was not chosen, as it is kept and sent. */
export const choiceOf = ({ model, effort }: { model?: string | undefined; effort?: string | undefined }): ModelChoice => ({ ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) });

/** Whether anything was chosen. */
export const hasChoice = ({ model, effort }: ModelChoice) => model !== undefined || effort !== undefined;

/** The choice in a record from outside, or null when either is there and cannot be read: a bad one is never dropped, which would start another model. */
export function readModelChoice({ model, effort }: { model?: unknown; effort?: unknown }): ModelChoice | null {
	if ((model !== undefined && !isModelName(model)) || (effort !== undefined && !isEffortLevel(effort))) return null;
	return choiceOf({ model: model as string | undefined, effort: effort as string | undefined });
}

/** What a command takes, and what it names already. */
export interface CommandModels {
	agent: AgentId;
	models: AgentModels;
	/** The model or level the command names itself, to which the app adds no second one, or null. */
	fixedModel: string | null;
	fixedEffort: string | null;
}

/** The value one of the flags has among the words, spelled `--flag value`, `--flag=value`, or for a short flag `-fvalue`. Null when none names it. */
function flagValue(words: readonly string[], flags: readonly string[]): string | null {
	for (const [index, word] of words.entries()) {
		for (const flag of flags) {
			if (word === flag) return words[index + 1] ?? "";
			if (word.startsWith(`${flag}=`)) return word.slice(flag.length + 1);
			if (!flag.startsWith("--") && word.startsWith(flag)) return word.slice(flag.length);
		}
	}
	return null;
}

/** The value a config key is set to among the words, as `--config key=value` spells it, without its quotes. Null when none sets it. */
function configValue(words: readonly string[], flags: readonly string[], key: string): string | null {
	const values = words.flatMap((word, index) => flags.flatMap(flag => {
		if (word === flag) return [words[index + 1] ?? ""];
		if (!word.startsWith(flag)) return [];
		const rest = word.slice(flag.length);
		if (flag.startsWith("--")) return rest.startsWith("=") ? [rest.slice(1)] : [];
		return [rest.startsWith("=") ? rest.slice(1) : rest];
	}));
	const set = values.map(value => value.split("=")).find(([name]) => name!.trim() === key);
	return set === undefined ? null : set.slice(1).join("=").trim().replace(/^["'](.*)["']$/, "$1");
}

/** The level a command or its `env` names already. */
function fixedEffortOf(words: readonly string[], variables: Record<string, string>, { config, effort }: AgentModels): string | null {
	if (effort === null) return null;
	if ("key" in effort) return config === undefined ? null : configValue(words, config.flags, effort.key);
	const variable = effort.variable === undefined ? undefined : variables[effort.variable];
	return variable ?? flagValue(words, effort.flags);
}

/**
 * What a command takes, or null when it takes neither: an agent the registry
 * does not know or that has no option for a model, or an `env` command that
 * is not read through. The agent is the one picked for its row (`chosen`),
 * else the program's name, never the file it leads to, so the window and the
 * main process agree.
 */
export function commandModels(executable: string, args: readonly string[], chosen?: AgentId): CommandModels | null {
	const words = agentWordsOf(executable, args, program => agentProgram(program, null, chosen) !== null);
	const agent = startsWithEnv(words.executable) ? null : agentProgram(words.executable, null, chosen);
	const models = agent === null ? null : agentById(agent).models;
	if (agent === null || models === null) return null;
	// What follows `--` is a prompt.
	const end = words.arguments.indexOf("--");
	const own = end < 0 ? words.arguments : words.arguments.slice(0, end);
	const fixedModel = flagValue(own, models.flags) ?? (models.config === undefined ? null : configValue(own, models.config.flags, models.config.model));
	return { agent, models, fixedModel, fixedEffort: fixedEffortOf(own, words.env?.variables ?? {}, models) };
}

const effortWords = (effort: AgentEffort, models: AgentModels, level: string): string[] =>
	"key" in effort ? [models.config!.flags[0]!, `${effort.key}="${level}"`] : [effort.flags[0]!, level];

export interface AppliedChoice {
	/** The command's arguments, with what was chosen. */
	arguments: string[];
	/** Environment variables that would win over what was added. */
	unset: string[];
	/** Why part of the choice could not be added, as the end of a sentence, or null. */
	problem: string | null;
}

/** What one part of the choice adds, or why it cannot be added. A command that names the very value chosen needs nothing. */
function added(chosen: string | undefined, fixed: string | null, words: ((value: string) => string[]) | null, part: "model" | "effort level"): { words: string[]; problem: string | null } {
	if (chosen === undefined || chosen === fixed) return { words: [], problem: null };
	if (fixed !== null) return { words: [], problem: `its command already sets the ${part} ${fixed}, not ${chosen}` };
	return words === null ? { words: [], problem: `its command takes no ${part} from the app` } : { words: words(chosen), problem: null };
}

/**
 * A command's arguments with the choice. What is added goes after the typed
 * arguments, unlike the conversation words of ./agent-resume.ts, which read
 * the first argument to tell a prompt or a subcommand: and before any `--`,
 * since what follows is a prompt.
 */
export function applyModelChoice(executable: string, args: readonly string[], chosen: AgentId | undefined, { model, effort }: ModelChoice): AppliedChoice {
	const takes = commandModels(executable, args, chosen);
	const how = takes?.models.effort ?? null;
	const forModel = added(model, takes?.fixedModel ?? null, takes === null ? null : value => [takes.models.flags[0]!, value], "model");
	const forEffort = added(effort, takes?.fixedEffort ?? null, takes === null || how === null ? null : level => effortWords(how, takes.models, level), "effort level");
	const words = [...forModel.words, ...forEffort.words];
	const end = args.indexOf("--");
	const at = end < 0 ? args.length : end;
	return {
		arguments: [...args.slice(0, at), ...words, ...args.slice(at)],
		unset: forEffort.words.length > 0 && how !== null && !("key" in how) && how.variable !== undefined ? [how.variable] : [],
		problem: forModel.problem ?? forEffort.problem,
	};
}
