import { type AgentSetting, findAgent } from "../../shared/agent";
import { type AgentLocation, type RepositoryPick, defaultAgent, defaultAgentName, whyNoDefaultAgent } from "../../shared/agent-lookup";
import { noNewPromptAgent } from "../chop-format";

/**
 * The Send dialog's "new agent" choice: the agent to name in it, and why it
 * cannot be picked, or null when it can. Pure, so the choice can be tested
 * without a window.
 */
export interface NewPromptAgent {
	name: string | null;
	reason: string | null;
}

/**
 * The chop's agent, found or not, or the default agent: the repository's, or
 * the first saved one found. While the app does not know which agents are
 * installed, a new agent can still be picked: the main process looks, and
 * decides.
 */
export function newPromptAgent(agents: readonly AgentSetting[], locations: readonly AgentLocation[] | null, pick: RepositoryPick, chopAgent: string | null | undefined): NewPromptAgent {
	const agent = chopAgent ? findAgent(agents, chopAgent) : defaultAgent(agents, locations, pick);
	const why = whyNoDefaultAgent(agents, locations, pick);
	const reason = agent === null && (chopAgent || why !== "not-known") ? noNewPromptAgent(chopAgent || null, why) : null;
	return { name: agent?.name ?? chopAgent ?? defaultAgentName(agents, locations, pick), reason };
}
