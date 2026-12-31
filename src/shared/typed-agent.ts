import { type AgentDefinition, type AgentId, agentByExecutable, executableName } from "./agent-registry";
import { type AgentSetting, agentCommand, findAgent, rowAgent } from "./agent";
import { resumableAgent } from "./agent-resume";

/**
 * Which agent a person typed into a Terminal chip, from the programs in the
 * terminal's foreground. Pure, with no agent named: an agent is known by the
 * agent registry's executables, or by an agent row in Settings whose own
 * executable (a wrapper such as `claude-work`) has that name. The main
 * process reads the programs (see src/bun/foreground.ts) and uses this at
 * quit to bring the agent back after a restart; the window can use it to
 * show a typed agent on its chip.
 */

/** One program in a terminal's foreground, as the system reports it. */
export interface ForegroundProcess {
	pid: number;
	/** Its parent's process id, 0 when not known. */
	parent: number;
	/** Its arguments, the first being the name it was started as. */
	argv: readonly string[];
	/** The file it runs, with every link followed, or null when that cannot be read. */
	realPath: string | null;
	/** Its working folder, or null when that cannot be read. */
	cwd: string | null;
	/**
	 * Only the variables that tell where an agent keeps its conversations (each
	 * agent's folder variable, `XDG_CONFIG_HOME`, and `HOME`), or null when
	 * its environment cannot be read. Nothing else of it is kept.
	 */
	environment: Readonly<Record<string, string>> | null;
	/** When it started, in milliseconds since the epoch, or null when not known. */
	startedAt: number | null;
	/** When it started as the system counts it, as text: clock ticks after boot on Linux, the creation FILETIME on Windows. Null when not known. */
	startTicks: string | null;
}

/** An agent typed into a terminal, and the program that runs it. */
export interface TypedAgent {
	program: AgentId;
	/** The agent row in Settings it was started as, or null when none matches. */
	row: string | null;
	/** The name it was typed as: the last part of the path, never a path. */
	executable: string;
	process: ForegroundProcess;
}

/** Programs that run a script named as their next argument, so the script's name is what was typed. */
const INTERPRETERS = new Set(["sh", "bash", "zsh", "dash", "ksh", "fish", "node", "bun", "deno"]);

/** The names a program may have been typed as: its first argument, the file it runs, and a script it runs. */
function namesOf(process: ForegroundProcess): string[] {
	const names: string[] = [];
	const first = process.argv[0];
	if (first !== undefined && first !== "") names.push(executableName(first));
	if (process.realPath !== null) names.push(executableName(process.realPath));
	// The interpreter's own options come before the script.
	const script = process.argv.slice(1).find(arg => !arg.startsWith("-"));
	if (names.some(name => INTERPRETERS.has(name)) && script !== undefined) names.push(executableName(script));
	return [...new Set(names.filter(name => name !== "" && !INTERPRETERS.has(name)))];
}

interface Match {
	process: ForegroundProcess;
	agent: AgentDefinition & { id: AgentId };
	/** The rows whose own executable has the name it was typed as and that run this agent, in order. */
	rows: readonly AgentSetting[];
	executable: string;
}

/** The agent one program runs, by a row's own executable first, then by the registry. Null for none. */
function matchOf(process: ForegroundProcess, rows: readonly AgentSetting[]): Match | null {
	const names = namesOf(process);
	for (const name of names) {
		const named = rows.flatMap(row => {
			const command = agentCommand(row);
			if (!command.ok || executableName(command.executable) !== name) return [];
			const agent = rowAgent(row, command.executable, process.realPath);
			return agent === null ? [] : [{ row, agent }];
		});
		const first = named[0];
		if (first !== undefined) return { process, agent: first.agent, rows: named.filter(entry => entry.agent.id === first.agent.id).map(entry => entry.row), executable: name };
	}
	const typedAs = process.argv[0] === undefined ? null : executableName(process.argv[0]);
	for (const name of names) {
		// The name it was typed as tells a name other programs install too, such as `agent`, with the file it runs.
		const agent = agentByExecutable(name, name === typedAs ? process.realPath : null);
		if (agent !== null) return { process, agent, rows: [], executable: name };
	}
	return null;
}

