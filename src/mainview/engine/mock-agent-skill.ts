import type { AgentSetting } from "../../shared/agent";
import { type AgentSkillAction, type AgentSkillResult, type AgentSkillState, type AgentSkillTarget, type AgentSkillView, agentSkillCommand, claudeSkillFolders } from "../../shared/agent-skill";
import type { Engine } from "../../shared/engine";
import { REQUIRED_TIMBER_VERSION } from "../../shared/timber-version";

/** The Timber the mock pretends to run, one with `timber skills`. */
const MOCK_TIMBER_VERSION = REQUIRED_TIMBER_VERSION;

/** The mock's home folder, and Claude Code's folder in it, which the app's own environment gives. */
const MOCK_HOME = "/home/you";
const MOCK_CLAUDE_FOLDER = `${MOCK_HOME}/.claude`;

/** The targets as Timber 0.5.0 reports them for a Linux home folder with Claude Code. */
function homeTargets(): Omit<AgentSkillTarget, "state">[] {
	return [
		{ id: "shared", agents: ["codex", "copilot", "grok", "amp", "opencode", "qwen", "pi"], path: `${MOCK_HOME}/.agents/skills/timber/SKILL.md`, detected: true },
		{ id: "claude", agents: ["claude"], path: `${MOCK_CLAUDE_FOLDER}/skills/timber/SKILL.md`, detected: true },
	];
}

export interface AgentSkillControls {
	/**
	 * Set a target's state, or pretend the Timber has no `skills`
	 * (`unsupported`), without telling the interface. A Claude Code target
	 * of a row's Config folder is named by `configFolder` too.
	 */
	setAgentSkill(change: { unsupported: boolean } | { target: string; state: AgentSkillState; configFolder?: string }): void;
}

/**
 * `timber skills` acted out: status reads the targets, install writes every
 * detected target that is missing or outdated and leaves an edited one alone,
 * remove takes out every unedited stub and fails on an edited one, as
 * Timber's contract says (Coding-M8s/timber docs/cli-contract.md, "Agent skills").
 * Each saved Claude Code row's Config folder gets a target of its own, as
 * the app's runs with `CLAUDE_CONFIG_DIR` give (issue 776).
 */
export function createMockAgentSkill(agents: () => readonly AgentSetting[] = () => []): Pick<Engine, "agentSkill" | "changeAgentSkill"> & AgentSkillControls {
	/** Each stub's state by its path; one not listed is missing. */
	const states = new Map<string, AgentSkillState>();
	let unsupported = false;

	const folders = (): string[] => claudeSkillFolders(agents(), MOCK_HOME, MOCK_CLAUDE_FOLDER);

	function targets(): AgentSkillTarget[] {
		const own = folders().map(folder => ({ id: "claude", agents: ["claude"], path: `${folder}/skills/timber/SKILL.md`, detected: true, configFolder: folder }));
		return [...homeTargets(), ...own].map(target => ({ ...target, state: states.get(target.path) ?? "missing" }));
	}

	const view = (): AgentSkillView => unsupported
		? { kind: "unsupported" }
		: { kind: "status", status: { timberVersion: MOCK_TIMBER_VERSION, targets: targets(), configFolders: folders() } };

	function install(): string[] {
		const said: string[] = [];
		for (const target of targets()) {
			if (!target.detected) continue;
			if (target.state === "modified") {
				said.push(`Left alone: ${target.path} was edited or is not Timber's stub. Rerun with --force to replace it.`);
				continue;
			}
			said.push(target.state === "current" ? `Up to date: ${target.path}` : `Wrote ${target.path}`);
			states.set(target.path, "current");
		}
		return said;
	}

	function remove(): { said: string[]; edited: string | null } {
		const said: string[] = [];
		let edited: string | null = null;
		for (const target of targets()) {
			if (target.state === "modified") {
				edited ??= target.path;
				continue;
			}
			if (target.state !== "missing") said.push(`Removed ${target.path}`);
			states.delete(target.path);
		}
		return { said, edited };
	}

	async function changeAgentSkill(action: AgentSkillAction): Promise<AgentSkillResult> {
		const command = agentSkillCommand(action, folders());
		if (unsupported) {
			return { outcome: "failed", command, said: [], failure: { command, diagnostic: "unknown command 'skills'", output: null }, view: view() };
		}
		if (action === "install") return { outcome: "done", command, said: install(), failure: null, view: view() };
		const { said, edited } = remove();
		if (edited === null) return { outcome: "done", command, said, failure: null, view: view() };
		return { outcome: "failed", command, said, failure: { command, diagnostic: `Left alone: ${edited} was edited or is not Timber's stub. Rerun with --force to remove it.`, output: null }, view: view() };
	}

	return {
		agentSkill: async () => view(),
		changeAgentSkill,
		setAgentSkill(change) {
			if ("unsupported" in change) {
				unsupported = change.unsupported;
				return;
			}
			const target = targets().find(one => one.id === change.target && one.configFolder === change.configFolder);
			if (target !== undefined) states.set(target.path, change.state);
		},
	};
}
