/**
 * How the executable of a command is found, for the main process
 * (../bun/find-executable.ts and the session launch) and the mock engine
 * alike. Pure: `which` asks the computer, and `windows` says whose rules a
 * path follows, so both sets of rules can be tested on any system.
 */
import { type AgentSetting, agentCommand } from "./agent";
import type { AgentLookup } from "./agent-lookup";
import { notFoundOnPath } from "./search-path";
import { type LauncherFiles, programBehindLauncher } from "./windows-launcher";

export type ExecutableLookup =
	/** `executable` is the name that was found: the one in the command, or one of its other names. */
	| { ok: true; path: string; executable: string }
	/** The command starts with a relative path such as `./bin/tool`, whose meaning would depend on the folder. */
	| { ok: false; reason: "relative"; message: string }
	| { ok: false; reason: "not-found"; message: string };

/**
 * The computer's own lookup: the executable file a name on `searchPath`, or a
 * full path, leads to, or null. Nothing runs.
 */
export type Which = (name: string, searchPath: string) => string | null;

/** Words for the messages: what is being started, and where in Settings its command is set. */
export interface ExecutableWords {
	/** Such as "the editor" or "Codex". */
	what: string;
	/** Such as "The editor command" or "The command of Codex". */
	command: string;
	/** Such as "Settings, Editor". */
	section: string;
}

/**
 * Windows runs a `.cmd` or `.bat` file through cmd.exe, which reads `&`, `%`,
 * and `^` in the arguments again, so a worktree path or an argument could
 * change the command. Editors and agents are started only from their own
 * executables there, as Timber's Windows guide asks.
 */
export function isWindowsBatch(path: string): boolean {
	return /\.(cmd|bat)$/i.test(path);
}

/** Whether a path is a full one by the rules of that system, as `isAbsolute` of `node:path` has it. */
function isAbsoluteOn(windows: boolean, path: string): boolean {
	return windows ? /^([\\/]|[A-Za-z]:[\\/])/.test(path) : path.startsWith("/");
}

/**
 * Find the executable a command starts with, as "Open in editor" and agent
 * sessions do: a name is looked for on `searchPath`, the PATH the app was
 * started with, and a full path only has to be an executable file. A
 * relative path is refused.
 *
 * `otherNames` are names the same program is installed under elsewhere. They
 * are looked for, in order, only when `executable` is a name that is not on
 * the search path.
 */
export function findExecutableOn(which: Which, windows: boolean, executable: string, searchPath: string, words: ExecutableWords, otherNames: readonly string[] = []): ExecutableLookup {
	const full = isAbsoluteOn(windows, executable);
	if (!full && /[\\/]/.test(executable)) {
		return {
			ok: false,
			reason: "relative",
			message: `${words.command} starts with the relative path ${executable}. Use a command found on the PATH, or a full path, in ${words.section}.`,
		};
	}
	const resolved = which(executable, searchPath);
	if (resolved !== null) return { ok: true, path: resolved, executable };
	if (full) return { ok: false, reason: "not-found", message: `Could not start ${words.what}. There is no executable file at ${executable}.` };
	for (const name of otherNames) {
		const other = which(name, searchPath);
		if (other !== null) return { ok: true, path: other, executable: name };
	}
	const where = `${notFoundOnPath([executable, ...otherNames], searchPath, windows ? ";" : ":")} Use the full path in ${words.section}.`;
	return { ok: false, reason: "not-found", message: `Could not start ${words.what}. ${where}` };
}

/**
 * Whether an agent from Settings can start, looked for as its session looks
 * for it (`findExecutableOn`, then the Windows batch-file check), without
 * starting anything. A batch file that is a launcher of a known layout,
 * such as npm's, is found when its program is there (`programBehindLauncher`,
 * read with `files`); any other is refused.
 */
export function locateAgentOn(which: Which, windows: boolean, agent: AgentSetting, searchPath: string, files?: Omit<LauncherFiles, "which">): AgentLookup {
	const built = agentCommand(agent);
	if (!built.ok) return { state: "unusable", message: built.message };
	const words = { what: agent.name, command: `The command of ${agent.name}`, section: "Settings, Agents" };
	const lookup = findExecutableOn(which, windows, built.executable, searchPath, words);
	if (!lookup.ok) {
		return lookup.reason === "relative"
			? { state: "unusable", message: `Starts with the relative path ${built.executable}, which the app does not start. Use a command found on the PATH, or a full path.` }
			: { state: "not-found" };
	}
	if (windows && isWindowsBatch(lookup.path)) {
		const behind = files === undefined ? null : programBehindLauncher(lookup.path, { ...files, which: name => which(name, searchPath) }, ["npm"]);
		if (behind === null) return { state: "unusable", message: `Found ${lookup.path}, a batch file of no layout the app knows, which it does not start. Use ${agent.name}'s own .exe, as a full path if needed.` };
		if (!behind.ok) return { state: "unusable", message: behind.message };
	}
	return { state: "found", path: lookup.path };
}
