import { type AgentSkillAction, type AgentSkillResult, type AgentSkillState, type AgentSkillTarget, type AgentSkillView, agentSkillCommand } from "../../shared/agent-skill";
import type { Engine } from "../../shared/engine";

/** The Timber the mock pretends to run, one with `timber skills`. */
const MOCK_TIMBER_VERSION = "0.5.0";

/** The targets as Timber 0.5.0 reports them for a Linux home folder with Claude Code. */
function startingTargets(): AgentSkillTarget[] {
	return [
		{ id: "shared", agents: ["codex", "copilot", "gemini", "grok", "amp", "opencode", "qwen", "pi"], path: "/home/you/.agents/skills/timber/SKILL.md", detected: true, state: "missing" },
		{ id: "claude", agents: ["claude"], path: "/home/you/.claude/skills/timber/SKILL.md", detected: true, state: "missing" },
	];
}

export interface AgentSkillControls {
	/** Set a target's state, or pretend the Timber has no `skills` (`unsupported`), without telling the interface. */
	setAgentSkill(change: { unsupported: boolean } | { target: string; state: AgentSkillState }): void;
}

/**
 * `timber skills` acted out: status reads the targets, install writes every
 * detected target that is missing or outdated and leaves an edited one alone,
 * remove takes out every unedited stub and fails on an edited one, as
 * Timber's contract says (Coding-M8s/timber docs/cli-contract.md, "Agent skills").
 */
export function createMockAgentSkill(): Pick<Engine, "agentSkill" | "changeAgentSkill"> & AgentSkillControls {
	let targets = startingTargets();
	let unsupported = false;

	const view = (): AgentSkillView => unsupported
		? { kind: "unsupported" }
		: { kind: "status", status: { timberVersion: MOCK_TIMBER_VERSION, targets: targets.map(target => ({ ...target, agents: [...target.agents] })) } };

	function install(): string[] {
		const said: string[] = [];
		targets = targets.map(target => {
			if (!target.detected) return target;
			if (target.state === "modified") {
				said.push(`Left alone: ${target.path} was edited or is not Timber's stub. Rerun with --force to replace it.`);
				return target;
			}
			said.push(target.state === "current" ? `Up to date: ${target.path}` : `Wrote ${target.path}`);
			return { ...target, state: "current" };
		});
		return said;
	}

	function remove(): { said: string[]; edited: string | null } {
		const said: string[] = [];
		let edited: string | null = null;
		targets = targets.map(target => {
			if (target.state === "modified") {
				edited = target.path;
				return target;
			}
			if (target.state !== "missing") said.push(`Removed ${target.path}`);
			return { ...target, state: "missing" };
		});
		return { said, edited };
	}

	async function changeAgentSkill(action: AgentSkillAction): Promise<AgentSkillResult> {
		const command = agentSkillCommand(action);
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
			if ("unsupported" in change) unsupported = change.unsupported;
			else targets = targets.map(target => target.id === change.target ? { ...target, state: change.state } : target);
		},
	};
}
