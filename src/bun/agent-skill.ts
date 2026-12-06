import {
	AGENT_SKILL_STATUS_ARGUMENTS, type AgentSkillAction, type AgentSkillResult, type AgentSkillView,
	agentSkillArguments, lacksSkills, readAgentSkillStatus, saidLines,
} from "../shared/agent-skill";
import type { TimberFailure, TimberStatus } from "../shared/model";
import { describeTimberCommand } from "../shared/timber-result";
import { messageOf } from "../shared/error-message";
import { type Captured, runCaptured, safeHome } from "./timber-settings";

/** Reading the status and writing a few small files is quick, so anything this slow is stuck. */
const SKILL_TIMEOUT_MS = 30_000;

type Environment = Record<string, string | undefined>;

export interface AgentSkillDependencies {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	environment?: Environment;
	/** Where Timber runs. The skill is global, so no repository is needed. The home folder by default. */
	folder?: string;
}

/** Timber's agent skill: the main process side of the Agent skill group in Settings, Agents. */
export interface AgentSkillService {
	/** Run `timber skills status --global --json`. Changes nothing. */
	read(): Promise<AgentSkillView>;
	/** Run `timber skills install --global` or `timber skills remove --global`, then read the status again. */
	change(action: AgentSkillAction): Promise<AgentSkillResult>;
}

/** Timber's own words on standard error when they fit on a few lines, else the exit code with what it printed. */
function failureOfRun(command: string, run: Captured, what: string): TimberFailure {
	const said = run.stderr.text.trim();
	if (run.stopped) return { command, diagnostic: `${what} was stopped before it finished. The app waits ${SKILL_TIMEOUT_MS / 1000} seconds for it.`, output: run.stderr };
	if (said !== "" && !run.stderr.truncated) return { command, diagnostic: said.replace(/^error: /i, ""), output: null };
	return { command, diagnostic: said === "" ? `${what} exited with code ${run.exitCode} and said nothing.` : `${what} exited with code ${run.exitCode}.`, output: run.stderr };
}

/**
 * Timber's agent skill through `timber skills`.
 *
 * - Runs only the Timber the app found, ready, as an executable plus
 *   arguments, never through a shell, in the home folder.
 * - Timber writes, checks, and removes the skill's files; nothing here reads
 *   or writes them (AGENTS.md: never reimplement Timber's rules).
 * - A Timber that is not ready, or has no `skills`, answers `unsupported`, and
 *   Settings shows nothing for it: the Timber section says what is wrong.
 * - Never throws.
 */
export function createAgentSkill(dependencies: AgentSkillDependencies): AgentSkillService {
	const { timber, environment = process.env, folder = safeHome() } = dependencies;

	async function run(args: readonly string[]): Promise<{ executable: string; run: Captured } | { unsupported: true } | { error: string }> {
		let status: TimberStatus;
		try {
			status = await timber();
		} catch {
			return { unsupported: true };
		}
		if (status.state !== "ready") return { unsupported: true };
		try {
			return { executable: status.path, run: await runCaptured([status.path, ...args], folder, environment, SKILL_TIMEOUT_MS) };
		} catch (error) {
			return { error: `Could not run Timber in ${folder}: ${messageOf(error)}` };
		}
	}

	async function read(): Promise<AgentSkillView> {
		const command = describeTimberCommand(AGENT_SKILL_STATUS_ARGUMENTS);
		const ran = await run(AGENT_SKILL_STATUS_ARGUMENTS);
		if ("unsupported" in ran) return { kind: "unsupported" };
		if ("error" in ran) return { kind: "failed", failure: { command, diagnostic: ran.error, output: null } };
		if (ran.run.exitCode !== 0 && lacksSkills(ran.run.stderr.text)) return { kind: "unsupported" };
		if (ran.run.exitCode !== 0) return { kind: "failed", failure: failureOfRun(command, ran.run, "Reading the agent skill") };
		const reading = readAgentSkillStatus(ran.run.stdout);
		if (!reading.ok) return { kind: "failed", failure: { command, diagnostic: reading.message, output: null } };
		return { kind: "status", status: reading.value };
	}

	async function change(action: AgentSkillAction): Promise<AgentSkillResult> {
		// The window names the action; anything else runs nothing.
		if (action !== "install" && action !== "remove") {
			const failure = { command: null, diagnostic: "The app was asked for an agent skill action it does not know. Nothing was run.", output: null };
			return { outcome: "failed", command: "", said: [], failure, view: await read() };
		}
		const args = agentSkillArguments(action);
		const command = describeTimberCommand(args);
		const ran = await run(args);
		if ("unsupported" in ran) {
			const failure = { command, diagnostic: "No Timber with agent skills is ready. Nothing was run.", output: null };
			return { outcome: "failed", command, said: [], failure, view: await read() };
		}
		if ("error" in ran) return { outcome: "failed", command, said: [], failure: { command, diagnostic: ran.error, output: null }, view: await read() };
		// Every outcome is read again: a failed remove may still have taken out some targets.
		const view = await read();
		// A stub the person edited is left alone with a line on standard error, and install still exits 0.
		const said = [...saidLines(ran.run.stdout), ...(ran.run.exitCode === 0 ? saidLines(ran.run.stderr.text) : [])];
		if (ran.run.exitCode === 0 && !ran.run.stopped) return { outcome: "done", command, said, failure: null, view };
		return { outcome: "failed", command, said, failure: failureOfRun(command, ran.run, action === "install" ? "Installing the agent skill" : "Removing the agent skill"), view };
	}

	return { read, change };
}
