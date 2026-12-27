import { type AgentSetting, findAgent } from "./agent";
import { type ModelChoice, choiceOf, commandModels } from "./agent-model";
import { type AgentId, agentById } from "./agent-registry";
import { type AgentSignInKinds, whyAgentMayNot } from "./agent-rules";
import { type ArenaGroup, type NewArenaRequest, type OfferedArenaTool, TASK_FILE_PLACEHOLDER, arenaNewArguments, isArenaName } from "./arenas";
import { issueUpdateCommand } from "./bots";
import { type DispatchTask, isFix } from "./dispatch";
import { type ProgramOf, programByName, savedCommand } from "./dispatch-offer";
import { issueLinkSelector } from "./issue-trackers";
import type { IssueTracker } from "./model";
import { type Recommendation, RECOMMENDATION_LIMIT } from "./race-attempt";
import { type Racer, RACE_LEAST } from "./racers";
import { mergeBaseCommand } from "./stacked-start";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "./timber-result";

/**
 * A race (issue 1244): two or more saved agents try the same task in a Timber
 * arena, and the person keeps one. Pure: who may race and why not, the arena a
 * race is run as, and what is kept of each attempt. The arena's rules are
 * Timber's (./arenas.ts); the work is ./dispatch-runner.ts.
 */

/** What every racer is told under its task, so a race does not end in one pull request for each agent. */
export const RACE_BRIEF = "Other agents work on this same task, each in its own worktree, and the person keeps one. Commit your work here. Open no pull request, even where told to above: the person decides after they pick.";

/** The task an issue's racers get. */
export const issueRaceTask = (title: string | null, url: string): string => [title, url].filter(Boolean).join("\n\n");

/** `recommend <label> <reason>`, as the orchestrator sends it of a race, or null for any other text. */
export function readRecommend(text: string): Recommendation | null {
	const match = /^\s*recommend\s+([a-z][a-z0-9_-]*)(?:[\s:]+([\s\S]*))?$/i.exec(text);
	return match === null ? null : { label: match[1]!.toLowerCase(), reason: (match[2] ?? "").trim().slice(0, RECOMMENDATION_LIMIT) };
}

/** A task's text with the race's line under it. */
export const racedTask = (task: string): string => `${task}\n\n${RACE_BRIEF}`;

/** The words of a command that are not the flags the app reads a model and an effort from. */
function ownArguments(args: readonly string[], agent: AgentId): string[] {
	const { models } = agentById(agent);
	if (models === null) return [...args];
	const flags = [...models.flags, ...(models.effort !== null && "flags" in models.effort ? models.effort.flags : [])];
	const keys = models.config === undefined ? [] : [models.config.model, ...(models.effort !== null && "key" in models.effort ? [models.effort.key] : [])];
	const own: string[] = [];
	for (let at = 0; at < args.length; at++) {
		const word = args[at]!;
		if (flags.includes(word)) at++;
		else if (models.config?.flags.includes(word) && keys.includes((args[at + 1] ?? "").split("=")[0]!)) at++;
		else if (!flags.some(flag => word.startsWith(flag.startsWith("--") ? `${flag}=` : flag))) own.push(word);
	}
	return own;
}

/** A saved agent as its race runs it: the arena tool, with the model and effort it starts with. */
export interface RaceRun extends ModelChoice {
	agent: AgentId;
	tool: string;
}

export type RacerJudgment = { ok: true; run: RaceRun } | { ok: false; why: string };

/** What a race needs of the repository it would run in, as plan approval judges it (issue 1325). */
export interface RaceHere {
	/** Workers at once, or null where it is not read. */
	limit: number | null;
	/** As `RaceRules.tools`. */
	tools: readonly OfferedArenaTool[] | null;
	/** Why the Timber found runs no race at all, or null. */
	noArenas: string | null;
}

export interface RaceRules {
	programOf: ProgramOf;
	kinds: AgentSignInKinds;
	/** The tools the Timber found runs in an arena, or null where they are not read: Timber then says for itself. */
	tools: readonly OfferedArenaTool[] | null;
	/** `person` picked it in Dispatch; `app` starts it inside an approved plan. */
	by: "dispatch" | "app";
}

/**
 * Why a command cannot be run by an arena, or what the arena runs for it. A
 * race starts Timber's own tool with a model and an effort and nothing else, so
 * a command with words, a folder, or a path of its own is left out: they could
 * choose another account, or hold a restriction the race would drop.
 */
function arenaProgram(setting: AgentSetting, programOf: ProgramOf): { agent: AgentId; tool: string; model: string | null; effort: string | null } | string {
	const command = savedCommand(setting);
	const agent = command === null ? null : programOf(command.executable, command.arguments, command.chosen ?? null);
	const tool = agent === null ? null : agentById(agent).arenaTool;
	if (command === null || agent === null || tool === null) return "Timber's arenas do not run its command.";
	const own = !agentById(agent).executables.includes(command.executable) || setting.configFolder !== undefined || ownArguments(command.arguments, agent).length > 0;
	if (own) return "Its command has its own arguments, path, or config folder, which an arena does not use.";
	const named = commandModels(command.executable, command.arguments, command.chosen);
	return { agent, tool, model: named?.fixedModel ?? null, effort: named?.fixedEffort ?? null };
}

