/**
 * Timber's agent skill (issue 687): a short `timber/SKILL.md` that tells
 * coding agents to use Timber instead of `git worktree add`. Timber writes,
 * checks, and removes it with `timber skills` (Coding-M8s/timber#288, its
 * docs/cli-contract.md, "Agent skills"); the app only shows what
 * `timber skills status --json` says and runs install and remove. Pure.
 */
import type { TimberFailure } from "./model";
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
}

/** What `timber skills status --global --json` says, as far as the app uses it. */
export interface AgentSkillStatus {
	/** The Timber that answered, such as "0.5.0". */
	timberVersion: string;
	targets: AgentSkillTarget[];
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

/** The command an action runs, as it is shown before it runs. */
export function agentSkillCommand(action: AgentSkillAction): string {
	return describeTimberCommand(agentSkillArguments(action));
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
	return { ok: true, value: { timberVersion: parsed.timberVersion, targets: targets as AgentSkillTarget[] } };
}

/** The lines Timber printed for each target, without blank ones. */
export function saidLines(text: string): string[] {
	return text.split(/\r?\n/).map(line => line.trim()).filter(line => line !== "");
}
