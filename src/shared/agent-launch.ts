/**
 * The command a session is asked to start, before anything is looked up on
 * the computer: the agent or multiplexer from Settings, a workflow's or an
 * arena attempt's agent as Timber gives it, an agent's login, or a terminal
 * editor. Pure. What the command starts as is in ./session-launch.ts.
 */
import { type AgentSetting, agentCommand, conversationsOf, expandConfigFolder } from "./agent";
import { applyModelChoice, hasChoice } from "./agent-model";
import { editorSessionName, otherExecutableNames } from "./editor";
import type { ExecutableWords } from "./executable-lookup";
import { type MultiplexerSetting, multiplexerCommand } from "./multiplexer";
import type { OpenRefusal } from "./open-request";
import type { SignInStart } from "./session-start-rules";
import type { OpenTerminalRequest } from "./terminal";
import type { Workflow } from "./workflows";

/**
 * An agent's executable and arguments, ready to be looked up on the PATH:
 * from Settings, from a workflow, or from an arena attempt. It also
 * carries a terminal editor started by Open in editor.
 */
export interface AgentLaunch {
	/** The session's base name, and the name in messages: the agent's name, the workflow's, the attempt's label, or the editor's executable. */
	name: string;
	executable: string;
	arguments: string[];
	/** For the messages when the executable is not found. */
	words: ExecutableWords;
	/** Where to change the command, for the batch-file message, such as "Settings, Agents". */
	section: string;
	/** Other names to look for when the executable is not on the PATH, such as `zeditor` for `zed`. */
	otherNames?: readonly string[];
	/** "editor" for the person's terminal editor: a session of that kind, not an agent. Only "Open in editor" starts one. "multiplexer" for a multiplexer from Settings. "sign-in" for an agent's own login, which only Sign in starts. */
	kind?: "editor" | "multiplexer" | "sign-in";
	/** The session is named `name` as it is, not by the naming setting: an arena attempt, named by its label everywhere. */
	fixedName?: boolean;
	/** Set on top of the session's environment, and taken out of it, as Timber asks for an arena attempt. */
	environment?: Record<string, string>;
	unset?: string[];
	/** For an agent from Settings: the agent picked for its row, and its config folder as typed. For a typed agent started by its name: the folder it kept its conversations in, when not the app's. */
	chosen?: AgentSetting["agent"];
	configFolder?: string;
	/** A typed agent started by the name it was typed as, not from a row: the name itself must be the agent. */
	typedName?: boolean;
}

/** A launch, or why there is none. */
export type Launched = { ok: true; launch: AgentLaunch } | OpenRefusal;

const failed = (message: string): OpenRefusal => ({ ok: false, result: { outcome: "failed", message } });

/** An agent from Settings, its command split without a shell (`agentCommand` in ./agent.ts). */
export function launchOfSetting(agent: AgentSetting): Launched {
	const built = agentCommand(agent);
	if (!built.ok) return failed(`${built.message} Change it in Settings, Agents. Nothing was started.`);
	const section = "Settings, Agents";
	return {
		ok: true,
		launch: {
			name: agent.name, executable: built.executable, arguments: built.arguments, words: { what: agent.name, command: `The command of ${agent.name}`, section }, section,
			...(agent.agent !== undefined ? { chosen: agent.agent } : {}),
			...(agent.configFolder ? { configFolder: agent.configFolder } : {}),
		},
	};
}

/** A multiplexer from Settings, started as an agent is, with `{session}` in its command replaced by `sessionName`. */
export function launchOfMultiplexer(multiplexer: MultiplexerSetting, sessionName: string): Launched {
	const built = multiplexerCommand(multiplexer, sessionName);
	const section = "Settings, Multiplexers";
	if (!built.ok) return failed(`${built.message} Change it in ${section}. Nothing was started.`);
	return {
		ok: true,
		launch: { name: multiplexer.name, executable: built.executable, arguments: built.arguments, words: { what: multiplexer.name, command: `The command of ${multiplexer.name}`, section }, section, kind: "multiplexer" },
	};
}

/**
 * An agent's own login from Settings (issue 348), as the plan has it: the
 * executable found for the saved row, with only the registry's login
 * arguments, and the row's config folder as the agent's folder variable.
 * Nothing else of the row runs, and nothing of the request.
 */
export function launchOfSignIn({ name, agent, row, executable, arguments: login }: SignInStart, home: string): AgentLaunch {
	const section = "Settings, Agents";
	const words = { what: agent.name, command: `The command of ${agent.name}`, section };
	const kept = conversationsOf(row.agent);
	const own = kept === null ? null : expandConfigFolder(agent.configFolder, home);
	return {
		name, executable, arguments: login, words, section, kind: "sign-in", fixedName: true,
		...(kept !== null && own !== null ? { environment: { [kept.folderVariable]: own } } : {}),
	};
}

/**
 * A workflow's agent, as Timber reports it: one executable and its arguments,
 * kept apart and never split again.
 */
export function launchOfWorkflow(name: string, agent: Extract<Workflow["agent"], { kind: "command" }>): AgentLaunch {
	const section = "Timber's settings";
	return {
		name,
		executable: agent.command,
		arguments: [...agent.args],
		words: { what: `the agent of the ${name} workflow`, command: `The agent command of the ${name} workflow`, section },
		section,
	};
}

/** An arena attempt's agent, as Timber said to start it: its program and arguments as they are, and its environment. */
export function launchOfAttempt(label: string, argv: readonly string[], environment: Record<string, string>, unset: string[]): AgentLaunch {
	const [program, ...rest] = argv;
	const section = "Timber's arena presets";
	return {
		name: label,
		executable: program ?? "",
		arguments: rest,
		words: { what: label, command: `The command Timber gives for ${label}`, section },
		section,
		fixedName: true,
		environment,
		unset,
	};
}

/** The person's terminal editor, which Open in editor starts in a session. */
export function launchOfEditor(executable: string, args: string[]): AgentLaunch {
	const section = "Settings, Editor";
	return {
		name: editorSessionName(executable), executable, arguments: args, words: { what: "the editor", command: "The editor command", section }, section,
		otherNames: otherExecutableNames(executable), kind: "editor",
	};
}

/** The launch with the model and effort the request chose (issue 1226). One that does not fit starts nothing, but a saved session comes back with what does. */
export function withChosenModel(request: OpenTerminalRequest, launch: AgentLaunch): Launched {
	if (!hasChoice(request)) return { ok: true, launch };
	const applied = applyModelChoice(launch.executable, launch.arguments, launch.chosen, request);
	if (applied.problem !== null && request.restore === undefined) return failed(`${launch.name} cannot start as chosen: ${applied.problem}. Nothing was started.`);
	return { ok: true, launch: { ...launch, arguments: applied.arguments, unset: [...launch.unset ?? [], ...applied.unset] } };
}
