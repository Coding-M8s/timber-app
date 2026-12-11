import type { AgentSetting } from "../shared/agent";
import {
	AGENT_SKILL_STATUS_ARGUMENTS, type AgentSkillAction, type AgentSkillResult, type AgentSkillTarget, type AgentSkillView,
	CLAUDE_FOLDER_VARIABLE, agentSkillArguments, claudeSkillFolders, describeSkillRun, lacksSkills, readAgentSkillStatus, saidLines,
} from "../shared/agent-skill";
import type { TimberFailure, TimberStatus } from "../shared/model";
import { messageOf } from "../shared/error-message";
import { claudeConfigFolder } from "./agent-conversations";
import { type Captured, runCaptured, safeHome } from "./timber-settings";

/** Reading the status and writing a few small files is quick, so anything this slow is stuck. */
const SKILL_TIMEOUT_MS = 30_000;

type Environment = Record<string, string | undefined>;

export interface AgentSkillDependencies {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** The saved agent rows, whose Claude Code Config folders get the skill too (issue 776). None when left out. */
	agents?: () => Promise<readonly AgentSetting[]>;
	environment?: Environment;
	/** Where Timber runs. The skill is global, so no repository is needed. The home folder by default. */
	folder?: string;
}

/** Timber's agent skill: the main process side of the Agent skill group in Settings, Agents. */
export interface AgentSkillService {
	/** Run `timber skills status --global --json` once per Claude Code folder. Changes nothing. */
	read(): Promise<AgentSkillView>;
	/** Run `timber skills install --global` or `timber skills remove --global` once per Claude Code folder, then read the status again. */
	change(action: AgentSkillAction): Promise<AgentSkillResult>;
}

/** One run of Timber: with the app's own environment (`folder` null), or with `CLAUDE_CONFIG_DIR` set to a row's Config folder. */
interface SkillRun {
	folder: string | null;
	environment: Environment;
}

type Ran = { run: Captured } | { unsupported: true } | { error: string };

/** Timber's own words on standard error when they fit on a few lines, else the exit code with what it printed. */
function failureOfRun(command: string, run: Captured, what: string): TimberFailure {
	const said = run.stderr.text.trim();
	if (run.stopped) return { command, diagnostic: `${what} was stopped before it finished. The app waits ${SKILL_TIMEOUT_MS / 1000} seconds for it.`, output: run.stderr };
	if (said !== "" && !run.stderr.truncated) return { command, diagnostic: said.replace(/^error: /i, ""), output: null };
	return { command, diagnostic: said === "" ? `${what} exited with code ${run.exitCode} and said nothing.` : `${what} exited with code ${run.exitCode}.`, output: run.stderr };
}

/**
 * Put one run's targets with those read before: a target already there by
 * its path (the shared folder, read by every run) is kept once, as first
 * read.
 */
function mergeTargets(into: AgentSkillTarget[], targets: readonly AgentSkillTarget[], folder: string | null): void {
	const added = targets.filter(target => !into.some(known => known.path === target.path));
	into.push(...added.map(target => folder === null ? target : { ...target, configFolder: folder }));
}

/** Whether a line names a path whole: with a space or the line's end on each side, so `/mnt/home/you/.claude/...` is not `/home/you/.claude/...`. */
function namesPath(line: string, path: string): boolean {
	return ` ${line} `.includes(` ${path} `);
}

/**
 * What a run printed, as shown. A Config folder's run also prints its line
 * for the targets the first run wrote, such as `Up to date` for the shared
 * folder just written, so those lines are left out when the status read
 * after says which targets the first run had.
 */
function saidOfRuns(runs: readonly { folder: string | null; said: string[] }[], view: AgentSkillView): string[] {
	const first = view.kind === "status" ? view.status.targets.filter(target => target.configFolder === undefined).map(target => target.path) : [];
	return runs.flatMap(({ folder, said }) => folder === null ? said : said.filter(line => !first.some(path => namesPath(line, path))));
}

/**
 * Timber's agent skill through `timber skills`.
 *
 * - Runs only the Timber the app found, ready, as an executable plus
 *   arguments, never through a shell, in the home folder.
 * - Runs once with the app's own environment, then once per Claude Code
 *   Config folder of the saved rows, with `CLAUDE_CONFIG_DIR` set to it
 *   (`claudeSkillFolders`), one after another: each run touches the shared
 *   folder too.
 * - Timber writes, checks, and removes the skill's files; nothing here reads
 *   or writes them (AGENTS.md: never reimplement Timber's rules).
 * - A Timber that is not ready, or has no `skills`, answers `unsupported`, and
 *   Settings shows nothing for it: the Timber section says what is wrong.
 * - Never throws.
 */
