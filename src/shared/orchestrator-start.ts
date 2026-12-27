import { type AgentSetting, agentCommand, describeTypedCommand, findAgent, rowAgent } from "./agent";
import { type AgentLocation, type RepositoryPick, defaultAgent, describeNoDefaultAgent, lookupOf, whyNoDefaultAgent } from "./agent-lookup";
import { type ModelChoice, applyModelChoice, choiceOf, hasChoice } from "./agent-model";
import type { AgentId } from "./agent-registry";
import type { AgentSignInKinds } from "./agent-rules";
import { describeCommandLine } from "./command-line";
import { deletedRole, roleHolder, whyCrewAgentMissing } from "./crew-role-words";
import type { Role } from "./crews";
import { whyNotOrchestrator } from "./orchestrator";

/**
 * What starting a repository's orchestrator would start, or why nothing. The
 * window's tile and the main process's answer to a phone (issue 1243) decide
 * it here, so both name the same agent and command. Pure.
 */

export const NO_CHECKOUT = "The main checkout is not listed, so no orchestrator can start.";

export interface StarterSources {
	/** Whether the main checkout is listed. */
	listed: boolean;
	agents: readonly AgentSetting[];
	locations: readonly AgentLocation[] | null;
	pick: RepositoryPick;
	signInKinds: AgentSignInKinds;
	/** The orchestrator of the repository's crew, or null when it sets none. */
	role: Role | null;
}

/** The saved agent that would start, with its command as it would run, or why none can. */
export type OrchestratorStarter =
	| { agent: string; choice: ModelChoice; command: string; note: string | null }
	| { agent: string; why: string };

/** The registry's agent a saved row runs, as far as can be told, or null. */
export function agentProgramOf(agent: AgentSetting, locations: readonly AgentLocation[] | null): AgentId | null {
	const command = agentCommand(agent);
	if (!command.ok) return null;
	const lookup = lookupOf(locations, agent);
	return rowAgent(agent, command.executable, lookup?.state === "found" ? lookup.path : null)?.id ?? null;
}

export const orchestratorRules = (signInKinds: AgentSignInKinds) => ({ agentFollowUpsOff: [], agentSignInKinds: signInKinds });

/** A saved agent's command with a model and effort, as it then runs, and why they are left out of it when they are. */
function commandWith(setting: AgentSetting, choice: ModelChoice): { command: string; choice: ModelChoice; problem: string | null } {
	const read = agentCommand(setting);
	if (!read.ok || !hasChoice(choice)) return { command: describeTypedCommand(setting), choice: {}, problem: null };
	const applied = applyModelChoice(read.executable, read.arguments, setting.agent, choice);
	if (applied.problem !== null) return { command: describeTypedCommand(setting), choice: {}, problem: applied.problem };
	return { command: describeCommandLine([read.executable, ...applied.arguments]), choice, problem: null };
}

/** Why neither the program picked for a row nor what its executable is may be the orchestrator, or null. */
function whyRowNot(row: AgentSetting, { locations, signInKinds }: StarterSources): string | null {
	const { agent: _picked, ...unpicked } = row;
	const rules = orchestratorRules(signInKinds);
	return whyNotOrchestrator(agentProgramOf(row, locations), row.name, rules)
		?? whyNotOrchestrator(agentProgramOf(unpicked, locations), row.name, rules);
}

/** `gone` says first that the crew's orchestrator was deleted, when it was. */
type Picked = { gone: string } & ({ row: AgentSetting; choice: ModelChoice; note: string | null } | { row: null; agent: string; why: string });

/**
 * The agent to start: the crew's orchestrator while it is saved, which never
 * gives way to another by itself, else the default agent.
 */
function pickAgent({ agents, locations, pick, role }: StarterSources): Picked {
	const saved = role === null ? null : findAgent(agents, role.agent);
	if (role !== null && saved !== null) {
		const missing = whyCrewAgentMissing(roleHolder("orchestrator"), saved, locations);
		return missing === null ? { gone: "", row: saved, choice: choiceOf(role), note: null } : { gone: "", row: null, agent: saved.name, why: missing };
	}
	const deleted = role === null ? null : deletedRole("orchestrator", role.agent);
	const gone = deleted === null ? "" : `${deleted}. `;
	const row = defaultAgent(agents, locations, pick);
	return row === null
		? { gone, row: null, agent: "", why: describeNoDefaultAgent(whyNoDefaultAgent(agents, locations, pick)) }
		: { gone, row, choice: {}, note: deleted === null ? null : `${deleted}, so the default agent is used.` };
}

export function orchestratorStarter(sources: StarterSources): OrchestratorStarter {
	if (!sources.listed) return { agent: "", why: NO_CHECKOUT };
	const picked = pickAgent(sources);
	if (picked.row === null) return { agent: picked.agent, why: `${picked.gone}${picked.why}` };
	const { row } = picked;
	const refused = whyRowNot(row, sources);
	if (refused !== null) return { agent: row.name, why: `${picked.gone}${refused}` };
	const { command, choice, problem } = commandWith(row, picked.choice);
	const note = problem === null ? picked.note : `The crew's model or effort is left out for ${row.name}: ${problem}.`;
	return { agent: row.name, choice, command, note };
}

/** What a phone is told of starting an orchestrator (`Engine.readOrchestrator`). */
export interface OrchestratorOffer {
	/** The repository's orchestrator sleeps: it is woken before anything is planned. */
	asleep: boolean;
	/** What would start, or null when nothing can; `why` says so. */
	start: ({ agent: string; command: string; note: string | null } & ModelChoice) | null;
	why: string | null;
}

export function orchestratorOffer(asleep: boolean, sources: StarterSources): OrchestratorOffer {
	const starter = orchestratorStarter(sources);
	if ("why" in starter) return { asleep, start: null, why: starter.why };
	const { agent, choice, command, note } = starter;
	return { asleep, start: { agent, command, note, ...choice }, why: null };
}
