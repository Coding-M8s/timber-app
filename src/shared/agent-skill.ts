/**
 * Timber's agent skill (issue 687): a short `timber/SKILL.md` that tells
 * coding agents to use Timber instead of `git worktree add`. Timber writes,
 * checks, and removes it with `timber skills` (Coding-M8s/timber#288, its
 * docs/cli-contract.md, "Agent skills"); the app only shows what
 * `timber skills status --json` says and runs install and remove. Pure.
 */
import { type AgentSetting, agentCommand, expandConfigFolder, rowAgent } from "./agent";
import { isFullPath } from "./agent-lookup";
import { quoteWord } from "./command-line";
import { commandStyle } from "./command-style";
import { agentWordsOf } from "./env-command";
import type { TimberFailure } from "./model";
import { powershellString } from "./powershell-line";
import { describeTimberCommand } from "./timber-result";

/** How a target's stub stands, as Timber reports it. */
export type AgentSkillState = "missing" | "current" | "outdated" | "modified";

const STATES: readonly AgentSkillState[] = ["missing", "current", "outdated", "modified"];

/** One folder Timber writes the stub to. */
export interface AgentSkillTarget {
	/** Timber's id for the folder: `shared`, `claude`, or `grok` today. */
	id: string;
	/** The agent ids that read this folder. */
	agents: string[];
	/** The absolute path of the stub's SKILL.md. */
	path: string;
	/** Always true for the shared folder; else whether the agent's home folder exists, so that install writes it. */
	detected: boolean;
	state: AgentSkillState;
	/**
	 * The Claude Code Config folder this target was read with, as
	 * `CLAUDE_CONFIG_DIR` (issue 776). The app's own mark, never Timber's;
	 * left out for targets read with the app's own environment.
	 */
	configFolder?: string;
}

/** What `timber skills status --global --json` says, as far as the app uses it. */
export interface AgentSkillStatus {
	/** The Timber that answered, such as "0.5.0". */
	timberVersion: string;
	targets: AgentSkillTarget[];
	/**
	 * The Config folders of Claude Code rows that Timber also runs for, with
	 * `CLAUDE_CONFIG_DIR` set to each, in order (`claudeSkillFolders`). Empty
	 * when every row uses the app's own folder: then Timber runs once.
	 */
	configFolders: string[];
}

/** What Settings, Agents shows of the skill. */
export type AgentSkillView =
	/** No Timber is ready, or the Timber has no `skills`: the group is not shown, and nothing is said. */
	| { kind: "unsupported" }
	/** The status could not be read. */
	| { kind: "failed"; failure: TimberFailure }
	| { kind: "status"; status: AgentSkillStatus };

/** What Install, Update, and Remove run. Update is Install: Timber replaces an unedited stub from an earlier Timber. */
export type AgentSkillAction = "install" | "remove";

/** How an install or remove went, and the skill as read after it. */
export interface AgentSkillResult {
	outcome: "done" | "failed";
	/** The command as shown before it ran. */
	command: string;
	/** What Timber said for each target, such as `Wrote <path>`, one per line. */
	said: string[];
	/** Why it failed, or null when it did not. */
	failure: TimberFailure | null;
	view: AgentSkillView;
}

/** The status is read for the home folder, never a repository. */
export const AGENT_SKILL_STATUS_ARGUMENTS: readonly string[] = ["skills", "status", "--global", "--json"];

/** Everything after `timber` for Install (and Update) or Remove. Never `--force`: a stub the person edited stays theirs. */
export function agentSkillArguments(action: AgentSkillAction): string[] {
	return ["skills", action, "--global"];
}

/** The variable Timber reads for Claude Code's folder, as Claude Code does. */
export const CLAUDE_FOLDER_VARIABLE = "CLAUDE_CONFIG_DIR";

/** One run's command as shown: Timber's words, after what sets `CLAUDE_CONFIG_DIR` to a Config folder. PowerShell sets it for the commands after it too. */
export function describeSkillRun(args: readonly string[], folder: string | null): string {
	const command = describeTimberCommand(args);
	if (folder === null) return command;
	return commandStyle() === "powershell"
		? `$env:${CLAUDE_FOLDER_VARIABLE} = ${powershellString(folder)}; ${command}`
		: `${CLAUDE_FOLDER_VARIABLE}=${quoteWord(folder)} ${command}`;
}