export function createAgentSkill(dependencies: AgentSkillDependencies): AgentSkillService {
	const { timber, agents = async () => [], environment = process.env, folder = safeHome() } = dependencies;

	/** The runs to make now: the app's own environment, then each Claude Code folder of the saved rows. */
	async function skillRuns(): Promise<SkillRun[]> {
		let saved: readonly AgentSetting[] = [];
		try {
			saved = await agents();
		} catch {
			// Without the rows, the app's own folder is still read.
		}
		const home = environment.HOME || safeHome();
		const folders = claudeSkillFolders(saved, home, claudeConfigFolder(environment, home));
		return [{ folder: null, environment }, ...folders.map(own => ({ folder: own, environment: { ...environment, [CLAUDE_FOLDER_VARIABLE]: own } }))];
	}

	async function run(args: readonly string[], env: Environment): Promise<Ran> {
		let status: TimberStatus;
		try {
			status = await timber();
		} catch {
			return { unsupported: true };
		}
		if (status.state !== "ready") return { unsupported: true };
		try {
			return { run: await runCaptured([status.path, ...args], folder, env, SKILL_TIMEOUT_MS) };
		} catch (error) {
			return { error: `Could not run Timber in ${folder}: ${messageOf(error)}` };
		}
	}

	async function readOne(skillRun: SkillRun): Promise<AgentSkillView> {
		const command = describeSkillRun(AGENT_SKILL_STATUS_ARGUMENTS, skillRun.folder);
		const ran = await run(AGENT_SKILL_STATUS_ARGUMENTS, skillRun.environment);
		if ("unsupported" in ran) return { kind: "unsupported" };
		if ("error" in ran) return { kind: "failed", failure: { command, diagnostic: ran.error, output: null } };
		if (ran.run.exitCode !== 0 && lacksSkills(ran.run.stderr.text)) return { kind: "unsupported" };
		if (ran.run.exitCode !== 0) return { kind: "failed", failure: failureOfRun(command, ran.run, "Reading the agent skill") };
		const reading = readAgentSkillStatus(ran.run.stdout);
		if (!reading.ok) return { kind: "failed", failure: { command, diagnostic: reading.message, output: null } };
		return { kind: "status", status: reading.value };
	}

	/** Every run's status as one: any run that cannot be read is the answer, with its own command. */
	async function readRuns(runs: readonly SkillRun[]): Promise<AgentSkillView> {
		const targets: AgentSkillTarget[] = [];
		let timberVersion = "";
		for (const skillRun of runs) {
			const view = await readOne(skillRun);
			if (view.kind !== "status") return view;
			if (skillRun.folder === null) timberVersion = view.status.timberVersion;
			mergeTargets(targets, view.status.targets, skillRun.folder);
		}
		// Every folder that runs is listed, so the commands shown are the ones run, even for a folder that adds no line.
		const configFolders = runs.flatMap(skillRun => skillRun.folder === null ? [] : [skillRun.folder]);
		return { kind: "status", status: { timberVersion, targets, configFolders } };
	}

	/**
	 * The runs of the last reading, whose commands the window shows. Install
	 * and Remove run these, not the rows saved since, so what runs is what
	 * was shown; the reading after takes the rows as saved now.
	 */
	let shownRuns: SkillRun[] | null = null;

	async function read(): Promise<AgentSkillView> {
		const runs = await skillRuns();
		const view = await readRuns(runs);
		shownRuns = runs;
		return view;
	}

	/** One run of an action: what Timber said, and why it failed, if it did. `stop` when no Timber with skills is ready, so the rest would not run either. */
	async function changeOne(action: AgentSkillAction, skillRun: SkillRun): Promise<{ said: string[]; failure: TimberFailure | null; stop: boolean }> {
		const args = agentSkillArguments(action);
		const command = describeSkillRun(args, skillRun.folder);
		const ran = await run(args, skillRun.environment);
		if ("unsupported" in ran) return { said: [], failure: { command, diagnostic: "No Timber with agent skills is ready. Nothing was run.", output: null }, stop: true };
		if ("error" in ran) return { said: [], failure: { command, diagnostic: ran.error, output: null }, stop: false };
		const ok = ran.run.exitCode === 0 && !ran.run.stopped;
		// A stub the person edited is left alone with a line on standard error, and install still exits 0.
		const said = [...saidLines(ran.run.stdout), ...(ran.run.exitCode === 0 ? saidLines(ran.run.stderr.text) : [])];
		return { said, failure: ok ? null : failureOfRun(command, ran.run, action === "install" ? "Installing the agent skill" : "Removing the agent skill"), stop: false };
	}

	/** Run an action once per run, going on after a failure: a remove that leaves an edited shared stub still takes out each folder's own. The first failure is the one shown. */
	async function changeRuns(action: AgentSkillAction, runs: readonly SkillRun[]): Promise<{ said: { folder: string | null; said: string[] }[]; failure: TimberFailure | null }> {
		const said: { folder: string | null; said: string[] }[] = [];
		let failure: TimberFailure | null = null;
		for (const skillRun of runs) {
			const one = await changeOne(action, skillRun);
			said.push({ folder: skillRun.folder, said: one.said });
			failure ??= one.failure;
			if (one.stop) break;
		}
		return { said, failure };
	}

	async function change(action: AgentSkillAction): Promise<AgentSkillResult> {
		// The window names the action; anything else runs nothing.
		if (action !== "install" && action !== "remove") {
			const failure = { command: null, diagnostic: "The app was asked for an agent skill action it does not know. Nothing was run.", output: null };
			return { outcome: "failed", command: "", said: [], failure, view: await read() };
		}
		const runs = shownRuns ?? await skillRuns();
		const command = runs.map(skillRun => describeSkillRun(agentSkillArguments(action), skillRun.folder)).join("\n");
		const ran = await changeRuns(action, runs);
		// Every outcome is read again: a failed remove may still have taken out some targets.
		const view = await read();
		return { outcome: ran.failure === null ? "done" : "failed", command, said: saidOfRuns(ran.said, view), failure: ran.failure, view };
	}

	return { read, change };
}
