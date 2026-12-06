import type { AgentSetting } from "../shared/agent";
import type { AgentLocation, AgentLookup } from "../shared/agent-lookup";
import { messageOf } from "../shared/error-message";

/** The agents saved in Settings, where each was found, and the agent a repository names as its default. */
export interface AgentChoice {
	saved: readonly AgentSetting[];
	locations: AgentLocation[];
	pick: string | null;
}

/**
 * Read what picks the agent a new session with a prompt starts, for a chop or
 * a bot: the saved agents, looked for as their sessions will look for them,
 * and the repository's own pick. Fails with the reason, and nothing starts.
 */
export async function readAgentChoice(
	agents: () => Promise<readonly AgentSetting[]>, repositoryAgent: (checkout: string) => Promise<string | null>, locate: (agent: AgentSetting) => AgentLookup, checkout: string,
): Promise<({ ok: true } & AgentChoice) | { ok: false; message: string }> {
	let saved: readonly AgentSetting[];
	let pick: string | null;
	try {
		pick = await repositoryAgent(checkout);
		saved = await agents();
	} catch (error) {
		return { ok: false, message: `Could not read the agents in Settings: ${messageOf(error)}. Nothing was started.` };
	}
	return { ok: true, saved, pick, locations: saved.map(each => ({ name: each.name, command: each.command, lookup: locate(each) })) };
}
