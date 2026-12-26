import { type AgentSetting, agentCommand, findAgent, sameAgentSettings } from "./agent";
import type { AgentId } from "./agent-registry";
import { agentProgram } from "./agent-resume";
import { type AgentSignInKinds, describeNotDispatched, ruleInForce, sameSignInKinds, whyAgentMayNot } from "./agent-rules";
import type { DispatchIssue } from "./dispatch";
import { agentWordsOf } from "./env-command";
import type { Preferences } from "./preferences";
import type { Workflow } from "./workflows";

/**
 * Which commands Dispatch and its queue do not start (issue 1232): those of
 * an agent whose provider rule keeps it out, by the one check
 * (./agent-rules.ts). Changing the registry's record is enough to bring an
 * agent back. Opening a session by hand is not asked here. Pure.
 */

/** A command an issue's agent would start, with the agent picked for its row in Settings. */
export interface DispatchCommand {
	executable: string;
	arguments: readonly string[];
	chosen: AgentId | undefined;
}

/** The registry agent a command runs, or null. The main process follows the file the executable leads to (`TerminalSessions.commandProgram`). */
export type ProgramOf = (executable: string, args: readonly string[], chosen: AgentId | null) => AgentId | null;

/** By the executable's name alone, through `env`: all the window can tell. */
export const programByName: ProgramOf = (executable, args, chosen) =>
	agentProgram(agentWordsOf(executable, args, program => agentProgram(program, null, chosen) !== null).executable, null, chosen);

/** An agent that Dispatch does not offer: a saved agent's name, and its provider's reason. */
export interface NotOffered {
	name: string;
	why: string;
}

/**
 * The provider's reason Dispatch does not start a command, or null. Both what
 * was picked for the row and what its executable is are asked, so neither a
 * wrapper picked as the agent nor the agent picked as another gets through.
 */
export function whyCommandNotOffered({ executable, arguments: args, chosen }: DispatchCommand, programOf: ProgramOf, kinds: AgentSignInKinds): string | null {
	const agents = [programOf(executable, args, chosen ?? null), programOf(executable, args, null)];
	const barred = agents.find(agent => whyAgentMayNot({ agent, name: "", act: "start", by: "dispatch", inApprovedPlan: false }, { agentFollowUpsOff: [], agentSignInKinds: kinds }) !== null);
	return barred === undefined ? null : ruleInForce(barred, kinds)!.why;
}

/** A saved agent's command, or null when it cannot be read: it is refused when it starts, in its own words. */
export function savedCommand(setting: AgentSetting): DispatchCommand | null {
	const read = agentCommand(setting);
	return read.ok ? { executable: read.executable, arguments: read.arguments, chosen: setting.agent } : null;
}

/** The command an issue would start: the picked saved agent's, else its workflow's own, or null for none. */
export function dispatchedCommand(issue: Pick<DispatchIssue, "agent">, agents: readonly AgentSetting[], workflow: Workflow | null): DispatchCommand | null {
	if (issue.agent !== null) {
		const setting = findAgent(agents, issue.agent);
		return setting === null ? null : savedCommand(setting);
	}
	return workflow?.agent.kind === "command" ? { executable: workflow.agent.command, arguments: workflow.agent.args, chosen: undefined } : null;
}

/** What a reason calls the agent an issue would start. */
export const dispatchedName = ({ agent, workflow }: Pick<DispatchIssue, "agent" | "workflow">) => agent ?? `the ${workflow} workflow's agent`;

/** Why Dispatch does not start an issue's agent, as a whole sentence, or null. */
export function whyNotOffered(issue: Pick<DispatchIssue, "agent" | "workflow">, agents: readonly AgentSetting[], workflow: Workflow | null, programOf: ProgramOf, kinds: AgentSignInKinds): string | null {
	const command = dispatchedCommand(issue, agents, workflow);
	const why = command === null ? null : whyCommandNotOffered(command, programOf, kinds);
	return why === null ? null : describeNotDispatched(dispatchedName(issue), why);
}

/** The saved agents Dispatch does not offer. */
export function notOfferedAgents(agents: readonly AgentSetting[], programOf: ProgramOf, kinds: AgentSignInKinds): NotOffered[] {
	return agents.flatMap(setting => {
		const command = savedCommand(setting);
		const why = command === null ? null : whyCommandNotOffered(command, programOf, kinds);
		return why === null ? [] : [{ name: setting.name, why }];
	});
}

type Judged = Pick<Preferences, "showOrchestration" | "agents" | "agentSignInKinds">;

/**
 * How Dispatch looks at its queues again after a save of the preferences:
 * `reread` what the issues wait for too once Orchestration is turned on,
 * without it when what holds an issue back may have changed, else null.
 */
export function resumeAfterSave(before: Judged, after: Judged): { reread: boolean } | null {
	if (after.showOrchestration && !before.showOrchestration) return { reread: true };
	const same = sameAgentSettings(before.agents, after.agents) && sameSignInKinds(before.agentSignInKinds, after.agentSignInKinds);
	return same ? null : { reread: false };
}