/**
 * The agent typed into a terminal, from the programs of its foreground
 * process group, or null. The program nearest the shell wins, so an agent
 * that runs another agent as a tool is still itself. Two programs that run
 * agents side by side, with neither started by the other, are null: which
 * one the person meant cannot be told.
 *
 * `rows` are the agent rows in Settings, in order. The row is the first
 * with nothing after its executable whose executable has the name the
 * agent was typed as. The process given is the agent's own: a wrapper's
 * child of the same agent when it runs one. With
 * `folderOf`, the row must also keep its conversations in the folder the
 * program uses, and a row of the same agent with that folder matches even
 * by another name: a wrapper that replaced itself with the agent leaves
 * only that trace. `folderOf.process` gives the folder a program uses;
 * `folderOf.row` the folder a row's agent would use when started from it.
 */
export function typedAgent(processes: readonly ForegroundProcess[], rows: readonly AgentSetting[], folderOf?: {
	process: (agent: AgentId, process: ForegroundProcess) => string | null;
	row: (row: AgentSetting, agent: AgentId) => string | null;
}): TypedAgent | null {
	const matches = processes.flatMap(process => {
		const match = matchOf(process, rows);
		return match === null ? [] : [match];
	});
	const byPid = new Map(processes.map(process => [process.pid, process]));
	const matched = new Set(matches.map(match => match.process.pid));
	/** Whether another matched program started this one, through any number of others in the group. */
	const underAnother = (process: ForegroundProcess): boolean => {
		const seen = new Set<number>();
		let parent = byPid.get(process.parent);
		while (parent !== undefined && !seen.has(parent.pid)) {
			if (matched.has(parent.pid)) return true;
			seen.add(parent.pid);
			parent = byPid.get(parent.parent);
		}
		return false;
	};
	const top = matches.filter(match => !underAnother(match.process));
	if (top.length !== 1) return null;
	const [match] = top as [Match];
	const program = match.agent.id;
	// A wrapper that runs the agent as its child: the child is the agent's own process, with its own id, conversation, and environment.
	const below = (process: ForegroundProcess): number => {
		let depth = 0;
		const seen = new Set<number>();
		for (let parent = byPid.get(process.parent); parent !== undefined && !seen.has(parent.pid); parent = byPid.get(parent.parent)) {
			depth += 1;
			if (parent.pid === match.process.pid) return depth;
			seen.add(parent.pid);
		}
		return 0;
	};
	const child = matches.filter(other => other.agent.id === program && below(other.process) > 0).sort((one, other) => below(one.process) - below(other.process))[0];
	const process = child?.process ?? match.process;
	// Only a row with nothing after its executable: one with arguments would start with what the person never typed, such as an option that skips permissions.
	const bare = (candidate: AgentSetting) => {
		const command = agentCommand(candidate);
		return command.ok && command.arguments.length === 0;
	};
	let row: AgentSetting | undefined = match.rows.find(bare);
	if (folderOf !== undefined) {
		const folder = folderOf.process(program, process);
		const sameAgent = rows.filter(candidate => {
			const command = agentCommand(candidate);
			return command.ok && rowAgent(candidate, command.executable)?.id === program;
		});
		row = folder === null ? undefined : [...match.rows, ...sameAgent].find(candidate => bare(candidate) && folderOf.row(candidate, program) === folder);
	}
	return { program, row: row?.name ?? null, executable: match.executable, process };
}

/**
 * The row in Settings a saved typed agent starts from again, or null to
 * start it by the name it was typed as: the row it was saved with, while
 * that row still runs the agent with nothing after its executable, so
 * nothing the person never typed is added. The main process and the mock
 * engine both decide by it.
 */
export function typedRowOf(saved: { program: AgentId; row?: string }, rows: readonly AgentSetting[]): AgentSetting | null {
	const row = saved.row === undefined ? null : findAgent(rows, saved.row);
	const command = row === null ? null : agentCommand(row);
	if (row === null || !command?.ok || command.arguments.length > 0 || rowAgent(row, command.executable)?.id !== saved.program) return null;
	return resumableAgent(command.executable, command.arguments, null, row.agent) === saved.program ? row : null;
}
