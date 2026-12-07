// Whole file. Multiplexers (Zellij, tmux, ...) as a first-class way to start a session, shaped like agents (./agent.ts).
import { type AgentCommand, agentCommand, describeAgentCommand, sameAgentName } from "./agent";
import { cleanSessionName, sessionKindName } from "./terminal";

/**
 * Terminal multiplexers that the "+" menu of a worktree's sessions starts, such
 * as Zellij or tmux. One chip runs the whole multiplexer client, attached to
 * one multiplexer session per worktree. Pure: the main process starts it in a
 * pseudo terminal (src/bun/terminals.ts) and never reads what it prints.
 */

/** One configured multiplexer: what its menu item and chips are called, and the command that starts it. */
export interface MultiplexerSetting {
	/** Cleaned as a session name, and different, ignoring case, from "Terminal", every agent, and the other multiplexers. */
	name: string;
	/**
	 * What to run, as typed in Settings, for example `tmux new-session -A -s {session}`.
	 * Split by `splitCommandLine`, never by a shell. An argument that is
	 * `{session}`, or holds it, gets this worktree's session name (see
	 * `multiplexerSessionName`). Nothing else is expanded.
	 */
	command: string;
}

/** Multiplexers offered as a starting point, and the list before anything was saved. */
export const MULTIPLEXER_PRESETS: readonly MultiplexerSetting[] = [
	{ name: "Zellij", command: "zellij attach --create {session}" },
	{ name: "tmux", command: "tmux new-session -A -s {session}" },
];

export const MULTIPLEXER_LIMIT = 20;

/** What a command's `{session}` stands for. */
export const SESSION_PLACEHOLDER = "{session}";
/** The longest session name, in characters. */
export const MULTIPLEXER_SESSION_NAME_LIMIT = 60;

/** The last part of a path, whichever way it is separated. */
function folderName(path: string): string {
	return path.split(/[\\/]/).filter(part => part !== "").at(-1) ?? "";
}

/**
 * The multiplexer session of a worktree: the repository's folder name and the
 * worktree's branch (the worktree's folder name when HEAD is detached), joined
 * by `-`, every character outside `[A-Za-z0-9_-]` turned into `-`, runs of `-`
 * squeezed, cut to 60 characters. The same worktree always gives the same name.
 * Dashes are also trimmed off both ends, so a name never reads as an option.
 */
export function multiplexerSessionName(repository: string, branch: string | null, worktree: string): string {
	const label = branch !== null && branch !== "" ? branch : folderName(worktree);
	const name = `${folderName(repository)}-${label}`
		.replace(/[^A-Za-z0-9_-]/gu, "-")
		.replace(/-{2,}/g, "-")
		.slice(0, MULTIPLEXER_SESSION_NAME_LIMIT)
		.replace(/^-+|-+$/g, "");
	return name === "" ? "timber" : name;
}

/** The command with `{session}` replaced, in each argument but the executable, by `sessionName`. */
export function multiplexerCommand(setting: Pick<MultiplexerSetting, "command">, sessionName: string): AgentCommand {
	const built = agentCommand(setting);
	if (!built.ok) return built;
	return { ok: true, executable: built.executable, arguments: built.arguments.map(argument => argument.split(SESSION_PLACEHOLDER).join(sessionName)) };
}

/** The command as one line for showing, with `{session}` as typed, or null when it cannot be read. */
export function describeMultiplexerCommand(setting: Pick<MultiplexerSetting, "command">): string | null {
	return describeAgentCommand(setting);
}

/**
 * What is wrong with a multiplexer's name and command, or null when it can
 * be saved. `others` are the other multiplexers' names, `agents` every agent's.
 */
export function multiplexerProblem(setting: MultiplexerSetting, others: readonly string[], agents: readonly string[] = []): string | null {
	const name = cleanSessionName(setting.name);
	if (name === null) return "Give the multiplexer a name.";
	if (sameAgentName(name, sessionKindName("terminal"))) return `"${name}" is the plain shell's name in the menu. Choose another.`;
	if (agents.some(other => sameAgentName(other, name))) return `An agent is already called "${name}". Choose another.`;
	if (others.some(other => sameAgentName(other, name))) return `Another multiplexer is already called "${name}".`;
	const command = agentCommand(setting);
	return command.ok ? null : command.message.replace("agent's executable", "multiplexer's executable");
}

export function findMultiplexer(multiplexers: readonly MultiplexerSetting[], name: string): MultiplexerSetting | null {
	return multiplexers.find(multiplexer => multiplexer.name === name) ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The multiplexers preference from outside, taken whole or not at all (as `readAgentSettings`), or undefined. */
export function readMultiplexerSettings(value: unknown): MultiplexerSetting[] | undefined {
	if (!Array.isArray(value) || value.length > MULTIPLEXER_LIMIT) return undefined;
	const list: MultiplexerSetting[] = [];
	for (const entry of value) {
		if (!isRecord(entry)) return undefined;
		const { name, command } = entry;
		if (typeof name !== "string" || typeof command !== "string") return undefined;
		const setting = { name, command };
		if (cleanSessionName(name) !== name) return undefined;
		if (multiplexerProblem(setting, list.map(item => item.name)) !== null) return undefined;
		list.push(setting);
	}
	return list;
}

export function writeMultiplexerSettings(multiplexers: readonly MultiplexerSetting[]): { name: string; command: string }[] {
	return multiplexers.map(multiplexer => ({ name: multiplexer.name, command: multiplexer.command }));
}

export function sameMultiplexerSettings(one: readonly MultiplexerSetting[], other: readonly MultiplexerSetting[]): boolean {
	return one.length === other.length && one.every((item, index) => item.name === other[index]!.name && item.command === other[index]!.command);
}
