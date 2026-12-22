import { type AgentSetting, agentCommand, findAgent, rowAgent } from "../shared/agent";
import { agentWordsOf } from "../shared/env-command";
import type { SavedSession } from "../shared/saved-sessions";
import type { AgentBrand } from "../shared/session-status";

/**
 * The mark of a chip of a saved session while it sleeps, before it starts
 * (see `SavedChip` in ./store/state.ts). Pure, so it can be tested without a
 * window. Its words are in ../shared/sleeping-sessions.ts, since a phone shows them too (issue 1164).
 */

/** The agent's mark, from the agent called so in Settings, or null for a shell, a multiplexer, an agent that left Settings, or one with no mark. */
export function sleepingChipBrand(saved: SavedSession, agents: readonly AgentSetting[]): AgentBrand | null {
	if (saved.kind !== "agent") return null;
	const setting = findAgent(agents, saved.agent);
	if (setting === null) return null;
	const command = agentCommand(setting);
	if (!command.ok) return rowAgent(setting, "")?.id ?? null;
	// A command that starts with `env` is the agent it runs (issue 659).
	const words = agentWordsOf(command.executable, command.arguments, program => rowAgent(setting, program) !== null);
	return rowAgent(setting, words.executable)?.id ?? null;
}