/** The commands an action runs, one line per run, as they are shown before they run: the app's own environment first, then each Config folder. */
export function agentSkillCommand(action: AgentSkillAction, folders: readonly string[] = []): string {
	const args = agentSkillArguments(action);
	return [null, ...folders].map(folder => describeSkillRun(args, folder)).join("\n");
}

/** A folder without trailing separators, so `/a/` and `/a` are one folder, as Timber reads them. */
function withoutTrailingSeparator(folder: string): string {
	const trimmed = folder.replace(/[/\\]+$/, "");
	return trimmed === "" ? folder : trimmed;
}

/**
 * The Claude Code folder a saved row's sessions use, when it is not left to
 * the environment: the folder its own `env CLAUDE_CONFIG_DIR=...` sets,
 * which wins as it does when the agent runs, else its Config folder. Null
 * for a row that is not Claude Code, or one that leaves the folder alone.
 */
function rowClaudeFolder(setting: AgentSetting, home: string): string | null {
	const command = agentCommand(setting);
	if (!command.ok) return null;
	// A command that starts with `env` is the agent it runs (issue 659).
	const words = agentWordsOf(command.executable, command.arguments, program => rowAgent(setting, program) !== null);
	if (rowAgent(setting, words.executable)?.id !== "claude") return null;
	if (words.env !== null && Object.hasOwn(words.env.variables, CLAUDE_FOLDER_VARIABLE)) {
		// Claude Code, and Timber, read only a full path there.
		const typed = words.env.variables[CLAUDE_FOLDER_VARIABLE]!.trim();
		return isFullPath(typed) ? typed : null;
	}
	return expandConfigFolder(setting.configFolder, home);
}

/**
 * The distinct Claude Code folders of saved rows, other than the one the
 * app's own environment gives (`defaultFolder`), in row order (issue 776).
 * Timber's skill runs once for each with `CLAUDE_CONFIG_DIR` set to it, so
 * rows sharing a folder make one run, and none makes no extra run.
 */
export function claudeSkillFolders(agents: readonly AgentSetting[], home: string, defaultFolder: string): string[] {
	const seen = new Set([withoutTrailingSeparator(defaultFolder)]);
	const folders: string[] = [];
	for (const setting of agents) {
		const found = rowClaudeFolder(setting, home);
		if (found === null) continue;
		const folder = withoutTrailingSeparator(found);
		if (seen.has(folder)) continue;
		seen.add(folder);
		folders.push(folder);
	}
	return folders;
}

/** What a Timber without `skills` prints on standard error (0.3.0 prints `Error: unknown command 'skills'`). Only that shape counts, in either case. */
const UNKNOWN_TO_TIMBER = /^error: unknown command 'skills'/im;

/** Whether Timber refused because it has no `skills` command: a Timber from before Coding-M8s/timber#288. */
export function lacksSkills(stderr: string): boolean {
	return UNKNOWN_TO_TIMBER.test(stderr);
}

type Reading = { ok: true; value: AgentSkillStatus } | { ok: false; message: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

function readTarget(value: unknown): AgentSkillTarget | null {
	if (!isRecord(value)) return null;
	const { id, agents, path, detected, state } = value;
	if (!isText(id) || !isText(path) || typeof detected !== "boolean" || !STATES.includes(state as AgentSkillState)) return null;
	if (!Array.isArray(agents) || !agents.every(isText)) return null;
	return { id, agents: [...agents], path, detected, state: state as AgentSkillState };
}

/** Read what `timber skills status --json` printed. Anything not in the documented shape is refused whole. */
export function readAgentSkillStatus(stdout: string): Reading {
	const refused: Reading = { ok: false, message: "Timber's answer about the agent skill is not in a form this app can read." };
	let parsed: unknown;
	try {
		parsed = JSON.parse(stdout);
	} catch {
		return refused;
	}
	if (!isRecord(parsed) || parsed.schemaVersion !== 1 || !isText(parsed.timberVersion) || !Array.isArray(parsed.targets)) return refused;
	const targets = parsed.targets.map(readTarget);
	if (targets.some(target => target === null)) return refused;
	return { ok: true, value: { timberVersion: parsed.timberVersion, targets: targets as AgentSkillTarget[], configFolders: [] } };
}

/** The lines Timber printed for each target, without blank ones. */
export function saidLines(text: string): string[] {
	return text.split(/\r?\n/).map(line => line.trim()).filter(line => line !== "");
}
