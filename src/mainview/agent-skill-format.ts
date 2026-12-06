/**
 * Words for the Agent skill group in Settings, Agents (issue 687), from what
 * `timber skills status --json` said. Pure.
 */
import { type AgentSkillAction, type AgentSkillTarget, type AgentSkillView, agentSkillCommand } from "../shared/agent-skill";
import { AGENTS } from "../shared/agent-registry";
import type { TimberFailure } from "../shared/model";

/** One target's line: the agents that read it, how its stub stands, and where it is. */
export interface AgentSkillLine {
	id: string;
	label: string;
	text: string;
	path: string;
	tone: "hint" | "warning";
}

/** A button and the command it runs, shown before it runs. */
export interface AgentSkillButton {
	action: AgentSkillAction;
	label: "Install" | "Update" | "Remove";
	command: string;
}

/** The group as drawn. */
export interface AgentSkillModel {
	lines: AgentSkillLine[];
	/** One line after an update of Timber left a stub from an older one, or null. */
	notice: string | null;
	/** Why the status could not be read, or null. */
	failure: TimberFailure | null;
	buttons: AgentSkillButton[];
}

export const AGENT_SKILL_DESCRIPTION = "A short skill that tells coding agents to make and open worktrees with Timber, so the app sees them. Timber writes it to each agent's skills folder in your home folder.";

/** An agent id as people know it, such as "Claude Code" for `claude`. */
function agentName(id: string): string {
	return AGENTS.find(agent => agent.id === id)?.name ?? id;
}

/** A list in words: "A", "A and B", "A, B, and C". */
function inWords(names: readonly string[]): string {
	if (names.length <= 2) return names.join(" and ");
	return `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`;
}

function targetLabel(target: AgentSkillTarget): string {
	return target.id === "shared" ? "Shared folder" : inWords(target.agents.map(agentName)) || target.id;
}

function stateText(target: AgentSkillTarget): string {
	switch (target.state) {
		case "current":
			return "Installed.";
		case "outdated":
			return "From an older Timber. Update replaces it.";
		case "modified":
			return "Changed by hand, or not written by Timber, so Timber leaves it alone.";
		case "missing":
			return target.detected ? "Not installed." : `Not installed. ${targetLabel(target)} was not found, so Install skips it.`;
	}
}

function lineOf(target: AgentSkillTarget): AgentSkillLine {
	const readers = target.id === "shared" && target.agents.length > 0 ? ` Read by ${inWords(target.agents.map(agentName))}.` : "";
	return { id: target.id, label: targetLabel(target), text: `${stateText(target)}${readers}`, path: target.path, tone: target.state === "outdated" || target.state === "modified" ? "warning" : "hint" };
}

const button = (action: AgentSkillAction, label: AgentSkillButton["label"]): AgentSkillButton => ({ action, label, command: agentSkillCommand(action) });

/**
 * The group for a reading, or null when it is not shown: before the first
 * answer, and for a Timber without `skills` or none ready, which says
 * nothing here (the Timber section says what is wrong).
 */
export function describeAgentSkill(view: AgentSkillView | null): AgentSkillModel | null {
	if (view === null || view.kind === "unsupported") return null;
	if (view.kind === "failed") return { lines: [], notice: null, failure: view.failure, buttons: [] };
	const { targets, timberVersion } = view.status;
	const outdated = targets.some(target => target.state === "outdated");
	const missing = targets.some(target => target.detected && target.state === "missing");
	// Timber leaves an edited stub alone without --force, which the app never passes.
	const installed = targets.some(target => target.state === "current" || target.state === "outdated");
	const buttons: AgentSkillButton[] = [];
	if (outdated) buttons.push(button("install", "Update"));
	else if (missing) buttons.push(button("install", "Install"));
	if (installed) buttons.push(button("remove", "Remove"));
	return {
		lines: targets.map(lineOf),
		notice: outdated ? `Timber was updated to ${timberVersion}, and the agent skill is from an older one. Update it to match.` : null,
		failure: null,
		buttons,
	};
}
