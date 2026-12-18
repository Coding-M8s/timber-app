// Whole file. What a worktree's sessions can start with, by name only, for the phone's start sheet (issue 950).
import type { AgentId } from "./agent-registry";
import type { MultiplexerSetting } from "./multiplexer";

/** A saved agent that can start: its name in Settings, Agents, and the agent of the registry it runs, for its icon. */
export interface StartableAgent {
	name: string;
	/** The registry's id, such as `claude`, never a command or a path. Null for an agent the registry does not know. */
	program: AgentId | null;
}

/**
 * What a new session of a worktree can start with besides a plain shell, as
 * the window's "+" offers it: the saved agents whose executable was found, in
 * the order saved, and every saved multiplexer, by name. No command and no
 * path. A multiplexer is not looked for, as the window does not look for one:
 * one that is not installed says so when it is started.
 */
export interface SessionStarts {
	agents: StartableAgent[];
	multiplexers: string[];
}

/**
 * The starts from what the engine read: the names of the agents that were
 * found (`foundNames`), the program each saved agent runs, and the saved
 * multiplexers. An agent with no known program has none.
 */
export function sessionStartsOf(found: readonly string[], programs: ReadonlyArray<{ name: string; agent: AgentId | null }>, multiplexers: readonly Pick<MultiplexerSetting, "name">[]): SessionStarts {
	return {
		agents: found.map(name => ({ name, program: programs.find(saved => saved.name === name)?.agent ?? null })),
		multiplexers: multiplexers.map(multiplexer => multiplexer.name),
	};
}
