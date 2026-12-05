import { executableName } from "./agent-registry";

/**
 * A command that starts with `env`, such as
 * `env CLAUDE_CONFIG_DIR=/home/me/.claude-personal claude`, read as the
 * variables it sets and the program it runs. Pure, and it names no agent:
 * the caller decides what the program is (issue 659).
 *
 * Only the plain form is read: `env`, then words of the form `NAME=value`,
 * then the program, which neither starts with `-` nor holds `=`. An option
 * of `env` before the program (`-i`, `-u NAME`, `-S`, `-C`, `--`, and any
 * other) makes it unread, as does a command with no program, so such a
 * command runs exactly as typed, as before.
 */
export interface EnvCommand {
	/** The `NAME=value` words, in the order typed. */
	assignments: string[];
	/** What they set, a later word for the same name winning, as `env` does. */
	variables: Record<string, string>;
	/** The word `env` runs, as typed. */
	program: string;
	/** The words after the program. */
	arguments: string[];
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Whether a command starts with `env`, read or not: an agent picked for its row never gets words of the app's own after `env` itself. */
export function startsWithEnv(executable: string): boolean {
	return executableName(executable) === "env";
}

/** The command read through `env`, or null when it does not start with `env` or is not in the plain form above. */
export function readEnvCommand(executable: string, args: readonly string[]): EnvCommand | null {
	if (!startsWithEnv(executable)) return null;
	// No prototype, so a variable called `__proto__` is kept as one.
	const variables: Record<string, string> = Object.create(null);
	let index = 0;
	for (; index < args.length; index++) {
		const word = args[index]!;
		const equals = word.indexOf("=");
		if (equals < 0 || !NAME.test(word.slice(0, equals))) break;
		variables[word.slice(0, equals)] = word.slice(equals + 1);
	}
	const program = args[index];
	if (program === undefined || program === "" || program.startsWith("-") || program.includes("=")) return null;
	return { assignments: args.slice(0, index), variables, program, arguments: args.slice(index + 1) };
}

/**
 * A command's words as the agent rules read them: the program `env` runs and
 * its arguments, when `isAgent` takes that program for an agent, else the
 * command as it is, with `env` null.
 */
export function agentWordsOf(executable: string, args: readonly string[], isAgent: (program: string) => boolean): { executable: string; arguments: string[]; env: EnvCommand | null } {
	const env = readEnvCommand(executable, args);
	if (env !== null && isAgent(env.program)) return { executable: env.program, arguments: env.arguments, env };
	return { executable, arguments: [...args], env: null };
}
