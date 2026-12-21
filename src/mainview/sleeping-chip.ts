import { type AgentSetting, agentCommand, findAgent, rowAgent } from "../shared/agent";
import { agentWordsOf } from "../shared/env-command";
import type { SavedSession } from "../shared/saved-sessions";
import type { AgentBrand } from "../shared/session-status";

/**
 * How a chip of a saved session looks while it sleeps, before it starts
 * (see `SavedChip` in ./store/state.ts). Pure, so it can be tested without a
 * window.
 */

/** What its chip says: the name the person gave it, else its agent's or multiplexer's name, else "Terminal". */
export function sleepingChipName(saved: SavedSession): string {
	if (saved.name !== undefined) return saved.name;
	if (saved.kind === "multiplexer") return saved.multiplexer;
	return saved.kind === "agent" ? saved.agent : "Terminal";
}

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

/** What will start when the chip is shown, for the pane and the chip's description. */
export function describeSleepingChip(saved: SavedSession, path: string): string {
	if (saved.kind === "terminal") return `Terminal in ${path}`;
	if (saved.kind === "multiplexer") return `${saved.multiplexer}, attached to its session again`;
	return saved.conversation === undefined ? `${saved.agent}, in a new conversation` : `${saved.agent}, back in its conversation`;
}

/** The note under the description: what Start does. */
export const SLEEPING_NOTE = "Start opens it again. What it printed last time is not kept.";