/** Whether a saved agent may race as chosen, and what the arena runs for it. */
export function judgeRacer(racer: Racer, agents: readonly AgentSetting[], { programOf, kinds, tools, by }: RaceRules): RacerJudgment {
	const setting = findAgent(agents, racer.agent);
	if (setting === null) return { ok: false, why: `There is no agent named ${racer.agent} in Settings, Agents.` };
	const no = (why: string): RacerJudgment => ({ ok: false, why: `${setting.name} cannot race. ${why}` });
	const program = arenaProgram(setting, programOf);
	if (typeof program === "string") return no(program);
	const { agent, tool } = program;
	const barred = whyAgentMayNot({ agent, name: setting.name, act: "start", by, inApprovedPlan: by === "app" }, { agentFollowUpsOff: [], agentSignInKinds: kinds });
	if (barred !== null) return { ok: false, why: barred };
	const offered = tools === null ? null : tools.find(candidate => candidate.tool === tool);
	if (offered === undefined) return no("The Timber found does not run it in an arena.");
	const model = racer.model ?? program.model ?? undefined;
	const effort = racer.effort ?? program.effort ?? undefined;
	if (effort !== undefined && offered !== null && !offered.effort) return no("Timber takes no effort level for it in an arena.");
	return { ok: true, run: { agent, tool, ...choiceOf({ model, effort }) } };
}

/** Why a race cannot run with these agents, or what the arena runs for each, in order. */
export function judgeRace(racers: readonly Racer[], agents: readonly AgentSetting[], rules: RaceRules): { ok: true; runs: RaceRun[] } | { ok: false; why: string } {
	if (racers.length < RACE_LEAST) return { ok: false, why: `A race takes at least ${RACE_LEAST} agents.` };
	const runs: RaceRun[] = [];
	for (const racer of racers) {
		const judged = judgeRacer(racer, agents, rules);
		if (!judged.ok) return judged;
		runs.push(judged.run);
	}
	return { ok: true, runs };
}

/** One arena group for each racer, so each attempt is one racer, in order. */
export const raceGroups = (runs: readonly RaceRun[]): ArenaGroup[] =>
	runs.map(({ tool, model, effort }) => ({ kind: "tool", tool, model: model ?? null, effort: effort ?? null, runs: 1 }));

/** The task a race is of: an issue, or a branch for one with none. */
export type RaceOf = { tracker: IssueTracker; key: string } | { branch: string };

/**
 * What names a race's arena to Timber: an issue's whole selector, so Timber
 * links every attempt to it, else the branch. Null where Timber cannot be
 * given the key.
 */
export const raceName = (task: RaceOf): string | null => "branch" in task ? task.branch : issueLinkSelector(task.tracker, task.key);

/** The arena Timber makes of that name. */
export function raceArena(task: RaceOf): string {
	if ("branch" in task) return task.branch;
	return task.tracker === "github" ? `gh-${task.key}` : task.key.toLowerCase();
}

/** Why a branch cannot name a race's arena, or null. */
export const raceBranchProblem = (branch: string): string | null =>
	isArenaName(branch) ? null : "A race's branch names its arena: up to 48 lower-case letters, digits, dashes and underscores, starting with a letter.";

/** The `timber arena new` a race runs, as it is shown before it does. */
export function raceCommand(task: RaceOf, runs: readonly RaceRun[], base: string | null, resultFile: string): string {
	const name = raceName(task) ?? raceArena(task);
	return describeTimberCommand(arenaNewArguments({ name, groups: raceGroups(runs), base }, TASK_FILE_PLACEHOLDER, resultFile));
}

/** A race's agents as its command names them: their tools, models and efforts, whether or not they may race. Null when that cannot be said. */
export function raceRunsOf(racers: readonly Racer[], agents: readonly AgentSetting[]): RaceRun[] | null {
	const judged = judgeRace(racers, agents, { programOf: programByName, kinds: {}, tools: null, by: "dispatch" });
	return judged.ok ? judged.runs : null;
}

/** What a race runs: the arena, the assignee `arena new` cannot set, and what follows a start from a blocker's branch. */
export function raceCommands(task: DispatchTask, agents: readonly AgentSetting[]): string[] {
	const runs = raceRunsOf(task.racers ?? [], agents);
	if (runs === null) return [];
	const from = isFix(task) ? undefined : task.from;
	const arena = raceCommand(task, runs, from?.base ?? null, RESULT_FILE_PLACEHOLDER);
	const assign = isFix(task) ? [] : [issueUpdateCommand(task.key, { tracker: task.tracker, assignee: "me" })];
	return [arena, ...assign, ...(from === undefined ? [] : [mergeBaseCommand(from)])];
}

export const raceRequest = (repository: string, name: string, task: string, runs: readonly RaceRun[], base: string | null): NewArenaRequest =>
	({ repository, name, task, groups: raceGroups(runs), base });
